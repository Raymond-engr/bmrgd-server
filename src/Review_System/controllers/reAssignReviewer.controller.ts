import { Request, Response } from 'express';
import User, { UserRole, IUser } from '../../model/user.model';
import Manuscript from '../../Manuscript_Submission/models/manuscript.model';
import Review, { ReviewStatus } from '../models/review.model';
import asyncHandler from '../../utils/asyncHandler';
import logger from '../../utils/logger';
import emailService from '../../services/email.service';
import { NotFoundError, BadRequestError } from '../../utils/customErrors';
import {
  assertCanAssign,
  assertNoNames,
  listCandidates,
  pickReviewers,
} from '../services/reviewerMatching';
import mongoose from 'mongoose';

interface EligibleReviewer {
  _id: string;
  name: string;
  email: string;
  totalReviewsCount: number;
  completionRate: number;
  facultyTitle?: string;
  phoneNumber?: string;
  areaOfSpecialization?: string;
}

interface IReassignReviewResponse {
  success: boolean;
  message?: string;
  data?: any;
}

class ReassignReviewController {
  reassignReview = asyncHandler(
    async (
      req: Request<
        { reviewId: string },
        {},
        {
          assignmentType: 'automatic' | 'manual';
          newReviewerId?: string;
          confirmNoNames?: boolean;
        }
      >,
      res: Response
    ) => {
      const { reviewId } = req.params;
      const { assignmentType, newReviewerId, confirmNoNames } = req.body;

      const review = await Review.findById(reviewId).populate('manuscript');
      if (!review) {
        throw new NotFoundError('Review not found');
      }

      const manuscript = review.manuscript as any;
      if (!manuscript) {
        throw new NotFoundError('Manuscript not found for this review');
      }
      if (manuscript.isArchived) {
        throw new BadRequestError(
          'Cannot reassign review for an archived manuscript.'
        );
      }

      const oldReviewerId = review.reviewer;
      let newReviewer: IUser | null = null;

      if (assignmentType === 'manual') {
        if (!newReviewerId) {
          throw new BadRequestError(
            'New reviewer ID is required for manual reassignment.'
          );
        }
        newReviewer = await User.findById(newReviewerId);
        if (!newReviewer) {
          throw new NotFoundError('New reviewer not found.');
        }
        const newReviewerObjectId = newReviewer._id as mongoose.Types.ObjectId;
        if (review.reviewer.equals(newReviewerObjectId)) {
          throw new BadRequestError(
            'The new reviewer cannot be the same as the old reviewer.'
          );
        }
        const others = await Review.find({ manuscript: manuscript._id });
        assertCanAssign(
          manuscript,
          newReviewer,
          others.map((r) => r.reviewer)
        );
      } else {
        [newReviewer = null] = await pickReviewers(manuscript, 1);
        if (!newReviewer) {
          throw new NotFoundError(
            'No eligible reviewers found for automatic reassignment.'
          );
        }
      }
      assertNoNames(manuscript, newReviewer, confirmNoNames);

      // Remove manuscript from old reviewer's assignedReviews
      const oldReviewer = await User.findById(oldReviewerId);
      if (oldReviewer && oldReviewer.assignedReviews) {
        oldReviewer.assignedReviews = oldReviewer.assignedReviews.filter(
          (id) => !id.equals(manuscript._id)
        );
        await oldReviewer.save();
      }

      if (!newReviewer) {
        throw new NotFoundError('Could not select a new reviewer.');
      }

      review.reviewer = newReviewer._id as mongoose.Types.ObjectId;
      review.status = ReviewStatus.IN_PROGRESS;
      review.dueDate = new Date(Date.now() + 21 * 24 * 60 * 60 * 1000); // 3 weeks
      review.remindersSent = [];

      await review.save();

      // Add manuscript to new reviewer's assignedReviews
      if (newReviewer) {
        if (!newReviewer.assignedReviews) {
          newReviewer.assignedReviews = [];
        }
        newReviewer.assignedReviews.push(
          manuscript._id as mongoose.Types.ObjectId
        );
        await newReviewer.save();
      }

      try {
        await emailService.sendReviewAssignmentEmail(
          newReviewer.email,
          manuscript.title,
          review.dueDate,
          manuscript.manuscriptNumber
        );
      } catch (error) {
        logger.error('Failed to send review assignment email:', error);
      }
      res.status(200).json({
        success: true,
        message: 'Review reassigned successfully',
        data: { review, oldReviewerId },
      });
    }
  );

  getEligibleReviewers = asyncHandler(async (req: Request, res: Response) => {
    const { manuscriptId } = req.params;
    const manuscript = await Manuscript.findById(manuscriptId);
    if (!manuscript) {
      throw new NotFoundError('Manuscript not found');
    }
    if (manuscript.isArchived) {
      throw new NotFoundError('Manuscript not found or is archived');
    }
    res.status(200).json({
      success: true,
      data: await listCandidates(manuscript),
    });
  });

  getExistingReviewers = asyncHandler(async (req: Request, res: Response) => {
    const { manuscriptId } = req.params;

    const manuscript = await Manuscript.findById(manuscriptId);
    if (!manuscript) {
      throw new NotFoundError('Manuscript not found');
    }
    if (manuscript.isArchived) {
      throw new NotFoundError('Manuscript not found or is archived');
    }
    const reviews = await Review.find({ manuscript: manuscriptId }).populate(
      'reviewer',
      'name email role phoneNumber areaOfSpecialization'
    );
    res.status(200).json({
      success: true,
      data: {
        manuscriptStatus: manuscript.status,
        reviews: reviews.map((r) => ({
          reviewId: r._id,
          reviewType: r.reviewType,
          status: r.status,
          dueDate: r.dueDate,
          reviewer: r.reviewer,
        })),
      },
    });
  });

  getEligibleReviewersForRevised = asyncHandler(
    async (req: Request, res: Response) => {
      const { manuscriptId } = req.params;

      const manuscript =
        await Manuscript.findById(manuscriptId).populate('originalReviewer');
      if (!manuscript) {
        throw new NotFoundError('Manuscript not found');
      }
      if (manuscript.isArchived) {
        throw new NotFoundError('Manuscript not found or is archived');
      }

      // For revised manuscripts, only show admin and original reviewer
      if (manuscript.revisedPdfFile) {
        const eligibleReviewers: EligibleReviewer[] = [];

        // Add admin
        const admin: IUser | null = await User.findOne({
          roles: UserRole.ADMIN,
          isActive: true,
        });
        if (admin) {
          const reviewCount = await Review.countDocuments({
            reviewer: admin._id,
          });
          const completedCount = await Review.countDocuments({
            reviewer: admin._id,
            status: ReviewStatus.COMPLETED,
          });
          eligibleReviewers.push({
            _id: (admin._id as mongoose.Types.ObjectId).toString(),
            name: admin.name,
            email: admin.email,
            phoneNumber: admin.phoneNumber,
            areaOfSpecialization: admin.areaOfSpecialization,
            totalReviewsCount: reviewCount,
            completionRate:
              reviewCount > 0 ? (completedCount / reviewCount) * 100 : 0,
          });
        }

        // Add original reviewer if exists
        if (manuscript.originalReviewer) {
          const reviewer: IUser | null = await User.findById(
            manuscript.originalReviewer
          );
          if (reviewer) {
            const reviewCount = await Review.countDocuments({
              reviewer: reviewer._id,
            });
            const completedCount = await Review.countDocuments({
              reviewer: reviewer._id,
              status: ReviewStatus.COMPLETED,
            });

            eligibleReviewers.push({
              _id: (reviewer._id as mongoose.Types.ObjectId).toString(),
              name: reviewer.name,
              email: reviewer.email,
              facultyTitle: reviewer.faculty,
              phoneNumber: reviewer.phoneNumber,
              areaOfSpecialization: reviewer.areaOfSpecialization,
              totalReviewsCount: reviewCount,
              completionRate:
                reviewCount > 0 ? (completedCount / reviewCount) * 100 : 0,
            });
          }
        }

        res.status(200).json({
          success: true,
          data: eligibleReviewers,
        });
      } else {
        // Regular manuscript - use existing logic
        res.status(200).json({
          success: true,
          data: await listCandidates(manuscript),
        });
      }
    }
  );
}
export default new ReassignReviewController();

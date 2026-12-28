import { Request, Response } from 'express';
import User, { IUser } from '../../model/user.model';
import Manuscript, {
  IManuscript,
  ManuscriptStatus,
} from '../../Manuscript_Submission/models/manuscript.model';
import Review, {
  ReviewStatus,
  ReviewType,
  IReview,
} from '../models/review.model';
import asyncHandler from '../../utils/asyncHandler';
import logger from '../../utils/logger';
import emailService from '../../services/email.service';
import { NotFoundError, BadRequestError } from '../../utils/customErrors';
import { Types } from 'mongoose';
import { REVIEWERS_PER_PAPER } from '../services/reviewRules';
import {
  assertCanAssign,
  assertNoNames,
  listCandidates,
  pickReviewers,
} from '../services/reviewerMatching';
import { assignReview, reviewDueDate } from '../services/assignReviews';

interface IAssignReviewResponse {
  success: boolean;
  message?: string;
  data?: any;
}

// Define interface for populated review
interface PopulatedReview extends Omit<IReview, 'manuscript' | 'reviewer'> {
  reviewer?: {
    email: string;
    name: string;
    _id?: Types.ObjectId;
  };
  manuscript?: {
    title: string;
    _id?: Types.ObjectId;
  };
  dueDate: Date;
  _id: Types.ObjectId;
  status: ReviewStatus;
  save(): Promise<IReview>;
}

class AssignReviewController {
  assignReviewer = asyncHandler(
    async (
      req: Request<
        { manuscriptId: string },
        {},
        {
          assignmentType: 'automatic' | 'manual';
          reviewerId?: string;
          reviewerIds?: string[];
          confirmNoNames?: boolean;
        }
      >,
      res: Response<IAssignReviewResponse>
    ): Promise<void> => {
      const { manuscriptId } = req.params;
      const { assignmentType, reviewerId, reviewerIds, confirmNoNames } =
        req.body;

      const manuscript = await Manuscript.findById(manuscriptId);

      if (!manuscript) {
        throw new NotFoundError('Manuscript not found');
      }

      if (manuscript.isArchived) {
        throw new BadRequestError(
          'Cannot assign reviewer to an archived manuscript.'
        );
      }

      const existingReviews = await Review.find({ manuscript: manuscriptId });
      const places =
        REVIEWERS_PER_PAPER -
        existingReviews.filter((r) => r.reviewType === ReviewType.HUMAN).length;
      if (places <= 0) {
        throw new BadRequestError('Manuscript already has three reviewers.');
      }

      let selected: IUser[];

      if (assignmentType === 'manual') {
        const ids = [
          ...new Set(
            [...(reviewerIds || []), reviewerId].filter(Boolean) as string[]
          ),
        ];
        if (ids.length === 0) {
          throw new BadRequestError(
            'Reviewer ID is required for manual assignment.'
          );
        }
        if (ids.length > places) {
          throw new BadRequestError(
            `Only ${places} of ${REVIEWERS_PER_PAPER} places are left.`
          );
        }
        if (!ids.every((id) => Types.ObjectId.isValid(id))) {
          throw new BadRequestError('Invalid reviewer ID format');
        }
        selected = await User.find({ _id: { $in: ids } });
        if (selected.length !== ids.length) {
          throw new NotFoundError('Selected reviewer not found.');
        }
        // Check everyone first, so a refusal assigns no one
        for (const reviewer of selected) {
          assertCanAssign(
            manuscript,
            reviewer,
            existingReviews.map((r) => r.reviewer)
          );
          assertNoNames(manuscript, reviewer, confirmNoNames);
        }
      } else {
        // Automatic assignment never picks an admin, so the copy is needed
        assertNoNames(manuscript, null, confirmNoNames);
        selected = await pickReviewers(manuscript, places);

        if (selected.length === 0) {
          // Return eligible reviewers for manual assignment
          res.status(400).json({
            success: false,
            message:
              'Could not find an eligible reviewer automatically. Please select one manually.',
            data: { eligibleReviewers: await listCandidates(manuscript) },
          });
          return;
        }
      }

      const dueDate = reviewDueDate();
      for (const reviewer of selected) {
        await assignReview(manuscript, reviewer, dueDate);
      }

      manuscript.status = ManuscriptStatus.UNDER_REVIEW;
      await manuscript.save();

      const reviewers = selected.map((r) => ({
        id: r._id,
        name: r.name,
        email: r.email,
        phoneNumber: r.phoneNumber,
        areaOfSpecialization: r.areaOfSpecialization,
      }));
      const empty = places - selected.length;
      let message = 'Manuscript assigned to reviewer successfully';
      if (assignmentType === 'automatic' && empty) {
        message = `Assigned ${selected.length}. No eligible reviewer for the other ${empty}; choose manually.`;
      }

      res.status(200).json({
        success: true,
        message,
        data: { reviewer: reviewers[0], reviewers, dueDate },
      });
    }
  );

  getEligibleReviewers = asyncHandler(
    async (
      req: Request<{ manuscriptId: string }>,
      res: Response
    ): Promise<void> => {
      const manuscript = await Manuscript.findById(req.params.manuscriptId);
      if (!manuscript || manuscript.isArchived) {
        throw new NotFoundError('Manuscript not found or is archived');
      }
      res.status(200).json({
        success: true,
        data: await listCandidates(manuscript),
      });
    }
  );

  checkOverdueReviews = asyncHandler(
    async (
      req: Request,
      res: Response<IAssignReviewResponse>
    ): Promise<void> => {
      const today = new Date();
      const threeWeeksAgo = new Date();
      threeWeeksAgo.setDate(today.getDate() - 21);
      const fourWeeksAgo = new Date();
      fourWeeksAgo.setDate(today.getDate() - 28);
      const fiveWeeksAgo = new Date();
      fiveWeeksAgo.setDate(today.getDate() - 35);
      const sixWeeksAgo = new Date();
      sixWeeksAgo.setDate(today.getDate() - 42);

      // Find reviews that are exactly 3, 4, and 5 weeks overdue
      const overdueReviews = await Review.find({
        status: ReviewStatus.IN_PROGRESS,
        reviewType: ReviewType.HUMAN,
        dueDate: {
          $lt: threeWeeksAgo,
          $gte: sixWeeksAgo,
        },
      }).populate<{
        reviewer: Pick<IUser, 'email' | 'name'>;
        manuscript: Pick<IManuscript, 'title' | 'manuscriptNumber'>;
      }>([
        { path: 'reviewer', select: 'email name' },
        { path: 'manuscript', select: 'title manuscriptNumber' },
      ]);

      for (const review of overdueReviews as PopulatedReview[]) {
        if (review.reviewer && review.manuscript) {
          const dueDate = new Date(review.dueDate);
          const daysOverdue = Math.floor(
            (today.getTime() - dueDate.getTime()) / (1000 * 3600 * 24)
          );

          let reminderType: '3_WEEKS' | '4_WEEKS' | '5_WEEKS' | null = null;

          if (daysOverdue >= 21 && daysOverdue < 28) {
            reminderType = '3_WEEKS';
          } else if (daysOverdue >= 28 && daysOverdue < 35) {
            reminderType = '4_WEEKS';
          } else if (daysOverdue >= 35 && daysOverdue < 42) {
            reminderType = '5_WEEKS';
          }

          if (reminderType) {
            try {
              await emailService.sendOverdueReviewNotification(
                review.reviewer.email,
                review.reviewer.name,
                review.manuscript.title || 'Journal Manuscript',
                reminderType,
                (review.manuscript as { manuscriptNumber?: string })
                  .manuscriptNumber
              );
              logger.info(
                `Sent ${reminderType} overdue reminder to reviewer ${review.reviewer._id} for review ${review._id}`
              );
            } catch (error) {
              logger.error(
                `Failed to send overdue notification for review ${review._id}:`,
                error instanceof Error ? error.message : 'Unknown error'
              );
            }
          }
        }
      }

      // Mark reviews older than 6 weeks as overdue
      await Review.updateMany(
        {
          status: ReviewStatus.IN_PROGRESS,
          reviewType: ReviewType.HUMAN,
          dueDate: { $lt: sixWeeksAgo },
        },
        { $set: { status: ReviewStatus.OVERDUE } }
      );

      res.status(200).json({
        success: true,
        message: 'Review deadline check completed',
      });
    }
  );
}

export default new AssignReviewController();

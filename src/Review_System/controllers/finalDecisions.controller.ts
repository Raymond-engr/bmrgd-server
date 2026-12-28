import { Request, Response } from 'express';
import Manuscript, {
  ManuscriptStatus,
  ReviewDecision,
} from '../../Manuscript_Submission/models/manuscript.model';
import Review, { ReviewStatus, ReviewType } from '../models/review.model';
import {
  reviewsCompleteExpr,
  tallyReviews,
} from '../services/reviewRules';
import createArticleFromManuscript from '../../Articles/services/articleFromManuscript';
import {
  NotFoundError,
  UnauthorizedError,
  BadRequestError,
} from '../../utils/customErrors';
import asyncHandler from '../../utils/asyncHandler';
import logger from '../../utils/logger';
import emailService from '../../services/email.service';
import { IUser } from '../../model/user.model';

interface IAdminResponse {
  success: boolean;
  message?: string;
  data?: any;
  count?: number;
}

interface AdminAuthenticatedRequest extends Request {
  user: {
    id: string;
    role: string;
  };
}

class DecisionsController {
  getManuscriptsForDecision = asyncHandler(
    async (req: Request, res: Response<IAdminResponse>): Promise<void> => {
      const user = (req as AdminAuthenticatedRequest).user;
      if (user.role !== 'admin') {
        throw new UnauthorizedError(
          'You do not have permission to access this resource'
        );
      }

      const manuscripts = await Manuscript.aggregate([
        { $match: { isArchived: false } },
        {
          $lookup: {
            from: 'Reviews',
            localField: '_id',
            foreignField: 'manuscript',
            as: 'reviews',
          },
        },
        {
          $match: {
            $or: [
              // NEW: review already communicated — admin can finalize regardless of revision status
              { status: ManuscriptStatus.REVIEW_COMMUNICATED },

              // Manuscripts with a completed reconciliation review
              {
                status: ManuscriptStatus.UNDER_REVIEW,
                reviews: {
                  $elemMatch: {
                    reviewType: ReviewType.RECONCILIATION,
                    status: ReviewStatus.COMPLETED,
                  },
                },
              },
              // Every assigned review is in
              {
                status: ManuscriptStatus.UNDER_REVIEW,
                $expr: reviewsCompleteExpr,
              },
            ],
          },
          // ... rest of aggregation
        },
      ]);

      res.status(200).json({
        success: true,
        count: manuscripts.length,
        data: manuscripts.map((m) => ({
          ...m,
          tally: tallyReviews(m.reviews, m),
        })),
      });
    }
  );

  updateManuscriptStatus = asyncHandler(
    async (req: Request, res: Response<IAdminResponse>): Promise<void> => {
      const user = (req as AdminAuthenticatedRequest).user;
      if (user.role !== 'admin') {
        throw new UnauthorizedError(
          'You do not have permission to access this resource'
        );
      }

      const { manuscriptId } = req.params;
      const { status, feedbackComments } = req.body;

      // Validate status is a final decision status
      const validStatuses = [
        ManuscriptStatus.APPROVED,
        ManuscriptStatus.REJECTED,
        ManuscriptStatus.MINOR_REVISION,
        ManuscriptStatus.MAJOR_REVISION,
      ];

      if (!validStatuses.includes(status)) {
        res.status(400).json({
          success: false,
          message:
            'Invalid status. Must be approved, rejected, minor_revision, or major_revision',
        });
        return;
      }

      const manuscript = await Manuscript.findById(manuscriptId).populate(
        'submitter coAuthors'
      );

      if (!manuscript) {
        throw new NotFoundError('Manuscript not found');
      }

      if (manuscript.isArchived) {
        throw new BadRequestError(
          'Cannot update status of an archived manuscript.'
        );
      }

      // For major revisions, store the reviewer who recommended it
      if (status === ManuscriptStatus.MAJOR_REVISION) {
        const majorRevisionReview = await Review.findOne({
          manuscript: manuscriptId,
          reviewDecision: ReviewDecision.PUBLISHABLE_WITH_MAJOR_REVISION,
          status: ReviewStatus.COMPLETED,
        }).sort({ completedAt: -1 });

        if (majorRevisionReview) {
          manuscript.originalReviewer = majorRevisionReview.reviewer;
          manuscript.revisionType = 'major';
        }
      } else if (status === ManuscriptStatus.MINOR_REVISION) {
        manuscript.revisionType = 'minor';
      }

      manuscript.status = status;
      if (feedbackComments) {
        manuscript.reviewComments = {
          ...(manuscript.reviewComments || {}),
          commentsForAuthor: feedbackComments,
        };
      }

      if (status === ManuscriptStatus.APPROVED) {
        await createArticleFromManuscript(manuscript);
      }

      await manuscript.save();

      const submitter = manuscript.submitter as any as IUser;

      try {
        await emailService.sendManuscriptStatusUpdateEmail(
          submitter.email,
          submitter.name,
          manuscript.title,
          manuscript.status,
          undefined,
          manuscript.manuscriptNumber,
          manuscript.payment?.status
        );
      } catch (error) {
        logger.error(
          'Failed to send status update email:',
          error instanceof Error ? error.message : 'Unknown error'
        );
      }

      logger.info(
        `Admin ${user.id} updated status for manuscript ${manuscriptId} to ${status}`
      );

      res.status(200).json({
        success: true,
        message: 'Manuscript status updated successfully',
        data: manuscript,
      });
    }
  );
}

export default new DecisionsController();

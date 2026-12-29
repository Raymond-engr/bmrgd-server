import { Request, Response } from 'express';
import Review, { ReviewStatus, ReviewType } from '../models/review.model';
import Manuscript, {
  ManuscriptStatus,
} from '../../Manuscript_Submission/models/manuscript.model';
import { NotFoundError, BadRequestError } from '../../utils/customErrors';
import asyncHandler from '../../utils/asyncHandler';

interface IReviewResponse {
  success: boolean;
  count?: number;
  message?: string;
  data?: any;
}

interface AuthenticatedRequest extends Request {
  user: {
    id: string;
    role: string;
  };
}

// All a reviewer may see of a paper. Nothing here names the author.
const MANUSCRIPT_FIELDS =
  'title abstract keywords pdfFile revisedPdfFile originRevisedPdfFile revisionType revisedFrom';

/** An author's revised file waits for the admin's copy without names. */
const forReviewer = (review: { toJSON(): any }) => {
  const data = review.toJSON();
  const { manuscript } = data;
  if (manuscript) {
    if (!manuscript.originRevisedPdfFile) delete manuscript.revisedPdfFile;
    delete manuscript.originRevisedPdfFile;
  }
  return data;
};

class ReviewController {
  getReviewerAssignments = asyncHandler(
    async (req: Request, res: Response<IReviewResponse>): Promise<void> => {
      const user = (req as AuthenticatedRequest).user;
      const reviewerId = user.id;

      const reviews = await Review.find({ reviewer: reviewerId })
        .populate({
          path: 'manuscript',
          select: 'title status createdAt',
        })
        .sort({ dueDate: 1 });

      res.status(200).json({
        success: true,
        count: reviews.length,
        data: reviews,
      });
    }
  );

  getReviewById = asyncHandler(
    async (req: Request, res: Response<IReviewResponse>): Promise<void> => {
      const user = (req as AuthenticatedRequest).user;
      const { id } = req.params;
      const reviewerId = user.id;

      const review = await Review.findOne({
        _id: id,
        reviewer: reviewerId,
      }).populate({
        path: 'manuscript',
        select: MANUSCRIPT_FIELDS,
      });

      if (!review) {
        throw new NotFoundError('Review not found or unauthorized');
      }

      res.status(200).json({
        success: true,
        data: forReviewer(review),
      });
    }
  );

  submitReview = asyncHandler(
    async (
      req: Request,
      res: Response<IReviewResponse>
    ): Promise<void> => {
      const user = (req as AuthenticatedRequest).user;
      const { id } = req.params;
      const reviewerId = user.id;
      const { reviewDecision, comments, scores } = req.body;

      const review = await Review.findOne({
        _id: id,
        reviewer: reviewerId,
        status: { $ne: ReviewStatus.COMPLETED },
      });

      if (!review) {
        throw new NotFoundError(
          'Review not found, unauthorized, or already completed'
        );
      }

      review.reviewDecision = reviewDecision;
      review.comments = comments;
      review.scores = scores;
      review.status = ReviewStatus.COMPLETED;
      review.completedAt = new Date();

      await review.save();

      if (review.reviewType === ReviewType.RECONCILIATION) {
        const manuscript = await Manuscript.findById(review.manuscript);
        if (manuscript) {
          if (manuscript.isArchived) {
            throw new BadRequestError(
              'Cannot submit review for an archived manuscript.'
            );
          }
          manuscript.status = ManuscriptStatus.UNDER_REVIEW;
          await manuscript.save();
        }
        res.status(200).json({
          success: true,
          message: 'Reconciliation review submitted successfully',
          data: review,
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: 'Review submitted successfully',
        data: review,
      });
    }
  );

  saveReviewProgress = asyncHandler(
    async (req: Request, res: Response<IReviewResponse>): Promise<void> => {
      const user = (req as AuthenticatedRequest).user;
      const { id } = req.params;
      const reviewerId = user.id;
      const { reviewDecision, comments, scores } = req.body;

      const review = await Review.findOne({
        _id: id,
        reviewer: reviewerId,
        status: { $ne: ReviewStatus.COMPLETED },
      });

      if (!review) {
        throw new NotFoundError('Review not found or cannot be updated');
      }

      if (reviewDecision) {
        review.reviewDecision = reviewDecision;
      }

      if (comments) {
        review.comments = { ...review.comments, ...comments };
      }

      if (scores) {
        review.scores = { ...review.scores, ...scores };
      }

      await review.save();

      res.status(200).json({
        success: true,
        message: 'Review progress saved',
        data: review,
      });
    }
  );

  getReviewWithHistory = asyncHandler(
    async (req: Request, res: Response<IReviewResponse>): Promise<void> => {
      const user = (req as AuthenticatedRequest).user;
      const { id } = req.params;
      const reviewerId = user.id;

      const review = await Review.findOne({
        _id: id,
        reviewer: reviewerId,
      }).populate({
        path: 'manuscript',
        select: MANUSCRIPT_FIELDS,
      });

      if (!review) {
        throw new NotFoundError('Review not found or unauthorized');
      }

      const manuscript = review.manuscript as any;

      if (manuscript.isArchived) {
        throw new NotFoundError('Manuscript not found or is archived');
      }

      const isRevised = !!manuscript.revisedPdfFile || !!manuscript.revisedFrom;
      let previousReview = null;

      // If this is a revised manuscript, get the reviewer's previous review
      if (manuscript.revisedFrom) {
        // new flow: previous review lives on the original manuscript record
        previousReview = await Review.findOne({
          manuscript: manuscript.revisedFrom,
          reviewer: reviewerId,
          status: ReviewStatus.COMPLETED,
        }).select('scores totalScore comments reviewDecision completedAt');
      } else if (manuscript.revisedPdfFile) {
        // legacy in-place revision flow
        previousReview = await Review.findOne({
          manuscript: manuscript._id,
          reviewer: reviewerId,
          status: ReviewStatus.COMPLETED,
          createdAt: { $lt: review.createdAt },
        }).select('scores totalScore comments reviewDecision completedAt');
      }

      res.status(200).json({
        success: true,
        data: {
          review: forReviewer(review),
          previousReview,
          isRevised,
          revisionType: manuscript.revisionType,
        },
      });
    }
  );

  getReconciliationData = asyncHandler(
    async (req: Request, res: Response): Promise<void> => {
      const user = (req as AuthenticatedRequest).user;
      const { id } = req.params;
      const reviewerId = user.id;

      const review = await Review.findOne({
        _id: id,
        reviewer: reviewerId,
        reviewType: ReviewType.RECONCILIATION,
      }).populate({ path: 'manuscript', select: MANUSCRIPT_FIELDS });

      if (!review) {
        throw new NotFoundError('Reconciliation review not found');
      }

      const manuscript = review.manuscript as any;
      if (manuscript.isArchived) {
        throw new NotFoundError('Manuscript not found or is archived');
      }

      // Get the two conflicting reviews
      const conflictingReviews = await Review.find({
        manuscript: review.manuscript,
        reviewType: ReviewType.HUMAN,
        status: ReviewStatus.COMPLETED,
      })
        .select('reviewDecision totalScore createdAt');

      if (conflictingReviews.length < 2) {
        throw new Error('Conflicting reviews not found');
      }

      const [review1, review2] = conflictingReviews;

      res.status(200).json({
        success: true,
        data: {
          review: forReviewer(review),
          conflictingReviews: [
            {
              reviewerName: 'Reviewer 1',
              reviewDecision: review1.reviewDecision,
              totalScore: review1.totalScore,
              completedAt: review1.createdAt,
            },
            {
              reviewerName: 'Reviewer 2',
              reviewDecision: review2.reviewDecision,
              totalScore: review2.totalScore,
              completedAt: review2.createdAt,
            },
          ],
        },
      });
    }
  );

  getReviewerStatistics = asyncHandler(
    async (req: Request, res: Response<IReviewResponse>): Promise<void> => {
      const user = (req as AuthenticatedRequest).user;
      const reviewerId = user.id;

      const [totalAssigned, completed, pending, overdue] = await Promise.all([
        Review.countDocuments({ reviewer: reviewerId }),
        Review.countDocuments({
          reviewer: reviewerId,
          status: ReviewStatus.COMPLETED,
        }),
        Review.countDocuments({
          reviewer: reviewerId,
          status: { $ne: ReviewStatus.COMPLETED },
          dueDate: { $gt: new Date() },
        }),
        Review.countDocuments({
          reviewer: reviewerId,
          status: { $ne: ReviewStatus.COMPLETED },
          dueDate: { $lte: new Date() },
        }),
      ]);

      const recentActivity = await Review.find({ reviewer: reviewerId })
        .sort({ updatedAt: -1 })
        .limit(5)
        .populate('manuscript', 'title');

      res.status(200).json({
        success: true,
        data: {
          statistics: {
            totalAssigned,
            completed,
            pending,
            overdue,
          },
          recentActivity,
        },
      });
    }
  );
}

export default new ReviewController();

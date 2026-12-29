import { Request, Response } from 'express';
import User, { IUser } from '../../model/user.model';
import Manuscript, {
  ManuscriptStatus,
} from '../../Manuscript_Submission/models/manuscript.model';
import Review, {
  ReviewType,
} from '../models/review.model';
import asyncHandler from '../../utils/asyncHandler';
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
import { sendOverdueReminders } from '../services/overdueReminders';

interface IAssignReviewResponse {
  success: boolean;
  message?: string;
  data?: any;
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
      res.status(200).json({
        success: true,
        message: 'Review deadline check completed',
        data: await sendOverdueReminders(),
      });
    }
  );
}

export default new AssignReviewController();

import { Types } from 'mongoose';
import User, { IUser, UserRole } from '../../model/user.model';
import Manuscript, {
  IManuscript,
} from '../../Manuscript_Submission/models/manuscript.model';
import { hasRole } from '../../services/account.service';
import Review, { ReviewStatus, ReviewType } from '../models/review.model';
import emailService from '../../services/email.service';
import logger from '../../utils/logger';

export const reviewDueDate = () =>
  new Date(Date.now() + (21 * 24 * 60 * 60 * 1000)); // 3 weeks

/** Gives a paper to one reviewer and tells them. */
export const assignReview = async (
  manuscript: IManuscript,
  reviewer: IUser,
  dueDate = reviewDueDate()
) => {
  await Review.create({
    manuscript: manuscript._id,
    reviewer: reviewer._id,
    reviewType: ReviewType.HUMAN,
    status: ReviewStatus.IN_PROGRESS,
    dueDate,
  });

  reviewer.assignedReviews = reviewer.assignedReviews || [];
  reviewer.assignedReviews.push(manuscript._id as Types.ObjectId);
  await reviewer.save({ validateModifiedOnly: true });

  try {
    await emailService.sendReviewAssignmentEmail(
      reviewer.email,
      manuscript.title,
      dueDate,
      manuscript.manuscriptNumber
    );
  } catch (error) {
    logger.error('Failed to send review assignment email:', error);
  }
};

/** Gives a revision to the reviewers chosen when the review was sent. */
export const assignRevisionReviewers = async (
  revision: IManuscript,
  { adminsOnly = false } = {}
) => {
  const original = await Manuscript.findById(revision.revisedFrom);
  const have = await Review.find({ manuscript: revision._id });
  const dueDate = reviewDueDate();

  for (const id of original?.reviewersForRevision || []) {
    if (have.some((r) => r.reviewer.equals(id))) continue;
    const reviewer = await User.findById(id);
    if (!reviewer) continue;
    if (adminsOnly && !hasRole(reviewer, UserRole.ADMIN)) continue;
    await assignReview(revision, reviewer, dueDate);
  }
};

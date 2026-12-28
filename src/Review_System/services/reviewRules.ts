// How many review a paper, when it is ready for a decision, and what they said.
import { ReviewDecision } from '../../Manuscript_Submission/models/manuscript.model';
import { ReviewStatus, ReviewType } from '../models/review.model';

export const REVIEWERS_PER_PAPER = 3;

/**
 * A first submission needs REVIEWERS_PER_PAPER reviews. A revision needs
 * however many were assigned to it.
 */
export const tallyReviews = (
  reviews: any[],
  paper: { revisedFrom?: unknown; revisedPdfFile?: string }
) => {
  const assigned = reviews.filter((r) => r.reviewType === ReviewType.HUMAN);
  const isRevision = !!(paper.revisedFrom || paper.revisedPdfFile);
  const least = isRevision ? 0 : REVIEWERS_PER_PAPER;
  const required = Math.max(least, assigned.length);
  const done = assigned.filter((r) => r.status === ReviewStatus.COMPLETED);
  const against = done.filter(
    (r) => r.reviewDecision === ReviewDecision.NOT_PUBLISHABLE
  ).length;
  const inFavour = done.length - against;
  const ready = required > 0 && done.length >= required;

  // Null until every review is in, and on an even split
  let recommendation: 'publishable' | 'not_publishable' | null = null;
  if (ready && inFavour * 2 > done.length) recommendation = 'publishable';
  if (ready && against * 2 > done.length) recommendation = 'not_publishable';

  return { inFavour, against, required, recommendation };
};

// The same rules inside an aggregation that has joined `reviews`
const assignedExpr = {
  $filter: {
    input: '$reviews',
    as: 'r',
    cond: { $eq: ['$$r.reviewType', ReviewType.HUMAN] },
  },
};
const doneExpr = {
  $filter: {
    input: '$reviews',
    as: 'r',
    cond: {
      $and: [
        { $eq: ['$$r.reviewType', ReviewType.HUMAN] },
        { $eq: ['$$r.status', ReviewStatus.COMPLETED] },
      ],
    },
  },
};
const has = (field: string) => ({ $ne: [{ $ifNull: [field, null] }, null] });

export const reviewsCompleteExpr = {
  $and: [
    { $gt: [{ $size: assignedExpr }, 0] },
    { $eq: [{ $size: doneExpr }, { $size: assignedExpr }] },
    {
      $or: [
        { $gte: [{ $size: assignedExpr }, REVIEWERS_PER_PAPER] },
        has('$revisedFrom'),
        has('$revisedPdfFile'),
      ],
    },
  ],
};

/** Every review is in and they split evenly. Only a revision can. */
export const reviewsTiedExpr = {
  $and: [
    reviewsCompleteExpr,
    {
      $eq: [
        {
          $multiply: [
            2,
            {
              $size: {
                $filter: {
                  input: doneExpr,
                  as: 'd',
                  cond: {
                    $eq: [
                      '$$d.reviewDecision',
                      ReviewDecision.NOT_PUBLISHABLE,
                    ],
                  },
                },
              },
            },
          ],
        },
        { $size: doneExpr },
      ],
    },
  ],
};

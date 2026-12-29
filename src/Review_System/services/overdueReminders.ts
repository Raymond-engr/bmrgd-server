// Reminds reviewers when a review is due and while it is late. The worker runs this daily, and the admin can run it at any time.
import '../../model/user.model'; // the worker has not loaded it, and reminders need the reviewer
import Manuscript, {
  ManuscriptStatus,
} from '../../Manuscript_Submission/models/manuscript.model';
import Review, { ReviewStatus, ReviewType } from '../models/review.model';
import emailService from '../../services/email.service';

const DAY = 24 * 60 * 60 * 1000;
// Days past the due date at which each reminder goes out, latest first. Authors are told review takes 2 to 4
// weeks and a review is due after 3, so these have to follow closely. The first goes out up to a day early.
const REMINDERS = [
  { after: 14, type: '2_WEEKS' },
  { after: 7, type: '1_WEEK' },
  { after: -1, type: 'DUE' },
] as const;
const MARKED_OVERDUE_AFTER = 21;

export const sendOverdueReminders = async () => {
  const now = Date.now();
  const daysAgo = (days: number) => new Date(now - (days * DAY));
  // A paper that has been decided or archived no longer waits for anyone
  const waiting = await Manuscript.find({
    status: ManuscriptStatus.UNDER_REVIEW,
    isArchived: { $ne: true },
  }).distinct('_id');
  const late = {
    reviewType: ReviewType.HUMAN,
    manuscript: { $in: waiting },
  };

  const reviews = await Review.find({
    ...late,
    status: ReviewStatus.IN_PROGRESS,
    dueDate: { $lt: daysAgo(-1), $gte: daysAgo(MARKED_OVERDUE_AFTER) },
  }).populate<{
    reviewer: { email: string; name: string } | null;
    manuscript: { title: string; manuscriptNumber?: string };
  }>([
    { path: 'reviewer', select: 'email name' },
    { path: 'manuscript', select: 'title manuscriptNumber' },
  ]);

  let remindersSent = 0;
  for (const review of reviews) {
    const { reviewer, manuscript } = review;
    const days = (now - review.dueDate.getTime()) / DAY;
    const type = REMINDERS.find((r) => days > r.after)?.type;
    if (!reviewer || !type) continue;

    // Noted before sending, so two runs at once cannot both send it
    const claim = await Review.updateOne(
      { _id: review._id, remindersSent: { $ne: type } },
      { $push: { remindersSent: type } },
      { timestamps: false }
    );
    if (!claim.modifiedCount) continue;

    try {
      const to = [reviewer.email, reviewer.name] as const;
      const title = manuscript.title || 'Journal Manuscript';
      if (type === 'DUE') {
        await emailService.sendReviewDueNotification(
          ...to,
          title,
          review.dueDate,
          manuscript.manuscriptNumber
        );
      } else {
        await emailService.sendOverdueReviewNotification(
          ...to,
          title,
          type,
          manuscript.manuscriptNumber
        );
      }
      remindersSent++;
    } catch {
      // The email service has logged it. Forget the note so it is tried again.
      await Review.updateOne(
        { _id: review._id },
        { $pull: { remindersSent: type } },
        { timestamps: false }
      );
    }
  }

  await Review.updateMany(
    {
      reviewType: ReviewType.HUMAN,
      status: ReviewStatus.IN_PROGRESS,
      dueDate: { $lt: daysAgo(MARKED_OVERDUE_AFTER) },
    },
    { $set: { status: ReviewStatus.OVERDUE } }
  );

  const overdue = await Review.countDocuments({
    ...late,
    status: { $ne: ReviewStatus.COMPLETED },
    dueDate: { $lt: new Date(now) },
  });

  return { remindersSent, overdue };
};

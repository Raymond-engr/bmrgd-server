import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers';

let ctx: Awaited<ReturnType<typeof startApp>>;
let Manuscript: any;
let Review: any;
let author: any;
let reviewer: any;
let token: string;
let adminId: string;

const DAY = 24 * 60 * 60 * 1000;

before(async () => {
  ctx = await startApp();
  Manuscript = (
    await import('../src/Manuscript_Submission/models/manuscript.model')
  ).default;
  Review = (await import('../src/Review_System/models/review.model')).default;
  author = await ctx.User.create({
    name: 'Ada Writer',
    email: 'ada@example.org',
    role: 'author',
  });
  reviewer = await ctx.User.create({
    name: 'Late Reviewer',
    email: 'late@example.org',
    password: 'test-password',
    role: 'reviewer',
    isActive: true,
    invitationStatus: 'added',
  });
  token = ctx.tokenService.generateTokens({
    userId: String(reviewer._id),
    email: reviewer.email,
    role: 'reviewer',
  }).accessToken;
  adminId = String((await ctx.User.findOne({ role: 'admin' }))!._id);
});
after(() => ctx?.stop());

/** A paper with one review that was due `late` days ago. */
async function lateReview(late: number, paper: object = {}, more = {}) {
  const manuscript = await Manuscript.create({
    title: `A paper ${late} days late`,
    abstract: 'Abstract text. '.repeat(10),
    keywords: ['one', 'two', 'three'],
    pdfFile: 'http://localhost:5000/uploads/documents/test.docx',
    originalFilename: 'test.docx',
    fileSize: 10,
    submitter: author._id,
    status: 'under_review',
    ...paper,
  });
  return Review.create({
    manuscript: manuscript._id,
    reviewer: reviewer._id,
    reviewType: 'human',
    dueDate: new Date(Date.now() - late * DAY - 60_000),
    ...more,
  });
}

async function asReviewer(method: string, url: string, body?: object) {
  const res = await fetch(ctx.base + url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}

const check = () => ctx.call('GET', '/admin/assign-review/check-overdue');
const reminders = () =>
  ctx.mail.filter((m) => /review is (due|overdue)/i.test(m.subject));
const reload = (review: any) => Review.findById(review._id);
const clear = async () => {
  await Review.deleteMany({});
  ctx.mail.length = 0;
};

test('each reminder goes out once, and only while a paper waits', async () => {
  await clear();
  await lateReview(-3);
  const soon = await lateReview(-0.5);
  const due = await lateReview(0);
  await lateReview(8);
  await lateReview(15);
  await lateReview(8, { status: 'approved' });
  await lateReview(8, { isArchived: true });
  await lateReview(8, {}, { status: 'completed' });

  const first = await check();
  assert.equal(first.status, 200, first.body.message);
  assert.equal(first.body.data.remindersSent, 4);
  // Due today counts, due tomorrow does not yet
  assert.equal(first.body.data.overdue, 3);
  assert.deepEqual(
    reminders()
      .map((m) => /(is due on|was due on|1 week overdue|2 weeks overdue)/.exec(m.html)?.[1])
      .sort(),
    ['1 week overdue', '2 weeks overdue', 'is due on', 'was due on']
  );
  for (const m of reminders()) {
    assert.equal(m.to, 'late@example.org');
    assert.doesNotMatch(m.html, /Ada Writer|ada@example\.org/);
  }

  const again = await check();
  assert.equal(again.body.data.remindersSent, 0);
  assert.equal(reminders().length, 4);
  assert.deepEqual([...(await reload(soon)).remindersSent], ['DUE']);

  // A week later the next one is due
  await Review.updateOne(
    { _id: due._id },
    { $set: { dueDate: new Date(Date.now() - 8 * DAY) } }
  );
  assert.equal((await check()).body.data.remindersSent, 1);
  assert.deepEqual([...(await reload(due)).remindersSent], ['DUE', '1_WEEK']);
});

test('a reminder that could not be sent is tried again', async () => {
  await clear();
  const review = await lateReview(8);
  const transporter = (
    (await import('../src/services/email.service')).default as any
  ).transporter;
  const send = transporter.sendMail;
  transporter.sendMail = async () => {
    throw new Error('mail server down');
  };
  try {
    assert.equal((await check()).body.data.remindersSent, 0);
  } finally {
    transporter.sendMail = send;
  }
  assert.deepEqual([...(await reload(review)).remindersSent], []);
  assert.equal((await check()).body.data.remindersSent, 1);
});

test('a new reviewer starts the reminders again', async () => {
  await clear();
  const review = await lateReview(8);
  await check();
  assert.deepEqual([...(await reload(review)).remindersSent], ['1_WEEK']);

  const next = await ctx.User.create({
    name: 'Next Reviewer',
    email: 'next@example.org',
    password: 'test-password',
    role: 'reviewer',
    isActive: true,
    invitationStatus: 'added',
  });
  const moved = await ctx.call('PUT', `/admin/reassign-review/${review._id}`, {
    assignmentType: 'manual',
    newReviewerId: String(next._id),
    confirmNoNames: true,
  });
  assert.equal(moved.status, 200, moved.body.message);
  assert.deepEqual([...(await reload(review)).remindersSent], []);
});

test('a review marked overdue is still counted and can be saved', async () => {
  await clear();
  const review = await lateReview(22);
  await check();
  assert.equal((await reload(review)).status, 'overdue');

  const stats = await asReviewer('GET', '/reviewsys/statistics');
  assert.equal(stats.body.data.statistics.overdue, 1);
  assert.equal(stats.body.data.statistics.pending, 0);

  const saved = await asReviewer(
    'PATCH',
    `/reviewsys/${review._id}/save-progress`,
    { comments: { commentsForAuthor: 'Half written' } }
  );
  assert.equal(saved.status, 200, saved.body.message);
  const after = await reload(review);
  assert.equal(after.comments.commentsForAuthor, 'Half written');
  assert.equal(after.status, 'overdue');
});

test("the admin's own overdue review is counted and can be saved", async () => {
  await clear();
  const review = await lateReview(50, {}, {
    reviewer: adminId,
    status: 'overdue',
  });

  const stats = await ctx.call('GET', '/admin/reviews/statistics');
  assert.equal(stats.body.data.statistics.overdue, 1);

  const saved = await ctx.call('PATCH', `/admin/reviews/${review._id}/save`, {
    comments: { commentsForAuthor: 'Half written' },
  });
  assert.equal(saved.status, 200, saved.body.message);
});

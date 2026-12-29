import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startApp } from './helpers';

let ctx: Awaited<ReturnType<typeof startApp>>;
let Manuscript: any;
let Review: any;
const dirs = ['src/uploads/documents', 'private-uploads'].map((d) =>
  path.join(process.cwd(), d)
);
const list = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);
const existing = dirs.map((d) => new Set(list(d)));
const AUTHOR = 'Ada Writer';
const NO_COPY = /without names/;

const people: Record<string, any> = {};
const tokens: Record<string, string> = {};

async function person(key: string, more: Record<string, unknown> = {}) {
  people[key] = await ctx.User.create({
    name: `Reviewer ${key}`,
    email: `${key}@example.org`,
    password: 'test-password',
    role: 'reviewer',
    isActive: true,
    invitationStatus: 'added',
    faculty: 'Microbiology',
    assignedFaculty: 'Life sciences',
    affiliation: 'B University',
    ...more,
  });
}

before(async () => {
  ctx = await startApp();
  Manuscript = (
    await import('../src/Manuscript_Submission/models/manuscript.model')
  ).default;
  Review = (await import('../src/Review_System/models/review.model')).default;

  const pharmacy = { faculty: 'Pharmaceutics', assignedFaculty: 'Pharmacy' };
  await person('same', pharmacy);
  await person('other1');
  await person('other2');
  await person('other3');
  await person('colleague', {
    faculty: 'Pharmacology and Toxicology',
    assignedFaculty: 'Pharmacy',
    affiliation: 'A University, Benin City',
  });
  await person('coauthor', pharmacy);
  await person('inactive', { ...pharmacy, isActive: false });
});

after(async () => {
  dirs.forEach((dir, i) => {
    for (const f of list(dir)) {
      if (f !== '.gitkeep' && !existing[i].has(f)) {
        fs.unlinkSync(path.join(dir, f));
      }
    }
  });
  await ctx?.stop();
});

async function as(who: string, method: string, url: string, body?: any) {
  if (!tokens[who]) {
    const email = who === 'author' ? 'ada@example.org' : `${who}@example.org`;
    const user = await ctx.User.findOne({ email });
    tokens[who] = ctx.tokenService.generateTokens({
      userId: String(user!._id),
      email,
      role: who === 'author' ? 'author' : 'reviewer',
    }).accessToken;
  }
  const isForm = body instanceof FormData;
  const res = await fetch(ctx.base + url, {
    method,
    headers: {
      Authorization: `Bearer ${tokens[who]}`,
      ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
    },
    body: isForm ? body : body && JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}

async function submit() {
  const form = new FormData();
  const fields = {
    articleType: 'case_report',
    title: 'A test paper about reviewing',
    abstract: 'Abstract text. '.repeat(10),
    keywords: JSON.stringify(['one', 'two', 'three']),
    submitter: JSON.stringify({
      name: AUTHOR,
      email: 'ada@example.org',
      phoneNumber: '+000 000',
      faculty: 'Pharmacology and Toxicology',
      affiliation: 'A University',
    }),
    coAuthors: JSON.stringify([
      {
        name: 'Co Person',
        email: 'coauthor@example.org',
        faculty: 'Haematology',
        affiliation: 'C University',
      },
    ]),
  };
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('manuscriptFile', new Blob(['words']), `${AUTHOR}.docx`);
  form.append('copyrightForm', new Blob(['signed']), 'form.pdf');
  const res = await ctx.call('POST', '/submit/manuscript', form, false);
  assert.equal(res.status, 201, res.body.message);
  return res.body.data.manuscriptId as string;
}

const file = (field: string) => {
  const form = new FormData();
  form.append(field, new Blob(['no names']), 'copy.docx');
  return form;
};
const blind = (id: string) =>
  ctx.call('PUT', `/admin/manuscripts/${id}/edit`, file('file'));
const assign = (id: string, body: object) =>
  ctx.call('POST', `/admin/assign-review/${id}`, body);
const reviewsOf = (id: string) =>
  Review.find({ manuscript: id }).populate('reviewer', 'email');
const emails = async (id: string) =>
  (await reviewsOf(id)).map((r: any) => r.reviewer.email.split('@')[0]);
const inList = async (id: string) =>
  (await ctx.call('GET', '/admin/decisions')).body.data.find(
    (m: any) => m._id === id
  );

async function review(id: string, who: string, reviewDecision: string) {
  const r = (await reviewsOf(id)).find(
    (x: any) => x.reviewer.email === `${who}@example.org`
  );
  const res = await as(who, 'POST', `/reviewsys/${r._id}/submit`, {
    reviewDecision,
    comments: { commentsForAuthor: 'Fine' },
    scores: {
      originality: 1,
      methodology: 1,
      clarity: 1,
      relevance: 1,
      literature: 1,
      results: 1,
      contribution: 1,
    },
  });
  assert.equal(res.status, 200, res.body.message);
}

let id: string;

test('a reviewer needs a copy without names, or a confirmation', async () => {
  id = await submit();
  const manual = {
    assignmentType: 'manual',
    reviewerId: String(people.other1._id),
  };
  for (const body of [{ assignmentType: 'automatic' }, manual]) {
    const res = await assign(id, body);
    assert.equal(res.status, 400);
    assert.match(res.body.message, NO_COPY);
  }
  assert.equal((await reviewsOf(id)).length, 0);

  const second = await submit();
  assert.equal(
    (await assign(second, { ...manual, confirmNoNames: true })).status,
    200
  );
  // An admin needs neither
  const admin = await ctx.User.findOne({ roles: 'admin' });
  const res = await assign(await submit(), {
    assignmentType: 'manual',
    reviewerId: String(admin!._id),
  });
  assert.equal(res.status, 200, res.body.message);
  await Review.deleteMany({});
});

test('manual assignment lists everyone, with notes', async () => {
  const res = await ctx.call(
    'GET',
    `/admin/assign-review/${id}/eligible-reviewers`
  );
  const notes = Object.fromEntries(
    res.body.data.map((u: any) => [u.email.split('@')[0], u])
  );
  assert.equal(notes.colleague.sameDepartment, true);
  assert.equal(notes.colleague.sameField, true);
  assert.equal(notes.coauthor.coAuthor, true);
  assert.equal(notes.other1.sameField, false);
  assert.ok(notes.admin);
  assert.ok(!notes.inactive && !notes.ada);
});

test('the author, a fourth place and a repeat are refused', async () => {
  await blind(id);
  const author = await ctx.User.findOne({ email: 'ada@example.org' });
  const ids = ['other1', 'other2', 'other3', 'same'].map((k) =>
    String(people[k]._id)
  );
  const manual = (reviewerIds: string[]) =>
    assign(id, { assignmentType: 'manual', reviewerIds });
  assert.equal((await manual([String(author!._id)])).status, 400);
  assert.equal((await manual(ids)).status, 400);
  assert.equal((await manual(ids.slice(0, 1))).status, 200);
  assert.equal((await manual(ids.slice(0, 2))).status, 400);
  assert.equal((await reviewsOf(id)).length, 1);
  await Review.deleteMany({ manuscript: id });
});

test('automatic assignment fills three places, same field first', async () => {
  const res = await assign(id, { assignmentType: 'automatic' });
  assert.equal(res.status, 200, res.body.message);
  assert.equal(res.body.data.reviewers.length, 3);
  const got = await emails(id);
  assert.ok(got.includes('same'));
  for (const no of ['colleague', 'coauthor', 'inactive']) {
    assert.ok(!got.includes(no), no);
  }
  const more = await assign(id, { assignmentType: 'automatic' });
  assert.equal(more.status, 400);

  const assignmentMail = ctx.mail.filter(
    (m) => m.subject.startsWith('A paper for you to review')
  );
  assert.ok(assignmentMail.length >= 3);
  for (const m of assignmentMail) assert.doesNotMatch(m.html, /Ada Writer/);
});

test('nothing sent to a reviewer names the author', async () => {
  const r = (await reviewsOf(id)).find(
    (x: any) => x.reviewer.email === 'same@example.org'
  );
  for (const url of [
    '/reviewsys/assignments',
    '/reviewsys/statistics',
    `/reviewsys/${r._id}`,
    `/reviewsys/${r._id}/with-history`,
    '/reviewer/dashboard',
  ]) {
    const res = await as('same', 'GET', url);
    assert.equal(res.status, 200, url);
    assert.doesNotMatch(
      JSON.stringify(res.body),
      /Ada|ada@|Co Person|submitter|coAuthors|originPdf|originalFilename|manuscriptNumber|copyrightForm|authorsAsEntered|C University/,
      url
    );
  }
});

test('a decision waits for all three, then two carry it', async () => {
  const [a, b, c] = await emails(id);
  await review(id, a, 'publishable');
  await review(id, b, 'not_publishable');
  assert.equal(await inList(id), undefined);

  await review(id, c, 'publishable_with_minor_revision');
  assert.deepEqual((await inList(id)).tally, {
    inFavour: 2,
    against: 1,
    required: 3,
    recommendation: 'publishable',
  });
  assert.equal(await Review.countDocuments({ reviewType: 'reconciliation' }), 0);

  const detail = await ctx.call('GET', `/admin/manuscript-reviews/${id}`);
  assert.equal(detail.body.data.tally.inFavour, 2);
  const all = await ctx.call('GET', '/admin/manuscript-reviews?limit=20');
  const row = all.body.data.find((m: any) => m._id === id);
  assert.equal(row.hasDiscrepancy, false);
  assert.equal(row.tally.recommendation, 'publishable');
  const papers = await ctx.call('GET', '/admin/manuscripts?limit=20');
  assert.equal(
    papers.body.data.find((m: any) => m._id === id).isReviewProcessCompleted,
    true
  );
});

test('a revision waits for its blind copy before reviewers get it', async () => {
  const [a, b] = await emails(id);
  const sent = await ctx.call(
    'POST',
    `/admin/manuscript-reviews/${id}/send-review`,
    {
      allowRevision: true,
      commentsForAuthor: 'Please revise',
      reviewerIds: [String(people[a]._id), String(people[b]._id)],
    }
  );
  assert.equal(sent.status, 200, sent.body.message);

  const res = await as(
    'author',
    'POST',
    `/revise-manuscript/${id}/submit-revision`,
    file('manuscriptFile')
  );
  assert.equal(res.status, 201, res.body.message);
  const revision = res.body.data.manuscriptId;
  assert.equal((await reviewsOf(revision)).length, 0);

  assert.equal((await blind(revision)).status, 200);
  assert.deepEqual((await emails(revision)).sort(), [a, b].sort());
  await blind(revision);
  assert.equal((await reviewsOf(revision)).length, 2);

  // Two were assigned, so two decide, and a split is left to the editor
  await review(revision, a, 'publishable');
  await review(revision, b, 'not_publishable');
  assert.deepEqual((await inList(revision)).tally, {
    inFavour: 1,
    against: 1,
    required: 2,
    recommendation: null,
  });
});

test('a file revised in place is hidden until its blind copy', async () => {
  const paper = await submit();
  await blind(paper);
  await assign(paper, {
    assignmentType: 'manual',
    reviewerId: String(people.other1._id),
  });
  await Manuscript.updateOne(
    { _id: paper },
    { revisedPdfFile: 'http://example.org/by-the-author.docx' }
  );
  const r = (await reviewsOf(paper))[0];
  const res = await as('other1', 'GET', `/reviewsys/${r._id}`);
  assert.equal(res.body.data.manuscript.revisedPdfFile, undefined);

  // Reassigning it needs the copy too, and changes nothing when refused
  const refused = await ctx.call('PUT', `/admin/reassign-review/${r._id}`, {
    assignmentType: 'automatic',
  });
  assert.equal(refused.status, 400);
  const kept = await ctx.User.findById(people.other1._id);
  assert.ok(kept!.assignedReviews!.some((x) => String(x) === paper));
  const done = await ctx.call('PUT', `/admin/reassign-review/${r._id}`, {
    assignmentType: 'automatic',
    confirmNoNames: true,
  });
  assert.equal(done.status, 200, done.body.message);
});

test('an override needs a reason but no reviews and no copy', async () => {
  const paper = await submit();
  const url = `/admin/override-decision/${paper}/override`;
  const none = await ctx.call('POST', url, { status: 'approved' });
  assert.equal(none.status, 400);
  const res = await ctx.call('POST', url, {
    status: 'approved',
    reason: 'The editor decided alone',
    silentUpdate: true,
  });
  assert.equal(res.status, 200, res.body.message);
  const saved = await Manuscript.findById(paper);
  assert.equal(saved.overrideHistory[0].reason, 'The editor decided alone');
});

test('a revision asked for by an override can be uploaded', async () => {
  for (const status of ['minor_revision', 'major_revision', 'rejected']) {
    const paper = await submit();
    await ctx.call('POST', `/admin/override-decision/${paper}/override`, {
      status,
      reason: 'The editor decided alone',
      silentUpdate: true,
    });
    const res = await as(
      'author',
      'POST',
      `/revise-manuscript/${paper}/submit-revision`,
      file('manuscriptFile')
    );
    if (status === 'rejected') {
      assert.equal(res.status, 400);
      continue;
    }
    assert.equal(res.status, 201, res.body.message);
    const revision = res.body.data.manuscriptId;
    assert.equal((await blind(revision)).status, 200);
    // No reviews were sent, so the editor chooses who reads it
    assert.equal((await reviewsOf(revision)).length, 0);
  }
});

test('the editor rewords a lone review and names the size of the revision', async () => {
  const paper = await submit();
  await blind(paper);
  await assign(paper, {
    assignmentType: 'manual',
    reviewerId: String(people.other2._id),
  });
  await review(paper, 'other2', 'publishable_with_major_revision');
  const sent = await ctx.call(
    'POST',
    `/admin/manuscript-reviews/${paper}/send-review`,
    {
      allowRevision: true,
      revisionType: 'minor',
      commentsForAuthor: 'In the words of the editor',
    }
  );
  assert.equal(sent.status, 200, sent.body.message);
  const saved = await Manuscript.findById(paper);
  assert.equal(saved.reviewComments.commentsForAuthor, 'In the words of the editor');
  assert.equal(saved.revisionType, 'minor');

  const res = await as(
    'author',
    'POST',
    `/revise-manuscript/${paper}/submit-revision`,
    file('manuscriptFile')
  );
  assert.equal(res.status, 201, res.body.message);
  const revision = await Manuscript.findById(res.body.data.manuscriptId);
  assert.equal(revision.revisionType, 'minor');
});

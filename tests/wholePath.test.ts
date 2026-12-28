import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startApp } from './helpers';

let ctx: Awaited<ReturnType<typeof startApp>>;
let volumeId: string;
let issueId: string;
const dirs = [
  'src/uploads/documents',
  'src/uploads/manual_articles',
  'private-uploads',
].map((d) => path.join(process.cwd(), d));
const list = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);
const existing = dirs.map((d) => new Set(list(d)));
const AUTHOR = 'writer@example.org';

before(async () => {
  ctx = await startApp();
  const Volume = (await import('../src/Publication/models/volume.model'))
    .default;
  const Issue = (await import('../src/Publication/models/issue.model')).default;
  const volume = await Volume.create({ volumeNumber: 1, year: 2026 });
  const issue = await Issue.create({
    volume: volume._id,
    issueNumber: 1,
    publishDate: new Date(),
  });
  volumeId = String(volume._id);
  issueId = String(issue._id);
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

async function call(
  method: string,
  url: string,
  token?: string,
  body?: object | FormData
) {
  const isForm = body instanceof FormData;
  const res = await fetch(ctx.base + url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
    },
    body: isForm ? body : body && JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}

async function ok(...args: Parameters<typeof call>) {
  const res = await call(...args);
  assert.ok(res.status < 300, `${args[1]}: ${res.body.message}`);
  return res.body;
}

const admin = () => ctx.accessToken;
const signIn = async (role: string, email: string, password: string) =>
  call('POST', `/auth/${role}-login`, undefined, { email, password });

async function submit() {
  const form = new FormData();
  const fields = {
    articleType: 'research_article',
    title: 'A test paper about the whole path',
    abstract: 'Abstract text. '.repeat(10),
    keywords: JSON.stringify(['one', 'two', 'three']),
    submitter: JSON.stringify({
      name: 'Ada <Writer>',
      email: AUTHOR,
      phoneNumber: '+000 000',
      faculty: 'Pharmacology and Toxicology',
      affiliation: 'A University',
    }),
  };
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('manuscriptFile', new Blob(['words']), 'mine.docx');
  form.append('copyrightForm', new Blob(['signed']), 'form.pdf');
  return (await ok('POST', '/submit/manuscript', undefined, form)).data;
}

const upload = (field: string, name: string, type?: string) => {
  const form = new FormData();
  form.append(field, new Blob(['%PDF-1.4'], { type }), name);
  return form;
};

let id: string;

test('submit, blind copy, three reviews, approve, pay, publish', async () => {
  const sent = await submit();
  id = sent.manuscriptId;
  assert.match(sent.manuscriptNumber, /^BMRGD-\d{4}-0001$/);
  assert.match(ctx.mail[0].html, /Ada &lt;Writer&gt;/);
  assert.equal(
    ctx.mail[0].subject,
    `We have received your paper (${sent.manuscriptNumber})`
  );

  await ok(
    'PUT',
    `/admin/manuscripts/${id}/edit`,
    admin(),
    upload('file', 'copy.docx')
  );

  const reviewers = await ctx.User.create(
    [1, 2, 3].map((n) => ({
      name: `Reviewer ${n}`,
      email: `r${n}@example.org`,
      password: 'test-password',
      role: 'reviewer',
      isActive: true,
      invitationStatus: 'added',
      faculty: 'Microbiology',
      affiliation: 'B University',
    }))
  );
  await ok('POST', `/admin/assign-review/${id}`, admin(), {
    assignmentType: 'automatic',
  });

  const votes = ['publishable', 'publishable', 'not_publishable'];
  for (const [i, reviewer] of reviewers.entries()) {
    const login = await signIn('reviewer', reviewer.email, 'test-password');
    const token = login.body.accessToken;
    const [review] = (await ok('GET', '/reviewsys/assignments', token)).data;
    await ok('POST', `/reviewsys/${review._id}/submit`, token, {
      reviewDecision: votes[i],
      comments: { commentsForAuthor: 'Noted' },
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
  }

  const [ready] = (await ok('GET', '/admin/decisions', admin())).data;
  assert.equal(ready.tally.recommendation, 'publishable');

  await ok('PUT', `/admin/decisions/${id}/status`, admin(), {
    status: 'approved',
  });
  await ok('PATCH', `/admin/manuscripts/${id}/payment`, admin(), {
    status: 'paid',
  });

  const pending = await ok(
    'GET',
    '/publication/publications/pending',
    admin()
  );
  const form = upload('pdfFile', 'final.pdf', 'application/pdf');
  form.append('volumeId', volumeId);
  form.append('issueId', issueId);
  const [article] = pending.data;
  await ok(
    'POST',
    `/publication/publications/${article._id}/publish`,
    admin(),
    form
  );

  const read = await ok('GET', `/publication/articles/${article._id}`);
  assert.equal(read.data.title, 'A test paper about the whole path');
  const file = new URL(read.data.pdfFile);
  const download = await fetch(
    ctx.base.replace('/api/v1', '') + file.pathname,
    { headers: { Origin: 'http://localhost:3000' } }
  );
  assert.equal(download.status, 200);
  // The dashboards fetch files from another origin
  assert.equal(
    download.headers.get('access-control-allow-origin'),
    'http://localhost:3000'
  );
  assert.equal(
    download.headers.get('cross-origin-resource-policy'),
    'cross-origin'
  );
  assert.equal(await download.text(), '%PDF-1.4');
});

test('an override publishes with no reviews at all', async () => {
  const { manuscriptId } = await submit();
  await ok(
    'POST',
    `/admin/override-decision/${manuscriptId}/override`,
    admin(),
    { status: 'approved', reason: 'The editor decided alone' }
  );
  await ok('PATCH', `/admin/manuscripts/${manuscriptId}/payment`, admin(), {
    status: 'waived',
    note: 'Invited paper',
  });
  const [article] = (
    await ok('GET', '/publication/publications/pending', admin())
  ).data;
  const form = upload('pdfFile', 'final.pdf', 'application/pdf');
  form.append('volumeId', volumeId);
  form.append('issueId', issueId);
  await ok(
    'POST',
    `/publication/publications/${article._id}/publish`,
    admin(),
    form
  );
});

test('a password reset ends old sessions', async () => {
  const author = await ctx.User.findOne({ email: AUTHOR }).select('+password');
  author!.password = 'old-password';
  author!.isActive = true;
  await author!.save();
  const old = (await signIn('author', AUTHOR, 'old-password')).body
    .accessToken;
  await ok('GET', '/author/dashboard', old);

  await ok('POST', '/auth/forgot-password', undefined, { email: AUTHOR });
  const token = ctx.mail[ctx.mail.length - 1].html.match(
    /reset-password\/([0-9a-f]{64})/
  )![1];
  await ok('POST', '/auth/reset-password', undefined, {
    token,
    password: 'new-password',
  });

  assert.equal((await call('GET', '/author/dashboard', old)).status, 401);
  assert.equal((await signIn('author', AUTHOR, 'new-password')).status, 200);
});

test('one account signs in as author and reviewer', async () => {
  await ok('POST', '/reviewer/add', admin(), {
    email: AUTHOR,
    name: 'Ada Writer',
    faculty: 'Pharmacology and Toxicology',
    affiliation: 'A University',
  });
  for (const role of ['author', 'reviewer']) {
    const res = await signIn(role, AUTHOR, 'new-password');
    assert.equal(res.status, 200, res.body.message);
    assert.equal(res.body.user.role, role);
  }
});

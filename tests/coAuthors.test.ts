import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers';

let ctx: Awaited<ReturnType<typeof startApp>>;
let Manuscript: any;
let IncompleteCoAuthor: any;
let original: any;
let revision: any;
let record: any;
let owner: string;
let stranger: string;

async function author(name: string) {
  const email = `${name}@example.org`;
  const user = await ctx.User.create({
    name,
    email,
    password: 'test-password',
    role: 'author',
    isActive: true,
  });
  const { accessToken } = ctx.tokenService.generateTokens({
    userId: String(user._id),
    email,
    role: 'author',
  });
  return { user, accessToken };
}

const as = async (
  token: string,
  method: string,
  url: string,
  body?: object
) => {
  const res = await fetch(`${ctx.base}/co-author${url}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
};

const details = {
  email: 'co@example.org',
  faculty: 'Pharmacy',
  affiliation: 'A University',
};

before(async () => {
  ctx = await startApp();
  Manuscript = (
    await import('../src/Manuscript_Submission/models/manuscript.model')
  ).default;
  IncompleteCoAuthor = (
    await import('../src/Manuscript_Submission/models/incompleteCoAuthor.model')
  ).default;

  const ada = await author('ada');
  owner = ada.accessToken;
  stranger = (await author('bayo')).accessToken;

  const paper = (number: string) =>
    Manuscript.create({
      manuscriptNumber: number,
      title: 'A paper with an unfinished co-author',
      abstract: 'Abstract text. '.repeat(10),
      keywords: ['one', 'two', 'three'],
      submitter: ada.user._id,
      pdfFile: 'http://localhost:5000/uploads/documents/a.docx',
      originalFilename: 'a.docx',
      fileSize: 1,
      fileType: 'application/msword',
    });
  original = await paper('BMRGD-2026-0001');
  record = await IncompleteCoAuthor.create({
    manuscript: original._id,
    name: 'Chi Coauthor',
  });
  // A revision lists the same unfinished co-author as the paper it replaces
  revision = await paper('BMRGD-2026-0001-R1');
  for (const m of [original, revision]) {
    await Manuscript.updateOne(
      { _id: m._id },
      { incompleteCoAuthors: [record._id] }
    );
  }
});

after(async () => {
  await ctx?.stop();
});

test('another author can neither see nor complete the co-authors', async () => {
  for (const paper of [original, revision]) {
    const seen = await as(
      stranger,
      'GET',
      `/manuscripts/${paper._id}/co-authors`
    );
    assert.equal(seen.status, 404);
    assert.doesNotMatch(JSON.stringify(seen.body), /Chi Coauthor/);
  }

  const saved = await as(stranger, 'PUT', `/co-authors/${record._id}`, details);
  assert.equal(saved.status, 404);
  assert.equal(
    (await IncompleteCoAuthor.findById(record._id)).email,
    undefined
  );
  assert.equal(await ctx.User.exists({ email: details.email }), null);
});

test('the submitter completes one, on the paper and its revision', async () => {
  const seen = await as(
    owner,
    'GET',
    `/manuscripts/${revision._id}/co-authors`
  );
  assert.equal(seen.status, 200);
  assert.equal(seen.body.data.incompleteCoAuthors[0].name, 'Chi Coauthor');

  const saved = await as(owner, 'PUT', `/co-authors/${record._id}`, details);
  assert.equal(saved.status, 200, saved.body.message);

  for (const paper of [original, revision]) {
    const m = await Manuscript.findById(paper._id).populate('coAuthors');
    assert.deepEqual(
      m.coAuthors.map((c: any) => c.email),
      [details.email],
      m.manuscriptNumber
    );
    assert.equal(m.incompleteCoAuthors.length, 0, m.manuscriptNumber);
  }
});

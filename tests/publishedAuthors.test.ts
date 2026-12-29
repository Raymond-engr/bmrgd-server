import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { startApp } from './helpers';

let ctx: Awaited<ReturnType<typeof startApp>>;
let Manuscript: any;
let Article: any;
const dirs = [
  'src/uploads/documents',
  'src/uploads/manual_articles',
  'src/uploads/article_pages',
  'private-uploads',
].map((d) => path.join(process.cwd(), d));
const list = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);
const existing = dirs.map((d) => new Set(list(d)));

before(async () => {
  ctx = await startApp();
  Manuscript = (
    await import('../src/Manuscript_Submission/models/manuscript.model')
  ).default;
  Article = (await import('../src/Articles/model/article.model')).default;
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

const complete = (name: string, faculty: string, affiliation: string) => ({
  name,
  email: `${name.split(' ')[0].toLowerCase()}@example.org`,
  faculty,
  affiliation,
});

function submit(coAuthors: object[], submitter: object = {}) {
  const form = new FormData();
  const fields = {
    articleType: 'case_report',
    title: 'A test paper about its authors',
    abstract: 'Abstract text. '.repeat(10),
    keywords: JSON.stringify(['one', 'two', 'three']),
    submitter: JSON.stringify({
      name: 'Ada Writer',
      email: 'ada@example.org',
      phoneNumber: '+000 000',
      faculty: 'Pharmacology',
      affiliation: 'A University',
      ...submitter,
    }),
    coAuthors: JSON.stringify(coAuthors),
  };
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('manuscriptFile', new Blob(['words']), 'paper.docx');
  form.append('copyrightForm', new Blob(['signed']), 'form.pdf');
  return ctx.call('POST', '/submit/manuscript', form, false);
}

test('a co-author needs an email, a department and an institution', async () => {
  const bo = complete('Bo Second', 'Haematology', 'B University');
  for (const [missing, reason] of [
    ['email', /co-author email/i],
    ['faculty', /co-author department/i],
    ['affiliation', /co-author institution/i],
  ] as const) {
    const res = await submit([{ ...bo, [missing]: undefined }]);
    assert.equal(res.status, 400, missing);
    assert.match(res.body.message, reason);
  }
  assert.equal(await Manuscript.countDocuments(), 0);
});

test('each author on a paper needs their own email', async () => {
  const bo = complete('Bo Second', 'Haematology', 'B University');
  for (const coAuthors of [
    // the submitter's address, however it is typed
    [{ ...bo, email: 'ADA@example.org' }],
    [
      bo,
      {
        ...complete('Chi Third', 'Pharmacology', 'A University'),
        email: bo.email,
      },
    ],
  ]) {
    const res = await submit(coAuthors);
    assert.equal(res.status, 400, JSON.stringify(coAuthors));
    assert.match(res.body.message, /own email/i);
  }
  assert.equal(await Manuscript.countDocuments(), 0);
});

const approve = (id: string) =>
  ctx.call('POST', `/admin/override-decision/${id}/override`, {
    status: 'approved',
    reason: 'test',
    silentUpdate: true,
  });

const printed = (article: any) => [
  article.author.name,
  ...article.coAuthors.map((c: any) => c.name),
];

let first: string;

test('the published record names every author and where each one works', async () => {
  const sent = await submit([
    complete('Bo Second', 'Haematology', 'B University'),
    complete('Chi Third', 'Pharmacology', 'A University'),
  ]);
  assert.equal(sent.status, 201, sent.body.message);
  const id = sent.body.data.manuscriptId;

  const approved = await approve(id);
  assert.equal(approved.status, 200, approved.body.message);
  first = id;

  const article = await Article.findOne({ manuscriptId: id }).populate(
    'author coAuthors'
  );
  assert.deepEqual(
    article.coAuthors.map((a: any) => a.name),
    ['Bo Second', 'Chi Third']
  );
  assert.deepEqual(
    [...article.affiliations],
    ['Pharmacology, A University', 'Haematology, B University']
  );
  // one mark for each author, in order, pointing into the list above
  assert.deepEqual([...article.authorMarks], [1, 2, 1]);
  assert.equal(article.correspondingAuthor, 'Ada Writer');
});

test('a later paper prints names as typed on it, not as the account has them', async () => {
  // Ada has moved and changed their name, and Bo's is now spelled out
  const sent = await submit(
    [complete('Bo Second', 'Haematology', 'B University')].map((bo) => ({
      ...bo,
      name: 'Boniface Second',
    })),
    {
      name: 'Ada Writer-Obi',
      faculty: 'Microbiology',
      affiliation: 'C University',
    }
  );
  assert.equal(sent.status, 201, sent.body.message);
  const id = sent.body.data.manuscriptId;
  assert.equal((await approve(id)).status, 200);
  // a published paper always sits in an issue, which its citation reads
  const volume = (
    await ctx.call('POST', '/publication/volumes', {
      volumeNumber: 1,
      year: 2026,
    })
  ).body.data;
  const issue = (
    await ctx.call('POST', '/publication/issues', {
      volume: volume?._id,
      volumeId: volume?._id,
      issueNumber: 1,
      publishDate: '2026-12-01',
    })
  ).body.data;
  await Article.updateMany(
    {},
    { isPublished: true, volume: volume._id, issue: issue._id }
  );

  const [before, after] = await Promise.all(
    [first, id].map((manuscriptId) => Article.findOne({ manuscriptId }))
  );
  const old = ['Ada Writer', 'Bo Second', 'Chi Third'];
  const now = ['Ada Writer-Obi', 'Boniface Second'];
  assert.equal(after.correspondingAuthor, now[0]);

  const get = async (url: string) => {
    const res = await ctx.call('GET', url, undefined, false);
    assert.equal(res.status, 200, url);
    return res.body;
  };
  // together in one list, where both papers share the same two accounts
  const listed = (await get('/publication/articles')).data;
  const of = (article: any) =>
    printed(listed.find((a: any) => a._id === String(article._id)));
  assert.deepEqual(of(before), old);
  assert.deepEqual(of(after), now);

  const one = await get(`/publication/articles/${after._id}`);
  assert.deepEqual(printed(one.data), now);

  const found = await get('/publication/articles/search?query=Boniface');
  assert.deepEqual(found.data.map(printed), [now]);

  const cited = JSON.stringify(
    await get(`/publication/articles/${after._id}/citation?format=apa`)
  );
  assert.match(cited, /Writer-Obi/);

  const User = ctx.User;
  const account = await User.findOne({ email: 'ada@example.org' });
  assert.equal(account?.name, 'Ada Writer');
});

test('a colleague in the department typed on the paper is not picked', async () => {
  const reviewer = (email: string, faculty: string, affiliation: string) =>
    ctx.User.create({
      name: email,
      email,
      faculty,
      affiliation,
      role: 'reviewer',
      roles: ['reviewer'],
      isActive: true,
      invitationStatus: 'added',
    });
  const now = await reviewer('now@example.org', 'Microbiology', 'C University');
  const was = await reviewer('was@example.org', 'Pharmacology', 'A University');
  const free = await reviewer('free@example.org', 'Anatomy', 'D University');

  const { pickReviewers } = await import(
    '../src/Review_System/services/reviewerMatching'
  );
  const later = await Manuscript.findOne({
    _id: { $ne: first },
    status: 'approved',
  });
  const picked = await pickReviewers(later, 3);
  assert.deepEqual(
    picked.map((u: any) => u.email),
    [free.email]
  );
  assert.ok(now && was);
});

test('a manual upload keeps the chosen order and what was typed for each author', async () => {
  // made in the opposite order to the one they are printed in
  const account = (name: string) =>
    ctx.User.create({
      name,
      email: `${name.toLowerCase()}@manual.example.org`,
      faculty: 'Anatomy',
      affiliation: 'E University',
      role: 'author',
      roles: ['author'],
    });
  const third = await account('Third');
  const second = await account('Second');
  const main = await account('Main');
  const issue = await mongoose.model('Issue').findOne();

  const upload = (coAuthors: any[], details: object[]) => {
    const form = new FormData();
    const fields = {
      title: 'A paper entered by hand',
      abstract: 'Abstract text. '.repeat(10),
      authorId: String(main._id),
      volumeId: String(issue.volume),
      issueId: String(issue._id),
      articleType: 'research_article',
      authorDetails: JSON.stringify(details),
    };
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    for (const c of coAuthors) form.append('coAuthorIds[]', String(c._id));
    form.append(
      'pdfFile',
      new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
      'paper.pdf'
    );
    return ctx.call('POST', '/publication/publications/manual', form);
  };
  const typed = (user: any, name: string, faculty: string, place: string) => ({
    user: String(user._id),
    name,
    faculty,
    affiliation: place,
  });

  for (const twice of [[second, second], [main]]) {
    const refused = await upload(twice, []);
    assert.equal(refused.status, 400);
    assert.match(refused.body.message, /once/i);
  }

  const res = await upload(
    [second, third],
    [
      typed(third, 'C Third', 'Surgery', 'F University'),
      typed(main, 'A Main', 'Pharmacology', 'E University'),
      typed(second, 'B Second', 'Pharmacology', 'E University'),
    ]
  );
  assert.equal(res.status, 201, res.body.message);
  const shown = (
    await ctx.call(
      'GET',
      `/publication/articles/${res.body.data._id}`,
      undefined,
      false
    )
  ).body.data;
  assert.deepEqual(printed(shown), ['A Main', 'B Second', 'C Third']);
  assert.deepEqual(shown.affiliations, [
    'Pharmacology, E University',
    'Surgery, F University',
  ]);
  assert.deepEqual(shown.authorMarks, [1, 1, 2]);
  assert.equal(shown.correspondingAuthor, 'A Main');

  // nothing typed: the account's own details stand
  const plain = await upload([third], []);
  assert.equal(plain.status, 201, plain.body.message);
  assert.deepEqual(plain.body.data.affiliations, ['Anatomy, E University']);
  assert.equal(plain.body.data.correspondingAuthor, 'Main');
});

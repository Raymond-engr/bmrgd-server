import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { startApp } from './helpers';

let ctx: Awaited<ReturnType<typeof startApp>>;
let volumeId: string;
let issueId: string;
const uploads = path.join(process.cwd(), 'src/uploads/manual_articles');
const listUploads = () => fs.readdirSync(uploads).filter((f) => f !== '.gitkeep');
const existing = new Set(listUploads());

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
  for (const f of listUploads()) {
    if (!existing.has(f)) fs.unlinkSync(path.join(uploads, f));
  }
  await ctx?.stop();
});

/** A submitted paper with one co-author, approved by the admin. */
async function approvedArticle(tag: string, articleType: string) {
  const Manuscript = (
    await import('../src/Manuscript_Submission/models/manuscript.model')
  ).default;
  const Article = (await import('../src/Articles/model/article.model')).default;
  const [author, coAuthor] = await ctx.User.create([
    { name: 'Main Author', email: `main-${tag}@example.org`, role: 'author' },
    { name: 'Co Author', email: `co-${tag}@example.org`, role: 'author' },
  ]);
  const m = await Manuscript.create({
    title: 'A test paper about publishing',
    abstract: 'Abstract text. '.repeat(10),
    keywords: ['one', 'two', 'three'],
    articleType,
    pdfFile: 'http://localhost:5000/uploads/documents/reviewers.docx',
    originalFilename: 'reviewers.docx',
    fileSize: 10,
    submitter: author._id,
    coAuthors: [coAuthor._id],
  });
  const res = await ctx.call('PUT', `/admin/decisions/${m._id}/status`, {
    status: 'approved',
  });
  assert.equal(res.status, 200, res.body.message);
  const fee = await ctx.call('PATCH', `/admin/manuscripts/${m._id}/payment`, {
    status: 'paid',
  });
  assert.equal(fee.status, 200, fee.body.message);
  return (await Article.findOne({ manuscriptId: m._id }))!;
}

function form(fields: Record<string, string> = {}, withPdf = true) {
  const data = new FormData();
  Object.entries({ volumeId, issueId, ...fields }).forEach(([k, v]) =>
    data.append(k, v)
  );
  if (withPdf) {
    data.append(
      'pdfFile',
      new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }),
      'final.pdf'
    );
  }
  return data;
}

const publish = (id: unknown, data: FormData) =>
  ctx.call('POST', `/publication/publications/${id}/publish`, data);

const queued = async (articleId: unknown) =>
  (
    await mongoose.connection
      .db!.collection('agendaJobs')
      .find({ 'data.articleId': String(articleId) })
      .toArray()
  )
    .map((j) => j.name)
    .sort();

test('the paper type is copied from the manuscript', async () => {
  const article = await approvedArticle('type', 'case_report');
  assert.equal(article.articleType, 'case_report');
});

test('publishing without a final PDF is refused', async () => {
  const article = await approvedArticle('nopdf', 'research_article');
  const res = await publish(article._id, form({}, false));
  assert.equal(res.status, 400);
  assert.match(res.body.message, /final PDF/);
});

test('publishing serves the final PDF and keeps the type', async () => {
  const article = await approvedArticle('pdf', 'short_communication');
  const res = await publish(article._id, form({ doiEnabled: 'false' }));
  assert.equal(res.status, 200, res.body.message);
  assert.match(res.body.data.pdfFile, /manual_articles\/\d+-final\.pdf$/);
  assert.equal(res.body.data.articleType, 'short_communication');
  assert.match(res.body.data.pdfSize, /^\d+ KB$/);
  assert.equal(res.body.data.publicationOptions.doiEnabled, false);
  assert.deepEqual(await queued(article._id), ['generate-indexing-metadata']);
});

test('services report what has credentials', async () => {
  const res = await ctx.call('GET', '/publication/services');
  assert.deepEqual(res.body.data, {
    doi: false,
    internetArchive: false,
    notifications: true,
  });
});

test('a service that is off is refused and no upload is left', async () => {
  const article = await approvedArticle('off', 'research_article');
  const before = listUploads().length;
  for (const key of ['doiEnabled', 'internetArchiveEnabled']) {
    const res = await publish(article._id, form({ [key]: 'true' }));
    assert.equal(res.status, 400);
    assert.match(res.body.message, /Not set up yet/);
  }
  assert.equal(listUploads().length, before);
});

test('a custom DOI skips only DOI registration', async () => {
  const article = await approvedArticle('doi', 'research_article');
  const res = await publish(
    article._id,
    form({
      customDOI: '10.0000/test',
      doiEnabled: 'true',
      emailNotificationEnabled: 'true',
    })
  );
  assert.equal(res.status, 200, res.body.message);
  assert.deepEqual(await queued(article._id), [
    'generate-indexing-metadata',
    'send-publication-notification',
  ]);
});

test('public responses give the main author email only', async () => {
  const article = await approvedArticle('mail', 'research_article');
  await publish(article._id, form());
  for (const url of [
    '/publication/articles',
    `/publication/articles/${article._id}`,
    `/publication/volumes/${volumeId}/issues/${issueId}/articles`,
    '/publication/current-issue',
    '/publication/articles/search?query=publishing',
    `/publication/articles/${article._id}/metadata`,
    `/publication/articles/${article._id}/citations`,
  ]) {
    const res = await ctx.call('GET', url, undefined, false);
    assert.equal(res.status, 200, url);
    const text = JSON.stringify(res.body);
    assert.doesNotMatch(text, /co-\w+@example\.org/, url);
  }
  const one = await ctx.call(
    'GET',
    `/publication/articles/${article._id}`,
    undefined,
    false
  );
  assert.equal(one.body.data.author.email, 'main-mail@example.org');
});

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers';

let ctx: Awaited<ReturnType<typeof startApp>>;

before(async () => {
  ctx = await startApp();
});
after(() => ctx?.stop());

async function makeManuscript(email: string) {
  const Manuscript = (
    await import('../src/Manuscript_Submission/models/manuscript.model')
  ).default;
  const author = await ctx.User.create({
    name: 'Test Author',
    email,
    role: 'author',
  });
  return Manuscript.create({
    title: 'A test paper about approval',
    abstract: 'Abstract text. '.repeat(10),
    keywords: ['one', 'two', 'three'],
    pdfFile: 'http://localhost:5000/uploads/documents/test.docx',
    originalFilename: 'test.docx',
    fileSize: 10,
    submitter: author._id,
  });
}

async function articleFor(manuscriptId: unknown) {
  const Article = (await import('../src/Articles/model/article.model')).default;
  return Article.findOne({ manuscriptId });
}

test('a normal approval saves and creates an unpublished article', async () => {
  const m = await makeManuscript('normal@example.org');
  const res = await ctx.call('PUT', `/admin/decisions/${m._id}/status`, {
    status: 'approved',
  });
  assert.equal(res.status, 200, res.body.message);
  const article = await articleFor(m._id);
  assert.ok(article, 'no article was created');
  assert.equal(article.isPublished, false);
});

test('an override approval returns 200 and creates the article', async () => {
  const m = await makeManuscript('override@example.org');
  const res = await ctx.call(
    'POST',
    `/admin/override-decision/${m._id}/override`,
    { status: 'approved', reason: 'Test', silentUpdate: true }
  );
  assert.equal(res.status, 200, res.body.message);
  assert.ok(await articleFor(m._id), 'no article was created');
});

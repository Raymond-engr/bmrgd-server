import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startApp } from './helpers';

let ctx: Awaited<ReturnType<typeof startApp>>;
let ids: { volumeId: string; issueId: string; authorId: string };
const folders = ['manual_articles', 'article_pages'].map((name) =>
  path.join(process.cwd(), 'src/uploads', name)
);
const list = (dir: string) =>
  fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => path.join(dir, f)) : [];
const existing = new Set(folders.flatMap(list));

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
  const author = await ctx.User.create({
    name: 'Past Author',
    email: 'past@example.org',
    role: 'author',
  });
  ids = {
    volumeId: String(volume._id),
    issueId: String(issue._id),
    authorId: String(author._id),
  };
});

after(async () => {
  for (const file of folders.flatMap(list)) {
    if (!existing.has(file)) fs.unlinkSync(file);
  }
  await ctx?.stop();
});

/** A one-page A4 PDF with a line of text. */
function pdf(text: string) {
  const stream = `BT /F1 24 Tf 72 760 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return String(at).padStart(10, '0');
  });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${o} 00000 n \n`).join('')}`;
  return `${out}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
}

const form = (content: string, fields: Record<string, string> = {}) => {
  const data = new FormData();
  Object.entries(fields).forEach(([k, v]) => data.append(k, v));
  data.append(
    'pdfFile',
    new Blob([content], { type: 'application/pdf' }),
    'paper.pdf'
  );
  return data;
};

const manual = async (content: string) => {
  const res = await ctx.call(
    'POST',
    '/publication/publications/manual',
    form(content, {
      title: 'A past paper',
      abstract: 'Abstract text. '.repeat(10),
      ...ids,
    })
  );
  assert.equal(res.status, 201, res.body.message);
  return res.body.data;
};

const fileFor = (url: string) =>
  path.join(process.cwd(), 'src', new URL(url).pathname);

/** A JPEG starts with these two bytes. */
const isJpeg = (url: string) =>
  fs.readFileSync(fileFor(url)).subarray(0, 2).toString('hex') === 'ffd8';

test('a manual upload gets a size and a picture that can be loaded', async () => {
  const article = await manual(pdf('First'));
  assert.equal(article.pdfSize, '1 KB');
  assert.match(article.firstPageImage, /\/uploads\/article_pages\/.+\.jpg$/);

  const { pathname } = new URL(article.firstPageImage);
  const served = await fetch(new URL(pathname, ctx.base));
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/jpeg');

  const listed = await ctx.call('GET', '/publication/articles', undefined, false);
  assert.equal(listed.body.data[0].firstPageImage, article.firstPageImage);
  assert.equal(listed.body.data[0].pdfSize, '1 KB');
});

test('replacing and deleting the PDF clears the old picture', async () => {
  const article = await manual(pdf('Old'));
  const url = `/publication/admin/articles/${article._id}`;

  const replaced = await ctx.call('PATCH', url, form(pdf('New')));
  assert.equal(replaced.status, 200, replaced.body.message);
  const next = replaced.body.data.firstPageImage;
  assert.notEqual(next, article.firstPageImage);
  assert.ok(isJpeg(next));
  assert.ok(!fs.existsSync(fileFor(article.firstPageImage)));

  assert.equal((await ctx.call('DELETE', url)).status, 200);
  assert.ok(!fs.existsSync(fileFor(next)));
});

test('a PDF that cannot be drawn is still published, with its size', async () => {
  const article = await manual('%PDF-1.4 broken');
  assert.equal(article.pdfSize, '1 KB');
  assert.equal(article.firstPageImage, undefined);
});

test('the backfill fills in an article saved without them', async () => {
  const Article = (await import('../src/Articles/model/article.model')).default;
  const { _id } = await manual(pdf('Existing'));
  await Article.updateOne(
    { _id },
    { $unset: { pdfSize: 1, firstPageImage: 1 } }
  );

  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  await promisify(execFile)(
    process.execPath,
    ['--require', 'ts-node/register', 'src/scripts/addPdfAssets.ts'],
    { env: process.env }
  );

  const article = await Article.findById(_id);
  assert.equal(article!.pdfSize, '1 KB');
  assert.ok(isJpeg(article!.firstPageImage!));
});

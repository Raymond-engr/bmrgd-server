import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startApp } from './helpers';

let ctx: Awaited<ReturnType<typeof startApp>>;
let Manuscript: any;
const dirs = ['src/uploads/documents', 'private-uploads'].map((d) =>
  path.join(process.cwd(), d)
);
const list = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);
const existing = dirs.map((d) => new Set(list(d)));
const year = new Date().getFullYear();

before(async () => {
  ctx = await startApp();
  Manuscript = (
    await import('../src/Manuscript_Submission/models/manuscript.model')
  ).default;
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

const fileCount = () => dirs.map((d) => list(d).length);

function paper(change: Record<string, any> = {}) {
  const fields: Record<string, any> = {
    articleType: 'case_report',
    title: 'A test paper about submitting',
    abstract: 'Abstract text. '.repeat(10),
    keywords: ['one', 'two', 'three'],
    submitter: {
      name: 'Ada Writer',
      email: 'ada@example.org',
      phoneNumber: '+000 000',
      faculty: 'Pharmacology',
      affiliation: 'A University',
    },
    coAuthors: [
      {
        name: 'Bo Second',
        email: 'bo@example.org',
        faculty: 'Haematology',
        affiliation: 'B University',
      },
    ],
    manuscriptName: 'Ada Writer paper.doc',
    copyrightName: 'Ada Writer form.pdf',
    ...change,
  };
  const { manuscriptName, manuscriptContent, copyrightName, ...body } = fields;
  const form = new FormData();
  for (const [key, value] of Object.entries(body)) {
    form.append(
      key,
      typeof value === 'string' ? value : JSON.stringify(value)
    );
  }
  form.append(
    'manuscriptFile',
    new Blob([manuscriptContent || 'words']),
    manuscriptName
  );
  if (copyrightName) {
    form.append('copyrightForm', new Blob(['signed']), copyrightName);
  }
  return form;
}

const submit = (form: FormData) =>
  ctx.call('POST', '/submit/manuscript', form, false);

const download = (url: string, signedIn = true) =>
  fetch(ctx.base + url, {
    headers: signedIn ? { Authorization: `Bearer ${ctx.accessToken}` } : {},
  });

let id: string;

test('a paper is saved with a number and nameless files', async () => {
  const res = await submit(paper());
  assert.equal(res.status, 201, res.body.message);
  assert.equal(res.body.data.manuscriptNumber, `BMRGD-${year}-0001`);
  assert.doesNotMatch(res.body.message, /24 hours/);
  id = res.body.data.manuscriptId;

  const m = await Manuscript.findById(id)
    .select('+copyrightFormName')
    .populate('submitter coAuthors');
  assert.equal(m.articleType, 'case_report');
  assert.equal(m.submitter.phoneNumber, '+000 000');
  assert.doesNotMatch(m.pdfFile, /Ada/i);
  assert.match(m.pdfFile, /uploads\/documents\/[0-9a-f-]{36}\.doc$/);
  assert.deepEqual(m.coAuthors.map((c: any) => c.name), ['Bo Second']);
  assert.ok(list(dirs[1]).includes(m.copyrightFormName));
  assert.ok(!list(dirs[0]).includes(m.copyrightFormName));

  const mail = ctx.mail.find((x) => x.to === 'ada@example.org')!;
  assert.match(mail.subject, /BMRGD-\d{4}-0001/);
  assert.match(mail.html, /Manuscript number: <strong>BMRGD-\d{4}-0001/);
});

test('only a signed-in admin can download the copyright form', async () => {
  const url = `/admin/manuscripts/${id}/copyright-form`;
  assert.equal((await download(url, false)).status, 401);
  const res = await download(url);
  assert.equal(res.status, 200);
  assert.match(
    res.headers.get('content-disposition')!,
    /0001-copyright-form\.pdf/
  );
  assert.equal(await res.text(), 'signed');
});

test('admin list, detail and search carry the number', async () => {
  for (const url of [
    '/admin/manuscripts',
    `/admin/manuscripts/${id}`,
    '/admin/manuscripts/search?query=0001',
  ]) {
    const res = await ctx.call('GET', url);
    const text = JSON.stringify(res.body);
    assert.match(text, /BMRGD-\d{4}-0001/, url);
    assert.match(text, /\+000 000/, url);
  }
});

test('the first original is kept private through later edits', async () => {
  const publicName = path.basename((await Manuscript.findById(id)).pdfFile);
  for (const copy of ['blind one', 'blind two']) {
    const form = new FormData();
    form.append('file', new Blob([copy]), 'copy.docx');
    const res = await ctx.call('PUT', `/admin/manuscripts/${id}/edit`, form);
    assert.equal(res.status, 200, res.body.message);
  }
  assert.ok(!list(dirs[0]).includes(publicName), 'original is still public');
  const m = await Manuscript.findById(id);
  assert.match(m.originPdfFile, /\/admin\/manuscripts\/\w+\/original$/);
  const res = await download(`/admin/manuscripts/${id}/original`);
  assert.equal(await res.text(), 'words');
});

test('a revision keeps the number and counts up', async () => {
  const m = await Manuscript.findById(id).populate('submitter');
  m.status = 'review_communicated';
  m.revisionAllowed = true;
  await m.save();
  await ctx.User.updateOne({ _id: m.submitter._id }, { isActive: true });
  const { accessToken } = ctx.tokenService.generateTokens({
    userId: String(m.submitter._id),
    email: m.submitter.email,
    role: 'author',
  });
  const form = new FormData();
  form.append('manuscriptFile', new Blob(['revised']), 'Ada Writer v2.docx');
  const res = await fetch(
    `${ctx.base}/revise-manuscript/${id}/submit-revision`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    }
  );
  const body: any = await res.json();
  assert.equal(res.status, 201, body.message);
  assert.equal(body.data.manuscriptNumber, `BMRGD-${year}-0001-R1`);
  const { revisionNumber } = await import(
    '../src/Manuscript_Submission/models/manuscriptNumber'
  );
  assert.equal(revisionNumber(`BMRGD-${year}-0001-R1`), `BMRGD-${year}-0001-R2`);
});

test('a refused paper says why and leaves no files', async () => {
  const before = fileCount();
  const cases: [Record<string, any>, RegExp][] = [
    [{ keywords: ['one', 'two'] }, /three to six/],
    [{ abstract: 'word '.repeat(251) }, /250 words/],
    [{ articleType: 'editorial' }, /type of paper/],
    [{ copyrightName: '' }, /copyright form/],
    [{ manuscriptName: 'paper.html' }, /Invalid file type/],
    [{ manuscriptContent: 'x'.repeat(11 * 1024 * 1024) }, /too large/],
  ];
  for (const [change, reason] of cases) {
    const res = await submit(paper(change));
    assert.equal(res.status, 400);
    assert.match(res.body.message, reason);
  }
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.deepEqual(fileCount(), before);
});

test('numbers count up and a missing ORCID is fine', async () => {
  const res = await submit(paper());
  assert.equal(res.body.data.manuscriptNumber, `BMRGD-${year}-0002`);
});

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers';

let ctx: Awaited<ReturnType<typeof startApp>>;
let Manuscript: any;

before(async () => {
  ctx = await startApp();
  Manuscript = (
    await import('../src/Manuscript_Submission/models/manuscript.model')
  ).default;
});
after(() => ctx?.stop());

async function paper(tag: string) {
  const author = await ctx.User.create({
    name: 'Main Author',
    email: `${tag}@example.org`,
    password: 'test-password',
    role: 'author',
    isActive: true,
  });
  const m = await Manuscript.create({
    manuscriptNumber: `BMRGD-2026-${tag}`,
    title: 'A test paper about the fee',
    abstract: 'Abstract text. '.repeat(10),
    keywords: ['one', 'two', 'three'],
    pdfFile: 'http://localhost:5000/uploads/documents/a.docx',
    originalFilename: 'a.docx',
    fileSize: 10,
    submitter: author._id,
  });
  return { id: String(m._id), author };
}

const fee = (id: string, body: object) =>
  ctx.call('PATCH', `/admin/manuscripts/${id}/payment`, body);
const payment = async (id: string) => (await Manuscript.findById(id)).payment;
const lastMail = () => ctx.mail[ctx.mail.length - 1] as any;

test('a normal approval makes the fee due and the email asks for it', async () => {
  const { id } = await paper('0001');
  assert.equal((await payment(id)).status, 'not_due');
  const res = await ctx.call('PUT', `/admin/decisions/${id}/status`, {
    status: 'approved',
  });
  assert.equal(res.status, 200, res.body.message);
  assert.equal((await payment(id)).status, 'due');
  const mail = lastMail();
  for (const text of [/₦60,000/, /\$150/, /BMRGD-2026-0001/, /receipt/]) {
    assert.match(mail.html, text);
  }
  assert.match(mail.html, /editors will send you the payment details/);
  assert.equal(mail.replyTo, 'support@example.org');
});

test('an override makes it due, with the account details if set', async () => {
  process.env.PAYMENT_DETAILS_NGN = 'Test <Bank>\nAccount 000';
  process.env.PAYMENT_DETAILS_USD = 'Dollar account 111';
  const { id } = await paper('0002');
  const res = await ctx.call(
    'POST',
    `/admin/override-decision/${id}/override`,
    { status: 'approved', reason: 'Test' }
  );
  assert.equal(res.status, 200, res.body.message);
  assert.equal((await payment(id)).status, 'due');
  assert.match(lastMail().html, /Test &lt;Bank&gt;<br>Account 000/);
  assert.match(lastMail().html, /Dollar account 111/);
  assert.doesNotMatch(lastMail().html, /editors will send/);
});

test('waiving needs a note, is kept, and the author cannot read it', async () => {
  const { id, author } = await paper('0003');
  assert.equal((await fee(id, { status: 'waived' })).status, 400);
  assert.equal((await fee(id, { status: 'free' })).status, 400);
  assert.equal(
    (await fee(id, { status: 'waived', note: 'Board member' })).status,
    200
  );
  assert.equal((await fee(id, { status: 'paid' })).status, 200);
  const saved = await payment(id);
  assert.equal(saved.status, 'paid');
  assert.equal(saved.history.length, 2);
  assert.equal(saved.history[0].note, 'Board member');

  const list = await ctx.call('GET', '/admin/manuscripts?limit=20');
  assert.equal(
    list.body.data.find((m: any) => m._id === id).payment.status,
    'paid'
  );

  // Already settled, so approval asks for nothing
  await ctx.call('PUT', `/admin/decisions/${id}/status`, {
    status: 'approved',
  });
  assert.equal((await payment(id)).status, 'paid');
  assert.doesNotMatch(lastMail().html, /fee is now due/);

  const { accessToken } = ctx.tokenService.generateTokens({
    userId: String(author._id),
    email: author.email,
    role: 'author',
  });
  for (const url of ['/author/dashboard', `/author/manuscripts/${id}`]) {
    const res = await fetch(ctx.base + url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    assert.equal(res.status, 200, url);
    const text = await res.text();
    assert.match(text, /"status":"paid"/);
    assert.doesNotMatch(text, /Board member|updatedBy/);
  }
});

test('publishing waits for the fee', async () => {
  const { id } = await paper('0004');
  await ctx.call('PUT', `/admin/decisions/${id}/status`, {
    status: 'approved',
  });
  const Article = (await import('../src/Articles/model/article.model')).default;
  const article = await Article.findOne({ manuscriptId: id });
  const Volume = (await import('../src/Publication/models/volume.model'))
    .default;
  const Issue = (await import('../src/Publication/models/issue.model')).default;
  const volume = await Volume.create({ volumeNumber: 1, year: 2026 });
  const issue = await Issue.create({
    volume: volume._id,
    issueNumber: 1,
    publishDate: new Date(),
  });
  const form = new FormData();
  form.append('volumeId', String(volume._id));
  form.append('issueId', String(issue._id));
  form.append(
    'pdfFile',
    new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
    'final.pdf'
  );
  const res = await ctx.call(
    'POST',
    `/publication/publications/${article!._id}/publish`,
    form
  );
  assert.equal(res.status, 400);
  assert.match(res.body.message, /paid or waived/);
});

const message = {
  topic: 'my_paper',
  name: 'A <b>Sender</b>',
  email: 'sender@example.org',
  manuscriptNumber: 'BMRGD-2026-0001',
  message: 'Hello <script>x</script>\nSecond line',
  website: '',
};
const contact = (change: object = {}) =>
  ctx.call('POST', '/contact', { ...message, ...change }, false);

test('the contact form sends once, escaped, and is limited', async () => {
  const before = ctx.mail.length;
  assert.equal((await contact()).status, 200);
  const mail = lastMail();
  assert.equal(mail.to, 'support@example.org');
  assert.equal(mail.replyTo.address, 'sender@example.org');
  assert.match(mail.html, /&lt;script&gt;x&lt;\/script&gt;<br>Second line/);
  assert.doesNotMatch(mail.html, /<b>Sender/);

  // A bot is told nothing, and nothing is sent
  assert.equal((await contact({ website: 'spam' })).status, 200);
  assert.equal(ctx.mail.length, before + 1);

  assert.equal((await contact({ manuscriptNumber: '' })).status, 400);
  assert.equal((await contact({ topic: 'other' })).status, 400);
  assert.equal(
    (await contact({ topic: 'collaboration', institution: 'B' })).status,
    200
  );
  assert.equal((await contact()).status, 429);
});

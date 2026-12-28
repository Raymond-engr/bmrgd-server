import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startApp } from './helpers';

let ctx: Awaited<ReturnType<typeof startApp>>;

before(async () => {
  ctx = await startApp();
});
after(() => ctx?.stop());

const NO_MATCH = 'That email and password do not match.';

async function call(
  method: string,
  url: string,
  body?: object,
  token?: string,
  cookie?: string
) {
  const res = await fetch(ctx.base + url, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: res.status,
    body: (await res.json()) as any,
    cookie: res.headers.get('set-cookie')?.split(';')[0],
  };
}

const signIn = (role: string, email: string, password: string) =>
  call('POST', `/auth/${role}-login`, { email, password });

const mailTo = (email: string) => ctx.mail.filter((m) => m.to === email);

async function author(email: string, password = 'first-password') {
  return ctx.User.create({
    name: 'Someone',
    email,
    password,
    role: 'author',
    isActive: true,
  });
}

test('a wrong email and a wrong password get the same answer', async () => {
  await author('same@example.org');
  for (const [email, password] of [
    ['nobody@example.org', 'first-password'],
    ['same@example.org', 'wrong'],
  ]) {
    const res = await signIn('author', email, password);
    assert.equal(res.status, 401);
    assert.equal(res.body.message, NO_MATCH);
  }
});

test('one account signs in as author and reviewer', async () => {
  const user = await author('both@example.org');
  assert.equal((await signIn('reviewer', user.email, 'first-password')).status, 401);

  const added = await ctx.call('POST', '/reviewer/add', {
    email: user.email,
    name: 'Someone',
    faculty: 'Pharmacology',
    affiliation: 'A University',
  });
  assert.equal(added.status, 201, added.body.message);
  const mail = mailTo(user.email);
  assert.equal(mail.length, 1);
  assert.match(mail[0].html, /reviewer\/login/);
  assert.doesNotMatch(mail[0].subject, /Credentials/);

  const asAuthor = await signIn('author', user.email, 'first-password');
  const asReviewer = await signIn('reviewer', user.email, 'first-password');
  assert.equal(asReviewer.status, 200, asReviewer.body.message);
  assert.equal(asReviewer.body.user.role, 'reviewer');
  assert.deepEqual(asReviewer.body.user.roles, ['author', 'reviewer']);

  const dash = (url: string, token: string) =>
    call('GET', url, undefined, token);
  assert.equal(
    (await dash('/author/dashboard', asAuthor.body.accessToken)).status,
    200
  );
  assert.equal(
    (await dash('/reviewer/dashboard', asReviewer.body.accessToken)).status,
    200
  );
  // a token only works as the role it was signed in as
  assert.equal(
    (await dash('/reviewer/dashboard', asAuthor.body.accessToken)).status,
    403
  );
  // and the account's first role is not overwritten
  assert.equal((await ctx.User.findById(user._id))!.role, 'author');

  const listed = await ctx.call('GET', '/reviewer');
  assert.match(JSON.stringify(listed.body), /both@example\.org/);

  const removed = await ctx.call('DELETE', `/reviewer/${user._id}`);
  assert.equal(removed.status, 200, removed.body.message);
  assert.deepEqual([...(await ctx.User.findById(user._id))!.roles], ['author']);
  assert.equal(
    (await dash('/reviewer/dashboard', asReviewer.body.accessToken)).status,
    403
  );
  assert.equal((await signIn('author', user.email, 'first-password')).status, 200);
});

test('sending details again does not change a password', async () => {
  const user = await author('keep@example.org');
  const res = await ctx.call(
    'POST',
    `/admin/author-management/authors/${user._id}/send-credentials`
  );
  assert.equal(res.status, 200, res.body.message);
  assert.match(mailTo(user.email)[0].html, /author\/login/);
  assert.equal((await signIn('author', user.email, 'first-password')).status, 200);
});

test('a reset link works once and ends other sessions', async () => {
  const user = await author('reset@example.org');
  const before = await signIn('author', user.email, 'first-password');

  const unknown = await call('POST', '/auth/forgot-password', {
    email: 'nobody@example.org',
  });
  const known = await call('POST', '/auth/forgot-password', {
    email: user.email,
  });
  assert.equal(known.status, 200);
  assert.deepEqual(known.body, unknown.body);

  await new Promise((resolve) => setTimeout(resolve, 200));
  const token = mailTo(user.email)[0].html.match(
    /reset-password\/([0-9a-f]{64})/
  )![1];
  const stored = await mongoose.connection
    .collection('Users')
    .findOne({ email: user.email });
  assert.notEqual(stored!.resetTokenHash, token);

  assert.equal((await call('GET', `/auth/reset-password/${token}`)).status, 200);
  const short = await call('POST', '/auth/reset-password', {
    token,
    password: 'short',
  });
  assert.equal(short.status, 400);
  const done = await call('POST', '/auth/reset-password', {
    token,
    password: 'second-password',
  });
  assert.equal(done.status, 200, done.body.message);
  assert.equal((await call('GET', `/auth/reset-password/${token}`)).status, 410);
  const again = await call('POST', '/auth/reset-password', {
    token,
    password: 'third-password',
  });
  assert.equal(again.status, 410);

  assert.equal((await signIn('author', user.email, 'first-password')).status, 401);
  assert.equal((await signIn('author', user.email, 'second-password')).status, 200);
  const stale = await call(
    'GET',
    '/author/dashboard',
    undefined,
    before.body.accessToken
  );
  assert.equal(stale.status, 401);
  const refreshed = await call(
    'POST',
    '/auth/refresh-token',
    undefined,
    undefined,
    before.cookie
  );
  assert.equal(refreshed.status, 401);
});

test('a submission by a reviewer adds the author role', async () => {
  const user = await ctx.User.create({
    name: 'Rev',
    email: 'rev@example.org',
    password: 'first-password',
    role: 'reviewer',
    isActive: true,
  });
  const userService = (await import('../src/services/user.service')).default;
  await userService.findOrCreateUser(
    user.email,
    'Rev',
    'F',
    'A',
    new mongoose.Types.ObjectId()
  );
  assert.deepEqual(
    [...(await ctx.User.findById(user._id))!.roles],
    ['reviewer', 'author']
  );
});

test('a new reviewer is invited, completes the profile and signs in', async () => {
  const email = 'new@example.org';
  const invited = await ctx.call('POST', '/reviewer/invite', { email });
  assert.equal(invited.status, 200, invited.body.message);
  const token = mailTo(email)[0].html.match(/invite\/([0-9a-f]{64})/)![1];

  const done = await call('POST', `/reviewer/complete-profile/${token}`, {
    name: 'New Reviewer',
    faculty: 'Pharmacology',
    affiliation: 'A University',
  });
  assert.equal(done.status, 200, done.body.message);
  const user = await ctx.User.findOne({ email }).select('+password');
  assert.deepEqual([...user!.roles], ['reviewer']);
  assert.ok(user!.password && user!.isActive);
  assert.equal(mailTo(email).length, 2);

  const again = await ctx.call('POST', '/reviewer/invite', { email });
  assert.equal(again.status, 400);
});

test('older accounts get roles from their one role', async () => {
  const users = mongoose.connection.collection('Users');
  await users.insertOne({ email: 'old@example.org', role: 'reviewer' });
  const connectDB = (await import('../src/db/database')).default;
  await connectDB();
  const old = await users.findOne({ email: 'old@example.org' });
  assert.deepEqual(old!.roles, ['reviewer']);
});

// Runs the real app against an in-memory MongoDB. No email leaves the machine.
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

export async function startApp() {
  const mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    // The error handler sends no reply under any other value.
    NODE_ENV: 'development',
    MONGODB_URI: mongo.getUri('bmrgd-test'),
    FRONTEND_URL: 'http://localhost:3000',
    API_URL: 'http://localhost:5000',
    LOG_LEVEL: 'error',
    JWT_ACCESS_SECRET: 'test-access',
    JWT_REFRESH_SECRET: 'test-refresh',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '1',
    SMTP_USER: 'test',
    SMTP_PASS: 'test',
    EMAIL_FROM: 'journal@example.org',
    SUPPORT_EMAIL: 'support@example.org',
    REVIEWER_EMAILS: 'reviewer@example.org',
    ADMIN_NAME: 'Admin',
    ADMIN_EMAIL: 'admin@example.org',
    ADMIN_PASSWORD: 'test-password',
  });
  // Empty, not deleted, so a local .env cannot switch a service on.
  for (const k of [
    'PAYMENT_DETAILS_NGN',
    'PAYMENT_DETAILS_USD',
    'CROSSREF_USERNAME',
    'CROSSREF_PASSWORD',
    'CROSSREF_DOI_PREFIX',
    'INTERNET_ARCHIVE_ACCESS_KEY',
    'INTERNET_ARCHIVE_SECRET_KEY',
  ]) {
    process.env[k] = '';
  }

  // Imported only now, because these modules read the environment as they load.
  await mongoose.connect(process.env.MONGODB_URI!);
  const app = (await import('../src/app')).default;
  const agenda = (await import('../src/config/agenda')).default;
  const emailService = (await import('../src/services/email.service')).default;
  const tokenService = (await import('../src/services/token.service')).default;
  const User = (await import('../src/model/user.model')).default;

  // Keep every message here instead of sending it
  const mail: { to: string; subject: string; html: string }[] = [];
  (emailService as any).transporter.sendMail = async (message: any) => {
    mail.push(message);
  };

  const server: Server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;

  const admin = await User.create({
    name: 'Test Admin',
    email: 'admin@example.org',
    password: 'test-password',
    role: 'admin',
    isActive: true,
  });
  const { accessToken } = tokenService.generateTokens({
    userId: String(admin._id),
    email: admin.email,
    role: 'admin',
  });

  const call = async (
    method: string,
    url: string,
    body?: object | FormData,
    auth = true
  ) => {
    const isForm = body instanceof FormData;
    const res = await fetch(base + url, {
      method,
      headers: {
        ...(auth ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
      },
      body: isForm ? body : body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: JSON.parse(text) };
  };

  const stop = async () => {
    server.closeAllConnections();
    server.close();
    await agenda.stop();
    await agenda.close({ force: true }).catch(() => undefined);
    await mongoose.disconnect();
    await mongo.stop();
  };

  return { call, stop, User, mail, base, accessToken, tokenService };
}

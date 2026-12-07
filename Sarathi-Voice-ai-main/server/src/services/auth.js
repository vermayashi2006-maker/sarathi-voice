import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { AppError, conflict, unauthorized, badRequest } from '../middleware/errorHandler.js';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const COST = env.isTest ? 4 : 12;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
// Compared against when the email is unknown, so response time does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', COST);

const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, businessId: u.businessId });

async function issueTokens(user) {
  const accessToken = jwt.sign({ sub: user.id, bid: user.businessId }, env.JWT_ACCESS_SECRET, { expiresIn: env.JWT_ACCESS_TTL });
  const refreshToken = crypto.randomBytes(48).toString('base64url');
  await prisma.refreshToken.create({
    data: { userId: user.id, tokenHash: sha(refreshToken), expiresAt: new Date(Date.now() + env.JWT_REFRESH_TTL_DAYS * 86400_000) },
  });
  return { accessToken, refreshToken, user: publicUser(user) };
}

export async function register({ email, password, name, shopName, phone }) {
  email = email.trim().toLowerCase();
  if (await prisma.user.findUnique({ where: { email } })) throw conflict('Is email se account pehle se hai.', 'EMAIL_EXISTS');
  const passwordHash = await bcrypt.hash(password, COST);
  const user = await prisma.$transaction(async (tx) => {
    const business = await tx.business.create({ data: { name: shopName, ownerName: name, phone: phone || null } });
    return tx.user.create({ data: { businessId: business.id, email, name, passwordHash } });
  });
  return issueTokens(user);
}

export async function login({ email, password }) {
  email = email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (user?.lockedUntil && user.lockedUntil > new Date()) {
    throw new AppError(429, 'ACCOUNT_LOCKED', 'Bahut zyada galat attempts. 15 minute baad try karein.');
  }
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) {
    if (user) {
      const fails = user.failedLogins + 1;
      await prisma.user.update({
        where: { id: user.id },
        data: fails >= MAX_FAILS ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MS) } : { failedLogins: fails },
      });
    }
    throw unauthorized('Email ya password galat hai.', 'BAD_CREDENTIALS');
  }
  if (user.failedLogins || user.lockedUntil) await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
  return issueTokens(user);
}

// Rotating refresh tokens. Presenting an already-used token revokes the whole token family (theft signal).
export async function refresh(refreshToken) {
  const row = await prisma.refreshToken.findUnique({ where: { tokenHash: sha(refreshToken) }, include: { user: true } });
  if (!row) throw unauthorized('Session invalid hai. Dobara login karein.', 'INVALID_REFRESH');
  const claim = await prisma.refreshToken.updateMany({ where: { id: row.id, revokedAt: null, expiresAt: { gt: new Date() } }, data: { revokedAt: new Date() } });
  if (claim.count !== 1) {
    if (row.revokedAt) await prisma.refreshToken.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    throw unauthorized('Session expire ho gaya. Dobara login karein.', 'INVALID_REFRESH');
  }
  return issueTokens(row.user);
}

export async function logout(refreshToken) {
  if (refreshToken) await prisma.refreshToken.updateMany({ where: { tokenHash: sha(refreshToken), revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function me(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { business: true } });
  if (!user) throw unauthorized('Account nahi mila.', 'NO_USER');
  return { user: publicUser(user), business: user.business };
}

// No email provider is wired up: in development/test the token is returned (and logged) so the flow can be
// exercised end to end. In production it is only logged server-side. Plug a mailer in at the marked line.
export async function forgotPassword(email) {
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  const out = { message: 'Agar ye email registered hai to reset instructions bhej di gayi hain.' };
  if (!user) return out;
  const token = crypto.randomBytes(32).toString('hex');
  await prisma.user.update({ where: { id: user.id }, data: { resetTokenHash: sha(token), resetExpires: new Date(Date.now() + 3600_000) } });
  // TODO(email provider): send `token` to user.email here.
  if (!env.isProd) {
    logger.info({ email: user.email }, `[DEV] password reset token: ${token}`);
    out.devToken = token;
  }
  return out;
}

export async function resetPassword(token, password) {
  const user = await prisma.user.findFirst({ where: { resetTokenHash: sha(token), resetExpires: { gt: new Date() } } });
  if (!user) throw badRequest('Reset link galat ya expire ho gaya hai.', 'INVALID_RESET_TOKEN');
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(password, COST), resetTokenHash: null, resetExpires: null, failedLogins: 0, lockedUntil: null } }),
    prisma.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
  return { message: 'Password badal diya gaya. Ab login karein.' };
}

export async function changePassword(userId, current, next) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !(await bcrypt.compare(current, user.passwordHash))) throw unauthorized('Purana password galat hai.', 'BAD_CREDENTIALS');
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { passwordHash: await bcrypt.hash(next, COST) } }),
    prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
  return { message: 'Password badal diya gaya. Dobara login karein.' };
}

export async function deleteAccount(userId, businessId, password) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw unauthorized('Password galat hai.', 'BAD_CREDENTIALS');
  await prisma.business.delete({ where: { id: businessId } }); // cascades to every business record and user
  return { deleted: true };
}

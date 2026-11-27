import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { FastifyReply, FastifyRequest } from 'fastify';
import '@fastify/cookie'; // type augmentation for reply.setCookie / req.cookies
import { env, isProd } from './env.js';
import { prisma } from './db.js';

const ACCESS_TTL = '15m';
const REFRESH_TTL_DAYS = 30;
export const REFRESH_COOKIE = 'vs_refresh';
const REUSE_GRACE_MS = 30_000;

export interface AccessClaims {
  sub: string;
  username: string;
}

export function signAccess(user: { id: string; username: string }) {
  return jwt.sign({ sub: user.id, username: user.username } satisfies AccessClaims, env.JWT_ACCESS_SECRET, {
    expiresIn: ACCESS_TTL,
  });
}

export function verifyAccess(token: string): AccessClaims {
  return jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessClaims;
}

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

/** Issue a rotating refresh token, stored hashed in the DB and sent as an httpOnly cookie. */
export async function issueRefresh(reply: FastifyReply, userId: string, userAgent = '') {
  const raw = crypto.randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 864e5);
  await prisma.refreshToken.create({
    data: { userId, tokenHash: sha256(raw), userAgent: userAgent.slice(0, 200), expiresAt },
  });
  const signed = jwt.sign({ sub: userId, t: raw }, env.JWT_REFRESH_SECRET, { expiresIn: `${REFRESH_TTL_DAYS}d` });
  reply.setCookie(REFRESH_COOKIE, signed, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/api/auth',
    expires: expiresAt,
  });
}

/** Validate + revoke a refresh token. Returns the userId on success. Detects reuse. */
export async function consumeRefresh(signed: string | undefined): Promise<string | null> {
  if (!signed) return null;
  let payload: { sub: string; t: string };
  try {
    payload = jwt.verify(signed, env.JWT_REFRESH_SECRET) as typeof payload;
  } catch {
    return null;
  }
  const row = await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(payload.t) } });
  if (!row || row.userId !== payload.sub) return null;
  if (row.expiresAt < new Date()) return null;
  if (row.revokedAt) {
    // A page reloaded mid-refresh can resend the token it was just replacing.
    // Allow that briefly, but only while the session it rotated into is still
    // alive: after logout or theft detection there is no live successor, so the
    // grace never resurrects a session.
    if (Date.now() - row.revokedAt.getTime() < REUSE_GRACE_MS) {
      const successor = await prisma.refreshToken.findFirst({
        where: { userId: row.userId, revokedAt: null, expiresAt: { gt: new Date() }, createdAt: { gte: row.revokedAt } },
        select: { id: true },
      });
      if (successor) return row.userId;
    }
    // Real reuse → likely theft. Kill every session for this user.
    await prisma.refreshToken.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    return null;
  }
  // Atomic claim, so two parallel refreshes can't both rotate the same token.
  const claimed = await prisma.refreshToken.updateMany({ where: { id: row.id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (claimed.count === 0) return row.userId; // lost the race within the same instant → same as grace case
  return row.userId;
}

export async function revokeRefresh(signed: string | undefined) {
  if (!signed) return;
  try {
    const payload = jwt.verify(signed, env.JWT_REFRESH_SECRET) as { t: string };
    await prisma.refreshToken.updateMany({ where: { tokenHash: sha256(payload.t) }, data: { revokedAt: new Date() } });
  } catch {
    /* ignore */
  }
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AccessClaims;
  }
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
  if (!token) return reply.code(401).send({ error: 'Not authenticated' });
  try {
    req.user = verifyAccess(token);
  } catch {
    return reply.code(401).send({ error: 'Token expired' });
  }
}

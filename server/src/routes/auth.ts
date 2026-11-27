import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { z } from 'zod';
import { prisma, publicUserSelect } from '../db.js';
import { REFRESH_COOKIE, consumeRefresh, issueRefresh, revokeRefresh, signAccess } from '../auth.js';

export const USERNAME_RE = /^[a-z0-9_.]{3,20}$/;

const meSelect = {
  ...publicUserSelect,
  email: true,
  wrappedPrivKey: true,
  keySalt: true,
  keyIv: true,
} as const;

const b64 = z.string().min(8).max(20000);

const registerBody = z.object({
  email: z.string().email().max(254).transform((s) => s.toLowerCase().trim()),
  username: z
    .string()
    .transform((s) => s.toLowerCase().trim())
    .refine((s) => USERNAME_RE.test(s), '3–20 chars: letters, numbers, _ and .'),
  displayName: z.string().trim().min(1).max(32),
  authKey: b64, // PBKDF2(password) computed in the browser; the real password never leaves the device
  publicKey: b64,
  wrappedPrivKey: b64,
  keySalt: b64,
  keyIv: z.string().min(8).max(64),
});

const loginBody = z.object({
  email: z.string().email().transform((s) => s.toLowerCase().trim()),
  authKey: b64,
});

export async function authRoutes(app: FastifyInstance) {
  const strict = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  app.get('/api/auth/username-available', async (req) => {
    const u = String((req.query as { u?: string }).u ?? '').toLowerCase();
    if (!USERNAME_RE.test(u)) return { available: false, reason: 'invalid' };
    const exists = await prisma.user.findUnique({ where: { username: u }, select: { id: true } });
    return { available: !exists };
  });

  app.post('/api/auth/register', strict, async (req, reply) => {
    const parsed = registerBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
    const { authKey, ...data } = parsed.data;

    const clash = await prisma.user.findFirst({
      where: { OR: [{ email: data.email }, { username: data.username }] },
      select: { email: true },
    });
    if (clash) {
      return reply
        .code(409)
        .send({ error: clash.email === data.email ? 'Email is already registered' : 'Username is taken' });
    }

    const user = await prisma.user.create({
      data: { ...data, authHash: await argon2.hash(authKey, { type: argon2.argon2id }) },
      select: meSelect,
    });
    await issueRefresh(reply, user.id, req.headers['user-agent']);
    return { accessToken: signAccess(user), user };
  });

  app.post('/api/auth/login', strict, async (req, reply) => {
    const parsed = loginBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid email or password' });
    const found = await prisma.user.findUnique({ where: { email: parsed.data.email } });
    // Always run a verify to avoid leaking which emails exist via timing.
    const ok = found
      ? await argon2.verify(found.authHash, parsed.data.authKey)
      : (await argon2.hash('dummy'), false);
    if (!found || !ok) return reply.code(401).send({ error: 'Invalid email or password' });

    const user = await prisma.user.findUniqueOrThrow({ where: { id: found.id }, select: meSelect });
    await issueRefresh(reply, user.id, req.headers['user-agent']);
    return { accessToken: signAccess(user), user };
  });

  app.post('/api/auth/refresh', async (req, reply) => {
    const userId = await consumeRefresh(req.cookies[REFRESH_COOKIE]);
    if (!userId) {
      reply.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
      return reply.code(401).send({ error: 'Session expired' });
    }
    const user = await prisma.user.findUnique({ where: { id: userId }, select: meSelect });
    if (!user) return reply.code(401).send({ error: 'Session expired' });
    await issueRefresh(reply, user.id, req.headers['user-agent']);
    return { accessToken: signAccess(user), user };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    await revokeRefresh(req.cookies[REFRESH_COOKIE]);
    reply.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
    return { ok: true };
  });
}

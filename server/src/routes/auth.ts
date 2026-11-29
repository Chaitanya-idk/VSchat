import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma, publicUserSelect } from '../db.js';
import { REFRESH_COOKIE, consumeRefresh, issueRefresh, revokeRefresh, signAccess } from '../auth.js';
import { env } from '../env.js';
import { googlePhotoUrl, verifyGoogleCredential, type GoogleVerifier } from '../google.js';
import { IMAGE_EXT, sniffImage } from '../images.js';
import { uploadPublic } from '../storage.js';

export const USERNAME_RE = /^[a-z0-9_.]{3,20}$/;

const meSelect = {
  ...publicUserSelect,
  email: true,
  wrappedPrivKey: true,
  keySalt: true,
  keyIv: true,
} as const;

const b64 = z.string().min(8).max(20000);

const googleBody = z.object({ credential: z.string().min(20).max(8000) });

const completeBody = z.object({
  setupToken: z.string().min(20).max(4000),
  username: z
    .string()
    .transform((s) => s.toLowerCase().trim())
    .refine((s) => USERNAME_RE.test(s), '3–20 chars: letters, numbers, _ and .'),
  displayName: z.string().trim().min(1).max(32),
  // E2EE identity: the private key arrives already wrapped with the user's secret PIN,
  // which never leaves the browser.
  publicKey: b64,
  wrappedPrivKey: b64,
  keySalt: b64,
  keyIv: z.string().min(8).max(64),
});

/** Short-lived proof that Google verified this person, valid only for finishing sign-up. */
interface SetupClaims {
  typ: 'google-setup';
  gsub: string;
  email: string;
  name: string;
  picture: string | null;
}
// A separate key, so a setup token can never be accepted as an access or refresh token.
const setupKey = () => crypto.createHmac('sha256', env.JWT_REFRESH_SECRET).update('vschat:google-setup').digest('hex');

export type AvatarFetcher = (url: string) => Promise<Buffer | null>;

/** Downloads a Google profile photo with tight limits (time, size, no redirects). */
const fetchGoogleAvatar: AvatarFetcher = async (url) => {
  try {
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    if (Number(res.headers.get('content-length') ?? 0) > 2 * 1024 * 1024) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length <= 2 * 1024 * 1024 ? buf : null;
  } catch {
    return null;
  }
};

export interface AuthRouteOptions {
  /** Test seam only; production always uses Google's real verification. */
  verifyGoogle?: GoogleVerifier;
  fetchAvatar?: AvatarFetcher;
}

export async function authRoutes(app: FastifyInstance, opts: AuthRouteOptions) {
  const verifyGoogle = opts.verifyGoogle ?? verifyGoogleCredential;
  const fetchAvatar = opts.fetchAvatar ?? fetchGoogleAvatar;
  const googleReady = () => !!opts.verifyGoogle || !!env.GOOGLE_CLIENT_ID;

  /** Copies a Google profile photo into our own storage; null if there is none or it fails.
   *  The account works without a picture, so failures are logged, never thrown. */
  async function copyGoogleAvatar(userId: string, picture: string | null): Promise<string | null> {
    if (!picture) return null;
    const img = await fetchAvatar(picture);
    const type = img ? sniffImage(img) : null;
    if (!img || !type) {
      app.log.warn({ userId }, 'Google avatar: download failed or not an image');
      return null;
    }
    try {
      return await uploadPublic(`${userId}/avatar-${crypto.randomBytes(6).toString('hex')}.${IMAGE_EXT[type]}`, img, type);
    } catch (err) {
      app.log.warn({ userId, err: (err as Error).message }, 'Google avatar: upload failed');
      return null;
    }
  }
  const strict = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  /** Public client config (the Google client id is public by design). */
  app.get('/api/config', async () => ({ googleClientId: env.GOOGLE_CLIENT_ID || null }));

  app.get('/api/auth/username-available', async (req) => {
    const u = String((req.query as { u?: string }).u ?? '').toLowerCase();
    if (!USERNAME_RE.test(u)) return { available: false, reason: 'invalid' };
    const exists = await prisma.user.findUnique({ where: { username: u }, select: { id: true } });
    return { available: !exists };
  });

  // Step 1: exchange a Google credential for a session, or for a setup token if this is a new person.
  app.post('/api/auth/google', strict, async (req, reply) => {
    if (!googleReady()) return reply.code(503).send({ error: 'Google sign-in is not configured on this server' });
    const parsed = googleBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Missing Google credential' });

    let id;
    try {
      id = await verifyGoogle(parsed.data.credential);
    } catch {
      return reply.code(401).send({ error: 'Google sign-in failed. Please try again.' });
    }
    if (!id.email || id.email_verified !== true) {
      return reply.code(403).send({ error: 'Your Google account email is not verified' });
    }
    const email = id.email.toLowerCase();

    let user = await prisma.user.findUnique({ where: { googleSub: id.sub }, select: { id: true } });
    if (!user) {
      // Accounts from the old email/password sign-up are linked by their (now Google-verified) email.
      const byEmail = await prisma.user.findUnique({ where: { email }, select: { id: true, googleSub: true } });
      if (byEmail?.googleSub) return reply.code(409).send({ error: 'This email belongs to a different Google account' });
      if (byEmail) user = await prisma.user.update({ where: { id: byEmail.id }, data: { googleSub: id.sub }, select: { id: true } });
    }

    if (user) {
      let me = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: meSelect });
      // No picture yet (e.g. the copy at sign-up failed): fall back to the Google photo.
      if (!me.avatarUrl) {
        const url = await copyGoogleAvatar(me.id, googlePhotoUrl(id.picture));
        if (url) me = await prisma.user.update({ where: { id: me.id }, data: { avatarUrl: url }, select: meSelect });
      }
      await issueRefresh(reply, me.id, req.headers['user-agent']);
      return { accessToken: signAccess(me), user: me };
    }

    const picture = googlePhotoUrl(id.picture);
    const claims: SetupClaims = { typ: 'google-setup', gsub: id.sub, email, name: (id.name ?? '').slice(0, 32), picture };
    const setupToken = jwt.sign(claims, setupKey(), { expiresIn: '30m', algorithm: 'HS256' });
    return { needsSetup: true, setupToken, profile: { email, name: claims.name, picture } };
  });

  // Step 2 (new people only): choose a username and upload the PIN-wrapped encryption key.
  app.post('/api/auth/google/complete', strict, async (req, reply) => {
    const parsed = completeBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
    const { setupToken, ...data } = parsed.data;

    let claims: SetupClaims;
    try {
      claims = jwt.verify(setupToken, setupKey(), { algorithms: ['HS256'] }) as SetupClaims;
      if (claims.typ !== 'google-setup' || !claims.gsub || !claims.email) throw new Error('bad claims');
    } catch {
      return reply.code(401).send({ error: 'Sign-up expired. Please continue with Google again.' });
    }

    const clash = await prisma.user.findFirst({
      where: { OR: [{ googleSub: claims.gsub }, { email: claims.email }, { username: data.username }] },
      select: { googleSub: true, email: true },
    });
    if (clash) {
      return reply
        .code(409)
        .send({ error: clash.googleSub === claims.gsub || clash.email === claims.email ? 'This Google account already has a VSChat account' : 'Username is taken' });
    }

    let user = await prisma.user.create({
      data: { ...data, email: claims.email, googleSub: claims.gsub },
      select: meSelect,
    });

    // Default profile picture: a copy of the Google photo, stored with our own upload checks.
    const avatarUrl = await copyGoogleAvatar(user.id, claims.picture);
    if (avatarUrl) user = await prisma.user.update({ where: { id: user.id }, data: { avatarUrl }, select: meSelect });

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

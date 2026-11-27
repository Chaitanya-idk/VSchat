import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma, publicUserSelect } from '../db.js';
import { requireAuth } from '../auth.js';
import { cache, cached, keys } from '../cache.js';
import { uploadPublic } from '../storage.js';
import { areFriends, broadcastPresence, broadcastToFriends, visibleStatus } from '../realtime.js';

const patchBody = z
  .object({
    displayName: z.string().trim().min(1).max(32),
    bio: z.string().max(190),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    presence: z.enum(['ONLINE', 'IDLE', 'DND', 'INVISIBLE']),
    customStatus: z.string().max(80),
    statusEmoji: z.string().max(16),
    activityType: z.enum(['PLAYING', 'LISTENING', 'WATCHING', 'STREAMING', 'CODING', 'CUSTOM']).nullable(),
    activityName: z.string().trim().max(64).nullable(),
  })
  .partial();

const IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

/** Detect the real image type from its leading bytes (never trust the declared Content-Type alone). */
function sniffImage(buf: Buffer): string | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 6 && /^GIF8[79]a$/.test(buf.subarray(0, 6).toString('latin1'))) return 'image/gif';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

export async function getPublicUser(id: string) {
  const user = await cached(keys.profile(id), 300, () =>
    prisma.user.findUnique({ where: { id }, select: publicUserSelect }),
  );
  if (!user) return null;
  return { ...user, status: await visibleStatus(id, user.presence), presence: undefined };
}

export async function userRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.patch('/api/me', async (req, reply) => {
    const parsed = patchBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
    const data: Record<string, unknown> = { ...parsed.data };

    // Starting or changing an activity resets its timer; clearing removes it.
    if ('activityType' in data || 'activityName' in data) {
      const hasActivity = data.activityType && data.activityName;
      data.activityStart = hasActivity ? new Date() : null;
      if (!hasActivity) {
        data.activityType = null;
        data.activityName = null;
      }
    }

    const user = await prisma.user.update({ where: { id: req.user.sub }, data, select: publicUserSelect });
    await cache.del(keys.profile(user.id));
    const pub = await getPublicUser(user.id);
    await broadcastToFriends(user.id, 'profile:update', pub);
    if (parsed.data.presence) await broadcastPresence(user.id);
    return { user };
  });

  for (const kind of ['avatar', 'banner'] as const) {
    app.post(`/api/me/${kind}`, { bodyLimit: 8 * 1024 * 1024 }, async (req, reply) => {
      const type = String(req.headers['content-type'] ?? '').split(';')[0];
      const ext = IMAGE_TYPES[type];
      if (!ext || !Buffer.isBuffer(req.body)) return reply.code(400).send({ error: 'Upload a PNG, JPEG, WebP or GIF' });
      // The bytes must really be the declared image type (blocks HTML/script polyglots).
      if (sniffImage(req.body) !== type) return reply.code(400).send({ error: 'That file is not a valid image' });
      const path = `${req.user.sub}/${kind}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
      const url = await uploadPublic(path, req.body, type);
      const user = await prisma.user.update({
        where: { id: req.user.sub },
        data: kind === 'avatar' ? { avatarUrl: url } : { bannerUrl: url },
        select: publicUserSelect,
      });
      await cache.del(keys.profile(user.id));
      await broadcastToFriends(user.id, 'profile:update', await getPublicUser(user.id));
      return { user };
    });
  }

  app.get('/api/users/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (id !== req.user.sub && !(await areFriends(req.user.sub, id))) {
      return reply.code(404).send({ error: 'User not found' });
    }
    const user = await getPublicUser(id);
    if (!user) return reply.code(404).send({ error: 'User not found' });
    return { user };
  });
}

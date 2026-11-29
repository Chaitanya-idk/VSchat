import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { conversationId, prisma } from '../db.js';
import { requireAuth } from '../auth.js';
import { areFriends, emitToUser } from '../realtime.js';
import { deletePrivate, downloadPrivate, uploadPrivate } from '../storage.js';
import { sweepExpired } from '../expiry.js';

const MAX_BLOB = 30 * 1024 * 1024;

/** Exactly the shape POST /api/media issues: "<userId>/<timestamp>-<24 hex>.bin" (no traversal, no other folders). */
const ownMediaPath = (userId: string, p: string) =>
  p.startsWith(`${userId}/`) && /^[a-z0-9]+\/\d{10,16}-[0-9a-f]{24}\.bin$/.test(p);

const sendBody = z.object({
  to: z.string().min(1),
  type: z.enum(['TEXT', 'IMAGE', 'VIEW_ONCE', 'CALL']),
  ciphertext: z.string().min(1).max(64_000),
  iv: z.string().min(8).max(64),
  mediaPath: z.string().max(200).optional(),
});

const messageSelect = {
  id: true,
  conversationId: true,
  senderId: true,
  recipientId: true,
  type: true,
  ciphertext: true,
  iv: true,
  mediaPath: true,
  viewedAt: true,
  readAt: true,
  editedAt: true,
  deletedAt: true,
  retention: true,
  expiresAt: true,
  createdAt: true,
} as const;

/** Same columns plus whether *I* starred it (one indexed lookup per row, no extra round trip). */
const selectFor = (me: string) => ({ ...messageSelect, stars: { where: { userId: me }, select: { userId: true } } });

type Msg = { mediaPath: string | null; stars?: unknown[] } & Record<string, unknown>;
/** Clients only need to know whether media exists; never leak storage paths. */
export function shape<T extends Msg>(m: T): Omit<T, 'stars' | 'mediaPath'> & { mediaPath: undefined; hasMedia: boolean; starred: boolean } {
  const { stars, ...rest } = m;
  return { ...rest, mediaPath: undefined, hasMedia: !!m.mediaPath, starred: !!stars?.length } as Omit<T, 'stars' | 'mediaPath'> & { mediaPath: undefined; hasMedia: boolean; starred: boolean };
}

const PAGE_MAX = 100;
const pageSize = (raw: unknown, def = 50) => Math.max(1, Math.min(Math.trunc(Number(raw)) || def, PAGE_MAX));

/** Hours a read message lives under each retention mode. */
const AFTER_SEEN_MS = 24 * 60 * 60 * 1000;
const DISAPPEAR_FALLBACK_MS = 60 * 60 * 1000;

export async function messageRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  // DM list: latest (encrypted) message + unread count per conversation.
  app.get('/api/conversations', async (req) => {
    const me = req.user.sub;
    const unread = await prisma.message.groupBy({
      by: ['senderId'],
      where: { recipientId: me, readAt: null, deletedAt: null },
      _count: { _all: true },
    });
    const latest = await prisma.$queryRaw<{ conversationId: string; id: string }[]>`
      SELECT DISTINCT ON ("conversationId") "conversationId", id
      FROM "Message"
      WHERE "senderId" = ${me} OR "recipientId" = ${me}
      ORDER BY "conversationId", "createdAt" DESC`;
    const last = latest.length
      ? await prisma.message.findMany({ where: { id: { in: latest.map((l) => l.id) } }, select: selectFor(me) })
      : [];
    return {
      conversations: last.map((m) => ({
        friendId: m.senderId === me ? m.recipientId : m.senderId,
        lastMessage: shape(m),
        unread: unread.find((u) => u.senderId === (m.senderId === me ? m.recipientId : m.senderId))?._count._all ?? 0,
      })),
    };
  });

  app.get('/api/messages/:friendId', async (req, reply) => {
    const me = req.user.sub;
    const { friendId } = req.params as { friendId: string };
    const q = req.query as { before?: string; after?: string; limit?: string };
    const before = q.before ? new Date(q.before) : null;
    const after = q.after ? new Date(q.after) : null;
    if ((before && Number.isNaN(before.getTime())) || (after && Number.isNaN(after.getTime())))
      return reply.code(400).send({ error: 'Invalid cursor' });
    if (!(await areFriends(me, friendId))) return reply.code(403).send({ error: 'Not friends' });
    const limit = pageSize(q.limit);
    const convId = conversationId(me, friendId);

    // Newer page (scrolling down after a jump): ascending from the cursor.
    if (after) {
      const rows = await prisma.message.findMany({
        where: { conversationId: convId, createdAt: { gt: after } },
        orderBy: { createdAt: 'asc' },
        take: limit,
        select: selectFor(me),
      });
      return { messages: rows.map(shape), hasNewer: rows.length === limit };
    }

    const rows = await prisma.message.findMany({
      where: { conversationId: convId, ...(before ? { createdAt: { lt: before } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: selectFor(me),
    });
    return { messages: rows.reverse().map(shape), hasMore: rows.length === limit };
  });

  // A window of messages centred on one message (jump to a starred message).
  // Two keyset queries on the (conversationId, createdAt) index: cost is the page
  // size, not how far back the message is.
  app.get('/api/messages/:friendId/around/:messageId', async (req, reply) => {
    const me = req.user.sub;
    const { friendId, messageId } = req.params as { friendId: string; messageId: string };
    if (!(await areFriends(me, friendId))) return reply.code(403).send({ error: 'Not friends' });
    const convId = conversationId(me, friendId);
    const target = await prisma.message.findFirst({ where: { id: messageId, conversationId: convId }, select: selectFor(me) });
    if (!target) return reply.code(404).send({ error: 'That message is no longer available' });
    const half = Math.floor(pageSize((req.query as { limit?: string }).limit, 40) / 2);
    const [older, newer] = await Promise.all([
      prisma.message.findMany({
        where: { conversationId: convId, createdAt: { lt: target.createdAt } },
        orderBy: { createdAt: 'desc' },
        take: half,
        select: selectFor(me),
      }),
      prisma.message.findMany({
        where: { conversationId: convId, createdAt: { gt: target.createdAt } },
        orderBy: { createdAt: 'asc' },
        take: half,
        select: selectFor(me),
      }),
    ]);
    return {
      messages: [...older.reverse(), target, ...newer].map(shape),
      hasMore: older.length === half,
      hasNewer: newer.length === half,
    };
  });

  // Step 1 for media: upload an already-encrypted blob. Server only sees random bytes.
  app.post('/api/media', { bodyLimit: MAX_BLOB }, async (req, reply) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) return reply.code(400).send({ error: 'Empty upload' });
    const path = `${req.user.sub}/${Date.now()}-${crypto.randomBytes(12).toString('hex')}.bin`;
    await uploadPrivate(path, req.body);
    return { mediaPath: path };
  });

  // Step 2: send the message (text, or the encrypted key/metadata for a media blob).
  app.post('/api/messages', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const parsed = sendBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid message' });
    const me = req.user.sub;
    const { to, type, ciphertext, iv, mediaPath } = parsed.data;
    if (!(await areFriends(me, to))) return reply.code(403).send({ error: 'You can only message friends' });
    const hasMedia = type === 'IMAGE' || type === 'VIEW_ONCE';
    if (hasMedia) {
      if (!mediaPath || !ownMediaPath(me, mediaPath)) return reply.code(400).send({ error: 'Missing media' });
      const reused = await prisma.message.findFirst({ where: { mediaPath }, select: { id: true } });
      if (reused) return reply.code(400).send({ error: 'Media already used' });
    }

    const convId = conversationId(me, to);
    const settings = await prisma.chatSettings.findUnique({ where: { conversationId: convId }, select: { retention: true } });
    const msg = await prisma.message.create({
      data: {
        retention: settings?.retention ?? 'KEEP',
        conversationId: convId,
        senderId: me,
        recipientId: to,
        type,
        ciphertext,
        iv,
        mediaPath: hasMedia ? mediaPath : null,
      },
      select: messageSelect,
    });
    const out = shape(msg);
    emitToUser(to, 'message:new', out);
    emitToUser(me, 'message:new', out); // sync the sender's other devices
    return { message: out };
  });

  // Download an encrypted blob. View-once blobs can be fetched exactly once, by the recipient only.
  app.get('/api/media/:messageId', async (req, reply) => {
    const me = req.user.sub;
    const { messageId } = req.params as { messageId: string };
    const msg = await prisma.message.findUnique({ where: { id: messageId } });
    if (!msg || !msg.mediaPath || msg.deletedAt) return reply.code(404).send({ error: 'Media not found' });
    if (msg.senderId !== me && msg.recipientId !== me) return reply.code(404).send({ error: 'Media not found' });

    if (msg.type === 'VIEW_ONCE') {
      if (msg.recipientId !== me) return reply.code(403).send({ error: 'View-once media can only be opened by the recipient' });
      // Atomically claim the single view so two parallel requests can't both succeed.
      const claimed = await prisma.message.updateMany({
        where: { id: msg.id, viewedAt: null },
        data: { viewedAt: new Date() },
      });
      if (claimed.count === 0) return reply.code(410).send({ error: 'Already opened' });
      const data = await downloadPrivate(msg.mediaPath);
      // Destroy the blob and the wrapped file key: nothing is left to recover.
      await deletePrivate(msg.mediaPath);
      await prisma.message.update({ where: { id: msg.id }, data: { mediaPath: null, ciphertext: '' } });
      const viewed = { id: msg.id, conversationId: msg.conversationId, viewedAt: new Date().toISOString() };
      emitToUser(msg.senderId, 'message:viewed', viewed);
      emitToUser(msg.recipientId, 'message:viewed', viewed);
      return reply.header('Cache-Control', 'no-store').type('application/octet-stream').send(data);
    }

    const data = await downloadPrivate(msg.mediaPath);
    return reply.header('Cache-Control', 'private, max-age=86400').type('application/octet-stream').send(data);
  });

  app.post('/api/messages/:friendId/read', async (req) => {
    const me = req.user.sub;
    const { friendId } = req.params as { friendId: string };
    const now = new Date();
    const unread = { conversationId: conversationId(me, friendId), recipientId: me, readAt: null };
    // Start the expiry clocks first, then mark everything read.
    const [, , { count }] = await prisma.$transaction([
      prisma.message.updateMany({
        where: { ...unread, retention: 'AFTER_SEEN_24H' },
        data: { expiresAt: new Date(now.getTime() + AFTER_SEEN_MS) },
      }),
      prisma.message.updateMany({
        where: { ...unread, retention: 'DISAPPEARING' },
        data: { expiresAt: new Date(now.getTime() + DISAPPEAR_FALLBACK_MS) },
      }),
      prisma.message.updateMany({ where: unread, data: { readAt: now } }),
    ]);
    if (count) emitToUser(friendId, 'messages:read', { by: me, at: now.toISOString() });
    return { ok: true };
  });

  // The reader closed the chat: disappearing messages they have seen go now.
  app.post('/api/messages/:friendId/leave', async (req) => {
    const me = req.user.sub;
    const { friendId } = req.params as { friendId: string };
    const now = new Date();
    const { count } = await prisma.message.updateMany({
      where: {
        conversationId: conversationId(me, friendId),
        recipientId: me,
        retention: 'DISAPPEARING',
        readAt: { not: null },
        expiresAt: { gt: now },
      },
      data: { expiresAt: now },
    });
    if (count) void sweepExpired().catch((e) => app.log.warn(e));
    return { ok: true };
  });

  app.post('/api/messages/:id/star', async (req, reply) => {
    const me = req.user.sub;
    const { id } = req.params as { id: string };
    const msg = await prisma.message.findUnique({ where: { id }, select: { senderId: true, recipientId: true, deletedAt: true } });
    if (!msg || (msg.senderId !== me && msg.recipientId !== me)) return reply.code(404).send({ error: 'Message not found' });
    if (msg.deletedAt) return reply.code(400).send({ error: 'Deleted messages cannot be starred' });
    await prisma.messageStar.upsert({
      where: { userId_messageId: { userId: me, messageId: id } },
      create: { userId: me, messageId: id },
      update: {},
    });
    return { ok: true };
  });

  app.delete('/api/messages/:id/star', async (req) => {
    const me = req.user.sub;
    const { id } = req.params as { id: string };
    await prisma.messageStar.deleteMany({ where: { userId: me, messageId: id } });
    return { ok: true };
  });

  // My starred messages in one chat, newest star first. Stars are private: each person
  // has their own list per chat. Keyset pagination on (createdAt, messageId).
  app.get('/api/stars', async (req, reply) => {
    const me = req.user.sub;
    const q = req.query as { friendId?: string; before?: string; beforeId?: string; limit?: string };
    if (!q.friendId) return reply.code(400).send({ error: 'friendId is required' });
    const before = q.before ? new Date(q.before) : null;
    if (before && (Number.isNaN(before.getTime()) || !q.beforeId)) return reply.code(400).send({ error: 'Invalid cursor' });
    const limit = pageSize(q.limit, 30);
    const rows = await prisma.messageStar.findMany({
      where: {
        userId: me,
        message: { conversationId: conversationId(me, q.friendId) },
        ...(before
          ? { OR: [{ createdAt: { lt: before } }, { createdAt: before, messageId: { lt: q.beforeId! } }] }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { messageId: 'desc' }],
      take: limit,
      select: { createdAt: true, messageId: true, message: { select: messageSelect } },
    });
    const last = rows.at(-1);
    return {
      stars: rows.map((r) => ({
        starredAt: r.createdAt,
        friendId: r.message.senderId === me ? r.message.recipientId : r.message.senderId,
        message: { ...shape(r.message), starred: true },
      })),
      next: rows.length === limit && last ? { before: last.createdAt.toISOString(), beforeId: last.messageId } : null,
    };
  });

  app.delete('/api/messages/:id', async (req, reply) => {
    const me = req.user.sub;
    const { id } = req.params as { id: string };
    const msg = await prisma.message.findUnique({ where: { id } });
    if (!msg || msg.senderId !== me) return reply.code(404).send({ error: 'Message not found' });
    if (msg.mediaPath) await deletePrivate(msg.mediaPath);
    await prisma.message.update({
      where: { id },
      data: { deletedAt: new Date(), ciphertext: '', mediaPath: null },
    });
    const ev = { id, conversationId: msg.conversationId };
    emitToUser(msg.recipientId, 'message:deleted', ev);
    emitToUser(me, 'message:deleted', ev);
    return { ok: true };
  });
}

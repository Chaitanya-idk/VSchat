import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { conversationId, prisma } from '../db.js';
import { requireAuth } from '../auth.js';
import { areFriends, emitToUser } from '../realtime.js';
import { deletePrivate, downloadPrivate, uploadPrivate } from '../storage.js';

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
  createdAt: true,
} as const;

type Msg = { mediaPath: string | null } & Record<string, unknown>;
/** Clients only need to know whether media exists; never leak storage paths. */
const shape = <T extends Msg>(m: T) => ({ ...m, mediaPath: undefined, hasMedia: !!m.mediaPath });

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
      ? await prisma.message.findMany({ where: { id: { in: latest.map((l) => l.id) } }, select: messageSelect })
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
    const q = req.query as { before?: string; limit?: string };
    const before = q.before ? new Date(q.before) : null;
    if (before && Number.isNaN(before.getTime())) return reply.code(400).send({ error: 'Invalid cursor' });
    if (!(await areFriends(me, friendId))) return reply.code(403).send({ error: 'Not friends' });
    const limit = Math.max(1, Math.min(Math.trunc(Number(q.limit)) || 50, 100));
    const rows = await prisma.message.findMany({
      where: {
        conversationId: conversationId(me, friendId),
        ...(before ? { createdAt: { lt: before } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: messageSelect,
    });
    return { messages: rows.reverse().map(shape), hasMore: rows.length === limit };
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

    const msg = await prisma.message.create({
      data: {
        conversationId: conversationId(me, to),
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
    const { count } = await prisma.message.updateMany({
      where: { conversationId: conversationId(me, friendId), recipientId: me, readAt: null },
      data: { readAt: now },
    });
    if (count) emitToUser(friendId, 'messages:read', { by: me, at: now.toISOString() });
    return { ok: true };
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

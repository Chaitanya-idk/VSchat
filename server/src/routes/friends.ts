import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth } from '../auth.js';
import { emitToUser, broadcastPresence } from '../realtime.js';
import { getPublicUser } from './users.js';

export async function friendRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/api/friends', async (req) => {
    const me = req.user.sub;
    const rows = await prisma.friendship.findMany({
      where: { OR: [{ requesterId: me }, { addresseeId: me }] },
      orderBy: { createdAt: 'desc' },
    });
    const friends = [];
    const incoming = [];
    const outgoing = [];
    for (const r of rows) {
      const otherId = r.requesterId === me ? r.addresseeId : r.requesterId;
      const user = await getPublicUser(otherId);
      if (!user) continue;
      if (r.status === 'ACCEPTED') friends.push(user);
      else if (r.addresseeId === me) incoming.push({ id: r.id, user, createdAt: r.createdAt });
      else outgoing.push({ id: r.id, user, createdAt: r.createdAt });
    }
    return { friends, incoming, outgoing };
  });

  app.post('/api/friends/requests', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const parsed = z.object({ username: z.string().min(1).max(40) }).safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Enter a username' });
    const me = req.user.sub;
    const username = parsed.data.username.toLowerCase().replace(/^@/, '').trim();
    const target = await prisma.user.findUnique({ where: { username }, select: { id: true } });
    if (!target) return reply.code(404).send({ error: "Hmm, that username doesn't exist" });
    if (target.id === me) return reply.code(400).send({ error: "You can't add yourself" });

    const existing = await prisma.friendship.findFirst({
      where: {
        OR: [
          { requesterId: me, addresseeId: target.id },
          { requesterId: target.id, addresseeId: me },
        ],
      },
    });
    if (existing?.status === 'ACCEPTED') return reply.code(409).send({ error: "You're already friends" });
    if (existing && existing.requesterId === me) return reply.code(409).send({ error: 'Request already sent' });
    if (existing) {
      // They already asked us → accepting is the natural outcome.
      await accept(existing.id, me);
      return { status: 'accepted' };
    }

    const fr = await prisma.friendship.create({ data: { requesterId: me, addresseeId: target.id } });
    emitToUser(target.id, 'friends:changed', { type: 'request', id: fr.id });
    return { status: 'pending', id: fr.id };
  });

  async function accept(id: string, me: string) {
    const fr = await prisma.friendship.update({
      where: { id },
      data: { status: 'ACCEPTED', acceptedAt: new Date() },
    });
    emitToUser(fr.requesterId, 'friends:changed', { type: 'accepted', id });
    emitToUser(me, 'friends:changed', { type: 'accepted', id });
    await broadcastPresence(fr.requesterId);
    await broadcastPresence(fr.addresseeId);
    return fr;
  }

  app.post('/api/friends/requests/:id/accept', async (req, reply) => {
    const { id } = req.params as { id: string };
    const fr = await prisma.friendship.findUnique({ where: { id } });
    if (!fr || fr.addresseeId !== req.user.sub || fr.status !== 'PENDING') {
      return reply.code(404).send({ error: 'Request not found' });
    }
    await accept(id, req.user.sub);
    return { user: await getPublicUser(fr.requesterId) };
  });

  // Decline (addressee) or cancel (requester) a pending request.
  app.delete('/api/friends/requests/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const me = req.user.sub;
    const fr = await prisma.friendship.findUnique({ where: { id } });
    if (!fr || fr.status !== 'PENDING' || (fr.addresseeId !== me && fr.requesterId !== me)) {
      return reply.code(404).send({ error: 'Request not found' });
    }
    await prisma.friendship.delete({ where: { id } });
    emitToUser(fr.requesterId === me ? fr.addresseeId : fr.requesterId, 'friends:changed', { type: 'removed', id });
    return { ok: true };
  });

  app.delete('/api/friends/:userId', async (req) => {
    const me = req.user.sub;
    const { userId } = req.params as { userId: string };
    await prisma.friendship.deleteMany({
      where: {
        status: 'ACCEPTED',
        OR: [
          { requesterId: me, addresseeId: userId },
          { requesterId: userId, addresseeId: me },
        ],
      },
    });
    emitToUser(userId, 'friends:changed', { type: 'removed', userId: me });
    return { ok: true };
  });
}

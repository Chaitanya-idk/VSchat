import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { conversationId, prisma } from '../db.js';
import { areFriends, emitToUser } from '../realtime.js';

const settingsBody = z.object({ retention: z.enum(['KEEP', 'AFTER_SEEN_24H', 'DISAPPEARING']) });

/** Settings shared by both people in a chat. Either of them can change them. */
export async function chatRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/api/chats/:friendId/settings', async (req, reply) => {
    const me = req.user.sub;
    const { friendId } = req.params as { friendId: string };
    if (!(await areFriends(me, friendId))) return reply.code(403).send({ error: 'Not friends' });
    const s = await prisma.chatSettings.findUnique({ where: { conversationId: conversationId(me, friendId) } });
    return { retention: s?.retention ?? 'KEEP', updatedById: s?.updatedById ?? null, updatedAt: s?.updatedAt ?? null };
  });

  app.put('/api/chats/:friendId/settings', async (req, reply) => {
    const me = req.user.sub;
    const { friendId } = req.params as { friendId: string };
    const parsed = settingsBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid setting' });
    if (!(await areFriends(me, friendId))) return reply.code(403).send({ error: 'Not friends' });
    const convId = conversationId(me, friendId);
    const s = await prisma.chatSettings.upsert({
      where: { conversationId: convId },
      create: { conversationId: convId, retention: parsed.data.retention, updatedById: me },
      update: { retention: parsed.data.retention, updatedById: me },
    });
    const out = { conversationId: convId, retention: s.retention, updatedById: me, updatedAt: s.updatedAt };
    emitToUser(friendId, 'chat:settings', out);
    emitToUser(me, 'chat:settings', out);
    return out;
  });
}

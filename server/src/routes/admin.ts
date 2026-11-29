import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { adminEnabled, checkAdminLogin, requireAdmin, signAdmin } from '../admin-auth.js';
import { prisma } from '../db.js';

const loginBody = z.object({ username: z.string().min(1).max(100), password: z.string().min(1).max(200) });

/**
 * Admin panel API. Read-only and metadata only: messages and planner tasks are
 * end-to-end encrypted, so the server has no readable content to show. These
 * routes never return ciphertext, keys, token hashes or storage paths.
 */
export async function adminRoutes(app: FastifyInstance) {
  app.post('/api/admin/login', { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } }, async (req, reply) => {
    if (!adminEnabled()) return reply.code(404).send({ error: 'Not found' });
    const parsed = loginBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Enter a username and password' });
    if (!checkAdminLogin(parsed.data.username, parsed.data.password)) {
      req.log.warn({ ip: req.ip }, 'failed admin login');
      return reply.code(401).send({ error: 'Wrong username or password' });
    }
    return { token: signAdmin(), expiresInSec: 3600 };
  });

  await app.register(async (r) => {
    r.addHook('preHandler', requireAdmin);

    r.get('/api/admin/overview', async () => {
      const now = Date.now();
      const [users, messages, media, unread, friendships, pending, tasks, stars, sessions, byType, byRetention, newUsers7d, messages24h] =
        await Promise.all([
          prisma.user.count(),
          prisma.message.count({ where: { deletedAt: null } }),
          prisma.message.count({ where: { deletedAt: null, mediaPath: { not: null } } }),
          prisma.message.count({ where: { deletedAt: null, readAt: null } }),
          prisma.friendship.count({ where: { status: 'ACCEPTED' } }),
          prisma.friendship.count({ where: { status: 'PENDING' } }),
          prisma.task.count(),
          prisma.messageStar.count(),
          prisma.refreshToken.count({ where: { revokedAt: null, expiresAt: { gt: new Date(now) } } }),
          prisma.message.groupBy({ by: ['type'], where: { deletedAt: null }, _count: { _all: true } }),
          prisma.chatSettings.groupBy({ by: ['retention'], _count: { _all: true } }),
          prisma.user.count({ where: { createdAt: { gt: new Date(now - 7 * 864e5) } } }),
          prisma.message.count({ where: { createdAt: { gt: new Date(now - 864e5) } } }),
        ]);
      return {
        totals: { users, messages, media, unread, friendships, pending, tasks, stars, sessions, newUsers7d, messages24h },
        byType: Object.fromEntries(byType.map((t) => [t.type, t._count._all])),
        byRetention: Object.fromEntries(byRetention.map((t) => [t.retention, t._count._all])),
      };
    });

    r.get('/api/admin/users', async () => {
      const now = new Date();
      const [rows, friends] = await Promise.all([
        prisma.user.findMany({
          orderBy: { createdAt: 'desc' },
          take: 1000,
          select: {
            id: true,
            username: true,
            displayName: true,
            email: true,
            avatarUrl: true,
            presence: true,
            customStatus: true,
            createdAt: true,
            updatedAt: true,
            googleSub: true,
            recoveryWrappedKey: true,
            _count: { select: { sentMessages: true, recvMessages: true } },
            refreshTokens: { where: { revokedAt: null, expiresAt: { gt: now } }, select: { createdAt: true }, orderBy: { createdAt: 'desc' } },
          },
        }),
        prisma.friendship.findMany({ where: { status: 'ACCEPTED' }, select: { requesterId: true, addresseeId: true } }),
      ]);
      const friendCount = new Map<string, number>();
      for (const f of friends) for (const id of [f.requesterId, f.addresseeId]) friendCount.set(id, (friendCount.get(id) ?? 0) + 1);
      return {
        users: rows.map(({ googleSub, recoveryWrappedKey, refreshTokens, _count, ...u }) => ({
          ...u,
          google: !!googleSub,
          recoveryKey: !!recoveryWrappedKey,
          sent: _count.sentMessages,
          received: _count.recvMessages,
          friends: friendCount.get(u.id) ?? 0,
          sessions: refreshTokens.length,
          lastSignIn: refreshTokens[0]?.createdAt ?? null,
        })),
      };
    });

    r.get('/api/admin/chats', async () => {
      const [groups, settings, taskGroups] = await Promise.all([
        prisma.message.groupBy({
          by: ['conversationId'],
          where: { deletedAt: null },
          _count: { _all: true },
          _min: { createdAt: true },
          _max: { createdAt: true },
          orderBy: { _max: { createdAt: 'desc' } },
          take: 1000,
        }),
        prisma.chatSettings.findMany({ select: { conversationId: true, retention: true } }),
        prisma.task.groupBy({ by: ['conversationId'], _count: { _all: true } }),
      ]);
      const ids = [...new Set(groups.flatMap((g) => g.conversationId.split(':')))];
      const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true, displayName: true } });
      const byId = new Map(users.map((u) => [u.id, u]));
      const retention = new Map(settings.map((s) => [s.conversationId, s.retention]));
      const taskCount = new Map(taskGroups.map((t) => [t.conversationId, t._count._all]));
      return {
        chats: groups.map((g) => ({
          conversationId: g.conversationId,
          people: g.conversationId.split(':').map((id) => byId.get(id) ?? { id, username: '(deleted)', displayName: '(deleted user)' }),
          messages: g._count._all,
          first: g._min.createdAt,
          last: g._max.createdAt,
          retention: retention.get(g.conversationId) ?? 'KEEP',
          tasks: taskCount.get(g.conversationId) ?? 0,
        })),
      };
    });

    r.get('/api/admin/messages', async (req) => {
      const q = req.query as { userId?: string; limit?: string };
      const limit = Math.min(Math.max(Number(q.limit) || 200, 1), 500);
      const rows = await prisma.message.findMany({
        where: q.userId ? { OR: [{ senderId: q.userId }, { recipientId: q.userId }] } : {},
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: {
          id: true,
          type: true,
          createdAt: true,
          readAt: true,
          editedAt: true,
          deletedAt: true,
          viewedAt: true,
          retention: true,
          expiresAt: true,
          mediaPath: true,
          ciphertext: true,
          sender: { select: { id: true, username: true } },
          recipient: { select: { id: true, username: true } },
          _count: { select: { stars: true } },
        },
      });
      return {
        messages: rows.map(({ mediaPath, ciphertext, _count, ...m }) => ({
          ...m,
          hasMedia: !!mediaPath,
          encryptedBytes: Math.floor((ciphertext.length * 3) / 4),
          stars: _count.stars,
        })),
      };
    });

    r.get('/api/admin/sessions', async () => {
      const rows = await prisma.refreshToken.findMany({
        orderBy: { createdAt: 'desc' },
        take: 300,
        select: { id: true, userAgent: true, createdAt: true, expiresAt: true, revokedAt: true, user: { select: { id: true, username: true } } },
      });
      const now = Date.now();
      return {
        sessions: rows.map((s) => ({ ...s, state: s.revokedAt ? 'revoked' : s.expiresAt.getTime() < now ? 'expired' : 'active' })),
      };
    });
  });
}

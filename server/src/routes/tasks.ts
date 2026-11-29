import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { conversationId, prisma } from '../db.js';
import { areFriends, emitToUser } from '../realtime.js';

const MAX_TASKS = 300; // per conversation
const iso = z.string().datetime({ offset: true });
const when = iso.nullable().optional();

const createBody = z.object({
  ciphertext: z.string().min(1).max(12_000),
  iv: z.string().min(8).max(64),
  dueAt: when,
  remindAt: when,
  alarm: z.boolean().optional(),
});
const patchBody = z.object({
  ciphertext: z.string().min(1).max(12_000).optional(),
  iv: z.string().min(8).max(64).optional(),
  done: z.boolean().optional(),
  dueAt: when,
  remindAt: when,
  alarm: z.boolean().optional(),
  /** Start a countdown of this many seconds (from the server's clock), or null to cancel it. */
  timerSeconds: z.number().int().min(10).max(7 * 24 * 3600).nullable().optional(),
});

const toDate = (v: string | null | undefined) => (v === undefined ? undefined : v === null ? null : new Date(v));
const members = (convId: string) => convId.split(':') as [string, string];

/** Shared planner: one task list per conversation that both people can edit. */
export async function taskRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  const broadcast = (convId: string, event: string, payload: unknown) => {
    for (const u of members(convId)) emitToUser(u, event, payload);
  };

  /** The task, if the caller is one of the two people in its conversation and still friends with the other. */
  async function ownTask(me: string, id: string) {
    const task = await prisma.task.findUnique({ where: { id } });
    if (!task) return null;
    const [a, b] = members(task.conversationId);
    if (me !== a && me !== b) return null;
    return (await areFriends(a, b)) ? task : null;
  }

  // Every open task with a reminder, alarm or timer across my chats, so they can fire anywhere in the app.
  app.get('/api/tasks/upcoming', async (req) => {
    const me = req.user.sub;
    const tasks = await prisma.task.findMany({
      where: {
        done: false,
        OR: [{ conversationId: { startsWith: `${me}:` } }, { conversationId: { endsWith: `:${me}` } }],
        AND: [{ OR: [{ remindAt: { not: null } }, { timerEndsAt: { not: null } }] }],
      },
      take: 500,
    });
    return { tasks };
  });

  app.get('/api/tasks/:friendId', async (req, reply) => {
    const me = req.user.sub;
    const { friendId } = req.params as { friendId: string };
    if (!(await areFriends(me, friendId))) return reply.code(403).send({ error: 'Not friends' });
    const tasks = await prisma.task.findMany({
      where: { conversationId: conversationId(me, friendId) },
      orderBy: { createdAt: 'asc' },
      take: MAX_TASKS,
    });
    return { tasks };
  });

  app.post('/api/tasks/:friendId', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const me = req.user.sub;
    const { friendId } = req.params as { friendId: string };
    const parsed = createBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid task' });
    if (!(await areFriends(me, friendId))) return reply.code(403).send({ error: 'Not friends' });
    const convId = conversationId(me, friendId);
    if ((await prisma.task.count({ where: { conversationId: convId } })) >= MAX_TASKS)
      return reply.code(400).send({ error: `A chat can hold up to ${MAX_TASKS} tasks` });
    const d = parsed.data;
    const task = await prisma.task.create({
      data: {
        conversationId: convId,
        ciphertext: d.ciphertext,
        iv: d.iv,
        dueAt: toDate(d.dueAt),
        remindAt: toDate(d.remindAt),
        alarm: d.alarm ?? false,
        createdById: me,
        updatedById: me,
      },
    });
    broadcast(convId, 'task:upsert', task);
    return { task };
  });

  app.patch('/api/tasks/item/:id', async (req, reply) => {
    const me = req.user.sub;
    const { id } = req.params as { id: string };
    const parsed = patchBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid task' });
    if (!(await ownTask(me, id))) return reply.code(404).send({ error: 'Task not found' });
    const d = parsed.data;
    if ((d.ciphertext === undefined) !== (d.iv === undefined)) return reply.code(400).send({ error: 'Invalid task' });
    const task = await prisma.task.update({
      where: { id },
      data: {
        ciphertext: d.ciphertext,
        iv: d.iv,
        done: d.done,
        dueAt: toDate(d.dueAt),
        remindAt: toDate(d.remindAt),
        alarm: d.alarm,
        ...(d.timerSeconds === undefined
          ? {}
          : d.timerSeconds === null
            ? { timerEndsAt: null, timerSeconds: null }
            : { timerEndsAt: new Date(Date.now() + d.timerSeconds * 1000), timerSeconds: d.timerSeconds }),
        updatedById: me,
      },
    });
    broadcast(task.conversationId, 'task:upsert', task);
    return { task };
  });

  app.delete('/api/tasks/item/:id', async (req, reply) => {
    const me = req.user.sub;
    const { id } = req.params as { id: string };
    const task = await ownTask(me, id);
    if (!task) return reply.code(404).send({ error: 'Task not found' });
    await prisma.task.delete({ where: { id } });
    broadcast(task.conversationId, 'task:deleted', { id, conversationId: task.conversationId });
    return { ok: true };
  });
}

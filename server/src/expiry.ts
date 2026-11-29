import { prisma } from './db.js';
import { emitToUser } from './realtime.js';
import { deletePrivate } from './storage.js';

const BATCH = 500;
const EVERY_MS = 30_000;

let running: Promise<void> | null = null;

/**
 * Hard-deletes messages whose expiry has passed (and their encrypted media).
 * Messages starred by either person are kept. Safe to call concurrently and
 * from several server instances: deletes are idempotent.
 */
export function sweepExpired(): Promise<void> {
  running ??= sweep().finally(() => (running = null));
  return running;
}

async function sweep() {
  for (;;) {
    const due = await prisma.message.findMany({
      where: { expiresAt: { lte: new Date() }, stars: { none: {} } },
      select: { id: true, conversationId: true, senderId: true, recipientId: true, mediaPath: true },
      take: BATCH,
    });
    if (!due.length) return;

    await Promise.all(due.filter((m) => m.mediaPath).map((m) => deletePrivate(m.mediaPath!).catch(() => {})));
    await prisma.message.deleteMany({ where: { id: { in: due.map((m) => m.id) }, stars: { none: {} } } });

    // One event per conversation, to both people.
    const byConv = new Map<string, { ids: string[]; users: [string, string] }>();
    for (const m of due) {
      const e = byConv.get(m.conversationId) ?? { ids: [], users: [m.senderId, m.recipientId] };
      e.ids.push(m.id);
      byConv.set(m.conversationId, e);
    }
    for (const [conversationId, { ids, users }] of byConv) {
      for (const u of users) emitToUser(u, 'message:expired', { conversationId, ids });
    }
    if (due.length < BATCH) return;
  }
}

export function startExpirySweeper() {
  const tick = () => void sweepExpired().catch((e) => console.error('expiry sweep failed:', e?.message ?? e));
  tick();
  return setInterval(tick, EVERY_MS);
}

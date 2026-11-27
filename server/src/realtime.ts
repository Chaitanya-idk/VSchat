import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { Socket } from 'socket.io';
import { verifyAccess } from './auth.js';
import { cache, keys } from './cache.js';
import { prisma } from './db.js';
import { clientOrigins } from './env.js';

let io: Server;

export const room = (userId: string) => `user:${userId}`;

export function emitToUser(userId: string, event: string, payload: unknown) {
  io?.to(room(userId)).emit(event, payload);
}

export async function friendIds(userId: string): Promise<string[]> {
  const rows = await prisma.friendship.findMany({
    where: { status: 'ACCEPTED', OR: [{ requesterId: userId }, { addresseeId: userId }] },
    select: { requesterId: true, addresseeId: true },
  });
  return rows.map((r) => (r.requesterId === userId ? r.addresseeId : r.requesterId));
}

export async function areFriends(a: string, b: string) {
  const row = await prisma.friendship.findFirst({
    where: {
      status: 'ACCEPTED',
      OR: [
        { requesterId: a, addresseeId: b },
        { requesterId: b, addresseeId: a },
      ],
    },
    select: { id: true },
  });
  return !!row;
}

export async function isOnline(userId: string) {
  return Number((await cache.get(keys.sockets(userId))) ?? 0) > 0;
}

/** What other people should see: chosen presence when connected, OFFLINE otherwise. */
export async function visibleStatus(userId: string, chosen: string) {
  if (!(await isOnline(userId))) return 'OFFLINE';
  return chosen === 'INVISIBLE' ? 'OFFLINE' : chosen;
}

export async function broadcastToFriends(userId: string, event: string, payload: unknown) {
  for (const f of await friendIds(userId)) emitToUser(f, event, payload);
}

export async function broadcastPresence(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { presence: true } });
  if (!u) return;
  const status = await visibleStatus(userId, u.presence);
  await broadcastToFriends(userId, 'presence:update', { userId, status });
}

// ── Calls ──────────────────────────────────────────────────────────────
// The server only routes signaling. SDP offers/answers and ICE candidates are
// encrypted end-to-end with the conversation key, so the server can't read
// them or swap in its own DTLS fingerprint (no MITM on the media).
// Call state lives in this process, like the sockets it refers to.

const RING_MS = 45_000;
const GRACE_MS = 20_000; // how long a dropped socket may take to rejoin a live call
const MAX_SIGNAL = 64_000;

interface Call {
  id: string;
  caller: string;
  callee: string;
  video: boolean;
  state: 'ringing' | 'active';
  sockets: Record<string, string | undefined>; // userId → socket handling the call
  ringTimer?: NodeJS.Timeout;
  grace: Map<string, NodeJS.Timeout>;
}

const calls = new Map<string, Call>();
const userCall = new Map<string, string>(); // userId → callId

function endCall(call: Call, reason: string) {
  if (!calls.has(call.id)) return;
  calls.delete(call.id);
  clearTimeout(call.ringTimer);
  for (const t of call.grace.values()) clearTimeout(t);
  for (const u of [call.caller, call.callee]) {
    if (userCall.get(u) === call.id) userCall.delete(u);
    emitToUser(u, 'call:ended', { callId: call.id, reason });
  }
}

const participant = (call: Call | undefined, userId: string): call is Call =>
  !!call && (call.caller === userId || call.callee === userId);

/** Socket handlers run outside Fastify's error handling: never let a DB blip become an unhandled rejection. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const guard = <A extends any[]>(fn: (...args: A) => unknown) => (...args: A) => {
  Promise.resolve()
    .then(() => fn(...args))
    .catch((e) => {
      console.error('socket handler failed:', (e as Error)?.message ?? e);
      const ack = args.at(-1);
      if (typeof ack === 'function') ack({ error: 'Something went wrong, please try again' });
    });
};

type Ack = (res: { ok?: true; error?: string; [k: string]: unknown }) => void;
const safeAck = (ack: unknown): Ack => (typeof ack === 'function' ? (ack as Ack) : () => {});

/** Tiny per-socket token bucket so one client can't flood relays. */
function limiter(perSecond: number) {
  let tokens = perSecond;
  let last = Date.now();
  return () => {
    const now = Date.now();
    tokens = Math.min(perSecond, tokens + ((now - last) / 1000) * perSecond);
    last = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}

function registerCallHandlers(socket: Socket, userId: string) {
  const allowSignal = limiter(60);

  socket.on('call:invite', guard(async (p: { to?: unknown; callId?: unknown; video?: unknown }, ack: unknown) => {
    const reply = safeAck(ack);
    const to = typeof p?.to === 'string' ? p.to : '';
    const callId = typeof p?.callId === 'string' && /^[\w-]{8,64}$/.test(p.callId) ? p.callId : '';
    if (!to || !callId || to === userId) return reply({ error: 'Invalid call' });
    if (userCall.has(userId)) return reply({ error: 'You are already in a call' });
    if (!(await areFriends(userId, to))) return reply({ error: 'You can only call friends' });
    if (!(await isOnline(to))) return reply({ error: 'offline' });
    if (userCall.has(to)) return reply({ error: 'busy' });
    if (calls.has(callId)) return reply({ error: 'Invalid call' });

    const call: Call = {
      id: callId,
      caller: userId,
      callee: to,
      video: !!p.video,
      state: 'ringing',
      sockets: { [userId]: socket.id },
      grace: new Map(),
    };
    call.ringTimer = setTimeout(() => endCall(call, 'missed'), RING_MS);
    calls.set(callId, call);
    userCall.set(userId, callId);
    userCall.set(to, callId);
    emitToUser(to, 'call:incoming', { callId, from: userId, video: call.video });
    reply({ ok: true });
  }));

  socket.on('call:accept', (p: { callId?: string }, ack) => {
    const reply = safeAck(ack);
    const call = calls.get(String(p?.callId));
    if (!call || call.callee !== userId || call.state !== 'ringing') return reply({ error: 'Call is no longer available' });
    call.state = 'active';
    call.sockets[userId] = socket.id;
    clearTimeout(call.ringTimer);
    const callerSocket = call.sockets[call.caller];
    if (callerSocket) io.to(callerSocket).emit('call:accepted', { callId: call.id });
    socket.to(room(userId)).emit('call:taken', { callId: call.id }); // stop ringing on my other devices
    reply({ ok: true });
  });

  socket.on('call:decline', (p: { callId?: string }) => {
    const call = calls.get(String(p?.callId));
    if (call && call.callee === userId && call.state === 'ringing') endCall(call, 'declined');
  });

  socket.on('call:end', (p: { callId?: string }) => {
    const call = calls.get(String(p?.callId));
    if (!participant(call, userId)) return;
    endCall(call, call.state === 'ringing' && call.caller === userId ? 'cancelled' : 'ended');
  });

  socket.on('call:signal', (p: { callId?: string; data?: unknown }) => {
    if (!allowSignal()) return;
    const call = calls.get(String(p?.callId));
    if (!participant(call, userId) || call.state !== 'active') return;
    if (call.sockets[userId] !== socket.id) return;
    const data = p.data as { ciphertext?: unknown; iv?: unknown } | undefined;
    if (typeof data?.ciphertext !== 'string' || typeof data.iv !== 'string') return;
    if (data.ciphertext.length > MAX_SIGNAL || data.iv.length > 64) return;
    const peer = call.sockets[userId === call.caller ? call.callee : call.caller];
    if (peer) io.to(peer).emit('call:signal', { callId: call.id, data: { ciphertext: data.ciphertext, iv: data.iv } });
  });

  // After a network blip the socket reconnects with a new id; reclaim the call.
  socket.on('call:rejoin', (p: { callId?: string }, ack) => {
    const reply = safeAck(ack);
    const call = calls.get(String(p?.callId));
    if (!participant(call, userId)) return reply({ error: 'Call ended' });
    if (call.state === 'active' || call.caller === userId) call.sockets[userId] = socket.id;
    clearTimeout(call.grace.get(userId));
    call.grace.delete(userId);
    const peer = call.sockets[userId === call.caller ? call.callee : call.caller];
    if (peer) io.to(peer).emit('call:peer-rejoined', { callId: call.id });
    reply({ ok: true, state: call.state });
  });

  socket.on('disconnect', () => {
    const callId = userCall.get(userId);
    const call = callId ? calls.get(callId) : undefined;
    if (!call || call.sockets[userId] !== socket.id) return;
    call.grace.set(
      userId,
      setTimeout(() => endCall(call, 'disconnected'), GRACE_MS),
    );
  });
}

// ── Encrypted relay (watch parties) ───────────────────────────────────
// Opaque ciphertext forwarded between friends. The server never learns what
// you are watching, only that two friends are exchanging small messages.
const RELAY_CHANNELS = new Set(['party']);

function registerRelay(socket: Socket, userId: string) {
  const allow = limiter(20);
  socket.on('relay', guard(async (p: { to?: unknown; channel?: unknown; data?: unknown }) => {
    if (!allow()) return;
    const to = typeof p?.to === 'string' ? p.to : '';
    const channel = typeof p?.channel === 'string' ? p.channel : '';
    const data = p?.data as { ciphertext?: unknown; iv?: unknown } | undefined;
    if (!to || !RELAY_CHANNELS.has(channel)) return;
    if (typeof data?.ciphertext !== 'string' || typeof data.iv !== 'string' || data.ciphertext.length > 16_000) return;
    if (!(await areFriends(userId, to))) return;
    emitToUser(to, 'relay', { from: userId, channel, data: { ciphertext: data.ciphertext, iv: data.iv } });
  }));

  // Clock sync so watch-party timestamps line up across devices.
  socket.on('time', (ack) => safeAck(ack)({ ok: true, now: Date.now() }));
}

export function initRealtime(server: HttpServer) {
  io = new Server(server, {
    cors: { origin: clientOrigins, credentials: true },
    maxHttpBufferSize: 1e6,
  });

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) return next(new Error('unauthorized'));
      socket.data.user = verifyAccess(token);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const userId: string = socket.data.user.sub;
    socket.join(room(userId));
    // Handlers are registered synchronously below so no early event is missed.
    const counted = cache
      .incr(keys.sockets(userId))
      .then((count) => (count === 1 ? broadcastPresence(userId) : undefined))
      .catch((e) => console.error('presence update failed:', (e as Error)?.message ?? e));

    // Typing indicators – relayed only between friends, never stored.
    socket.on('typing', guard(async (p: { to: string; typing: boolean }) => {
      if (typeof p?.to !== 'string') return;
      if (!(await areFriends(userId, p.to))) return;
      emitToUser(p.to, 'typing', { from: userId, typing: !!p.typing });
    }));

    // Screenshot / capture attempt reports so the sender is notified (best-effort on web).
    socket.on('capture:attempt', guard(async (p: { to: string; messageId?: string }) => {
      if (typeof p?.to !== 'string') return;
      if (!(await areFriends(userId, p.to))) return;
      emitToUser(p.to, 'capture:attempt', { from: userId, messageId: p.messageId ?? null, at: Date.now() });
    }));

    registerCallHandlers(socket, userId);
    registerRelay(socket, userId);

    socket.on('disconnect', guard(async () => {
      await counted;
      const left = await cache.decr(keys.sockets(userId));
      if (left === 0) await broadcastPresence(userId);
    }));
  });

  return io;
}

/**
 * Builds the real VSChat app in-process (against the throwaway test database)
 * and provides helpers for isolated, randomly named test accounts.
 * No real user data is ever used.
 */
import './env.js';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { after } from 'node:test';
import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { io as ioClient, type Socket } from 'socket.io-client';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/db.js';
import { initRealtime } from '../../src/realtime.js';

export { prisma };

export const app = await buildApp();
await app.ready();

after(async () => {
  for (const s of sockets) s.close();
  await app.close();
  await prisma.$disconnect();
});

export const rand = (n = 10) => crypto.randomBytes(n).toString('hex').slice(0, n);
export const b64 = (bytes = 32) => crypto.randomBytes(bytes).toString('base64');
/** A fresh fake client IP, so unrelated tests never share a rate-limit bucket. */
export const randomIp = () => `10.${crypto.randomInt(255)}.${crypto.randomInt(255)}.${crypto.randomInt(1, 254)}`;

export type Res = LightMyRequestResponse;

/** app.inject with a random client IP unless one is given. */
export function req(opts: InjectOptions & { token?: string }): Promise<Res> {
  const { token, headers, ...rest } = opts;
  return app.inject({
    remoteAddress: randomIp(),
    ...rest,
    headers: { ...(headers ?? {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
  }) as Promise<Res>;
}

export const json = <T = Record<string, unknown>>(res: Res) => res.json() as T;

export interface TestUser {
  id: string;
  email: string;
  username: string;
  authKey: string;
  token: string;
  refreshCookie: string;
}

/** Registers an isolated synthetic account (random email/username/keys). */
export async function makeUser(overrides: Partial<{ displayName: string }> = {}): Promise<TestUser> {
  const username = `t${rand(12)}`;
  const email = `${username}@sectest.invalid`;
  const authKey = b64(32); // what the browser derives from the password; random here
  const res = await req({
    method: 'POST',
    url: '/api/auth/register',
    payload: {
      email,
      username,
      displayName: overrides.displayName ?? 'Sec Tester',
      authKey,
      publicKey: b64(91),
      wrappedPrivKey: b64(150),
      keySalt: b64(16),
      keyIv: b64(12),
    },
  });
  if (res.statusCode !== 200) throw new Error(`Fixture registration failed: ${res.statusCode} ${res.body}`);
  const body = json<{ accessToken: string; user: { id: string } }>(res);
  return {
    id: body.user.id,
    email,
    username,
    authKey,
    token: body.accessToken,
    refreshCookie: refreshCookieOf(res) ?? '',
  };
}

export function refreshCookieOf(res: Res) {
  return (res.cookies as { name: string; value: string }[]).find((c) => c.name === 'vs_refresh')?.value;
}

export async function makeFriends(a: TestUser, b: TestUser) {
  const r1 = await req({ method: 'POST', url: '/api/friends/requests', token: a.token, payload: { username: b.username } });
  const { id } = json<{ id: string }>(r1);
  const r2 = await req({ method: 'POST', url: `/api/friends/requests/${id}/accept`, token: b.token });
  if (r2.statusCode !== 200) throw new Error(`Fixture friendship failed: ${r2.body}`);
}

export async function sendText(from: TestUser, to: TestUser) {
  const res = await req({
    method: 'POST',
    url: '/api/messages',
    token: from.token,
    payload: { to: to.id, type: 'TEXT', ciphertext: b64(64), iv: b64(12) },
  });
  if (res.statusCode !== 200) throw new Error(`Fixture message failed: ${res.body}`);
  return json<{ message: { id: string; conversationId: string } }>(res).message;
}

export async function uploadBlob(user: TestUser, bytes = 256) {
  const res = await req({
    method: 'POST',
    url: '/api/media',
    token: user.token,
    headers: { 'content-type': 'application/octet-stream' },
    payload: crypto.randomBytes(bytes),
  });
  if (res.statusCode !== 200) throw new Error(`Fixture upload failed: ${res.body}`);
  return json<{ mediaPath: string }>(res).mediaPath;
}

export async function sendMedia(from: TestUser, to: TestUser, type: 'IMAGE' | 'VIEW_ONCE') {
  const mediaPath = await uploadBlob(from);
  const res = await req({
    method: 'POST',
    url: '/api/messages',
    token: from.token,
    payload: { to: to.id, type, ciphertext: b64(64), iv: b64(12), mediaPath },
  });
  if (res.statusCode !== 200) throw new Error(`Fixture media message failed: ${res.body}`);
  return { ...json<{ message: { id: string } }>(res).message, mediaPath };
}

// ── Realtime (Socket.IO) ──────────────────────────────────────────────
let liveUrl: Promise<string> | null = null;
const sockets: Socket[] = [];

/** Starts the app on a random local port with realtime enabled (once per file, even if called concurrently). */
export function live() {
  liveUrl ??= (async () => {
    initRealtime(app.server);
    await app.listen({ port: 0, host: '127.0.0.1' });
    return `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  })();
  return liveUrl;
}

export async function connect(token: string): Promise<Socket> {
  const url = await live();
  return new Promise((resolve, reject) => {
    const s = ioClient(url, { auth: { token }, transports: ['websocket'], reconnection: false, forceNew: true });
    sockets.push(s);
    s.on('connect', () => resolve(s));
    s.on('connect_error', (e) => reject(e));
  });
}

/** Collects every `event` a socket receives during `ms`. */
export function collect<T = unknown>(s: Socket, event: string, ms = 400): Promise<T[]> {
  const got: T[] = [];
  const fn = (x: T) => got.push(x);
  s.on(event, fn);
  return new Promise((r) =>
    setTimeout(() => {
      s.off(event, fn);
      r(got);
    }, ms),
  );
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

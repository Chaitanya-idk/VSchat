import Fastify, { type FastifyServerOptions } from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { clientOrigins, isProd, trustProxy } from './env.js';
import { redis } from './cache.js';
import { authRoutes, type AuthRouteOptions } from './routes/auth.js';
import { userRoutes } from './routes/users.js';
import { friendRoutes } from './routes/friends.js';
import { messageRoutes } from './routes/messages.js';
import { rtcRoutes } from './routes/rtc.js';
import { chatRoutes } from './routes/chats.js';
import { taskRoutes } from './routes/tasks.js';
import { adminRoutes } from './routes/admin.js';
import { serveClient } from './static.js';

/** Builds the HTTP app (no listening, no realtime). Used by the server entrypoint and the test suite. */
export async function buildApp(auth: AuthRouteOptions = {}) {
  const options: FastifyServerOptions = { logger: { level: isProd ? 'info' : 'warn' } };
  // Trust exactly N proxy hops (the rightmost N X-Forwarded-For entries); never the client-supplied ones.
  if (trustProxy) {
    const hops = trustProxy;
    options.trustProxy = (_addr: string, hop: number) => hop < hops;
  }
  const app = Fastify(options);

  // Registered first: Fastify plugins keep the error handler that exists when they are
  // registered, so this must precede every route or internals leak on 500s.
  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    const code = err.statusCode ?? 500;
    if (code >= 500) app.log.error(err);
    reply.code(code).send({ error: code >= 500 ? 'Something went wrong' : err.message });
  });

  // Baseline security headers on every response.
  app.addHook('onSend', async (_req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'same-origin');
  });

  // CSRF: the auth endpoints are the only ones that act on a cookie (the refresh
  // token). Refuse cross-site browser requests to them; other APIs need a Bearer token.
  app.addHook('onRequest', async (req, reply) => {
    if (req.method !== 'POST' || !req.url.startsWith('/api/auth/')) return;
    const origin = req.headers.origin;
    if (origin && !isAllowedOrigin(origin)) return reply.code(403).send({ error: 'Cross-site request blocked' });
  });

  await app.register(cors, { origin: clientOrigins, credentials: true });
  await app.register(cookie);
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute', ...(redis ? { redis } : {}) });

  // Binary bodies: encrypted blobs and profile images.
  const rawBody = (_req: unknown, body: Buffer | string, done: (err: null, body: Buffer | string) => void) =>
    done(null, body);
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, rawBody);
  app.addContentTypeParser(/^image\//, { parseAs: 'buffer' }, rawBody);

  app.get('/api/health', async () => ({ ok: true }));

  await app.register(authRoutes, auth);
  await app.register(userRoutes);
  await app.register(friendRoutes);
  await app.register(messageRoutes);
  await app.register(rtcRoutes);
  await app.register(chatRoutes);
  await app.register(taskRoutes);
  await app.register(adminRoutes);
  if (isProd) await serveClient(app);

  return app;
}

/** Configured client origins, plus local/LAN dev origins outside production. */
export function isAllowedOrigin(origin: string) {
  if (clientOrigins.includes(origin)) return true;
  if (isProd) return false;
  try {
    const { hostname } = new URL(origin);
    return /^(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(hostname);
  } catch {
    return false;
  }
}

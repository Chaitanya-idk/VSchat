import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { clientOrigins, env, isProd } from './env.js';
import { redis } from './cache.js';
import { ensureBuckets } from './storage.js';
import { initRealtime } from './realtime.js';
import { authRoutes } from './routes/auth.js';
import { userRoutes } from './routes/users.js';
import { friendRoutes } from './routes/friends.js';
import { messageRoutes } from './routes/messages.js';
import { rtcRoutes } from './routes/rtc.js';
import { serveClient } from './static.js';

const app = Fastify({ logger: { level: isProd ? 'info' : 'warn' }, trustProxy: true });

await app.register(cors, { origin: clientOrigins, credentials: true });
await app.register(cookie);
await app.register(rateLimit, { max: 300, timeWindow: '1 minute', ...(redis ? { redis } : {}) });

// Binary bodies: encrypted blobs and profile images.
const rawBody = (_req: unknown, body: Buffer | string, done: (err: null, body: Buffer | string) => void) =>
  done(null, body);
app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, rawBody);
app.addContentTypeParser(/^image\//, { parseAs: 'buffer' }, rawBody);

app.get('/api/health', async () => ({ ok: true }));

await app.register(authRoutes);
await app.register(userRoutes);
await app.register(friendRoutes);
await app.register(messageRoutes);
await app.register(rtcRoutes);
if (isProd) await serveClient(app);

app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
  const code = err.statusCode ?? 500;
  if (code >= 500) app.log.error(err);
  reply.code(code).send({ error: code >= 500 ? 'Something went wrong' : err.message });
});

await ensureBuckets().catch((e) => console.error('⚠️  Could not verify Supabase storage buckets:', e?.message ?? e));

initRealtime(app.server);
await app.listen({ port: env.PORT, host: '0.0.0.0' });
console.log(`🚀 VSChat API listening on http://localhost:${env.PORT}`);

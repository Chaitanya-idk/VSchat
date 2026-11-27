import { existsSync } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { env } from './env.js';

/**
 * Production: serve the built React app from the API server, so the whole app is
 * one HTTPS origin (cookies stay first-party, no CORS, camera/mic allowed on phones).
 */
export async function serveClient(app: FastifyInstance) {
  const root = path.resolve(process.cwd(), env.CLIENT_DIST);
  if (!existsSync(path.join(root, 'index.html'))) {
    console.warn(`⚠️  No client build at ${root} – run "npm run build" in client/ to serve the web app.`);
    return;
  }

  await app.register(fastifyStatic, {
    root,
    wildcard: false,
    setHeaders(res, file) {
      // Hashed assets are immutable; index.html must always be revalidated.
      res.setHeader('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });

  // Security headers for the app shell.
  app.addHook('onSend', async (req, reply) => {
    if (req.url.startsWith('/api/')) return;
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'same-origin');
    reply.header('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self), fullscreen=(self "https://www.youtube.com")');
  });

  // SPA fallback: unknown non-API GETs return index.html so client routes work on refresh.
  app.setNotFoundHandler((req, reply) => {
    if (req.method !== 'GET' || req.url.startsWith('/api/') || req.url.startsWith('/socket.io')) {
      return reply.code(404).send({ error: 'Not found' });
    }
    return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
  });
}

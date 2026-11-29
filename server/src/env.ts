import dotenv from 'dotenv';

// Tests must never read the real .env (production database, storage and Redis).
if (process.env.NODE_ENV !== 'test') dotenv.config();
import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  REDIS_URL: z.string().optional().default(''),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 chars'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 chars'),
  PORT: z.coerce.number().default(4000),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  NODE_ENV: z.string().default('development'),
  // ── Calls: optional TURN relay (comma-separated urls). Without it, calls use free STUN only. ──
  TURN_URLS: z.string().optional().default(''),
  TURN_USERNAME: z.string().optional().default(''),
  TURN_CREDENTIAL: z.string().optional().default(''),
  // Production: serve the built web app from this folder (single deployment, same-origin cookies).
  CLIENT_DIST: z.string().optional().default('../client/dist'),
  // Google Sign-In OAuth client id (Google Cloud Console → APIs & Services → Credentials).
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  // Number of reverse proxies in front of the server (Render/Railway/Nginx = 1). Empty = trust none,
  // so a client-supplied X-Forwarded-For can never change the IP used for rate limiting.
  TRUST_PROXY: z.string().optional().default(''),
  // Admin panel login (/admin). Set both with `npm run admin:set -- <user> <password>`; unset = panel off.
  ADMIN_USERNAME: z.string().optional().default(''),
  ADMIN_PASSWORD_HASH: z.string().optional().default(''),
  // 'memory' keeps uploads in process memory (test suite only).
  STORAGE_DRIVER: z.enum(['supabase', 'memory']).default('supabase'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('❌ Invalid environment configuration (see server/.env.example):');
  for (const issue of parsed.error.issues) console.error(`  • ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

export const env = parsed.data;

// Safety net: the test suite may only ever talk to a local throwaway database and in-memory storage.
if (env.NODE_ENV === 'test') {
  const host = (() => {
    try {
      return new URL(env.DATABASE_URL).hostname;
    } catch {
      return '';
    }
  })();
  if (!['127.0.0.1', 'localhost', '::1'].includes(host) || env.STORAGE_DRIVER !== 'memory' || env.REDIS_URL) {
    console.error('❌ Refusing to run tests against a non-local database, real storage or real Redis.');
    process.exit(1);
  }
}
export const isProd = env.NODE_ENV === 'production';
export const clientOrigins = env.CLIENT_ORIGIN.split(',').map((s) => s.trim());

/** Fastify trustProxy value: a hop count, never `true` (which trusts any spoofed X-Forwarded-For). */
export const trustProxy: number | false = /^\d+$/.test(env.TRUST_PROXY) && Number(env.TRUST_PROXY) > 0 ? Number(env.TRUST_PROXY) : false;

import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { env } from './env.js';

/**
 * Admin sign-in is separate from user sign-in: one username and password from the
 * server's environment (ADMIN_USERNAME / ADMIN_PASSWORD_HASH), and its own token
 * signing key, so an admin token can never act as a user token or the reverse.
 */
const ADMIN_TTL = '1h';
const ADMIN_AUD = 'vschat-admin';
const SCRYPT = { r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const adminKey = crypto.createHmac('sha256', env.JWT_ACCESS_SECRET).update('vschat-admin-token-key').digest();

export const adminEnabled = () => !!env.ADMIN_USERNAME && !!env.ADMIN_PASSWORD_HASH;

/** Hash format: scrypt$<N>$<saltB64>$<hashB64>. Made by `npm run admin:set`. */
export function hashAdminPassword(password: string) {
  const N = 2 ** 15;
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32, { N, ...SCRYPT });
  return `scrypt$${N}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password: string, stored: string) {
  const [kind, n, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !n || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const got = crypto.scryptSync(password, Buffer.from(salt, 'base64'), expected.length, { N: Number(n), ...SCRYPT });
  return crypto.timingSafeEqual(got, expected);
}

const sameText = (a: string, b: string) =>
  crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());

/** Checks the admin credentials. Always runs the full hash, so timing reveals nothing. */
export function checkAdminLogin(username: string, password: string) {
  if (!adminEnabled()) return false;
  const nameOk = sameText(username.trim().toLowerCase(), env.ADMIN_USERNAME.trim().toLowerCase());
  const passOk = verifyPassword(password, env.ADMIN_PASSWORD_HASH);
  return nameOk && passOk;
}

export function signAdmin() {
  return jwt.sign({ sub: 'admin', role: 'admin' }, adminKey, { expiresIn: ADMIN_TTL, audience: ADMIN_AUD });
}

export async function requireAdmin(req: FastifyRequest, reply: FastifyReply) {
  if (!adminEnabled()) return reply.code(404).send({ error: 'Not found' });
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
  if (!token) return reply.code(401).send({ error: 'Not authenticated' });
  try {
    const claims = jwt.verify(token, adminKey, { audience: ADMIN_AUD }) as { role?: string };
    if (claims.role !== 'admin') throw new Error('not admin');
  } catch {
    return reply.code(401).send({ error: 'Admin session expired' });
  }
}

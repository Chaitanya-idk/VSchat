/** Embedded throwaway PostgreSQL (PGlite) used by the security suite. Never a real database. */
export const TEST_DB_PORT = 54329;
export const TEST_DB_URL = `postgresql://postgres:postgres@127.0.0.1:${TEST_DB_PORT}/postgres?sslmode=disable&connection_limit=1&pgbouncer=true`;

// Test-only admin login for the admin panel checks (same hash format as src/admin-auth.ts).
import { randomBytes, scryptSync } from 'node:crypto';
export const ADMIN_TEST_PASSWORD = `test-admin-${randomBytes(9).toString('hex')}`;
const adminSalt = randomBytes(16);
export const ADMIN_TEST_HASH = `scrypt$16384$${adminSalt.toString('base64')}$${scryptSync(ADMIN_TEST_PASSWORD, adminSalt, 32, { N: 16384, r: 8, p: 1 }).toString('base64')}`;

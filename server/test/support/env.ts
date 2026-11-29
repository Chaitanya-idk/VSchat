/**
 * Imported FIRST by every security test file. Pins the server to test-only
 * resources before any app module loads:
 *  - NODE_ENV=test disables loading the real .env (see src/env.ts)
 *  - a local throwaway database, in-memory storage, in-memory cache
 * src/env.ts additionally refuses to start in test mode if any of these point elsewhere.
 */
import { ADMIN_TEST_HASH, TEST_DB_URL } from './constants.js';

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: TEST_DB_URL,
  DIRECT_URL: TEST_DB_URL,
  SUPABASE_URL: 'https://test.invalid',
  SUPABASE_SERVICE_ROLE_KEY: 'test-only-not-a-real-key',
  STORAGE_DRIVER: 'memory',
  REDIS_URL: '',
  JWT_ACCESS_SECRET: 'test-access-secret-0123456789-abcdefghijklmnop',
  JWT_REFRESH_SECRET: 'test-refresh-secret-0123456789-abcdefghijklmno',
  CLIENT_ORIGIN: 'http://localhost:5173',
  METERED_DOMAIN: '',
  METERED_API_KEY: '',
  TURN_URLS: '',
  ADMIN_USERNAME: 'sec-admin',
  // scrypt hash of ADMIN_TEST_PASSWORD (see constants.ts)
  ADMIN_PASSWORD_HASH: ADMIN_TEST_HASH,
});

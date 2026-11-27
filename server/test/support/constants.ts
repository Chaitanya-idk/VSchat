/** Embedded throwaway PostgreSQL (PGlite) used by the security suite. Never a real database. */
export const TEST_DB_PORT = 54329;
export const TEST_DB_URL = `postgresql://postgres:postgres@127.0.0.1:${TEST_DB_PORT}/postgres?sslmode=disable&connection_limit=1&pgbouncer=true`;

/**
 * Runs once before the whole security suite: boots an in-memory PostgreSQL
 * (PGlite) on a local port and creates the schema in it. Nothing here can reach
 * the real Supabase database: the URL is hard-coded to 127.0.0.1.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
// Kept in sync with test/support/constants.ts (inlined: this file loads before the TS loader).
const TEST_DB_PORT = 54329;
const TEST_DB_URL = `postgresql://postgres:postgres@127.0.0.1:${TEST_DB_PORT}/postgres?sslmode=disable&connection_limit=1&pgbouncer=true`;

let db: PGlite | undefined;
let server: PGLiteSocketServer | undefined;

export async function globalSetup() {
  rmSync('test/results', { recursive: true, force: true });
  mkdirSync('test/results', { recursive: true });

  db = await PGlite.create(); // in-memory, discarded at teardown
  server = new PGLiteSocketServer({ db, port: TEST_DB_PORT, host: '127.0.0.1' });
  await server.start();

  // Async on purpose: the database answers from this same process, so we must not block it.
  const out: string[] = [];
  const code = await new Promise<number | null>((resolve) => {
    const child = spawn(process.execPath, ['node_modules/prisma/build/index.js', 'db', 'push', '--skip-generate'], {
      env: { ...process.env, DATABASE_URL: TEST_DB_URL, DIRECT_URL: TEST_DB_URL },
    });
    child.stdout.on('data', (d) => out.push(String(d)));
    child.stderr.on('data', (d) => out.push(String(d)));
    child.on('close', resolve);
  });
  if (code !== 0) throw new Error(`Could not create the test schema:
${out.join('')}`);
}

export async function globalTeardown() {
  await server?.stop();
  await db?.close();
}

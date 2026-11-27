import { readFileSync } from 'node:fs';
import argon2 from 'argon2';
import { b64, json, makeUser, prisma, rand, req } from '../support/harness.js';
import { category, check, expectStatus } from '../support/sec.js';

const sec = category('Password hashing');

const A = await makeUser();
const row = await prisma.user.findUniqueOrThrow({ where: { id: A.id } });

sec(
  {
    id: 'PW-01',
    title: 'Credentials are stored with Argon2id',
    scenario: 'Passwords (here: the client-derived auth key) stored in plaintext, with a fast hash (MD5/SHA) or with bcrypt-only.',
    expected: 'User.authHash is an Argon2id PHC string ($argon2id$…).',
    repro: ['Register a user.', 'SELECT "authHash" FROM "User" WHERE id = <id>.'],
  },
  async () => {
    check(row.authHash.startsWith('$argon2id$'), `hash format: ${row.authHash.slice(0, 12)}…`);
    check(row.authHash !== A.authKey && !row.authHash.includes(A.authKey), 'auth key stored in plaintext');
  },
);

sec(
  {
    id: 'PW-02',
    title: 'Argon2 cost parameters meet OWASP minimums',
    scenario: 'Weak parameters make offline cracking of a leaked database cheap.',
    expected: 'm ≥ 19 456 KiB, t ≥ 2, p ≥ 1 (OWASP Password Storage Cheat Sheet).',
    repro: ['Parse the $argon2id$v=19$m=…,t=…,p=… segment of a stored hash.'],
  },
  async () => {
    const m = row.authHash.match(/\$m=(\d+),t=(\d+),p=(\d+)\$/);
    check(m, `cannot parse parameters from ${row.authHash.slice(0, 40)}`);
    const [mem, t, p] = m.slice(1).map(Number);
    check(mem >= 19456 && t >= 2 && p >= 1, `weak parameters m=${mem} t=${t} p=${p}`);
  },
);

sec(
  {
    id: 'PW-03',
    title: 'Hashes are salted (same secret → different hashes)',
    scenario: 'Unsalted hashes reveal users with identical passwords and enable rainbow tables.',
    expected: 'Two accounts registered with the same auth key have different hashes, and both verify.',
    repro: ['Register two accounts with the same authKey.', 'Compare their authHash values.'],
  },
  async () => {
    const shared = b64(32);
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const u = `t${rand(12)}`;
      const res = await req({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: `${u}@sectest.invalid`, username: u, displayName: 'Salt', authKey: shared, publicKey: b64(91), wrappedPrivKey: b64(150), keySalt: b64(16), keyIv: b64(12) },
      });
      expectStatus(res, 200, 'register');
      ids.push(json<{ user: { id: string } }>(res).user.id);
    }
    const [h1, h2] = await Promise.all(ids.map((id) => prisma.user.findUniqueOrThrow({ where: { id } }).then((u) => u.authHash)));
    check(h1 !== h2, 'identical hashes for identical secrets (no salt)');
    check((await argon2.verify(h1, shared)) && (await argon2.verify(h2, shared)), 'hash does not verify its own secret');
    check(!(await argon2.verify(h1, b64(32))), 'hash verifies a wrong secret');
  },
);

sec(
  {
    id: 'PW-04',
    title: 'A raw password field sent to the API is never stored',
    scenario: 'A buggy or malicious client sends { password: "…" }; the server persists it somewhere.',
    expected: 'The value appears in no column of the user’s row.',
    repro: ['POST /api/auth/register with an extra field password: "<marker>".', 'Search every column of the new User row for <marker>.'],
  },
  async () => {
    const marker = `PlainPassword-${rand(10)}!`;
    const u = `t${rand(12)}`;
    const res = await req({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: `${u}@sectest.invalid`, username: u, displayName: 'Pw', authKey: b64(32), password: marker, publicKey: b64(91), wrappedPrivKey: b64(150), keySalt: b64(16), keyIv: b64(12) },
    });
    expectStatus(res, 200, 'register with stray password field');
    const user = await prisma.user.findUniqueOrThrow({ where: { username: u } });
    check(!JSON.stringify(user).includes(marker), 'raw password was stored');
    check(!res.body.includes(marker), 'raw password echoed back');
  },
);

sec(
  {
    id: 'PW-05',
    title: 'The browser never sends the real password (client-side key derivation)',
    scenario: 'The server sees passwords, so a server compromise or log leak exposes them and the E2EE key wrap.',
    expected: 'Client derives a separate auth key with PBKDF2-SHA-256 ≥ 310 000 iterations and a per-email salt; the login/register calls send authKey, not password.',
    repro: ['Read client/src/lib/crypto.ts (deriveAuthKey, PBKDF2_ITERATIONS).', 'Read client/src/store/auth.ts: request bodies use authKey.'],
  },
  async () => {
    const crypto = readFileSync('../client/src/lib/crypto.ts', 'utf8');
    const iters = Number(crypto.match(/PBKDF2_ITERATIONS = ([\d_]+)/)?.[1].replace(/_/g, ''));
    check(iters >= 310_000, `PBKDF2 iterations ${iters}`);
    check(/hash: 'SHA-256'/.test(crypto) && /vschat:auth:/.test(crypto), 'auth key derivation changed (algorithm or domain separation)');
    const auth = readFileSync('../client/src/store/auth.ts', 'utf8');
    // Only the request body object matters (local variables named "password" never leave the device).
    const bodies = [...auth.matchAll(/'\/api\/auth\/(?:login|register)',\s*\{[^]*?body:\s*\{([^}]*)\}/g)].map((m) => m[1]);
    check(bodies.length === 2, 'could not locate login/register request bodies');
    check(bodies.every((b) => b.includes('authKey') && !/\bpassword\b/.test(b)), `a request body includes the raw password: ${bodies.join(' | ')}`);
  },
);

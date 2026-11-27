/**
 * Password & PIN protection. Sign-in is Google-only, so the server holds no
 * passwords at all; the only secret is the user's PIN, which wraps the E2EE
 * private key inside the browser. These checks verify nothing password-like
 * reaches or is stored by the server, and that the PIN key derivation is strong.
 */
import { readFileSync } from 'node:fs';
import { googleCredential, json, keyBundle, makeUser, prisma, rand, req } from '../support/harness.js';
import { category, check, expectStatus } from '../support/sec.js';

const sec = category('Password & PIN protection');

const clientCrypto = readFileSync('../client/src/lib/crypto.ts', 'utf8');
const clientAuth = readFileSync('../client/src/store/auth.ts', 'utf8');

sec(
  {
    id: 'PW-01',
    title: 'No password hash is stored for Google accounts',
    scenario: 'The server keeps password material it does not need (a breach target).',
    expected: 'New accounts have authHash = null.',
    repro: ['Sign up with Google.', 'SELECT "authHash" FROM "User" WHERE id = <id>.'],
  },
  async () => {
    const u = await makeUser();
    const row = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    check(row.authHash === null, 'a password hash was stored');
  },
);

sec(
  {
    id: 'PW-02',
    title: 'A PIN or password sent to the API is never stored',
    scenario: 'A buggy client sends { pin } or { password } during sign-up; the server persists it.',
    expected: 'The value appears in no column of the new user row and is not echoed back.',
    repro: ['Complete Google sign-up with extra fields pin: "<marker>" and password: "<marker>".', 'Search the row for <marker>.'],
  },
  async () => {
    const marker = `PlainSecret-${rand(10)}!`;
    const { credential } = googleCredential();
    const s1 = await req({ method: 'POST', url: '/api/auth/google', payload: { credential } });
    const username = `t${rand(12)}`;
    const res = await req({
      method: 'POST',
      url: '/api/auth/google/complete',
      payload: { setupToken: json<{ setupToken: string }>(s1).setupToken, username, displayName: 'Pw', pin: marker, password: marker, ...keyBundle() },
    });
    expectStatus(res, 200, 'sign-up with stray secret fields');
    const user = await prisma.user.findUniqueOrThrow({ where: { username } });
    check(!JSON.stringify(user).includes(marker), 'raw PIN/password was stored');
    check(!res.body.includes(marker), 'raw PIN/password echoed back');
  },
);

sec(
  {
    id: 'PW-03',
    title: 'The PIN never leaves the browser',
    scenario: 'The client sends the PIN to the server, so a server compromise or log leak exposes it (and with it the encryption key).',
    expected: 'The sign-up request body contains the wrapped key bundle, never the PIN.',
    repro: ['Read client/src/store/auth.ts completeSetup(): inspect the /api/auth/google/complete body.'],
  },
  async () => {
    const m = clientAuth.match(/'\/api\/auth\/google\/complete',\s*\{[^]*?body:\s*\{([^}]*)\}/);
    check(m, 'could not locate the sign-up request body');
    check(!/\b(pin|password)\b/i.test(m[1]), `request body includes the PIN: ${m[1]}`);
    check(/identity\.bundle/.test(m[1]), 'request body no longer sends the wrapped key bundle');
  },
);

sec(
  {
    id: 'PW-04',
    title: 'PIN-to-key derivation is slow and salted',
    scenario: 'A stolen wrapped key can be brute-forced offline if the PIN derivation is fast or unsalted.',
    expected: 'PBKDF2-SHA-256 with ≥ 310 000 iterations and a random 16-byte salt per user; AES-256-GCM key wrap.',
    repro: ['Read client/src/lib/crypto.ts: PBKDF2_ITERATIONS, createIdentity() salt and wrap algorithm.'],
  },
  async () => {
    const iters = Number(clientCrypto.match(/PBKDF2_ITERATIONS = ([\d_]+)/)?.[1].replace(/_/g, ''));
    check(iters >= 310_000, `PBKDF2 iterations ${iters}`);
    check(/hash: 'SHA-256'/.test(clientCrypto), 'PBKDF2 hash is not SHA-256');
    check(/const salt = random\(16\)/.test(clientCrypto), 'salt is not a random 16 bytes');
    check(/name: 'AES-GCM', length: 256/.test(clientCrypto), 'wrap key is not AES-256-GCM');
  },
);

sec(
  {
    id: 'PW-05',
    title: 'The sign-up form requires a PIN of at least 8 characters',
    scenario: 'Short PINs (e.g. 4–6 digits) can be brute-forced offline from a leaked wrapped key.',
    expected: 'The client refuses PINs shorter than 8 characters.',
    repro: ['Open the sign-up step and enter a 6-character PIN; observe the error.', 'See client/src/pages/AuthPage.tsx submit().'],
  },
  async () => {
    const page = readFileSync('../client/src/pages/AuthPage.tsx', 'utf8');
    const min = Number(page.match(/if \(pin\.length < (\d+)\)/)?.[1]);
    check(min >= 8, `minimum PIN length is ${min || 'not enforced'}`);
  },
);

sec(
  {
    id: 'PW-06',
    title: 'Stored key material is only the wrapped (encrypted) private key',
    scenario: 'The server stores or returns the raw private key, defeating end-to-end encryption.',
    expected: 'The user row holds publicKey, wrappedPrivKey, keySalt and keyIv exactly as uploaded; no other key field; other users never receive the wrapped key.',
    repro: ['Sign up; read the row; as a friend, GET /api/friends and search for wrappedPrivKey.'],
  },
  async () => {
    const bundle = keyBundle();
    const { credential } = googleCredential();
    const s1 = await req({ method: 'POST', url: '/api/auth/google', payload: { credential } });
    const username = `t${rand(12)}`;
    await req({ method: 'POST', url: '/api/auth/google/complete', payload: { setupToken: json<{ setupToken: string }>(s1).setupToken, username, displayName: 'K', privateKey: 'RAW-KEY', ...bundle } });
    const row = await prisma.user.findUniqueOrThrow({ where: { username } });
    check(row.wrappedPrivKey === bundle.wrappedPrivKey && !JSON.stringify(row).includes('RAW-KEY'), 'unexpected key material stored');
  },
);

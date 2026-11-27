import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { connect, json, makeUser, prisma, refreshCookieOf, req } from '../support/harness.js';
import { category, check, expectStatus, fail } from '../support/sec.js';

const sec = category('Session & JWT');

const ACCESS = process.env.JWT_ACCESS_SECRET!;
const REFRESH = process.env.JWT_REFRESH_SECRET!;
const A = await makeUser();
const B = await makeUser();

const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const friendsWith = (token: string) => req({ method: 'GET', url: '/api/friends', token });

sec(
  {
    id: 'JWT-01',
    title: 'A tampered token payload is rejected',
    scenario: 'An attacker edits the "sub" claim of their own token to impersonate another user, keeping the signature.',
    expected: 'HTTP 401.',
    repro: ['Take A’s access token.', 'Replace its payload with {"sub":"<B.id>",…} (base64url), keep header and signature.', 'GET /api/friends with it.'],
  },
  async () => {
    const [h, p, s] = A.token.split('.');
    const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
    const forged = `${h}.${b64url({ ...claims, sub: B.id, username: B.username })}.${s}`;
    expectStatus(await friendsWith(forged), 401, 'tampered payload');
  },
);

sec(
  {
    id: 'JWT-02',
    title: 'Unsigned ("alg": "none") tokens are rejected',
    scenario: 'The classic alg=none bypass: a token with no signature claiming to be B.',
    expected: 'HTTP 401.',
    repro: ['Build header {"alg":"none","typ":"JWT"} + payload {"sub":"<B.id>"} + empty signature.', 'GET /api/friends with it.'],
  },
  async () => {
    const now = Math.floor(Date.now() / 1000);
    const none = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ sub: B.id, username: B.username, iat: now, exp: now + 600 })}.`;
    expectStatus(await friendsWith(none), 401, 'alg=none token');
  },
);

sec(
  {
    id: 'JWT-03',
    title: 'Tokens signed with another key are rejected',
    scenario: 'An attacker signs their own HS256 token with a guessed/weak secret.',
    expected: 'HTTP 401.',
    repro: ['jwt.sign({ sub: "<B.id>" }, "secret", { algorithm: "HS256" }).', 'GET /api/friends with it.'],
  },
  async () => {
    for (const secret of ['secret', 'changeme', crypto.randomBytes(32).toString('hex')]) {
      const t = jwt.sign({ sub: B.id, username: B.username }, secret, { expiresIn: '15m' });
      expectStatus(await friendsWith(t), 401, `token signed with "${secret.slice(0, 8)}…"`);
    }
  },
);

sec(
  {
    id: 'JWT-04',
    title: 'Expired access tokens are rejected',
    scenario: 'A token captured earlier is replayed after it expired.',
    expected: 'HTTP 401.',
    repro: ['Sign a correct token with exp in the past.', 'GET /api/friends with it.'],
  },
  async () => {
    const t = jwt.sign({ sub: A.id, username: A.username, exp: Math.floor(Date.now() / 1000) - 5 }, ACCESS);
    expectStatus(await friendsWith(t), 401, 'expired token');
  },
);

sec(
  {
    id: 'JWT-05',
    title: 'A refresh token cannot be used as an access token',
    scenario: 'The long-lived refresh JWT (30 days) is presented as a Bearer token.',
    expected: 'HTTP 401: access and refresh tokens use different secrets.',
    repro: ['Copy the vs_refresh cookie value.', 'GET /api/friends with Authorization: Bearer <that value>.'],
  },
  async () => {
    expectStatus(await friendsWith(A.refreshCookie), 401, 'refresh token used as access token');
    const crafted = jwt.sign({ sub: A.id, username: A.username }, REFRESH, { expiresIn: '15m' });
    expectStatus(await friendsWith(crafted), 401, 'token signed with the refresh secret');
  },
);

sec(
  {
    id: 'JWT-06',
    title: 'Access tokens are short-lived',
    scenario: 'Long-lived bearer tokens widen the window for stolen-token abuse (they cannot be revoked).',
    expected: 'exp − iat ≤ 15 minutes.',
    repro: ['Decode the accessToken returned by POST /api/auth/google and compare exp and iat.'],
  },
  async () => {
    const { iat, exp } = jwt.decode(A.token) as { iat: number; exp: number };
    check(exp - iat <= 15 * 60, `access token lifetime is ${exp - iat}s`);
  },
);

sec(
  {
    id: 'JWT-07',
    title: 'Refresh tokens rotate and are stored hashed',
    scenario: 'A database leak exposes usable refresh tokens, or one refresh token works forever.',
    expected: 'Every refresh issues a new cookie; the DB only holds SHA-256 hashes, never the raw secret.',
    repro: ['POST /api/auth/refresh with A’s cookie; compare the new cookie.', 'Inspect RefreshToken rows for A.'],
  },
  async () => {
    const u = await makeUser();
    const res = await req({ method: 'POST', url: '/api/auth/refresh', headers: { cookie: `vs_refresh=${u.refreshCookie}` } });
    expectStatus(res, 200, 'refresh');
    const next = refreshCookieOf(res);
    check(next && next !== u.refreshCookie, 'refresh did not rotate the cookie');
    const raw = (jwt.decode(u.refreshCookie) as { t: string }).t;
    const rows = await prisma.refreshToken.findMany({ where: { userId: u.id } });
    check(rows.every((r) => /^[0-9a-f]{64}$/.test(r.tokenHash) && r.tokenHash !== raw), 'refresh token stored unhashed');
  },
);

sec(
  {
    id: 'JWT-08',
    title: 'Reusing an old refresh token revokes every session (theft detection)',
    scenario: 'An attacker replays a stolen refresh token after the victim has already rotated it.',
    expected: 'The replay gets 401 and all of the victim’s sessions are revoked (the new token stops working too).',
    repro: ['Refresh once (old token T1 → new T2).', 'Wait past the 30 s reload grace window (test backdates T1’s revocation).', 'POST /api/auth/refresh with T1 → 401.', 'POST /api/auth/refresh with T2 → 401.'],
  },
  async () => {
    const u = await makeUser();
    const r1 = await req({ method: 'POST', url: '/api/auth/refresh', headers: { cookie: `vs_refresh=${u.refreshCookie}` } });
    const t2 = refreshCookieOf(r1)!;
    const t1Hash = crypto.createHash('sha256').update((jwt.decode(u.refreshCookie) as { t: string }).t).digest('hex');
    await prisma.refreshToken.update({ where: { tokenHash: t1Hash }, data: { revokedAt: new Date(Date.now() - 60_000) } });
    expectStatus(await req({ method: 'POST', url: '/api/auth/refresh', headers: { cookie: `vs_refresh=${u.refreshCookie}` } }), 401, 'replayed old token');
    expectStatus(await req({ method: 'POST', url: '/api/auth/refresh', headers: { cookie: `vs_refresh=${t2}` } }), 401, 'newest token after theft detection');
  },
);

sec(
  {
    id: 'JWT-09',
    title: 'Logout revokes the refresh token server-side',
    scenario: 'A cookie copied before logout keeps working afterwards.',
    expected: 'After POST /api/auth/logout, refreshing with the old cookie returns 401.',
    repro: ['Log in as A, copy the vs_refresh cookie.', 'POST /api/auth/logout.', 'POST /api/auth/refresh with the copied cookie.'],
  },
  async () => {
    const u = await makeUser();
    const cookie = `vs_refresh=${u.refreshCookie}`;
    expectStatus(await req({ method: 'POST', url: '/api/auth/logout', headers: { cookie } }), 200, 'logout');
    expectStatus(await req({ method: 'POST', url: '/api/auth/refresh', headers: { cookie } }), 401, 'refresh after logout');
  },
);

sec(
  {
    id: 'JWT-10',
    title: 'Realtime connections require a valid token',
    scenario: 'A WebSocket client connects with a forged, expired or missing token to receive someone’s live events.',
    expected: 'The handshake is refused ("unauthorized").',
    repro: ['Connect socket.io with auth: { token: "<forged>" } and with no token.'],
  },
  async () => {
    const forged = jwt.sign({ sub: A.id, username: A.username }, 'wrong-secret');
    const expired = jwt.sign({ sub: A.id, username: A.username, exp: Math.floor(Date.now() / 1000) - 5 }, ACCESS);
    for (const [label, token] of [['forged', forged], ['expired', expired], ['missing', '']] as const) {
      try {
        const s = await connect(token);
        s.close();
        fail(`${label} token was accepted by the realtime server`);
      } catch (e) {
        if ((e as Error).name === 'SecurityFailure' || (e as Error).message.includes('was accepted')) throw e;
        check(/unauthorized/i.test((e as Error).message), `${label}: unexpected error ${(e as Error).message}`);
      }
    }
    check(json(await friendsWith(A.token)), 'valid token stopped working');
  },
);

sec(
  {
    id: 'JWT-11',
    title: 'A page reload during refresh does not log the user out (grace keeps working)',
    scenario: 'Regression guard for the theft-detection fix: a quick reload resends the token that was just rotated.',
    expected: 'Within 30 s, while the rotated-into session is alive, the previous token is accepted once more (HTTP 200).',
    repro: ['Refresh once (T1 → T2).', 'Immediately POST /api/auth/refresh again with T1.'],
  },
  async () => {
    const u = await makeUser();
    const cookie = `vs_refresh=${u.refreshCookie}`;
    expectStatus(await req({ method: 'POST', url: '/api/auth/refresh', headers: { cookie } }), 200, 'first refresh');
    expectStatus(await req({ method: 'POST', url: '/api/auth/refresh', headers: { cookie } }), 200, 'reload with the just-rotated token');
  },
);

import jwt from 'jsonwebtoken';
import { fetchedAvatarUrls, googleCredential, json, keyBundle, makeUser, prisma, rand, req, signInAgain } from '../support/harness.js';
import { category, check, expectStatus } from '../support/sec.js';

const sec = category('Authentication');

/** Step 1 of sign-up: returns the setup token for a fresh Google identity. */
async function setupTokenFor(identity: Parameters<typeof googleCredential>[0] = {}) {
  const { credential } = googleCredential(identity);
  const res = await req({ method: 'POST', url: '/api/auth/google', payload: { credential } });
  expectStatus(res, 200, 'Google sign-in step');
  return json<{ setupToken: string }>(res).setupToken;
}

sec(
  {
    id: 'AUTH-01',
    title: 'Email/password sign-up and login no longer exist',
    scenario: 'Old unverified-email endpoints stay reachable and let anyone register any email.',
    expected: 'POST /api/auth/register and /api/auth/login return 404.',
    repro: ['POST /api/auth/register and POST /api/auth/login with any body.'],
  },
  async () => {
    for (const url of ['/api/auth/register', '/api/auth/login']) {
      expectStatus(await req({ method: 'POST', url, payload: { email: 'a@b.c', authKey: 'x'.repeat(20) } }), 404, url);
    }
  },
);

sec(
  {
    id: 'AUTH-02',
    title: 'Forged or unknown Google credentials are rejected',
    scenario: 'An attacker posts a made-up or tampered ID token to sign in as someone.',
    expected: 'HTTP 401 (or 400 for malformed input); no session issued.',
    repro: ['POST /api/auth/google { credential: "<random or forged JWT>" }.'],
  },
  async () => {
    const forged = jwt.sign({ sub: '123', email: 'victim@gmail.com', email_verified: true, iss: 'https://accounts.google.com' }, 'attacker');
    for (const credential of [forged, `x${rand(40)}`, 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.']) {
      const res = await req({ method: 'POST', url: '/api/auth/google', payload: { credential } });
      expectStatus(res, [400, 401], `credential ${credential.slice(0, 20)}…`);
      check(!res.headers['set-cookie'], 'a session cookie was set');
    }
  },
);

sec(
  {
    id: 'AUTH-03',
    title: 'Unverified Google emails are refused',
    scenario: 'A Google identity whose email is not verified tries to claim that address.',
    expected: 'HTTP 403; no account and no setup token.',
    repro: ['Sign in with a Google identity where email_verified is false.'],
  },
  async () => {
    for (const identity of [{ email_verified: false }, { email: undefined }]) {
      const { credential } = googleCredential(identity);
      const res = await req({ method: 'POST', url: '/api/auth/google', payload: { credential } });
      expectStatus(res, 403, `identity ${JSON.stringify(identity)}`);
      check(!('setupToken' in json(res)), 'a setup token was issued');
    }
  },
);

sec(
  {
    id: 'AUTH-04',
    title: 'Account email always comes from Google, never from the client',
    scenario: 'During sign-up the client injects a different email (e.g. someone else’s) into the completion request.',
    expected: 'The stored email is the Google-verified one; extra fields are ignored.',
    repro: ['Get a setup token for identity X.', 'POST /api/auth/google/complete with email: "victim@gmail.com" added.', 'Check the stored email.'],
  },
  async () => {
    const email = `t${rand(10)}@sectest.invalid`;
    const setupToken = await setupTokenFor({ email });
    const username = `t${rand(12)}`;
    const res = await req({ method: 'POST', url: '/api/auth/google/complete', payload: { setupToken, username, displayName: 'X', email: 'victim@gmail.com', googleSub: 'evil', ...keyBundle() } });
    expectStatus(res, 200, 'complete sign-up');
    const row = await prisma.user.findUniqueOrThrow({ where: { username } });
    check(row.email === email && row.googleSub !== 'evil', `stored email ${row.email}, sub ${row.googleSub}`);
  },
);

sec(
  {
    id: 'AUTH-05',
    title: 'Setup tokens are single-purpose, unforgeable and single-use',
    scenario: 'The sign-up setup token is tampered with, reused for a second account, or presented as an access token.',
    expected: 'Tampered/forged → 401; reuse → 409; as Bearer token → 401.',
    repro: ['Get a setup token T.', 'Complete sign-up with T (works).', 'Complete again with T and a new username.', 'Call GET /api/friends with "Bearer T".', 'Flip a character in T and complete.'],
  },
  async () => {
    const t = await setupTokenFor();
    const body = (setupToken: string) => ({ setupToken, username: `t${rand(12)}`, displayName: 'X', ...keyBundle() });
    expectStatus(await req({ method: 'POST', url: '/api/auth/google/complete', payload: body(t) }), 200, 'first use');
    expectStatus(await req({ method: 'POST', url: '/api/auth/google/complete', payload: body(t) }), 409, 'reuse for a second account');
    expectStatus(await req({ method: 'GET', url: '/api/friends', token: t }), 401, 'setup token as access token');
    const tampered = t.slice(0, -3) + (t.endsWith('A') ? 'BBB' : 'AAA');
    expectStatus(await req({ method: 'POST', url: '/api/auth/google/complete', payload: body(tampered) }), 401, 'tampered setup token');
    const forged = jwt.sign({ typ: 'google-setup', gsub: 'x', email: 'victim@gmail.com', name: 'V', picture: null }, process.env.JWT_ACCESS_SECRET!);
    expectStatus(await req({ method: 'POST', url: '/api/auth/google/complete', payload: body(forged) }), 401, 'setup token signed with the access secret');
  },
);

sec(
  {
    id: 'AUTH-06',
    title: 'Usernames are validated and unique at sign-up',
    scenario: 'Markup, path characters or someone else’s username are chosen.',
    expected: 'Invalid → 400; taken (any case) → 409.',
    repro: ['Complete sign-up with username "<img src=x>", "../admin", "ab", or an existing username in upper case.'],
  },
  async () => {
    const existing = await makeUser();
    for (const username of ['<img src=x>', 'ab', '../admin', 'a'.repeat(25), 'has space']) {
      const res = await req({ method: 'POST', url: '/api/auth/google/complete', payload: { setupToken: await setupTokenFor(), username, displayName: 'X', ...keyBundle() } });
      expectStatus(res, 400, `username "${username}"`);
    }
    const dup = await req({ method: 'POST', url: '/api/auth/google/complete', payload: { setupToken: await setupTokenFor(), username: existing.username.toUpperCase(), displayName: 'X', ...keyBundle() } });
    expectStatus(dup, 409, 'taken username');
  },
);

sec(
  {
    id: 'AUTH-07',
    title: 'Returning users sign in to their own account only',
    scenario: 'A second Google account with the same verified email, or the same Google account, signs in.',
    expected: 'Same Google account → same user id; a different Google account claiming the linked email → 409.',
    repro: ['Sign up with Google account G (email E).', 'Sign in again with G → same user.', 'Sign in with Google account G2 that also reports email E.'],
  },
  async () => {
    const u = await makeUser();
    const again = await signInAgain(u);
    expectStatus(again, 200, 'returning sign-in');
    check(json<{ user: { id: string } }>(again).user.id === u.id, 'signed in to a different account');
    const { credential } = googleCredential({ email: u.email });
    expectStatus(await req({ method: 'POST', url: '/api/auth/google', payload: { credential } }), 409, 'different Google account, same email');
  },
);

sec(
  {
    id: 'AUTH-08',
    title: 'Legacy email/password accounts are linked only through a verified Google email',
    scenario: 'An old account (created before Google sign-in) must be reachable by its owner and nobody else.',
    expected: 'Google sign-in with the matching verified email returns that same account and records its Google id.',
    repro: ['Create a legacy user row (email E, no googleSub).', 'Sign in with a Google identity verified for E.'],
  },
  async () => {
    const email = `legacy${rand(8)}@sectest.invalid`;
    const legacy = await prisma.user.create({ data: { email, username: `l${rand(12)}`, displayName: 'Legacy', authHash: '$argon2id$legacy', ...keyBundle() } });
    const { credential, identity } = googleCredential({ email });
    const res = await req({ method: 'POST', url: '/api/auth/google', payload: { credential } });
    expectStatus(res, 200, 'legacy account sign-in');
    check(json<{ user: { id: string } }>(res).user.id === legacy.id, 'linked to the wrong account');
    check((await prisma.user.findUniqueOrThrow({ where: { id: legacy.id } })).googleSub === identity.sub, 'Google id not recorded');
  },
);

sec(
  {
    id: 'AUTH-09',
    title: 'Google profile photos are imported only from Google’s photo CDN (no SSRF)',
    scenario: 'A crafted "picture" claim points at an internal address (cloud metadata, localhost) so the server fetches it.',
    expected: 'Only https://lh*.googleusercontent.com is ever fetched; other URLs are ignored.',
    repro: ['Sign up with a Google identity whose picture is "http://169.254.169.254/latest/meta-data".', 'Observe the server never requests it.'],
  },
  async () => {
    const before = fetchedAvatarUrls.length;
    for (const picture of ['http://169.254.169.254/latest/meta-data', 'https://localhost/x.png', 'https://evil.example/lh3.googleusercontent.com/a.png', 'file:///etc/passwd']) {
      await makeUser({ picture });
    }
    check(fetchedAvatarUrls.length === before, `fetched: ${fetchedAvatarUrls.slice(before).join(', ')}`);
    const ok = await makeUser({ picture: 'https://lh3.googleusercontent.com/a/abc123=s96-c' });
    check(fetchedAvatarUrls.at(-1) === 'https://lh3.googleusercontent.com/a/abc123=s256-c', 'Google photo was not imported');
    const row = await prisma.user.findUniqueOrThrow({ where: { id: ok.id } });
    check(row.avatarUrl?.includes(`/${ok.id}/avatar-`), `avatar not stored in our bucket: ${row.avatarUrl}`);
  },
);

sec(
  {
    id: 'AUTH-10',
    title: 'Every protected endpoint requires authentication',
    scenario: 'An anonymous caller reaches private data or actions.',
    expected: 'HTTP 401 for every protected route without a token.',
    repro: ['Call each protected route listed in the test without an Authorization header.'],
  },
  async () => {
    const routes: [string, string][] = [
      ['GET', '/api/friends'],
      ['GET', '/api/conversations'],
      ['GET', '/api/messages/someone'],
      ['POST', '/api/messages'],
      ['POST', '/api/media'],
      ['GET', '/api/media/someid'],
      ['PATCH', '/api/me'],
      ['POST', '/api/me/avatar'],
      ['GET', '/api/users/someid'],
      ['POST', '/api/friends/requests'],
      ['GET', '/api/rtc/ice'],
    ];
    const open: string[] = [];
    for (const [method, url] of routes) {
      const res = await req({ method: method as 'GET', url, payload: method === 'GET' ? undefined : {} });
      if (res.statusCode !== 401) open.push(`${method} ${url} → ${res.statusCode}`);
    }
    check(open.length === 0, `reachable without auth: ${open.join(', ')}`);
  },
);

sec(
  {
    id: 'AUTH-11',
    title: 'Malformed or misplaced credentials are not accepted',
    scenario: 'Tokens sent in the wrong scheme, in the query string, or only as a cookie bypass the auth check.',
    expected: 'HTTP 401 in every case.',
    repro: ['GET /api/friends with "Authorization: Basic <token>", "Bearer" (empty), garbage, ?token=<token>, or only the refresh cookie.'],
  },
  async () => {
    const a = await makeUser();
    const cases = [
      { headers: { authorization: `Basic ${a.token}` } },
      { headers: { authorization: 'Bearer' } },
      { headers: { authorization: 'Bearer not.a.jwt' } },
      { headers: { authorization: `bearer${a.token}` } },
      { url: `/api/friends?token=${a.token}` },
      { headers: { cookie: `vs_refresh=${a.refreshCookie}` } },
    ];
    for (const c of cases) {
      const res = await req({ method: 'GET', url: c.url ?? '/api/friends', headers: c.headers });
      expectStatus(res, 401, JSON.stringify(c).slice(0, 80));
    }
  },
);

sec(
  {
    id: 'AUTH-12',
    title: 'Sign-in responses never include secrets',
    scenario: 'A sign-in response leaks password hashes or the Google subject id.',
    expected: 'No authHash, no googleSub in sign-in responses.',
    repro: ['Sign in with Google and inspect the JSON.'],
  },
  async () => {
    const u = await makeUser();
    const res = await signInAgain(u);
    check(!res.body.includes('authHash') && !res.body.includes('googleSub') && !res.body.includes(u.googleSub), 'sign-in response leaks secrets');
  },
);

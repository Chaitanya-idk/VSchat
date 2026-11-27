import { app, b64, collect, connect, keyBundle, makeFriends, makeUser, rand, signInAgain, sleep } from '../support/harness.js';
import { category, check, expectStatus } from '../support/sec.js';

const sec = category('Rate limiting');

/** Fires `n` sign-in attempts with bogus Google credentials from one client IP; returns the status codes. */
async function hammerLogin(n: number, ip: string, headers: (i: number) => Record<string, string> = () => ({})) {
  const codes: number[] = [];
  for (let i = 0; i < n; i++) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/google',
      remoteAddress: ip,
      headers: headers(i),
      payload: { credential: `forged.${b64(48)}` },
    });
    codes.push(res.statusCode);
  }
  return codes;
}

sec(
  {
    id: 'RL-01',
    title: 'Sign-in attempts are throttled per client',
    scenario: 'An attacker hammers the sign-in endpoint with forged Google credentials.',
    expected: 'After 10 attempts in a minute, further attempts get HTTP 429.',
    repro: ['POST /api/auth/google with invalid credentials 11 times within a minute from one IP.'],
  },
  async () => {
    const codes = await hammerLogin(12, '203.0.113.10');
    check(codes.slice(0, 10).every((c) => c === 401), `first 10 attempts: ${codes.slice(0, 10).join(',')}`);
    check(codes.slice(10).every((c) => c === 429), `attempts 11–12 returned ${codes.slice(10).join(',')} instead of 429`);
  },
);

sec(
  {
    id: 'RL-02',
    title: 'Throttling is per client, not global',
    scenario: 'An attacker locks every user out by exhausting a shared limit.',
    expected: 'A different client IP can still log in while one IP is throttled.',
    repro: ['Exhaust the login limit from IP 1.', 'Log in from IP 2 with valid credentials.'],
  },
  async () => {
    await hammerLogin(11, '203.0.113.20');
    const u = await makeUser();
    const res = await signInAgain(u, '203.0.113.21');
    expectStatus(res, 200, 'login from an unthrottled IP');
  },
);

sec(
  {
    id: 'RL-03',
    title: 'Spoofed X-Forwarded-For headers cannot bypass the sign-in limit',
    scenario: 'The attacker sends a new random X-Forwarded-For value with every attempt so each looks like a new client.',
    expected: 'Attempts from the same real connection are still throttled (HTTP 429 after 10).',
    repro: ['From one machine, POST /api/auth/google 15 times, each with a different "X-Forwarded-For: 1.2.3.<n>" header.', 'Observe whether a 429 is ever returned.'],
  },
  async () => {
    const codes = await hammerLogin(15, '203.0.113.30', (i) => ({ 'x-forwarded-for': `198.51.100.${i + 1}` }));
    check(codes.includes(429), `15 attempts with rotating X-Forwarded-For were never throttled (${[...new Set(codes)].join(',')})`);
  },
);

sec(
  {
    id: 'RL-04',
    title: 'Account creation is throttled',
    scenario: 'Mass registration of spam/bot accounts from one client.',
    expected: 'HTTP 429 after 10 registrations per minute from one IP.',
    repro: ['POST /api/auth/google/complete 11 times within a minute from one IP (any bodies).'],
  },
  async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/google/complete', remoteAddress: '203.0.113.40', payload: { setupToken: `x${rand(30)}`, username: `t${rand(10)}`, displayName: 'x', ...keyBundle() } });
      codes.push(res.statusCode);
    }
    check(codes.slice(10).every((c) => c === 429), `registrations 11–12 returned ${codes.slice(10).join(',')}`);
  },
);

sec(
  {
    id: 'RL-05',
    title: 'Friend-request spam is throttled',
    scenario: 'A user floods others (or the username space) with friend requests.',
    expected: 'HTTP 429 after 20 requests per minute.',
    repro: ['As one user, POST /api/friends/requests 21 times within a minute.'],
  },
  async () => {
    const u = await makeUser();
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/friends/requests',
        remoteAddress: '203.0.113.50',
        headers: { authorization: `Bearer ${u.token}` },
        payload: { username: `nobody${rand(8)}` },
      });
      codes.push(res.statusCode);
    }
    check(codes.slice(20).every((c) => c === 429), `requests 21–22 returned ${codes.slice(20).join(',')}`);
  },
);

sec(
  {
    id: 'RL-06',
    title: 'A global per-client ceiling applies to every route',
    scenario: 'Unauthenticated endpoints (e.g. username checks) are scraped at high volume.',
    expected: 'HTTP 429 after 300 requests per minute from one client.',
    repro: ['GET /api/auth/username-available?u=x 301 times within a minute from one IP.'],
  },
  async () => {
    let last = 0;
    for (let i = 0; i < 302; i++) {
      last = (await app.inject({ method: 'GET', url: `/api/auth/username-available?u=probe${i}`, remoteAddress: '203.0.113.60' })).statusCode;
    }
    check(last === 429, `request 302 returned ${last}`);
  },
);

sec(
  {
    id: 'RL-07',
    title: 'Realtime relay flooding is throttled',
    scenario: 'A friend floods encrypted relay (watch-party) events over the WebSocket.',
    expected: 'At most ~20 events per second are forwarded.',
    repro: ['A and B are friends with open sockets.', 'A emits 80 relay events instantly; count what B receives.'],
  },
  async () => {
    const A = await makeUser();
    const B = await makeUser();
    await makeFriends(A, B);
    const [sa, sb] = await Promise.all([connect(A.token), connect(B.token)]);
    await sleep(100);
    const got = collect(sb, 'relay', 700);
    for (let i = 0; i < 80; i++) sa.emit('relay', { to: B.id, channel: 'party', data: { ciphertext: b64(24), iv: b64(12) } });
    const n = (await got).length;
    check(n <= 25, `${n} of 80 flood events were delivered`);
  },
);

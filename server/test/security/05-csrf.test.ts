import { b64, makeFriends, makeUser, req } from '../support/harness.js';
import { category, check, expectStatus } from '../support/sec.js';

const sec = category('CSRF');

const EVIL = 'https://evil.example';
const A = await makeUser();
const B = await makeUser();
await makeFriends(A, B);

sec(
  {
    id: 'CSRF-01',
    title: 'Cookies alone cannot perform API actions',
    scenario: 'A malicious site makes the victim’s browser POST to the API with ambient cookies (no Authorization header).',
    expected: 'HTTP 401: the API authenticates with a Bearer token that cross-site requests cannot attach.',
    repro: ['Log in as A (refresh cookie set).', `From ${EVIL}, POST /api/messages and PATCH /api/me with credentials:"include" and no Authorization header.`],
  },
  async () => {
    const cookie = `vs_refresh=${A.refreshCookie}`;
    const sends = [
      { method: 'POST' as const, url: '/api/messages', payload: { to: B.id, type: 'TEXT', ciphertext: b64(40), iv: b64(12) } },
      { method: 'PATCH' as const, url: '/api/me', payload: { displayName: 'csrf' } },
      { method: 'DELETE' as const, url: `/api/friends/${B.id}` },
    ];
    for (const s of sends) {
      const res = await req({ ...s, headers: { cookie, origin: EVIL } });
      expectStatus(res, 401, `${s.method} ${s.url} with cookie only`);
    }
  },
);

sec(
  {
    id: 'CSRF-02',
    title: 'CORS does not grant other origins credentialed access',
    scenario: 'A preflight from an attacker origin asks to send credentials and an Authorization header.',
    expected: 'No Access-Control-Allow-Origin for the attacker origin; never "*".',
    repro: [`OPTIONS /api/messages with Origin: ${EVIL}, Access-Control-Request-Method: POST, Access-Control-Request-Headers: authorization.`],
  },
  async () => {
    const res = await req({
      method: 'OPTIONS',
      url: '/api/messages',
      headers: { origin: EVIL, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' },
    });
    const allow = res.headers['access-control-allow-origin'];
    check(allow !== EVIL && allow !== '*', `attacker origin allowed: ${allow}`);
    const good = await req({ method: 'OPTIONS', url: '/api/messages', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST' } });
    check(good.headers['access-control-allow-origin'] === 'http://localhost:5173', 'the real client origin is not allowed (config broken)');
  },
);

sec(
  {
    id: 'CSRF-03',
    title: 'Refresh cookie has safe attributes',
    scenario: 'A session cookie readable by scripts or sent on every cross-site request enables theft or CSRF.',
    expected: 'HttpOnly, scoped to Path=/api/auth, SameSite set (Lax in development; None only together with Secure in production).',
    repro: ['POST /api/auth/login and inspect the Set-Cookie header.'],
  },
  async () => {
    const res = await req({ method: 'POST', url: '/api/auth/login', payload: { email: A.email, authKey: A.authKey } });
    const raw = String(res.headers['set-cookie'] ?? '');
    check(/HttpOnly/i.test(raw), `cookie is not HttpOnly: ${raw}`);
    check(/Path=\/api\/auth/i.test(raw), `cookie path is not /api/auth: ${raw}`);
    check(/SameSite=(Lax|Strict)/i.test(raw) || (/SameSite=None/i.test(raw) && /Secure/i.test(raw)), `unsafe SameSite: ${raw}`);
  },
);

sec(
  {
    id: 'CSRF-04',
    title: 'Cross-site requests cannot rotate the session (refresh)',
    scenario: `A page on ${EVIL} POSTs to /api/auth/refresh with the victim’s cookie. In production the cookie is SameSite=None, so the browser sends it.`,
    expected: 'Requests whose Origin is not an allowed client origin are rejected (HTTP 403) before touching the session.',
    repro: ['Log in as A.', `POST /api/auth/refresh with Cookie: vs_refresh=<A's cookie> and Origin: ${EVIL}.`, 'Observe a new session is issued (200 + Set-Cookie).'],
  },
  async () => {
    const res = await req({ method: 'POST', url: '/api/auth/refresh', headers: { cookie: `vs_refresh=${A.refreshCookie}`, origin: EVIL } });
    expectStatus(res, 403, 'cross-origin refresh');
  },
);

sec(
  {
    id: 'CSRF-05',
    title: 'Cross-site requests cannot log the user out',
    scenario: `${EVIL} silently POSTs to /api/auth/logout (login CSRF / forced logout).`,
    expected: 'Rejected with HTTP 403 when the Origin is not an allowed client origin.',
    repro: [`POST /api/auth/logout with the victim's cookie and Origin: ${EVIL}.`],
  },
  async () => {
    const victim = await makeUser();
    const res = await req({ method: 'POST', url: '/api/auth/logout', headers: { cookie: `vs_refresh=${victim.refreshCookie}`, origin: EVIL } });
    expectStatus(res, 403, 'cross-origin logout');
  },
);

sec(
  {
    id: 'CSRF-06',
    title: 'HTML form posts (text/plain, urlencoded) cannot log in',
    scenario: 'A classic auto-submitting <form> posts credentials with a "simple" content type to avoid CORS preflight.',
    expected: 'Not accepted (4xx).',
    repro: ['POST /api/auth/login with Content-Type text/plain and application/x-www-form-urlencoded bodies.'],
  },
  async () => {
    for (const [type, body] of [
      ['text/plain', JSON.stringify({ email: A.email, authKey: A.authKey })],
      ['application/x-www-form-urlencoded', `email=${encodeURIComponent(A.email)}&authKey=${encodeURIComponent(A.authKey)}`],
    ]) {
      const res = await req({ method: 'POST', url: '/api/auth/login', headers: { 'content-type': type, origin: EVIL }, payload: body });
      check(res.statusCode >= 400 && res.statusCode < 500, `${type} login returned ${res.statusCode}`);
    }
  },
);

sec(
  {
    id: 'CSRF-07',
    title: 'The real app can still refresh its session',
    scenario: 'Regression guard: the Origin check must not block the legitimate client.',
    expected: 'POST /api/auth/refresh from the configured client origin → HTTP 200.',
    repro: ['POST /api/auth/refresh with a valid cookie and Origin: http://localhost:5173.'],
  },
  async () => {
    const u = await makeUser();
    const res = await req({ method: 'POST', url: '/api/auth/refresh', headers: { cookie: `vs_refresh=${u.refreshCookie}`, origin: 'http://localhost:5173' } });
    expectStatus(res, 200, 'same-site refresh');
  },
);

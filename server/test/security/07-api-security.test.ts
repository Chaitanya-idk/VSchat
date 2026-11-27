import { b64, json, makeFriends, makeUser, req } from '../support/harness.js';
import { category, check, expectStatus } from '../support/sec.js';

const sec = category('API security');

const A = await makeUser();
const B = await makeUser();
await makeFriends(A, B);

/** Things that must never appear in a response body: internals that help an attacker. */
const LEAKS = [/prisma/i, /invocation/i, /\bat .+\.(ts|js):\d+/, /node_modules/, /[A-Z]:\\/, /\/src\//, /SELECT |INSERT |UPDATE "/];
const leaked = (body: string) => LEAKS.filter((re) => re.test(body)).map(String);

sec(
  {
    id: 'API-01',
    title: 'Server errors return a generic message without internals',
    scenario: 'An unexpected server error (here: an unparseable date cursor reaching the database) echoes the ORM error, SQL, source file paths or stack.',
    expected: 'Body is exactly {"error":"Something went wrong"} (or a clean 4xx); nothing from LEAKS patterns.',
    repro: ['A and B are friends.', 'As A, GET /api/messages/<B.id>?before=not-a-date.', 'Inspect the response body.'],
  },
  async () => {
    const res = await req({ method: 'GET', url: `/api/messages/${B.id}?before=not-a-date`, token: A.token });
    check(leaked(res.body).length === 0, `HTTP ${res.statusCode} body leaks internals (${leaked(res.body).join(', ')}): ${res.body.slice(0, 240)}`);
  },
);

sec(
  {
    id: 'API-02',
    title: 'Malformed JSON is rejected cleanly',
    scenario: 'Broken JSON bodies trigger parser errors that may disclose internals.',
    expected: 'HTTP 400 with no internals in the body.',
    repro: ['POST /api/auth/google with Content-Type application/json and body "{bad json".'],
  },
  async () => {
    const res = await req({ method: 'POST', url: '/api/auth/google', headers: { 'content-type': 'application/json' }, payload: '{bad json' });
    expectStatus(res, 400, 'malformed JSON');
    check(leaked(res.body).length === 0, `parser error leaks internals: ${res.body}`);
  },
);

sec(
  {
    id: 'API-03',
    title: 'Oversized JSON bodies are refused',
    scenario: 'A client sends a multi-megabyte JSON body to exhaust memory/CPU.',
    expected: 'HTTP 413 Payload Too Large.',
    repro: ['POST /api/messages with a 2 MB JSON body.'],
  },
  async () => {
    const res = await req({ method: 'POST', url: '/api/messages', token: A.token, payload: { to: B.id, type: 'TEXT', ciphertext: 'A'.repeat(2_000_000), iv: b64(12) } });
    expectStatus(res, 413, '2 MB JSON body');
  },
);

sec(
  {
    id: 'API-04',
    title: 'Message fields are strictly validated',
    scenario: 'Oversized ciphertext, unknown message types or bogus IVs are accepted and stored.',
    expected: 'HTTP 400 for each invalid message.',
    repro: ['As A, POST /api/messages with ciphertext of 70 000 chars, type "ADMIN", or iv "x".'],
  },
  async () => {
    const base = { to: B.id, type: 'TEXT', ciphertext: b64(40), iv: b64(12) };
    for (const [label, body] of [
      ['ciphertext > 64 000', { ...base, ciphertext: 'A'.repeat(70_000) }],
      ['unknown type', { ...base, type: 'ADMIN' }],
      ['short iv', { ...base, iv: 'x' }],
      ['missing recipient', { ...base, to: '' }],
      ['media type without media', { ...base, type: 'IMAGE' }],
    ] as const) {
      expectStatus(await req({ method: 'POST', url: '/api/messages', token: A.token, payload: body }), 400, label);
    }
  },
);

sec(
  {
    id: 'API-05',
    title: 'Responses carry basic security headers',
    scenario: 'Without nosniff, a browser may MIME-sniff an API or upload response into HTML/JS.',
    expected: 'X-Content-Type-Options: nosniff on API responses; no X-Powered-By banner.',
    repro: ['GET /api/health and GET /api/friends; inspect response headers.'],
  },
  async () => {
    const res = await req({ method: 'GET', url: '/api/friends', token: A.token });
    check(!res.headers['x-powered-by'], `X-Powered-By present: ${res.headers['x-powered-by']}`);
    check(res.headers['x-content-type-options'] === 'nosniff', `X-Content-Type-Options is ${res.headers['x-content-type-options'] ?? 'missing'}`);
  },
);

sec(
  {
    id: 'API-06',
    title: 'Unknown routes return a plain 404',
    scenario: 'Route probing reveals framework details or a stack trace.',
    expected: 'HTTP 404 JSON with no internals.',
    repro: ['GET /api/admin, /api/../../etc/passwd, /.env.'],
  },
  async () => {
    for (const url of ['/api/admin', '/api/../../etc/passwd', '/.env', '/server/.env']) {
      const res = await req({ method: 'GET', url });
      expectStatus(res, 404, url);
      check(leaked(res.body).length === 0 && !res.body.includes('DATABASE_URL'), `${url} leaks: ${res.body.slice(0, 200)}`);
    }
  },
);

sec(
  {
    id: 'API-07',
    title: 'Health endpoint discloses nothing',
    scenario: 'Public health/status endpoints often leak versions, env or dependency info.',
    expected: 'Body is just {"ok":true}.',
    repro: ['GET /api/health.'],
  },
  async () => {
    const res = await req({ method: 'GET', url: '/api/health' });
    check(res.body === '{"ok":true}', `health body: ${res.body}`);
  },
);

sec(
  {
    id: 'API-08',
    title: 'TURN/ICE credentials require login',
    scenario: 'Relay credentials are public, letting anyone use the TURN quota.',
    expected: 'GET /api/rtc/ice → 401 without a token; 200 with one, never cached.',
    repro: ['GET /api/rtc/ice without and with a Bearer token.'],
  },
  async () => {
    expectStatus(await req({ method: 'GET', url: '/api/rtc/ice' }), 401, 'anonymous ICE');
    const ok = await req({ method: 'GET', url: '/api/rtc/ice', token: A.token });
    expectStatus(ok, 200, 'authenticated ICE');
    check(String(ok.headers['cache-control']).includes('no-store'), 'ICE credentials are cacheable');
    check(Array.isArray(json(ok).iceServers), 'unexpected ICE response');
  },
);

sec(
  {
    id: 'API-09',
    title: 'Page size is clamped',
    scenario: 'A negative or huge ?limit= makes the database return reversed or unbounded result sets.',
    expected: 'limit is clamped to 1–100; responses stay well-formed.',
    repro: ['As A, GET /api/messages/<B.id>?limit=-5 and ?limit=100000.'],
  },
  async () => {
    for (const limit of ['-5', '100000', 'abc', '0']) {
      const res = await req({ method: 'GET', url: `/api/messages/${B.id}?limit=${limit}`, token: A.token });
      expectStatus(res, 200, `limit=${limit}`);
      check(json<{ messages: unknown[] }>(res).messages.length <= 100, `limit=${limit} returned too many rows`);
    }
  },
);

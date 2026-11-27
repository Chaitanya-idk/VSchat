import { json, keyBundle, makeFriends, makeUser, prisma, req, sendText } from '../support/harness.js';
import { category, check, expectStatus } from '../support/sec.js';

const sec = category('SQL injection');

const PAYLOADS = [
  "' OR '1'='1",
  "' OR 1=1--",
  '"; DROP TABLE "User"; --',
  "1' UNION SELECT email, \"authHash\" FROM \"User\"--",
  "'; UPDATE \"User\" SET \"displayName\"='pwned'; --",
  '\\x00\' OR pg_sleep(2)--',
];

const A = await makeUser();
const B = await makeUser();
await makeFriends(A, B);
await sendText(A, B);

/** The database still holds exactly what it held before the attack. */
async function dbIntact(users: number) {
  check((await prisma.user.count()) === users, 'user table row count changed');
  check(!(await prisma.user.findFirst({ where: { displayName: 'pwned' } })), 'an UPDATE payload was executed');
}

sec(
  {
    id: 'SQLI-01',
    title: 'Sign-in and sign-up fields are not injectable',
    scenario: 'Injection payloads in the Google credential, the setup token and the chosen username/display name.',
    expected: 'HTTP 400/401/409, never 200 with a session or 500; database unchanged.',
    repro: ['POST /api/auth/google { credential: "\' OR \'1\'=\'1…" }.', 'POST /api/auth/google/complete with payloads in setupToken, username and displayName.'],
  },
  async () => {
    const users = await prisma.user.count();
    for (const p of PAYLOADS) {
      const cred = await req({ method: 'POST', url: '/api/auth/google', payload: { credential: `${p}${'x'.repeat(20)}` } });
      expectStatus(cred, [400, 401], `credential ${JSON.stringify(p)}`);
      const done = await req({ method: 'POST', url: '/api/auth/google/complete', payload: { setupToken: `${p}${'x'.repeat(20)}`, username: p.slice(0, 20), displayName: p.slice(0, 32), ...keyBundle() } });
      expectStatus(done, [400, 401], `setup with ${JSON.stringify(p)}`);
    }
    await dbIntact(users);
  },
);

sec(
  {
    id: 'SQLI-02',
    title: 'Username lookups are not injectable',
    scenario: 'Payloads in the username-availability check and in friend requests by username.',
    expected: 'Treated as plain (invalid/unknown) usernames: no 500, no data returned, DB unchanged.',
    repro: ['GET /api/auth/username-available?u=<payload>.', 'POST /api/friends/requests { username: "<payload>" }.'],
  },
  async () => {
    const users = await prisma.user.count();
    for (const p of PAYLOADS) {
      const avail = await req({ method: 'GET', url: `/api/auth/username-available?u=${encodeURIComponent(p)}` });
      expectStatus(avail, 200, `availability check for ${JSON.stringify(p)}`);
      check(json(avail).available === false, 'payload reported as an available username');
      const fr = await req({ method: 'POST', url: '/api/friends/requests', token: A.token, payload: { username: p.slice(0, 40) } });
      expectStatus(fr, [400, 404], `friend request for ${JSON.stringify(p)}`);
    }
    await dbIntact(users);
  },
);

sec(
  {
    id: 'SQLI-03',
    title: 'Path parameters are not injectable',
    scenario: 'Payloads in :friendId / :id route segments (messages, media, profiles, friend requests).',
    expected: 'HTTP 403/404, never 200 with data or 500.',
    repro: ['As A, GET /api/messages/<urlencoded payload>, /api/media/<payload>, /api/users/<payload>, DELETE /api/messages/<payload>.'],
  },
  async () => {
    const users = await prisma.user.count();
    for (const p of PAYLOADS) {
      const seg = encodeURIComponent(p);
      for (const [method, url] of [
        ['GET', `/api/messages/${seg}`],
        ['GET', `/api/media/${seg}`],
        ['GET', `/api/users/${seg}`],
        ['DELETE', `/api/messages/${seg}`],
        ['POST', `/api/friends/requests/${seg}/accept`],
      ] as const) {
        const res = await req({ method, url, token: A.token });
        expectStatus(res, [403, 404], `${method} ${url}`);
      }
    }
    await dbIntact(users);
  },
);

sec(
  {
    id: 'SQLI-04',
    title: 'Pagination cursor ("before") is validated',
    scenario: 'A friend passes an injection payload as the ?before= cursor of GET /api/messages/:friendId.',
    expected: 'Rejected cleanly with HTTP 400 (or ignored); never a 500 and never extra rows.',
    repro: ['A and B are friends.', 'As A, GET /api/messages/<B.id>?before=%27%20OR%201%3D1--.'],
  },
  async () => {
    const users = await prisma.user.count();
    for (const p of PAYLOADS) {
      const res = await req({ method: 'GET', url: `/api/messages/${B.id}?before=${encodeURIComponent(p)}`, token: A.token });
      expectStatus(res, [200, 400], `before=${JSON.stringify(p)}`);
      if (res.statusCode === 200) check(json<{ messages: unknown[] }>(res).messages.length <= 1, 'cursor payload returned extra rows');
    }
    await dbIntact(users);
  },
);

sec(
  {
    id: 'SQLI-05',
    title: 'Stored text fields are saved literally (parameterized writes)',
    scenario: 'Payloads in displayName, bio and custom status are written and read back.',
    expected: 'Stored and returned byte-for-byte; no statement executed.',
    repro: ['As A, PATCH /api/me { displayName: "\'; DROP TABLE..." , bio: "<payload>", customStatus: "<payload>" }.', 'Read A’s profile back.'],
  },
  async () => {
    const users = await prisma.user.count();
    const payload = PAYLOADS[4].slice(0, 32);
    const res = await req({ method: 'PATCH', url: '/api/me', token: A.token, payload: { displayName: payload, bio: PAYLOADS[3], customStatus: PAYLOADS[2] } });
    expectStatus(res, 200, 'profile update with payloads');
    const row = await prisma.user.findUniqueOrThrow({ where: { id: A.id } });
    check(row.displayName === payload && row.bio === PAYLOADS[3] && row.customStatus === PAYLOADS[2], 'payload was altered when stored');
    await dbIntact(users);
  },
);

sec(
  {
    id: 'SQLI-06',
    title: 'The raw SQL in the conversation list is parameterized',
    scenario: 'GET /api/conversations is the one route using $queryRaw; the user id inside it comes from the token.',
    expected: 'Works normally and returns only the caller’s conversations.',
    repro: ['As A (who has a conversation with B), GET /api/conversations.'],
  },
  async () => {
    const res = await req({ method: 'GET', url: '/api/conversations', token: A.token });
    expectStatus(res, 200, 'conversation list');
    const list = json<{ conversations: { friendId: string }[] }>(res).conversations;
    check(list.length === 1 && list[0].friendId === B.id, `unexpected conversations: ${JSON.stringify(list).slice(0, 200)}`);
  },
);

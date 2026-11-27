import { b64, json, makeUser, rand, req } from '../support/harness.js';
import { category, check, expectStatus } from '../support/sec.js';

const sec = category('Authentication');

const regBody = (over: Record<string, unknown> = {}) => ({
  email: `t${rand(10)}@sectest.invalid`,
  username: `t${rand(12)}`,
  displayName: 'Sec Tester',
  authKey: b64(32),
  publicKey: b64(91),
  wrappedPrivKey: b64(150),
  keySalt: b64(16),
  keyIv: b64(12),
  ...over,
});

sec(
  {
    id: 'AUTH-01',
    title: 'Registration rejects malformed email addresses',
    scenario: 'An attacker registers with a syntactically invalid email to bypass uniqueness or inject data.',
    expected: 'HTTP 400 and no account created.',
    repro: ['POST /api/auth/register with email "not-an-email" and otherwise valid fields.', 'Observe the status code.'],
  },
  async () => {
    for (const email of ['not-an-email', 'a@', '<script>@x.com', '']) {
      const res = await req({ method: 'POST', url: '/api/auth/register', payload: regBody({ email }) });
      expectStatus(res, 400, `email "${email}"`);
    }
  },
);

sec(
  {
    id: 'AUTH-02',
    title: 'Registration enforces the username format',
    scenario: 'Usernames carrying markup, spaces, or path characters could break UI or routing.',
    expected: 'Every invalid username is rejected with HTTP 400.',
    repro: ['POST /api/auth/register with username "<img src=x>", "ab", "../admin" or 25 characters.'],
  },
  async () => {
    for (const username of ['<img src=x>', 'ab', '../admin', 'a'.repeat(25), 'has space', 'émoji']) {
      const res = await req({ method: 'POST', url: '/api/auth/register', payload: regBody({ username }) });
      expectStatus(res, 400, `username "${username}"`);
    }
  },
);

sec(
  {
    id: 'AUTH-03',
    title: 'Duplicate email and username are refused',
    scenario: 'A second account is created with someone else’s email or username (account takeover / impersonation).',
    expected: 'HTTP 409 for both, original account untouched.',
    repro: ['Register user A.', 'Register again with A’s email (new username), then with A’s username (new email).'],
  },
  async () => {
    const a = await makeUser();
    const sameEmail = await req({ method: 'POST', url: '/api/auth/register', payload: regBody({ email: a.email }) });
    expectStatus(sameEmail, 409, 'duplicate email');
    const sameName = await req({ method: 'POST', url: '/api/auth/register', payload: regBody({ username: a.username.toUpperCase() }) });
    expectStatus(sameName, 409, 'duplicate username (different case)');
  },
);

sec(
  {
    id: 'AUTH-04',
    title: 'Login with a wrong key is rejected',
    scenario: 'An attacker guesses credentials for an existing account.',
    expected: 'HTTP 401, no token and no session cookie issued.',
    repro: ['Register user A.', 'POST /api/auth/login with A’s email and a different authKey.'],
  },
  async () => {
    const a = await makeUser();
    const res = await req({ method: 'POST', url: '/api/auth/login', payload: { email: a.email, authKey: b64(32) } });
    expectStatus(res, 401, 'wrong key');
    check(!('accessToken' in json(res)), 'a token was returned for a failed login');
    check(!res.headers['set-cookie'], 'a session cookie was set for a failed login');
  },
);

sec(
  {
    id: 'AUTH-05',
    title: 'Login does not reveal whether an email is registered',
    scenario: 'An attacker enumerates accounts by comparing login errors for known vs unknown emails.',
    expected: 'Identical status and message for "unknown email" and "wrong password".',
    repro: ['POST /api/auth/login with an unregistered email.', 'POST /api/auth/login with a registered email and wrong key.', 'Compare responses.'],
  },
  async () => {
    const a = await makeUser();
    const unknown = await req({ method: 'POST', url: '/api/auth/login', payload: { email: `nobody${rand(8)}@sectest.invalid`, authKey: b64(32) } });
    const wrong = await req({ method: 'POST', url: '/api/auth/login', payload: { email: a.email, authKey: b64(32) } });
    check(unknown.statusCode === wrong.statusCode, `status differs: unknown=${unknown.statusCode} wrong=${wrong.statusCode}`);
    check(unknown.body === wrong.body, `body differs: "${unknown.body}" vs "${wrong.body}"`);
  },
);

sec(
  {
    id: 'AUTH-06',
    title: 'Correct credentials log in and return no secrets',
    scenario: 'A successful login response leaks the password hash or other users’ data.',
    expected: 'HTTP 200 with an access token; response never contains authHash.',
    repro: ['Register user A.', 'POST /api/auth/login with A’s email and key.', 'Inspect the JSON.'],
  },
  async () => {
    const a = await makeUser();
    const res = await req({ method: 'POST', url: '/api/auth/login', payload: { email: a.email.toUpperCase(), authKey: a.authKey } });
    expectStatus(res, 200, 'valid login (email in different case)');
    check(typeof json(res).accessToken === 'string', 'no access token returned');
    check(!res.body.includes('authHash') && !res.body.includes('$argon2'), 'response contains the password hash');
  },
);

sec(
  {
    id: 'AUTH-07',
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
    id: 'AUTH-08',
    title: 'Malformed or misplaced credentials are not accepted',
    scenario: 'Tokens sent in the wrong scheme, in the query string or as junk bypass the auth check.',
    expected: 'HTTP 401 in every case.',
    repro: ['GET /api/friends with "Authorization: Basic <token>", "Bearer" (empty), garbage, or ?token=<token>.'],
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

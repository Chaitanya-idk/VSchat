import { json, makeFriends, makeUser, req, sendText } from '../support/harness.js';
import { ADMIN_TEST_PASSWORD } from '../support/constants.js';
import { category, check, expectStatus } from '../support/sec.js';

const sec = category('Admin panel');

const A = await makeUser();
const B = await makeUser();
await makeFriends(A, B);
const sent = await sendText(A, B);

const login = (username: string, password: string) =>
  req({ method: 'POST', url: '/api/admin/login', payload: { username, password } });

let adminToken = '';

sec(
  {
    id: 'ADMIN-01',
    title: 'Admin login needs the configured username and password',
    scenario: 'Wrong password, wrong username, then the right pair.',
    expected: 'HTTP 401 for both wrong attempts, a token for the right pair.',
    repro: ['POST /api/admin/login with wrong credentials, then correct ones.'],
  },
  async () => {
    expectStatus(await login('sec-admin', 'not-the-password'), 401, 'wrong password');
    expectStatus(await login('someone-else', ADMIN_TEST_PASSWORD), 401, 'wrong username');
    const ok = await login('SEC-admin', ADMIN_TEST_PASSWORD);
    expectStatus(ok, 200, 'correct login');
    adminToken = json<{ token: string }>(ok).token;
    check(adminToken.length > 20, 'no token returned');
  },
);

sec(
  {
    id: 'ADMIN-02',
    title: 'User and admin tokens are not interchangeable',
    scenario: 'A normal user calls admin routes; the admin token is used on user routes.',
    expected: 'HTTP 401 both ways.',
    repro: ['GET /api/admin/users with a user token.', 'GET /api/friends with the admin token.'],
  },
  async () => {
    for (const path of ['/api/admin/overview', '/api/admin/users', '/api/admin/chats', '/api/admin/messages', '/api/admin/sessions']) {
      expectStatus(await req({ method: 'GET', url: path, token: A.token }), 401, `user token on ${path}`);
      expectStatus(await req({ method: 'GET', url: path }), 401, `no token on ${path}`);
    }
    expectStatus(await req({ method: 'GET', url: '/api/friends', token: adminToken }), 401, 'admin token on a user route');
  },
);

sec(
  {
    id: 'ADMIN-03',
    title: 'The admin panel shows metadata only, never ciphertext, keys or secrets',
    scenario: 'The admin fetches every admin table.',
    expected: 'Users, chats and messages are listed; no ciphertext, IVs, keys, token hashes or storage paths appear.',
    repro: ['GET each /api/admin/* route and search the response.'],
  },
  async () => {
    const bodies: string[] = [];
    for (const path of ['/api/admin/overview', '/api/admin/users', '/api/admin/chats', '/api/admin/messages', '/api/admin/sessions']) {
      const res = await req({ method: 'GET', url: path, token: adminToken });
      expectStatus(res, 200, path);
      bodies.push(res.body);
    }
    const all = bodies.join('\n');
    check(all.includes(A.id) && all.includes(sent.id), 'expected users and messages to be listed');
    for (const bad of ['ciphertext', '"iv"', 'publicKey', 'wrappedPrivKey', 'keySalt', 'tokenHash', 'mediaPath', 'authHash', 'googleSub']) {
      check(!all.includes(bad), `admin response exposes ${bad}`);
    }
  },
);

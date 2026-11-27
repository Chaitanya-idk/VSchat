import crypto from 'node:crypto';
import { connect, json, makeFriends, makeUser, prisma, req, sendMedia, sendText, sleep } from '../support/harness.js';
import { category, check, expectStatus } from '../support/sec.js';
import { memoryStore } from '../../src/storage.js';

const sec = category('Privacy & data exposure');

const SECRET_FIELDS = ['email', 'authHash', 'wrappedPrivKey', 'keySalt', 'keyIv', 'presence'];

const A = await makeUser();
const B = await makeUser();
const C = await makeUser();
await makeFriends(A, B);

function scanForSecrets(obj: unknown, path = '$'): string[] {
  if (!obj || typeof obj !== 'object') return [];
  return Object.entries(obj).flatMap(([k, v]) => [
    ...(SECRET_FIELDS.includes(k) && v !== undefined ? [`${path}.${k}`] : []),
    ...scanForSecrets(v, `${path}.${k}`),
  ]);
}

sec(
  {
    id: 'PRIV-01',
    title: 'Other users’ objects never include private fields',
    scenario: 'Friend lists, requests and profile lookups leak email, password hash, encrypted key material or the chosen (e.g. Invisible) presence.',
    expected: 'None of email/authHash/wrappedPrivKey/keySalt/keyIv/presence appear in data about other users.',
    repro: ['As B, GET /api/friends and GET /api/users/<A.id>.', 'Search the JSON for those keys.'],
  },
  async () => {
    const D = await makeUser();
    await req({ method: 'POST', url: '/api/friends/requests', token: D.token, payload: { username: B.username } });
    const friends = await req({ method: 'GET', url: '/api/friends', token: B.token });
    const profile = await req({ method: 'GET', url: `/api/users/${A.id}`, token: B.token });
    const leaks = [...scanForSecrets(json(friends), 'friends'), ...scanForSecrets(json(profile), 'profile')];
    check(leaks.length === 0, `private fields exposed: ${leaks.join(', ')}`);
    check(!friends.body.includes(A.email) && !friends.body.includes(D.email), 'an email address appears in the friends response');
  },
);

sec(
  {
    id: 'PRIV-02',
    title: '"Invisible" really looks offline to friends',
    scenario: 'A connected user sets Invisible, but friends can still tell they are online.',
    expected: 'While A is connected: ONLINE by default; after setting INVISIBLE, B sees OFFLINE.',
    repro: ['A opens the app (socket connected).', 'B: GET /api/friends → A is ONLINE.', 'A: PATCH /api/me { presence: "INVISIBLE" }.', 'B: GET /api/friends → A must be OFFLINE.'],
  },
  async () => {
    await connect(A.token);
    await sleep(150);
    const statusOfA = async () =>
      json<{ friends: { id: string; status: string }[] }>(await req({ method: 'GET', url: '/api/friends', token: B.token })).friends.find((f) => f.id === A.id)?.status;
    check((await statusOfA()) === 'ONLINE', `baseline status is ${await statusOfA()}`);
    expectStatus(await req({ method: 'PATCH', url: '/api/me', token: A.token, payload: { presence: 'INVISIBLE' } }), 200, 'set invisible');
    check((await statusOfA()) === 'OFFLINE', `invisible user shown as ${await statusOfA()}`);
    await req({ method: 'PATCH', url: '/api/me', token: A.token, payload: { presence: 'ONLINE' } });
  },
);

sec(
  {
    id: 'PRIV-03',
    title: 'The server only ever stores ciphertext',
    scenario: 'Message plaintext ends up in the database (e.g. a client bug or a server-side preview).',
    expected: 'Only the AES-GCM ciphertext is stored; the plaintext marker never appears in the Message row.',
    repro: ['Encrypt "<marker>" with AES-256-GCM as the client does.', 'Send it from A to B.', 'Search the stored Message row for <marker>.'],
  },
  async () => {
    const marker = `top-secret-${crypto.randomBytes(6).toString('hex')}`;
    const key = crypto.randomBytes(32);
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ct = Buffer.concat([c.update(JSON.stringify({ t: 'text', text: marker })), c.final(), c.getAuthTag()]);
    const res = await req({ method: 'POST', url: '/api/messages', token: A.token, payload: { to: B.id, type: 'TEXT', ciphertext: ct.toString('base64'), iv: iv.toString('base64') } });
    expectStatus(res, 200, 'send encrypted message');
    const row = await prisma.message.findUniqueOrThrow({ where: { id: json<{ message: { id: string } }>(res).message.id } });
    check(!JSON.stringify(row).includes(marker), 'plaintext found in the stored message');
  },
);

sec(
  {
    id: 'PRIV-04',
    title: 'Storage paths are never exposed to clients',
    scenario: 'Message payloads reveal internal bucket paths (user ids, upload layout) that could be probed.',
    expected: 'Messages expose only hasMedia: true/false, never mediaPath.',
    repro: ['A sends B an image.', 'As B, GET /api/messages/<A.id> and GET /api/conversations; search for "mediaPath".'],
  },
  async () => {
    const m = await sendMedia(A, B, 'IMAGE');
    const list = await req({ method: 'GET', url: `/api/messages/${A.id}`, token: B.token });
    const convs = await req({ method: 'GET', url: '/api/conversations', token: B.token });
    for (const r of [list, convs]) {
      check(!r.body.includes('mediaPath') && !r.body.includes(m.mediaPath), 'mediaPath leaked to the client');
    }
    check(list.body.includes('"hasMedia":true'), 'hasMedia flag missing');
  },
);

sec(
  {
    id: 'PRIV-05',
    title: 'View-once photos are destroyed after viewing',
    scenario: 'The encrypted blob or its key survives on the server after the single permitted view.',
    expected: 'After the first view: blob deleted from storage, ciphertext (which holds the file key) wiped, mediaPath null.',
    repro: ['A sends B a VIEW_ONCE photo.', 'B opens it once.', 'Check storage for the blob and the Message row.'],
  },
  async () => {
    const m = await sendMedia(A, B, 'VIEW_ONCE');
    expectStatus(await req({ method: 'GET', url: `/api/media/${m.id}`, token: B.token }), 200, 'view');
    const row = await prisma.message.findUniqueOrThrow({ where: { id: m.id } });
    check(!memoryStore.has(`encrypted-media/${m.mediaPath}`), 'blob still in storage');
    check(row.ciphertext === '' && row.mediaPath === null && row.viewedAt, 'key material or path not wiped');
  },
);

sec(
  {
    id: 'PRIV-06',
    title: 'Deleting a message erases its content',
    scenario: '"Deleted" messages are only hidden while ciphertext and media remain on the server.',
    expected: 'ciphertext wiped, media blob deleted, mediaPath null.',
    repro: ['A sends B an image, then DELETE /api/messages/<id>.', 'Inspect the row and storage.'],
  },
  async () => {
    const m = await sendMedia(A, B, 'IMAGE');
    expectStatus(await req({ method: 'DELETE', url: `/api/messages/${m.id}`, token: A.token }), 200, 'delete');
    const row = await prisma.message.findUniqueOrThrow({ where: { id: m.id } });
    check(row.ciphertext === '' && row.mediaPath === null && row.deletedAt, 'content not erased');
    check(!memoryStore.has(`encrypted-media/${m.mediaPath}`), 'media blob not deleted');
  },
);

sec(
  {
    id: 'PRIV-07',
    title: 'Conversation lists contain only the caller’s conversations',
    scenario: 'A user sees metadata (who talks to whom, when) of other people’s chats.',
    expected: 'C, who has no friends, gets an empty list even though A and B have chatted.',
    repro: ['A messages B.', 'As C, GET /api/conversations.'],
  },
  async () => {
    await sendText(A, B);
    const res = await req({ method: 'GET', url: '/api/conversations', token: C.token });
    expectStatus(res, 200, 'conversation list');
    check(json<{ conversations: unknown[] }>(res).conversations.length === 0, 'stranger sees other conversations');
  },
);

sec(
  {
    id: 'PRIV-08',
    title: 'Username checks reveal nothing beyond availability',
    scenario: 'The public username check leaks ids, emails or profile data of the matching account.',
    expected: 'Response is only { available: boolean } (plus a reason for invalid names).',
    repro: ['GET /api/auth/username-available?u=<A.username> without logging in.'],
  },
  async () => {
    const res = await req({ method: 'GET', url: `/api/auth/username-available?u=${A.username}` });
    const keys = Object.keys(json(res));
    check(keys.length === 1 && keys[0] === 'available', `extra fields: ${keys.join(', ')}`);
    check(!res.body.includes(A.id) && !res.body.includes(A.email), 'account data leaked');
  },
);

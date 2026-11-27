import { b64, collect, connect, json, makeFriends, makeUser, prisma, req, sendMedia, sendText, sleep, uploadBlob } from '../support/harness.js';
import { category, check, expectStatus } from '../support/sec.js';

const sec = category('Authorization & IDOR');

// A and B are friends; C is a stranger to both.
const A = await makeUser();
const B = await makeUser();
const C = await makeUser();
await makeFriends(A, B);

sec(
  {
    id: 'IDOR-01',
    title: 'A stranger cannot read another pair’s conversation',
    scenario: 'C requests GET /api/messages/:A to read the A↔B thread (or any thread with A).',
    expected: 'HTTP 403; no messages returned.',
    repro: ['A and B become friends; A messages B.', 'As C (not friends with A), GET /api/messages/<A.id>.'],
  },
  async () => {
    await sendText(A, B);
    const res = await req({ method: 'GET', url: `/api/messages/${A.id}`, token: C.token });
    expectStatus(res, 403, 'stranger reading messages');
    check(!res.body.includes('ciphertext'), 'message data leaked to a stranger');
  },
);

sec(
  {
    id: 'IDOR-02',
    title: 'A stranger cannot message someone who is not their friend',
    scenario: 'C posts a message to A without a friendship (spam / harassment vector).',
    expected: 'HTTP 403 and nothing stored.',
    repro: ['As C, POST /api/messages { to: A.id, type: "TEXT", ciphertext, iv }.'],
  },
  async () => {
    const before = await prisma.message.count({ where: { senderId: C.id } });
    const res = await req({ method: 'POST', url: '/api/messages', token: C.token, payload: { to: A.id, type: 'TEXT', ciphertext: b64(40), iv: b64(12) } });
    expectStatus(res, 403, 'message to non-friend');
    check((await prisma.message.count({ where: { senderId: C.id } })) === before, 'a message was stored anyway');
  },
);

sec(
  {
    id: 'IDOR-03',
    title: 'Only the sender can delete a message',
    scenario: 'C (stranger) or B (the recipient) deletes A’s message by guessing/knowing its id.',
    expected: 'HTTP 404 for both; the message stays intact.',
    repro: ['A sends B a message (id M).', 'As C, DELETE /api/messages/M.', 'As B, DELETE /api/messages/M.'],
  },
  async () => {
    const m = await sendText(A, B);
    for (const [who, u] of [['stranger', C], ['recipient', B]] as const) {
      const res = await req({ method: 'DELETE', url: `/api/messages/${m.id}`, token: u.token });
      expectStatus(res, 404, `${who} deleting sender's message`);
    }
    const row = await prisma.message.findUnique({ where: { id: m.id } });
    check(row && !row.deletedAt && row.ciphertext, 'message was modified');
  },
);

sec(
  {
    id: 'IDOR-04',
    title: 'Encrypted media can only be downloaded by the two participants',
    scenario: 'C downloads the blob of a photo A sent B by enumerating message ids.',
    expected: 'HTTP 404 for C; 200 for A and B.',
    repro: ['A sends B an image (message id M).', 'As C, GET /api/media/M.'],
  },
  async () => {
    const m = await sendMedia(A, B, 'IMAGE');
    expectStatus(await req({ method: 'GET', url: `/api/media/${m.id}`, token: C.token }), 404, 'stranger download');
    expectStatus(await req({ method: 'GET', url: `/api/media/${m.id}`, token: B.token }), 200, 'recipient download');
    expectStatus(await req({ method: 'GET', url: `/api/media/${m.id}`, token: A.token }), 200, 'sender download');
  },
);

sec(
  {
    id: 'IDOR-05',
    title: 'View-once media: sender cannot open it, recipient only once',
    scenario: 'The sender re-opens, or the recipient replays, a view-once photo.',
    expected: 'Sender → 403. Recipient → 200 once, then 410 Gone.',
    repro: ['A sends B a VIEW_ONCE photo (id M).', 'As A, GET /api/media/M.', 'As B, GET /api/media/M twice.'],
  },
  async () => {
    const m = await sendMedia(A, B, 'VIEW_ONCE');
    expectStatus(await req({ method: 'GET', url: `/api/media/${m.id}`, token: A.token }), 403, 'sender opening view-once');
    expectStatus(await req({ method: 'GET', url: `/api/media/${m.id}`, token: B.token }), 200, 'first view');
    expectStatus(await req({ method: 'GET', url: `/api/media/${m.id}`, token: B.token }), [404, 410], 'second view');
  },
);

sec(
  {
    id: 'IDOR-06',
    title: 'Profiles by id are visible to friends only',
    scenario: 'C fetches A’s profile (status, activity, bio) by user id.',
    expected: 'C → 404 (indistinguishable from a non-existent id); B → 200.',
    repro: ['As C, GET /api/users/<A.id>.', 'As C, GET /api/users/<random id>.', 'As B, GET /api/users/<A.id>.'],
  },
  async () => {
    const stranger = await req({ method: 'GET', url: `/api/users/${A.id}`, token: C.token });
    const missing = await req({ method: 'GET', url: '/api/users/doesnotexist000000000000', token: C.token });
    expectStatus(stranger, 404, 'stranger profile lookup');
    check(stranger.body === missing.body, 'response differs from a non-existent id (existence leak)');
    expectStatus(await req({ method: 'GET', url: `/api/users/${A.id}`, token: B.token }), 200, 'friend profile lookup');
  },
);

sec(
  {
    id: 'IDOR-07',
    title: 'Friend requests can only be accepted or cancelled by their parties',
    scenario: 'C accepts or deletes a pending request between two other users.',
    expected: 'HTTP 404 for C; request still pending.',
    repro: ['D sends E a friend request (id R).', 'As C, POST /api/friends/requests/R/accept, then DELETE /api/friends/requests/R.'],
  },
  async () => {
    const D = await makeUser();
    const E = await makeUser();
    const r = await req({ method: 'POST', url: '/api/friends/requests', token: D.token, payload: { username: E.username } });
    const { id } = json<{ id: string }>(r);
    expectStatus(await req({ method: 'POST', url: `/api/friends/requests/${id}/accept`, token: C.token }), 404, 'third-party accept');
    expectStatus(await req({ method: 'POST', url: `/api/friends/requests/${id}/accept`, token: D.token }), 404, 'requester accepting own request');
    expectStatus(await req({ method: 'DELETE', url: `/api/friends/requests/${id}`, token: C.token }), 404, 'third-party cancel');
    const row = await prisma.friendship.findUnique({ where: { id } });
    check(row?.status === 'PENDING', `request state changed to ${row?.status ?? 'deleted'}`);
  },
);

sec(
  {
    id: 'IDOR-08',
    title: 'A message cannot reference another user’s uploaded blob',
    scenario: 'A attaches B’s mediaPath to a message, to read B’s encrypted upload or tie it to A’s chat.',
    expected: 'HTTP 400; no message created.',
    repro: ['B uploads a blob (path P = "<B.id>/...").', 'As A, POST /api/messages { to: B.id, type: "IMAGE", mediaPath: P }.'],
  },
  async () => {
    const path = await uploadBlob(B);
    const res = await req({ method: 'POST', url: '/api/messages', token: A.token, payload: { to: B.id, type: 'IMAGE', ciphertext: b64(40), iv: b64(12), mediaPath: path } });
    expectStatus(res, 400, 'foreign mediaPath');
  },
);

sec(
  {
    id: 'IDOR-09',
    title: 'Profile update cannot change protected fields (mass assignment)',
    scenario: 'A sends PATCH /api/me with email, username, authHash, id or publicKey to take over identity or keys.',
    expected: 'Those fields are ignored; stored values unchanged.',
    repro: ['As A, PATCH /api/me { displayName: "ok", email: "x@evil", username: "admin", authHash: "x", publicKey: "x", id: "x" }.', 'Read A’s DB row.'],
  },
  async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: A.id } });
    const res = await req({
      method: 'PATCH',
      url: '/api/me',
      token: A.token,
      payload: { displayName: 'Renamed', email: 'x@evil.test', username: 'admin', authHash: 'x', publicKey: 'x', wrappedPrivKey: 'x', id: 'x' },
    });
    expectStatus(res, 200, 'profile update');
    const after = await prisma.user.findUniqueOrThrow({ where: { id: A.id } });
    for (const f of ['email', 'username', 'authHash', 'publicKey', 'wrappedPrivKey', 'id'] as const) {
      check(after[f] === before[f], `protected field "${f}" was changed`);
    }
  },
);

sec(
  {
    id: 'IDOR-10',
    title: 'Realtime: strangers cannot inject into calls, typing or relays',
    scenario: 'C, connected over WebSocket, sends call signals into an A↔B call, typing events and encrypted relays to A.',
    expected: 'Nothing reaches A or B.',
    repro: ['A and B connect sockets; A invites B to a call (callId X) and B accepts.', 'C connects and emits call:signal {callId: X}, typing {to: A}, relay {to: A, channel: "party"}.', 'Observe A and B receive nothing.'],
  },
  async () => {
    const [sa, sb, sc] = await Promise.all([connect(A.token), connect(B.token), connect(C.token)]);
    await sleep(150);
    const callId = `idor-${Date.now()}`;
    const invite = await new Promise<{ ok?: boolean; error?: string }>((r) => sa.emit('call:invite', { to: B.id, callId, video: false }, r));
    check(invite.ok, `fixture call invite failed: ${invite.error}`);
    await new Promise((r) => sb.emit('call:accept', { callId }, r));

    const gotA = collect(sa, 'call:signal');
    const gotB = collect(sb, 'call:signal');
    const typing = collect(sa, 'typing');
    const relay = collect(sa, 'relay');
    const box = { ciphertext: b64(40), iv: b64(12) };
    sc.emit('call:signal', { callId, data: box });
    sc.emit('call:accept', { callId }, () => {});
    sc.emit('typing', { to: A.id, typing: true });
    sc.emit('relay', { to: A.id, channel: 'party', data: box });
    const [a, b, t, rl] = await Promise.all([gotA, gotB, typing, relay]);
    check(a.length + b.length === 0, `stranger call signals delivered (${a.length + b.length})`);
    check(t.length === 0, 'stranger typing event delivered');
    check(rl.length === 0, 'stranger relay delivered');
    sa.emit('call:end', { callId });
  },
);

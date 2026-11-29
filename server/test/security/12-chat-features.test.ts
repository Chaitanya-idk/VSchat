import { b64, json, makeFriends, makeUser, prisma, req, sendText, sleep } from '../support/harness.js';
import { sweepExpired } from '../../src/expiry.js';
import { category, check, expectStatus } from '../support/sec.js';

const sec = category('Chat settings, stars & planner');

// A and B are friends; C is a stranger to both.
const A = await makeUser();
const B = await makeUser();
const C = await makeUser();
await makeFriends(A, B);

const setRetention = (u: typeof A, friendId: string, retention: string) =>
  req({ method: 'PUT', url: `/api/chats/${friendId}/settings`, token: u.token, payload: { retention } });

sec(
  {
    id: 'CHAT-01',
    title: 'Only the two people in a chat can read or change its settings',
    scenario: 'C tries to read and switch the A↔B message-retention setting.',
    expected: 'HTTP 403 for both; A can change it and B sees the same value.',
    repro: ['As C, GET and PUT /api/chats/<A.id>/settings.', 'As A, PUT { retention: "DISAPPEARING" }; as B, GET.'],
  },
  async () => {
    expectStatus(await req({ method: 'GET', url: `/api/chats/${A.id}/settings`, token: C.token }), 403, 'stranger reading settings');
    expectStatus(await setRetention(C, A.id, 'DISAPPEARING'), 403, 'stranger changing settings');
    expectStatus(await setRetention(A, B.id, 'DISAPPEARING'), 200, 'A changing settings');
    const seen = json<{ retention: string }>(await req({ method: 'GET', url: `/api/chats/${A.id}/settings`, token: B.token }));
    check(seen.retention === 'DISAPPEARING', `B sees ${seen.retention}`);
    expectStatus(await setRetention(A, B.id, 'FOREVER_AND_EVER'), 400, 'invalid retention');
    await setRetention(A, B.id, 'KEEP');
  },
);

sec(
  {
    id: 'CHAT-02',
    title: 'Retention is stamped per message and expiry runs from the read',
    scenario: 'Messages sent under "24h after seen" and "disappearing", then read and the chat left.',
    expected: 'Unread messages never expire; reading sets the clock; leaving removes read disappearing messages; KEEP messages stay.',
    repro: ['Set AFTER_SEEN_24H, A sends; B reads.', 'Set DISAPPEARING, A sends; B reads and leaves; sweep.'],
  },
  async () => {
    await setRetention(A, B.id, 'AFTER_SEEN_24H');
    const m24 = await sendText(A, B);
    let row = await prisma.message.findUniqueOrThrow({ where: { id: m24.id } });
    check(row.retention === 'AFTER_SEEN_24H' && row.expiresAt === null, 'clock started before the message was read');
    await req({ method: 'POST', url: `/api/messages/${A.id}/read`, token: B.token });
    row = await prisma.message.findUniqueOrThrow({ where: { id: m24.id } });
    const hours = (row.expiresAt!.getTime() - Date.now()) / 3_600_000;
    check(hours > 23.9 && hours <= 24, `expiry is ${hours.toFixed(2)}h after reading`);

    await setRetention(B, A.id, 'DISAPPEARING');
    const gone = await sendText(A, B);
    await setRetention(A, B.id, 'KEEP');
    const kept = await sendText(A, B);
    await req({ method: 'POST', url: `/api/messages/${A.id}/read`, token: B.token });
    await req({ method: 'POST', url: `/api/messages/${A.id}/leave`, token: B.token });
    await sleep(50);
    await sweepExpired();
    check(!(await prisma.message.findUnique({ where: { id: gone.id } })), 'disappearing message survived read + leave');
    check(!!(await prisma.message.findUnique({ where: { id: kept.id } })), 'KEEP message was deleted');
    check(!!(await prisma.message.findUnique({ where: { id: m24.id } })), '24h message deleted early');
  },
);

sec(
  {
    id: 'CHAT-03',
    title: 'Starred messages are never auto-deleted, and only participants can star',
    scenario: 'A disappearing message is starred by B before expiring; C tries to star it.',
    expected: 'C gets 404; the starred message survives the sweep; once unstarred it is removed.',
    repro: ['Set DISAPPEARING; A sends; B stars, reads, leaves; sweep.', 'As C, POST /api/messages/<id>/star.'],
  },
  async () => {
    await setRetention(A, B.id, 'DISAPPEARING');
    const m = await sendText(A, B);
    await setRetention(A, B.id, 'KEEP');
    expectStatus(await req({ method: 'POST', url: `/api/messages/${m.id}/star`, token: C.token }), 404, 'stranger starring');
    expectStatus(await req({ method: 'POST', url: `/api/messages/${m.id}/star`, token: B.token }), 200, 'B starring');
    await req({ method: 'POST', url: `/api/messages/${A.id}/read`, token: B.token });
    await req({ method: 'POST', url: `/api/messages/${A.id}/leave`, token: B.token });
    await sleep(50);
    await sweepExpired();
    check(!!(await prisma.message.findUnique({ where: { id: m.id } })), 'starred message was deleted');
    await req({ method: 'DELETE', url: `/api/messages/${m.id}/star`, token: B.token });
    await sweepExpired();
    check(!(await prisma.message.findUnique({ where: { id: m.id } })), 'unstarred expired message was kept');
  },
);

sec(
  {
    id: 'CHAT-04',
    title: 'Starred list is per chat, pages by keyset and shows only my own stars',
    scenario: 'A stars 5 messages with B and 1 with D; lists the B chat 2 per page; B lists theirs.',
    expected: 'Pages return 2, 2, 1 without duplicates, newest first; the D star is not in the B chat list; B sees none of A’s stars.',
    repro: ['A stars five messages from B and one from D.', 'GET /api/stars?friendId=<B.id>&limit=2 and follow `next`.'],
  },
  async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const m = await sendText(B, A);
      ids.push(m.id);
      await req({ method: 'POST', url: `/api/messages/${m.id}/star`, token: A.token });
      await sleep(5);
    }
    const D = await makeUser();
    await makeFriends(A, D);
    const other = await sendText(D, A);
    await req({ method: 'POST', url: `/api/messages/${other.id}/star`, token: A.token });
    expectStatus(await req({ method: 'GET', url: '/api/stars', token: A.token }), 400, 'listing stars without a chat');
    const got: string[] = [];
    let url = `/api/stars?friendId=${B.id}&limit=2`;
    for (let page = 0; page < 5; page++) {
      const r = json<{ stars: { message: { id: string; starred: boolean } }[]; next: { before: string; beforeId: string } | null }>(
        await req({ method: 'GET', url, token: A.token }),
      );
      got.push(...r.stars.map((s) => s.message.id));
      if (!r.next) break;
      url = `/api/stars?friendId=${B.id}&limit=2&before=${encodeURIComponent(r.next.before)}&beforeId=${encodeURIComponent(r.next.beforeId)}`;
    }
    check(got.length === 5 && new Set(got).size === 5, `paged ${got.length} stars (${new Set(got).size} unique)`);
    check(got.join() === [...ids].reverse().join(), 'not newest-first');
    check(!got.includes(other.id), 'a star from another chat leaked into this chat');
    const inD = json<{ stars: { message: { id: string } }[] }>(await req({ method: 'GET', url: `/api/stars?friendId=${D.id}`, token: A.token }));
    check(inD.stars.length === 1 && inD.stars[0].message.id === other.id, 'D chat shows its own star');
    const mine = json<{ stars: { message: { id: string } }[] }>(await req({ method: 'GET', url: `/api/stars?friendId=${A.id}`, token: B.token }));
    check(!mine.stars.some((s) => ids.includes(s.message.id)), 'B can see A’s stars');
  },
);

sec(
  {
    id: 'CHAT-05',
    title: 'Jumping to a message loads a window around it, for participants only',
    scenario: 'A jumps to a message in the middle of 30; C tries the same.',
    expected: 'The target is returned with messages on both sides and both flags set; C gets 403.',
    repro: ['Send 30 messages.', 'GET /api/messages/<B.id>/around/<15th id>?limit=10.'],
  },
  async () => {
    const X = await makeUser();
    const Y = await makeUser();
    await makeFriends(X, Y);
    const sent: string[] = [];
    for (let i = 0; i < 30; i++) {
      sent.push((await sendText(i % 2 ? X : Y, i % 2 ? Y : X)).id);
      await sleep(2);
    }
    const target = sent[15];
    const res = await req({ method: 'GET', url: `/api/messages/${Y.id}/around/${target}?limit=10`, token: X.token });
    expectStatus(res, 200, 'around');
    const r = json<{ messages: { id: string }[]; hasMore: boolean; hasNewer: boolean }>(res);
    const at = r.messages.findIndex((m) => m.id === target);
    check(at === 5 && r.messages.length === 11, `target at ${at} of ${r.messages.length}`);
    check(r.hasMore && r.hasNewer, 'flags not set for a middle message');
    check(r.messages.map((m) => m.id).join() === sent.slice(10, 21).join(), 'window is not contiguous');
    const newer = json<{ messages: { id: string }[] }>(
      await req({ method: 'GET', url: `/api/messages/${Y.id}?after=${encodeURIComponent(new Date().toISOString().slice(0, 4))}`, token: X.token }),
    );
    check(Array.isArray(newer.messages), 'after= paging broken');
    expectStatus(await req({ method: 'GET', url: `/api/messages/${Y.id}/around/${target}`, token: C.token }), 403, 'stranger jumping');
  },
);

sec(
  {
    id: 'TASK-01',
    title: 'Planner tasks are shared by the pair and invisible to everyone else',
    scenario: 'A creates a task in the A↔B planner; B edits it; C tries to list, edit and delete it.',
    expected: 'B can read and edit; C gets 403/404 everywhere; the task stays intact.',
    repro: ['As A, POST /api/tasks/<B.id>.', 'As B, PATCH it.', 'As C, GET /api/tasks/<A.id>, PATCH and DELETE /api/tasks/item/<id>.'],
  },
  async () => {
    const created = await req({ method: 'POST', url: `/api/tasks/${B.id}`, token: A.token, payload: { ciphertext: b64(40), iv: b64(12) } });
    expectStatus(created, 200, 'create task');
    const task = json<{ task: { id: string } }>(created).task;
    const list = json<{ tasks: { id: string }[] }>(await req({ method: 'GET', url: `/api/tasks/${A.id}`, token: B.token }));
    check(list.tasks.some((t) => t.id === task.id), 'B cannot see the shared task');
    expectStatus(await req({ method: 'PATCH', url: `/api/tasks/item/${task.id}`, token: B.token, payload: { done: true } }), 200, 'B editing');

    expectStatus(await req({ method: 'GET', url: `/api/tasks/${A.id}`, token: C.token }), 403, 'stranger listing');
    expectStatus(await req({ method: 'PATCH', url: `/api/tasks/item/${task.id}`, token: C.token, payload: { done: false } }), 404, 'stranger editing');
    expectStatus(await req({ method: 'DELETE', url: `/api/tasks/item/${task.id}`, token: C.token }), 404, 'stranger deleting');
    const row = await prisma.task.findUnique({ where: { id: task.id } });
    check(row?.done === true, 'task was changed by a stranger');
    const upcomingC = json<{ tasks: { id: string }[] }>(await req({ method: 'GET', url: '/api/tasks/upcoming', token: C.token }));
    check(!upcomingC.tasks.some((t) => t.id === task.id), 'stranger sees the task in upcoming');
  },
);

sec(
  {
    id: 'TASK-02',
    title: 'Timers use the server clock and reminders appear in both people’s upcoming list',
    scenario: 'A sets a reminder and starts a 10-minute timer on a task.',
    expected: 'timerEndsAt ≈ now + 600 s; the task is in A’s and B’s /api/tasks/upcoming; bad input is rejected.',
    repro: ['PATCH { remindAt, alarm: true, timerSeconds: 600 }.', 'GET /api/tasks/upcoming as A and as B.'],
  },
  async () => {
    const t = json<{ task: { id: string } }>(
      await req({ method: 'POST', url: `/api/tasks/${B.id}`, token: A.token, payload: { ciphertext: b64(40), iv: b64(12) } }),
    ).task;
    const remindAt = new Date(Date.now() + 3_600_000).toISOString();
    const res = await req({ method: 'PATCH', url: `/api/tasks/item/${t.id}`, token: A.token, payload: { remindAt, alarm: true, timerSeconds: 600 } });
    expectStatus(res, 200, 'set reminder + timer');
    const saved = json<{ task: { timerEndsAt: string } }>(res).task;
    const secs = (new Date(saved.timerEndsAt).getTime() - Date.now()) / 1000;
    check(secs > 590 && secs <= 600, `timer ends in ${secs}s`);
    for (const u of [A, B]) {
      const up = json<{ tasks: { id: string }[] }>(await req({ method: 'GET', url: '/api/tasks/upcoming', token: u.token }));
      check(up.tasks.some((x) => x.id === t.id), 'task missing from upcoming');
    }
    expectStatus(await req({ method: 'PATCH', url: `/api/tasks/item/${t.id}`, token: A.token, payload: { timerSeconds: 1 } }), 400, 'too-short timer');
    expectStatus(await req({ method: 'PATCH', url: `/api/tasks/item/${t.id}`, token: A.token, payload: { remindAt: 'tomorrow' } }), 400, 'bad date');
    expectStatus(await req({ method: 'PATCH', url: `/api/tasks/item/${t.id}`, token: A.token, payload: { ciphertext: b64(20) } }), 400, 'ciphertext without iv');
  },
);

import crypto from 'node:crypto';
import { b64, json, makeFriends, makeUser, prisma, req, uploadBlob } from '../support/harness.js';
import { category, check, expectStatus } from '../support/sec.js';
import { memoryStore } from '../../src/storage.js';

const sec = category('File upload validation');

const A = await makeUser();
const B = await makeUser();
await makeFriends(A, B);

// A real 1×1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const avatar = (type: string, body: Buffer, token = A.token) =>
  req({ method: 'POST', url: '/api/me/avatar', token, headers: { 'content-type': type }, payload: body });

sec(
  {
    id: 'UP-01',
    title: 'A genuine PNG avatar is accepted and stored under a random server-chosen name',
    scenario: 'Baseline: a real image uploads; the client cannot pick the stored file name or folder.',
    expected: 'HTTP 200; stored path is <userId>/avatar-<random>.png.',
    repro: ['As A, POST /api/me/avatar with Content-Type image/png and a real PNG.'],
  },
  async () => {
    const res = await avatar('image/png', PNG);
    expectStatus(res, 200, 'valid PNG');
    const url = json<{ user: { avatarUrl: string } }>(res).user.avatarUrl;
    check(new RegExp(`/${A.id}/avatar-[0-9a-f]{12}\\.png$`).test(url), `unexpected storage path: ${url}`);
  },
);

sec(
  {
    id: 'UP-02',
    title: 'Non-image content types are rejected',
    scenario: 'Executables, PDFs, HTML or SVG uploaded as an avatar/banner to the public bucket.',
    expected: 'HTTP 400/415 for every non-allowlisted type.',
    repro: ['As A, POST /api/me/avatar with Content-Type application/pdf, text/html, image/svg+xml, application/x-msdownload.'],
  },
  async () => {
    for (const type of ['application/pdf', 'text/html', 'image/svg+xml', 'application/x-msdownload', 'application/octet-stream']) {
      expectStatus(await avatar(type, Buffer.from('MZ\x90\x00 fake')), [400, 415], `avatar as ${type}`);
    }
  },
);

sec(
  {
    id: 'UP-03',
    title: 'Image content must match its declared type (magic bytes)',
    scenario: 'A polyglot: HTML/JS sent with Content-Type image/png. If stored and later served or sniffed as HTML it executes.',
    expected: 'HTTP 400: the file’s signature must be a real PNG/JPEG/WebP/GIF.',
    repro: ['As A, POST /api/me/avatar with Content-Type image/png and body "<html><script>alert(1)</script>".'],
  },
  async () => {
    const res = await avatar('image/png', Buffer.from('<html><body><script>alert(document.cookie)</script></body></html>'));
    expectStatus(res, 400, 'HTML body declared as image/png');
  },
);

sec(
  {
    id: 'UP-04',
    title: 'Profile images over 8 MB are refused',
    scenario: 'Large uploads exhaust storage and bandwidth.',
    expected: 'HTTP 413.',
    repro: ['As A, POST /api/me/avatar with a 9 MB image/png body.'],
  },
  async () => {
    const big = Buffer.concat([PNG, crypto.randomBytes(9 * 1024 * 1024)]);
    expectStatus(await avatar('image/png', big), 413, '9 MB avatar');
  },
);

sec(
  {
    id: 'UP-05',
    title: 'Encrypted media uploads are size-limited and non-empty',
    scenario: 'Empty or > 30 MB blobs are uploaded to the private bucket.',
    expected: 'Empty → 400; 31 MB → 413.',
    repro: ['As A, POST /api/media with an empty body, then with 31 MB.'],
  },
  async () => {
    const send = (body: Buffer) => req({ method: 'POST', url: '/api/media', token: A.token, headers: { 'content-type': 'application/octet-stream' }, payload: body });
    expectStatus(await send(Buffer.alloc(0)), 400, 'empty upload');
    expectStatus(await send(crypto.randomBytes(31 * 1024 * 1024)), 413, '31 MB upload');
  },
);

sec(
  {
    id: 'UP-06',
    title: 'Uploads require authentication and land in the uploader’s own folder',
    scenario: 'Anonymous uploads, or a client choosing where its blob is stored.',
    expected: 'Anonymous → 401; returned path always starts with "<userId>/" and is random.',
    repro: ['POST /api/media without a token.', 'As A, POST /api/media twice and compare the returned mediaPath values.'],
  },
  async () => {
    expectStatus(await req({ method: 'POST', url: '/api/media', headers: { 'content-type': 'application/octet-stream' }, payload: crypto.randomBytes(16) }), 401, 'anonymous upload');
    const p1 = await uploadBlob(A);
    const p2 = await uploadBlob(A);
    check(p1.startsWith(`${A.id}/`) && p2.startsWith(`${A.id}/`), `path outside user folder: ${p1}`);
    check(p1 !== p2, 'upload paths are predictable/reused');
  },
);

sec(
  {
    id: 'UP-07',
    title: 'Message mediaPath cannot traverse into another user’s folder',
    scenario: 'A sends a message whose mediaPath is "<A.id>/../<B.id>/<B’s file>": it passes a naive "starts with my folder" check but points at B’s blob.',
    expected: 'HTTP 400: only exact, server-issued upload paths are accepted.',
    repro: ['B uploads a blob (path "<B.id>/<file>").', 'As A, POST /api/messages { type: "IMAGE", mediaPath: "<A.id>/../<B.id>/<file>" }.'],
  },
  async () => {
    const victim = await uploadBlob(B);
    const traversal = `${A.id}/../${victim}`;
    const res = await req({ method: 'POST', url: '/api/messages', token: A.token, payload: { to: B.id, type: 'IMAGE', ciphertext: b64(40), iv: b64(12), mediaPath: traversal } });
    expectStatus(res, 400, `mediaPath ${traversal}`);
  },
);

sec(
  {
    id: 'UP-08',
    title: 'Encrypted blobs are stored as opaque bytes',
    scenario: 'The private bucket serves blobs with a content type a browser could render.',
    expected: 'Stored and served as application/octet-stream only.',
    repro: ['As A, upload a blob and send it to B as an IMAGE.', 'As B, GET /api/media/<id> and check Content-Type.'],
  },
  async () => {
    const path = await uploadBlob(A);
    check(memoryStore.get(`encrypted-media/${path}`)?.contentType === 'application/octet-stream', 'stored with a renderable content type');
    const m = await req({ method: 'POST', url: '/api/messages', token: A.token, payload: { to: B.id, type: 'IMAGE', ciphertext: b64(40), iv: b64(12), mediaPath: path } });
    const id = json<{ message: { id: string } }>(m).message.id;
    const dl = await req({ method: 'GET', url: `/api/media/${id}`, token: B.token });
    check(String(dl.headers['content-type']).startsWith('application/octet-stream'), `served as ${dl.headers['content-type']}`);
    check((await prisma.message.findUnique({ where: { id } }))?.mediaPath === path, 'message points at a different blob');
  },
);

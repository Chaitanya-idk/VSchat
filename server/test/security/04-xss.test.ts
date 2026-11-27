import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { json, makeFriends, makeUser, req } from '../support/harness.js';
import { category, check, expectStatus } from '../support/sec.js';

const sec = category('Cross-site scripting (XSS)');

const XSS = [
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '"><svg/onload=alert(1)>',
  'javascript:alert(1)',
];

const A = await makeUser();
const B = await makeUser();
await makeFriends(A, B);

sec(
  {
    id: 'XSS-01',
    title: 'Stored profile markup is returned as JSON data, never HTML',
    scenario: 'A stores script/markup in displayName, bio and status; B loads it through the API.',
    expected: 'Values round-trip as inert strings in application/json responses (the React client renders them as text).',
    repro: ['As A, PATCH /api/me { displayName: "<img src=x onerror=alert(1)>", bio: "<script>…" }.', 'As B, GET /api/friends and check the Content-Type and values.'],
  },
  async () => {
    const res = await req({ method: 'PATCH', url: '/api/me', token: A.token, payload: { displayName: XSS[1], bio: XSS[0], customStatus: XSS[2] } });
    expectStatus(res, 200, 'storing markup');
    const friends = await req({ method: 'GET', url: '/api/friends', token: B.token });
    check(String(friends.headers['content-type']).startsWith('application/json'), `served as ${friends.headers['content-type']}`);
    const a = json<{ friends: { id: string; displayName: string; bio: string }[] }>(friends).friends.find((f) => f.id === A.id);
    check(a?.displayName === XSS[1] && a.bio === XSS[0], 'stored value was altered (or missing)');
  },
);

sec(
  {
    id: 'XSS-02',
    title: 'Error responses do not reflect input as HTML',
    scenario: 'Reflected XSS through a 404 URL or a validation error that echoes attacker input.',
    expected: 'Errors are application/json and do not echo raw markup.',
    repro: ['GET /api/<script>alert(1)</script>.', 'POST /api/friends/requests { username: "<script>…" }.'],
  },
  async () => {
    const r404 = await req({ method: 'GET', url: `/api/${encodeURIComponent(XSS[0])}` });
    check(String(r404.headers['content-type']).startsWith('application/json'), `404 served as ${r404.headers['content-type']}`);
    check(!r404.body.includes('<script>'), '404 body reflects the script tag');
    const r400 = await req({ method: 'POST', url: '/api/friends/requests', token: A.token, payload: { username: XSS[0] } });
    check(String(r400.headers['content-type']).startsWith('application/json'), `validation error served as ${r400.headers['content-type']}`);
    check(!r400.body.includes('<script>'), 'validation error reflects the script tag');
  },
);

sec(
  {
    id: 'XSS-03',
    title: 'Accent colour cannot carry CSS or script injection',
    scenario: 'accentColor is interpolated into inline styles in the client; a crafted value could inject CSS/URLs.',
    expected: 'Only #rrggbb accepted; everything else is HTTP 400.',
    repro: ['As A, PATCH /api/me { accentColor: "red;background:url(javascript:alert(1))" }.'],
  },
  async () => {
    for (const accentColor of ['red;background:url(javascript:alert(1))', '#fff"><script>', 'expression(alert(1))', '#12345g']) {
      expectStatus(await req({ method: 'PATCH', url: '/api/me', token: A.token, payload: { accentColor } }), 400, `accentColor ${JSON.stringify(accentColor)}`);
    }
  },
);

sec(
  {
    id: 'XSS-04',
    title: 'Profile images cannot be SVG or HTML',
    scenario: 'An attacker uploads an SVG/HTML "avatar" that runs script when opened from the public bucket.',
    expected: 'HTTP 400 for image/svg+xml, text/html and application/xhtml+xml.',
    repro: ['As A, POST /api/me/avatar with Content-Type image/svg+xml and body <svg onload=alert(1)>.'],
  },
  async () => {
    for (const type of ['image/svg+xml', 'text/html', 'application/xhtml+xml']) {
      const res = await req({ method: 'POST', url: '/api/me/avatar', token: A.token, headers: { 'content-type': type }, payload: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>') });
      expectStatus(res, [400, 415], `avatar upload as ${type}`);
    }
  },
);

// ── Client-side (static) checks: the React app is the rendering surface ──
const clientSrc = path.resolve('../client/src');
const files = (function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|jsx?)$/.test(f) ? [p] : [];
  });
})(clientSrc);

sec(
  {
    id: 'XSS-05',
    title: 'Client never injects raw HTML or evaluates strings',
    scenario: 'A single dangerouslySetInnerHTML / innerHTML / eval sink would turn stored text into script.',
    expected: 'No such sinks anywhere in client/src.',
    repro: ['grep -rnE "dangerouslySetInnerHTML|\\.innerHTML\\s*=|outerHTML\\s*=|insertAdjacentHTML|document\\.write|eval\\(|new Function\\(" client/src'],
  },
  async () => {
    const sink = /dangerouslySetInnerHTML|\.innerHTML\s*=|outerHTML\s*=|insertAdjacentHTML|document\.write\(|\beval\(|new Function\(/;
    const hits = files.flatMap((f) =>
      readFileSync(f, 'utf8')
        .split('\n')
        .map((l, i) => (sink.test(l) ? `${path.relative(clientSrc, f)}:${i + 1}` : null))
        .filter(Boolean),
    );
    check(hits.length === 0, `dangerous sinks found: ${hits.join(', ')}`);
  },
);

sec(
  {
    id: 'XSS-06',
    title: 'Links in messages only use http(s) URLs',
    scenario: 'A friend sends "javascript:alert(1)"; if linkified it would run on click.',
    expected: 'The message linkifier only matches http:// and https://.',
    repro: ['Open client/src/components/chat/MessageItem.tsx and check URL_RE.', 'Send the text "javascript:alert(1)" in a chat; it renders as plain text.'],
  },
  async () => {
    const src = readFileSync(path.join(clientSrc, 'components/chat/MessageItem.tsx'), 'utf8');
    const m = src.match(/const URL_RE = (\/.*\/[a-z]*);/);
    check(m, 'could not find URL_RE in MessageItem.tsx');
    const re = new Function(`return ${m[1]}`)() as RegExp; // test-only evaluation of our own source literal
    for (const bad of ['javascript:alert(1)', 'data:text/html,<script>', 'vbscript:x']) {
      re.lastIndex = 0;
      check(!re.test(bad), `linkifier would turn "${bad}" into a link`);
    }
    re.lastIndex = 0;
    check(re.test('https://example.com'), 'linkifier no longer matches https links (regex changed?)');
  },
);

/**
 * End-to-end encryption, built on the browser's Web Crypto API.
 *
 *  • Each user has an ECDH P-256 key pair. The public key lives on the server.
 *  • The private key is encrypted ("wrapped") in the browser with a key derived
 *    from the password, so the server only stores an unreadable blob. This lets
 *    you log in on a new device and still read your chats.
 *  • The password itself never leaves the device: login sends a separate
 *    PBKDF2-derived "auth key", so the server can't unwrap your private key.
 *  • Two friends derive the same AES-256-GCM key via ECDH + HKDF. Every message
 *    gets a fresh random IV, and the conversation id is bound in as AAD.
 *  • Every image gets its own random AES key, which is sent inside the encrypted message.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();
const PBKDF2_ITERATIONS = 310_000;

export const b64 = {
  encode(buf: ArrayBuffer | Uint8Array): string {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  },
  decode(s: string): Uint8Array<ArrayBuffer> {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },
};

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

async function pbkdf2(password: string, salt: Uint8Array<ArrayBuffer>, usage: 'bits' | 'key') {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits', 'deriveKey']);
  const params = { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS };
  if (usage === 'bits') return crypto.subtle.deriveBits(params, base, 256);
  return crypto.subtle.deriveKey(params, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** What we send to the server instead of the password. */
export async function deriveAuthKey(email: string, password: string) {
  const bits = (await pbkdf2(password, enc.encode(`vschat:auth:${email.trim().toLowerCase()}`), 'bits')) as ArrayBuffer;
  return b64.encode(bits);
}

export interface KeyBundle {
  publicKey: string;
  wrappedPrivKey: string;
  keySalt: string;
  keyIv: string;
}

/** Create a new identity key pair and wrap the private half with the password. */
export async function createIdentity(password: string): Promise<{ bundle: KeyBundle; privateKey: CryptoKey }> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = await crypto.subtle.exportKey('spki', pair.publicKey);
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  const salt = random(16);
  const iv = random(12);
  const wrapKey = (await pbkdf2(password, salt, 'key')) as CryptoKey;
  const wrapped = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, pkcs8);
  const privateKey = await importPrivate(pkcs8);
  return {
    bundle: { publicKey: b64.encode(pub), wrappedPrivKey: b64.encode(wrapped), keySalt: b64.encode(salt), keyIv: b64.encode(iv) },
    privateKey,
  };
}

/** Non-extractable once imported: even XSS can't read the raw key bytes back out. */
function importPrivate(pkcs8: ArrayBuffer) {
  return crypto.subtle.importKey('pkcs8', pkcs8, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
}

export async function unwrapIdentity(password: string, bundle: Omit<KeyBundle, 'publicKey'>) {
  const wrapKey = (await pbkdf2(password, b64.decode(bundle.keySalt), 'key')) as CryptoKey;
  const pkcs8 = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64.decode(bundle.keyIv) },
    wrapKey,
    b64.decode(bundle.wrappedPrivKey),
  );
  return importPrivate(pkcs8);
}

const pairKeys = new Map<string, Promise<CryptoKey>>();

export function clearKeyCache() {
  pairKeys.clear();
}

export const conversationId = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);

/** Shared AES key for a 1:1 conversation (both sides derive the same key). */
export function conversationKey(myPrivate: CryptoKey, theirPublicB64: string, convId: string) {
  const cacheKey = `${convId}|${theirPublicB64.slice(-24)}`;
  let p = pairKeys.get(cacheKey);
  if (!p) {
    p = (async () => {
      const theirPub = await crypto.subtle.importKey(
        'spki',
        b64.decode(theirPublicB64),
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        [],
      );
      const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: theirPub }, myPrivate, 256);
      const hkdf = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
      return crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: enc.encode(convId), info: enc.encode('vschat-dm-v1') },
        hkdf,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      );
    })();
    pairKeys.set(cacheKey, p);
  }
  return p;
}

export async function encryptJSON(key: CryptoKey, convId: string, data: unknown) {
  const iv = random(12);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(convId) },
    key,
    enc.encode(JSON.stringify(data)),
  );
  return { ciphertext: b64.encode(ct), iv: b64.encode(iv) };
}

export async function decryptJSON<T>(key: CryptoKey, convId: string, ciphertext: string, iv: string): Promise<T> {
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64.decode(iv), additionalData: enc.encode(convId) },
    key,
    b64.decode(ciphertext),
  );
  return JSON.parse(dec.decode(pt)) as T;
}

/** Encrypt a file with a fresh one-off key. Returns the ciphertext plus key material to embed in the message. */
export async function encryptFile(data: ArrayBuffer) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const iv = random(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
  const raw = await crypto.subtle.exportKey('raw', key);
  return { blob: new Blob([ct]), fileKey: b64.encode(raw), fileIv: b64.encode(iv) };
}

export async function decryptFile(data: ArrayBuffer, fileKey: string, fileIv: string) {
  const key = await crypto.subtle.importKey('raw', b64.decode(fileKey), 'AES-GCM', false, ['decrypt']);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.decode(fileIv) }, key, data);
}

/** Short fingerprint both friends can compare to verify nobody swapped keys (safety number). */
export async function safetyNumber(pubA: string, pubB: string) {
  const [x, y] = [pubA, pubB].sort();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(x + y)));
  const digits = Array.from(hash.slice(0, 15), (b) => String(b % 100).padStart(2, '0')).join('');
  return digits.match(/.{1,5}/g)!.join(' ');
}

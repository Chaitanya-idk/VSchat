import { del, get, set } from 'idb-keyval';

/**
 * The unwrapped private key is stored in IndexedDB as a non-extractable CryptoKey,
 * so a page reload doesn't ask for the password again. JavaScript can use it but
 * can never export its raw bytes.
 */
const k = (userId: string) => `vschat:identity:${userId}`;

export const keystore = {
  load: (userId: string) => get<CryptoKey>(k(userId)).catch(() => undefined),
  save: (userId: string, key: CryptoKey) => set(k(userId), key).catch(() => undefined),
  remove: (userId: string) => del(k(userId)).catch(() => undefined),
};

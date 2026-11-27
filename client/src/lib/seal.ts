import { keyFor } from '../store/chat';
import { decryptJSON, encryptJSON } from './crypto';

/**
 * Encrypt small realtime payloads (call signaling, watch-party sync) with the
 * same per-friend key as chat messages. The scope is bound in as AAD, so a call
 * offer can never be replayed as a chat message or a party event (and vice versa).
 */
export type Sealed = { ciphertext: string; iv: string };

export async function seal(friendId: string, scope: string, data: unknown): Promise<Sealed> {
  const { convId, key } = await keyFor(friendId);
  return encryptJSON(key, `${convId}|${scope}`, data);
}

export async function unseal<T>(friendId: string, scope: string, box: Sealed): Promise<T> {
  const { convId, key } = await keyFor(friendId);
  return decryptJSON<T>(key, `${convId}|${scope}`, box.ciphertext, box.iv);
}

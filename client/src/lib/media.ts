import { api } from './api';
import { decryptFile } from './crypto';
import type { ChatMessage, MediaPayload } from './types';

/** Resize + re-encode images in the browser before encrypting (removes EXIF/location data too). */
export async function prepareImage(file: File, maxDim = 2048) {
  if (!file.type.startsWith('image/')) throw new Error('Only images are supported');
  if (file.size > 25 * 1024 * 1024) throw new Error('Image is larger than 25 MB');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);

  // Keep animated GIFs as they are (canvas would flatten them).
  if (file.type === 'image/gif') {
    bitmap.close();
    return { data: await file.arrayBuffer(), mime: 'image/gif', w, h };
  }
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.86 });
  return { data: await blob.arrayBuffer(), mime: blob.type || 'image/webp', w, h };
}

const urlCache = new Map<string, Promise<string>>();

/** Download + decrypt a regular image. Cached as an object URL for the session. */
export function loadImage(msg: ChatMessage, payload: MediaPayload) {
  let p = urlCache.get(msg.id);
  if (!p) {
    p = (async () => {
      const enc = await api<ArrayBuffer>(`/api/media/${msg.id}`, { raw: true });
      const plain = await decryptFile(enc, payload.fileKey, payload.fileIv);
      return URL.createObjectURL(new Blob([plain], { type: payload.mime }));
    })();
    p.catch(() => urlCache.delete(msg.id));
    urlCache.set(msg.id, p);
  }
  return p;
}

/** Open view-once media. The server hands it out exactly once and then destroys it. Never cached. */
export async function openViewOnce(msg: ChatMessage, payload: MediaPayload) {
  const enc = await api<ArrayBuffer>(`/api/media/${msg.id}`, { raw: true });
  const plain = await decryptFile(enc, payload.fileKey, payload.fileIv);
  return URL.createObjectURL(new Blob([plain], { type: payload.mime }));
}

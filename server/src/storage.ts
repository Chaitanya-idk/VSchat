import { createClient } from '@supabase/supabase-js';
import { env } from './env.js';

const memory = env.STORAGE_DRIVER === 'memory';

// The dashboard also shows the REST endpoint (…supabase.co/rest/v1/); the client needs only the
// project origin and appends its own paths, so trim anything after the host.
const supabaseUrl = env.SUPABASE_URL.trim().replace(/\/(rest|storage|auth)\/v1\/?$/, '').replace(/\/+$/, '');

export const supabase = createClient(supabaseUrl, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

/** In-memory object store for the test suite (STORAGE_DRIVER=memory). Never used in production. */
export const memoryStore = new Map<string, { body: Buffer; contentType: string }>();

/** Public bucket: avatars & banners (not secret). */
export const PUBLIC_BUCKET = 'profile-media';
/** Private bucket: end-to-end encrypted chat blobs (server only ever sees ciphertext). */
export const PRIVATE_BUCKET = 'encrypted-media';

export async function ensureBuckets() {
  if (memory) return;
  const { data } = await supabase.storage.listBuckets();
  const names = new Set((data ?? []).map((b) => b.name));
  if (!names.has(PUBLIC_BUCKET)) {
    await supabase.storage.createBucket(PUBLIC_BUCKET, { public: true, fileSizeLimit: 8 * 1024 * 1024 });
  }
  if (!names.has(PRIVATE_BUCKET)) {
    await supabase.storage.createBucket(PRIVATE_BUCKET, { public: false, fileSizeLimit: 30 * 1024 * 1024 });
  }
}

export async function uploadPublic(path: string, body: Buffer, contentType: string) {
  if (memory) {
    memoryStore.set(`${PUBLIC_BUCKET}/${path}`, { body, contentType });
    return `memory://${PUBLIC_BUCKET}/${path}`;
  }
  const { error } = await supabase.storage.from(PUBLIC_BUCKET).upload(path, body, { contentType, upsert: true });
  if (error) throw error;
  return supabase.storage.from(PUBLIC_BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function uploadPrivate(path: string, body: Buffer) {
  if (memory) {
    if (memoryStore.has(`${PRIVATE_BUCKET}/${path}`)) throw new Error('exists');
    memoryStore.set(`${PRIVATE_BUCKET}/${path}`, { body, contentType: 'application/octet-stream' });
    return;
  }
  const { error } = await supabase.storage
    .from(PRIVATE_BUCKET)
    .upload(path, body, { contentType: 'application/octet-stream', upsert: false });
  if (error) throw error;
}

export async function downloadPrivate(path: string): Promise<Buffer> {
  if (memory) {
    const hit = memoryStore.get(`${PRIVATE_BUCKET}/${path}`);
    if (!hit) throw new Error('not found');
    return hit.body;
  }
  const { data, error } = await supabase.storage.from(PRIVATE_BUCKET).download(path);
  if (error || !data) throw error ?? new Error('not found');
  return Buffer.from(await data.arrayBuffer());
}

export async function deletePrivate(path: string) {
  if (memory) {
    memoryStore.delete(`${PRIVATE_BUCKET}/${path}`);
    return;
  }
  await supabase.storage.from(PRIVATE_BUCKET).remove([path]);
}

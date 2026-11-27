import { createClient } from '@supabase/supabase-js';
import { env } from './env.js';

export const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

/** Public bucket: avatars & banners (not secret). */
export const PUBLIC_BUCKET = 'profile-media';
/** Private bucket: end-to-end encrypted chat blobs (server only ever sees ciphertext). */
export const PRIVATE_BUCKET = 'encrypted-media';

export async function ensureBuckets() {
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
  const { error } = await supabase.storage.from(PUBLIC_BUCKET).upload(path, body, { contentType, upsert: true });
  if (error) throw error;
  return supabase.storage.from(PUBLIC_BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function uploadPrivate(path: string, body: Buffer) {
  const { error } = await supabase.storage
    .from(PRIVATE_BUCKET)
    .upload(path, body, { contentType: 'application/octet-stream', upsert: false });
  if (error) throw error;
}

export async function downloadPrivate(path: string): Promise<Buffer> {
  const { data, error } = await supabase.storage.from(PRIVATE_BUCKET).download(path);
  if (error || !data) throw error ?? new Error('not found');
  return Buffer.from(await data.arrayBuffer());
}

export async function deletePrivate(path: string) {
  await supabase.storage.from(PRIVATE_BUCKET).remove([path]);
}

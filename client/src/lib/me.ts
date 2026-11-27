import { api } from './api';
import type { Me } from './types';
import { useAuth } from '../store/auth';
import { toast } from '../store/toast';

/** Update my profile on the server and apply it locally. */
export async function updateMe(patch: Partial<Me>) {
  const prev = useAuth.getState().me;
  useAuth.getState().patchMe(patch); // optimistic
  try {
    const { user } = await api<{ user: Partial<Me> }>('/api/me', { method: 'PATCH', body: patch });
    useAuth.getState().patchMe(user);
  } catch (e) {
    if (prev) useAuth.getState().patchMe(prev);
    toast({ title: 'Could not save', body: (e as Error).message, tone: 'error' });
    throw e;
  }
}

export async function uploadProfileImage(kind: 'avatar' | 'banner', file: File) {
  const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  if (!allowed.includes(file.type)) throw new Error('Use a PNG, JPEG, WebP or GIF');
  if (file.size > 8 * 1024 * 1024) throw new Error('Image must be under 8 MB');
  const { user } = await api<{ user: Partial<Me> }>(`/api/me/${kind}`, {
    method: 'POST',
    body: file,
    headers: { 'content-type': file.type },
  });
  useAuth.getState().patchMe(user);
}

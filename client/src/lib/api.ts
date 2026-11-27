import type { Me } from './types';

export const API_URL: string = import.meta.env.VITE_API_URL || '';

let accessToken: string | null = null;
let onSession: ((s: { accessToken: string; user: Me } | null) => void) | null = null;

export function setAccessToken(t: string | null) {
  accessToken = t;
}
export function getAccessToken() {
  return accessToken;
}
/** Lets the auth store learn about refreshed sessions or forced logouts. */
export function onSessionChange(cb: typeof onSession) {
  onSession = cb;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let refreshing: Promise<{ accessToken: string; user: Me } | null> | null = null;

/** Exchange the httpOnly refresh cookie for a new access token. De-duplicated across callers. */
export function refreshSession() {
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${API_URL}/api/auth/refresh`, { method: 'POST', credentials: 'include' });
      if (!res.ok) return null;
      const data = (await res.json()) as { accessToken: string; user: Me };
      accessToken = data.accessToken;
      return data;
    } catch {
      return null;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

type Opts = Omit<RequestInit, 'body'> & { body?: unknown; raw?: boolean };

export async function api<T = unknown>(path: string, opts: Opts = {}, retry = true): Promise<T> {
  const headers = new Headers(opts.headers);
  let body: BodyInit | undefined;
  if (opts.body instanceof Blob || opts.body instanceof ArrayBuffer) {
    body = opts.body;
    if (!headers.has('content-type')) headers.set('content-type', 'application/octet-stream');
  } else if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers.set('content-type', 'application/json');
  }
  if (accessToken) headers.set('authorization', `Bearer ${accessToken}`);

  const res = await fetch(`${API_URL}${path}`, { ...opts, headers, body, credentials: 'include' });

  if (res.status === 401 && retry && !path.startsWith('/api/auth/')) {
    const s = await refreshSession();
    onSession?.(s);
    if (s) return api<T>(path, opts, false);
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(err.error ?? 'Request failed', res.status);
  }
  if (opts.raw) return (await res.arrayBuffer()) as T;
  return (await res.json()) as T;
}

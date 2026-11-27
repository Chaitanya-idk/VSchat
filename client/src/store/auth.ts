import { create } from 'zustand';
import { api, onSessionChange, refreshSession, setAccessToken } from '../lib/api';
import { clearKeyCache, createIdentity, deriveAuthKey, unwrapIdentity } from '../lib/crypto';
import { keystore } from '../lib/keystore';
import type { Me } from '../lib/types';
import { queryClient } from '../lib/queryClient';
import { disconnectSocket } from '../lib/socket';

type Status = 'loading' | 'anon' | 'locked' | 'ready';

interface AuthState {
  status: Status;
  me: Me | null;
  privateKey: CryptoKey | null;
  boot(): Promise<void>;
  login(email: string, password: string): Promise<void>;
  register(input: { email: string; password: string; username: string; displayName: string }): Promise<void>;
  unlock(password: string): Promise<void>;
  logout(): Promise<void>;
  patchMe(partial: Partial<Me>): void;
}

type Session = { accessToken: string; user: Me };

export const useAuth = create<AuthState>((set, get) => {
  const applySession = async (s: Session, password?: string) => {
    setAccessToken(s.accessToken);
    let key = (await keystore.load(s.user.id)) ?? null;
    if (!key && password) {
      key = await unwrapIdentity(password, s.user);
      await keystore.save(s.user.id, key);
    }
    set({ me: s.user, privateKey: key, status: key ? 'ready' : 'locked' });
  };

  // If a refresh fails during normal use, the session is gone → back to login.
  onSessionChange((s) => {
    if (s) set({ me: s.user });
    else if (get().status !== 'anon') void get().logout();
  });

  return {
    status: 'loading',
    me: null,
    privateKey: null,

    async boot() {
      const s = await refreshSession();
      if (!s) return set({ status: 'anon' });
      await applySession(s);
    },

    async login(email, password) {
      const authKey = await deriveAuthKey(email, password);
      const s = await api<Session>('/api/auth/login', { method: 'POST', body: { email, authKey } });
      try {
        await applySession(s, password);
      } catch {
        throw new Error('Could not unlock your encryption keys');
      }
    },

    async register({ email, password, username, displayName }) {
      const [authKey, identity] = await Promise.all([deriveAuthKey(email, password), createIdentity(password)]);
      const s = await api<Session>('/api/auth/register', {
        method: 'POST',
        body: { email, username, displayName, authKey, ...identity.bundle },
      });
      await keystore.save(s.user.id, identity.privateKey);
      await applySession(s);
    },

    async unlock(password) {
      const me = get().me;
      if (!me) return;
      let key: CryptoKey;
      try {
        key = await unwrapIdentity(password, me);
      } catch {
        throw new Error('Wrong password');
      }
      await keystore.save(me.id, key);
      set({ privateKey: key, status: 'ready' });
    },

    async logout() {
      const me = get().me;
      await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
      if (me) await keystore.remove(me.id);
      setAccessToken(null);
      clearKeyCache();
      disconnectSocket();
      queryClient.clear();
      localStorage.removeItem('vschat-cache');
      set({ status: 'anon', me: null, privateKey: null });
    },

    patchMe(partial) {
      const me = get().me;
      if (me) set({ me: { ...me, ...partial } });
    },
  };
});

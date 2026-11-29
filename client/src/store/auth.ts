import { create } from 'zustand';
import { api, onSessionChange, refreshSession, setAccessToken } from '../lib/api';
import { clearKeyCache, createIdentity, unwrapIdentity } from '../lib/crypto';
import { googleSignOut } from '../lib/google';
import { keystore } from '../lib/keystore';
import type { Me } from '../lib/types';
import { queryClient } from '../lib/queryClient';
import { disconnectSocket } from '../lib/socket';

type Status = 'loading' | 'anon' | 'locked' | 'ready';

interface AuthState {
  status: Status;
  me: Me | null;
  privateKey: CryptoKey | null;
  /** Set while a new Google user is choosing a username and PIN. */
  pendingSetup: PendingSetup | null;
  boot(): Promise<void>;
  googleSignIn(credential: string): Promise<void>;
  completeSetup(input: { username: string; displayName: string; pin: string }): Promise<void>;
  cancelSetup(): void;
  unlock(password: string): Promise<void>;
  logout(): Promise<void>;
  patchMe(partial: Partial<Me>): void;
}

type Session = { accessToken: string; user: Me };
export interface PendingSetup {
  setupToken: string;
  profile: { email: string; name: string; picture: string | null };
}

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
    pendingSetup: null,

    async boot() {
      const s = await refreshSession();
      if (!s) return set({ status: 'anon' });
      await applySession(s);
    },

    async googleSignIn(credential) {
      const r = await api<Session | ({ needsSetup: true } & PendingSetup)>('/api/auth/google', { method: 'POST', body: { credential } });
      if ('needsSetup' in r) return set({ pendingSetup: { setupToken: r.setupToken, profile: r.profile } });
      // Existing account: unlocks straight away on a known device, otherwise asks for the PIN.
      await applySession(r);
    },

    async completeSetup({ username, displayName, pin }) {
      const pending = get().pendingSetup;
      if (!pending) throw new Error('Please continue with Google again');
      // The PIN wraps the E2EE private key in the browser; it is never sent anywhere.
      const identity = await createIdentity(pin);
      const s = await api<Session>('/api/auth/google/complete', {
        method: 'POST',
        body: { setupToken: pending.setupToken, username, displayName, ...identity.bundle },
      });
      await keystore.save(s.user.id, identity.privateKey);
      // Switch to the app first, then drop the setup state: clearing it while the
      // setup screen is still mounted would re-render it with no profile.
      await applySession(s);
      set({ pendingSetup: null });
    },

    cancelSetup() {
      googleSignOut();
      set({ pendingSetup: null });
    },

    async unlock(password) {
      const me = get().me;
      if (!me) return;
      let key: CryptoKey;
      try {
        key = await unwrapIdentity(password, me);
      } catch {
        throw new Error('Wrong PIN');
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
      googleSignOut();
      localStorage.removeItem('vschat-cache');
      set({ status: 'anon', me: null, privateKey: null });
    },

    patchMe(partial) {
      const me = get().me;
      if (me) set({ me: { ...me, ...partial } });
    },
  };
});

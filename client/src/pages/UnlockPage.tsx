import { KeyRound, Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../store/auth';
import { AuthShell } from './AuthPage';
import { Avatar } from '../components/ui/Avatar';

/** Shown when the session is valid but this browser has no unlocked key (e.g. storage was cleared). */
export function UnlockPage() {
  const { me, unlock, logout } = useAuth();
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await unlock(pw);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!me) return null;
  return (
    <AuthShell>
      <div className="flex flex-col items-center text-center">
        <Avatar user={me} size={72} />
        <h1 className="mt-4 text-xl font-bold">Unlock your messages</h1>
        <p className="mt-1 text-sm text-muted">
          Enter your secret PIN to decrypt your messages on this device, <span className="text-text">@{me.username}</span>.
          <span className="mt-2 block text-xs">Created your account before Google sign-in? Your PIN is your old password.</span>
        </p>
      </div>
      <form onSubmit={submit} className="mt-6 space-y-3">
        <div className="flex items-center gap-2 rounded-xl border border-line bg-bg/60 px-3 focus-within:border-accent">
          <KeyRound className="h-4 w-4 text-muted" />
          <input
            type="password"
            autoFocus
            autoComplete="current-password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            className="h-11 w-full bg-transparent outline-none"
            placeholder="Secret PIN"
            aria-label="Secret PIN"
          />
        </div>
        {error && <p className="text-sm text-dnd">{error}</p>}
        <button
          disabled={busy || !pw}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent font-semibold text-on-accent transition hover:brightness-110 disabled:opacity-50"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Unlock
        </button>
        <button type="button" onClick={() => logout()} className="w-full py-2 text-sm text-muted hover:text-text">
          Log out instead
        </button>
      </form>
    </AuthShell>
  );
}

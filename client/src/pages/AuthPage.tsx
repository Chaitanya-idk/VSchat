import { AnimatePresence, motion } from 'framer-motion';
import { AtSign, Check, KeyRound, Loader2, Lock, ShieldCheck, User, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../lib/api';
import { cn } from '../lib/format';
import { renderGoogleButton } from '../lib/google';
import { Avatar } from '../components/ui/Avatar';
import { useAuth } from '../store/auth';

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="app-h grid overflow-hidden bg-bg lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden border-r border-line bg-panel lg:block">
        <RouteMap />
        <div className="absolute inset-x-0 top-0 flex items-center gap-3 bg-accent px-8 py-4 text-on-accent">
          <img src="/favicon.svg" alt="" className="h-8 w-8" />
          <span className="text-xl font-extrabold tracking-tight">VSChat</span>
        </div>
        <div className="absolute inset-x-0 bottom-0 border-t border-line bg-panel px-10 pb-10 pt-8">
          <p className="max-w-md text-4xl font-extrabold leading-[1.05] tracking-[-0.03em] text-text">
            Your friends, still running after midnight.
          </p>
          <p className="mt-4 max-w-md text-base leading-relaxed text-muted">
            Messages, calls and watch parties with the people you choose. Sealed end to end, so only the two of you can read them.
          </p>
        </div>
      </aside>
      <main className="scroll-thin flex flex-col overflow-y-auto px-5 py-10 sm:px-10">
        {/* my-auto centres when it fits and scrolls from the top when it does not */}
        <div className="mx-auto my-auto w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <img src="/favicon.svg" alt="" className="h-9 w-9" />
            <span className="text-xl font-extrabold tracking-tight">VSChat</span>
          </div>
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }}>
            {children}
          </motion.div>
        </div>
      </main>
    </div>
  );
}

/** Authored night-network map: friends as route lines meeting at shared stops. */
function RouteMap() {
  const lines = [
    { c: '#2ec4b6', d: 'M-20 170 H220 Q260 170 260 210 V330 Q260 370 300 370 H760' },
    { c: '#6fb4ff', d: 'M120 -20 V250 Q120 290 160 290 H420 Q460 290 460 330 V720' },
    { c: '#3ad07a', d: 'M-20 470 H300 Q340 470 340 430 V330 Q340 290 380 290 H760' },
    { c: '#ff7aa8', d: 'M560 -20 V150 Q560 190 520 190 H300 Q260 190 260 230 V720' },
  ];
  const stops = [
    [260, 290], [460, 290], [340, 370], [260, 370], [340, 290],
  ];
  return (
    <svg viewBox="0 0 700 700" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full" aria-hidden>
      {lines.map((l, i) => (
        <motion.path
          key={i}
          d={l.d}
          fill="none"
          stroke={l.c}
          strokeWidth="14"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1.4, delay: 0.15 * i, ease: [0.23, 1, 0.32, 1] }}
        />
      ))}
      {stops.map(([x, y], i) => (
        <motion.circle
          key={i}
          cx={x}
          cy={y}
          r="15"
          fill="#111a2e"
          stroke="#f2efe6"
          strokeWidth="7"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1 + i * 0.08 }}
        />
      ))}
    </svg>
  );
}

function Field({
  icon,
  label,
  right,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { icon: ReactNode; label: string; right?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-text/85">{label}</span>
      <div className="flex items-center gap-2 rounded-lg border border-line bg-panel px-3 transition-colors focus-within:border-accent">
        <span className="text-muted">{icon}</span>
        <input {...props} className="h-11 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted/60" />
        {right}
      </div>
    </label>
  );
}

export function AuthPage() {
  const pending = useAuth((s) => s.pendingSetup);
  return (
    <AuthShell>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={pending ? 'setup' : 'google'}
          initial={{ opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -12 }}
          transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }}
        >
          {pending ? <SetupStep /> : <GoogleStep />}
        </motion.div>
      </AnimatePresence>
    </AuthShell>
  );
}

function GoogleStep() {
  const googleSignIn = useAuth((s) => s.googleSignIn);
  const slot = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    const el = slot.current;
    if (!el) return;
    renderGoogleButton(el, async (credential) => {
      setBusy(true);
      setError('');
      try {
        await googleSignIn(credential);
      } catch (e) {
        if (live) setError((e as Error).message);
      } finally {
        if (live) setBusy(false);
      }
    })
      .then(() => live && setReady(true))
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [googleSignIn]);

  return (
    <>
      <div className="mb-8">
        <h1 className="text-[28px] font-extrabold leading-tight tracking-[-0.02em]">Sign in to VSChat</h1>
        <p className="mt-1.5 text-base text-muted">Use your Google account. New here? You'll pick a username next.</p>
      </div>

      <div className="relative flex min-h-11 justify-center">
        <div ref={slot} className={cn('w-full transition-opacity', (busy || !ready) && 'opacity-40')} />
        {(busy || (!ready && !error)) && (
          <span className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted" />
          </span>
        )}
      </div>

      <AnimatePresence>
        {error && (
          <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-4 rounded-lg border border-dnd/40 bg-dnd/10 px-3 py-2 text-sm text-dnd">
            {error}
          </motion.p>
        )}
      </AnimatePresence>

      <div className="mt-8 flex items-start gap-2 border-t border-line pt-5 text-xs leading-relaxed text-muted">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-online" />
        <span>Google confirms your email; we only receive your name, email and profile photo. Your messages stay end-to-end encrypted with a secret PIN that never leaves your device.</span>
      </div>
    </>
  );
}

function pinStrength(pin: string) {
  let s = 0;
  if (pin.length >= 8) s++;
  if (pin.length >= 12) s++;
  if (/[A-Za-z]/.test(pin) && /\d/.test(pin)) s++;
  if (/[^A-Za-z0-9]/.test(pin) || pin.length >= 16) s++;
  return Math.min(4, s);
}

function SetupStep() {
  const { pendingSetup, completeSetup, cancelSetup } = useAuth();
  const profile = pendingSetup!.profile;
  const suggested = (profile.email.split('@')[0] ?? '').toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 20);
  const [username, setUsername] = useState(suggested.length >= 3 ? suggested : '');
  const [displayName, setDisplayName] = useState(profile.name);
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [available, setAvailable] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Live username availability check (debounced).
  useEffect(() => {
    const u = username.trim();
    if (!/^[a-z0-9_.]{3,20}$/.test(u)) return setAvailable(null);
    const t = setTimeout(async () => {
      const r = await api<{ available: boolean }>(`/api/auth/username-available?u=${encodeURIComponent(u)}`).catch(() => null);
      setAvailable(r?.available ?? null);
    }, 300);
    return () => clearTimeout(t);
  }, [username]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!/^[a-z0-9_.]{3,20}$/.test(username)) return setError('Username: 3–20 characters, letters, numbers, _ and .');
    if (pin.length < 8) return setError('Your PIN needs at least 8 characters');
    if (pin !== confirm) return setError("PINs don't match");
    setBusy(true);
    try {
      await completeSetup({ username, displayName: displayName.trim() || username, pin });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const strength = pinStrength(pin);

  return (
    <>
      <div className="mb-7 flex items-center gap-4">
        {profile.picture ? (
          <img src={profile.picture} alt="" referrerPolicy="no-referrer" className="h-16 w-16 rounded-full object-cover" />
        ) : (
          <Avatar user={{ displayName: displayName || '?', avatarUrl: null, accentColor: '#6fb4ff' }} size={64} />
        )}
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-extrabold leading-tight tracking-[-0.02em]">Welcome{profile.name ? `, ${profile.name.split(' ')[0]}` : ''}</h1>
          <p className="truncate text-sm text-muted">{profile.email}</p>
        </div>
      </div>

      <form onSubmit={submit} className="space-y-4">
        <Field
          icon={<AtSign className="h-4 w-4" />}
          label="Username"
          required
          value={username}
          maxLength={20}
          autoCapitalize="none"
          autoCorrect="off"
          onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))}
          placeholder="unique_name"
          right={available === null ? null : available ? <Check className="h-4 w-4 text-online" /> : <X className="h-4 w-4 text-dnd" />}
        />
        {available === false && <p className="-mt-2 text-xs text-dnd">That username is taken.</p>}
        <Field
          icon={<User className="h-4 w-4" />}
          label="Display name"
          value={displayName}
          maxLength={32}
          onChange={(e) => setDisplayName(e.target.value)}
          placeholder="How friends see you"
        />

        <div className="rounded-xl border border-line bg-panel p-4">
          <p className="flex items-center gap-2 text-sm font-bold">
            <KeyRound className="h-4 w-4 text-accent" /> Create your secret PIN
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            It unlocks your encrypted messages when you sign in on a new device. We never see it and can't reset it, so keep it somewhere safe.
          </p>
          <div className="mt-3 space-y-3">
            <Field
              icon={<Lock className="h-4 w-4" />}
              label="PIN (8+ characters)"
              type="password"
              autoComplete="new-password"
              required
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="••••••••"
            />
            <div className="-mt-1 flex gap-1">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-1 flex-1 overflow-hidden bg-line">
                  <motion.div
                    className={cn('h-full', strength <= 1 ? 'bg-dnd' : strength === 2 ? 'bg-idle' : 'bg-online')}
                    initial={false}
                    animate={{ width: i < strength ? '100%' : '0%' }}
                  />
                </div>
              ))}
            </div>
            <Field
              icon={<Lock className="h-4 w-4" />}
              label="Confirm PIN"
              type="password"
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="••••••••"
            />
          </div>
        </div>

        <AnimatePresence>
          {error && (
            <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-lg border border-dnd/40 bg-dnd/10 px-3 py-2 text-sm text-dnd">
              {error}
            </motion.p>
          )}
        </AnimatePresence>

        <motion.button
          whileTap={{ scale: 0.98 }}
          disabled={busy || available === false}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-accent font-bold text-on-accent transition-colors hover:bg-accent-strong disabled:opacity-60"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {busy ? 'Generating your encryption keys…' : 'Create account'}
        </motion.button>
        <button type="button" onClick={cancelSetup} className="w-full py-1 text-sm text-muted transition-colors hover:text-text">
          Use a different Google account
        </button>
      </form>
    </>
  );
}

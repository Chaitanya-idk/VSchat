import { AnimatePresence, motion } from 'framer-motion';
import { AtSign, Check, KeyRound, Loader2, Lock, Popcorn, ShieldCheck, User, Video, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Backdrop } from '../components/fx/Backdrop';
import { Brand } from '../components/fx/Brand';
import { Tilt } from '../components/fx/Tilt';
import { api } from '../lib/api';
import { cn } from '../lib/format';
import { renderGoogleButton } from '../lib/google';
import { Landing, SignInStage } from './Landing';
import { Avatar } from '../components/ui/Avatar';
import { useAuth } from '../store/auth';

const NeonScene = lazy(() => import('../components/three/NeonScene'));

const FEATURES = [
  { icon: Lock, label: 'End-to-end encrypted', tone: 'text-accent' },
  { icon: Video, label: 'HD calls & screenshare', tone: 'text-violet' },
  { icon: Popcorn, label: 'Watch parties', tone: 'text-pink' },
];

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="app-h relative overflow-hidden">
      <Backdrop />
      <Suspense fallback={null}>
        <NeonScene />
      </Suspense>
      {/* Keeps the form legible over the scene. */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-bg via-bg/50 to-transparent lg:bg-gradient-to-l lg:from-bg/85 lg:via-bg/20 lg:to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 left-0 hidden w-[60%] bg-[radial-gradient(ellipse_at_0%_100%,rgb(5_8_18/0.92)_0%,rgb(5_8_18/0.55)_35%,transparent_65%)] lg:block" />

      <div className="relative z-10 grid h-full lg:grid-cols-[1.15fr_1fr]">
        <aside className="pointer-events-none hidden flex-col justify-between p-10 xl:p-14 lg:flex">
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>
            <Brand hero size={46} />
          </motion.div>
          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, delay: 0.2, ease: [0.23, 1, 0.32, 1] }}>
            <p className="max-w-xl text-5xl font-extrabold leading-[1.02] tracking-[-0.035em] xl:text-6xl">
              Your friends,
              <br />
              <span className="text-neon">lit up after midnight.</span>
            </p>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-muted">
              Messages, calls and watch parties with the people you choose. Sealed end to end, so only the two of you can read them.
            </p>
            <div className="mt-7 flex flex-wrap gap-2.5">
              {FEATURES.map(({ icon: Icon, label, tone }, i) => (
                <motion.span
                  key={label}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.5 + i * 0.1 }}
                  className="glass neon-edge flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold"
                >
                  <Icon className={cn('h-4 w-4', tone)} /> {label}
                </motion.span>
              ))}
            </div>
          </motion.div>
        </aside>

        <main className="scroll-thin flex flex-col overflow-y-auto px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[24dvh] sm:px-10 lg:py-10">
          {/* my-auto centres when it fits and scrolls from the top when it does not */}
          <div className="mx-auto my-auto w-full max-w-md">
            <div className="mb-6 flex justify-center lg:hidden">
              <Brand hero size={42} />
            </div>
            <motion.div
              initial={{ opacity: 0, y: 30, rotateX: 18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
              transition={{ duration: 0.9, ease: [0.23, 1, 0.32, 1] }}
              style={{ transformPerspective: 1000 }}
            >
              <Tilt max={5} className="rounded-3xl">
                <div className="neon-spin rounded-3xl">
                  <div className="glass-strong rounded-3xl p-6 shadow-[0_30px_80px_-20px_rgb(0_0_0/0.9)] sm:p-8">{children}</div>
                </div>
              </Tilt>
            </motion.div>
          </div>
        </main>
      </div>
    </div>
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
      <div className="flex items-center gap-2 rounded-xl border border-line bg-bg/60 px-3 transition-all focus-within:border-accent focus-within:shadow-[0_0_0_4px_rgb(111_180_255/0.12),0_0_24px_-6px_rgb(111_180_255/0.6)]">
        <span className="text-muted">{icon}</span>
        <input {...props} className="h-11 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted/60" />
        {right}
      </div>
    </label>
  );
}

/** Signed out: the scrolling landing page, ending in the Google sign-in card.
 *  New accounts then move to the focused setup card (username + PIN). */
export function AuthPage() {
  const pending = useAuth((s) => s.pendingSetup);
  return (
    <AnimatePresence mode="wait" initial={false}>
      {pending ? (
        <motion.div key="setup" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.5, ease: [0.23, 1, 0.32, 1] }}>
          <AuthShell>
            <SetupStep />
          </AuthShell>
        </motion.div>
      ) : (
        <motion.div key="landing" exit={{ opacity: 0, scale: 1.02 }} transition={{ duration: 0.35 }}>
          <Landing
            signIn={
              <SignInStage>
                <div className="glass-strong rounded-[28px] border border-white/[0.08] p-6 shadow-[0_40px_80px_-30px_rgb(0_0_0/0.95)] sm:p-8">
                  <GoogleStep />
                </div>
              </SignInStage>
            }
          />
        </motion.div>
      )}
    </AnimatePresence>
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
      .then((stop) => {
        if (live) setReady(true);
        else stop();
        cleanup = stop;
      })
      .catch((e) => live && setError((e as Error).message));
    let cleanup: (() => void) | undefined;
    return () => {
      live = false;
      cleanup?.();
    };
  }, [googleSignIn]);

  return (
    <>
      <div className="mb-7 text-center">
        <h2 className="text-[30px] font-extrabold leading-tight tracking-[-0.025em]">
          Ready when <span className="text-neon">you are.</span>
        </h2>
        <p className="mt-2 text-base text-muted">Sign in with Google. New here? You'll pick a username next.</p>
      </div>

      {/* Google draws its own button; this frame gives it even padding all round. */}
      <div className="rounded-full border border-white/10 bg-white/[0.04] p-2 shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] transition-colors hover:border-white/20">
        <div className="relative flex min-h-[44px] items-center justify-center">
          <div ref={slot} className={cn('flex w-full justify-center transition-opacity [&_iframe]:!m-0', (busy || !ready) && 'opacity-40')} />
          {(busy || (!ready && !error)) && (
            <span className="absolute inset-0 flex items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted" />
            </span>
          )}
        </div>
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
  // Keep the first profile: the store's copy is cleared on success while this
  // screen may still be animating out.
  const [profile] = useState(() => pendingSetup!.profile);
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
          <span className="neon-spin rounded-full p-[3px]">
            <img src={profile.picture} alt="" referrerPolicy="no-referrer" className="h-16 w-16 rounded-full object-cover" />
          </span>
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

        <div className="neon-edge rounded-2xl bg-panel-2/60 p-4">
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
                <div key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
                  <motion.div
                    className={cn('h-full rounded-full', strength <= 1 ? 'bg-dnd shadow-[0_0_10px_var(--color-dnd)]' : strength === 2 ? 'bg-idle shadow-[0_0_10px_var(--color-idle)]' : 'bg-online shadow-[0_0_10px_var(--color-online)]')}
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
          className="btn-neon flex h-12 w-full items-center justify-center gap-2 rounded-xl font-bold disabled:opacity-60"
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

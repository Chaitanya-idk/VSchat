import {
  AnimatePresence,
  motion,
  useInView,
  useMotionTemplate,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from 'framer-motion';
import {
  AlarmClock,
  ArrowRight,
  Bell,
  Check,
  ChevronDown,
  EyeOff,
  Flame,
  Hourglass,
  KeyRound,
  ListTodo,
  Lock,
  Mic,
  MonitorUp,
  Pause,
  PhoneOff,
  Popcorn,
  ShieldCheck,
  Star,
  UserPlus,
  Video,
} from 'lucide-react';
import { createContext, lazy, Suspense, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Backdrop } from '../components/fx/Backdrop';
import { Brand } from '../components/fx/Brand';
import { cn } from '../lib/format';

const NeonScene = lazy(() => import('../components/three/NeonScene'));
const EASE = [0.23, 1, 0.32, 1] as const;

/** The landing page scrolls inside its own container; sections read it for parallax. */
const ScrollRoot = createContext<RefObject<HTMLDivElement | null>>({ current: null });

/** Parallax for one element: moves `distance` px across the time its section crosses the screen. */
function useParallax(target: RefObject<HTMLElement | null>, distance: number) {
  const root = useContext(ScrollRoot);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target, container: root, offset: ['start end', 'end start'] });
  const y = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [distance, -distance]);
  return { y, progress: scrollYProgress };
}

// ── Page ─────────────────────────────────────────────────────────────

export function Landing({ signIn }: { signIn: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const { scrollY } = useScroll({ container: root });
  const [scrolled, setScrolled] = useState(false);
  const [sceneOn, setSceneOn] = useState(true);
  useMotionValueEvent(scrollY, 'change', (v) => {
    setScrolled(v > 24);
    // The 3D scene only lives behind the hero: unmount it once it has faded out.
    setSceneOn(v < (root.current?.clientHeight ?? 800) * 1.1);
  });
  const sceneOpacity = useTransform(scrollY, [0, 520], [0.38, 0]);

  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <ScrollRoot.Provider value={root}>
      <div ref={root} className="app-h scroll-thin relative overflow-y-auto overflow-x-hidden">
        <Backdrop />
        <motion.div aria-hidden style={{ opacity: sceneOpacity }} className="pointer-events-none fixed inset-0 z-0">
          {sceneOn && (
            <Suspense fallback={null}>
              <NeonScene side="right" />
            </Suspense>
          )}
        </motion.div>

        <Nav scrolled={scrolled} go={go} />

        <div className="relative z-10">
          <Hero go={go} />
          <div id="features" className="scroll-mt-20">
            <Encryption />
            <Calls />
            <WatchParty />
            <Planner />
            <Rules />
          </div>
          <Steps />
          <section id="signin" className="scroll-mt-16 px-4 pb-24 pt-10 sm:px-6">
            {signIn}
          </section>
          <Footer />
        </div>
      </div>
    </ScrollRoot.Provider>
  );
}

function Nav({ scrolled, go }: { scrolled: boolean; go(id: string): void }) {
  return (
    <header className="sticky top-0 z-30">
      <div
        className={cn(
          'mx-auto flex max-w-6xl items-center gap-2 px-4 py-3 transition-all duration-500 sm:px-6',
          scrolled && 'my-2 rounded-2xl border border-white/[0.06] bg-bg/70 py-2.5 shadow-[0_10px_30px_-18px_rgb(0_0_0/0.9)] backdrop-blur-xl sm:mx-4 lg:mx-auto',
        )}
      >
        <button onClick={() => go('top')} className="mr-auto rounded-xl" aria-label="Back to top">
          <Brand size={30} />
        </button>
        <nav className="hidden items-center gap-1 text-sm font-semibold text-muted md:flex">
          <button onClick={() => go('features')} className="rounded-lg px-3 py-2 transition-colors hover:text-text">
            Features
          </button>
          <button onClick={() => go('how')} className="rounded-lg px-3 py-2 transition-colors hover:text-text">
            How it works
          </button>
        </nav>
        <button
          onClick={() => go('signin')}
          className="rounded-xl border border-white/10 bg-white/[0.06] px-4 py-2 text-sm font-bold transition hover:border-white/20 hover:bg-white/[0.1]"
        >
          Sign in
        </button>
      </div>
    </header>
  );
}

// ── Hero ─────────────────────────────────────────────────────────────

const HERO_WORDS = ['Your people,', 'one private place.'];

function Hero({ go }: { go(id: string): void }) {
  const ref = useRef<HTMLElement>(null);
  const root = useContext(ScrollRoot);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, container: root, offset: ['start start', 'end start'] });
  const textY = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [0, 140]);
  const textOpacity = useTransform(scrollYProgress, [0, 0.7], [1, 0]);
  const mockY = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [0, -80]);
  const mockRotate = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [0, 14]);

  // Pointer parallax for the floating cards (desktop only; springs keep it soft).
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const sx = useSpring(px, { stiffness: 60, damping: 18 });
  const sy = useSpring(py, { stiffness: 60, damping: 18 });

  return (
    <section
      id="top"
      ref={ref}
      onPointerMove={(e) => {
        if (reduce || e.pointerType !== 'mouse') return;
        px.set(e.clientX / window.innerWidth - 0.5);
        py.set(e.clientY / window.innerHeight - 0.5);
      }}
      className="relative mx-auto grid min-h-[calc(var(--app-h,100dvh)-64px)] max-w-6xl items-center gap-12 px-4 pb-16 pt-8 sm:px-6 lg:grid-cols-[1.2fr_1fr] lg:pt-0"
    >
      <motion.div style={{ y: textY, opacity: textOpacity }}>
        <motion.p
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: EASE }}
          className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-muted"
        >
          <Lock className="h-3.5 w-3.5 text-accent" /> End-to-end encrypted by default
        </motion.p>
        <h1 className="mt-6 text-[44px] font-extrabold leading-[1.02] tracking-[-0.04em] sm:text-6xl xl:text-[68px]">
          {HERO_WORDS.map((line, li) => (
            <span key={line} className="block overflow-hidden pb-1">
              <motion.span
                className={cn('block', li === 1 && 'text-neon')}
                initial={{ y: '105%' }}
                animate={{ y: 0 }}
                transition={{ duration: 0.9, delay: 0.1 + li * 0.12, ease: EASE }}
              >
                {line}
              </motion.span>
            </span>
          ))}
        </h1>
        <motion.p
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.35, ease: EASE }}
          className="mt-6 max-w-lg text-lg leading-relaxed text-muted"
        >
          Messages, calls, watch parties and a shared planner for the friends you choose. Everything is sealed on your device, so only the two of you can
          read it.
        </motion.p>
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.5, ease: EASE }}
          className="mt-9 flex flex-wrap items-center gap-3"
        >
          <button onClick={() => go('signin')} className="btn-neon group flex h-12 items-center gap-2 rounded-2xl px-6 font-bold">
            Get started <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
          </button>
          <button
            onClick={() => go('features')}
            className="flex h-12 items-center gap-2 rounded-2xl border border-white/10 px-5 font-semibold text-text/90 transition hover:border-white/20 hover:bg-white/[0.04]"
          >
            See what's inside
          </button>
        </motion.div>
      </motion.div>

      <motion.div style={{ y: mockY, rotateX: mockRotate, transformPerspective: 1200 }} className="relative mx-auto w-full max-w-[440px]">
        <HeroChat />
        <FloatCard x={sx} y={sy} depth={-28} className="-top-16 left-2 hidden lg:flex" delay={1.6}>
          <span className="relative">
            <MockAvatar name="Leo" hue="from-[#7fe0c8] to-[#4fa3d9]" size={36} />
            <span className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-online text-[#062014] ring-2 ring-panel">
              <Video className="h-2.5 w-2.5" />
            </span>
          </span>
          <span>
            <span className="block text-sm font-bold">Leo is calling…</span>
            <span className="block text-xs text-muted">HD video</span>
          </span>
        </FloatCard>
        <FloatCard x={sx} y={sy} depth={36} className="-bottom-8 -right-12 hidden lg:flex" delay={2.1}>
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent/15 text-accent">
            <AlarmClock className="h-4 w-4" />
          </span>
          <span>
            <span className="block text-sm font-bold">Concert tickets</span>
            <span className="block text-xs text-muted">Alarm · Fri 9:00</span>
          </span>
        </FloatCard>
      </motion.div>

      <motion.button
        onClick={() => go('features')}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1.4 }}
        style={{ opacity: textOpacity }}
        className="absolute bottom-4 left-1/2 hidden -translate-x-1/2 flex-col items-center gap-1 text-xs font-semibold text-muted sm:flex"
        aria-label="Scroll to features"
      >
        Scroll
        <motion.span animate={reduce ? undefined : { y: [0, 6, 0] }} transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}>
          <ChevronDown className="h-4 w-4" />
        </motion.span>
      </motion.button>
    </section>
  );
}

function FloatCard({
  children,
  className,
  x,
  y,
  depth,
  delay,
}: {
  children: ReactNode;
  className?: string;
  x: MotionValue<number>;
  y: MotionValue<number>;
  depth: number;
  delay: number;
}) {
  const tx = useTransform(x, (v) => v * depth);
  const ty = useTransform(y, (v) => v * depth);
  return (
    <motion.div style={{ x: tx, y: ty }} className={cn('absolute z-20', className)}>
      <motion.div
        initial={{ opacity: 0, scale: 0.9, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ delay, duration: 0.7, ease: EASE }}
        className="glass-strong flex items-center gap-3 rounded-2xl border border-white/[0.07] py-2.5 pl-2.5 pr-4 shadow-[0_20px_40px_-20px_rgb(0_0_0/0.9)]"
      >
        {children}
      </motion.div>
    </motion.div>
  );
}

/** Mock conversation that types itself out once. */
const SCRIPT: { me: boolean; text: string }[] = [
  { me: false, text: 'Movie night tonight? 🍿' },
  { me: true, text: "Yes! I'll start a watch party" },
  { me: false, text: 'Adding snacks to our planner' },
  { me: true, text: 'Perfect, see you at 8' },
];

function HeroChat() {
  const reduce = useReducedMotion();
  const [count, setCount] = useState(reduce ? SCRIPT.length : 0);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (reduce || count >= SCRIPT.length) return;
    const t1 = window.setTimeout(() => setTyping(true), count === 0 ? 700 : 500);
    const t2 = window.setTimeout(() => {
      setTyping(false);
      setCount((c) => c + 1);
    }, count === 0 ? 1500 : 1400);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [count, reduce]);
  const nextIsMine = SCRIPT[count]?.me;

  return (
    <motion.div
      initial={{ opacity: 0, y: 40, rotateY: -12, rotateX: 8 }}
      animate={{ opacity: 1, y: 0, rotateY: 0, rotateX: 0 }}
      transition={{ duration: 1.1, delay: 0.2, ease: EASE }}
      style={{ transformPerspective: 1200 }}
      className="glass-strong relative overflow-hidden rounded-[28px] border border-white/[0.08] shadow-[0_40px_80px_-30px_rgb(0_0_0/0.95)]"
    >
      <div className="flex items-center gap-3 border-b border-white/[0.06] px-5 py-4">
        <MockAvatar name="Maya" hue="from-[#7ab6f2] to-[#8a7bf0]" />
        <div className="min-w-0 flex-1">
          <p className="font-bold leading-tight">Maya</p>
          <p className="text-xs text-online">Online</p>
        </div>
        <span className="flex items-center gap-1 rounded-full bg-white/[0.05] px-2.5 py-1 text-[11px] font-semibold text-muted">
          <Lock className="h-3 w-3 text-accent" /> Encrypted
        </span>
      </div>
      <div className="flex h-[300px] flex-col justify-end gap-2 px-4 pb-4 sm:h-[320px]">
        <AnimatePresence initial={false}>
          {SCRIPT.slice(0, count).map((m) => (
            <motion.div
              key={m.text}
              layout
              initial={{ opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.45, ease: EASE }}
              style={{ originX: m.me ? 1 : 0 }}
              className={cn(
                'max-w-[78%] rounded-2xl px-3.5 py-2 text-[15px]',
                m.me ? 'bubble-mine self-end rounded-br-md' : 'bubble-theirs self-start rounded-bl-md',
              )}
            >
              {m.text}
            </motion.div>
          ))}
          {typing && (
            <motion.div
              key="typing"
              layout
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className={cn('flex gap-1 rounded-2xl px-3.5 py-3', nextIsMine ? 'bubble-mine self-end' : 'bubble-theirs self-start')}
            >
              {[0, 1, 2].map((i) => (
                <motion.span
                  key={i}
                  className={cn('h-1.5 w-1.5 rounded-full', nextIsMine ? 'bg-[#071427]/60' : 'bg-muted')}
                  animate={{ y: [0, -3, 0] }}
                  transition={{ duration: 0.7, repeat: Infinity, delay: i * 0.12 }}
                />
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="mx-4 mb-4 flex items-center gap-2 rounded-2xl bg-white/[0.04] px-4 py-3 text-sm text-muted">
        Message Maya
        <span className="ml-auto grid h-7 w-7 place-items-center rounded-full bg-accent/90 text-on-accent">
          <ArrowRight className="h-3.5 w-3.5" />
        </span>
      </div>
    </motion.div>
  );
}

/**
 * Optional landing photos live in client/public/landing/ (see README there).
 * Each one is used only if the file exists; otherwise the drawn placeholder stays.
 */
const asset = (file: string) => `/landing/${file}`;

/** Each photo may be .jpg, .jpeg, .png or .webp. */
const variants = (base: string) => ['jpg', 'jpeg', 'png', 'webp'].map((ext) => asset(`${base}.${ext}`));

// Resolved lookups are shared, so each name is only probed once per page view.
const found = new Map<string, Promise<string | null>>();
function probe(candidates: string[]) {
  const key = candidates.join('|');
  let p = found.get(key);
  if (!p) {
    p = (async () => {
      for (const src of candidates) {
        const ok = await new Promise<boolean>((resolve) => {
          const img = new Image();
          img.onload = () => resolve(true);
          img.onerror = () => resolve(false);
          img.src = src;
        });
        if (ok) return src;
      }
      return null;
    })();
    found.set(key, p);
  }
  return p;
}

/** First of the given photo names (each in any format) that exists, or null. */
function usePhoto(...bases: string[]) {
  const candidates = bases.flatMap(variants);
  const key = candidates.join('|');
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void probe(key.split('|')).then((s) => live && setSrc(s));
    return () => {
      live = false;
    };
  }, [key]);
  return src;
}

/** Full-bleed photo layer that fades in once loaded; renders nothing if no file exists. */
function PhotoFill({ names, className }: { names: string[]; className?: string }) {
  const src = usePhoto(...names);
  return (
    <AnimatePresence>
      {src && (
        <motion.img
          src={src}
          alt=""
          draggable={false}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.6 }}
          className={cn('absolute inset-0 h-full w-full object-cover', className)}
        />
      )}
    </AnimatePresence>
  );
}

function MockAvatar({ name, hue, size = 40 }: { name: string; hue: string; size?: number }) {
  const src = usePhoto(name.toLowerCase());
  if (src)
    return (
      <img
        src={src}
        alt=""
        draggable={false}
        style={{ width: size, height: size }}
        className="shrink-0 rounded-full object-cover ring-2 ring-white/10"
      />
    );
  return (
    <span
      style={{ width: size, height: size }}
      className={cn('grid shrink-0 place-items-center rounded-full bg-gradient-to-br text-sm font-extrabold text-[#071427]', hue)}
    >
      {name[0]}
    </span>
  );
}

// ── Feature sections ─────────────────────────────────────────────────

function Feature({
  eyebrow,
  icon: Icon,
  title,
  body,
  points,
  visual,
  flip,
}: {
  eyebrow: string;
  icon: typeof Lock;
  title: ReactNode;
  body: string;
  points: string[];
  visual: ReactNode;
  flip?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const root = useContext(ScrollRoot);
  const reduce = useReducedMotion();
  const { y, progress } = useParallax(ref, 50);
  // The visual tilts in as it arrives and settles flat in the middle of the screen.
  const rotateY = useTransform(progress, [0, 0.5, 1], reduce ? [0, 0, 0] : [flip ? 10 : -10, 0, flip ? -6 : 6]);
  const rotateX = useTransform(progress, [0, 0.5, 1], reduce ? [0, 0, 0] : [10, 0, -6]);
  const scale = useTransform(progress, [0, 0.4, 1], reduce ? [1, 1, 1] : [0.92, 1, 0.97]);

  return (
    <section ref={ref} className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-20 sm:px-6 md:py-28 lg:grid-cols-2 lg:gap-20">
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ root, once: true, amount: 0.4 }}
        transition={{ duration: 0.8, ease: EASE }}
        className={cn(flip && 'lg:order-2')}
      >
        <p className="flex items-center gap-2 text-sm font-bold text-accent">
          <Icon className="h-4 w-4" /> {eyebrow}
        </p>
        <h2 className="mt-4 text-4xl font-extrabold leading-[1.08] tracking-[-0.03em] sm:text-5xl">{title}</h2>
        <p className="mt-5 max-w-md text-lg leading-relaxed text-muted">{body}</p>
        <ul className="mt-7 space-y-3">
          {points.map((p, i) => (
            <motion.li
              key={p}
              initial={{ opacity: 0, x: -12 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ root, once: true, amount: 0.8 }}
              transition={{ duration: 0.5, delay: 0.15 + i * 0.08, ease: EASE }}
              className="flex items-start gap-3 text-[15px]"
            >
              <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent/15 text-accent">
                <Check className="h-3 w-3" strokeWidth={3} />
              </span>
              {p}
            </motion.li>
          ))}
        </ul>
      </motion.div>
      <motion.div style={{ y, rotateX, rotateY, scale, transformPerspective: 1200 }} className={cn('relative', flip && 'lg:order-1')}>
        {visual}
      </motion.div>
    </section>
  );
}

function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('glass-strong relative overflow-hidden rounded-[28px] border border-white/[0.08] p-5 shadow-[0_40px_80px_-30px_rgb(0_0_0/0.95)] sm:p-6', className)}>
      {children}
    </div>
  );
}

function Encryption() {
  return (
    <Feature
      eyebrow="Private by design"
      icon={ShieldCheck}
      title={
        <>
          Only the two of you <span className="text-neon">can read it.</span>
        </>
      }
      body="Every message and photo is encrypted on your phone before it leaves. Our servers only ever hold scrambled data, and your keys are locked with a secret PIN that never leaves your device."
      points={['End-to-end encryption for messages, photos and planner', 'Secret PIN unlocks your keys on a new device', 'Screenshots blur the chat and notify your friend']}
      visual={<CipherVisual />}
    />
  );
}

const PLAIN = 'Meet me at the station at 8 🙂';
const CIPHER = 'k9Qx2vT7pLw0Ra4ZfY8mN1cBe6Hs';

function CipherVisual() {
  const ref = useRef<HTMLDivElement>(null);
  const root = useContext(ScrollRoot);
  const inView = useInView(ref, { root, amount: 0.5 });
  const [sealed, setSealed] = useState(false);
  useEffect(() => {
    if (!inView) return;
    const id = window.setInterval(() => setSealed((s) => !s), 2400);
    return () => clearInterval(id);
  }, [inView]);

  return (
    <Panel>
      <div ref={ref} className="space-y-5">
        <Row label="On your phone" icon={<MockAvatar name="You" hue="from-[#7ab6f2] to-[#7f9bf0]" size={32} />}>
          <div className="bubble-mine w-fit rounded-2xl rounded-br-md px-3.5 py-2 text-[15px]">{PLAIN}</div>
        </Row>
        <div className="relative flex items-center justify-center py-1">
          <div className="absolute inset-x-6 top-1/2 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent" />
          <motion.span
            animate={{ rotate: sealed ? 0 : -12, scale: sealed ? 1 : 0.94 }}
            transition={{ type: 'spring', stiffness: 260, damping: 16 }}
            className="relative grid h-11 w-11 place-items-center rounded-2xl border border-white/10 bg-panel text-accent"
          >
            <Lock className="h-5 w-5" />
          </motion.span>
        </div>
        <Row label="What our server sees" icon={<span className="grid h-8 w-8 place-items-center rounded-full bg-white/[0.06] text-muted">⛁</span>}>
          <div className="relative h-10 overflow-hidden rounded-xl border border-white/[0.06] bg-bg/60 px-3.5 font-mono text-sm leading-10 text-muted">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={sealed ? 'c' : 'p'}
                initial={{ opacity: 0, filter: 'blur(6px)', y: 6 }}
                animate={{ opacity: 1, filter: 'blur(0px)', y: 0 }}
                exit={{ opacity: 0, filter: 'blur(6px)', y: -6 }}
                transition={{ duration: 0.4 }}
                className="block truncate"
              >
                {sealed ? CIPHER : CIPHER.split('').reverse().join('')}
              </motion.span>
            </AnimatePresence>
          </div>
        </Row>
        <Row label="On Maya's phone" icon={<MockAvatar name="Maya" hue="from-[#7ab6f2] to-[#8a7bf0]" size={32} />}>
          <div className="bubble-theirs w-fit rounded-2xl rounded-bl-md px-3.5 py-2 text-[15px]">{PLAIN}</div>
        </Row>
      </div>
    </Panel>
  );
}

function Row({ label, icon, children }: { label: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      {icon}
      <div className="min-w-0 flex-1">
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted">{label}</p>
        {children}
      </div>
    </div>
  );
}

function Calls() {
  return (
    <Feature
      flip
      eyebrow="Calls & screenshare"
      icon={Video}
      title={
        <>
          Face to face, <span className="text-neon">wherever you are.</span>
        </>
      }
      body="Jump from a message into a voice or HD video call with one tap. Share your screen to show what you mean, and every call lands in the chat history."
      points={['Voice and HD video calls', 'Screen sharing from your computer', 'Missed and finished calls show up in the chat']}
      visual={<CallVisual />}
    />
  );
}

function CallVisual() {
  const reduce = useReducedMotion();
  const hasCallPhoto = !!usePhoto('call-leo');
  return (
    <Panel className="p-3 sm:p-3">
      {/* Widescreen, like a real webcam feed (and the shape of the call photo). */}
      <div className="relative aspect-video overflow-hidden rounded-[20px] bg-gradient-to-br from-[#16264a] via-[#121c36] to-[#1c1840]">
        <PhotoFill names={['call-leo']} className="object-[50%_30%]" />
        {hasCallPhoto && <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-black/25" />}
        <div className={cn('absolute inset-0 grid place-items-center', hasCallPhoto && 'hidden')}>
          <div className="relative">
            {!reduce &&
              [0, 1].map((i) => (
                <motion.span
                  key={i}
                  className="absolute inset-0 rounded-full border border-accent/30"
                  animate={{ scale: [1, 1.8], opacity: [0.5, 0] }}
                  transition={{ duration: 2.4, repeat: Infinity, delay: i * 1.2, ease: 'easeOut' }}
                />
              ))}
            <MockAvatar name="Leo" hue="from-[#7fe0c8] to-[#4fa3d9]" size={96} />
          </div>
        </div>
        <p className="absolute left-4 top-4 rounded-full bg-black/30 px-3 py-1 text-xs font-semibold backdrop-blur">Leo · 12:48</p>
        {/* Self-view: call-you, or the "You" profile photo when there is no separate selfie. */}
        <div className="absolute bottom-3 right-3 h-[88px] w-[66px] overflow-hidden rounded-xl border border-white/15 bg-gradient-to-br from-[#2a3a6a] to-[#1a2448] shadow-[0_10px_24px_-8px_rgb(0_0_0/0.8)] sm:h-28 sm:w-[84px]">
          <div className="grid h-full place-items-center">
            <MockAvatar name="You" hue="from-[#7ab6f2] to-[#7f9bf0]" size={36} />
          </div>
          <PhotoFill names={['call-you', 'you']} className="object-[62%_55%]" />
        </div>
      </div>
      <div className="flex items-center justify-center gap-3 py-4">
        {[Mic, Video, MonitorUp].map((I, i) => (
          <span key={i} className="grid h-11 w-11 place-items-center rounded-full bg-white/[0.07] text-text/90">
            <I className="h-[18px] w-[18px]" />
          </span>
        ))}
        <span className="grid h-11 w-14 place-items-center rounded-full bg-dnd text-white">
          <PhoneOff className="h-[18px] w-[18px]" />
        </span>
      </div>
    </Panel>
  );
}

function WatchParty() {
  return (
    <Feature
      eyebrow="Watch parties"
      icon={Popcorn}
      title={
        <>
          Press play <span className="text-neon">together.</span>
        </>
      }
      body="Start a watch party from any chat and the video stays in sync for both of you. Pause, skip or rewind, and it happens on both screens."
      points={['Synced play, pause and seeking', 'Chat while you watch', 'Works with YouTube links']}
      visual={<PartyVisual />}
    />
  );
}

/**
 * The party still (any format) shows first; party.mp4 starts downloading only once
 * the section is on screen, then fades in over it and plays muted while visible.
 */
function PartyMedia({ play, onPlaying }: { play: boolean; onPlaying(on: boolean): void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [requested, setRequested] = useState(false);
  const [videoOk, setVideoOk] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  useEffect(() => {
    if (play) setRequested(true);
  }, [play]);
  useEffect(() => {
    const v = video.current;
    if (!v || !videoOk) return;
    if (play) void v.play().catch(() => {});
    else v.pause();
  }, [play, videoOk]);
  useEffect(() => onPlaying(videoOk && play), [videoOk, play, onPlaying]);
  return (
    <>
      <PhotoFill names={['party']} />
      {requested && !videoFailed && (
        <video
          ref={video}
          src={asset('party.mp4')}
          muted
          loop
          playsInline
          preload="auto"
          onLoadedData={() => setVideoOk(true)}
          onError={() => setVideoFailed(true)}
          className={cn('absolute inset-0 h-full w-full object-cover transition-opacity duration-700', videoOk ? 'opacity-100' : 'opacity-0')}
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-black/25" />
    </>
  );
}

function PartyVisual() {
  const ref = useRef<HTMLDivElement>(null);
  const root = useContext(ScrollRoot);
  const inView = useInView(ref, { root, amount: 0.5 });
  const [playing, setPlaying] = useState(false);
  return (
    <Panel>
      <div ref={ref}>
        <div className="relative aspect-video overflow-hidden rounded-2xl bg-[radial-gradient(ellipse_at_30%_30%,#3a3f8f,#141a38_60%,#0b1022)]">
          <PartyMedia play={inView} onPlaying={setPlaying} />
          {/* The big pause badge only while nothing is moving; a small one once the video plays. */}
          <div className={cn('absolute inset-0 grid place-items-center transition-opacity duration-500', playing && 'opacity-0')}>
            <span className="grid h-14 w-14 place-items-center rounded-full bg-black/30 backdrop-blur">
              <Pause className="h-6 w-6" />
            </span>
          </div>
          <span
            className={cn(
              'absolute bottom-3 left-3 grid h-8 w-8 place-items-center rounded-full bg-black/40 backdrop-blur transition-opacity duration-500',
              !playing && 'opacity-0',
            )}
          >
            <Pause className="h-3.5 w-3.5" />
          </span>
          <span className="absolute right-3 top-3 flex items-center gap-1.5 rounded-full bg-black/35 px-2.5 py-1 text-[11px] font-semibold backdrop-blur">
            <span className="h-1.5 w-1.5 rounded-full bg-online" /> In sync
          </span>
          {inView &&
            ['🍿', '😂', '❤️'].map((e, i) => (
              <motion.span
                key={e}
                className="absolute bottom-4 text-2xl"
                style={{ left: `${20 + i * 22}%` }}
                initial={{ y: 0, opacity: 0 }}
                animate={{ y: -90, opacity: [0, 1, 0] }}
                transition={{ duration: 2.6, delay: 0.4 + i * 0.7, repeat: Infinity, repeatDelay: 1.4 }}
              >
                {e}
              </motion.span>
            ))}
        </div>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10">
          <motion.div
            className="h-full rounded-full bg-accent"
            initial={{ width: '18%' }}
            animate={inView ? { width: '64%' } : undefined}
            transition={{ duration: 6, ease: 'linear' }}
          />
        </div>
        <div className="mt-4 flex items-center gap-3">
          <div className="flex -space-x-2">
            <MockAvatar name="You" hue="from-[#7ab6f2] to-[#7f9bf0]" size={30} />
            <MockAvatar name="Maya" hue="from-[#f2a3c4] to-[#a98bf0]" size={30} />
          </div>
          <p className="text-sm text-muted">You and Maya are watching</p>
        </div>
      </div>
    </Panel>
  );
}

function Planner() {
  return (
    <Feature
      flip
      eyebrow="Shared planner"
      icon={ListTodo}
      title={
        <>
          Plans that <span className="text-neon">don't get lost.</span>
        </>
      }
      body="Every chat has a planner you both edit live. Add tasks, set reminders and alarms that ring on both phones, or start a countdown timer."
      points={['A shared to-do list in every chat', 'Reminders, alarms and timers', 'Encrypted like your messages']}
      visual={<PlannerVisual />}
    />
  );
}

const TASKS = [
  { t: 'Book the cabin', meta: 'Done', done: true },
  { t: 'Buy concert tickets', meta: 'Alarm · Fri 9:00', icon: AlarmClock },
  { t: 'Pack the speaker', meta: 'Reminder · Sat 10:00', icon: Bell },
];

function PlannerVisual() {
  const ref = useRef<HTMLDivElement>(null);
  const root = useContext(ScrollRoot);
  const inView = useInView(ref, { root, amount: 0.5, once: true });
  return (
    <Panel>
      <div ref={ref}>
        <div className="mb-4 flex items-center justify-between">
          <p className="font-bold">Weekend trip</p>
          <span className="rounded-full bg-white/[0.06] px-2.5 py-1 text-xs font-semibold text-muted">2 open</span>
        </div>
        <div className="space-y-2">
          {TASKS.map((task, i) => (
            <motion.div
              key={task.t}
              initial={{ opacity: 0, x: 20 }}
              animate={inView ? { opacity: 1, x: 0 } : undefined}
              transition={{ delay: 0.1 + i * 0.12, duration: 0.5, ease: EASE }}
              className="flex items-center gap-3 rounded-2xl bg-white/[0.04] px-3.5 py-3"
            >
              <span className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-full border', task.done ? 'border-accent bg-accent text-on-accent' : 'border-white/20')}>
                {task.done && (
                  <motion.span initial={{ scale: 0 }} animate={inView ? { scale: 1 } : undefined} transition={{ delay: 0.9, type: 'spring', stiffness: 400, damping: 15 }}>
                    <Check className="h-3.5 w-3.5" strokeWidth={3} />
                  </motion.span>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn('block truncate text-[15px] font-semibold', task.done && 'text-muted line-through')}>{task.t}</span>
                <span className="flex items-center gap-1 text-xs text-muted">
                  {task.icon && <task.icon className="h-3 w-3" />} {task.meta}
                </span>
              </span>
            </motion.div>
          ))}
        </div>
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={inView ? { opacity: 1, y: 0 } : undefined}
          transition={{ delay: 0.6, duration: 0.5, ease: EASE }}
          className="mt-4 flex items-center gap-3 rounded-2xl border border-accent/20 bg-accent/[0.06] px-3.5 py-3"
        >
          <Hourglass className="h-4 w-4 text-accent" />
          <span className="text-sm font-semibold">Pizza timer</span>
          <Countdown run={inView} />
        </motion.div>
      </div>
    </Panel>
  );
}

function Countdown({ run }: { run: boolean }) {
  const [s, setS] = useState(12 * 60 + 30);
  useEffect(() => {
    if (!run) return;
    const id = window.setInterval(() => setS((v) => (v > 0 ? v - 1 : 12 * 60 + 30)), 1000);
    return () => clearInterval(id);
  }, [run]);
  return <span className="tabular ml-auto text-sm font-bold text-accent">{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}</span>;
}

function Rules() {
  return (
    <Feature
      eyebrow="Your chat, your rules"
      icon={Flame}
      title={
        <>
          Keep it, or <span className="text-neon">let it disappear.</span>
        </>
      }
      body="Choose how long messages stay in each chat. Star what matters so it's always kept, and send photos that can only be opened once."
      points={['Keep, delete 24h after seen, or disappearing', 'Private stars in every chat', 'View-once photos']}
      visual={<RulesVisual />}
    />
  );
}

const MODES = [
  { label: 'Keep messages', sub: 'Stored until you delete them', icon: Lock },
  { label: '24 hours after seen', sub: 'Cleared a day after reading', icon: Hourglass },
  { label: 'Disappearing', sub: 'Gone once read and closed', icon: Flame },
];

function RulesVisual() {
  const ref = useRef<HTMLDivElement>(null);
  const root = useContext(ScrollRoot);
  const inView = useInView(ref, { root, amount: 0.5 });
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (!inView) return;
    const id = window.setInterval(() => setActive((a) => (a + 1) % MODES.length), 2200);
    return () => clearInterval(id);
  }, [inView]);
  return (
    <Panel>
      <div ref={ref}>
        <p className="mb-3 font-bold">Messages in this chat</p>
        <div className="space-y-2">
          {MODES.map((m, i) => (
            <button
              key={m.label}
              onClick={() => setActive(i)}
              className="relative flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left"
            >
              {active === i && (
                <motion.span
                  layoutId="rule-active"
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="absolute inset-0 rounded-2xl border border-accent/30 bg-accent/[0.08]"
                />
              )}
              <m.icon className={cn('relative h-4 w-4', active === i ? 'text-accent' : 'text-muted')} />
              <span className="relative min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">{m.label}</span>
                <span className="block text-xs text-muted">{m.sub}</span>
              </span>
              <span className={cn('relative h-4 w-4 rounded-full border-2 transition-colors', active === i ? 'border-accent bg-accent' : 'border-white/20')} />
            </button>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="flex items-center gap-2 rounded-2xl bg-white/[0.04] px-3.5 py-3 text-sm font-semibold">
            <Star className="h-4 w-4 fill-accent text-accent" /> Starred, kept
          </div>
          <div className="flex items-center gap-2 rounded-2xl bg-white/[0.04] px-3.5 py-3 text-sm font-semibold">
            <EyeOff className="h-4 w-4 text-pink" /> View once
          </div>
        </div>
      </div>
    </Panel>
  );
}

// ── How it works ─────────────────────────────────────────────────────

const STEPS = [
  { icon: ShieldCheck, title: 'Continue with Google', body: 'No new password to remember. Google confirms your email.' },
  { icon: KeyRound, title: 'Pick a username and PIN', body: 'Your PIN locks your encryption keys. Only you know it.' },
  { icon: UserPlus, title: 'Add your friends', body: 'Send a request by username and start talking.' },
];

function Steps() {
  const ref = useRef<HTMLElement>(null);
  const root = useContext(ScrollRoot);
  const { scrollYProgress } = useScroll({ target: ref, container: root, offset: ['start 0.85', 'center 0.5'] });
  const line = useSpring(scrollYProgress, { stiffness: 120, damping: 30 });

  return (
    <section id="how" ref={ref} className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6 md:py-28">
      <motion.h2
        initial={{ opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ root, once: true, amount: 0.6 }}
        transition={{ duration: 0.7, ease: EASE }}
        className="text-center text-4xl font-extrabold tracking-[-0.03em] sm:text-5xl"
      >
        Up and running <span className="text-neon">in a minute.</span>
      </motion.h2>
      <div className="relative mt-14 grid gap-5 md:grid-cols-3">
        <div className="absolute left-[16%] right-[16%] top-8 hidden h-px bg-white/10 md:block">
          <motion.div style={{ scaleX: line }} className="h-full origin-left bg-gradient-to-r from-accent to-violet" />
        </div>
        {STEPS.map((s, i) => (
          <motion.div
            key={s.title}
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ root, once: true, amount: 0.5 }}
            transition={{ duration: 0.6, delay: i * 0.12, ease: EASE }}
            className="relative text-center"
          >
            <span className="relative mx-auto grid h-16 w-16 place-items-center rounded-2xl border border-white/10 bg-panel text-accent shadow-[0_10px_30px_-15px_rgb(0_0_0/0.9)]">
              <s.icon className="h-6 w-6" />
              <span className="tabular absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full bg-accent text-xs font-extrabold text-on-accent">{i + 1}</span>
            </span>
            <h3 className="mt-5 text-lg font-bold">{s.title}</h3>
            <p className="mx-auto mt-1.5 max-w-[260px] text-[15px] leading-relaxed text-muted">{s.body}</p>
          </motion.div>
        ))}
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-white/[0.06] px-4 py-8 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 text-sm text-muted sm:flex-row">
        <Brand size={26} />
        <p className="flex items-center gap-1.5">
          <Lock className="h-3.5 w-3.5" /> End-to-end encrypted chat for friends.
        </p>
      </div>
    </footer>
  );
}

/** Wrapper for the sign-in card at the bottom of the page: rises and un-tilts as it scrolls in. */
export function SignInStage({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const root = useContext(ScrollRoot);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, container: root, offset: ['start end', 'center center'] });
  const rotateX = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [18, 0]);
  const y = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [60, 0]);
  const glowAlpha = useTransform(scrollYProgress, [0.4, 1], [0, 0.12]);
  const glow = useMotionTemplate`radial-gradient(60% 60% at 50% 40%, rgb(111 180 255 / ${glowAlpha}), transparent 70%)`;
  return (
    <div ref={ref} className="relative mx-auto max-w-md">
      <motion.div aria-hidden style={{ background: glow }} className="pointer-events-none absolute -inset-24" />
      <motion.div style={{ rotateX, y, transformPerspective: 1100 }}>{children}</motion.div>
    </div>
  );
}

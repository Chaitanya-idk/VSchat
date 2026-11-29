import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, ArrowLeft, EyeOff, ListTodo, Loader2, Lock, MoreVertical, PanelRight, Phone, Popcorn, SlidersHorizontal, Star, UserRound, Video } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { ChatSettingsModal, RETENTION, useChatSettings } from '../components/chat/ChatSettingsModal';
import { PlannerPanel } from '../components/tasks/PlannerPanel';
import { StarredModal } from '../components/chat/StarredModal';
import { useTasks } from '../store/tasks';
import { toast } from '../store/toast';
import { Composer } from '../components/chat/Composer';
import { MessageItem } from '../components/chat/MessageItem';
import { FriendPanel } from '../components/chat/FriendPanel';
import { StartPartyModal, WatchPartyPanel } from '../components/party/WatchParty';
import { TypingDots } from '../components/layout/Sidebar';
import { useProfileModal } from '../components/profile/ProfileModal';
import { Avatar } from '../components/ui/Avatar';
import { Tilt } from '../components/fx/Tilt';
import { useFriend, useFriends } from '../hooks/useData';
import { usePrivacyShield } from '../hooks/usePrivacyShield';
import { conversationId } from '../lib/crypto';
import { activityVerb, cn, formatDay, statusLabel } from '../lib/format';
import { getSocket } from '../lib/socket';
import type { ChatMessage } from '../lib/types';
import { useAuth } from '../store/auth';
import { useCall } from '../store/call';
import { useChat } from '../store/chat';
import { usePartyStore } from '../store/party';

const GROUP_GAP = 5 * 60 * 1000;
const EMPTY: ChatMessage[] = [];

export function ChatPage() {
  const { friendId = '' } = useParams();
  const { isLoading } = useFriends();
  const friend = useFriend(friendId);
  const me = useAuth((s) => s.me)!;
  const convId = conversationId(me.id, friendId);
  const conv = useChat((s) => s.convs[convId]);
  const typing = useChat((s) => !!s.typing[friendId]);
  const readUpTo = useChat((s) => s.readUpTo[friendId]);
  const { load, loadOlder, loadNewer, jumpTo, jumpToPresent, clearFocus, setActive, leave } = useChat();
  const [params, setParams] = useSearchParams();
  const [plannerOpen, setPlannerOpen] = useState(params.get('planner') === '1');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [starsOpen, setStarsOpen] = useState(false);
  const { data: chatSettings } = useChatSettings(friendId);
  const retention = chatSettings?.retention ?? 'KEEP';
  const openTasks = useTasks((s) => s.byConv[convId]?.tasks.filter((t) => !t.done).length ?? 0);
  const loadTasks = useTasks((s) => s.load);
  const openProfile = useProfileModal((s) => s.open);
  const messages = conv?.messages ?? EMPTY;
  const startCall = useCall((s) => s.start);
  const callIdle = useCall((s) => s.phase === 'idle');
  const inPartyHere = usePartyStore((s) => !!s.partyId && s.peerId === friendId);
  const [partyModal, setPartyModal] = useState(false);
  const [panel, setPanel] = useState(() => {
    try {
      return localStorage.getItem('vschat-friend-panel') !== '0';
    } catch {
      return true;
    }
  });
  const togglePanel = () =>
    setPanel((v) => {
      try {
        localStorage.setItem('vschat-friend-panel', v ? '0' : '1');
      } catch {
        /* storage unavailable */
      }
      return !v;
    });

  const reportCapture = useCallback(() => getSocket().emit('capture:attempt', { to: friendId }), [friendId]);
  const shielded = usePrivacyShield(reportCapture);

  const hasFriend = !!friend;
  useEffect(() => {
    if (!hasFriend) return;
    setActive(friendId);
    void load(friendId);
    void loadTasks(friendId).catch(() => {});
    return () => {
      setActive(null);
      // Disappearing messages I have read go once I leave the chat.
      leave(friendId);
    };
  }, [friendId, hasFriend, load, loadTasks, setActive, leave]);

  // Deep links: ?m=<messageId> jumps to a message, ?planner=1 opens the planner.
  const jumpId = params.get('m');
  useEffect(() => {
    if (!hasFriend || !jumpId) return;
    void jumpTo(friendId, jumpId).catch((e) => toast({ title: (e as Error).message, tone: 'warn' }));
    setParams((p) => {
      p.delete('m');
      return p;
    }, { replace: true });
  }, [friendId, hasFriend, jumpId, jumpTo, setParams]);
  useEffect(() => {
    if (params.get('planner') !== '1') return;
    setPlannerOpen(true);
    setParams((p) => {
      p.delete('planner');
      return p;
    }, { replace: true });
  }, [params, setParams]);

  // ── Scroll management ────────────────────────────────────────────
  const scroller = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  // Before a page loads (or the window is trimmed) we remember one visible message
  // and its offset, then restore it, so the view never jumps whichever end changes.
  const anchor = useRef<{ id: string; top: number } | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const hasNewer = !!conv?.hasNewer;
  const focus = conv?.focus;

  const captureAnchor = () => {
    const el = scroller.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    for (const node of el.querySelectorAll<HTMLElement>('[data-mid]')) {
      const r = node.getBoundingClientRect();
      if (r.bottom > box.top) {
        anchor.current = { id: node.dataset.mid!, top: r.top - box.top };
        return;
      }
    }
  };

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (focus) {
      const node = el.querySelector<HTMLElement>(`[data-mid="${CSS.escape(focus.id)}"]`);
      if (node) {
        node.scrollIntoView({ block: 'center' });
        nearBottom.current = false;
        setHighlight(focus.id);
        clearFocus(convId);
      }
      anchor.current = null;
      return;
    }
    if (anchor.current) {
      const node = el.querySelector<HTMLElement>(`[data-mid="${CSS.escape(anchor.current.id)}"]`);
      if (node) el.scrollTop += node.getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.current.top;
      anchor.current = null;
      return;
    }
    if (!hasNewer && (nearBottom.current || messages.at(-1)?.senderId === me.id)) el.scrollTop = el.scrollHeight;
  }, [messages, me.id, focus, hasNewer, clearFocus, convId]);

  useEffect(() => {
    if (!highlight) return;
    const t = setTimeout(() => setHighlight(null), 2400);
    return () => clearTimeout(t);
  }, [highlight]);

  useEffect(() => {
    nearBottom.current = true;
    anchor.current = null;
  }, [friendId]);

  useEffect(() => {
    if (typing && nearBottom.current && !hasNewer) scroller.current?.scrollTo({ top: 1e9, behavior: 'smooth' });
  }, [typing, hasNewer]);

  const onScroll = () => {
    const el = scroller.current!;
    const fromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    nearBottom.current = fromBottom < 120;
    if (!conv || conv.loading) return;
    if (el.scrollTop < 300 && conv.hasMore) {
      captureAnchor();
      void loadOlder(friendId);
    } else if (fromBottom < 300 && conv.hasNewer) {
      captureAnchor();
      void loadNewer(friendId);
    }
  };

  // ── Grouping + read receipt ──────────────────────────────────────
  const rows = useMemo(() => {
    const lastMine = [...messages].reverse().find((m) => m.senderId === me.id && !m.pending);
    const seenAt = readUpTo ?? lastMine?.readAt;
    return messages.map((m, i) => {
      const prev = messages[i - 1];
      const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
      const groupStart =
        newDay || prev.senderId !== m.senderId || +new Date(m.createdAt) - +new Date(prev.createdAt) > GROUP_GAP;
      const seen = m.id === lastMine?.id && !!seenAt && seenAt >= m.createdAt && m.id === messages.at(-1)?.id;
      return { m, newDay, groupStart, seen };
    });
  }, [messages, me.id, readUpTo]);

  if (!friend) {
    if (isLoading) return <div className="flex flex-1 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted" /></div>;
    return <Navigate to="/app/friends" replace />;
  }

  const subtitle = typing
    ? null
    : friend.activityName
      ? `${activityVerb[friend.activityType ?? 'CUSTOM']} ${friend.activityName}`
      : friend.customStatus
        ? `${friend.statusEmoji} ${friend.customStatus}`
        : statusLabel[friend.status];

  return (
    <div className="flex h-full min-h-0">
    <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
      <header className="glass relative z-10 flex h-16 shrink-0 items-center gap-2 px-2 sm:gap-3 sm:px-4">
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-accent/50 to-transparent" />
        <Link to="/app" className="-ml-1 grid h-11 w-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-elevated md:hidden" aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <button onClick={() => openProfile(friend.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1.5 text-left transition-colors hover:bg-white/[0.04]">
          <Avatar user={friend} size={40} status={friend.status} ring="var(--color-panel)" />
          <div className="min-w-0">
            <p className="truncate text-base font-bold leading-tight">{friend.displayName}</p>
            <div className="mt-0.5 h-5 text-sm text-muted">{typing ? <TypingDots /> : <p className="truncate">{subtitle}</p>}</div>
          </div>
        </button>
        <div className="neon-edge flex items-center gap-1 rounded-2xl bg-bg/50 p-1">
          <HeaderBtn label="Voice call" disabled={!callIdle} onClick={() => void startCall(friend.id, false)}>
            <Phone className="h-[18px] w-[18px]" />
          </HeaderBtn>
          <HeaderBtn label="Video call" disabled={!callIdle} onClick={() => void startCall(friend.id, true)}>
            <Video className="h-5 w-5" />
          </HeaderBtn>
          <span className="hidden sm:block">
            <HeaderBtn label={inPartyHere ? 'Watch party is on' : 'Start a watch party'} active={inPartyHere} onClick={() => !inPartyHere && setPartyModal(true)}>
              <Popcorn className="h-[18px] w-[18px]" />
            </HeaderBtn>
          </span>
          <span className="relative">
            <HeaderBtn label="Shared planner" active={plannerOpen} onClick={() => setPlannerOpen((v) => !v)}>
              <ListTodo className="h-[18px] w-[18px]" />
            </HeaderBtn>
            {openTasks > 0 && (
              <span className="tabular pointer-events-none absolute -right-1 -top-1 min-w-4 rounded-full bg-accent px-1 text-center text-[10px] font-bold leading-4 text-on-accent shadow-[0_0_10px_rgb(111_180_255/0.8)]">
                {openTasks}
              </span>
            )}
          </span>
          <span className="hidden sm:block">
            <HeaderBtn label="Starred messages" active={starsOpen} onClick={() => setStarsOpen(true)}>
              <Star className="h-[18px] w-[18px]" />
            </HeaderBtn>
          </span>
          <span className="hidden sm:block">
            <HeaderBtn label="Chat settings" active={retention !== 'KEEP'} onClick={() => setSettingsOpen(true)}>
              <SlidersHorizontal className="h-[18px] w-[18px]" />
            </HeaderBtn>
          </span>
          <MoreMenu
            items={[
              { icon: Popcorn, label: inPartyHere ? 'Watch party is on' : 'Watch party', onClick: () => !inPartyHere && setPartyModal(true) },
              { icon: Star, label: 'Starred messages', onClick: () => setStarsOpen(true) },
              { icon: SlidersHorizontal, label: 'Chat settings', onClick: () => setSettingsOpen(true), hint: retention !== 'KEEP' ? RETENTION[retention].short : undefined },
              { icon: UserRound, label: 'View profile', onClick: () => openProfile(friend.id) },
            ]}
          />
        </div>
        <span className="hidden xl:block">
          <HeaderBtn label={panel ? 'Hide profile' : 'Show profile'} active={panel} onClick={togglePanel}>
            <PanelRight className="h-5 w-5" />
          </HeaderBtn>
        </span>
      </header>

      <AnimatePresence initial={false}>
        {retention !== 'KEEP' && (
          <motion.button
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            onClick={() => setSettingsOpen(true)}
            className="flex shrink-0 items-center justify-center gap-2 overflow-hidden bg-white/[0.03] py-1.5 text-xs font-semibold text-muted transition hover:text-text"
          >
            {(() => {
              const R = RETENTION[retention];
              return (
                <>
                  <R.icon className={cn('h-3.5 w-3.5', R.tone)} /> {R.short} · tap to change
                </>
              );
            })()}
          </motion.button>
        )}
      </AnimatePresence>
      <WatchPartyPanel friendId={friend.id} />
      <StarredModal open={starsOpen} onClose={() => setStarsOpen(false)} friend={friend} />
      <ChatSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} friend={friend} />
      <StartPartyModal open={partyModal} onClose={() => setPartyModal(false)} friendId={friend.id} />

      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          onScroll={onScroll}
          className={cn('scroll-thin protected absolute inset-0 overflow-y-auto pb-6 pt-2 transition duration-200', shielded && 'blur-xl')}
        >
          {conv?.loading && messages.length > 0 && (
            <div className="flex justify-center py-3"><Loader2 className="h-5 w-5 animate-spin text-muted" /></div>
          )}
          {conv?.loaded && !conv.hasMore && <ChatIntro name={friend.displayName} user={friend} />}
          {conv?.loading && hasNewer && messages.length === 0 && (
            <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted" /></div>
          )}
          {!conv?.loaded && (
            <div className="space-y-3 px-5 pt-6">
              {[60, 40, 75, 30].map((w, i) => (
                <div key={i} className={cn('flex', i % 2 === 1 && 'justify-end')}>
                  <div className="h-10 animate-pulse rounded-2xl bg-accent/10 shadow-[inset_0_0_0_1px_rgb(111_180_255/0.1)]" style={{ width: `${w}%` }} />
                </div>
              ))}
            </div>
          )}
          {rows.map(({ m, newDay, groupStart, seen }) => (
            <div key={m.id} data-mid={m.id}>
              {newDay && (
                <div className="sticky top-2 z-[1] my-5 flex justify-center">
                  <span className="glass neon-edge rounded-full px-3.5 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted">{formatDay(m.createdAt)}</span>
                </div>
              )}
              <MessageItem msg={m} mine={m.senderId === me.id} groupStart={groupStart} author={m.senderId === me.id ? me : friend} seen={seen} highlight={highlight === m.id} />
            </div>
          ))}
        </div>
        <AnimatePresence>
          {hasNewer && (
            <motion.button
              initial={{ opacity: 0, y: 12, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.9 }}
              onClick={() => void jumpToPresent(friendId)}
              className="btn-neon absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold"
            >
              <ArrowDown className="h-4 w-4" /> Jump to latest
            </motion.button>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {shielded && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-bg/60 text-sm text-muted"
            >
              <EyeOff className="h-6 w-6" /> Hidden for privacy
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <Composer friendId={friend.id} friendName={friend.displayName} />
      <AnimatePresence>{plannerOpen && <PlannerPanel key="planner" friend={friend} onClose={() => setPlannerOpen(false)} />}</AnimatePresence>
    </div>
    <AnimatePresence initial={false}>
      {panel && <FriendPanel key="panel" friend={friend} onWatch={() => !inPartyHere && setPartyModal(true)} />}
    </AnimatePresence>
    </div>
  );
}

function HeaderBtn({ children, label, onClick, disabled, active }: { children: ReactNode; label: string; onClick(): void; disabled?: boolean; active?: boolean }) {
  return (
    <motion.button
      whileTap={{ scale: 0.88 }}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        'flex h-11 w-11 items-center justify-center rounded-xl transition-colors disabled:opacity-40 sm:h-9 sm:w-9 sm:rounded-lg',
        active ? 'bg-accent/15 text-accent shadow-[0_0_18px_-4px_rgb(111_180_255/0.8)]' : 'text-text/80 enabled:hover:bg-accent/10 enabled:hover:text-accent enabled:hover:shadow-[0_0_18px_-6px_rgb(111_180_255/0.9)]',
      )}
    >
      {children}
    </motion.button>
  );
}

type MenuItem = { icon: typeof Phone; label: string; onClick(): void; hint?: string };

/** Phones: the less-used header actions live behind a ⋮ menu so the header never overflows. */
function MoreMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  return (
    <div ref={ref} className="relative sm:hidden">
      <HeaderBtn label="More" active={open} onClick={() => setOpen((v) => !v)}>
        <MoreVertical className="h-5 w-5" />
      </HeaderBtn>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -4 }}
            transition={{ duration: 0.15 }}
            style={{ transformOrigin: 'top right' }}
            className="glass-strong neon-edge absolute right-0 top-12 z-40 w-60 rounded-2xl p-1.5 shadow-[0_20px_50px_-12px_rgb(0_0_0/0.9)]"
          >
            {items.map(({ icon: Icon, label, onClick, hint }) => (
              <button
                key={label}
                onClick={() => {
                  setOpen(false);
                  onClick();
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] font-semibold transition-colors active:bg-white/[0.06]"
              >
                <Icon className="h-5 w-5 text-accent" />
                <span className="min-w-0 flex-1">
                  {label}
                  {hint && <span className="block truncate text-xs font-normal text-muted">{hint}</span>}
                </span>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ChatIntro({ name, user }: { name: string; user: Parameters<typeof Avatar>[0]['user'] }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20, rotateX: 20 }}
      animate={{ opacity: 1, y: 0, rotateX: 0 }}
      transition={{ duration: 0.8, ease: [0.23, 1, 0.32, 1] }}
      style={{ transformPerspective: 900 }}
      className="px-4 pb-6 pt-10 sm:px-6"
    >
      <Tilt max={8} className="max-w-md rounded-3xl">
        <div className="glass neon-edge rounded-3xl p-6">
          <span className="neon-spin float-y inline-block rounded-full p-[3px]">
            <Avatar user={user} size={80} />
          </span>
          <h2 className="mt-4 text-2xl font-extrabold tracking-[-0.01em]">{name}</h2>
          <p className="mt-1 text-base text-muted">This is the start of your conversation with {name}.</p>
          <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-online/10 px-3 py-1.5 text-sm font-semibold text-online shadow-[0_0_20px_-6px_var(--color-online)]">
            <Lock className="h-4 w-4" /> Messages and photos are end-to-end encrypted
          </p>
        </div>
      </Tilt>
    </motion.div>
  );
}

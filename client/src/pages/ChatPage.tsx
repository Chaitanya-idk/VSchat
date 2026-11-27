import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, EyeOff, Loader2, Lock, PanelRight, Phone, Popcorn, Video } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Composer } from '../components/chat/Composer';
import { MessageItem } from '../components/chat/MessageItem';
import { FriendPanel } from '../components/chat/FriendPanel';
import { StartPartyModal, WatchPartyPanel } from '../components/party/WatchParty';
import { TypingDots } from '../components/layout/Sidebar';
import { useProfileModal } from '../components/profile/ProfileModal';
import { Avatar } from '../components/ui/Avatar';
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
  const { load, loadOlder, setActive } = useChat();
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
    return () => setActive(null);
  }, [friendId, hasFriend, load, setActive]);

  // ── Scroll management ────────────────────────────────────────────
  const scroller = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const prevFirst = useRef<string | undefined>(undefined);
  const prevHeight = useRef(0);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const first = messages[0]?.id;
    if (prevFirst.current && first !== prevFirst.current && prevHeight.current) {
      // Older messages were prepended: keep the viewport anchored.
      el.scrollTop += el.scrollHeight - prevHeight.current;
    } else if (nearBottom.current || messages.at(-1)?.senderId === me.id) {
      el.scrollTop = el.scrollHeight;
    }
    prevFirst.current = first;
    prevHeight.current = el.scrollHeight;
  }, [messages, me.id]);

  useEffect(() => {
    nearBottom.current = true;
    prevFirst.current = undefined;
  }, [friendId]);

  useEffect(() => {
    if (typing && nearBottom.current) scroller.current?.scrollTo({ top: 1e9, behavior: 'smooth' });
  }, [typing]);

  const onScroll = () => {
    const el = scroller.current!;
    nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    prevHeight.current = el.scrollHeight;
    if (el.scrollTop < 200 && conv?.hasMore && !conv.loading) void loadOlder(friendId);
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
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="z-10 flex h-16 shrink-0 items-center gap-2 border-b border-line bg-panel px-2 sm:gap-3 sm:px-4">
        <Link to="/app" className="rounded-lg p-2 text-muted hover:bg-elevated md:hidden" aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <button onClick={() => openProfile(friend.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1.5 text-left transition-colors hover:bg-elevated/60">
          <Avatar user={friend} size={42} status={friend.status} ring="var(--color-panel)" />
          <div className="min-w-0">
            <p className="truncate text-base font-bold leading-tight">{friend.displayName}</p>
            <div className="mt-0.5 h-5 text-sm text-muted">{typing ? <TypingDots /> : <p className="truncate">{subtitle}</p>}</div>
          </div>
        </button>
        <div className="flex items-center gap-1 rounded-xl border border-line bg-bg p-1">
          <HeaderBtn label="Voice call" disabled={!callIdle} onClick={() => void startCall(friend.id, false)}>
            <Phone className="h-[18px] w-[18px]" />
          </HeaderBtn>
          <HeaderBtn label="Video call" disabled={!callIdle} onClick={() => void startCall(friend.id, true)}>
            <Video className="h-5 w-5" />
          </HeaderBtn>
          <HeaderBtn label={inPartyHere ? 'Watch party is on' : 'Start a watch party'} active={inPartyHere} onClick={() => !inPartyHere && setPartyModal(true)}>
            <Popcorn className="h-[18px] w-[18px]" />
          </HeaderBtn>
        </div>
        <span className="hidden xl:block">
          <HeaderBtn label={panel ? 'Hide profile' : 'Show profile'} active={panel} onClick={togglePanel}>
            <PanelRight className="h-5 w-5" />
          </HeaderBtn>
        </span>
      </header>

      <WatchPartyPanel friendId={friend.id} />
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
          {!conv?.loaded && (
            <div className="space-y-3 px-5 pt-6">
              {[60, 40, 75, 30].map((w, i) => (
                <div key={i} className={cn('flex', i % 2 === 1 && 'justify-end')}>
                  <div className="h-10 animate-pulse rounded-2xl bg-panel" style={{ width: `${w}%` }} />
                </div>
              ))}
            </div>
          )}
          {rows.map(({ m, newDay, groupStart, seen }) => (
            <div key={m.id}>
              {newDay && (
                <div className="sticky top-2 z-[1] my-5 flex justify-center">
                  <span className="rounded-full border border-line bg-panel px-3 py-1 text-xs font-bold text-muted">{formatDay(m.createdAt)}</span>
                </div>
              )}
              <MessageItem msg={m} mine={m.senderId === me.id} groupStart={groupStart} author={m.senderId === me.id ? me : friend} seen={seen} />
            </div>
          ))}
        </div>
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
        'flex h-9 w-9 items-center justify-center rounded-lg transition-colors disabled:opacity-40',
        active ? 'bg-accent/15 text-accent' : 'text-text/80 enabled:hover:bg-elevated enabled:hover:text-text',
      )}
    >
      {children}
    </motion.button>
  );
}

function ChatIntro({ name, user }: { name: string; user: Parameters<typeof Avatar>[0]['user'] }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="px-4 pb-6 pt-10 sm:px-6">
      <Avatar user={user} size={80} />
      <h2 className="mt-4 text-2xl font-extrabold tracking-[-0.01em]">{name}</h2>
      <p className="mt-1 text-base text-muted">This is the start of your conversation with {name}.</p>
      <p className="mt-3 inline-flex items-center gap-2 text-sm text-online">
        <Lock className="h-4 w-4" /> Messages and photos are end-to-end encrypted
      </p>
    </motion.div>
  );
}

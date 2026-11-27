import { AnimatePresence, motion } from 'framer-motion';
import { Search, Settings, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { NavLink, useParams } from 'react-router-dom';
import { useConversations, useFriends } from '../../hooks/useData';
import { activityVerb, cn, formatShort } from '../../lib/format';
import type { Payload, PublicUser, WireMessage } from '../../lib/types';
import { useAuth } from '../../store/auth';
import { decryptWire, useChat } from '../../store/chat';
import { Avatar } from '../ui/Avatar';
import { StatusMenu } from '../settings/StatusMenu';
import { callLabel } from '../chat/CallLog';

export function Sidebar({ onOpenSettings }: { onOpenSettings(): void }) {
  const { data: friendsData } = useFriends();
  const { data: convs } = useConversations();
  const [q, setQ] = useState('');

  const rows = useMemo(() => {
    const friends = friendsData?.friends ?? [];
    const last = new Map((convs ?? []).map((c) => [c.friendId, c.lastMessage]));
    return friends
      .filter((f) => !q || `${f.displayName} ${f.username}`.toLowerCase().includes(q.toLowerCase()))
      .map((f) => ({ friend: f, last: last.get(f.id) }))
      .sort((a, b) => (b.last?.createdAt ?? '').localeCompare(a.last?.createdAt ?? ''));
  }, [friendsData, convs, q]);

  const pending = friendsData?.incoming.length ?? 0;

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex h-16 shrink-0 items-center gap-3 bg-accent px-4 text-on-accent">
        <img src="/favicon.svg" alt="" className="h-9 w-9" />
        <span className="text-xl font-extrabold tracking-tight">VSChat</span>
      </div>
      <div className="flex items-center gap-2 border-b border-line px-3 py-3">
        <div className="flex h-10 flex-1 items-center gap-2 rounded-lg border border-line bg-bg px-3 text-sm transition-colors focus-within:border-accent">
          <Search className="h-4 w-4 text-muted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find a conversation"
            className="w-full bg-transparent outline-none placeholder:text-muted"
          />
        </div>
      </div>

      <nav className="space-y-0.5 px-2 pt-2">
        <NavLink
          to="/app/friends"
          className={({ isActive }) =>
            cn(
              'flex items-center gap-3 rounded-lg px-3 py-2.5 font-semibold transition-colors',
              isActive ? 'bg-elevated text-text' : 'text-muted hover:bg-elevated/60 hover:text-text',
            )
          }
        >
          <Users className="h-5 w-5" />
          <span className="flex-1">Friends</span>
          <AnimatePresence>
            {pending > 0 && (
              <motion.span
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0 }}
                className="tabular min-w-5 rounded-full bg-dnd px-1.5 text-center text-xs font-bold leading-5 text-white"
              >
                {pending}
              </motion.span>
            )}
          </AnimatePresence>
        </NavLink>
      </nav>

      <p className="px-5 pb-1.5 pt-5 text-xs font-bold text-muted">Direct messages</p>
      <div className="scroll-thin flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
        {rows.length === 0 && (
          <div className="px-3 py-8 text-center text-sm text-muted">
            {q ? 'No matches.' : 'Add friends by username to start chatting.'}
          </div>
        )}
        <motion.div layout className="space-y-0.5">
          {rows.map(({ friend, last }) => (
            <motion.div key={friend.id} layout transition={{ type: 'spring', stiffness: 500, damping: 40 }}>
              <DmRow friend={friend} last={last} />
            </motion.div>
          ))}
        </motion.div>
      </div>

      <UserPanel onOpenSettings={onOpenSettings} />
    </div>
  );
}

/** Presence phrased like a night service board. */
const serviceStatus: Record<PublicUser['status'], string> = {
  ONLINE: 'Running now',
  IDLE: 'Idle',
  DND: 'Do not disturb',
  OFFLINE: 'Not running',
};

function usePreview(last: WireMessage | undefined) {
  const [text, setText] = useState('');
  const me = useAuth((s) => s.me);
  useEffect(() => {
    let live = true;
    if (!last) return setText('');
    if (last.deletedAt) return setText('Message deleted');
    if (last.type === 'VIEW_ONCE') return setText(last.viewedAt ? 'Opened view-once photo' : 'View-once photo');
    if (last.type === 'IMAGE') return setText('Photo');
    if (last.type === 'CALL') {
      void decryptWire(last).then((m) => {
        const p = m.payload;
        if (live && p?.t === 'call') setText(callLabel(p, last.senderId === me?.id));
      });
      return () => {
        live = false;
      };
    }
    void decryptWire(last).then((m) => {
      const p = m.payload as Payload | null;
      if (live) setText(p?.t === 'text' ? p.text : '');
    });
    return () => {
      live = false;
    };
  }, [last]);
  return last && last.senderId === me?.id && text && last.type !== 'CALL' ? `You: ${text}` : text;
}

function DmRow({ friend, last }: { friend: PublicUser; last?: WireMessage }) {
  const { friendId } = useParams();
  const unread = useChat((s) => s.unread[friend.id] ?? 0);
  const typing = useChat((s) => !!s.typing[friend.id]);
  const preview = usePreview(last);
  const active = friendId === friend.id;

  const sub = typing
    ? null
    : friend.activityName
      ? `${activityVerb[friend.activityType ?? 'CUSTOM']} ${friend.activityName}`.trim()
      : preview || friend.customStatus || serviceStatus[friend.status];

  return (
    <NavLink
      to={`/app/dm/${friend.id}`}
      className={cn(
        'group flex items-center gap-3 rounded-xl px-2.5 py-2.5 transition-colors',
        active ? 'bg-elevated' : 'hover:bg-elevated/60',
      )}
    >
      <Avatar user={friend} size={44} status={friend.status} ring={active ? 'var(--color-elevated)' : 'var(--color-panel)'} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <p className={cn('truncate', unread ? 'font-bold text-text' : 'font-semibold text-text/90')}>{friend.displayName}</p>
          {last && <span className="tabular ml-auto shrink-0 text-xs text-muted">{formatShort(last.createdAt)}</span>}
        </div>
        <div className="flex items-center gap-2">
          {typing ? (
            <TypingDots />
          ) : (
            <p className={cn('truncate text-sm leading-5', unread ? 'font-semibold text-text' : friend.status === 'OFFLINE' && !preview ? 'text-muted/70' : 'text-muted')}>
              {friend.statusEmoji && !friend.activityName && !preview ? `${friend.statusEmoji} ` : ''}
              {sub}
            </p>
          )}
          {unread > 0 && (
            <motion.span
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              className="tabular ml-auto min-w-5 shrink-0 rounded-full bg-accent px-1.5 text-center text-xs font-bold leading-5 text-on-accent"
            >
              {unread > 99 ? '99+' : unread}
            </motion.span>
          )}
        </div>
      </div>
    </NavLink>
  );
}

export function TypingDots() {
  return (
    <span className="flex items-center gap-1 py-1 text-xs font-semibold text-accent">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="h-1.5 w-1.5 rounded-full bg-current"
          animate={{ y: [0, -3, 0], opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }}
        />
      ))}
      <span className="ml-1">typing</span>
    </span>
  );
}

function UserPanel({ onOpenSettings }: { onOpenSettings(): void }) {
  const me = useAuth((s) => s.me)!;
  const [menu, setMenu] = useState(false);
  return (
    <div className="relative border-t border-line bg-bg p-2">
      <StatusMenu open={menu} onClose={() => setMenu(false)} />
      <div className="flex items-center gap-2">
        <button
          onClick={() => setMenu((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-elevated"
        >
          <Avatar user={me} size={40} status={me.presence} ring="var(--color-bg)" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{me.displayName}</p>
            <p className="truncate text-xs text-muted">
              {me.activityName
                ? `${activityVerb[me.activityType ?? 'CUSTOM']} ${me.activityName}`
                : me.customStatus || `@${me.username}`}
            </p>
          </div>
        </button>
        <button
          onClick={onOpenSettings}
          aria-label="Settings"
          className="rounded-lg p-2 text-muted transition-colors hover:bg-elevated hover:text-text"
        >
          <Settings className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}

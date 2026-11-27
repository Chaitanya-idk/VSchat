import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Check, Loader2, MessageCircle, UserPlus, Users, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Avatar } from '../components/ui/Avatar';
import { useProfileModal } from '../components/profile/ProfileModal';
import { useFriends } from '../hooks/useData';
import { api, ApiError } from '../lib/api';
import { activityVerb, cn, statusLabel } from '../lib/format';
import { queryClient } from '../lib/queryClient';
import type { FriendRequest, PublicUser } from '../lib/types';
import { toast } from '../store/toast';

type Tab = 'online' | 'all' | 'pending' | 'add';

export function FriendsPage() {
  const { data, isLoading } = useFriends();
  const [tab, setTab] = useState<Tab>('online');
  const friends = data?.friends ?? [];
  const online = friends.filter((f) => f.status !== 'OFFLINE');
  const pendingCount = (data?.incoming.length ?? 0) + (data?.outgoing.length ?? 0);

  const tabs: [Tab, string, number?][] = [
    ['online', 'Online', online.length],
    ['all', 'All', friends.length],
    ['pending', 'Pending', data?.incoming.length],
    ['add', 'Add friend'],
  ];

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line bg-panel px-3 sm:px-5">
        <Link to="/app" className="rounded-lg p-1.5 text-muted hover:bg-elevated md:hidden" aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <Users className="h-5 w-5 text-muted" />
        <h1 className="text-base font-bold">Friends</h1>
        <div className="scroll-thin -mx-1 ml-2 flex gap-1 overflow-x-auto px-1">
          {tabs.map(([id, label, count]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={cn(
                'relative shrink-0 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors',
                id === 'add'
                  ? tab === id
                    ? 'text-accent'
                    : 'bg-accent font-semibold text-on-accent hover:bg-accent-strong'
                  : tab === id
                    ? 'text-text'
                    : 'text-muted hover:text-text',
              )}
            >
              {tab === id && <motion.span layoutId="friends-tab" className="absolute inset-0 rounded-md bg-elevated" />}
              <span className="relative flex items-center gap-1.5">
                {label}
                {id === 'pending' && !!count && (
                  <span className="tabular rounded-full bg-dnd px-1.5 text-xs font-bold leading-4 text-white">{count}</span>
                )}
              </span>
            </button>
          ))}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
      <div className="scroll-thin min-w-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6">
        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
          >
            {tab === 'add' && <AddFriend />}
            {tab === 'pending' && <Pending incoming={data?.incoming ?? []} outgoing={data?.outgoing ?? []} total={pendingCount} />}
            {(tab === 'online' || tab === 'all') && (
              <FriendList
                list={tab === 'online' ? online : friends}
                loading={isLoading}
                title={`${tab === 'online' ? 'Online' : 'All friends'} — ${(tab === 'online' ? online : friends).length}`}
                empty={tab === 'online' ? 'No one is around right now.' : "You haven't added anyone yet."}
                onAdd={() => setTab('add')}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </div>
      <ActiveNow friends={online} />
      </div>
    </div>
  );
}

/** Right column on wide screens: who is doing what right now. */
function ActiveNow({ friends }: { friends: PublicUser[] }) {
  const navigate = useNavigate();
  const busy = friends.filter((f) => f.activityName || f.customStatus);
  return (
    <aside className="scroll-thin hidden w-[340px] shrink-0 overflow-y-auto border-l border-line px-5 py-5 xl:block">
      <h2 className="text-lg font-extrabold">Active now</h2>
      {busy.length === 0 ? (
        <div className="mt-6 text-center">
          <p className="font-semibold">It's quiet for now…</p>
          <p className="mt-1 text-sm leading-relaxed text-muted">When a friend starts an activity, like playing a game or watching something, it shows up here.</p>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {busy.map((f, i) => (
            <motion.li
              key={f.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04, duration: 0.25, ease: [0.23, 1, 0.32, 1] }}
            >
              <button
                onClick={() => navigate(`/app/dm/${f.id}`)}
                className="w-full rounded-xl border border-line bg-panel p-3.5 text-left transition-colors hover:border-accent/60"
              >
                <div className="flex items-center gap-3">
                  <Avatar user={f} size={40} status={f.status} ring="var(--color-panel)" />
                  <div className="min-w-0">
                    <p className="truncate font-bold">{f.displayName}</p>
                    <p className="truncate text-sm text-muted">
                      {f.activityName ? `${activityVerb[f.activityType ?? 'CUSTOM']} ${f.activityName}`.trim() : `${f.statusEmoji} ${f.customStatus}`.trim()}
                    </p>
                  </div>
                </div>
              </button>
            </motion.li>
          ))}
        </ul>
      )}
    </aside>
  );
}

function Section({ title }: { title: string }) {
  return <p className="mb-2 px-3 text-xs font-bold text-muted">{title}</p>;
}

function FriendList({
  list,
  title,
  empty,
  loading,
  onAdd,
}: {
  list: PublicUser[];
  title: string;
  empty: string;
  loading: boolean;
  onAdd(): void;
}) {
  const navigate = useNavigate();
  const openProfile = useProfileModal((s) => s.open);
  if (loading && !list.length)
    return (
      <div className="space-y-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-14 animate-pulse rounded-lg bg-panel" />
        ))}
      </div>
    );
  if (!list.length) return <Empty text={empty} action={<button onClick={onAdd} className="mt-5 rounded-lg bg-accent px-4 py-2 text-sm font-bold text-on-accent transition-colors hover:bg-accent-strong">Add a friend</button>} />;
  return (
    <>
      <Section title={title} />
      <ul className="space-y-1">
        {list.map((f, i) => (
          <motion.li
            key={f.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: Math.min(i * 0.03, 0.3) }}
            className="group flex cursor-pointer items-center gap-3 rounded-lg border-b border-line/60 px-3 py-2.5 transition-colors last:border-b-0 hover:bg-panel"
            onClick={() => openProfile(f.id)}
          >
            <Avatar user={f} size={42} status={f.status} ring="var(--color-bg)" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">
                {f.displayName} <span className="text-sm font-normal text-muted opacity-0 transition group-hover:opacity-100">@{f.username}</span>
              </p>
              <p className="truncate text-xs text-muted">
                {f.activityName
                  ? `${activityVerb[f.activityType ?? 'CUSTOM']} ${f.activityName}`
                  : f.customStatus
                    ? `${f.statusEmoji} ${f.customStatus}`
                    : statusLabel[f.status]}
              </p>
            </div>
            <button
              onClick={(e) => {
                e.stopPropagation();
                navigate(`/app/dm/${f.id}`);
              }}
              aria-label="Message"
              className="rounded-full bg-panel-2 p-2.5 text-muted transition hover:text-text group-hover:bg-elevated"
            >
              <MessageCircle className="h-4 w-4" />
            </button>
          </motion.li>
        ))}
      </ul>
    </>
  );
}

function Pending({ incoming, outgoing, total }: { incoming: FriendRequest[]; outgoing: FriendRequest[]; total: number }) {
  const [busy, setBusy] = useState<string | null>(null);
  async function act(id: string, kind: 'accept' | 'decline') {
    setBusy(id);
    try {
      if (kind === 'accept') await api(`/api/friends/requests/${id}/accept`, { method: 'POST' });
      else await api(`/api/friends/requests/${id}`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['friends'] });
    } catch (e) {
      toast({ title: (e as Error).message, tone: 'error' });
    } finally {
      setBusy(null);
    }
  }
  if (!total) return <Empty text="No pending friend requests." />;
  const row = (r: FriendRequest, incomingReq: boolean) => (
    <motion.li
      key={r.id}
      layout
      initial={{ opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 30 }}
      className="flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-panel"
    >
      <Avatar user={r.user} size={42} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{r.user.displayName}</p>
        <p className="truncate text-xs text-muted">
          {incomingReq ? 'Incoming friend request' : 'Outgoing friend request'} · @{r.user.username}
        </p>
      </div>
      {busy === r.id ? (
        <Loader2 className="h-5 w-5 animate-spin text-muted" />
      ) : (
        <div className="flex gap-2">
          {incomingReq && (
            <button onClick={() => act(r.id, 'accept')} aria-label="Accept" className="rounded-full bg-panel-2 p-2.5 text-online transition hover:bg-online hover:text-white">
              <Check className="h-4 w-4" />
            </button>
          )}
          <button onClick={() => act(r.id, 'decline')} aria-label={incomingReq ? 'Decline' : 'Cancel'} className="rounded-full bg-panel-2 p-2.5 text-dnd transition hover:bg-dnd hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </motion.li>
  );
  return (
    <div className="space-y-6">
      {incoming.length > 0 && (
        <div>
          <Section title={`Incoming — ${incoming.length}`} />
          <ul className="space-y-1">
            <AnimatePresence>{incoming.map((r) => row(r, true))}</AnimatePresence>
          </ul>
        </div>
      )}
      {outgoing.length > 0 && (
        <div>
          <Section title={`Sent — ${outgoing.length}`} />
          <ul className="space-y-1">
            <AnimatePresence>{outgoing.map((r) => row(r, false))}</AnimatePresence>
          </ul>
        </div>
      )}
    </div>
  );
}

function AddFriend() {
  const [username, setUsername] = useState('');
  const [state, setState] = useState<{ tone: 'ok' | 'err'; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim()) return;
    setBusy(true);
    setState(null);
    try {
      const r = await api<{ status: string }>('/api/friends/requests', { method: 'POST', body: { username } });
      setState({
        tone: 'ok',
        msg: r.status === 'accepted' ? `You and @${username} are now friends!` : `Friend request sent to @${username}.`,
      });
      setUsername('');
      await queryClient.invalidateQueries({ queryKey: ['friends'] });
    } catch (err) {
      setState({ tone: 'err', msg: err instanceof ApiError ? err.message : 'Something went wrong' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-2xl">
      <h2 className="text-lg font-bold">Add friend</h2>
      <p className="mt-1 text-sm text-muted">You can add friends with their VSChat username.</p>
      <form
        onSubmit={submit}
        className={cn(
          'mt-4 flex items-center gap-2 rounded-2xl border bg-bg/60 p-2 pl-4 transition focus-within:ring-4',
          state?.tone === 'err'
            ? 'border-dnd focus-within:ring-dnd/15'
            : state?.tone === 'ok'
              ? 'border-online focus-within:ring-online/15'
              : 'border-line focus-within:border-accent focus-within:ring-accent/15',
        )}
      >
        <span className="text-muted">@</span>
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))}
          placeholder="username"
          autoCapitalize="none"
          autoCorrect="off"
          className="h-10 min-w-0 flex-1 bg-transparent outline-none"
        />
        <motion.button
          whileTap={{ scale: 0.96 }}
          disabled={!username || busy}
          className="flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-on-accent transition disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
          <span className="hidden sm:inline">Send request</span>
        </motion.button>
      </form>
      <AnimatePresence>
        {state && (
          <motion.p
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className={cn('mt-2 text-sm', state.tone === 'ok' ? 'text-online' : 'text-dnd')}
          >
            {state.msg}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

function Empty({ text, action }: { text: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      {/* Two stations with no line between them yet. */}
      <svg viewBox="0 0 120 32" className="h-8 w-[120px]" aria-hidden>
        <path d="M18 16h84" stroke="var(--color-line)" strokeWidth="6" strokeLinecap="round" strokeDasharray="2 12" />
        <circle cx="16" cy="16" r="9" fill="var(--color-bg)" stroke="var(--color-accent)" strokeWidth="5" />
        <circle cx="104" cy="16" r="9" fill="var(--color-bg)" stroke="var(--color-muted)" strokeWidth="5" />
      </svg>
      <p className="mt-5 max-w-xs text-base text-muted">{text}</p>
      {action}
    </div>
  );
}

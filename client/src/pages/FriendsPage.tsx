import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Check, Loader2, MessageCircle, UserPlus, Users, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Avatar } from '../components/ui/Avatar';
import { Tilt } from '../components/fx/Tilt';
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
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => (params.get('tab') === 'add' ? 'add' : 'online'));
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
      <header className="glass relative z-10 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 sm:h-16 sm:flex-nowrap sm:px-5 sm:py-0">
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-accent/50 to-transparent" />
        <Link to="/app" className="-ml-1 grid h-11 w-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-elevated md:hidden" aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <Users className="h-5 w-5 text-accent drop-shadow-[0_0_8px_rgb(111_180_255/0.8)]" />
        <h1 className="text-base font-bold">Friends</h1>
        <div className="no-scrollbar order-last grid w-full grid-cols-4 gap-1 sm:order-none sm:ml-2 sm:flex sm:w-auto sm:overflow-x-auto">
          {tabs.map(([id, label, count]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={cn(
                'relative shrink-0 rounded-md px-2 py-2.5 text-sm font-semibold transition-colors sm:px-3 sm:py-1.5',
                id === 'add'
                  ? tab === id
                    ? 'text-accent'
                    : 'btn-neon font-semibold'
                  : tab === id
                    ? 'text-text'
                    : 'text-muted hover:text-text',
              )}
            >
              {tab === id && <motion.span layoutId="friends-tab" className="absolute inset-0 rounded-md bg-accent/12 shadow-[inset_0_0_0_1px_rgb(111_180_255/0.35),0_0_18px_-6px_rgb(111_180_255/0.9)]" />}
              <span className="relative flex items-center justify-center gap-1.5 whitespace-nowrap">
                {id === 'add' ? (
                  <>
                    <UserPlus className="h-4 w-4 sm:hidden" />
                    <span className="sm:hidden">Add</span>
                    <span className="hidden sm:inline">{label}</span>
                  </>
                ) : (
                  label
                )}
                {id === 'pending' && !!count && (
                  <span className="tabular rounded-full bg-dnd px-1.5 text-xs font-bold leading-4 text-white shadow-[0_0_10px_var(--color-dnd)]">{count}</span>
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
    <aside className="glass scroll-thin hidden w-[340px] shrink-0 overflow-y-auto border-l border-white/[0.06] px-5 py-5 xl:block">
      <h2 className="text-lg font-extrabold"><span className="text-neon">Active now</span></h2>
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
              <Tilt max={9} className="rounded-2xl">
              <button
                onClick={() => navigate(`/app/dm/${f.id}`)}
                className="neon-edge w-full rounded-2xl bg-panel-2/70 p-3.5 text-left transition-shadow hover:shadow-[0_0_30px_-8px_rgb(111_180_255/0.7)]"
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
              </Tilt>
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
          <div key={i} className="h-14 animate-pulse rounded-xl bg-accent/10" />
        ))}
      </div>
    );
  if (!list.length) return <Empty text={empty} action={<button onClick={onAdd} className="btn-neon mt-6 rounded-xl px-5 py-2.5 text-sm font-bold">Add a friend</button>} />;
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
            className="group flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 transition-all duration-200 hover:translate-x-1 hover:bg-white/[0.04] hover:shadow-[inset_0_0_0_1px_rgb(111_180_255/0.15)]"
            onClick={() => openProfile(f.id)}
          >
            <Avatar user={f} size={42} status={f.status} ring="var(--color-panel)" />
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
              className="rounded-full bg-panel-2 p-2.5 text-muted transition group-hover:bg-accent/15 group-hover:text-accent group-hover:shadow-[0_0_16px_-4px_rgb(111_180_255/0.9)]"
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
      className="flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-white/[0.04]"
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
      <h2 className="text-2xl font-extrabold tracking-tight"><span className="text-neon">Add friend</span></h2>
      <p className="mt-1 text-sm text-muted">You can add friends with their VSChat username.</p>
      <form
        onSubmit={submit}
        className={cn(
          'glass mt-4 flex items-center gap-2 rounded-2xl border p-2 pl-4 transition focus-within:ring-4 focus-within:shadow-[0_0_40px_-10px_rgb(111_180_255/0.7)]',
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
          className="btn-neon flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-50"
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
      {/* Two glowing stations with no line between them yet. */}
      <div className="float-y relative flex h-24 w-56 items-center justify-between" style={{ perspective: 600 }}>
        <span className="orb h-14 w-14" />
        <span className="absolute inset-x-14 top-1/2 h-[3px] -translate-y-1/2 bg-[repeating-linear-gradient(90deg,rgb(111_180_255/0.8)_0_6px,transparent_6px_16px)] shadow-[0_0_12px_rgb(111_180_255/0.6)]" />
        <span className="h-14 w-14 rounded-full border-2 border-dashed border-violet/60 shadow-[0_0_24px_-4px_var(--color-violet)]" />
      </div>
      <p className="mt-5 max-w-xs text-base text-muted">{text}</p>
      {action}
    </div>
  );
}

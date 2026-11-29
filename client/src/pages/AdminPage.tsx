import { motion } from 'framer-motion';
import { Activity, KeyRound, Loader2, Lock, LogOut, MessagesSquare, RefreshCw, Search, ShieldCheck, Users, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Backdrop } from '../components/fx/Backdrop';
import { API_URL } from '../lib/api';
import { cn } from '../lib/format';

/**
 * Admin panel (/admin). Separate login from the app (username + password set in
 * server/.env). Read-only and metadata only: messages are end-to-end encrypted,
 * so their content is never available to the server or to this page.
 */

const TOKEN_KEY = 'vschat-admin-token';
const readToken = () => {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
};
const writeToken = (t: string | null) => {
  try {
    if (t) sessionStorage.setItem(TOKEN_KEY, t);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable: token lives in memory only */
  }
};

class AuthError extends Error {}

async function adminApi<T>(path: string, token: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { headers: { authorization: `Bearer ${token}` } });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new AuthError(data.error ?? 'Signed out');
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

// ── Types (mirror server/src/routes/admin.ts) ────────────────────────
type Overview = {
  totals: Record<'users' | 'messages' | 'media' | 'unread' | 'friendships' | 'pending' | 'tasks' | 'stars' | 'sessions' | 'newUsers7d' | 'messages24h', number>;
  byType: Record<string, number>;
  byRetention: Record<string, number>;
};
type AdminUser = {
  id: string;
  username: string;
  displayName: string;
  email: string;
  avatarUrl: string | null;
  presence: string;
  customStatus: string;
  createdAt: string;
  updatedAt: string;
  google: boolean;
  recoveryKey: boolean;
  sent: number;
  received: number;
  friends: number;
  sessions: number;
  lastSignIn: string | null;
};
type Person = { id: string; username: string; displayName?: string };
type Chat = { conversationId: string; people: Person[]; messages: number; first: string; last: string; retention: string; tasks: number };
type AdminMessage = {
  id: string;
  type: string;
  createdAt: string;
  readAt: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  viewedAt: string | null;
  retention: string;
  expiresAt: string | null;
  sender: Person;
  recipient: Person;
  hasMedia: boolean;
  encryptedBytes: number;
  stars: number;
};
type Session = { id: string; userAgent: string; createdAt: string; expiresAt: string; revokedAt: string | null; state: string; user: Person };

const when = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmt = (iso: string | null) => (iso ? when.format(new Date(iso)) : '—');
const RETENTION_LABEL: Record<string, string> = { KEEP: 'Keep', AFTER_SEEN_24H: '24h after seen', DISAPPEARING: 'Disappearing' };

// ── Page ─────────────────────────────────────────────────────────────
export function AdminPage() {
  const [token, setToken] = useState<string | null>(readToken);
  const signOut = useCallback(() => {
    writeToken(null);
    setToken(null);
  }, []);
  return (
    <div className="app-h relative overflow-y-auto">
      <Backdrop />
      <div className="relative z-10">
        {token ? (
          <Dashboard token={token} onSignOut={signOut} />
        ) : (
          <AdminLogin
            onToken={(t) => {
              writeToken(t);
              setToken(t);
            }}
          />
        )}
      </div>
    </div>
  );
}

function AdminLogin({ onToken }: { onToken(t: string): void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`${API_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 404) throw new Error('The admin panel is turned off. Run "npm run admin:set" in server/ first.');
      if (!res.ok) throw new Error(data.error ?? 'Sign-in failed');
      onToken(data.token);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-h flex items-center justify-center px-4">
      <motion.form
        onSubmit={submit}
        initial={{ opacity: 0, y: 16, rotateX: 8 }}
        animate={{ opacity: 1, y: 0, rotateX: 0 }}
        style={{ transformPerspective: 900 }}
        className="glass-strong neon-edge w-full max-w-sm rounded-3xl p-7"
      >
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-accent/15 text-accent shadow-[0_0_30px_rgb(111_180_255/0.35)]">
          <ShieldCheck className="h-7 w-7" />
        </div>
        <h1 className="mt-5 text-center text-2xl font-extrabold">
          VSChat <span className="text-neon">Admin</span>
        </h1>
        <p className="mt-1 text-center text-sm text-muted">Sign in with the admin account from the server settings.</p>
        <label className="mt-6 block text-xs font-bold uppercase tracking-wider text-muted">Username</label>
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoFocus
          className="mt-1.5 w-full rounded-xl border border-line bg-bg/60 px-3.5 py-2.5 outline-none transition focus:border-accent focus:shadow-[0_0_0_3px_rgb(111_180_255/0.2)]"
        />
        <label className="mt-4 block text-xs font-bold uppercase tracking-wider text-muted">Password</label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          className="mt-1.5 w-full rounded-xl border border-line bg-bg/60 px-3.5 py-2.5 outline-none transition focus:border-accent focus:shadow-[0_0_0_3px_rgb(111_180_255/0.2)]"
        />
        {error && <p className="mt-3 text-sm text-dnd">{error}</p>}
        <button disabled={busy || !username || !password} className="btn-neon mt-6 flex w-full items-center justify-center gap-2 rounded-xl py-3 font-bold disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />} Sign in
        </button>
      </motion.form>
    </div>
  );
}

type Tab = 'overview' | 'users' | 'chats' | 'messages' | 'sessions';
type Data = { overview?: Overview; users?: AdminUser[]; chats?: Chat[]; messages?: AdminMessage[]; sessions?: Session[] };

function Dashboard({ token, onSignOut }: { token: string; onSignOut(): void }) {
  const [tab, setTab] = useState<Tab>('overview');
  const [data, setData] = useState<Data>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [userFilter, setUserFilter] = useState<AdminUser | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [o, u, c, m, s] = await Promise.all([
        adminApi<Overview>('/api/admin/overview', token),
        adminApi<{ users: AdminUser[] }>('/api/admin/users', token),
        adminApi<{ chats: Chat[] }>('/api/admin/chats', token),
        adminApi<{ messages: AdminMessage[] }>(`/api/admin/messages?limit=300${userFilter ? `&userId=${encodeURIComponent(userFilter.id)}` : ''}`, token),
        adminApi<{ sessions: Session[] }>('/api/admin/sessions', token),
      ]);
      setData({ overview: o, users: u.users, chats: c.chats, messages: m.messages, sessions: s.sessions });
    } catch (err) {
      if (err instanceof AuthError) return onSignOut();
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, onSignOut, userFilter]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const tabs: [Tab, string, typeof Users][] = [
    ['overview', 'Overview', Activity],
    ['users', 'Users', Users],
    ['chats', 'Chats', MessagesSquare],
    ['messages', 'Messages', Lock],
    ['sessions', 'Sessions', KeyRound],
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-center gap-3">
        <div className="grid h-11 w-11 place-items-center rounded-2xl bg-accent/15 text-accent shadow-[0_0_24px_rgb(111_180_255/0.35)]">
          <ShieldCheck className="h-6 w-6" />
        </div>
        <div className="mr-auto">
          <h1 className="text-2xl font-extrabold leading-tight">
            VSChat <span className="text-neon">Admin</span>
          </h1>
          <p className="text-sm text-muted">Read-only view of accounts and activity.</p>
        </div>
        <button onClick={() => void refresh()} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-muted transition hover:bg-elevated hover:text-text">
          <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} /> Refresh
        </button>
        <button onClick={onSignOut} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-muted transition hover:bg-elevated hover:text-text">
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </header>

      <div className="glass mt-5 flex items-start gap-3 rounded-2xl px-4 py-3 text-sm">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
        <p className="text-muted">
          Messages, photos and planner tasks are <span className="font-semibold text-text">end-to-end encrypted</span>. Only the two people in a chat hold the
          keys, so message content can't be shown here. This panel shows accounts, counts and timestamps.
        </p>
      </div>

      <nav className="no-scrollbar mt-5 flex gap-1 overflow-x-auto">
        {tabs.map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={cn('relative flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition', tab === id ? 'text-text' : 'text-muted hover:text-text')}
          >
            {tab === id && <motion.span layoutId="admin-tab" className="neon-edge absolute inset-0 rounded-xl bg-elevated" />}
            <Icon className="relative h-4 w-4" />
            <span className="relative">{label}</span>
          </button>
        ))}
      </nav>

      {error && <p className="mt-4 rounded-xl bg-dnd/10 px-4 py-3 text-sm text-dnd">{error}</p>}

      <div className="mt-4">
        {!data.overview && loading ? (
          <div className="flex justify-center py-20">
            <Loader2 className="h-7 w-7 animate-spin text-muted" />
          </div>
        ) : tab === 'overview' ? (
          data.overview && <OverviewTab o={data.overview} />
        ) : tab === 'users' ? (
          <UsersTab
            users={data.users ?? []}
            onMessages={(u) => {
              setUserFilter(u);
              setTab('messages');
            }}
          />
        ) : tab === 'chats' ? (
          <ChatsTab chats={data.chats ?? []} />
        ) : tab === 'messages' ? (
          <MessagesTab messages={data.messages ?? []} filter={userFilter} onClearFilter={() => setUserFilter(null)} />
        ) : (
          <SessionsTab sessions={data.sessions ?? []} />
        )}
      </div>
    </div>
  );
}

// ── Tabs ─────────────────────────────────────────────────────────────
function Stat({ label, value, sub, i }: { label: string; value: number; sub?: string; i: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: i * 0.03 }}
      className="glass neon-edge rounded-2xl p-4"
    >
      <p className="text-xs font-bold uppercase tracking-wider text-muted">{label}</p>
      <p className="tabular mt-1 text-3xl font-extrabold text-accent drop-shadow-[0_0_12px_rgb(111_180_255/0.45)]">{value.toLocaleString()}</p>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
    </motion.div>
  );
}

function OverviewTab({ o }: { o: Overview }) {
  const t = o.totals;
  const stats: [string, number, string?][] = [
    ['Users', t.users, `${t.newUsers7d} new this week`],
    ['Messages', t.messages, `${t.messages24h} in the last 24h`],
    ['Unread', t.unread],
    ['Photos & media', t.media],
    ['Friendships', t.friendships, `${t.pending} pending requests`],
    ['Planner tasks', t.tasks],
    ['Stars', t.stars],
    ['Active sessions', t.sessions],
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map(([label, value, sub], i) => (
          <Stat key={label} label={label} value={value} sub={sub} i={i} />
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <Breakdown title="Messages by type" rows={o.byType} />
        <Breakdown
          title="Chats by retention setting"
          rows={Object.fromEntries(Object.entries(o.byRetention).map(([k, v]) => [RETENTION_LABEL[k] ?? k, v]))}
          note="Chats nobody has changed use Keep and aren't counted."
        />
      </div>
    </div>
  );
}

function Breakdown({ title, rows, note }: { title: string; rows: Record<string, number>; note?: string }) {
  const entries = Object.entries(rows).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...entries.map(([, v]) => v));
  return (
    <div className="glass rounded-2xl p-4">
      <p className="font-bold">{title}</p>
      <div className="mt-3 space-y-2.5">
        {!entries.length && <p className="text-sm text-muted">Nothing yet.</p>}
        {entries.map(([k, v]) => (
          <div key={k}>
            <div className="flex justify-between text-sm">
              <span className="capitalize">{k.toLowerCase().replace(/_/g, ' ')}</span>
              <span className="tabular text-muted">{v.toLocaleString()}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.05]">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${(v / max) * 100}%` }}
                className="h-full rounded-full bg-accent shadow-[0_0_10px_rgb(111_180_255/0.7)]"
              />
            </div>
          </div>
        ))}
      </div>
      {note && <p className="mt-3 text-xs text-muted">{note}</p>}
    </div>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange(v: string): void; placeholder: string }) {
  return (
    <div className="relative mb-3 max-w-sm">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-xl border border-line bg-bg/60 py-2.5 pl-9 pr-3 text-sm outline-none transition focus:border-accent"
      />
    </div>
  );
}

function Table({ head, children, empty }: { head: string[]; children: ReactNode; empty: boolean }) {
  return (
    <div className="glass scroll-thin overflow-x-auto rounded-2xl">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead>
          <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
            {head.map((h) => (
              <th key={h} className="whitespace-nowrap px-4 py-3 font-bold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line/60">{children}</tbody>
      </table>
      {empty && <p className="py-10 text-center text-sm text-muted">Nothing to show.</p>}
    </div>
  );
}

const Td = ({ children, className }: { children: ReactNode; className?: string }) => <td className={cn('whitespace-nowrap px-4 py-3', className)}>{children}</td>;

function Pill({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'accent' | 'online' | 'dnd' | 'idle' }) {
  const tones = {
    muted: 'bg-white/[0.06] text-muted',
    accent: 'bg-accent/15 text-accent',
    online: 'bg-online/15 text-online',
    dnd: 'bg-dnd/15 text-dnd',
    idle: 'bg-idle/15 text-idle',
  };
  return <span className={cn('inline-block rounded-full px-2 py-0.5 text-xs font-semibold', tones[tone])}>{children}</span>;
}

function UsersTab({ users, onMessages }: { users: AdminUser[]; onMessages(u: AdminUser): void }) {
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? users.filter((u) => `${u.username} ${u.displayName} ${u.email}`.toLowerCase().includes(s)) : users;
  }, [users, q]);
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Search name, username or email" />
      <Table head={['User', 'Email', 'Joined', 'Last sign-in', 'Friends', 'Sent', 'Received', 'Sessions', 'Status', '']} empty={!shown.length}>
        {shown.map((u) => (
          <tr key={u.id} className="transition hover:bg-white/[0.03]">
            <Td>
              <div className="flex items-center gap-3">
                {u.avatarUrl ? (
                  <img src={u.avatarUrl} alt="" className="h-8 w-8 rounded-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  <div className="grid h-8 w-8 place-items-center rounded-full bg-elevated text-xs font-bold">{u.displayName.slice(0, 1).toUpperCase()}</div>
                )}
                <div>
                  <p className="font-semibold">{u.displayName}</p>
                  <p className="text-xs text-muted">@{u.username}</p>
                </div>
              </div>
            </Td>
            <Td className="text-muted">{u.email}</Td>
            <Td className="tabular text-muted">{fmt(u.createdAt)}</Td>
            <Td className="tabular text-muted">{fmt(u.lastSignIn)}</Td>
            <Td className="tabular">{u.friends}</Td>
            <Td className="tabular">{u.sent}</Td>
            <Td className="tabular">{u.received}</Td>
            <Td className="tabular">{u.sessions}</Td>
            <Td>
              <Pill tone={u.presence === 'ONLINE' ? 'online' : u.presence === 'DND' ? 'dnd' : u.presence === 'IDLE' ? 'idle' : 'muted'}>{u.presence.toLowerCase()}</Pill>
            </Td>
            <Td>
              <button onClick={() => onMessages(u)} className="rounded-lg px-2 py-1 text-xs font-semibold text-accent transition hover:bg-accent/10">
                Messages →
              </button>
            </Td>
          </tr>
        ))}
      </Table>
    </>
  );
}

function ChatsTab({ chats }: { chats: Chat[] }) {
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? chats.filter((c) => c.people.some((p) => `${p.username} ${p.displayName ?? ''}`.toLowerCase().includes(s))) : chats;
  }, [chats, q]);
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Search by person" />
      <Table head={['People', 'Messages', 'Planner tasks', 'Retention', 'First message', 'Last message']} empty={!shown.length}>
        {shown.map((c) => (
          <tr key={c.conversationId} className="transition hover:bg-white/[0.03]">
            <Td className="font-semibold">{c.people.map((p) => `@${p.username}`).join('  ↔  ')}</Td>
            <Td className="tabular">{c.messages}</Td>
            <Td className="tabular">{c.tasks}</Td>
            <Td>
              <Pill tone={c.retention === 'KEEP' ? 'muted' : 'accent'}>{RETENTION_LABEL[c.retention] ?? c.retention}</Pill>
            </Td>
            <Td className="tabular text-muted">{fmt(c.first)}</Td>
            <Td className="tabular text-muted">{fmt(c.last)}</Td>
          </tr>
        ))}
      </Table>
    </>
  );
}

function MessagesTab({ messages, filter, onClearFilter }: { messages: AdminMessage[]; filter: AdminUser | null; onClearFilter(): void }) {
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted">
        <span>Latest {messages.length} messages</span>
        {filter && (
          <button onClick={onClearFilter} className="flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-1 text-xs font-semibold text-accent">
            involving @{filter.username} <X className="h-3 w-3" />
          </button>
        )}
      </div>
      <Table head={['Sent', 'From', 'To', 'Type', 'Content', 'Read', 'Retention', 'Stars', 'State']} empty={!messages.length}>
        {messages.map((m) => (
          <tr key={m.id} className="transition hover:bg-white/[0.03]">
            <Td className="tabular text-muted">{fmt(m.createdAt)}</Td>
            <Td className="font-semibold">@{m.sender.username}</Td>
            <Td className="font-semibold">@{m.recipient.username}</Td>
            <Td>
              <Pill>{m.type.toLowerCase().replace('_', ' ')}</Pill>
            </Td>
            <Td className="text-muted">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-accent" /> Encrypted · {m.encryptedBytes.toLocaleString()} B{m.hasMedia && ' + media'}
              </span>
            </Td>
            <Td className="tabular text-muted">{fmt(m.readAt)}</Td>
            <Td className="text-muted">{RETENTION_LABEL[m.retention] ?? m.retention}</Td>
            <Td className="tabular">{m.stars}</Td>
            <Td>{m.deletedAt ? <Pill tone="dnd">deleted</Pill> : m.editedAt ? <Pill tone="idle">edited</Pill> : <Pill tone="online">live</Pill>}</Td>
          </tr>
        ))}
      </Table>
    </>
  );
}

function SessionsTab({ sessions }: { sessions: Session[] }) {
  return (
    <Table head={['User', 'Device', 'Signed in', 'Expires', 'State']} empty={!sessions.length}>
      {sessions.map((s) => (
        <tr key={s.id} className="transition hover:bg-white/[0.03]">
          <Td className="font-semibold">@{s.user.username}</Td>
          <Td className="max-w-[340px] truncate text-muted" >
            <span title={s.userAgent}>{deviceName(s.userAgent)}</span>
          </Td>
          <Td className="tabular text-muted">{fmt(s.createdAt)}</Td>
          <Td className="tabular text-muted">{fmt(s.revokedAt ?? s.expiresAt)}</Td>
          <Td>
            <Pill tone={s.state === 'active' ? 'online' : s.state === 'revoked' ? 'dnd' : 'muted'}>{s.state}</Pill>
          </Td>
        </tr>
      ))}
    </Table>
  );
}

function deviceName(ua: string) {
  if (!ua) return 'Unknown device';
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return [browser, os].filter(Boolean).join(' on ') || ua.slice(0, 60);
}

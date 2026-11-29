import { AnimatePresence, motion } from 'framer-motion';
import { AlarmClock, Bell, CalendarClock, Check, ChevronDown, ListTodo, Loader2, Lock, Plus, Timer, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { conversationId } from '../../lib/crypto';
import { cn } from '../../lib/format';
import type { PublicUser, Task } from '../../lib/types';
import { useAuth } from '../../store/auth';
import { useTasks, type TaskPatch } from '../../store/tasks';
import { toast } from '../../store/toast';

const EMPTY: Task[] = [];
const dateFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmt = (iso: string) => dateFmt.format(new Date(iso));

/** <input type="datetime-local"> speaks local wall-clock time without a zone. */
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};

const run = (p: Promise<unknown>) => p.catch((e) => toast({ title: 'Planner', body: (e as Error).message, tone: 'error' }));

/** Shared task planner for one chat: both people edit the same list, live. */
export function PlannerPanel({ friend, onClose }: { friend: PublicUser; onClose(): void }) {
  const me = useAuth((s) => s.me)!;
  const convId = conversationId(me.id, friend.id);
  const entry = useTasks((s) => s.byConv[convId]);
  const tasks = entry?.tasks ?? EMPTY;
  const { load, add } = useTasks();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    void run(load(friend.id));
  }, [friend.id, load]);

  const open = useMemo(
    () =>
      tasks
        .filter((t) => !t.done)
        .sort((a, b) => (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999') || a.createdAt.localeCompare(b.createdAt)),
    [tasks],
  );
  const done = useMemo(() => tasks.filter((t) => t.done).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [tasks]);
  const now = useNow(tasks.some((t) => t.timerEndsAt && new Date(t.timerEndsAt).getTime() > Date.now()));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    setBusy(true);
    await run(add(friend.id, t).then(() => setTitle('')));
    setBusy(false);
  }

  return (
    <motion.aside
      initial={{ x: '100%', opacity: 0.4 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: '100%', opacity: 0 }}
      transition={{ type: 'spring', stiffness: 340, damping: 36 }}
      className="glass-strong absolute inset-y-0 right-0 z-30 flex w-full flex-col border-l border-white/[0.07] shadow-[-30px_0_80px_-30px_rgb(0_0_0/0.9)] sm:w-[400px]"
      aria-label="Shared planner"
    >
      <header className="relative flex items-center gap-3 px-4 py-4">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent/15 text-accent shadow-[0_0_20px_-6px_rgb(111_180_255/0.9)]">
          <ListTodo className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-extrabold leading-tight">
            Shared <span className="text-neon">planner</span>
          </h2>
          <p className="flex items-center gap-1 truncate text-xs text-muted">
            <Lock className="h-3 w-3 shrink-0 text-online" /> You and {friend.displayName} can both edit
          </p>
        </div>
        <button onClick={onClose} aria-label="Close planner" className="rounded-full p-2 text-muted transition hover:bg-white/[0.06] hover:text-text">
          <X className="h-5 w-5" />
        </button>
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-accent/50 to-transparent" />
      </header>

      <form onSubmit={submit} className="px-4 pt-4">
        <div className="neon-edge flex items-center gap-2 rounded-2xl bg-bg/60 p-1.5 pl-3.5 transition-shadow focus-within:shadow-[0_0_30px_-8px_rgb(111_180_255/0.7)]">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            placeholder="Add a task, plan or errand…"
            className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
          />
          <button disabled={!title.trim() || busy} aria-label="Add task" className="btn-neon grid h-9 w-9 place-items-center rounded-xl disabled:opacity-40">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          </button>
        </div>
      </form>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-4">
        {!entry?.loaded ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-2xl bg-accent/10" />
            ))}
          </div>
        ) : !tasks.length ? (
          <div className="py-14 text-center">
            <span className="orb float-y mx-auto block h-14 w-14" />
            <p className="mt-5 font-semibold">Nothing planned yet</p>
            <p className="mx-auto mt-1 max-w-[240px] text-sm text-muted">Add tasks you're doing together. Give them reminders, alarms or a timer.</p>
          </div>
        ) : (
          <>
            <ul className="space-y-2">
              <AnimatePresence initial={false}>
                {open.map((t) => (
                  <TaskRow key={t.id} task={t} now={now} friend={friend} open={openId === t.id} onToggle={() => setOpenId((v) => (v === t.id ? null : t.id))} />
                ))}
              </AnimatePresence>
            </ul>
            {done.length > 0 && (
              <div className="mt-5">
                <button onClick={() => setShowDone((v) => !v)} className="flex items-center gap-1.5 px-1 text-xs font-bold uppercase tracking-[0.12em] text-muted hover:text-text">
                  <ChevronDown className={cn('h-4 w-4 transition-transform', !showDone && '-rotate-90')} /> Done · {done.length}
                </button>
                <AnimatePresence initial={false}>
                  {showDone && (
                    <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="mt-2 space-y-2 overflow-hidden">
                      {done.map((t) => (
                        <TaskRow key={t.id} task={t} now={now} friend={friend} open={openId === t.id} onToggle={() => setOpenId((v) => (v === t.id ? null : t.id))} />
                      ))}
                    </motion.ul>
                  )}
                </AnimatePresence>
              </div>
            )}
          </>
        )}
      </div>
    </motion.aside>
  );
}

function TaskRow({ task, now, friend, open, onToggle }: { task: Task; now: number; friend: PublicUser; open: boolean; onToggle(): void }) {
  const me = useAuth((s) => s.me)!;
  const { update, remove } = useTasks();
  const save = (patch: TaskPatch) => void run(update(task, patch));
  const timerLeft = task.timerEndsAt ? new Date(task.timerEndsAt).getTime() - now : 0;
  const timerOn = timerLeft > 0;
  const overdue = !task.done && task.dueAt && new Date(task.dueAt).getTime() < now;

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 10, rotateX: 20 }}
      animate={{ opacity: 1, y: 0, rotateX: 0 }}
      exit={{ opacity: 0, x: 40 }}
      style={{ transformPerspective: 700 }}
      className={cn('neon-edge rounded-2xl bg-panel-2/70 transition-shadow', open && 'shadow-[0_0_30px_-10px_rgb(111_180_255/0.7)]')}
    >
      <div className="flex items-start gap-3 p-3">
        <button
          onClick={() => save({ done: !task.done })}
          aria-label={task.done ? 'Mark as not done' : 'Mark as done'}
          className={cn(
            'mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition',
            task.done ? 'border-online bg-online text-bg shadow-[0_0_14px_-2px_var(--color-online)]' : 'border-muted/60 hover:border-accent',
          )}
        >
          {task.done && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
        </button>
        <button onClick={onToggle} className="min-w-0 flex-1 text-left">
          <p className={cn('break-words font-semibold leading-snug', task.done && 'text-muted line-through')}>{task.title}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {task.dueAt && (
              <Chip tone={overdue ? 'text-dnd' : 'text-accent'}>
                <CalendarClock className="h-3 w-3" /> {fmt(task.dueAt)}
              </Chip>
            )}
            {task.remindAt && (
              <Chip tone={task.alarm ? 'text-pink' : 'text-violet'}>
                {task.alarm ? <AlarmClock className="h-3 w-3" /> : <Bell className="h-3 w-3" />} {fmt(task.remindAt)}
              </Chip>
            )}
            {timerOn && (
              <Chip tone="text-accent-2">
                <Timer className="h-3 w-3" /> <span className="tabular">{clock(timerLeft)}</span>
              </Chip>
            )}
            {task.notes && <Chip tone="text-muted">notes</Chip>}
          </div>
        </button>
        <ChevronDown onClick={onToggle} className={cn('mt-1 h-4 w-4 shrink-0 cursor-pointer text-muted transition-transform', open && 'rotate-180')} />
      </div>
      {timerOn && task.timerSeconds && (
        <div className="mx-3 -mt-1 mb-3 h-1 overflow-hidden rounded-full bg-line">
          <div
            className="h-full rounded-full bg-gradient-to-r from-accent-2 to-accent shadow-[0_0_10px_var(--color-accent-2)] transition-[width] duration-1000 ease-linear"
            style={{ width: `${(timerLeft / (task.timerSeconds * 1000)) * 100}%` }}
          />
        </div>
      )}

      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <TaskEditor task={task} timerOn={timerOn} save={save} />
            <div className="flex items-center justify-between border-t border-white/[0.06] px-3 py-2.5 text-[11px] text-muted">
              <span>
                Edited by {task.updatedById === me.id ? 'you' : friend.displayName} · {fmt(task.updatedAt)}
              </span>
              <button onClick={() => void run(remove(task))} className="flex items-center gap-1 rounded-lg px-2 py-1 text-dnd transition hover:bg-dnd/10">
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}

function TaskEditor({ task, timerOn, save }: { task: Task; timerOn: boolean; save(p: TaskPatch): void }) {
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [mins, setMins] = useState('');
  // Follow edits made by the other person while this is open.
  useEffect(() => setTitle(task.title), [task.title]);
  useEffect(() => setNotes(task.notes), [task.notes]);

  return (
    <div className="space-y-3 px-3 pb-3">
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => title.trim() && title !== task.title && save({ title: title.trim() })}
        maxLength={200}
        aria-label="Title"
        className="h-9 w-full rounded-xl border border-line bg-bg/60 px-3 text-sm outline-none focus:border-accent"
      />
      <textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        onBlur={() => notes !== task.notes && save({ notes })}
        maxLength={2000}
        rows={2}
        placeholder="Notes"
        className="scroll-thin w-full resize-none rounded-xl border border-line bg-bg/60 px-3 py-2 text-sm outline-none placeholder:text-muted focus:border-accent"
      />

      <Field icon={<CalendarClock className="h-4 w-4 text-accent" />} label="Due">
        <DateInput value={task.dueAt} onChange={(v) => save({ dueAt: v })} />
      </Field>

      <Field icon={task.alarm ? <AlarmClock className="h-4 w-4 text-pink" /> : <Bell className="h-4 w-4 text-violet" />} label="Remind">
        <DateInput value={task.remindAt} onChange={(v) => save({ remindAt: v })} />
      </Field>
      {task.remindAt && (
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-bg/40 px-3 py-2 text-sm">
          <span>
            <span className="font-semibold">Ring as an alarm</span>
            <span className="block text-xs text-muted">Keeps ringing until someone stops it, instead of a gentle chime.</span>
          </span>
          <Switch on={task.alarm} onChange={(alarm) => save({ alarm })} />
        </label>
      )}

      <div className="rounded-xl bg-bg/40 p-3">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Timer className="h-4 w-4 text-accent-2" /> Timer
          <span className="text-xs font-normal text-muted">rings for both of you</span>
        </p>
        {timerOn ? (
          <button onClick={() => save({ timerSeconds: null })} className="mt-2 rounded-lg border border-line px-3 py-1.5 text-sm transition hover:border-dnd hover:text-dnd">
            Cancel timer
          </button>
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {[5, 15, 25, 60].map((m) => (
              <button key={m} onClick={() => save({ timerSeconds: m * 60 })} className="rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold transition hover:border-accent-2 hover:text-accent-2 hover:shadow-[0_0_14px_-4px_var(--color-accent-2)]">
                {m < 60 ? `${m} min` : '1 hour'}
              </button>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const n = Number(mins);
                if (n > 0 && n <= 24 * 60) {
                  save({ timerSeconds: Math.round(n * 60) });
                  setMins('');
                }
              }}
              className="flex items-center gap-1"
            >
              <input
                value={mins}
                onChange={(e) => setMins(e.target.value.replace(/[^\d.]/g, ''))}
                inputMode="decimal"
                placeholder="min"
                aria-label="Custom minutes"
                className="h-8 w-14 rounded-lg border border-line bg-bg/60 px-2 text-xs outline-none focus:border-accent-2"
              />
              <button disabled={!mins} className="h-8 rounded-lg bg-accent-2/20 px-2.5 text-xs font-bold text-accent-2 disabled:opacity-40">
                Start
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

function DateInput({ value, onChange }: { value: string | null; onChange(v: string | null): void }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <input
        type="datetime-local"
        value={toLocalInput(value)}
        onChange={(e) => onChange(fromLocalInput(e.target.value))}
        className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-bg/60 px-2 text-xs outline-none [color-scheme:dark] focus:border-accent"
      />
      {value && (
        <button onClick={() => onChange(null)} aria-label="Clear" className="rounded-md p-1 text-muted hover:text-text">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

function Field({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      {icon}
      <span className="w-14 shrink-0 text-sm font-semibold">{label}</span>
      {children}
    </div>
  );
}

function Chip({ children, tone }: { children: ReactNode; tone: string }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-full bg-white/[0.05] px-2 py-0.5 text-[11px] font-semibold', tone)}>{children}</span>;
}

export function Switch({ on, onChange }: { on: boolean; onChange(v: boolean): void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={cn('relative h-6 w-11 shrink-0 rounded-full transition', on ? 'bg-pink shadow-[0_0_14px_-2px_var(--color-pink)]' : 'bg-line')}
    >
      <motion.span layout className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white', on ? 'right-0.5' : 'left-0.5')} />
    </button>
  );
}

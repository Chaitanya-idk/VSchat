import { AnimatePresence, motion } from 'framer-motion';
import { AlarmClock, BellRing, MessageCircle, TimerReset } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { playAlarm, playChime } from '../../lib/sounds';
import type { Task, WireTask } from '../../lib/types';
import { useAuth } from '../../store/auth';
import { getFriend } from '../../store/chat';
import { openTask, useTasks } from '../../store/tasks';
import { toast } from '../../store/toast';

type Kind = 'reminder' | 'alarm' | 'timer';
interface Ring {
  key: string;
  kind: Kind;
  task: Task;
  friendId: string;
}

const HORIZON = 24 * 60 * 60 * 1000; // only arm timers for the next day; re-planned regularly
const LATE_OK = 15 * 60 * 1000; // still fire something missed by up to 15 minutes (tab asleep, offline)
const SNOOZE = 5 * 60 * 1000;
const FIRED_KEY = 'vschat-fired-alarms';

function loadFired(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(FIRED_KEY) ?? '[]'));
  } catch {
    return new Set();
  }
}
function saveFired(s: Set<string>) {
  try {
    localStorage.setItem(FIRED_KEY, JSON.stringify([...s].slice(-300)));
  } catch {
    /* storage unavailable: worst case an alarm could repeat after a reload */
  }
}

/** Plans and rings planner reminders, alarms and timers from every chat, wherever you are in the app. */
export function AlarmHost() {
  const me = useAuth((s) => s.me);
  const version = useTasks((s) => s.version);
  const [queue, setQueue] = useState<Ring[]>([]);
  const timers = useRef<number[]>([]);
  const fired = useRef(loadFired());

  const fire = useCallback(
    (ring: Ring) => {
      if (fired.current.has(ring.key)) return;
      fired.current.add(ring.key);
      saveFired(fired.current);
      const name = getFriend(ring.friendId)?.displayName ?? 'your friend';
      if (document.visibilityState === 'hidden' && 'Notification' in window && Notification.permission === 'granted') {
        new Notification(ring.kind === 'timer' ? `Timer finished: ${ring.task.title}` : ring.task.title, {
          body: `Planner · chat with ${name}`,
          icon: '/favicon.svg',
          tag: ring.key,
          requireInteraction: ring.kind !== 'reminder',
        });
      }
      if (ring.kind === 'reminder') {
        playChime();
        toast({ title: `Reminder: ${ring.task.title}`, body: `Planner · chat with ${name}`, tone: 'info' });
      } else {
        setQueue((q) => (q.some((r) => r.key === ring.key) ? q : [...q, ring]));
      }
    },
    [],
  );

  // (Re)plan whenever tasks change anywhere, and every 10 minutes for things beyond the horizon.
  useEffect(() => {
    if (!me) return;
    let live = true;
    const plan = async () => {
      const { tasks } = await api<{ tasks: WireTask[] }>('/api/tasks/upcoming').catch(() => ({ tasks: [] as WireTask[] }));
      if (!live) return;
      timers.current.forEach(clearTimeout);
      timers.current = [];
      const now = Date.now();
      for (const w of tasks) {
        const [a, b] = w.conversationId.split(':');
        const friendId = a === me.id ? b : a;
        const events: [Kind, string | null][] = [
          [w.alarm ? 'alarm' : 'reminder', w.remindAt],
          ['timer', w.timerEndsAt],
        ];
        for (const [kind, at] of events) {
          if (!at) continue;
          const t = new Date(at).getTime();
          const key = `${w.id}:${kind}:${at}`;
          if (fired.current.has(key) || t > now + HORIZON || t < now - LATE_OK) continue;
          const id = window.setTimeout(
            async () => {
              const task = await openTask(w);
              if (live) fire({ key, kind, task, friendId });
            },
            Math.max(0, t - now),
          );
          timers.current.push(id);
        }
      }
    };
    const debounce = window.setTimeout(() => void plan(), 400);
    const every = window.setInterval(() => void plan(), 10 * 60 * 1000);
    return () => {
      live = false;
      clearTimeout(debounce);
      clearInterval(every);
      timers.current.forEach(clearTimeout);
      timers.current = [];
    };
  }, [me, version, fire]);

  const current = queue[0];
  const dismiss = () => setQueue((q) => q.slice(1));
  const snooze = () => {
    if (!current) return;
    const again = { ...current, key: `${current.key}:snooze:${Date.now()}` };
    window.setTimeout(() => fire(again), SNOOZE);
    dismiss();
  };

  return <AnimatePresence>{current && <AlarmOverlay key={current.key} ring={current} onDismiss={dismiss} onSnooze={snooze} />}</AnimatePresence>;
}

function AlarmOverlay({ ring, onDismiss, onSnooze }: { ring: Ring; onDismiss(): void; onSnooze(): void }) {
  const navigate = useNavigate();
  const friend = getFriend(ring.friendId);
  useEffect(() => playAlarm(), []);
  const Icon = ring.kind === 'timer' ? TimerReset : AlarmClock;
  return (
    <motion.div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#02040a]/75 p-6 backdrop-blur-md"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="alertdialog"
      aria-label={ring.kind === 'timer' ? 'Timer finished' : 'Alarm'}
    >
      <motion.div
        style={{ transformPerspective: 900 }}
        initial={{ scale: 0.85, rotateX: 25, y: 30 }}
        animate={{ scale: 1, rotateX: 0, y: 0 }}
        exit={{ scale: 0.9, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 24 }}
        className="neon-spin w-full max-w-sm rounded-3xl"
      >
        <div className="glass-strong rounded-3xl p-7 text-center">
          <motion.span
            animate={{ rotate: [0, -14, 14, -10, 10, 0] }}
            transition={{ duration: 0.9, repeat: Infinity, repeatDelay: 0.4 }}
            className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-pink/15 text-pink shadow-[0_0_40px_-6px_var(--color-pink)]"
          >
            <Icon className="h-10 w-10" />
          </motion.span>
          <p className="mt-5 text-xs font-bold uppercase tracking-[0.16em] text-muted">
            {ring.kind === 'timer' ? 'Timer finished' : 'Alarm'}
          </p>
          <h2 className="mt-1 break-words text-2xl font-extrabold">{ring.task.title}</h2>
          <p className="mt-1 text-sm text-muted">Planner · chat with {friend?.displayName ?? 'your friend'}</p>
          <div className="mt-6 grid grid-cols-2 gap-2">
            <button onClick={onSnooze} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-line font-semibold transition hover:border-accent hover:text-accent">
              <BellRing className="h-4 w-4" /> Snooze 5 min
            </button>
            <button onClick={onDismiss} className="btn-neon h-11 rounded-xl font-bold">
              Stop
            </button>
          </div>
          <button
            onClick={() => {
              onDismiss();
              navigate(`/app/dm/${ring.friendId}?planner=1`);
            }}
            className="mt-3 inline-flex items-center gap-1.5 text-sm text-muted transition hover:text-text"
          >
            <MessageCircle className="h-4 w-4" /> Open the chat
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

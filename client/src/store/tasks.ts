import { create } from 'zustand';
import { api } from '../lib/api';
import { conversationId } from '../lib/crypto';
import { seal, unseal } from '../lib/seal';
import type { Task, TaskContent, WireTask } from '../lib/types';
import { useAuth } from './auth';

/** Title and notes are sealed with the conversation key under their own scope. */
const SCOPE = 'task';

const friendOf = (convId: string) => {
  const me = useAuth.getState().me!.id;
  const [a, b] = convId.split(':');
  return a === me ? b : a;
};

export async function openTask(t: WireTask): Promise<Task> {
  try {
    const c = await unseal<TaskContent>(friendOf(t.conversationId), SCOPE, t);
    return { ...t, title: c.title ?? '', notes: c.notes ?? '' };
  } catch {
    return { ...t, title: '🔒 Unable to decrypt', notes: '' };
  }
}

export type TaskPatch = Partial<Pick<Task, 'title' | 'notes' | 'done' | 'dueAt' | 'remindAt' | 'alarm'>> & {
  timerSeconds?: number | null;
};

interface TaskState {
  byConv: Record<string, { tasks: Task[]; loaded: boolean }>;
  /** Bumped on every change so the alarm scheduler knows to re-plan. */
  version: number;
  load(friendId: string): Promise<void>;
  add(friendId: string, title: string): Promise<void>;
  update(task: Task, patch: TaskPatch): Promise<void>;
  remove(task: Task): Promise<void>;
  applyRemote(t: WireTask): Promise<void>;
  applyDeleted(e: { id: string; conversationId: string }): void;
}

export const useTasks = create<TaskState>((set, get) => {
  const put = (convId: string, fn: (list: Task[]) => Task[]) =>
    set((s) => {
      const cur = s.byConv[convId] ?? { tasks: [], loaded: false };
      return { byConv: { ...s.byConv, [convId]: { ...cur, tasks: fn(cur.tasks) } }, version: s.version + 1 };
    });

  const upsert = (t: Task) =>
    put(t.conversationId, (list) => (list.some((x) => x.id === t.id) ? list.map((x) => (x.id === t.id ? t : x)) : [...list, t]));

  return {
    byConv: {},
    version: 0,

    async load(friendId) {
      const convId = conversationId(useAuth.getState().me!.id, friendId);
      const { tasks } = await api<{ tasks: WireTask[] }>(`/api/tasks/${friendId}`);
      const open = await Promise.all(tasks.map(openTask));
      set((s) => ({ byConv: { ...s.byConv, [convId]: { tasks: open, loaded: true } }, version: s.version + 1 }));
    },

    async add(friendId, title) {
      const box = await seal(friendId, SCOPE, { title, notes: '' } satisfies TaskContent);
      const { task } = await api<{ task: WireTask }>(`/api/tasks/${friendId}`, { method: 'POST', body: box });
      upsert({ ...task, title, notes: '' });
    },

    async update(task, patch) {
      const { title, notes, timerSeconds, ...plain } = patch;
      const body: Record<string, unknown> = { ...plain };
      if (title !== undefined || notes !== undefined) {
        Object.assign(body, await seal(friendOf(task.conversationId), SCOPE, { title: title ?? task.title, notes: notes ?? task.notes }));
      }
      if (timerSeconds !== undefined) body.timerSeconds = timerSeconds;
      // Optimistic for instant feedback; the server echo (with its clock for timers) replaces it.
      upsert({ ...task, ...plain, title: title ?? task.title, notes: notes ?? task.notes });
      const { task: saved } = await api<{ task: WireTask }>(`/api/tasks/item/${task.id}`, { method: 'PATCH', body });
      upsert(await openTask(saved));
    },

    async remove(task) {
      get().applyDeleted(task);
      await api(`/api/tasks/item/${task.id}`, { method: 'DELETE' });
    },

    async applyRemote(t) {
      upsert(await openTask(t));
    },

    applyDeleted({ id, conversationId: convId }) {
      put(convId, (list) => list.filter((t) => t.id !== id));
    },
  };
});

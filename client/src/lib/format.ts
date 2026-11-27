import type { ActivityType, Status } from './types';

export const statusColor: Record<Status | 'INVISIBLE', string> = {
  ONLINE: 'bg-online',
  IDLE: 'bg-idle',
  DND: 'bg-dnd',
  OFFLINE: 'bg-offline',
  INVISIBLE: 'bg-offline',
};

export const statusLabel: Record<Status | 'INVISIBLE', string> = {
  ONLINE: 'Online',
  IDLE: 'Idle',
  DND: 'Do Not Disturb',
  OFFLINE: 'Offline',
  INVISIBLE: 'Invisible',
};

export const activityVerb: Record<ActivityType, string> = {
  PLAYING: 'Playing',
  LISTENING: 'Listening to',
  WATCHING: 'Watching',
  STREAMING: 'Streaming',
  CODING: 'Coding in',
  CUSTOM: '',
};

export function elapsed(since: string | null, now = Date.now()) {
  if (!since) return '';
  const s = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const shortFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

export const formatTime = (iso: string) => timeFmt.format(new Date(iso));

export function formatDay(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yest = new Date(Date.now() - 864e5);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yest.toDateString()) return 'Yesterday';
  return dayFmt.format(d);
}

export function formatShort(iso: string) {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? timeFmt.format(d) : shortFmt.format(d);
}

export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

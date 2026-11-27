import { AnimatePresence, motion } from 'framer-motion';
import { Check, Gamepad2, Smile } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn, statusColor, statusLabel } from '../../lib/format';
import { updateMe } from '../../lib/me';
import type { ActivityType, Presence } from '../../lib/types';
import { useAuth } from '../../store/auth';
import { toast } from '../../store/toast';

const presences: { v: Presence; hint?: string }[] = [
  { v: 'ONLINE' },
  { v: 'IDLE' },
  { v: 'DND', hint: 'You will not get desktop notifications' },
  { v: 'INVISIBLE', hint: 'You will appear offline' },
];

export const activityOptions: { v: ActivityType; label: string; placeholder: string }[] = [
  { v: 'PLAYING', label: 'Playing', placeholder: 'Valorant' },
  { v: 'LISTENING', label: 'Listening to', placeholder: 'Lo-fi beats' },
  { v: 'WATCHING', label: 'Watching', placeholder: 'Interstellar' },
  { v: 'STREAMING', label: 'Streaming', placeholder: 'Minecraft' },
  { v: 'CODING', label: 'Coding in', placeholder: 'VS Code' },
  { v: 'CUSTOM', label: 'Doing', placeholder: 'Studying for finals' },
];

export function StatusMenu({ open, onClose }: { open: boolean; onClose(): void }) {
  const me = useAuth((s) => s.me)!;
  const ref = useRef<HTMLDivElement>(null);
  const [custom, setCustom] = useState(me.customStatus);
  const [emoji, setEmoji] = useState(me.statusEmoji);
  const [actType, setActType] = useState<ActivityType>(me.activityType ?? 'PLAYING');
  const [actName, setActName] = useState(me.activityName ?? '');

  useEffect(() => {
    if (!open) return;
    setCustom(me.customStatus);
    setEmoji(me.statusEmoji);
    setActType(me.activityType ?? 'PLAYING');
    setActName(me.activityName ?? '');
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    setTimeout(() => window.addEventListener('pointerdown', onDown), 0);
    return () => window.removeEventListener('pointerdown', onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const statusDirty = custom.trim() !== me.customStatus || emoji.trim() !== me.statusEmoji;
  const saveStatus = async (clear = false) => {
    const next = clear ? { customStatus: '', statusEmoji: '' } : { customStatus: custom.trim(), statusEmoji: emoji.trim() };
    if (clear) {
      setCustom('');
      setEmoji('');
    }
    await updateMe(next).then(() => toast({ title: clear ? 'Status cleared' : 'Status updated', tone: 'success' })).catch(() => {});
  };
  const saveActivity = async (clear = false) => {
    const next =
      clear || !actName.trim()
        ? { activityType: null, activityName: null }
        : { activityType: actType, activityName: actName.trim() };
    if (clear) setActName('');
    await updateMe(next).then(() => toast({ title: next.activityName ? 'Activity set' : 'Activity cleared', tone: 'success' })).catch(() => {});
  };
  const pickPresence = (v: Presence) => {
    onClose();
    if (v !== me.presence) void updateMe({ presence: v }).catch(() => {});
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          role="dialog"
          aria-label="Set your status"
          initial={{ opacity: 0, y: 10, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 500, damping: 34 }}
          className="absolute bottom-full left-2 right-2 z-30 mb-2 origin-bottom rounded-2xl border border-line bg-panel-2 p-2 shadow-[0_-12px_32px_-8px_rgb(0_0_0/0.55)]"
        >
          <p className="px-3 pb-1 pt-1.5 text-xs font-bold text-muted">Presence</p>
          {presences.map((p) => {
            const current = me.presence === p.v;
            return (
              <button
                key={p.v}
                onClick={() => pickPresence(p.v)}
                aria-pressed={current}
                className={cn(
                  'flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors',
                  current ? 'bg-accent/12 text-text' : 'hover:bg-elevated',
                )}
              >
                <span className={cn('h-3 w-3 shrink-0 rounded-full', statusColor[p.v])} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{statusLabel[p.v]}</span>
                  {p.hint && <span className="block text-xs text-muted">{p.hint}</span>}
                </span>
                {current && <Check className="h-4 w-4 shrink-0 text-accent" />}
              </button>
            );
          })}

          <div className="my-2 h-px bg-line" />
          <p className="flex items-center gap-1.5 px-3 pb-1.5 text-xs font-bold text-muted">
            <Smile className="h-3.5 w-3.5" /> Custom status
          </p>
          <div className="flex gap-2 px-1">
            <input
              value={emoji}
              onChange={(e) => setEmoji(e.target.value)}
              maxLength={4}
              placeholder="🙂"
              aria-label="Status emoji"
              className="h-10 w-12 rounded-lg border border-line bg-bg text-center text-base outline-none focus:border-accent"
            />
            <input
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && statusDirty && void saveStatus()}
              maxLength={80}
              placeholder="What's on your mind?"
              aria-label="Custom status"
              className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 text-sm outline-none focus:border-accent"
            />
          </div>
          <div className="mt-2 flex justify-end gap-2 px-1">
            {me.customStatus && (
              <button onClick={() => void saveStatus(true)} className="h-8 rounded-lg px-3 text-sm text-muted transition-colors hover:bg-elevated hover:text-text">
                Clear
              </button>
            )}
            <button
              disabled={!statusDirty}
              onClick={() => void saveStatus()}
              className="h-8 rounded-lg bg-accent px-3 text-sm font-bold text-on-accent transition-colors hover:bg-accent-strong disabled:opacity-40"
            >
              Save
            </button>
          </div>

          <p className="flex items-center gap-1.5 px-3 pb-1.5 pt-3 text-xs font-bold text-muted">
            <Gamepad2 className="h-3.5 w-3.5" /> Activity
          </p>
          <div className="flex flex-wrap gap-1.5 px-1">
            {activityOptions.map((o) => (
              <button
                key={o.v}
                onClick={() => setActType(o.v)}
                aria-pressed={actType === o.v}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                  actType === o.v ? 'border-accent bg-accent text-on-accent' : 'border-line text-muted hover:text-text',
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
          <div className="mt-2 flex gap-2 px-1 pb-1">
            <input
              value={actName}
              onChange={(e) => setActName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void saveActivity()}
              maxLength={64}
              placeholder={activityOptions.find((o) => o.v === actType)?.placeholder}
              aria-label="Activity name"
              className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 text-sm outline-none focus:border-accent"
            />
            <button
              disabled={!actName.trim()}
              onClick={() => void saveActivity()}
              className="rounded-lg bg-accent px-3 text-sm font-bold text-on-accent transition-colors hover:bg-accent-strong disabled:opacity-40"
            >
              Set
            </button>
            {me.activityName && (
              <button onClick={() => void saveActivity(true)} className="rounded-lg px-3 text-sm text-muted transition-colors hover:bg-elevated hover:text-text">
                Clear
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
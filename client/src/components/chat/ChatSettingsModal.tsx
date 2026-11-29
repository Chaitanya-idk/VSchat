import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Archive, Check, EyeOff, Hourglass, Loader2, Star } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../lib/api';
import { cn } from '../../lib/format';
import { queryClient } from '../../lib/queryClient';
import type { ChatSettings, PublicUser, Retention } from '../../lib/types';
import { useAuth } from '../../store/auth';
import { toast } from '../../store/toast';
import { Modal } from '../ui/Modal';

export const RETENTION: Record<Retention, { label: string; short: string; desc: string; icon: typeof Archive; tone: string }> = {
  KEEP: {
    label: 'Keep messages',
    short: 'Messages are kept',
    desc: 'Messages stay in the chat until someone deletes them.',
    icon: Archive,
    tone: 'text-accent',
  },
  AFTER_SEEN_24H: {
    label: 'Delete 24 hours after seen',
    short: 'Deleted 24h after seen',
    desc: 'Each message is deleted for both of you 24 hours after it has been read.',
    icon: Hourglass,
    tone: 'text-violet',
  },
  DISAPPEARING: {
    label: 'Disappearing',
    short: 'Disappearing messages',
    desc: 'Messages vanish once they have been read and the reader leaves the chat (within an hour of reading at most).',
    icon: EyeOff,
    tone: 'text-pink',
  },
};

export const chatSettingsKey = (friendId: string) => ['chat-settings', friendId] as const;

export function useChatSettings(friendId: string) {
  return useQuery({
    queryKey: chatSettingsKey(friendId),
    queryFn: () => api<ChatSettings>(`/api/chats/${friendId}/settings`),
    staleTime: 60_000,
  });
}

export function ChatSettingsModal({ open, onClose, friend }: { open: boolean; onClose(): void; friend: PublicUser }) {
  const me = useAuth((s) => s.me)!;
  const { data } = useChatSettings(friend.id);
  const current = data?.retention ?? 'KEEP';
  const [saving, setSaving] = useState<Retention | null>(null);

  async function choose(r: Retention) {
    if (r === current || saving) return;
    setSaving(r);
    try {
      const s = await api<ChatSettings>(`/api/chats/${friend.id}/settings`, { method: 'PUT', body: { retention: r } });
      queryClient.setQueryData(chatSettingsKey(friend.id), s);
    } catch (e) {
      toast({ title: 'Could not change the setting', body: (e as Error).message, tone: 'error' });
    } finally {
      setSaving(null);
    }
  }

  return (
    <Modal open={open} onClose={onClose}>
      <div className="p-6">
        <h2 className="text-xl font-extrabold">
          Chat <span className="text-neon">settings</span>
        </h2>
        <p className="mt-1 text-sm text-muted">
          Shared with {friend.displayName}: either of you can switch, and you both see the change straight away.
        </p>

        <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.14em] text-muted">Message history</p>
        <div className="mt-2 space-y-2">
          {(Object.keys(RETENTION) as Retention[]).map((r) => {
            const o = RETENTION[r];
            const on = r === current;
            return (
              <motion.button
                key={r}
                whileTap={{ scale: 0.98 }}
                onClick={() => void choose(r)}
                className={cn(
                  'flex w-full items-start gap-3 rounded-2xl p-3.5 text-left transition',
                  on ? 'neon-edge bg-accent/10 shadow-[0_0_30px_-12px_rgb(111_180_255/0.9)]' : 'bg-white/[0.03] hover:bg-white/[0.06]',
                )}
              >
                <span className={cn('mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/[0.06]', o.tone)}>
                  <o.icon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{o.label}</span>
                  <span className="mt-0.5 block text-sm leading-snug text-muted">{o.desc}</span>
                </span>
                <span className={cn('mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2', on ? 'border-accent bg-accent text-bg' : 'border-line')}>
                  {saving === r ? <Loader2 className="h-3 w-3 animate-spin text-accent" /> : on && <Check className="h-3 w-3" strokeWidth={3} />}
                </span>
              </motion.button>
            );
          })}
        </div>

        <ul className="mt-5 space-y-1.5 text-xs leading-relaxed text-muted">
          <li>• A new setting applies to messages sent from now on. Earlier messages keep the setting they were sent with.</li>
          <li className="flex gap-1">
            • <Star className="mt-0.5 h-3 w-3 shrink-0 fill-current text-accent" /> Starred messages are always kept, whatever the setting.
          </li>
          {data?.updatedById && data.updatedAt && (
            <li>
              • Last changed by {data.updatedById === me.id ? 'you' : friend.displayName} on {new Date(data.updatedAt).toLocaleString()}.
            </li>
          )}
        </ul>
      </div>
    </Modal>
  );
}

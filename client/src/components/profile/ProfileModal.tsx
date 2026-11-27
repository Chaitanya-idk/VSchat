import { CalendarDays, MessageCircle, ShieldCheck, UserMinus, Code2, Gamepad2, Headphones, Radio, Sparkles, Tv } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { create } from 'zustand';
import { useFriend } from '../../hooks/useData';
import { api } from '../../lib/api';
import { safetyNumber } from '../../lib/crypto';
import { activityVerb, elapsed, statusLabel } from '../../lib/format';
import { queryClient } from '../../lib/queryClient';
import type { PublicUser } from '../../lib/types';
import { useAuth } from '../../store/auth';
import { toast } from '../../store/toast';
import { Avatar } from '../ui/Avatar';
import { Modal } from '../ui/Modal';

export const useProfileModal = create<{ userId: string | null; open(id: string): void; close(): void }>((set) => ({
  userId: null,
  open: (userId) => set({ userId }),
  close: () => set({ userId: null }),
}));

const activityIcon = { PLAYING: Gamepad2, LISTENING: Headphones, WATCHING: Tv, STREAMING: Radio, CODING: Code2, CUSTOM: Sparkles } as const;

export function ProfileModalHost() {
  const { userId, close } = useProfileModal();
  const friend = useFriend(userId ?? undefined);
  return (
    <Modal open={!!userId && !!friend} onClose={close} className="sm:max-w-md">
      {friend && <ProfileCard user={friend} onClose={close} />}
    </Modal>
  );
}

export function useTicker(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

export function ActivityCard({ user }: { user: Pick<PublicUser, 'activityType' | 'activityName' | 'activityStart'> }) {
  const now = useTicker(!!user.activityName);
  if (!user.activityName) return null;
  return (
    <div className="rounded-2xl border border-line bg-bg/50 p-3">
      <p className="text-xs font-bold text-muted">
        {activityVerb[user.activityType ?? 'CUSTOM'] || 'Currently'}
      </p>
      <div className="mt-2 flex items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-elevated text-accent">
          {(() => {
            const Icon = activityIcon[user.activityType ?? 'CUSTOM'];
            return <Icon className="h-6 w-6" />;
          })()}
        </div>
        <div className="min-w-0">
          <p className="truncate font-semibold">{user.activityName}</p>
          <p className="text-xs tabular-nums text-online">{elapsed(user.activityStart, now)} elapsed</p>
        </div>
      </div>
    </div>
  );
}

function ProfileCard({ user, onClose }: { user: PublicUser; onClose(): void }) {
  const me = useAuth((s) => s.me)!;
  const navigate = useNavigate();
  const [safety, setSafety] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    void safetyNumber(me.publicKey, user.publicKey).then(setSafety);
  }, [me.publicKey, user.publicKey]);

  async function remove() {
    await api(`/api/friends/${user.id}`, { method: 'DELETE' });
    await queryClient.invalidateQueries({ queryKey: ['friends'] });
    toast({ title: `Removed ${user.displayName}`, tone: 'info' });
    onClose();
    navigate('/app/friends');
  }

  return (
    <div>
      <div
        className="h-32 w-full bg-cover bg-center sm:rounded-t-2xl"
        style={{
          backgroundColor: user.accentColor,
          backgroundImage: user.bannerUrl
            ? `url(${user.bannerUrl})`
            : `linear-gradient(transparent 44%, rgb(0 0 0 / 0.22) 44% 56%, transparent 56%)`,
        }}
      />
      <div className="px-5 pb-5">
        <div className="-mt-12 flex items-end justify-between">
          <div className="rounded-full p-1.5" style={{ background: 'var(--color-panel)' }}>
            <Avatar user={user} size={88} status={user.status} />
          </div>
          <span className="mb-2 rounded-full bg-bg/60 px-3 py-1 text-xs text-muted">{statusLabel[user.status]}</span>
        </div>

        <h2 className="mt-2 text-xl font-bold">{user.displayName}</h2>
        <p className="text-sm text-muted">@{user.username}</p>
        {(user.customStatus || user.statusEmoji) && (
          <p className="mt-2 text-sm">
            {user.statusEmoji} {user.customStatus}
          </p>
        )}

        <div className="mt-4 space-y-3">
          <ActivityCard user={user} />
          {user.bio && (
            <div>
              <p className="text-xs font-bold text-muted">About me</p>
              <p className="mt-1 whitespace-pre-wrap text-sm">{user.bio}</p>
            </div>
          )}
          <div className="flex items-center gap-2 text-sm text-muted">
            <CalendarDays className="h-4 w-4" /> Member since{' '}
            {new Date(user.createdAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
          </div>
          <div className="rounded-2xl border border-line bg-bg/40 p-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-online">
              <ShieldCheck className="h-4 w-4" /> Safety number
            </p>
            <p className="mt-1 font-mono text-sm tracking-wider">{safety}</p>
            <p className="mt-1 text-xs text-muted">
              Compare this in person with {user.displayName}. If it matches on both phones, nobody is intercepting your chat.
            </p>
          </div>
        </div>

        <div className="mt-5 flex gap-2">
          <button
            onClick={() => {
              onClose();
              navigate(`/app/dm/${user.id}`);
            }}
            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-accent font-semibold text-on-accent transition hover:brightness-110"
          >
            <MessageCircle className="h-4 w-4" /> Message
          </button>
          <button
            onClick={() => (confirmRemove ? void remove() : setConfirmRemove(true))}
            className="flex h-11 items-center gap-2 rounded-xl bg-dnd/10 px-4 text-sm font-semibold text-dnd transition hover:bg-dnd/20"
          >
            <UserMinus className="h-4 w-4" /> {confirmRemove ? 'Confirm' : 'Remove'}
          </button>
        </div>
      </div>
    </div>
  );
}

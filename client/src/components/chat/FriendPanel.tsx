import { motion } from 'framer-motion';
import { CalendarDays, Phone, Popcorn, ShieldCheck, Video } from 'lucide-react';
import { cn, statusColor, statusLabel } from '../../lib/format';
import type { PublicUser } from '../../lib/types';
import { useCall } from '../../store/call';
import { Avatar } from '../ui/Avatar';
import { ActivityCard, useProfileModal } from '../profile/ProfileModal';

const joined = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

/** Right-hand profile column beside a chat (wide screens). */
export function FriendPanel({ friend, onWatch }: { friend: PublicUser; onWatch(): void }) {
  const start = useCall((s) => s.start);
  const idle = useCall((s) => s.phase === 'idle');
  const openProfile = useProfileModal((s) => s.open);

  return (
    <motion.aside
      initial={{ opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 16 }}
      transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }}
      className="scroll-thin hidden w-[320px] shrink-0 overflow-y-auto border-l border-line bg-panel xl:block"
    >
      <div
        className="h-28 bg-cover bg-center"
        style={{
          backgroundColor: friend.accentColor,
          backgroundImage: friend.bannerUrl
            ? `url(${friend.bannerUrl})`
            : `linear-gradient(transparent 44%, rgb(0 0 0 / 0.22) 44% 56%, transparent 56%)`,
        }}
      />
      <div className="px-5 pb-6">
        <div className="-mt-11">
          <Avatar user={friend} size={88} status={friend.status} ring="var(--color-panel)" className="rounded-full ring-[6px] ring-panel" />
        </div>
        <h2 className="mt-3 text-xl font-extrabold leading-tight">{friend.displayName}</h2>
        <p className="text-sm text-muted">@{friend.username}</p>
        <p className="mt-2 flex items-center gap-2 text-sm">
          <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', statusColor[friend.status])} />
          {friend.customStatus ? (
            <span className="min-w-0 truncate">
              {friend.statusEmoji} {friend.customStatus}
            </span>
          ) : (
            <span className="text-muted">{statusLabel[friend.status]}</span>
          )}
        </p>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <QuickAction label="Call" disabled={!idle} onClick={() => void start(friend.id, false)}>
            <Phone className="h-5 w-5" />
          </QuickAction>
          <QuickAction label="Video" disabled={!idle} onClick={() => void start(friend.id, true)}>
            <Video className="h-5 w-5" />
          </QuickAction>
          <QuickAction label="Watch" onClick={onWatch}>
            <Popcorn className="h-5 w-5" />
          </QuickAction>
        </div>

        {friend.activityName && (
          <div className="mt-5">
            <ActivityCard user={friend} />
          </div>
        )}

        {friend.bio && (
          <section className="mt-5">
            <h3 className="text-xs font-bold text-muted">About</h3>
            <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-text/90">{friend.bio}</p>
          </section>
        )}

        <section className="mt-5 space-y-2.5 border-t border-line pt-5 text-sm">
          <p className="flex items-center gap-2.5 text-muted">
            <CalendarDays className="h-4 w-4" /> Joined {joined.format(new Date(friend.createdAt))}
          </p>
          <button onClick={() => openProfile(friend.id)} className="flex items-center gap-2.5 text-muted transition-colors hover:text-text">
            <ShieldCheck className="h-4 w-4 text-online" /> Verify safety number
          </button>
        </section>
      </div>
    </motion.aside>
  );
}

function QuickAction({ children, label, onClick, disabled }: { children: React.ReactNode; label: string; onClick(): void; disabled?: boolean }) {
  return (
    <motion.button
      whileTap={{ scale: 0.95 }}
      onClick={onClick}
      disabled={disabled}
      className="flex flex-col items-center gap-1.5 rounded-xl border border-line bg-bg py-3 text-xs font-semibold text-text/90 transition-colors enabled:hover:border-accent enabled:hover:text-accent disabled:opacity-40"
    >
      {children}
      {label}
    </motion.button>
  );
}

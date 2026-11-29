import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Copy, EyeOff, Hourglass, Lock, Star, Trash2 } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { cn, formatTime } from '../../lib/format';
import type { ChatMessage, PublicUser } from '../../lib/types';
import { useChat } from '../../store/chat';
import { Avatar } from '../ui/Avatar';
import { ImageMessage } from './ImageMessage';
import { ViewOnceMessage } from './ViewOnce';
import { CallLogMessage } from './CallLog';

interface Props {
  msg: ChatMessage;
  mine: boolean;
  groupStart: boolean;
  author: Pick<PublicUser, 'displayName' | 'avatarUrl' | 'accentColor'>;
  seen?: boolean;
  highlight?: boolean;
}

const EMOJI_ONLY = /^(\p{Extended_Pictographic}|\p{Emoji_Component}|\s){1,12}$/u;
const URL_RE = /(https?:\/\/[^\s<]+)/g;

function RichText({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="underline decoration-1 underline-offset-2 hover:opacity-80">
            {p}
          </a>
        ) : (
          p
        ),
      )}
    </>
  );
}

export const MessageItem = memo(function MessageItem({ msg, mine, groupStart, author, seen, highlight }: Props) {
  const [menu, setMenu] = useState(false);
  const remove = useChat((s) => s.remove);
  const toggleStar = useChat((s) => s.toggleStar);
  const press = useRef<number | undefined>(undefined);
  const p = msg.payload;
  const isText = p?.t === 'text';
  const emojiOnly = isText && EMOJI_ONLY.test(p.text) && !/^\d+$/.test(p.text.trim());

  // Tapping anywhere else closes the long-press menu (there is no "mouse leave" on a phone).
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => !row.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menu]);

  // Long-press on touch opens the action menu.
  const touch = {
    onTouchStart: () =>
      (press.current = window.setTimeout(() => {
        navigator.vibrate?.(12);
        setMenu(true);
      }, 450)),
    onTouchEnd: () => clearTimeout(press.current),
    onTouchMove: () => clearTimeout(press.current),
  };

  let content: React.ReactNode;
  if (msg.deletedAt) {
    content = <Bubble mine={mine} muted>Message deleted</Bubble>;
  } else if (msg.type === 'VIEW_ONCE') {
    content = <ViewOnceMessage msg={msg} mine={mine} />;
  } else if (!p) {
    content = (
      <Bubble mine={mine} muted>
        <Lock className="mr-1 inline h-3.5 w-3.5" /> Unable to decrypt this message
      </Bubble>
    );
  } else if (p.t === 'call') {
    content = <CallLogMessage payload={p} mine={mine} />;
  } else if (p.t === 'image') {
    content = (
      <div className={cn('flex flex-col gap-1', mine ? 'items-end' : 'items-start')}>
        <ImageMessage msg={msg} payload={p} />
        {p.caption && <Bubble mine={mine}><RichText text={p.caption} /></Bubble>}
      </div>
    );
  } else if (emojiOnly) {
    content = <div className="text-4xl leading-tight">{p.text}</div>;
  } else {
    content = (
      <Bubble mine={mine}>
        <RichText text={p.text} />
      </Bubble>
    );
  }

  return (
    <motion.div
      ref={row}
      layout="position"
      style={{ transformPerspective: 800, transformOrigin: mine ? 'right bottom' : 'left bottom' }}
      initial={{ opacity: 0, y: 14, scale: 0.92, rotateX: 25 }}
      animate={{ opacity: 1, y: 0, scale: 1, rotateX: 0 }}
      transition={{ type: 'spring', stiffness: 420, damping: 30 }}
      className={cn(
        'group relative flex items-end gap-2.5 px-3 transition-colors duration-700 sm:px-6',
        mine ? 'flex-row-reverse' : 'flex-row',
        groupStart ? 'mt-5' : 'mt-1',
        highlight && 'bg-accent/10 shadow-[inset_3px_0_0_var(--color-accent)]',
      )}
      onMouseLeave={() => setMenu(false)}
      {...touch}
    >
      <div className="w-9 shrink-0">{!mine && groupStart && <Avatar user={author} size={36} />}</div>

      <div className={cn('flex min-w-0 max-w-[78%] flex-col sm:max-w-[65%]', mine ? 'items-end' : 'items-start')}>
        {groupStart && (
          <p className={cn('mb-1.5 px-1 text-xs text-muted', mine && 'text-right')}>
            {!mine && <span className="mr-2 text-sm font-bold text-text">{author.displayName}</span>}
            <span className="tabular">{formatTime(msg.createdAt)}</span>
          </p>
        )}
        {(msg.starred || (msg.retention !== 'KEEP' && !msg.deletedAt)) && (
          <p className={cn('mb-1 flex items-center gap-1.5 px-1 text-[11px] text-muted', mine && 'flex-row-reverse')}>
            {msg.starred && <Star className="h-3 w-3 fill-accent text-accent drop-shadow-[0_0_4px_rgb(111_180_255/0.9)]" aria-label="Starred" />}
            {msg.retention === 'AFTER_SEEN_24H' && !msg.starred && (
              <span className="flex items-center gap-1" title="Deleted 24 hours after it is seen">
                <Hourglass className="h-3 w-3 text-violet" /> {msg.expiresAt ? `until ${formatTime(msg.expiresAt)}` : '24h after seen'}
              </span>
            )}
            {msg.retention === 'DISAPPEARING' && !msg.starred && (
              <span className="flex items-center gap-1" title="Disappears after it is seen">
                <EyeOff className="h-3 w-3 text-pink" /> disappearing
              </span>
            )}
          </p>
        )}
        <div className={cn('transition-opacity', msg.pending && 'opacity-70')}>{content}</div>
        {msg.failed && (
          <p className="mt-1 flex items-center gap-1 text-xs text-dnd">
            <AlertCircle className="h-3.5 w-3.5" /> Failed to send
          </p>
        )}
        {seen && (
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-1 px-1 text-xs font-semibold text-accent [text-shadow:0_0_10px_rgb(111_180_255/0.7)]">
            Seen
          </motion.p>
        )}
      </div>

      {/* Hover / long-press actions */}
      {!msg.deletedAt && !msg.pending && (
        <div
          className={cn(
            'glass-strong neon-edge flex items-center gap-0.5 self-center rounded-xl p-0.5 shadow-lg transition',
            menu ? 'opacity-100' : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100',
          )}
        >
          {msg.type !== 'VIEW_ONCE' && (
            <IconBtn label={msg.starred ? 'Unstar' : 'Star'} active={msg.starred} onClick={() => void toggleStar(msg).then(() => setMenu(false))}>
              <Star className={cn('h-3.5 w-3.5', msg.starred && 'fill-current')} />
            </IconBtn>
          )}
          {isText && (
            <IconBtn label="Copy" onClick={() => void navigator.clipboard.writeText(p.text).then(() => setMenu(false))}>
              <Copy className="h-3.5 w-3.5" />
            </IconBtn>
          )}
          {mine && (
            <IconBtn label="Delete" danger onClick={() => void remove(msg.id, msg.conversationId)}>
              <Trash2 className="h-3.5 w-3.5" />
            </IconBtn>
          )}
        </div>
      )}
      <AnimatePresence />
    </motion.div>
  );
});

function IconBtn({ children, label, onClick, danger, active }: { children: React.ReactNode; label: string; onClick(): void; danger?: boolean; active?: boolean }) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn('rounded-lg p-2.5 transition hover:bg-elevated sm:p-1.5', active ? 'text-accent' : 'text-muted', danger ? 'hover:text-dnd' : 'hover:text-text')}
    >
      {children}
    </button>
  );
}

function Bubble({ children, mine, muted }: { children: React.ReactNode; mine: boolean; muted?: boolean }) {
  return (
    <div
      className={cn(
        'whitespace-pre-wrap break-words rounded-2xl px-4 py-2 text-base leading-relaxed transition-transform duration-200 hover:-translate-y-px',
        muted
          ? 'border border-line bg-transparent italic text-muted'
          : mine
            ? 'bubble-mine rounded-br-md'
            : 'bubble-theirs rounded-bl-md text-text',
      )}
    >
      {children}
    </div>
  );
}

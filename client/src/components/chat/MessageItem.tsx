import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Copy, Lock, Trash2 } from 'lucide-react';
import { memo, useRef, useState } from 'react';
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

export const MessageItem = memo(function MessageItem({ msg, mine, groupStart, author, seen }: Props) {
  const [menu, setMenu] = useState(false);
  const remove = useChat((s) => s.remove);
  const press = useRef<number | undefined>(undefined);
  const p = msg.payload;
  const isText = p?.t === 'text';
  const emojiOnly = isText && EMOJI_ONLY.test(p.text) && !/^\d+$/.test(p.text.trim());

  // Long-press on touch opens the action menu.
  const touch = {
    onTouchStart: () => (press.current = window.setTimeout(() => setMenu(true), 450)),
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
      layout="position"
      initial={{ opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 500, damping: 38 }}
      className={cn('group relative flex items-end gap-2.5 px-3 sm:px-6', mine ? 'flex-row-reverse' : 'flex-row', groupStart ? 'mt-5' : 'mt-1')}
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
        <div className={cn('transition-opacity', msg.pending && 'opacity-70')}>{content}</div>
        {msg.failed && (
          <p className="mt-1 flex items-center gap-1 text-xs text-dnd">
            <AlertCircle className="h-3.5 w-3.5" /> Failed to send
          </p>
        )}
        {seen && (
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-1 px-1 text-xs text-muted">
            Seen
          </motion.p>
        )}
      </div>

      {/* Hover / long-press actions */}
      {!msg.deletedAt && !msg.pending && (
        <div
          className={cn(
            'flex items-center gap-0.5 self-center rounded-xl border border-line bg-panel p-0.5 shadow-lg transition',
            menu ? 'opacity-100' : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100',
          )}
        >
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

function IconBtn({ children, label, onClick, danger }: { children: React.ReactNode; label: string; onClick(): void; danger?: boolean }) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn('rounded-lg p-1.5 text-muted transition hover:bg-elevated', danger ? 'hover:text-dnd' : 'hover:text-text')}
    >
      {children}
    </button>
  );
}

function Bubble({ children, mine, muted }: { children: React.ReactNode; mine: boolean; muted?: boolean }) {
  return (
    <div
      className={cn(
        'whitespace-pre-wrap break-words rounded-2xl px-4 py-2 text-base leading-relaxed',
        muted
          ? 'border border-line bg-transparent italic text-muted'
          : mine
            ? 'rounded-br-md bg-accent text-on-accent'
            : 'rounded-bl-md bg-elevated text-text',
      )}
    >
      {children}
    </div>
  );
}

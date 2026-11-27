import { AnimatePresence, motion } from 'framer-motion';
import { Eye, EyeOff, Flame, Loader2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePrivacyShield } from '../../hooks/usePrivacyShield';
import { ApiError } from '../../lib/api';
import { cn } from '../../lib/format';
import { openViewOnce } from '../../lib/media';
import { getSocket } from '../../lib/socket';
import type { ChatMessage, MediaPayload } from '../../lib/types';
import { useChat } from '../../store/chat';
import { toast } from '../../store/toast';
import { Watermark } from './Watermark';

const VIEW_SECONDS = 10;

export function ViewOnceMessage({ msg, mine }: { msg: ChatMessage; mine: boolean }) {
  const [viewing, setViewing] = useState(false);
  const opened = !!msg.viewedAt || (!msg.hasMedia && !msg.pending);
  const canOpen = !mine && !opened && msg.payload?.t === 'image';

  const label = mine
    ? msg.pending
      ? 'Sending…'
      : opened
        ? 'Opened'
        : 'Delivered'
    : opened
      ? 'Opened'
      : 'Tap to view';

  return (
    <>
      <motion.button
        whileTap={canOpen ? { scale: 0.97 } : undefined}
        disabled={!canOpen}
        onClick={() => setViewing(true)}
        className={cn(
          'flex items-center gap-3 rounded-2xl border px-4 py-3 text-left transition',
          opened ? 'border-line bg-panel-2 text-muted' : 'border-accent/40 bg-accent/10',
          canOpen && 'hover:bg-accent/20',
        )}
      >
        <span
          className={cn(
            'flex h-9 w-9 items-center justify-center rounded-full',
            opened ? 'bg-elevated' : 'bg-accent text-on-accent',
          )}
        >
          {opened ? <EyeOff className="h-4 w-4" /> : canOpen ? <Eye className="h-4 w-4" /> : <Flame className="h-4 w-4" />}
        </span>
        <span>
          <span className="block text-sm font-semibold">View-once photo</span>
          <span className="block text-xs text-muted">{label}</span>
        </span>
      </motion.button>
      {viewing && msg.payload?.t === 'image' && (
        <ViewOnceViewer msg={msg} payload={msg.payload} onClose={() => setViewing(false)} />
      )}
    </>
  );
}

function ViewOnceViewer({ msg, payload, onClose }: { msg: ChatMessage; payload: MediaPayload; onClose(): void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [left, setLeft] = useState(VIEW_SECONDS);
  const patch = useChat((s) => s.patchMessage);
  const shielded = usePrivacyShield(() =>
    getSocket().emit('capture:attempt', { to: msg.senderId, messageId: msg.id }),
  );

  useEffect(() => {
    let objectUrl: string | null = null;
    openViewOnce(msg, payload)
      .then((u) => {
        objectUrl = u;
        setUrl(u);
      })
      .catch((e) => {
        toast({ title: e instanceof ApiError && e.status === 410 ? 'Already opened' : 'Could not open photo', tone: 'error' });
        onClose();
      })
      .finally(() => patch(msg.conversationId, msg.id, { viewedAt: new Date().toISOString(), hasMedia: false }));
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl); // nothing is left in memory once closed
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!url) return;
    const t = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(t);
  }, [url]);

  useEffect(() => {
    if (left <= 0) onClose();
  }, [left, onClose]);

  return createPortal(
    <AnimatePresence>
      <motion.div
        className="protected fixed inset-0 z-[70] flex flex-col items-center justify-center bg-black"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="absolute inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-10 flex items-center gap-3 px-4">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/20">
            <motion.div
              className="h-full bg-white"
              initial={{ width: '100%' }}
              animate={{ width: url ? '0%' : '100%' }}
              transition={{ duration: VIEW_SECONDS, ease: 'linear' }}
            />
          </div>
          <button aria-label="Close" className="rounded-full bg-white/10 p-2">
            <X className="h-5 w-5" />
          </button>
        </div>

        {url ? (
          <motion.div
            className="relative"
            initial={{ scale: 0.92, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 26 }}
          >
            <img
              src={url}
              alt=""
              draggable={false}
              className={cn('max-h-[88dvh] max-w-[100vw] object-contain transition duration-150', shielded && 'blur-3xl')}
            />
            <Watermark opacity={0.14} />
          </motion.div>
        ) : (
          <Loader2 className="h-8 w-8 animate-spin text-white/70" />
        )}

        {shielded && url && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-white/80">Hidden for privacy</div>
        )}
        <p className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] text-xs text-white/60">
          View once · disappears in {Math.max(0, left)}s · tap to close
        </p>
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
}

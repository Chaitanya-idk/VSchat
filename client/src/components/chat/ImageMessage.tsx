import { AnimatePresence, motion } from 'framer-motion';
import { ImageOff, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { loadImage } from '../../lib/media';
import type { ChatMessage, MediaPayload } from '../../lib/types';
import { localPreviews } from '../../store/chat';
import { Watermark } from './Watermark';

const block = (e: React.SyntheticEvent) => e.preventDefault();

export function ImageMessage({ msg, payload }: { msg: ChatMessage; payload: MediaPayload }) {
  const [url, setUrl] = useState<string | null>(localPreviews.get(msg.id) ?? null);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (url || msg.pending || !msg.hasMedia) return;
    let live = true;
    loadImage(msg, payload)
      .then((u) => live && setUrl(u))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [msg, payload, url]);

  const maxW = 300;
  const ratio = payload.h / payload.w || 1;
  const w = Math.min(maxW, payload.w);
  const h = Math.min(w * ratio, 360);

  return (
    <>
      <button
        onClick={() => url && setOpen(true)}
        onContextMenu={block}
        className="protected relative block max-w-[70vw] overflow-hidden rounded-2xl bg-elevated"
        style={{ width: h === 360 ? 360 / ratio : w, height: h }}
      >
        {url ? (
          <motion.img
            src={url}
            alt={payload.caption ?? 'Photo'}
            draggable={false}
            initial={{ opacity: 0, scale: 1.04, filter: 'blur(12px)' }}
            animate={{ opacity: msg.pending ? 0.6 : 1, scale: 1, filter: 'blur(0px)' }}
            transition={{ duration: 0.35 }}
            className="h-full w-full object-cover"
          />
        ) : error || !msg.hasMedia ? (
          <span className="flex h-full w-full flex-col items-center justify-center gap-1 text-xs text-muted">
            <ImageOff className="h-5 w-5" /> Image unavailable
          </span>
        ) : (
          <span className="absolute inset-0 animate-pulse bg-elevated" />
        )}
      </button>

      {createPortal(
        <AnimatePresence>
          {open && url && (
            <motion.div
              className="protected fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4 backdrop-blur"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
              onContextMenu={block}
            >
              <button className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] rounded-full bg-white/10 p-2" aria-label="Close">
                <X className="h-5 w-5" />
              </button>
              <motion.div
                className="relative overflow-hidden rounded-2xl"
                initial={{ scale: 0.9 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0.95 }}
                transition={{ type: 'spring', stiffness: 300, damping: 28 }}
              >
                <img src={url} alt="" draggable={false} className="max-h-[85dvh] max-w-[92vw] object-contain" />
                <Watermark opacity={0.07} />
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}

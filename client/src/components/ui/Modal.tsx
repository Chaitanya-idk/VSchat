import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../lib/format';

interface Props {
  open: boolean;
  onClose(): void;
  children: ReactNode;
  className?: string;
  hideClose?: boolean;
}

/** Centered dialog on desktop, bottom sheet on mobile. */
export function Modal({ open, onClose, children, className, hideClose }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#02040a]/70 backdrop-blur-sm sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            style={{ transformPerspective: 1100 }}
            initial={{ y: 40, opacity: 0, scale: 0.94, rotateX: 14 }}
            animate={{ y: 0, opacity: 1, scale: 1, rotateX: 0 }}
            exit={{ y: 30, opacity: 0, scale: 0.96, rotateX: 8 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            className={cn(
              'glass-strong neon-edge relative max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)] shadow-[0_30px_90px_-20px_rgb(0_0_0/0.9),0_0_60px_-30px_rgb(111_180_255/0.6)] scroll-thin sm:max-w-lg sm:rounded-3xl',
              className,
            )}
          >
            <div aria-hidden className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-white/20 sm:hidden" />
            {!hideClose && (
              <button
                onClick={onClose}
                aria-label="Close"
                className="absolute right-3 top-3 z-10 rounded-full bg-black/40 p-2 text-white/80 transition hover:bg-black/60 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

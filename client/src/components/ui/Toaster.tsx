import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { useToasts } from '../../store/toast';

const icons = {
  info: <Info className="h-5 w-5 text-accent-2" />,
  success: <CheckCircle2 className="h-5 w-5 text-online" />,
  error: <XCircle className="h-5 w-5 text-dnd" />,
  warn: <AlertTriangle className="h-5 w-5 text-idle" />,
};

export function Toaster() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[max(1rem,env(safe-area-inset-top))] z-[100] flex flex-col items-center gap-2 px-4">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.button
            key={t.id}
            layout
            initial={{ opacity: 0, y: -20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            onClick={() => dismiss(t.id)}
            className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-line bg-elevated px-4 py-3 text-left shadow-[0_12px_32px_-8px_rgb(0_0_0/0.55)]"
          >
            {icons[t.tone ?? 'info']}
            <div className="min-w-0">
              <p className="text-sm font-semibold">{t.title}</p>
              {t.body && <p className="mt-0.5 text-xs text-muted">{t.body}</p>}
            </div>
          </motion.button>
        ))}
      </AnimatePresence>
    </div>
  );
}

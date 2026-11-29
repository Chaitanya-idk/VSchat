import { AnimatePresence, motion } from 'framer-motion';
import { Flame, ImagePlus, Loader2, SendHorizontal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/format';
import { getSocket } from '../../lib/socket';
import { useChat } from '../../store/chat';
import { toast } from '../../store/toast';

const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

export function Composer({ friendId, friendName }: { friendId: string; friendName: string }) {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [viewOnce, setViewOnce] = useState(false);
  const [sending, setSending] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const lastTyping = useRef(0);
  const { sendText, sendImage } = useChat();

  // Auto-grow textarea
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  useEffect(() => {
    setText('');
    clearFile();
    if (!coarse) ta.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [friendId]);

  function clearFile() {
    if (preview) URL.revokeObjectURL(preview);
    setFile(null);
    setPreview(null);
    setViewOnce(false);
  }

  function pick(f?: File | null) {
    if (!f) return;
    if (!f.type.startsWith('image/')) return toast({ title: 'Only images can be sent for now', tone: 'warn' });
    if (preview) URL.revokeObjectURL(preview);
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }

  function typing(value: string) {
    setText(value);
    const now = Date.now();
    if (value && now - lastTyping.current > 2500) {
      lastTyping.current = now;
      getSocket().emit('typing', { to: friendId, typing: true });
    }
  }

  async function send() {
    const body = text.trim();
    if (sending || (!body && !file)) return;
    setSending(true);
    lastTyping.current = 0;
    getSocket().emit('typing', { to: friendId, typing: false });
    try {
      if (file) {
        const f = file;
        const once = viewOnce;
        clearFile();
        setText('');
        await sendImage(friendId, f, once, body || undefined);
      } else {
        setText('');
        await sendText(friendId, body);
      }
    } catch (e) {
      toast({ title: 'Could not send', body: (e as Error).message, tone: 'error' });
    } finally {
      setSending(false);
      if (!coarse) ta.current?.focus();
    }
  }

  const canSend = !!text.trim() || !!file;

  return (
    <div className="px-3 pb-3 sm:px-5 sm:pb-5">
      <AnimatePresence>
        {file && preview && (
          <motion.div
            initial={{ opacity: 0, y: 10, height: 0 }}
            animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: 10, height: 0 }}
            className="overflow-hidden"
          >
            <div className="glass neon-edge mb-2 flex items-center gap-3 rounded-2xl p-2">
              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl">
                <img src={preview} alt="" className={cn('h-full w-full object-cover transition', viewOnce && 'blur-sm')} />
                {viewOnce && (
                  <Flame className="absolute inset-0 m-auto h-7 w-7 text-white drop-shadow" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{file.name}</p>
                <button
                  onClick={() => setViewOnce((v) => !v)}
                  className={cn(
                    'mt-2 flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold transition',
                    viewOnce ? 'bg-pink text-white shadow-[0_0_18px_-2px_var(--color-pink)]' : 'bg-elevated text-muted hover:text-text',
                  )}
                >
                  <Flame className="h-3.5 w-3.5" /> {viewOnce ? 'View once: on' : 'View once: off'}
                </button>
              </div>
              <button onClick={clearFile} aria-label="Remove image" className="self-start rounded-full p-1.5 text-muted hover:bg-elevated hover:text-text">
                <X className="h-4 w-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="glass neon-edge flex items-end gap-2 rounded-2xl px-2 py-1.5 shadow-[0_10px_40px_-15px_rgb(0_0_0/0.9)] transition-shadow duration-300 focus-within:shadow-[0_0_0_1px_rgb(111_180_255/0.5),0_0_40px_-8px_rgb(111_180_255/0.55),0_0_80px_-20px_rgb(139_123_255/0.6)]">
        <button
          onClick={() => fileInput.current?.click()}
          aria-label="Attach image"
          className="mb-0.5 rounded-full p-2 text-muted transition hover:bg-accent/10 hover:text-accent"
        >
          <ImagePlus className="h-5 w-5" />
        </button>
        <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ''))} />
        <textarea
          ref={ta}
          rows={1}
          value={text}
          onChange={(e) => typing(e.target.value)}
          onPaste={(e) => {
            const f = Array.from(e.clipboardData.files).find((x) => x.type.startsWith('image/'));
            if (f) {
              e.preventDefault();
              pick(f);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !coarse) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder={file ? 'Add a caption…' : `Message ${friendName}`}
          maxLength={4000}
          className="focus-visible:outline-none scroll-thin max-h-[180px] min-h-[40px] flex-1 resize-none bg-transparent py-2.5 text-base leading-5 outline-none placeholder:text-muted"
        />
        <motion.button
          onClick={() => void send()}
          aria-label="Send"
          animate={{ scale: canSend ? 1 : 0.85, opacity: canSend ? 1 : 0.4 }}
          whileTap={{ scale: 0.9 }}
          disabled={!canSend}
          className="btn-neon mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizontal className="h-4 w-4" />}
        </motion.button>
      </div>
    </div>
  );
}

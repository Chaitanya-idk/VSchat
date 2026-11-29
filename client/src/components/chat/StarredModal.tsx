import { useInfiniteQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Image, Loader2, Phone, Star } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { formatShort } from '../../lib/format';
import { queryClient } from '../../lib/queryClient';
import type { PublicUser, StarredItem } from '../../lib/types';
import { useAuth } from '../../store/auth';
import { decryptWire, useChat } from '../../store/chat';
import { toast } from '../../store/toast';
import { Avatar } from '../ui/Avatar';
import { Modal } from '../ui/Modal';
import { callLabel } from './CallLog';

type Page = { stars: StarredItem[]; next: { before: string; beforeId: string } | null };

/** Starred messages for one chat, opened from the chat header. */
export function StarredModal({ friend, open, onClose }: { friend: PublicUser; open: boolean; onClose(): void }) {
  return (
    <Modal open={open} onClose={onClose} className="sm:max-w-lg">
      <div className="p-5">{open && <StarredList friend={friend} onClose={onClose} />}</div>
    </Modal>
  );
}

/**
 * My starred messages in this chat, newest star first. Stars are private: the other
 * person has their own list. Pages of 30 come from a keyset cursor; only ciphertext
 * is cached, and each row decrypts itself when it renders.
 */
function StarredList({ friend, onClose }: { friend: PublicUser; onClose(): void }) {
  const q = useInfiniteQuery({
    queryKey: ['stars', friend.id],
    initialPageParam: null as Page['next'],
    queryFn: ({ pageParam }) =>
      api<Page>(`/api/stars?friendId=${encodeURIComponent(friend.id)}&limit=30${pageParam ? `&before=${encodeURIComponent(pageParam.before)}&beforeId=${encodeURIComponent(pageParam.beforeId)}` : ''}`),
    getNextPageParam: (last) => last.next,
    staleTime: 0,
  });
  const items = q.data?.pages.flatMap((p) => p.stars) ?? [];

  // Load the next page when the sentinel scrolls into view.
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage(), {
      rootMargin: '200px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, [q.hasNextPage, q.isFetchingNextPage, q.fetchNextPage]);

  return (
    <div>
      <h2 className="text-xl font-extrabold">
        Starred <span className="text-neon">messages</span>
      </h2>
      <p className="mt-1 text-sm text-muted">
        Your stars in this chat. Only you can see them. Tap one to jump to it; starred messages are kept even in disappearing chats.
      </p>

      <div className="mt-4 space-y-1.5">
        {q.isLoading &&
          [0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-accent/10" />)}
        {!q.isLoading && !items.length && (
          <div className="py-14 text-center">
            <Star className="mx-auto h-10 w-10 text-accent/60 drop-shadow-[0_0_12px_rgb(111_180_255/0.6)]" />
            <p className="mt-4 font-semibold">No starred messages in this chat</p>
            <p className="mt-1 text-sm text-muted">Hover a message (or long-press on your phone) and tap the star.</p>
          </div>
        )}
        {items.map((it, i) => (
          <StarRow key={it.message.id} item={it} friend={friend} index={i} onOpen={onClose} />
        ))}
        <div ref={sentinel} className="flex h-10 items-center justify-center">
          {q.isFetchingNextPage && <Loader2 className="h-5 w-5 animate-spin text-muted" />}
        </div>
      </div>
    </div>
  );
}

const StarRow = memo(function StarRow({ item, friend, index, onOpen }: { item: StarredItem; friend: PublicUser; index: number; onOpen(): void }) {
  const me = useAuth((s) => s.me)!;
  const jumpTo = useChat((s) => s.jumpTo);
  const mine = item.message.senderId === me.id;
  const [preview, setPreview] = useState<{ text: string; icon?: 'image' | 'call' } | null>(null);

  useEffect(() => {
    let live = true;
    const m = item.message;
    if (m.deletedAt) return setPreview({ text: 'Message deleted' });
    void decryptWire(m).then((d) => {
      if (!live) return;
      const p = d.payload;
      if (!p) setPreview({ text: 'Unable to decrypt' });
      else if (p.t === 'text') setPreview({ text: p.text });
      else if (p.t === 'image') setPreview({ text: p.caption || 'Photo', icon: 'image' });
      else setPreview({ text: callLabel(p, mine), icon: 'call' });
    });
    return () => {
      live = false;
    };
  }, [item.message, mine]);

  async function unstar(e: React.MouseEvent) {
    e.stopPropagation();
    await api(`/api/messages/${item.message.id}/star`, { method: 'DELETE' }).catch(() => {});
    void queryClient.invalidateQueries({ queryKey: ['stars'] });
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index % 30, 10) * 0.025 }}
      role="button"
      tabIndex={0}
      onClick={() => {
        onOpen();
        void jumpTo(friend.id, item.message.id).catch((e) => toast({ title: (e as Error).message, tone: 'warn' }));
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLElement).click()}
      className="group flex cursor-pointer items-start gap-3 rounded-2xl p-3 transition hover:bg-white/[0.05] hover:shadow-[inset_0_0_0_1px_rgb(111_180_255/0.18)]"
    >
      <Avatar user={mine ? me : friend} size={40} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <p className="truncate text-sm font-bold">
            {mine ? 'You' : friend.displayName}
          </p>
          <span className="tabular ml-auto shrink-0 text-xs text-muted">{formatShort(item.message.createdAt)}</span>
        </div>
        <p className="mt-0.5 line-clamp-2 break-words text-sm text-text/85">
          {preview?.icon === 'image' && <Image className="mr-1 inline h-3.5 w-3.5 text-muted" />}
          {preview?.icon === 'call' && <Phone className="mr-1 inline h-3.5 w-3.5 text-muted" />}
          {preview?.text ?? '…'}
        </p>
      </div>
      <button onClick={unstar} aria-label="Unstar" title="Unstar" className="rounded-lg p-1.5 text-accent transition hover:bg-accent/10">
        <Star className="h-4 w-4 fill-current" />
      </button>
    </motion.div>
  );
});

import { create } from 'zustand';
import { api } from '../lib/api';
import { conversationId, conversationKey, decryptJSON, encryptFile, encryptJSON } from '../lib/crypto';
import { prepareImage } from '../lib/media';
import { queryClient } from '../lib/queryClient';
import type { CallPayload, ChatMessage, FriendsResponse, Payload, PublicUser, WireMessage } from '../lib/types';
import { useAuth } from './auth';

interface Conv {
  messages: ChatMessage[];
  hasMore: boolean; // older messages exist on the server
  hasNewer: boolean; // newer messages exist (we jumped back in time and are not at "now")
  loaded: boolean;
  loading: boolean;
  /** Message to scroll to and highlight; nonce re-triggers a jump to the same id. */
  focus: { id: string; nonce: number } | null;
}

/**
 * At most this many messages are held per chat. Scrolling far in one direction
 * drops pages from the other end (they are re-fetched if you scroll back), so a
 * long session or a jump years back never grows memory without bound.
 */
const WINDOW = 240;
type Page = { messages: WireMessage[]; hasMore?: boolean; hasNewer?: boolean };

interface ChatState {
  convs: Record<string, Conv>;
  typing: Record<string, number>; // friendId → timestamp of last typing ping
  unread: Record<string, number>;
  readUpTo: Record<string, string>; // friendId → time they last read my messages
  activeFriend: string | null;
  setActive(friendId: string | null): void;
  load(friendId: string): Promise<void>;
  loadOlder(friendId: string): Promise<void>;
  loadNewer(friendId: string): Promise<void>;
  jumpTo(friendId: string, messageId: string): Promise<void>;
  jumpToPresent(friendId: string): Promise<void>;
  clearFocus(convId: string): void;
  toggleStar(msg: ChatMessage): Promise<void>;
  removeIds(convId: string, ids: string[]): void;
  leave(friendId: string): void;
  sendText(friendId: string, text: string): Promise<void>;
  sendImage(friendId: string, file: File, viewOnce: boolean, caption?: string): Promise<void>;
  sendCallLog(friendId: string, payload: CallPayload): Promise<void>;
  remove(id: string, convId: string): Promise<void>;
  receive(m: WireMessage): Promise<void>;
  patchMessage(convId: string, id: string, patch: Partial<ChatMessage>): void;
  setTyping(friendId: string, typing: boolean): void;
  setUnread(map: Record<string, number>): void;
  setReadUpTo(friendId: string, at: string): void;
}

export function getFriend(id: string): PublicUser | undefined {
  return queryClient.getQueryData<FriendsResponse>(['friends'])?.friends.find((f) => f.id === id);
}

export async function keyFor(friendId: string) {
  const { me, privateKey } = useAuth.getState();
  const friend = getFriend(friendId);
  if (!me || !privateKey || !friend) throw new Error('Missing keys');
  const convId = conversationId(me.id, friendId);
  return { convId, key: await conversationKey(privateKey, friend.publicKey, convId), me };
}

export async function decryptWire(m: WireMessage): Promise<ChatMessage> {
  if (!m.ciphertext || m.deletedAt) return { ...m, payload: null };
  const me = useAuth.getState().me!;
  const friendId = m.senderId === me.id ? m.recipientId : m.senderId;
  try {
    const { key } = await keyFor(friendId);
    return { ...m, payload: await decryptJSON<Payload>(key, m.conversationId, m.ciphertext, m.iv) };
  } catch {
    return { ...m, payload: null };
  }
}

const emptyConv: Conv = { messages: [], hasMore: true, hasNewer: false, loaded: false, loading: false, focus: null };

export const useChat = create<ChatState>((set, get) => {
  const upd = (convId: string, fn: (c: Conv) => Partial<Conv>) =>
    set((s) => {
      const c = s.convs[convId] ?? emptyConv;
      return { convs: { ...s.convs, [convId]: { ...c, ...fn(c) } } };
    });

  const insert = (convId: string, msg: ChatMessage) =>
    upd(convId, (c) => {
      if (c.messages.some((m) => m.id === msg.id)) return {};
      return { messages: [...c.messages, msg].sort((a, b) => a.createdAt.localeCompare(b.createdAt)) };
    });

  const touchConversations = () => queryClient.invalidateQueries({ queryKey: ['conversations'] });

  async function sendWire(temp: ChatMessage, body: object) {
    try {
      const { message } = await api<{ message: WireMessage }>('/api/messages', { method: 'POST', body });
      const preview = localPreviews.get(temp.id);
      if (preview) localPreviews.set(message.id, preview);
      // Swap the optimistic bubble for the real one (if the socket echo didn't already add it).
      upd(temp.conversationId, (c) => {
        const without = c.messages.filter((m) => m.id !== temp.id);
        if (without.some((m) => m.id === message.id)) return { messages: without };
        return {
          messages: [...without, { ...message, payload: temp.payload }].sort((a, b) =>
            a.createdAt.localeCompare(b.createdAt),
          ),
        };
      });
      touchConversations();
    } catch {
      get().patchMessage(temp.conversationId, temp.id, { pending: false, failed: true });
    }
  }

  return {
    convs: {},
    typing: {},
    unread: {},
    readUpTo: {},
    activeFriend: null,

    setActive(friendId) {
      if (friendId) {
        clearTimeout(pendingLeave.get(friendId));
        pendingLeave.delete(friendId);
      }
      set({ activeFriend: friendId });
      if (friendId && get().unread[friendId]) {
        set((s) => ({ unread: { ...s.unread, [friendId]: 0 } }));
        void api(`/api/messages/${friendId}/read`, { method: 'POST' }).catch(() => {});
      }
    },

    async load(friendId) {
      const me = useAuth.getState().me!;
      const convId = conversationId(me.id, friendId);
      const c = get().convs[convId];
      if (c?.loaded || c?.loading) return;
      upd(convId, () => ({ loading: true }));
      try {
        const res = await api<{ messages: WireMessage[]; hasMore: boolean }>(`/api/messages/${friendId}`);
        const messages = await Promise.all(res.messages.map(decryptWire));
        upd(convId, () => ({ messages, hasMore: res.hasMore, hasNewer: false, loaded: true, loading: false }));
      } catch {
        upd(convId, () => ({ loading: false }));
      }
    },

    async loadOlder(friendId) {
      const me = useAuth.getState().me!;
      const convId = conversationId(me.id, friendId);
      const c = get().convs[convId];
      if (!c?.hasMore || c.loading || !c.messages.length) return;
      upd(convId, () => ({ loading: true }));
      try {
        const before = encodeURIComponent(c.messages[0].createdAt);
        const res = await api<{ messages: WireMessage[]; hasMore: boolean }>(`/api/messages/${friendId}?before=${before}`);
        const older = await Promise.all(res.messages.map(decryptWire));
        upd(convId, (cur) => {
          const all = [...older, ...cur.messages];
          // Over the window: drop the newest end; it is re-fetched when scrolling back down.
          const trimmed = all.length > WINDOW;
          return { messages: trimmed ? all.slice(0, WINDOW) : all, hasMore: res.hasMore, hasNewer: cur.hasNewer || trimmed, loading: false };
        });
      } catch {
        upd(convId, () => ({ loading: false }));
      }
    },

    async loadNewer(friendId) {
      const me = useAuth.getState().me!;
      const convId = conversationId(me.id, friendId);
      const c = get().convs[convId];
      if (!c?.hasNewer || c.loading || !c.messages.length) return;
      upd(convId, () => ({ loading: true }));
      try {
        const after = encodeURIComponent(c.messages.at(-1)!.createdAt);
        const res = await api<Page>(`/api/messages/${friendId}?after=${after}`);
        const newer = await Promise.all(res.messages.map(decryptWire));
        upd(convId, (cur) => {
          const seen = new Set(cur.messages.map((m) => m.id));
          const all = [...cur.messages, ...newer.filter((m) => !seen.has(m.id))];
          const trimmed = all.length > WINDOW;
          return { messages: trimmed ? all.slice(-WINDOW) : all, hasNewer: !!res.hasNewer, hasMore: cur.hasMore || trimmed, loading: false };
        });
      } catch {
        upd(convId, () => ({ loading: false }));
      }
    },

    async jumpTo(friendId, messageId) {
      const me = useAuth.getState().me!;
      const convId = conversationId(me.id, friendId);
      const c = get().convs[convId];
      // Already on screen: just scroll to it.
      if (c?.messages.some((m) => m.id === messageId)) {
        upd(convId, () => ({ focus: { id: messageId, nonce: Date.now() } }));
        return;
      }
      upd(convId, () => ({ loading: true }));
      try {
        const res = await api<Page>(`/api/messages/${friendId}/around/${messageId}`);
        const messages = await Promise.all(res.messages.map(decryptWire));
        upd(convId, () => ({
          messages,
          hasMore: !!res.hasMore,
          hasNewer: !!res.hasNewer,
          loaded: true,
          loading: false,
          focus: { id: messageId, nonce: Date.now() },
        }));
      } catch (e) {
        upd(convId, () => ({ loading: false }));
        throw e;
      }
    },

    async jumpToPresent(friendId) {
      const me = useAuth.getState().me!;
      const convId = conversationId(me.id, friendId);
      set((s) => ({ convs: { ...s.convs, [convId]: emptyConv } }));
      await get().load(friendId);
    },

    clearFocus(convId) {
      upd(convId, () => ({ focus: null }));
    },

    async toggleStar(msg) {
      const starred = !msg.starred;
      get().patchMessage(msg.conversationId, msg.id, { starred });
      try {
        await api(`/api/messages/${msg.id}/star`, { method: starred ? 'POST' : 'DELETE' });
        void queryClient.invalidateQueries({ queryKey: ['stars'] });
      } catch {
        get().patchMessage(msg.conversationId, msg.id, { starred: !starred });
      }
    },

    removeIds(convId, ids) {
      const gone = new Set(ids);
      upd(convId, (c) => ({ messages: c.messages.filter((m) => !gone.has(m.id)) }));
      touchConversations();
    },

    leave(friendId) {
      // Short grace period: re-entering the same chat (or React re-mounting it) cancels the leave.
      clearTimeout(pendingLeave.get(friendId));
      pendingLeave.set(
        friendId,
        window.setTimeout(() => {
          pendingLeave.delete(friendId);
          if (get().activeFriend !== friendId) void api(`/api/messages/${friendId}/leave`, { method: 'POST' }).catch(() => {});
        }, 1500),
      );
    },

    async sendText(friendId, text) {
      const { convId, key, me } = await keyFor(friendId);
      const payload: Payload = { t: 'text', text };
      const temp = optimistic(convId, me.id, friendId, 'TEXT', payload);
      insert(convId, temp);
      const { ciphertext, iv } = await encryptJSON(key, convId, payload);
      await sendWire(temp, { to: friendId, type: 'TEXT', ciphertext, iv });
    },

    async sendImage(friendId, file, viewOnce, caption) {
      const { convId, key, me } = await keyFor(friendId);
      const img = await prepareImage(file);
      const { blob, fileKey, fileIv } = await encryptFile(img.data);
      const payload: Payload = {
        t: 'image',
        fileKey,
        fileIv,
        mime: img.mime,
        w: img.w,
        h: img.h,
        size: img.data.byteLength,
        ...(caption ? { caption } : {}),
      };
      const type = viewOnce ? 'VIEW_ONCE' : 'IMAGE';
      const temp = optimistic(convId, me.id, friendId, type, payload);
      // Show the local image straight away while the upload runs.
      if (!viewOnce) localPreviews.set(temp.id, URL.createObjectURL(new Blob([img.data], { type: img.mime })));
      insert(convId, temp);
      try {
        const { mediaPath } = await api<{ mediaPath: string }>('/api/media', { method: 'POST', body: blob });
        const { ciphertext, iv } = await encryptJSON(key, convId, payload);
        await sendWire(temp, { to: friendId, type, ciphertext, iv, mediaPath });
      } catch {
        get().patchMessage(convId, temp.id, { pending: false, failed: true });
      }
    },

    async sendCallLog(friendId, payload) {
      const { convId, key, me } = await keyFor(friendId);
      const temp = optimistic(convId, me.id, friendId, 'CALL', payload);
      insert(convId, temp);
      const { ciphertext, iv } = await encryptJSON(key, convId, payload);
      await sendWire(temp, { to: friendId, type: 'CALL', ciphertext, iv });
    },

    async remove(id, convId) {
      get().patchMessage(convId, id, { deletedAt: new Date().toISOString(), payload: null });
      await api(`/api/messages/${id}`, { method: 'DELETE' }).catch(() => {});
      touchConversations();
    },

    async receive(m) {
      const me = useAuth.getState().me;
      if (!me) return;
      const friendId = m.senderId === me.id ? m.recipientId : m.senderId;
      const dm = await decryptWire(m);
      // Viewing an older stretch (after a jump): don't splice "now" onto it; it loads when they scroll down.
      if (!get().convs[m.conversationId]?.hasNewer) {
        // Our own echo from another tab/device: replace any matching optimistic message.
        upd(m.conversationId, (c) => ({
          messages: c.messages.filter((x) => !(x.pending && x.senderId === m.senderId && sameContent(x, dm))),
        }));
        insert(m.conversationId, dm);
      }
      touchConversations();
      if (m.senderId !== me.id) {
        get().setTyping(friendId, false);
        if (get().activeFriend === friendId && document.visibilityState === 'visible') {
          void api(`/api/messages/${friendId}/read`, { method: 'POST' }).catch(() => {});
        } else {
          set((s) => ({ unread: { ...s.unread, [friendId]: (s.unread[friendId] ?? 0) + 1 } }));
        }
      }
    },

    patchMessage(convId, id, patch) {
      upd(convId, (c) => ({ messages: c.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
    },

    setTyping(friendId, typing) {
      // Auto-expire in case the "stopped typing" event never arrives.
      if (typing) {
        const stamp = Date.now();
        setTimeout(() => get().typing[friendId] === stamp && get().setTyping(friendId, false), 5000);
        set((s) => ({ typing: { ...s.typing, [friendId]: stamp } }));
        return;
      }
      set((s) => {
        const t = { ...s.typing };
        if (typing) t[friendId] = Date.now();
        else delete t[friendId];
        return { typing: t };
      });
    },

    setUnread(map) {
      set({ unread: map });
    },

    setReadUpTo(friendId, at) {
      set((s) => ({ readUpTo: { ...s.readUpTo, [friendId]: at } }));
    },
  };
});

const pendingLeave = new Map<string, number>();

/** Object URLs of images we just sent, so they show without re-downloading. */
export const localPreviews = new Map<string, string>();

function optimistic(convId: string, me: string, to: string, type: ChatMessage['type'], payload: Payload): ChatMessage {
  return {
    id: `tmp-${crypto.randomUUID()}`,
    conversationId: convId,
    senderId: me,
    recipientId: to,
    type,
    ciphertext: '',
    iv: '',
    hasMedia: type === 'IMAGE' || type === 'VIEW_ONCE',
    viewedAt: null,
    readAt: null,
    editedAt: null,
    deletedAt: null,
    retention: 'KEEP',
    expiresAt: null,
    starred: false,
    createdAt: new Date().toISOString(),
    payload,
    pending: true,
  };
}

function sameContent(a: ChatMessage, b: ChatMessage) {
  if (!a.payload || !b.payload) return false;
  if (a.payload.t === 'text' && b.payload.t === 'text') return a.payload.text === b.payload.text;
  if (a.payload.t === 'image' && b.payload.t === 'image') return a.payload.fileKey === b.payload.fileKey;
  if (a.payload.t === 'call' && b.payload.t === 'call') return a.payload.outcome === b.payload.outcome && a.payload.duration === b.payload.duration;
  return false;
}

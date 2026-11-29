import { useEffect } from 'react';
import { queryClient } from '../lib/queryClient';
import { conversationId } from '../lib/crypto';
import { getSocket } from '../lib/socket';
import type { ChatSettings, ConversationSummary, FriendsResponse, PublicUser, Status, WireMessage, WireTask } from '../lib/types';
import { chatSettingsKey, RETENTION } from '../components/chat/ChatSettingsModal';
import { useTasks } from '../store/tasks';
import { useAuth } from '../store/auth';
import { callSocketHandlers } from '../store/call';
import { getFriend, useChat } from '../store/chat';
import { onPartyRelay } from '../store/party';
import { toast } from '../store/toast';

const patchFriend = (id: string, patch: Partial<PublicUser>) =>
  queryClient.setQueryData<FriendsResponse>(['friends'], (d) =>
    d ? { ...d, friends: d.friends.map((f) => (f.id === id ? { ...f, ...patch } : f)) } : d,
  );

/** Wires socket events into the caches/stores. Mounted once inside the app shell. */
export function useRealtime() {
  const ready = useAuth((s) => s.status === 'ready');

  useEffect(() => {
    if (!ready) return;
    const s = getSocket();
    const chat = useChat.getState();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const handlers: Record<string, (p: any) => void> = {
      'message:new': (m: WireMessage) => {
        void chat.receive(m);
        const me = useAuth.getState().me;
        if (m.senderId !== me?.id && document.visibilityState === 'hidden') notify(m.senderId, m.type);
      },
      'message:viewed': (e: { id: string; conversationId: string; viewedAt: string }) =>
        chat.patchMessage(e.conversationId, e.id, { viewedAt: e.viewedAt, hasMedia: false }),
      'message:deleted': (e: { id: string; conversationId: string }) =>
        chat.patchMessage(e.conversationId, e.id, { deletedAt: new Date().toISOString(), payload: null }),
      'messages:read': (e: { by: string; at: string }) => {
        chat.setReadUpTo(e.by, e.at);
        // Their read started the 24-hour clock on my messages: show when each one goes.
        const me = useAuth.getState().me;
        if (!me) return;
        const convId = conversationId(me.id, e.by);
        const expires = new Date(new Date(e.at).getTime() + 24 * 60 * 60 * 1000).toISOString();
        for (const m of useChat.getState().convs[convId]?.messages ?? []) {
          if (m.senderId === me.id && !m.readAt && m.createdAt <= e.at) {
            chat.patchMessage(convId, m.id, { readAt: e.at, ...(m.retention === 'AFTER_SEEN_24H' ? { expiresAt: expires } : {}) });
          }
        }
      },
      'message:expired': (e: { conversationId: string; ids: string[] }) => {
        chat.removeIds(e.conversationId, e.ids);
        void queryClient.invalidateQueries({ queryKey: ['stars'] });
      },
      'chat:settings': (e: ChatSettings & { conversationId: string }) => {
        const me = useAuth.getState().me;
        if (!me) return;
        const [a, b] = e.conversationId.split(':');
        const friendId = a === me.id ? b : a;
        queryClient.setQueryData(chatSettingsKey(friendId), { retention: e.retention, updatedById: e.updatedById, updatedAt: e.updatedAt });
        if (e.updatedById !== me.id) {
          toast({ title: `${getFriend(friendId)?.displayName ?? 'Your friend'} changed the chat setting`, body: RETENTION[e.retention].short, tone: 'info' });
        }
      },
      'task:upsert': (t: WireTask) => void useTasks.getState().applyRemote(t),
      'task:deleted': (e: { id: string; conversationId: string }) => useTasks.getState().applyDeleted(e),
      typing: (e: { from: string; typing: boolean }) => chat.setTyping(e.from, e.typing),
      'presence:update': (e: { userId: string; status: Status }) => patchFriend(e.userId, { status: e.status }),
      'profile:update': (u: PublicUser) => u && patchFriend(u.id, u),
      'friends:changed': (e: { type: string }) => {
        void queryClient.invalidateQueries({ queryKey: ['friends'] });
        if (e.type === 'request') toast({ title: 'New friend request', tone: 'info' });
        if (e.type === 'accepted') toast({ title: 'Friend request accepted', tone: 'success' });
      },
      'capture:attempt': (e: { from: string }) =>
        toast({
          title: `${getFriend(e.from)?.displayName ?? 'Your friend'} may have taken a screenshot`,
          body: 'A screenshot shortcut was detected in your chat.',
          tone: 'warn',
        }),
      relay: (e) => void onPartyRelay(e),
    };
    for (const [ev, fn] of Object.entries(handlers)) s.on(ev, fn);
    // Calls: signaling handlers live in the call store.
    for (const [ev, fn] of Object.entries(callSocketHandlers)) s.on(ev, fn);

    // On (re)connect, catch up on anything missed while offline.
    const onConnect = () => {
      void queryClient.invalidateQueries({ queryKey: ['friends'] });
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
    };
    s.on('connect', onConnect);

    return () => {
      for (const [ev, fn] of Object.entries(handlers)) s.off(ev, fn);
      for (const [ev, fn] of Object.entries(callSocketHandlers)) s.off(ev, fn);
      s.off('connect', onConnect);
    };
  }, [ready]);

  // Seed unread counts from the server summary.
  useEffect(() => {
    if (!ready) return;
    return queryClient.getQueryCache().subscribe((e) => {
      if (e.type !== 'updated' || e.query.queryKey[0] !== 'conversations') return;
      const list = e.query.state.data as ConversationSummary[] | undefined;
      if (!list) return;
      const active = useChat.getState().activeFriend;
      useChat
        .getState()
        .setUnread(Object.fromEntries(list.map((c) => [c.friendId, c.friendId === active ? 0 : c.unread])));
    });
  }, [ready]);

  // Ask once for notification permission, after the user has interacted with the app.
  useEffect(() => {
    if (!ready || !('Notification' in window) || Notification.permission !== 'default') return;
    const ask = () => void Notification.requestPermission();
    window.addEventListener('pointerdown', ask, { once: true });
    return () => window.removeEventListener('pointerdown', ask);
  }, [ready]);

}

function notify(fromId: string, type: WireMessage['type']) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (useAuth.getState().me?.presence === 'DND') return;
  const f = getFriend(fromId);
  // Contents stay private: notifications never include message text.
  if (type === 'CALL') return; // call logs are covered by the ringing notification
  const body = type === 'VIEW_ONCE' ? 'Sent a view-once photo' : type === 'IMAGE' ? 'Sent a photo' : 'New message';
  new Notification(f?.displayName ?? 'VSChat', { body, icon: f?.avatarUrl ?? '/favicon.svg', tag: fromId });
}

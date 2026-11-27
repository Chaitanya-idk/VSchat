import { create } from 'zustand';
import { seal, unseal, type Sealed } from '../lib/seal';
import { getSocket } from '../lib/socket';
import { getFriend } from './chat';
import { toast } from './toast';

/**
 * Watch parties: both friends watch the same video in sync.
 *
 * Every event (which video, play/pause/seek, reactions) is sealed with the
 * friends' shared key and passed through the server's opaque relay, so the
 * server never learns what you're watching.
 *
 * Sync model: the party has one shared timeline — "at server time `at`, the video
 * was at `pos` and was playing/paused". Any control action replaces it. Each
 * player continuously steers itself onto that timeline, so late joiners, buffering
 * and drift all self-correct without a leader.
 */

export type PartySource =
  | { kind: 'youtube'; id: string; title?: string }
  | { kind: 'url'; url: string; title?: string };

export interface Timeline {
  playing: boolean;
  pos: number; // seconds
  at: number; // server-clock ms
}

type PartyMsg =
  | { k: 'invite'; partyId: string; source: PartySource; tl: Timeline }
  | { k: 'join'; partyId: string }
  | { k: 'state'; partyId: string; source: PartySource; tl: Timeline; by?: 'play' | 'pause' | 'seek' | 'source' }
  | { k: 'react'; partyId: string; emoji: string }
  | { k: 'leave'; partyId: string };

export interface Reaction {
  id: number;
  emoji: string;
  mine: boolean;
  x: number;
}

interface Invite {
  partyId: string;
  source: PartySource;
  tl: Timeline;
}

interface PartyState {
  partyId: string | null;
  peerId: string | null;
  source: PartySource | null;
  tl: Timeline;
  peerHere: boolean;
  invites: Record<string, Invite>; // friendId → pending invite
  reactions: Reaction[];
  start(friendId: string, source: PartySource): void;
  join(friendId: string): void;
  dismiss(friendId: string): void;
  leave(): void;
  control(change: { playing?: boolean; pos?: number }, by: 'play' | 'pause' | 'seek'): void;
  changeSource(source: PartySource): void;
  setTitle(title: string): void;
  react(emoji: string): void;
}

// ── Server clock offset (so `at` means the same instant on both devices) ──
let offset = 0;
let synced = false;
export const serverNow = () => Date.now() + offset;

async function syncClock() {
  const samples: { rtt: number; off: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const t0 = Date.now();
    const res = await new Promise<{ now?: number } | null>((r) => {
      const timer = setTimeout(() => r(null), 3000);
      getSocket().emit('time', (x: { now: number }) => {
        clearTimeout(timer);
        r(x);
      });
    });
    const t1 = Date.now();
    if (res?.now) samples.push({ rtt: t1 - t0, off: res.now - (t0 + t1) / 2 });
  }
  if (!samples.length) return;
  samples.sort((a, b) => a.rtt - b.rtt);
  offset = samples[0].off; // lowest-latency sample is the most accurate
  synced = true;
}

/** Where the shared timeline says the video should be right now. */
export function expectedPos(tl: Timeline) {
  return tl.playing ? tl.pos + Math.max(0, serverNow() - tl.at) / 1000 : tl.pos;
}

const paused = (pos = 0): Timeline => ({ playing: false, pos, at: serverNow() });

let rid = 0;
function addReaction(emoji: string, mine: boolean) {
  const r: Reaction = { id: ++rid, emoji: emoji.slice(0, 8), mine, x: 10 + Math.random() * 80 };
  usePartyStore.setState((s) => ({ reactions: [...s.reactions.slice(-24), r] }));
  setTimeout(() => usePartyStore.setState((s) => ({ reactions: s.reactions.filter((x) => x.id !== r.id) })), 2600);
}

export const usePartyStore = create<PartyState>((set, get) => {
  async function send(to: string, msg: PartyMsg) {
    try {
      const data = await seal(to, 'party', msg);
      getSocket().emit('relay', { to, channel: 'party', data });
    } catch {
      /* friend removed / keys missing */
    }
  }

  const broadcast = () => {
    const { partyId, peerId, source, tl } = get();
    if (partyId && peerId && source) void send(peerId, { k: 'state', partyId, source, tl });
  };

  return {
    partyId: null,
    peerId: null,
    source: null,
    tl: { playing: false, pos: 0, at: 0 },
    peerHere: false,
    invites: {},
    reactions: [],

    start(friendId, source) {
      if (!synced) void syncClock();
      const partyId = crypto.randomUUID();
      const tl = paused(0);
      set({ partyId, peerId: friendId, source, tl, peerHere: false, reactions: [] });
      void send(friendId, { k: 'invite', partyId, source, tl });
    },

    join(friendId) {
      const inv = get().invites[friendId];
      if (!inv) return;
      if (!synced) void syncClock();
      set((s) => {
        const invites = { ...s.invites };
        delete invites[friendId];
        return { invites, partyId: inv.partyId, peerId: friendId, source: inv.source, tl: inv.tl, peerHere: true, reactions: [] };
      });
      void send(friendId, { k: 'join', partyId: inv.partyId });
    },

    dismiss(friendId) {
      set((s) => {
        const invites = { ...s.invites };
        delete invites[friendId];
        return { invites };
      });
    },

    leave() {
      const { partyId, peerId } = get();
      if (partyId && peerId) void send(peerId, { k: 'leave', partyId });
      set({ partyId: null, peerId: null, source: null, peerHere: false, reactions: [] });
    },

    control(change, by) {
      const { tl, partyId, peerId, source } = get();
      if (!partyId) return;
      const pos = change.pos ?? expectedPos(tl);
      const next: Timeline = { playing: change.playing ?? tl.playing, pos: Math.max(0, pos), at: serverNow() };
      set({ tl: next });
      if (peerId && source) void send(peerId, { k: 'state', partyId, source, tl: next, by });
    },

    changeSource(source) {
      set({ source, tl: paused(0) });
      broadcast();
    },

    setTitle(title) {
      const { source } = get();
      if (!source || source.title === title) return;
      set({ source: { ...source, title } });
    },

    react(emoji) {
      const { partyId, peerId } = get();
      addReaction(emoji, true);
      if (partyId && peerId) void send(peerId, { k: 'react', partyId, emoji });
    },
  };
});

/** Socket relay handler, registered by useRealtime. */
export async function onPartyRelay(e: { from: string; channel: string; data: Sealed }) {
  if (e.channel !== 'party') return;
  let msg: PartyMsg;
  try {
    msg = await unseal<PartyMsg>(e.from, 'party', e.data);
  } catch {
    return; // not from this friend's key → ignore
  }
  const st = usePartyStore.getState();
  const name = getFriend(e.from)?.displayName ?? 'Your friend';
  const mine = st.partyId === msg.partyId && st.peerId === e.from;

  switch (msg.k) {
    case 'invite':
      usePartyStore.setState((s) => ({ invites: { ...s.invites, [e.from]: { partyId: msg.partyId, source: msg.source, tl: msg.tl } } }));
      toast({ title: `${name} started a watch party`, body: msg.source.title ? `"${msg.source.title}"` : 'Open your chat to join.', tone: 'info' });
      break;
    case 'join':
      if (!mine) return;
      usePartyStore.setState({ peerHere: true });
      toast({ title: `${name} joined the watch party`, tone: 'success' });
      // Hand the newcomer the current timeline.
      if (st.source) {
        const data = await seal(e.from, 'party', { k: 'state', partyId: msg.partyId, source: st.source, tl: st.tl } satisfies PartyMsg);
        getSocket().emit('relay', { to: e.from, channel: 'party', data });
      }
      break;
    case 'state':
      if (mine) {
        usePartyStore.setState({ source: { ...msg.source, title: msg.source.title ?? st.source?.title }, tl: msg.tl, peerHere: true });
      } else if (st.invites[e.from]?.partyId === msg.partyId) {
        usePartyStore.setState((s) => ({ invites: { ...s.invites, [e.from]: { partyId: msg.partyId, source: msg.source, tl: msg.tl } } }));
      }
      break;
    case 'react':
      if (mine) addReaction(msg.emoji, false);
      break;
    case 'leave':
      if (mine) {
        usePartyStore.setState({ peerHere: false });
        toast({ title: `${name} left the watch party`, tone: 'info' });
      }
      usePartyStore.getState().dismiss(e.from);
      break;
  }
}

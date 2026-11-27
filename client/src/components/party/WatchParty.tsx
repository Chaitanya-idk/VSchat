import { AnimatePresence, motion } from 'framer-motion';
import { Link2, Loader2, LogOut, Maximize, Pause, Play, Popcorn, Volume2, VolumeX, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useFriend } from '../../hooks/useData';
import { cn } from '../../lib/format';
import { loadYouTube, YT_STATE, youTubeId, youTubeStart, type YTPlayer } from '../../lib/youtube';
import { useAuth } from '../../store/auth';
import { expectedPos, usePartyStore, type PartySource } from '../../store/party';
import { Avatar } from '../ui/Avatar';
import { Modal } from '../ui/Modal';

const REACTIONS = ['😂', '❤️', '🔥', '😮', '👏', '😭'];

/** Unified surface over YouTube and <video> so the sync loop doesn't care which is playing. */
interface Player {
  time(): number;
  duration(): number;
  playing(): boolean;
  buffering(): boolean;
  play(): void;
  pause(): void;
  seek(t: number): void;
  setRate(r: number): void;
  setVolume(v: number): void; // 0..100
  setMuted(m: boolean): void;
}

// ── Entry point inside a DM ─────────────────────────────────────────
export function WatchPartyPanel({ friendId }: { friendId: string }) {
  const active = usePartyStore((s) => s.partyId && s.peerId === friendId);
  const invite = usePartyStore((s) => s.invites[friendId]);
  const { join, dismiss } = usePartyStore();
  const friend = useFriend(friendId);

  return (
    <AnimatePresence initial={false}>
      {active ? (
        <motion.div key="party" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="shrink-0 overflow-hidden border-b border-line bg-black">
          <PartyPlayer friendId={friendId} />
        </motion.div>
      ) : invite && friend ? (
        <motion.div
          key="invite"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          className="mx-3 mt-2 flex items-center gap-3 rounded-2xl border border-accent/30 bg-accent/10 p-3 sm:mx-5"
        >
          <Popcorn className="h-5 w-5 shrink-0 text-accent" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold">{friend.displayName} started a watch party</p>
            <p className="truncate text-xs text-muted">{invite.source.title ?? (invite.source.kind === 'youtube' ? 'YouTube video' : 'Video link')}</p>
          </div>
          <button onClick={() => join(friendId)} className="rounded-xl bg-accent px-3.5 py-1.5 text-sm font-semibold text-on-accent transition hover:brightness-110">
            Join
          </button>
          <button onClick={() => dismiss(friendId)} aria-label="Dismiss" className="rounded-lg p-1.5 text-muted hover:bg-elevated">
            <X className="h-4 w-4" />
          </button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

// ── The synced player ───────────────────────────────────────────────
function PartyPlayer({ friendId }: { friendId: string }) {
  const source = usePartyStore((s) => s.source)!;
  const tl = usePartyStore((s) => s.tl);
  const peerHere = usePartyStore((s) => s.peerHere);
  const reactions = usePartyStore((s) => s.reactions);
  const { control, leave, react, setTitle } = usePartyStore();
  const friend = useFriend(friendId);
  const me = useAuth((s) => s.me);

  const box = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  const [ready, setReady] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffering, setBuffering] = useState(false);
  const [volume, setVolume] = useState(80);
  const [muted, setMuted] = useState(false);
  const [chrome, setChrome] = useState(true);
  const [scrub, setScrub] = useState<number | null>(null);
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState('');
  const hide = useRef(0);
  const playAttempt = useRef(0);

  const onPlayer = useCallback((p: Player | null) => {
    player.current = p;
    setReady(!!p);
    setError('');
  }, []);

  // Steer the local player onto the shared timeline.
  const steer = useCallback(() => {
    const p = player.current;
    if (!p) return;
    const t = usePartyStore.getState().tl;
    const want = expectedPos(t);
    const dur = p.duration();
    setTime(p.time());
    setDuration(dur);
    setBuffering(p.buffering());
    if (t.playing) {
      if (dur && want >= dur - 0.25) return; // reached the end
      if (!p.playing() && !p.buffering()) {
        p.play();
        // If the browser blocks autoplay, ask for a tap.
        if (!playAttempt.current) {
          playAttempt.current = window.setTimeout(() => {
            playAttempt.current = 0;
            const cur = player.current;
            if (cur && usePartyStore.getState().tl.playing && !cur.playing() && !cur.buffering()) setNeedsTap(true);
          }, 1500);
        }
      } else if (p.playing()) setNeedsTap(false);
      const drift = p.time() - want;
      if (Math.abs(drift) > 1.25 && !p.buffering()) {
        p.seek(want);
        p.setRate(1);
      } else if (Math.abs(drift) > 0.3) {
        p.setRate(drift > 0 ? 0.95 : 1.05); // smooth catch-up (native video only)
      } else p.setRate(1);
    } else {
      if (p.playing()) p.pause();
      if (Math.abs(p.time() - t.pos) > 0.4) p.seek(t.pos);
      setNeedsTap(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setInterval(steer, 500);
    return () => clearInterval(id);
  }, [steer]);
  useEffect(() => {
    if (ready) steer();
  }, [tl, ready, steer]);

  useEffect(() => player.current?.setVolume(volume), [volume, ready]);
  useEffect(() => player.current?.setMuted(muted), [muted, ready]);

  const poke = () => {
    setChrome(true);
    clearTimeout(hide.current);
    hide.current = window.setTimeout(() => setChrome(false), 3000);
  };
  useEffect(() => () => clearTimeout(hide.current), []);

  const togglePlay = () => {
    if (needsTap) {
      setNeedsTap(false);
      player.current?.play();
      return;
    }
    const playing = tl.playing;
    control({ playing: !playing, pos: player.current?.time() ?? expectedPos(tl) }, playing ? 'pause' : 'play');
  };
  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void box.current?.requestFullscreen?.().catch(() => {});
  };
  const shown = scrub ?? time;

  return (
    <div className="relative">
      {/* Header strip */}
      <div className="flex items-center gap-2 bg-panel px-3 py-2 sm:px-4">
        <Popcorn className="h-4 w-4 shrink-0 text-accent" />
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{source.title ?? 'Watch party'}</p>
        <div className="flex -space-x-2" title={peerHere ? 'Watching together' : `Waiting for ${friend?.displayName ?? 'your friend'}…`}>
          {me && <Avatar user={me} size={22} ring="var(--color-panel)" className="ring-2 ring-panel rounded-full" />}
          {friend && <Avatar user={friend} size={22} className={cn('rounded-full ring-2 ring-panel transition', !peerHere && 'opacity-30 grayscale')} />}
        </div>
        {!peerHere && <span className="hidden text-xs text-muted sm:inline">Waiting…</span>}
        <button onClick={() => setChanging(true)} className="rounded-lg p-1.5 text-muted transition hover:bg-elevated hover:text-text" aria-label="Change video" title="Change video">
          <Link2 className="h-4 w-4" />
        </button>
        <button onClick={leave} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-muted transition hover:bg-dnd/10 hover:text-dnd" title="Leave watch party">
          <LogOut className="h-4 w-4" /> <span className="hidden sm:inline">Leave</span>
        </button>
      </div>

      {/* Video */}
      <div
        ref={box}
        className="relative mx-auto aspect-video max-h-[42dvh] w-full bg-black md:max-h-[50dvh]"
        onPointerMove={poke}
        onPointerDown={poke}
      >
        {source.kind === 'youtube' ? (
          <YouTubeSurface key={source.id} id={source.id} onPlayer={onPlayer} onTitle={setTitle} onError={setError} />
        ) : (
          <NativeSurface key={source.url} url={source.url} onPlayer={onPlayer} onError={setError} />
        )}

        {/* Click-catcher: all control goes through the synced timeline, not the embedded player. */}
        <button className="absolute inset-0 h-full w-full cursor-pointer" aria-label={tl.playing ? 'Pause' : 'Play'} onClick={togglePlay} onDoubleClick={fullscreen} />

        {(!ready || buffering) && !error && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-white/70" />
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 p-4 text-center text-sm text-white/80">
            {error}
            <button onClick={() => setChanging(true)} className="rounded-lg bg-white/10 px-3 py-1.5 text-xs hover:bg-white/20">Pick another video</button>
          </div>
        )}
        <AnimatePresence>
          {needsTap && (
            <motion.button
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={togglePlay}
              className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 text-white"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent text-on-accent">
                <Play className="ml-1 h-7 w-7" />
              </span>
              <span className="text-sm font-medium">Tap to join playback</span>
            </motion.button>
          )}
        </AnimatePresence>

        {/* Floating reactions */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <AnimatePresence>
            {reactions.map((r) => (
              <motion.span
                key={r.id}
                className="absolute bottom-6 text-3xl drop-shadow-lg"
                style={{ left: `${r.x}%` }}
                initial={{ y: 0, opacity: 0, scale: 0.5 }}
                animate={{ y: -160, opacity: [0, 1, 1, 0], scale: [0.5, 1.2, 1, 1], x: [0, r.mine ? -12 : 12, 0] }}
                transition={{ duration: 2.4, ease: 'easeOut' }}
              >
                {r.emoji}
              </motion.span>
            ))}
          </AnimatePresence>
        </div>

        {/* Controls */}
        <motion.div
          animate={{ opacity: chrome || !tl.playing ? 1 : 0 }}
          className="absolute inset-x-0 bottom-0 flex flex-col gap-1 bg-gradient-to-t from-black/85 to-transparent px-3 pb-2 pt-8 text-white"
        >
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={Math.min(shown, duration || 1)}
            onChange={(e) => setScrub(+e.target.value)}
            onPointerUp={() => {
              if (scrub !== null) control({ pos: scrub }, 'seek');
              setScrub(null);
            }}
            onKeyUp={() => {
              if (scrub !== null) control({ pos: scrub }, 'seek');
              setScrub(null);
            }}
            className="party-range h-1 w-full cursor-pointer"
            style={{ '--p': `${duration ? (shown / duration) * 100 : 0}%` } as React.CSSProperties}
            aria-label="Seek"
          />
          <div className="flex items-center gap-2">
            <CtrlIcon label={tl.playing ? 'Pause for both' : 'Play for both'} onClick={togglePlay}>
              {tl.playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            </CtrlIcon>
            <span className="text-xs tabular-nums text-white/80">
              {fmt(shown)} / {fmt(duration)}
            </span>
            <div className="flex-1" />
            <CtrlIcon label={muted ? 'Unmute' : 'Mute'} onClick={() => setMuted((m) => !m)}>
              {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </CtrlIcon>
            <input
              type="range"
              min={0}
              max={100}
              value={muted ? 0 : volume}
              onChange={(e) => {
                setVolume(+e.target.value);
                setMuted(false);
              }}
              className="party-range hidden h-1 w-20 cursor-pointer sm:block"
              style={{ '--p': `${muted ? 0 : volume}%` } as React.CSSProperties}
              aria-label="Volume (only for you)"
            />
            <CtrlIcon label="Fullscreen" onClick={fullscreen}>
              <Maximize className="h-4 w-4" />
            </CtrlIcon>
          </div>
        </motion.div>
      </div>

      {/* Reaction bar */}
      <div className="flex items-center justify-center gap-1 bg-panel px-3 py-1.5">
        {REACTIONS.map((e) => (
          <motion.button key={e} whileTap={{ scale: 1.4 }} whileHover={{ y: -2 }} onClick={() => react(e)} className="rounded-lg px-2 py-1 text-xl transition hover:bg-elevated" aria-label={`React ${e}`}>
            {e}
          </motion.button>
        ))}
      </div>

      <StartPartyModal open={changing} onClose={() => setChanging(false)} friendId={friendId} changing />
    </div>
  );
}

function CtrlIcon({ children, label, onClick }: { children: ReactNode; label: string; onClick(): void }) {
  return (
    <button onClick={onClick} aria-label={label} title={label} className="relative z-10 rounded-lg p-1.5 transition hover:bg-white/15">
      {children}
    </button>
  );
}

const fmt = (s: number) => {
  if (!isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
};

// ── Surfaces ────────────────────────────────────────────────────────
function YouTubeSurface({ id, onPlayer, onTitle, onError }: { id: string; onPlayer(p: Player | null): void; onTitle(t: string): void; onError(e: string): void }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let yt: YTPlayer | null = null;
    let state: number = YT_STATE.UNSTARTED;
    let dead = false;
    const mount = document.createElement('div');
    host.current?.appendChild(mount);

    loadYouTube()
      .then((YT) => {
        if (dead) return;
        yt = new YT.Player(mount, {
          videoId: id,
          playerVars: { controls: 0, disablekb: 1, playsinline: 1, rel: 0, fs: 0, iv_load_policy: 3, modestbranding: 1, origin: location.origin },
          events: {
            onReady: (e) => {
              const p = e.target;
              const title = p.getVideoData()?.title;
              if (title) onTitle(title);
              onPlayer({
                time: () => p.getCurrentTime() ?? 0,
                duration: () => p.getDuration() ?? 0,
                playing: () => state === YT_STATE.PLAYING,
                buffering: () => state === YT_STATE.BUFFERING,
                play: () => p.playVideo(),
                pause: () => p.pauseVideo(),
                seek: (t) => p.seekTo(t, true),
                setRate: () => {}, // YouTube only offers coarse rates; we re-seek instead
                setVolume: (v) => p.setVolume(v),
                setMuted: (m) => (m ? p.mute() : p.unMute()),
              });
            },
            onStateChange: (e) => {
              state = e.data;
              if (e.data === YT_STATE.PLAYING) {
                const title = e.target.getVideoData()?.title;
                if (title) onTitle(title);
              }
            },
            onError: (e) =>
              onError(e.data === 101 || e.data === 150 ? 'The owner of this video does not allow it to be embedded.' : 'This video could not be played.'),
          },
        });
      })
      .catch(() => onError('Could not load YouTube. Check your connection.'));

    return () => {
      dead = true;
      onPlayer(null);
      yt?.destroy();
      mount.remove();
    };
  }, [id, onPlayer, onTitle, onError]);

  return <div ref={host} className="pointer-events-none absolute inset-0 [&_iframe]:h-full [&_iframe]:w-full" />;
}

function NativeSurface({ url, onPlayer, onError }: { url: string; onPlayer(p: Player | null): void; onError(e: string): void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const waiting = useRef(false);

  useEffect(() => {
    const v = ref.current!;
    const ready = () =>
      onPlayer({
        time: () => v.currentTime,
        duration: () => (isFinite(v.duration) ? v.duration : 0),
        playing: () => !v.paused && !v.ended,
        buffering: () => waiting.current,
        play: () => void v.play().catch(() => {}),
        pause: () => v.pause(),
        seek: (t) => (v.currentTime = t),
        setRate: (r) => v.playbackRate !== r && (v.playbackRate = r),
        setVolume: (vol) => (v.volume = vol / 100),
        setMuted: (m) => (v.muted = m),
      });
    const onWait = () => (waiting.current = true);
    const onGo = () => (waiting.current = false);
    const onErr = () => onError("This link can't be played. Use a direct .mp4 / .webm link that allows streaming.");
    v.addEventListener('loadedmetadata', ready);
    v.addEventListener('waiting', onWait);
    v.addEventListener('playing', onGo);
    v.addEventListener('canplay', onGo);
    v.addEventListener('error', onErr);
    return () => {
      onPlayer(null);
      v.removeEventListener('loadedmetadata', ready);
      v.removeEventListener('waiting', onWait);
      v.removeEventListener('playing', onGo);
      v.removeEventListener('canplay', onGo);
      v.removeEventListener('error', onErr);
    };
  }, [url, onPlayer, onError]);

  return <video ref={ref} src={url} playsInline preload="auto" className="absolute inset-0 h-full w-full object-contain" />;
}

// ── Start / change video ────────────────────────────────────────────
export function parseSource(input: string): (PartySource & { start?: number }) | null {
  const text = input.trim();
  const id = youTubeId(text);
  if (id) return { kind: 'youtube', id, start: youTubeStart(text) };
  try {
    const u = new URL(text);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const name = decodeURIComponent(u.pathname.split('/').pop() ?? '') || u.hostname;
    return { kind: 'url', url: u.toString(), title: name };
  } catch {
    return null;
  }
}

export function StartPartyModal({ open, onClose, friendId, changing }: { open: boolean; onClose(): void; friendId: string; changing?: boolean }) {
  const [url, setUrl] = useState('');
  const { start, changeSource, control } = usePartyStore();
  const friend = useFriend(friendId);
  const parsed = parseSource(url);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsed) return;
    const { start: at, ...source } = parsed;
    if (changing) changeSource(source);
    else start(friendId, source);
    if (at) setTimeout(() => control({ pos: at, playing: false }, 'seek'), 50);
    setUrl('');
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose}>
      <form onSubmit={submit} className="p-6">
        <div className="mb-4 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent/15 text-accent">
            <Popcorn className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-bold">{changing ? 'Change video' : 'Start a watch party'}</h2>
            <p className="text-sm text-muted">Watch in perfect sync with {friend?.displayName ?? 'your friend'}.</p>
          </div>
        </div>
        <input
          autoFocus
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="Paste a YouTube link or a direct video link (.mp4)"
          className="w-full rounded-xl border border-line bg-bg px-4 py-3 text-sm outline-none transition focus:border-accent"
        />
        <p className="mt-2 h-4 text-xs text-muted">
          {url && (parsed ? (parsed.kind === 'youtube' ? '✓ YouTube video' : '✓ Video link') : 'Not a link we can play')}
        </p>
        <ul className="mt-3 space-y-1.5 text-xs text-muted">
          <li>• Play, pause and seek are shared. Volume is just for you.</li>
          <li>• What you watch is end-to-end encrypted. Our server can't see it. YouTube still sees your IP when it streams the video.</li>
          <li>• Netflix, Disney+ or a local file: start a call and share your screen or tab with audio instead.</li>
        </ul>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm text-muted hover:bg-elevated">
            Cancel
          </button>
          <button disabled={!parsed} className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-on-accent transition enabled:hover:brightness-110 disabled:opacity-40">
            {changing ? 'Switch video' : 'Start party'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

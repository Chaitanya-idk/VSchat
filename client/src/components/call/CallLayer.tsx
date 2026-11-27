import { AnimatePresence, motion } from 'framer-motion';
import {
  Lock,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  MonitorX,
  Phone,
  PhoneOff,
  Settings2,
  SwitchCamera,
  Video,
  VideoOff,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useFriend } from '../../hooks/useData';
import { cn } from '../../lib/format';
import { useAuth } from '../../store/auth';
import { canShareScreen, inCall, useCall, type Quality } from '../../store/call';
import { Avatar } from '../ui/Avatar';
import { RemoteAudio, StreamVideo, useSpeaking, useTimer } from './media';

/** Everything call-related, mounted once in the app shell. */
export function CallLayer() {
  const phase = useCall((s) => s.phase);
  const minimized = useCall((s) => s.minimized);
  const remoteAudio = useCall((s) => s.remoteAudio);
  const remoteScreenAudio = useCall((s) => s.remoteScreenAudio);
  const sinkId = useCall((s) => s.sinkId);
  const live = phase !== 'idle';
  useCallChrome();

  return (
    <>
      <RemoteAudio stream={remoteAudio} sinkId={sinkId} />
      <RemoteAudio stream={remoteScreenAudio} sinkId={sinkId} />
      <AnimatePresence>{phase === 'incoming' && <IncomingCall key="incoming" />}</AnimatePresence>
      <AnimatePresence>
        {live && phase !== 'incoming' && (minimized ? <MiniCall key="mini" /> : <CallView key="full" />)}
      </AnimatePresence>
    </>
  );
}

/** Keep the screen awake during calls, and Ctrl/Cmd+Shift+M to mute. */
function useCallChrome() {
  const active = useCall(inCall);
  useEffect(() => {
    if (!active) return;
    let lock: WakeLockSentinel | null = null;
    const acquire = () => {
      if (document.visibilityState === 'visible' && 'wakeLock' in navigator) {
        void navigator.wakeLock.request('screen').then((l) => (lock = l)).catch(() => {});
      }
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        useCall.getState().toggleMute();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('visibilitychange', acquire);
      window.removeEventListener('keydown', onKey);
      void lock?.release().catch(() => {});
    };
  }, [active]);
}

// ── Incoming ────────────────────────────────────────────────────────
function IncomingCall() {
  const peerId = useCall((s) => s.peerId);
  const video = useCall((s) => s.video);
  const { accept, decline } = useCall();
  const friend = useFriend(peerId ?? '');
  if (!friend) return null;

  return (
    <motion.div
      className="fixed inset-x-0 top-0 z-[60] flex justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))]"
      initial={{ y: -120, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: -120, opacity: 0 }}
      transition={{ type: 'spring', stiffness: 380, damping: 30 }}
    >
      <div className="flex w-full max-w-md items-center gap-4 rounded-2xl border border-line bg-elevated p-4 shadow-[0_16px_40px_-10px_rgb(0_0_0/0.6)]">
        <div className="relative">
          {[0, 1].map((i) => (
            <motion.span
              key={i}
              className="absolute inset-0 rounded-full bg-online/40"
              animate={{ scale: [1, 1.9], opacity: [0.6, 0] }}
              transition={{ duration: 1.8, repeat: Infinity, delay: i * 0.9, ease: 'easeOut' }}
            />
          ))}
          <Avatar user={friend} size={52} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{friend.displayName}</p>
          <p className="flex items-center gap-1.5 text-xs text-muted">
            {video ? <Video className="h-3.5 w-3.5" /> : <Phone className="h-3.5 w-3.5" />}
            Incoming {video ? 'video' : 'voice'} call
          </p>
        </div>
        <div className="flex items-center gap-2">
          <RoundBtn label="Decline" tone="danger" onClick={decline}>
            <PhoneOff className="h-5 w-5" />
          </RoundBtn>
          {video && (
            <RoundBtn label="Accept with video" tone="success" onClick={() => void accept(true)}>
              <Video className="h-5 w-5" />
            </RoundBtn>
          )}
          <RoundBtn label={video ? 'Accept with audio only' : 'Accept'} tone="success" onClick={() => void accept(false)}>
            <Phone className="h-5 w-5" />
          </RoundBtn>
        </div>
      </div>
    </motion.div>
  );
}

// ── Full call view ──────────────────────────────────────────────────
function useCallInfo() {
  const s = useCall();
  const friend = useFriend(s.peerId ?? '');
  const me = useAuth((a) => a.me);
  const timer = useTimer(s.phase === 'active' || s.phase === 'ended' ? s.startedAt : null);
  const status =
    s.phase === 'outgoing'
      ? 'Ringing…'
      : s.phase === 'connecting'
        ? 'Connecting…'
        : s.phase === 'ended'
          ? s.endReason === 'declined'
            ? 'Call declined'
            : s.endReason === 'missed'
              ? 'No answer'
              : `Call ended${timer ? ` · ${timer}` : ''}`
          : s.reconnecting
            ? 'Reconnecting…'
            : timer;
  return { s, friend, me, status };
}

function CallView() {
  const { s, friend, me, status } = useCallInfo();
  const stage = useRef<HTMLDivElement>(null);
  const peerSpeaking = useSpeaking(s.remoteAudio, !s.remote.muted);
  const meSpeaking = useSpeaking(s.micStream, !s.muted);
  const [settings, setSettings] = useState(false);
  const [chrome, setChrome] = useState(true);
  const hideTimer = useRef(0);
  if (!friend || !me) return null;

  const remoteScreen = s.remote.sharing && s.remoteScreen?.getVideoTracks().length ? s.remoteScreen : null;
  const remoteCam = s.remote.camera && s.remoteCam?.getVideoTracks().length ? s.remoteCam : null;
  const main = remoteScreen ?? remoteCam;
  const showVideoUi = !!main;

  // Auto-hide controls while watching video; tap to bring them back.
  const poke = () => {
    setChrome(true);
    clearTimeout(hideTimer.current);
    if (showVideoUi) hideTimer.current = window.setTimeout(() => setChrome(false), 3500);
  };
  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stage.current?.requestFullscreen?.().catch(() => {});
  };
  const ended = s.phase === 'ended';

  return (
    <motion.div
      ref={stage}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-bg text-white"
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 320, damping: 32 }}
      onPointerMove={poke}
      onPointerDown={poke}
    >
      {/* Ambient backdrop */}
      <div
        className="pointer-events-none absolute inset-x-0 top-1/2 h-1.5 -translate-y-[calc(50%+2.5rem)] opacity-70"
        style={{ background: friend.accentColor }}
      />

      {/* Stage */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center" onDoubleClick={fullscreen}>
        {main ? (
          <StreamVideo stream={main} fit={remoteScreen ? 'contain' : 'cover'} className="absolute inset-0 sm:object-contain" />
        ) : (
          <PeerAvatar user={friend} speaking={peerSpeaking} ringing={s.phase === 'outgoing'} muted={s.remote.muted && s.phase === 'active'} />
        )}
        {/* Their camera as a tile while they share their screen */}
        {remoteScreen && remoteCam && (
          <div className="absolute right-3 top-20 h-28 w-44 overflow-hidden rounded-2xl border border-white/10 shadow-xl sm:h-36 sm:w-56">
            <StreamVideo stream={remoteCam} />
          </div>
        )}
        {main && s.remote.muted && (
          <span className="absolute left-4 top-20 flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-xs">
            <MicOff className="h-3.5 w-3.5 text-dnd" /> {friend.displayName} is muted
          </span>
        )}
        {s.screenStream && (
          <span className="absolute left-1/2 top-20 flex -translate-x-1/2 items-center gap-2 rounded-full bg-accent/90 px-3 py-1.5 text-xs font-medium shadow-lg">
            <MonitorUp className="h-3.5 w-3.5" /> You're sharing your screen
          </span>
        )}
        <SelfView speaking={meSpeaking} />
      </div>

      {/* Top bar */}
      <motion.header
        animate={{ opacity: chrome || !showVideoUi ? 1 : 0, y: chrome || !showVideoUi ? 0 : -12 }}
        className="absolute inset-x-0 top-0 flex items-center gap-3 bg-gradient-to-b from-black/70 to-transparent px-4 pb-8 pt-[max(1rem,env(safe-area-inset-top))]"
      >
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold">{friend.displayName}</p>
          <p className="flex items-center gap-2 text-xs text-white/70">
            <span className={cn(s.reconnecting && 'text-idle')}>{status}</span>
            {s.phase === 'active' && <QualityBars q={s.quality} relayed={s.relayed} />}
          </p>
        </div>
        <span className="hidden items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs text-white/80 sm:flex" title="Media is DTLS-SRTP encrypted; call setup is sealed with your chat key">
          <Lock className="h-3 w-3" /> End-to-end encrypted
        </span>
        {!ended && (
          <>
            {main && <TopBtn label="Fullscreen" onClick={fullscreen}><Maximize2 className="h-4 w-4" /></TopBtn>}
            <TopBtn label="Minimize – keep chatting" onClick={() => s.setMinimized(true)}>
              <Minimize2 className="h-4 w-4" />
            </TopBtn>
          </>
        )}
      </motion.header>

      {/* Controls */}
      <motion.footer
        animate={{ opacity: chrome || !showVideoUi ? 1 : 0, y: chrome || !showVideoUi ? 0 : 16 }}
        className="relative flex justify-center bg-gradient-to-t from-black/80 to-transparent px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6"
      >
        <AnimatePresence>{settings && <DeviceMenu onClose={() => setSettings(false)} />}</AnimatePresence>
        {ended ? (
          <p className="py-4 text-sm text-white/70">{status}</p>
        ) : (
          <div className="flex items-center gap-2 rounded-full border border-line bg-panel p-2 sm:gap-3">
            <CtrlBtn label={s.muted ? 'Unmute (Ctrl+Shift+M)' : 'Mute (Ctrl+Shift+M)'} active={!s.muted} onClick={s.toggleMute}>
              {s.muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </CtrlBtn>
            <CtrlBtn label={s.camStream ? 'Turn camera off' : 'Turn camera on'} active={!!s.camStream} onClick={() => void s.toggleCamera()}>
              {s.camStream ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
            </CtrlBtn>
            {s.camStream && isTouch() && (
              <CtrlBtn label="Flip camera" active onClick={() => void s.flipCamera()}>
                <SwitchCamera className="h-5 w-5" />
              </CtrlBtn>
            )}
            {canShareScreen() && !isTouch() && (
              <CtrlBtn label={s.screenStream ? 'Stop sharing' : 'Share your screen'} active={!s.screenStream} highlight={!!s.screenStream} onClick={() => void s.toggleScreen()}>
                {s.screenStream ? <MonitorX className="h-5 w-5" /> : <MonitorUp className="h-5 w-5" />}
              </CtrlBtn>
            )}
            <CtrlBtn label="Audio & video settings" active onClick={() => setSettings((v) => !v)}>
              <Settings2 className="h-5 w-5" />
            </CtrlBtn>
            <motion.button
              whileTap={{ scale: 0.9 }}
              onClick={s.hangup}
              aria-label="Hang up"
              title="Hang up"
              className="ml-1 flex h-12 w-16 items-center justify-center rounded-full bg-dnd text-white transition-colors hover:bg-[#ff4436]"
            >
              <PhoneOff className="h-5 w-5" />
            </motion.button>
          </div>
        )}
      </motion.footer>
    </motion.div>
  );
}

function SelfView({ speaking }: { speaking: boolean }) {
  const cam = useCall((s) => s.camStream);
  const facing = useCall((s) => s.facing);
  const muted = useCall((s) => s.muted);
  const me = useAuth((a) => a.me);
  const bounds = useRef<HTMLDivElement>(null);
  if (!me) return null;
  return (
    <div ref={bounds} className="pointer-events-none absolute inset-3 top-20 bottom-3">
      <motion.div
        drag
        dragConstraints={bounds}
        dragMomentum={false}
        whileDrag={{ scale: 1.04 }}
        className={cn(
          'pointer-events-auto absolute bottom-0 right-0 cursor-grab overflow-hidden rounded-2xl border-2 bg-elevated shadow-2xl transition-colors active:cursor-grabbing',
          cam ? 'h-40 w-28 sm:h-36 sm:w-56' : 'flex h-24 w-24 items-center justify-center',
          speaking ? 'border-online' : 'border-white/10',
        )}
      >
        {cam ? <StreamVideo stream={cam} mirror={facing === 'user'} /> : <Avatar user={me} size={56} />}
        {muted && (
          <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/70 p-1">
            <MicOff className="h-3 w-3 text-dnd" />
          </span>
        )}
      </motion.div>
    </div>
  );
}

function PeerAvatar({ user, speaking, ringing, muted }: { user: Parameters<typeof Avatar>[0]['user']; speaking: boolean; ringing: boolean; muted: boolean }) {
  return (
    <div className="relative flex flex-col items-center gap-4">
      <div className="relative">
        {ringing &&
          [0, 1, 2].map((i) => (
            <motion.span
              key={i}
              className="absolute inset-0 rounded-full border-2 border-white/30"
              animate={{ scale: [1, 1.8], opacity: [0.7, 0] }}
              transition={{ duration: 2.2, repeat: Infinity, delay: i * 0.7, ease: 'easeOut' }}
            />
          ))}
        <motion.div
          animate={{ boxShadow: speaking ? '0 0 0 4px var(--color-online)' : '0 0 0 0px transparent' }}
          transition={{ duration: 0.15 }}
          className="rounded-full"
        >
          <Avatar user={user} size={128} />
        </motion.div>
        {muted && (
          <span className="absolute bottom-1 right-1 rounded-full bg-black/80 p-2">
            <MicOff className="h-4 w-4 text-dnd" />
          </span>
        )}
      </div>
    </div>
  );
}

// ── Minimized floating call ─────────────────────────────────────────
function MiniCall() {
  const { s, friend, status } = useCallInfo();
  const navigate = useNavigate();
  const speaking = useSpeaking(s.remoteAudio, !s.remote.muted);
  if (!friend) return null;
  const video = (s.remote.sharing && s.remoteScreen?.getVideoTracks().length ? s.remoteScreen : null) ?? (s.remote.camera && s.remoteCam?.getVideoTracks().length ? s.remoteCam : null);

  return (
    <motion.div
      drag
      dragMomentum={false}
      dragConstraints={{ left: -window.innerWidth + 260, right: 0, top: -window.innerHeight + 220, bottom: 0 }}
      initial={{ opacity: 0, scale: 0.8, y: 30 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.8, y: 30 }}
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-50 w-60 cursor-grab overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl shadow-black/60 active:cursor-grabbing"
    >
      <div className="relative h-32 bg-black" onDoubleClick={() => s.setMinimized(false)}>
        {video ? (
          <StreamVideo stream={video} fit="contain" />
        ) : (
          <div className="flex h-full items-center justify-center" style={{ background: `linear-gradient(transparent calc(50% - 3px), ${friend.accentColor} calc(50% - 3px) calc(50% + 3px), transparent calc(50% + 3px))` }}>
            <motion.div animate={{ boxShadow: speaking ? '0 0 0 3px var(--color-online)' : '0 0 0 0px transparent' }} className="rounded-full">
              <Avatar user={friend} size={56} />
            </motion.div>
          </div>
        )}
        <button
          onClick={() => s.setMinimized(false)}
          className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white/90 hover:bg-black/80"
          aria-label="Expand call"
          title="Expand"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="flex items-center gap-2 p-2">
        <button className="min-w-0 flex-1 text-left" onClick={() => s.peerId && navigate(`/app/dm/${s.peerId}`)}>
          <p className="truncate text-sm font-semibold">{friend.displayName}</p>
          <p className={cn('truncate text-xs', s.reconnecting ? 'text-idle' : 'text-online')}>{status}</p>
        </button>
        {s.phase !== 'ended' && (
          <>
            <button onClick={s.toggleMute} aria-label={s.muted ? 'Unmute' : 'Mute'} className={cn('rounded-full p-2 transition', s.muted ? 'bg-dnd/20 text-dnd' : 'bg-elevated text-text hover:bg-line')}>
              {s.muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <button onClick={s.hangup} aria-label="Hang up" className="rounded-full bg-dnd p-2 text-white hover:brightness-110">
              <PhoneOff className="h-4 w-4" />
            </button>
          </>
        )}
      </div>
    </motion.div>
  );
}

// ── Device settings ─────────────────────────────────────────────────
function DeviceMenu({ onClose }: { onClose(): void }) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const setDevice = useCall((s) => s.setDevice);
  const mic = useCall((s) => s.micStream?.getAudioTracks()[0]?.getSettings().deviceId);
  const cam = useCall((s) => s.camStream?.getVideoTracks()[0]?.getSettings().deviceId);
  const sink = useCall((s) => s.sinkId);

  useEffect(() => {
    const load = () => void navigator.mediaDevices.enumerateDevices().then(setDevices);
    load();
    navigator.mediaDevices.addEventListener('devicechange', load);
    return () => navigator.mediaDevices.removeEventListener('devicechange', load);
  }, []);

  const canPickOutput = 'setSinkId' in HTMLMediaElement.prototype;
  const pick = (kind: DeviceKind) => (id: string) => void setDevice(kind, id);

  return (
    <>
      <div className="fixed inset-0 z-10" onClick={onClose} />
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.97 }}
        className="absolute bottom-24 z-20 w-[min(22rem,calc(100vw-2rem))] space-y-3 rounded-2xl border border-line bg-panel p-4 text-text shadow-2xl"
      >
        <DeviceSelect devices={devices} kind="audioinput" label="Microphone" value={mic} onPick={pick('audioinput')} />
        {canPickOutput && <DeviceSelect devices={devices} kind="audiooutput" label="Speaker" value={sink} onPick={pick('audiooutput')} />}
        <DeviceSelect devices={devices} kind="videoinput" label="Camera" value={cam} onPick={pick('videoinput')} />
        <p className="text-xs text-muted">Echo cancellation and noise suppression are on.</p>
      </motion.div>
    </>
  );
}

type DeviceKind = 'audioinput' | 'videoinput' | 'audiooutput';

function DeviceSelect({ devices, kind, label, value, onPick }: { devices: MediaDeviceInfo[]; kind: DeviceKind; label: string; value?: string; onPick(id: string): void }) {
  const list = devices.filter((d) => d.kind === kind && d.deviceId);
  if (!list.length) return null;
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-bold text-muted">{label}</span>
      <select
        value={value ?? ''}
        onChange={(e) => onPick(e.target.value)}
        className="w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent"
      >
        {kind === 'audiooutput' && <option value="">System default</option>}
        {list.map((d, i) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label || `${label} ${i + 1}`}
          </option>
        ))}
      </select>
    </label>
  );
}

// ── Small pieces ────────────────────────────────────────────────────
function QualityBars({ q, relayed }: { q: Quality; relayed: boolean }) {
  const level = q === 'good' ? 3 : q === 'ok' ? 2 : q === 'poor' ? 1 : 0;
  const color = q === 'good' ? 'bg-online' : q === 'ok' ? 'bg-idle' : 'bg-dnd';
  return (
    <span className="flex items-end gap-0.5" title={`Connection: ${q}${relayed ? ' (via relay)' : ' (direct)'}`}>
      {[1, 2, 3].map((i) => (
        <span key={i} className={cn('w-1 rounded-sm', i <= level ? color : 'bg-white/20')} style={{ height: 4 + i * 3 }} />
      ))}
    </span>
  );
}

function CtrlBtn({ children, label, active, highlight, onClick }: { children: ReactNode; label: string; active: boolean; highlight?: boolean; onClick(): void }) {
  return (
    <motion.button
      whileTap={{ scale: 0.9 }}
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        'flex h-12 w-12 items-center justify-center rounded-full transition',
        highlight ? 'bg-accent text-on-accent' : active ? 'bg-white/10 text-white hover:bg-white/20' : 'bg-white text-black hover:bg-white/90',
      )}
    >
      {children}
    </motion.button>
  );
}

function TopBtn({ children, label, onClick }: { children: ReactNode; label: string; onClick(): void }) {
  return (
    <button onClick={onClick} aria-label={label} title={label} className="rounded-full bg-white/10 p-2.5 text-white/90 transition hover:bg-white/20">
      {children}
    </button>
  );
}

function RoundBtn({ children, label, tone, onClick }: { children: ReactNode; label: string; tone: 'success' | 'danger'; onClick(): void }) {
  return (
    <motion.button
      whileTap={{ scale: 0.88 }}
      whileHover={{ scale: 1.06 }}
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn('flex h-11 w-11 items-center justify-center rounded-full text-white', tone === 'success' ? 'bg-online' : 'bg-dnd')}
    >
      {children}
    </motion.button>
  );
}

const isTouch = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

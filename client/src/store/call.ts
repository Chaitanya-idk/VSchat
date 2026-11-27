import { create } from 'zustand';
import { api } from '../lib/api';
import { seal, unseal, type Sealed } from '../lib/seal';
import { getSocket } from '../lib/socket';
import { playJoin, playLeave, playRingback, playRingtone, unlockAudio } from '../lib/sounds';
import type { CallOutcome } from '../lib/types';
import { useAuth } from './auth';
import { getFriend, useChat } from './chat';
import { toast } from './toast';

/**
 * 1:1 voice / video calls with screen sharing, over WebRTC.
 *
 *  • Media flows peer-to-peer (or via a TURN relay) and is always DTLS-SRTP encrypted.
 *  • Signaling (SDP + ICE) is sealed with the friends' shared chat key before it
 *    touches the server, so the server can't read it or substitute its own DTLS
 *    fingerprint to intercept media.
 *  • Four transceivers are negotiated up front (mic, camera, screen, screen audio),
 *    so turning the camera on/off or sharing a screen is a replaceTrack(): instant,
 *    with no renegotiation round-trip.
 *  • "Perfect negotiation" (caller impolite, callee polite) handles ICE restarts
 *    after network changes, e.g. Wi-Fi → mobile data.
 */

export type CallPhase = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'active' | 'ended';
export type Quality = 'good' | 'ok' | 'poor' | 'unknown';
type Facing = 'user' | 'environment';

interface PeerMedia {
  muted: boolean;
  camera: boolean;
  sharing: boolean;
}

type Signal =
  | { k: 'desc'; d: RTCSessionDescriptionInit }
  | { k: 'ice'; c: RTCIceCandidateInit }
  | ({ k: 'state' } & PeerMedia);

interface CallState {
  phase: CallPhase;
  callId: string | null;
  peerId: string | null;
  isCaller: boolean;
  video: boolean; // whether it was started as a video call
  // local
  micStream: MediaStream | null;
  camStream: MediaStream | null;
  screenStream: MediaStream | null;
  muted: boolean;
  facing: Facing;
  // remote
  remoteAudio: MediaStream | null;
  remoteCam: MediaStream | null;
  remoteScreen: MediaStream | null;
  remoteScreenAudio: MediaStream | null;
  remote: PeerMedia;
  // meta
  startedAt: number | null;
  reconnecting: boolean;
  quality: Quality;
  relayed: boolean;
  minimized: boolean;
  endReason: string | null;
  sinkId: string;
  // actions
  start(friendId: string, video: boolean): Promise<void>;
  accept(video: boolean): Promise<void>;
  decline(): void;
  hangup(): void;
  toggleMute(): void;
  toggleCamera(): Promise<void>;
  flipCamera(): Promise<void>;
  toggleScreen(): Promise<void>;
  setDevice(kind: 'audioinput' | 'videoinput' | 'audiooutput', deviceId: string): Promise<void>;
  setMinimized(v: boolean): void;
}

// ── Non-reactive internals (one call at a time) ────────────────────────
let pc: RTCPeerConnection | null = null;
let polite = false;
let makingOffer = false;
let ignoreOffer = false;
let pendingIce: RTCIceCandidateInit[] = [];
let stopSound: (() => void) | null = null;
let statsTimer = 0;
let failTimer = 0;
let lastStats = { lost: 0, recv: 0 };
let sendChain: Promise<unknown> = Promise.resolve();
let recvChain: Promise<unknown> = Promise.resolve();
let iceCache: { at: number; servers: RTCIceServer[] } | null = null;
let micDeviceId = '';
let camDeviceId = '';

const MIC = 0;
const CAM = 1;
const SCREEN = 2;
const SCREEN_AUDIO = 3;

const AUDIO: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const camConstraints = (facing: Facing): MediaTrackConstraints => ({
  ...(camDeviceId ? { deviceId: { exact: camDeviceId } } : { facingMode: facing }),
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 30, max: 30 },
});

export const canShareScreen = () =>
  typeof navigator !== 'undefined' && !!navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices;

const initial = {
  phase: 'idle' as CallPhase,
  callId: null,
  peerId: null,
  isCaller: false,
  video: false,
  micStream: null,
  camStream: null,
  screenStream: null,
  muted: false,
  remoteAudio: null,
  remoteCam: null,
  remoteScreen: null,
  remoteScreenAudio: null,
  remote: { muted: false, camera: false, sharing: false },
  startedAt: null,
  reconnecting: false,
  quality: 'unknown' as Quality,
  relayed: false,
  minimized: false,
  endReason: null,
};

async function iceServers(): Promise<RTCIceServer[]> {
  if (iceCache && Date.now() - iceCache.at < 10 * 60_000) return iceCache.servers;
  try {
    const { iceServers } = await api<{ iceServers: RTCIceServer[] }>('/api/rtc/ice');
    iceCache = { at: Date.now(), servers: iceServers };
    return iceServers;
  } catch {
    return [{ urls: 'stun:stun.l.google.com:19302' }];
  }
}

function friendlyMediaError(e: unknown, what: string) {
  const name = (e as DOMException)?.name;
  if (name === 'NotAllowedError') return `${what} access was blocked. Allow it in your browser's site settings.`;
  if (name === 'NotFoundError') return `No ${what.toLowerCase()} was found on this device.`;
  if (name === 'NotReadableError') return `Your ${what.toLowerCase()} is being used by another app.`;
  if (!window.isSecureContext) return 'Calls need HTTPS. Open the app over https:// (or localhost).';
  return `Could not start your ${what.toLowerCase()}.`;
}

/** Registered on the live socket by useRealtime (re-registered after re-login). */
export const callSocketHandlers: Record<string, (p: unknown) => void> = {};

const stopStream = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop());
const tx = (i: number) => pc?.getTransceivers()[i];

export const useCall = create<CallState>((set, get) => {
  // ── Signaling ──────────────────────────────────────────────────────
  function send(sig: Signal) {
    const { callId, peerId } = get();
    if (!callId || !peerId) return;
    // Chain so encrypted messages leave in the order they were produced.
    sendChain = sendChain
      .then(async () => getSocket().emit('call:signal', { callId, data: await seal(peerId, `call:${callId}`, sig) }))
      .catch(() => {});
  }

  const sendState = () => {
    const s = get();
    send({ k: 'state', muted: s.muted, camera: !!s.camStream, sharing: !!s.screenStream });
  };

  async function handleSignal(sig: Signal) {
    if (!pc) return;
    if (sig.k === 'state') {
      set({ remote: { muted: sig.muted, camera: sig.camera, sharing: sig.sharing } });
      return;
    }
    if (sig.k === 'ice') {
      if (!pc.remoteDescription) return void pendingIce.push(sig.c);
      try {
        await pc.addIceCandidate(sig.c);
      } catch (e) {
        if (!ignoreOffer) console.warn('ICE candidate rejected', e);
      }
      return;
    }
    // Perfect negotiation.
    const d = sig.d;
    const collision = d.type === 'offer' && (makingOffer || pc.signalingState !== 'stable');
    ignoreOffer = !polite && collision;
    if (ignoreOffer) return;
    await pc.setRemoteDescription(d);
    if (d.type === 'offer') {
      bindCalleeTransceivers();
      await pc.setLocalDescription();
      send({ k: 'desc', d: pc.localDescription!.toJSON() });
    }
    for (const c of pendingIce.splice(0)) await pc.addIceCandidate(c).catch(() => {});
  }

  /** The callee adopts the caller's 4 transceivers (in m-line order) and attaches its tracks. */
  function bindCalleeTransceivers() {
    if (!pc || get().isCaller) return;
    const s = get();
    const list = pc.getTransceivers();
    list.forEach((t) => {
      if (t.direction !== 'sendrecv') t.direction = 'sendrecv';
    });
    void list[MIC]?.sender.replaceTrack(s.micStream?.getAudioTracks()[0] ?? null);
    void list[CAM]?.sender.replaceTrack(s.camStream?.getVideoTracks()[0] ?? null);
  }

  // ── Peer connection ────────────────────────────────────────────────
  async function createPeer(asPolite: boolean) {
    polite = asPolite;
    makingOffer = false;
    ignoreOffer = false;
    pendingIce = [];
    const conn = new RTCPeerConnection({ iceServers: await iceServers(), bundlePolicy: 'max-bundle' });
    pc = conn;

    const remoteAudio = new MediaStream();
    const remoteCam = new MediaStream();
    const remoteScreen = new MediaStream();
    const remoteScreenAudio = new MediaStream();
    const byRole = [remoteAudio, remoteCam, remoteScreen, remoteScreenAudio];
    set({ remoteAudio, remoteCam, remoteScreen, remoteScreenAudio });

    conn.ontrack = (e) => {
      const i = conn.getTransceivers().indexOf(e.transceiver);
      const target = byRole[i] ?? remoteAudio;
      if (!target.getTracks().includes(e.track)) target.addTrack(e.track);
      // New MediaStream objects so <video>/<audio> elements re-bind.
      set({
        remoteAudio: new MediaStream(remoteAudio.getTracks()),
        remoteCam: new MediaStream(remoteCam.getTracks()),
        remoteScreen: new MediaStream(remoteScreen.getTracks()),
        remoteScreenAudio: new MediaStream(remoteScreenAudio.getTracks()),
      });
    };

    conn.onicecandidate = (e) => e.candidate && send({ k: 'ice', c: e.candidate.toJSON() });

    conn.onnegotiationneeded = async () => {
      try {
        makingOffer = true;
        await conn.setLocalDescription();
        send({ k: 'desc', d: conn.localDescription!.toJSON() });
      } catch (e) {
        console.warn('Negotiation failed', e);
      } finally {
        makingOffer = false;
      }
    };

    conn.onconnectionstatechange = () => {
      const st = conn.connectionState;
      if (st === 'connected') {
        clearTimeout(failTimer);
        if (get().phase !== 'active') {
          stopSound?.();
          stopSound = null;
          playJoin();
          set({ phase: 'active', startedAt: get().startedAt ?? Date.now() });
          startStats();
        }
        set({ reconnecting: false });
        sendState();
      } else if (st === 'disconnected' || st === 'failed') {
        set({ reconnecting: true });
        // Only the impolite side restarts, so both don't race.
        if (!polite) conn.restartIce();
        clearTimeout(failTimer);
        failTimer = window.setTimeout(() => {
          if (pc === conn && conn.connectionState !== 'connected') {
            toast({ title: 'Call dropped', body: 'The connection could not be recovered.', tone: 'error' });
            get().hangup();
          }
        }, 25_000);
      }
    };
    return conn;
  }

  function startStats() {
    clearInterval(statsTimer);
    lastStats = { lost: 0, recv: 0 };
    statsTimer = window.setInterval(async () => {
      if (!pc) return;
      const report = await pc.getStats();
      let rtt = 0;
      let lost = 0;
      let recv = 0;
      let relayed = false;
      let pairId = '';
      report.forEach((r) => {
        if (r.type === 'transport' && r.selectedCandidatePairId) pairId = r.selectedCandidatePairId;
      });
      report.forEach((r) => {
        const isPair = r.type === 'candidate-pair' && (pairId ? r.id === pairId : r.nominated && r.state === 'succeeded');
        if (isPair) {
          rtt = r.currentRoundTripTime ?? 0;
          const local = report.get(r.localCandidateId);
          relayed = local?.candidateType === 'relay';
        }
        if (r.type === 'inbound-rtp') {
          lost += r.packetsLost ?? 0;
          recv += r.packetsReceived ?? 0;
        }
      });
      const dl = lost - lastStats.lost;
      const dr = recv - lastStats.recv;
      lastStats = { lost, recv };
      const loss = dl + dr > 0 ? dl / (dl + dr) : 0;
      const quality: Quality = rtt < 0.18 && loss < 0.02 ? 'good' : rtt < 0.4 && loss < 0.08 ? 'ok' : 'poor';
      set({ quality, relayed });
      // Adaptive camera bitrate: trade sharpness for smoothness on bad networks.
      const sender = tx(CAM)?.sender;
      if (sender?.track) {
        const p = sender.getParameters();
        const target = quality === 'poor' ? 250_000 : quality === 'ok' ? 700_000 : 1_500_000;
        if (p.encodings?.[0] && p.encodings[0].maxBitrate !== target) {
          p.encodings[0].maxBitrate = target;
          await sender.setParameters(p).catch(() => {});
        }
      }
    }, 2000);
  }

  // ── Lifecycle ──────────────────────────────────────────────────────
  function finish(reason: string) {
    const s = get();
    if (s.phase === 'idle' || s.phase === 'ended') return;
    const wasActive = s.phase === 'active';
    stopSound?.();
    stopSound = null;
    clearInterval(statsTimer);
    clearTimeout(failTimer);
    pc?.close();
    pc = null;
    stopStream(s.micStream);
    stopStream(s.camStream);
    stopStream(s.screenStream);
    if (wasActive) playLeave();

    // The caller writes the (encrypted) call log so it appears once in the chat.
    if (s.isCaller && s.peerId) {
      const outcome: CallOutcome = s.startedAt
        ? 'completed'
        : reason === 'declined'
          ? 'declined'
          : reason === 'missed' || reason === 'offline'
            ? 'missed'
            : reason === 'cancelled'
              ? 'cancelled'
              : 'failed';
      const duration = s.startedAt ? Math.round((Date.now() - s.startedAt) / 1000) : 0;
      void useChat.getState().sendCallLog(s.peerId, { t: 'call', video: s.video, outcome, duration }).catch(() => {});
    }

    if (s.phase === 'incoming') {
      if (reason === 'cancelled' || reason === 'missed') {
        toast({ title: `Missed call from ${getFriend(s.peerId ?? '')?.displayName ?? 'a friend'}`, tone: 'info' });
      }
      set({ ...initial });
      return;
    }
    set({ ...initial, phase: 'ended', peerId: s.peerId, endReason: reason, startedAt: s.startedAt });
    window.setTimeout(() => get().phase === 'ended' && set({ ...initial }), 1600);
  }

  async function getMic() {
    return navigator.mediaDevices.getUserMedia({
      audio: micDeviceId ? { ...AUDIO, deviceId: { exact: micDeviceId } } : AUDIO,
    });
  }

  async function getLocalMedia(video: boolean) {
    const mic = await getMic();
    let cam: MediaStream | null = null;
    if (video) {
      try {
        cam = await navigator.mediaDevices.getUserMedia({ video: camConstraints(get().facing) });
      } catch (e) {
        toast({ title: 'Camera unavailable', body: friendlyMediaError(e, 'Camera'), tone: 'warn' });
      }
    }
    return { mic, cam };
  }

  // Socket handlers, registered by useRealtime on the current socket.
  const on = (ev: string, fn: (p: never) => void) => (callSocketHandlers[ev] = fn as (p: unknown) => void);
  {
    on('call:incoming', (e: { callId: string; from: string; video: boolean }) => {
      if (get().phase !== 'idle') return; // server already rejects real double-calls
      set({ ...initial, phase: 'incoming', callId: e.callId, peerId: e.from, isCaller: false, video: e.video });
      const me = useAuth.getState().me;
      if (me?.presence !== 'DND') stopSound = playRingtone();
      if (document.visibilityState === 'hidden' && 'Notification' in window && Notification.permission === 'granted') {
        const f = getFriend(e.from);
        const n = new Notification(f?.displayName ?? 'VSChat', {
          body: e.video ? 'Incoming video call' : 'Incoming voice call',
          icon: f?.avatarUrl ?? '/favicon.svg',
          tag: `call-${e.callId}`,
          requireInteraction: true,
        });
        n.onclick = () => {
          window.focus();
          n.close();
        };
      }
    });

    on('call:accepted', async (e: { callId: string }) => {
      if (e.callId !== get().callId || !get().isCaller) return;
      stopSound?.();
      stopSound = null;
      set({ phase: 'connecting' });
      const conn = await createPeer(false);
      const { micStream, camStream } = get();
      const sendrecv = { direction: 'sendrecv' as const };
      conn.addTransceiver(micStream?.getAudioTracks()[0] ?? 'audio', sendrecv);
      conn.addTransceiver(camStream?.getVideoTracks()[0] ?? 'video', sendrecv);
      conn.addTransceiver('video', sendrecv); // screen
      conn.addTransceiver('audio', sendrecv); // screen audio
      // onnegotiationneeded fires and sends the offer.
    });

    on('call:signal', (e: { callId: string; data: Sealed }) => {
      const { callId, peerId } = get();
      if (e.callId !== callId || !peerId) return;
      recvChain = recvChain
        .then(async () => handleSignal(await unseal<Signal>(peerId, `call:${callId}`, e.data)))
        .catch((err) => console.warn('Dropped call signal', err));
    });

    on('call:ended', (e: { callId: string; reason: string }) => {
      if (e.callId === get().callId) finish(e.reason);
    });

    on('call:taken', (e: { callId: string }) => {
      if (e.callId !== get().callId) return;
      stopSound?.();
      stopSound = null;
      set({ ...initial }); // answered on another device
    });

    on('call:peer-rejoined', (e: { callId: string }) => {
      if (e.callId === get().callId && !polite && pc) pc.restartIce();
    });

    // Our own socket reconnected (new id): reclaim the call so signaling keeps flowing.
    on('connect', () => {
      const { callId, phase } = get();
      if (!callId || phase === 'idle' || phase === 'ended') return;
      getSocket().emit('call:rejoin', { callId }, (res: { ok?: boolean }) => {
        if (!res?.ok) finish('ended');
      });
    });

    window.addEventListener('pagehide', () => {
      const { callId, phase } = get();
      if (callId && phase !== 'idle' && phase !== 'ended') {
        getSocket().emit(phase === 'incoming' ? 'call:decline' : 'call:end', { callId });
      }
    });
  }

  return {
    ...initial,
    facing: 'user',
    sinkId: '',

    async start(friendId, video) {
      if (get().phase !== 'idle') return toast({ title: 'You are already in a call', tone: 'warn' });
      unlockAudio();
      const friend = getFriend(friendId);
      let media: Awaited<ReturnType<typeof getLocalMedia>>;
      try {
        media = await getLocalMedia(video);
      } catch (e) {
        return toast({ title: 'Microphone unavailable', body: friendlyMediaError(e, 'Microphone'), tone: 'error' });
      }
      const callId = crypto.randomUUID();
      set({
        ...initial,
        phase: 'outgoing',
        callId,
        peerId: friendId,
        isCaller: true,
        video,
        micStream: media.mic,
        camStream: media.cam,
      });
      void iceServers(); // warm the cache while it rings
      getSocket().emit('call:invite', { to: friendId, callId, video }, (res: { ok?: boolean; error?: string }) => {
        if (res?.ok) {
          if (get().callId === callId) stopSound = playRingback();
          return;
        }
        const name = friend?.displayName ?? 'Your friend';
        if (res?.error === 'offline') toast({ title: `${name} is offline`, body: "They'll see a missed call.", tone: 'info' });
        else if (res?.error === 'busy') toast({ title: `${name} is in another call`, tone: 'warn' });
        else toast({ title: 'Call failed', body: res?.error, tone: 'error' });
        if (res?.error !== 'offline') set({ isCaller: false }); // only log a missed call when they were offline
        finish(res?.error === 'offline' ? 'offline' : 'failed');
        set({ ...initial });
      });
    },

    async accept(video) {
      const { callId, phase } = get();
      if (!callId || phase !== 'incoming') return;
      unlockAudio();
      stopSound?.();
      stopSound = null;
      let media: Awaited<ReturnType<typeof getLocalMedia>>;
      try {
        media = await getLocalMedia(video);
      } catch (e) {
        toast({ title: 'Microphone unavailable', body: friendlyMediaError(e, 'Microphone'), tone: 'error' });
        return get().decline();
      }
      set({ micStream: media.mic, camStream: media.cam, phase: 'connecting' });
      await createPeer(true);
      getSocket().emit('call:accept', { callId }, (res: { ok?: boolean; error?: string }) => {
        if (!res?.ok) {
          toast({ title: res?.error ?? 'Call is no longer available', tone: 'warn' });
          finish('ended');
        }
      });
    },

    decline() {
      const { callId } = get();
      if (callId) getSocket().emit('call:decline', { callId });
      stopSound?.();
      stopSound = null;
      set({ ...initial });
    },

    hangup() {
      const { callId } = get();
      if (callId) getSocket().emit('call:end', { callId });
      finish(get().phase === 'outgoing' ? 'cancelled' : 'ended');
    },

    toggleMute() {
      const track = get().micStream?.getAudioTracks()[0];
      if (!track) return;
      track.enabled = !track.enabled;
      set({ muted: !track.enabled });
      sendState();
    },

    async toggleCamera() {
      const { camStream, facing } = get();
      if (camStream) {
        stopStream(camStream); // turns the camera light off
        await tx(CAM)?.sender.replaceTrack(null);
        set({ camStream: null });
      } else {
        try {
          const cam = await navigator.mediaDevices.getUserMedia({ video: camConstraints(facing) });
          await tx(CAM)?.sender.replaceTrack(cam.getVideoTracks()[0]);
          set({ camStream: cam });
        } catch (e) {
          return toast({ title: 'Camera unavailable', body: friendlyMediaError(e, 'Camera'), tone: 'error' });
        }
      }
      sendState();
    },

    async flipCamera() {
      const { camStream, facing } = get();
      const next: Facing = facing === 'user' ? 'environment' : 'user';
      camDeviceId = '';
      set({ facing: next });
      if (!camStream) return;
      try {
        stopStream(camStream); // some phones can't open two cameras at once
        const cam = await navigator.mediaDevices.getUserMedia({ video: camConstraints(next) });
        await tx(CAM)?.sender.replaceTrack(cam.getVideoTracks()[0]);
        set({ camStream: cam });
      } catch (e) {
        set({ camStream: null });
        await tx(CAM)?.sender.replaceTrack(null);
        toast({ title: 'Could not switch camera', body: friendlyMediaError(e, 'Camera'), tone: 'error' });
        sendState();
      }
    },

    async toggleScreen() {
      const { screenStream } = get();
      const stop = async () => {
        stopStream(get().screenStream);
        await tx(SCREEN)?.sender.replaceTrack(null);
        await tx(SCREEN_AUDIO)?.sender.replaceTrack(null);
        set({ screenStream: null });
        sendState();
      };
      if (screenStream) return stop();
      if (!canShareScreen()) return toast({ title: "This browser can't share its screen", body: 'Use Chrome, Edge or Firefox on a computer.', tone: 'warn' });
      try {
        const screen = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 30, max: 60 }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, // tab/system audio for watch-alongs
        });
        const v = screen.getVideoTracks()[0];
        v.contentHint = 'detail';
        v.onended = () => void stop(); // browser's own "Stop sharing" button
        await tx(SCREEN)?.sender.replaceTrack(v);
        await tx(SCREEN_AUDIO)?.sender.replaceTrack(screen.getAudioTracks()[0] ?? null);
        const sender = tx(SCREEN)?.sender;
        if (sender) {
          const p = sender.getParameters();
          if (p.encodings?.[0]) {
            p.encodings[0].maxBitrate = 2_500_000;
            await sender.setParameters(p).catch(() => {});
          }
        }
        set({ screenStream: screen });
        sendState();
      } catch (e) {
        if ((e as DOMException)?.name !== 'NotAllowedError') toast({ title: 'Screen share failed', tone: 'error' });
      }
    },

    async setDevice(kind, deviceId) {
      if (kind === 'audiooutput') return set({ sinkId: deviceId });
      if (kind === 'audioinput') {
        micDeviceId = deviceId;
        const old = get().micStream;
        if (!old) return;
        try {
          const mic = await getMic();
          mic.getAudioTracks()[0].enabled = !get().muted;
          await tx(MIC)?.sender.replaceTrack(mic.getAudioTracks()[0]);
          stopStream(old);
          set({ micStream: mic });
        } catch (e) {
          toast({ title: 'Could not switch microphone', body: friendlyMediaError(e, 'Microphone'), tone: 'error' });
        }
        return;
      }
      camDeviceId = deviceId;
      const old = get().camStream;
      if (!old) return;
      try {
        stopStream(old);
        const cam = await navigator.mediaDevices.getUserMedia({ video: camConstraints(get().facing) });
        await tx(CAM)?.sender.replaceTrack(cam.getVideoTracks()[0]);
        set({ camStream: cam });
      } catch (e) {
        set({ camStream: null });
        toast({ title: 'Could not switch camera', body: friendlyMediaError(e, 'Camera'), tone: 'error' });
        sendState();
      }
    },

    setMinimized(v) {
      set({ minimized: v });
    },
  };
});

export const inCall = (s: Pick<CallState, 'phase'>) => s.phase === 'outgoing' || s.phase === 'connecting' || s.phase === 'active';

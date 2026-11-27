import { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/format';

/** <video> bound to a MediaStream. Always muted: audio is played by <RemoteAudio>. */
export function StreamVideo({
  stream,
  mirror,
  fit = 'cover',
  className,
}: {
  stream: MediaStream | null;
  mirror?: boolean;
  fit?: 'cover' | 'contain';
  className?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    if (stream) void el.play().catch(() => {});
  }, [stream]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      disablePictureInPicture
      className={cn('h-full w-full bg-black', fit === 'cover' ? 'object-cover' : 'object-contain', mirror && '-scale-x-100', className)}
    />
  );
}

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

/** Hidden audio output for the remote side (stays mounted while minimized). */
export function RemoteAudio({ stream, sinkId }: { stream: MediaStream | null; sinkId: string }) {
  const ref = useRef<SinkAudio>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    if (stream) void el.play().catch(() => {});
  }, [stream]);
  useEffect(() => {
    if (sinkId && ref.current?.setSinkId) void ref.current.setSinkId(sinkId).catch(() => {});
  }, [sinkId]);
  return <audio ref={ref} autoPlay playsInline className="hidden" />;
}

let sharedCtx: AudioContext | null = null;

/** True while the stream's audio is above a speaking threshold. */
export function useSpeaking(stream: MediaStream | null, enabled = true) {
  const [speaking, setSpeaking] = useState(false);
  const track = stream?.getAudioTracks()[0];

  useEffect(() => {
    if (!track || !enabled || track.readyState === 'ended') {
      setSpeaking(false);
      return;
    }
    sharedCtx ??= new AudioContext();
    const ctx = sharedCtx;
    void ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(new MediaStream([track]));
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    an.smoothingTimeConstant = 0.6;
    src.connect(an);
    const buf = new Uint8Array(an.fftSize);
    let quietSince = 0;
    let on = false;
    const id = window.setInterval(() => {
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += (v - 128) ** 2;
      const rms = Math.sqrt(sum / buf.length) / 128;
      const now = performance.now();
      if (rms > 0.045 && track.enabled) {
        quietSince = now;
        if (!on) setSpeaking((on = true));
      } else if (on && now - quietSince > 350) {
        setSpeaking((on = false));
      }
    }, 80);
    return () => {
      clearInterval(id);
      src.disconnect();
    };
  }, [track, enabled]);

  return speaking;
}

/** Live mm:ss / h:mm:ss timer. */
export function useTimer(since: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [since]);
  if (!since) return '';
  const s = Math.max(0, Math.floor((now - since) / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return h ? `${h}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

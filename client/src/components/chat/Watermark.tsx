import { useAuth } from '../../store/auth';

/** Faint tiled username + date, so leaked screenshots can be traced back to the viewer. */
export function Watermark({ opacity = 0.09 }: { opacity?: number }) {
  const me = useAuth((s) => s.me);
  const text = `@${me?.username ?? ''} · ${new Date().toLocaleDateString()}`;
  const svg = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="140"><text x="10" y="80" fill="white" font-family="Inter, sans-serif" font-size="14" transform="rotate(-24 120 70)">${text}</text></svg>`,
  );
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0"
      style={{ backgroundImage: `url("data:image/svg+xml,${svg}")`, opacity }}
    />
  );
}

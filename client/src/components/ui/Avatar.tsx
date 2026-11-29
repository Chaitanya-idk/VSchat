import { cn, statusColor } from '../../lib/format';
import type { Status } from '../../lib/types';

interface Props {
  user: { displayName: string; avatarUrl: string | null; accentColor?: string };
  size?: number;
  status?: Status | 'INVISIBLE';
  ring?: string; // colour behind the status dot (matches the surface it sits on)
  className?: string;
}

export function Avatar({ user, size = 40, status, ring = 'var(--color-panel)', className }: Props) {
  const dot = Math.max(10, Math.round(size * 0.3));
  return (
    <div className={cn('relative shrink-0', className)} style={{ width: size, height: size }}>
      {user.avatarUrl ? (
        <img
          src={user.avatarUrl}
          alt=""
          draggable={false}
          className="h-full w-full rounded-full object-cover"
          loading="lazy"
        />
      ) : (
        <div
          className="flex h-full w-full items-center justify-center rounded-full font-extrabold leading-none"
          style={{
            // Route bullet: the friend's own colour, flat, with ink chosen for contrast.
            background: `radial-gradient(circle at 30% 25%, rgb(255 255 255 / 0.45), transparent 55%), ${user.accentColor ?? '#6fb4ff'}`,
            boxShadow: `inset 0 -${size / 10}px ${size / 5}px rgb(0 0 0 / 0.25), 0 0 ${size / 3}px -${size / 10}px ${user.accentColor ?? '#6fb4ff'}`,
            color: inkFor(user.accentColor ?? '#6fb4ff'),
            fontSize: size * 0.44,
            paddingTop: size * 0.06,
          }}
        >
          {user.displayName.slice(0, 1).toUpperCase()}
        </div>
      )}
      {status && (
        <span
          className={cn('absolute rounded-full transition-colors duration-300', statusColor[status])}
          style={{
            width: dot,
            height: dot,
            right: -1,
            bottom: -1,
            boxShadow: `0 0 0 ${Math.max(2, size / 16)}px ${ring}${STATUS_GLOW[status] ? `, 0 0 10px 1px ${STATUS_GLOW[status]}` : ''}`,
          }}
          title={status}
        />
      )}
    </div>
  );
}

const STATUS_GLOW: Partial<Record<string, string>> = { ONLINE: '#3ad07a', IDLE: '#f0a13a', DND: '#ff5d50' };

/** Dark ink on light route colours, light ink on dark ones. */
function inkFor(hex: string) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);
  if (!m) return '#17130a';
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.25 ? '#17130a' : '#f2efe6';
}

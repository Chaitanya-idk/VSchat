import { useId } from 'react';
import { cn } from '../../lib/format';

/** VSChat mark: a chat bubble holding a "V" — two friends (stations) whose
 *  route lines meet at one glowing point. Mirrors public/favicon.svg. */
export function LogoMark({ size = 40, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={cn('shrink-0 drop-shadow-[0_0_10px_rgb(111_180_255/0.45)]', className)}
      aria-hidden
    >
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7cc0ff" />
          <stop offset=".55" stopColor="#8b7bff" />
          <stop offset="1" stopColor="#ff5fa8" />
        </linearGradient>
        <radialGradient id={`${id}f`} cx=".3" cy=".22" r=".95">
          <stop offset="0" stopColor="#22306e" />
          <stop offset="1" stopColor="#070b1c" />
        </radialGradient>
      </defs>
      <path
        d="M14 5h36a10 10 0 0 1 10 10v25a10 10 0 0 1-10 10H27l-11 9v-9h-2A10 10 0 0 1 4 40V15A10 10 0 0 1 14 5z"
        fill={`url(#${id}f)`}
        stroke={`url(#${id}g)`}
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
      <path d="M19 17l13 22 13-22" fill="none" stroke={`url(#${id}g)`} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="19" cy="17" r="4.3" fill="#070b1c" stroke="#fff" strokeWidth="2.6" />
      <circle cx="45" cy="17" r="4.3" fill="#070b1c" stroke="#fff" strokeWidth="2.6" />
      <circle cx="32" cy="39" r="4.6" fill="#fff" />
    </svg>
  );
}

/** Logo + wordmark. `hero` is the large, highlighted version pinned to the page corner. */
export function Brand({ size = 36, hero = false }: { size?: number; hero?: boolean }) {
  const mark = (
    <div className="group flex items-center gap-3">
      <span className="transition-transform duration-500 [transform-style:preserve-3d] group-hover:[transform:rotateY(180deg)]" style={{ perspective: 400 }}>
        <LogoMark size={size} />
      </span>
      <span className={cn('font-black leading-none tracking-[-0.02em]', hero ? 'text-[28px]' : 'text-[23px]')}>
        VS<span className="text-neon">Chat</span>
      </span>
    </div>
  );
  if (!hero) return mark;
  return (
    <div className="glass neon-edge pointer-events-auto inline-flex items-center rounded-2xl py-2.5 pl-3 pr-5 shadow-[0_10px_40px_-12px_rgb(111_180_255/0.45)]">
      {mark}
    </div>
  );
}

import { Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from 'lucide-react';
import { cn } from '../../lib/format';
import type { CallPayload } from '../../lib/types';
import { useCall } from '../../store/call';
import { useChat } from '../../store/chat';

const dur = (s: number) => {
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : m ? `${m}:${String(s % 60).padStart(2, '0')}` : `${s}s`;
};

/** "Missed video call", "Voice call · 4:12": the log entry is written by the caller. */
export function callLabel(p: CallPayload, mine: boolean) {
  const kind = p.video ? 'video call' : 'voice call';
  switch (p.outcome) {
    case 'completed':
      return `${p.video ? 'Video' : 'Voice'} call · ${dur(p.duration)}`;
    case 'declined':
      return mine ? `${cap(kind)} declined` : `You declined a ${kind}`;
    case 'failed':
      return `${cap(kind)} failed`;
    default: // missed / cancelled: from the callee's side both are a missed call
      return mine ? `${cap(kind)} – no answer` : `Missed ${kind}`;
  }
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function CallLogMessage({ payload, mine }: { payload: CallPayload; mine: boolean }) {
  const start = useCall((s) => s.start);
  const idle = useCall((s) => s.phase === 'idle');
  const friendId = useChat((s) => s.activeFriend);
  const missed = payload.outcome !== 'completed';
  const Icon = missed && !mine ? PhoneMissed : mine ? PhoneOutgoing : PhoneIncoming;

  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-panel px-3.5 py-2.5">
      <span className={cn('flex h-9 w-9 items-center justify-center rounded-full', missed && !mine ? 'bg-dnd/15 text-dnd' : 'bg-online/15 text-online')}>
        <Icon className="h-4 w-4" />
      </span>
      <p className="text-sm font-semibold">{callLabel(payload, mine)}</p>
      {friendId && (
        <button
          disabled={!idle}
          onClick={() => void start(friendId, payload.video)}
          className="ml-1 rounded-full bg-elevated p-2 text-text transition enabled:hover:bg-online enabled:hover:text-white disabled:opacity-40"
          aria-label="Call back"
          title="Call back"
        >
          {payload.video ? <Video className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
        </button>
      )}
    </div>
  );
}

import type { ReactElement } from 'react';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import { formatRelativeCompact } from '@/lib/formatTime';

interface SessionPeekProps {
  title: string;
  updatedAt?: string | null;
  summary?: string | null;
  children: ReactElement;
}

function fullDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** Hover preview for a rail session: when it was last active plus its summary. */
export function SessionPeek({ title, updatedAt, summary, children }: SessionPeekProps) {
  const ago = updatedAt ? formatRelativeCompact(updatedAt) : '';
  const when = [ago && ago !== '—' ? ago : '', fullDate(updatedAt)].filter(Boolean).join(' · ');
  const text = summary?.trim();
  return (
    <HoverCard openDelay={450} closeDelay={80}>
      <HoverCardTrigger asChild>{children}</HoverCardTrigger>
      <HoverCardContent
        side="right"
        align="start"
        sideOffset={16}
        collisionPadding={12}
        className="poly-session-peek"
      >
        <p className="poly-session-peek__title truncate">{title}</p>
        {when ? <p className="poly-session-peek__meta truncate">{when}</p> : null}
        <p className={`poly-session-peek__body line-clamp-3${text ? '' : ' poly-session-peek__body--empty'}`}>
          {text || 'No summary yet — it appears after a few exchanges.'}
        </p>
      </HoverCardContent>
    </HoverCard>
  );
}

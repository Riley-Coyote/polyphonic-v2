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
      <HoverCardContent side="right" align="start" sideOffset={14} collisionPadding={12} className="w-72 rounded-xl p-3.5">
        <p className="truncate text-[13px] font-medium text-foreground">{title}</p>
        {when ? <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">{when}</p> : null}
        <p className="mt-2 line-clamp-4 text-[12px] leading-relaxed text-muted-foreground">
          {text || 'No summary yet — it appears after a few exchanges.'}
        </p>
      </HoverCardContent>
    </HoverCard>
  );
}

import type { ReactElement } from 'react';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import { formatRelativeCompact } from '@/lib/formatTime';

interface SessionPeekProps {
  title: string;
  mindName?: string | null;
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

function isRelativeToken(token: string): boolean {
  return token === 'now' || /^\d+[mhd]$/.test(token);
}

/** Hover preview for a rail session: full title, mind, last active time, and optional summary. */
export function SessionPeek({ title, mindName, updatedAt, summary, children }: SessionPeekProps) {
  const ago = updatedAt ? formatRelativeCompact(updatedAt) : '';
  const formattedDate = fullDate(updatedAt);
  const whenParts: string[] = [];
  if (mindName?.trim()) whenParts.push(mindName.trim());
  if (ago && ago !== '—' && isRelativeToken(ago)) {
    whenParts.push(ago);
  }
  if (formattedDate) {
    whenParts.push(formattedDate);
  }
  const meta = whenParts.join(' · ');
  const text = summary?.trim();
  return (
    <HoverCard openDelay={480} closeDelay={80}>
      <HoverCardTrigger asChild>{children}</HoverCardTrigger>
      <HoverCardContent
        side="right"
        align="start"
        sideOffset={16}
        collisionPadding={12}
        className="poly-session-peek"
      >
        <p className="poly-session-peek__title">{title}</p>
        {meta ? <p className="poly-session-peek__meta truncate">{meta}</p> : null}
        {text ? <p className="poly-session-peek__body line-clamp-3">{text}</p> : null}
      </HoverCardContent>
    </HoverCard>
  );
}

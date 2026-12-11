import type { HTMLAttributes } from 'react';
import { useSlidingMark } from '@/hooks/useSlidingMark';
import { cn } from '@/lib/utils';

const CHOSEN = ':scope > [aria-pressed="true"]';

/**
 * A segmented control's track. Its options are `.poly-seg-btn` buttons that
 * say which one is chosen with aria-pressed; one thumb slides between them.
 */
export function SegTrack({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const mark = useSlidingMark<HTMLDivElement>(CHOSEN);
  return <div ref={mark} className={cn('poly-seg-track', className)} {...rest} />;
}

export default SegTrack;

import type { HTMLAttributes, KeyboardEvent } from 'react';
import { useSlidingMark } from '@/hooks/useSlidingMark';
import { cn } from '@/lib/utils';

const CHOSEN = ':scope > [aria-checked="true"], :scope > [aria-pressed="true"]';

/**
 * A segmented control's track. Its options are `.poly-seg-btn` controls
 * marking the active option with `aria-checked="true"` inside a radiogroup;
 * one thumb slides between them. Supports arrow, Home, and End navigation.
 */
export function SegTrack({ className, onKeyDown, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const mark = useSlidingMark<HTMLDivElement>(CHOSEN);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (
      event.key !== 'ArrowRight' &&
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return;
    }
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        ':scope > button:not(:disabled), :scope > [role="radio"]:not([aria-disabled="true"])',
      ),
    );
    if (items.length < 2) return;
    const currentIndex = items.findIndex((item) => item === document.activeElement);
    if (currentIndex < 0) return;

    let nextIndex = currentIndex;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % items.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + items.length) % items.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = items.length - 1;
    }
    if (nextIndex === currentIndex) return;
    event.preventDefault();
    const target = items[nextIndex];
    target.focus();
    target.click();
  };

  return (
    <div
      ref={mark}
      role={rest.role ?? 'radiogroup'}
      className={cn('poly-seg-track', className)}
      onKeyDown={handleKeyDown}
      {...rest}
    />
  );
}

export default SegTrack;

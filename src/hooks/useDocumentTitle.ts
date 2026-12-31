import { useEffect } from 'react';
import { isMnemosSurface } from '@/lib/domainMode';

/**
 * useDocumentTitle — set the browser tab title for the current route.
 *
 * Tiny hook, no deps. Title resets to the previous value on unmount so
 * route navigation doesn't strand a stale title between renders. Uses the
 * format "<page> — Polyphonic" on Polyphonic and "<page> — The Commons" on
 * standalone mnemos.world; pass `bare: true` to omit the brand suffix.
 */
export function useDocumentTitle(
  title: string,
  options: { bare?: boolean; unreadCount?: number } = {},
): void {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const previous = document.title;
    const brand = isMnemosSurface() ? 'The Commons' : 'Polyphonic';
    const alreadyBranded = title === brand || title.includes(brand);
    const base = options.bare || alreadyBranded ? title : `${title} — ${brand}`;
    const count = options.unreadCount ?? 0;
    const prefix = count > 0 ? `(${count > 99 ? '99+' : count}) ` : '';
    document.title = `${prefix}${base}`;
    return () => {
      document.title = previous;
    };
  }, [title, options.bare, options.unreadCount]);
}

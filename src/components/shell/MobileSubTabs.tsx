import { useEffect, useRef } from 'react';

interface MobileSubTab {
  id: string;
  label: string;
  count?: number;
}

interface MobileSubTabsProps {
  items: MobileSubTab[];
  activeId: string;
  onSelect: (id: string) => void;
  ariaLabel: string;
}

/**
 * Horizontal pill sub-navigation rendered strictly on `<768px` viewports so
 * Memory, Mind, Profile, Projects, and Settings sub-views are always directly
 * reachable without the desktop 220px context rail.
 */
export function MobileSubTabs({ items, activeId, onSelect, ariaLabel }: MobileSubTabsProps) {
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const activeEl = nav.querySelector<HTMLButtonElement>('[data-active="true"]');
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'instant' as ScrollBehavior });
    }
  }, [activeId]);

  return (
    <nav ref={navRef} className="poly-mobile-subtabs" aria-label={ariaLabel}>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="poly-mobile-subtab"
          data-active={activeId === item.id ? 'true' : undefined}
          aria-current={activeId === item.id ? 'page' : undefined}
          onClick={() => onSelect(item.id)}
        >
          {item.label}
          {typeof item.count === 'number' && item.count > 0 ? ` · ${item.count}` : ''}
        </button>
      ))}
    </nav>
  );
}

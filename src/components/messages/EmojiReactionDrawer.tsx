import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Clock, Search, X } from 'lucide-react';
import {
  EMOJI_CATEGORIES,
  searchEmojiCatalog,
  type EmojiCatalogItem,
} from '@/lib/emojiCatalog';
import {
  isValidEmojiReaction,
  normalizeTapbackKind,
  readRecentEmojis,
  type TapbackKind,
} from '@/lib/tapbacks';

export interface EmojiReactionDrawerProps {
  align: 'left' | 'right';
  side: 'top' | 'bottom';
  selectedKinds: ReadonlySet<TapbackKind>;
  onSelect: (kind: TapbackKind) => void;
  onClose: () => void;
}

const RECENT_CATEGORY_ID = 'recent';

export default function EmojiReactionDrawer({
  align,
  side,
  selectedKinds,
  onSelect,
  onClose,
}: EmojiReactionDrawerProps) {
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>(RECENT_CATEGORY_ID);
  const [hoveredItem, setHoveredItem] = useState<{ emoji: string; name: string } | null>(null);
  const [shiftX, setShiftX] = useState(0);
  const [resolvedSide, setResolvedSide] = useState<'top' | 'bottom'>(side);

  const recentItems = useMemo<readonly EmojiCatalogItem[]>(() => {
    const recents = readRecentEmojis();
    const byEmoji = new Map<string, string>();
    for (const category of EMOJI_CATEGORIES) {
      for (const item of category.items) {
        if (!byEmoji.has(item.emoji)) byEmoji.set(item.emoji, item.name);
      }
    }
    return recents.map((emoji) => ({
      emoji,
      name: byEmoji.get(emoji) ?? 'Recent emoji',
      keywords: (byEmoji.get(emoji) ?? '').toLowerCase(),
    }));
  }, []);

  const trimmedQuery = query.trim();
  const searchResults = useMemo(
    () => (trimmedQuery ? searchEmojiCatalog(trimmedQuery) : []),
    [trimmedQuery],
  );
  const directEmojiCandidate = useMemo(() => {
    if (!trimmedQuery) return null;
    if (!isValidEmojiReaction(trimmedQuery)) return null;
    if (searchResults.some((item) => item.emoji === trimmedQuery)) return null;
    return trimmedQuery;
  }, [trimmedQuery, searchResults]);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  // Clamp drawer inside viewport horizontally and flip vertically if clipped.
  useLayoutEffect(() => {
    const node = drawerRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const pad = 12;
    let dx = 0;
    if (rect.left < pad) {
      dx = pad - rect.left;
    } else if (rect.right > window.innerWidth - pad) {
      dx = window.innerWidth - pad - rect.right;
    }
    setShiftX(dx);

    const scrollHost = node.closest('.groups-transcript, .chat-scroll-area');
    const hostRect = scrollHost?.getBoundingClientRect();
    const topLimit = hostRect ? Math.max(hostRect.top + 8, 56) : 56;
    const bottomLimit = hostRect ? Math.min(hostRect.bottom - 8, window.innerHeight - 12) : window.innerHeight - 12;
    if (side === 'top' && rect.top < topLimit && rect.bottom + rect.height + 64 < bottomLimit + 180) {
      setResolvedSide('bottom');
    } else if (side === 'bottom' && rect.bottom > bottomLimit && rect.top - rect.height > topLimit - 80) {
      setResolvedSide('top');
    } else {
      setResolvedSide(side);
    }
  }, [side]);

  const jumpToCategory = (categoryId: string) => {
    setQuery('');
    setActiveCategory(categoryId);
    const grid = gridRef.current;
    if (!grid) return;
    const section = grid.querySelector<HTMLElement>(`[data-emoji-section="${categoryId}"]`);
    if (section) {
      grid.scrollTop = Math.max(0, section.offsetTop - 4);
    }
  };

  const isSelectedEmoji = (emoji: string): boolean => {
    const normalized = normalizeTapbackKind(emoji);
    return normalized ? selectedKinds.has(normalized) : false;
  };

  const handlePick = (emoji: string) => {
    const normalized = normalizeTapbackKind(emoji);
    if (!normalized) return;
    onSelect(normalized);
  };

  return (
    <div
      ref={drawerRef}
      className="poly-emoji-drawer"
      data-align={align}
      data-side={resolvedSide}
      style={shiftX !== 0 ? ({ ['--emoji-shift-x' as string]: `${Math.round(shiftX)}px` } as React.CSSProperties) : undefined}
      role="dialog"
      aria-label="Emoji reactions"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="poly-emoji-drawer__search-wrap">
        <Search size={13.5} strokeWidth={1.8} className="poly-emoji-drawer__search-icon" aria-hidden="true" />
        <input
          ref={searchInputRef}
          type="text"
          className="poly-emoji-drawer__search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search emojis…"
          aria-label="Search emojis"
          autoComplete="off"
          spellCheck={false}
        />
        {query ? (
          <button
            type="button"
            className="poly-emoji-drawer__search-clear"
            aria-label="Clear emoji search"
            onClick={() => {
              setQuery('');
              searchInputRef.current?.focus({ preventScroll: true });
            }}
          >
            <X size={12} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {!trimmedQuery ? (
        <div className="poly-emoji-drawer__tabs" role="tablist" aria-label="Emoji categories">
          <button
            type="button"
            role="tab"
            className="poly-emoji-drawer__tab"
            aria-selected={activeCategory === RECENT_CATEGORY_ID}
            data-active={activeCategory === RECENT_CATEGORY_ID ? 'true' : undefined}
            title="Recent"
            aria-label="Recent emojis"
            onClick={() => jumpToCategory(RECENT_CATEGORY_ID)}
          >
            <Clock size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
          {EMOJI_CATEGORIES.map((category) => (
            <button
              key={category.id}
              type="button"
              role="tab"
              className="poly-emoji-drawer__tab"
              aria-selected={activeCategory === category.id}
              data-active={activeCategory === category.id ? 'true' : undefined}
              title={category.label}
              aria-label={category.label}
              onClick={() => jumpToCategory(category.id)}
            >
              <span className="poly-emoji-glyph" aria-hidden="true">{category.icon}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div
        ref={gridRef}
        className="poly-emoji-drawer__body"
        onScroll={() => {
          if (trimmedQuery || !gridRef.current) return;
          const scrollTop = gridRef.current.scrollTop + 28;
          const sections = gridRef.current.querySelectorAll<HTMLElement>('[data-emoji-section]');
          let current = RECENT_CATEGORY_ID;
          for (const section of sections) {
            if (section.offsetTop <= scrollTop) {
              current = section.dataset.emojiSection || current;
            }
          }
          setActiveCategory(current);
        }}
      >
        {trimmedQuery ? (
          <div className="poly-emoji-drawer__section">
            {directEmojiCandidate ? (
              <button
                type="button"
                className="poly-emoji-drawer__direct"
                onClick={() => handlePick(directEmojiCandidate)}
              >
                <span className="poly-emoji-glyph poly-emoji-drawer__direct-glyph" aria-hidden="true">
                  {directEmojiCandidate}
                </span>
                <span>React with {directEmojiCandidate}</span>
              </button>
            ) : null}
            {searchResults.length > 0 ? (
              <div className="poly-emoji-drawer__grid" role="group" aria-label="Matching emojis">
                {searchResults.map((item) => {
                  const active = isSelectedEmoji(item.emoji);
                  return (
                    <button
                      key={`${item.emoji}-${item.name}`}
                      type="button"
                      className="poly-emoji-drawer__cell"
                      data-active={active ? 'true' : undefined}
                      aria-label={active ? `Remove ${item.name}` : item.name}
                      aria-pressed={active}
                      title={item.name}
                      onMouseEnter={() => setHoveredItem({ emoji: item.emoji, name: item.name })}
                      onFocus={() => setHoveredItem({ emoji: item.emoji, name: item.name })}
                      onClick={() => handlePick(item.emoji)}
                    >
                      <span className="poly-emoji-glyph" aria-hidden="true">{item.emoji}</span>
                    </button>
                  );
                })}
              </div>
            ) : !directEmojiCandidate ? (
              <div className="poly-emoji-drawer__empty">
                No matching emojis. You can also paste any emoji here.
              </div>
            ) : null}
          </div>
        ) : (
          <>
            <div className="poly-emoji-drawer__section" data-emoji-section={RECENT_CATEGORY_ID}>
              <div className="poly-emoji-drawer__heading">Frequently used</div>
              <div className="poly-emoji-drawer__grid">
                {recentItems.map((item) => {
                  const active = isSelectedEmoji(item.emoji);
                  return (
                    <button
                      key={`recent-${item.emoji}`}
                      type="button"
                      className="poly-emoji-drawer__cell"
                      data-active={active ? 'true' : undefined}
                      aria-label={active ? `Remove ${item.name}` : item.name}
                      aria-pressed={active}
                      title={item.name}
                      onMouseEnter={() => setHoveredItem({ emoji: item.emoji, name: item.name })}
                      onFocus={() => setHoveredItem({ emoji: item.emoji, name: item.name })}
                      onClick={() => handlePick(item.emoji)}
                    >
                      <span className="poly-emoji-glyph" aria-hidden="true">{item.emoji}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {EMOJI_CATEGORIES.map((category) => (
              <div
                key={category.id}
                className="poly-emoji-drawer__section"
                data-emoji-section={category.id}
              >
                <div className="poly-emoji-drawer__heading">{category.label}</div>
                <div className="poly-emoji-drawer__grid">
                  {category.items.map((item, idx) => {
                    const active = isSelectedEmoji(item.emoji);
                    return (
                      <button
                        key={`${category.id}-${idx}-${item.emoji}`}
                        type="button"
                        className="poly-emoji-drawer__cell"
                        data-active={active ? 'true' : undefined}
                        aria-label={active ? `Remove ${item.name}` : item.name}
                        aria-pressed={active}
                        title={item.name}
                        onMouseEnter={() => setHoveredItem({ emoji: item.emoji, name: item.name })}
                        onFocus={() => setHoveredItem({ emoji: item.emoji, name: item.name })}
                        onClick={() => handlePick(item.emoji)}
                      >
                        <span className="poly-emoji-glyph" aria-hidden="true">{item.emoji}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </>
        )}
      </div>

      <div className="poly-emoji-drawer__footer" aria-hidden="true">
        {hoveredItem ? (
          <>
            <span className="poly-emoji-glyph poly-emoji-drawer__preview">{hoveredItem.emoji}</span>
            <span className="poly-emoji-drawer__preview-name">{hoveredItem.name}</span>
          </>
        ) : (
          <span className="poly-emoji-drawer__hint">Pick any emoji to react</span>
        )}
      </div>
    </div>
  );
}

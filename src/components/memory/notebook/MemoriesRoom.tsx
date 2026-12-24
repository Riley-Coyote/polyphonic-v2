import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import {
  MEMORY_PAGE_SIZE,
  MEMORY_SORTS,
  arrange,
  atDate,
  heatOf,
  isNew,
  isWarm,
  paginateMemories,
  plural,
  shortDay,
  tagsOf,
  visibleFiltersFor,
  visitOf,
  type MemoryFilter,
  type MemorySort,
  type MnemosRoomId,
  type NotebookBundle,
  type VisitStore,
} from '@/lib/mnemos';
import { MemoryInspectorPane } from './MemoryInspectorPane';
import { useVisibleMinute } from './useVisibleMinute';

const LazySensoryMemoryGallery = lazy(() => import('@/features/sensory-memory/SensoryMemoryGallery'));

export interface MemoriesRoomProps {
  bundle: NotebookBundle;
  selectedMemoryId: string | null;
  onSelectMemory: (id: string | null) => void;
  onSeeInMind: (id: string) => void;
  onGoTo: (room: MnemosRoomId, itemId?: string | null) => void;
  onCorrect: (id: string, nextContent: string, prevContent: string) => Promise<void>;
  onForget: (id: string) => Promise<void>;
}

const browserVisitStore: VisitStore | null =
  typeof window !== 'undefined'
    ? {
        get: (k) => {
          try {
            return window.localStorage.getItem(k);
          } catch {
            return null;
          }
        },
        set: (k, v) => {
          try {
            window.localStorage.setItem(k, v);
          } catch {
            /* ignore storage limits */
          }
        },
      }
    : null;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

/**
 * Memories reading room matching `notebook-dark.png` & `notebook.png`
 * inside the beta.14 rounded card:
 * - Sticky `Search its memory` (`/` shortcut), sort dropdown, filter chips
 * - Open-floor `-12px` plate-bleed rows with Mail-style `↑/↓` keyboard walk
 * - `PAGE = 60` pagination (+80 steps) with sentinel + manual load button
 * - Sticky `424px` right inspector with full `<SpecimenFamily>` Haeckel engraving
 * - Responsive `<720px` push detail pane with `← Memories`
 */
export function MemoriesRoom({
  bundle,
  selectedMemoryId,
  onSelectMemory,
  onSeeInMind,
  onGoTo,
  onCorrect,
  onForget,
}: MemoriesRoomProps) {
  const { life, memories, legacyMemories } = bundle;
  const nowDate = useVisibleMinute();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<MemoryFilter>('all');
  const [showSensoryGallery, setShowSensoryGallery] = useState(false);
  const [sort, setSort] = useState<MemorySort>('newest');
  const [shown, setShown] = useState(MEMORY_PAGE_SIZE);
  const [userClosed, setUserClosed] = useState(false);

  const searchRef = useRef<HTMLInputElement | null>(null);
  const splitRef = useRef<HTMLDivElement | null>(null);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [isWide, setIsWide] = useState(true);
  // Keep visit/heat arrangement anchored to mount / data changes instead of the
  // 60-second relative-time ticker (`nowDate`), so idle views never re-sort all memories every minute.
  const arrangeCtx = useMemo(() => {
    const bucketNowMs = Date.now();
    const since =
      bundle.source === 'sample'
        ? 0
        : visitOf(life.identity.agentId || 'luca', bucketNowMs, browserVisitStore);
    const heat = heatOf(life.hours, bucketNowMs);
    return { since, heat, model: life.identity.model };
  }, [bundle.source, life.hours, life.identity.agentId, life.identity.model]);

  const chips = useMemo(
    () => visibleFiltersFor(memories.memories, arrangeCtx, filter, query),
    [arrangeCtx, filter, memories.memories, query],
  );

  const ordered = useMemo(
    () => arrange(memories.memories, filter, sort, arrangeCtx, query),
    [arrangeCtx, filter, memories.memories, query, sort],
  );

  const page = useMemo(() => paginateMemories(ordered, shown), [ordered, shown]);

  // Reset pagination when query/filter/sort changes
  useEffect(() => {
    setShown(MEMORY_PAGE_SIZE);
  }, [filter, query, sort]);

  // Track split width for auto-opening the newest memory on wide viewports
  useEffect(() => {
    const el = splitRef.current;
    if (!el) return;
    const measure = () => setIsWide((el.clientWidth || window.innerWidth) > 720);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Ensure an explicitly selected memory deep in the list gets revealed
  useEffect(() => {
    if (!selectedMemoryId) return;
    setUserClosed(false);
    const idx = ordered.findIndex((m) => m.id === selectedMemoryId);
    if (idx >= shown) setShown(idx + 20);
  }, [ordered, selectedMemoryId, shown]);

  const activeMemory = useMemo(() => {
    if (selectedMemoryId) {
      const exact =
        ordered.find((m) => m.id === selectedMemoryId) ??
        memories.memories.find(
          (m) => m.id === selectedMemoryId && m.state !== 'archived',
        );
      if (exact) return exact;
    }
    if (isWide && !userClosed && ordered.length > 0) {
      return ordered[0];
    }
    return null;
  }, [isWide, memories.memories, ordered, selectedMemoryId, userClosed]);

  const activeIndex = activeMemory
    ? ordered.findIndex((m) => m.id === activeMemory.id)
    : -1;

  const openByIndex = useCallback(
    (nextIdx: number) => {
      const target = ordered[nextIdx];
      if (!target) return;
      setUserClosed(false);
      if (nextIdx >= shown) setShown(nextIdx + 20);
      onSelectMemory(target.id);
      window.requestAnimationFrame(() => {
        const btn = rowRefs.current.get(target.id);
        btn?.scrollIntoView({ block: 'nearest' });
      });
    },
    [onSelectMemory, ordered, shown],
  );

  // `/` search focus + Mail-style `↑/↓` keyboard walk
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/' && !isTypingTarget(e.target)) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (isTypingTarget(e.target) || showSensoryGallery) return;
      if (e.key === 'ArrowDown' && ordered.length > 0) {
        e.preventDefault();
        const next = activeIndex < 0 ? 0 : Math.min(ordered.length - 1, activeIndex + 1);
        openByIndex(next);
      } else if (e.key === 'ArrowUp' && ordered.length > 0) {
        e.preventDefault();
        const prev = activeIndex < 0 ? 0 : Math.max(0, activeIndex - 1);
        openByIndex(prev);
      } else if (e.key === 'Escape' && activeMemory && !isWide) {
        e.preventDefault();
        setUserClosed(true);
        onSelectMemory(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, activeMemory, isWide, onSelectMemory, openByIndex, ordered.length, showSensoryGallery]);

  // Incremental infinite scroll sentinel
  useEffect(() => {
    const el = moreRef.current;
    if (!el || !page.hasMore || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShown((cur) => Math.min(ordered.length, cur + 80));
        }
      },
      { rootMargin: '240px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [ordered.length, page.hasMore]);

  const handleForget = useCallback(
    async (id: string) => {
      const idx = ordered.findIndex((m) => m.id === id);
      const fallback = ordered[idx + 1]?.id ?? ordered[idx - 1]?.id ?? null;
      await onForget(id);
      onSelectMemory(fallback);
    },
    [onForget, onSelectMemory, ordered],
  );

  const countLabel = plural(ordered.length, 'memory', 'memories');

  return (
    <div
      ref={splitRef}
      className="poly-mnemos-split"
      data-open={activeMemory && !showSensoryGallery ? 'true' : undefined}
      data-testid="mnemos-memories-room"
    >
      <div
        className="poly-mnemos-split-grid poly-mnemos-split-grid--memories"
        style={showSensoryGallery ? { gridTemplateColumns: 'minmax(0, 1fr)' } : undefined}
      >
        {/* Left: sticky search + filter chips + -12px bleed rows */}
        <div className="poly-mnemos-list-col">
          <div className="poly-mnemos-tools">
            <div className="poly-mnemos-tools-top">
              <label className="poly-mnemos-search">
                <Search size={14} className="poly-mnemos-search-icon" aria-hidden="true" />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      if (query) {
                        setQuery('');
                      } else {
                        searchRef.current?.blur();
                      }
                    }
                  }}
                  placeholder="Search their memory"
                  aria-label="Search their memory"
                  data-testid="mnemos-memory-search"
                />
              </label>

              {!showSensoryGallery ? (
                <span className="poly-mnemos-sort-wrap">
                  <select
                    aria-label="Sort memories"
                    className="poly-mnemos-sort"
                    value={sort}
                    onChange={(e) => setSort(e.target.value as MemorySort)}
                    data-testid="mnemos-memory-sort"
                  >
                    {MEMORY_SORTS.map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={13}
                    className="poly-mnemos-sort-chev"
                    aria-hidden="true"
                  />
                </span>
              ) : null}
            </div>

            <div className="poly-mnemos-chips" role="group" aria-label="Filter memories">
              {chips.map((chip) => {
                const pressed = !showSensoryGallery && chip.id === filter;
                const showChipCount = chip.conditional && chip.n > 0;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    className="poly-mnemos-chip"
                    aria-pressed={pressed}
                    onClick={() => {
                      setShowSensoryGallery(false);
                      setFilter(chip.id);
                    }}
                    data-testid={`mnemos-chip-${chip.id}`}
                  >
                    {chip.label}
                    {showChipCount ? (
                      <span className="poly-mnemos-chip-n">
                        {chip.n.toLocaleString('en-US')}
                      </span>
                    ) : null}
                  </button>
                );
              })}
              <button
                type="button"
                className="poly-mnemos-chip"
                aria-pressed={showSensoryGallery}
                onClick={() => setShowSensoryGallery((prev) => !prev)}
                data-testid="mnemos-chip-sensory"
              >
                Visual &amp; Audio
              </button>
              {!showSensoryGallery ? (
                <span className="poly-mnemos-chips-count" data-testid="mnemos-memory-count">
                  {countLabel}
                </span>
              ) : null}
            </div>
          </div>

          {showSensoryGallery ? (
            <div style={{ paddingTop: 8 }}>
              <Suspense fallback={<p className="poly-mnemos-empty">Loading visual &amp; audio memories…</p>}>
                <LazySensoryMemoryGallery
                  agentId={life.identity.agentId || 'luca'}
                  agentName={life.identity.agentName || life.identity.name}
                  searchQuery={query}
                  onOpenEngram={(engramId) => {
                    setShowSensoryGallery(false);
                    setUserClosed(false);
                    onSelectMemory(engramId);
                  }}
                />
              </Suspense>
            </div>
          ) : page.items.length === 0 ? (
            <p className="poly-mnemos-empty">
              {query.trim()
                ? 'No memories match those words.'
                : filter !== 'all'
                  ? 'Nothing in this filter right now.'
                  : 'No memories kept yet.'}
            </p>
          ) : (
            <>
              <ul className="poly-mnemos-rows" aria-label="Memories">
                {page.items.map((m) => {
                  const isCurrent = activeMemory?.id === m.id;
                  const bornDate = atDate(m.born);
                  const rowTags = tagsOf(m, life.identity.model);
                  const fresh = isNew(m, arrangeCtx.since);
                  const warm = isWarm(m, arrangeCtx.heat);
                  return (
                    <li key={m.id}>
                      <button
                        ref={(node) => {
                          if (node) rowRefs.current.set(m.id, node);
                          else rowRefs.current.delete(m.id);
                        }}
                        type="button"
                        className="poly-mnemos-rowb"
                        aria-current={isCurrent ? 'true' : undefined}
                        onClick={() => {
                          setUserClosed(false);
                          onSelectMemory(m.id);
                        }}
                        data-testid={`mnemos-memory-row-${m.id}`}
                      >
                        <span className="poly-mnemos-row-meta">
                          {bornDate ? <span>{shortDay(bornDate, nowDate)}</span> : null}
                          {fresh ? <span className="warm">new</span> : null}
                          {rowTags.map((tag) => (
                            <span key={tag} className="tag">
                              {tag}
                            </span>
                          ))}
                          {warm ? <span className="warm">warm from their hours</span> : null}
                          {(m.recalls ?? 0) > 0 ? (
                            <span>
                              recalled {(m.recalls ?? 0).toLocaleString('en-US')}&times;
                            </span>
                          ) : null}
                        </span>
                        <span className="poly-mnemos-row-words">{m.content}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              {page.hasMore ? (
                <div ref={moreRef} style={{ padding: '18px 0 6px' }}>
                  <button
                    type="button"
                    className="poly-mnemos-btn"
                    onClick={() => setShown(page.nextCount)}
                  >
                    Show {page.remaining.toLocaleString('en-US')} more
                  </button>
                </div>
              ) : null}
            </>
          )}

          {legacyMemories.length > 0 ? (
            <details className="poly-mnemos-also" style={{ marginTop: 28 }}>
              <summary className="poly-mnemos-also-trigger">
                <span>Saved account notes</span>
                <span className="poly-mnemos-also-end">
                  <span>{legacyMemories.length.toLocaleString('en-US')}</span>
                  <ChevronRight
                    size={13}
                    className="poly-mnemos-also-chev"
                    aria-hidden="true"
                  />
                </span>
              </summary>
              <div className="poly-mnemos-also-body">
                <ul className="poly-mnemos-group-plate">
                  {legacyMemories.slice(0, 40).map((item) => {
                    const d = atDate(item.createdAt);
                    return (
                      <li key={item.id} className="poly-mnemos-group-row poly-mnemos-group-row--static">
                        <span className="poly-mnemos-group-row-title">{item.content}</span>
                        {d ? (
                          <span className="poly-mnemos-group-row-note">
                            {shortDay(d, nowDate)}
                          </span>
                        ) : null}
                        <span className="poly-mnemos-group-row-summary">
                          {[item.memoryType, item.standing && 'standing']
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </details>
          ) : null}
        </div>

        {/* Right: sticky 424px inspector (hidden while Visual & Audio gallery is active) */}
        {!showSensoryGallery ? (
          <div className="poly-mnemos-detail-col">
            {activeMemory ? (
              <div className="poly-mnemos-push">
                <button
                  type="button"
                  className="poly-mnemos-back"
                  onClick={() => {
                    setUserClosed(true);
                    onSelectMemory(null);
                  }}
                >
                  <ChevronLeft size={15} aria-hidden="true" />
                  Memories
                </button>
                <MemoryInspectorPane
                  memory={activeMemory}
                  bundle={bundle}
                  canStepPrev={activeIndex > 0}
                  canStepNext={activeIndex >= 0 && activeIndex < ordered.length - 1}
                  onStepPrev={() => openByIndex(Math.max(0, activeIndex - 1))}
                  onStepNext={() =>
                    openByIndex(Math.min(ordered.length - 1, activeIndex + 1))
                  }
                  onClose={() => {
                    setUserClosed(true);
                    onSelectMemory(null);
                  }}
                  onOpenMemory={(id) => {
                    setUserClosed(false);
                    onSelectMemory(id);
                  }}
                  onSeeInMind={onSeeInMind}
                  onGoTo={onGoTo}
                  onCorrect={onCorrect}
                  onForget={handleForget}
                />
              </div>
            ) : (
              <p className="poly-mnemos-empty" style={{ paddingTop: 12 }}>
                Choose a memory to see its figure and links.
              </p>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default MemoriesRoom;

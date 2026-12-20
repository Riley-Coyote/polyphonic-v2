import './sensory-memory.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Film, Image as ImageIcon, Loader2, Mic } from 'lucide-react';
import { listSensoryMemories, signSensoryMemoryUrl } from './api';
import { SensoryMemoryLightbox } from './SensoryMemoryLightbox';
import {
  SENSORY_FILTER_PILLS,
  formatSensoryDuration,
  isAudioSensory,
  isVisualSensory,
  modalitiesForCategory,
  modalityLabel,
  type SensoryFilterCategory,
  type SensoryMemoryItem,
} from './types';

function shortDayStamp(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return iso.slice(0, 10);
  }
}

function miniBars(seed: string): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Array.from({ length: 18 }, (_, idx) => {
    h ^= (idx + 7) * 2654435761;
    h = Math.imul(h, 2246822519);
    return 24 + (((h >>> 0) % 72));
  });
}

function LazySensoryThumbnail({ item }: { item: SensoryMemoryItem }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const isVisual = isVisualSensory(item.modality);
  const isAudio = isAudioSensory(item.modality);
  const bars = useMemo(() => miniBars(item.id), [item.id]);

  useEffect(() => {
    if (!isVisual) return;
    const node = hostRef.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '180px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [isVisual]);

  useEffect(() => {
    if (!isVisual || !visible) return;
    let active = true;
    const variant = item.has_thumbnail ?? Boolean(item.thumbnail_path) ? 'thumbnail' : 'original';
    void signSensoryMemoryUrl(item.id, variant)
      .then((res) => {
        if (active) setUrl(res.url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [isVisual, item.has_thumbnail, item.id, item.thumbnail_path, visible]);

  return (
    <div
      ref={hostRef}
      className={`poly-sensory-thumb${item.modality === 'sketch' ? ' poly-sensory-thumb--sketch' : ''}`}
    >
      <span className="poly-sensory-badge">
        {modalityLabel(item.modality)}
        {isAudio && item.duration_seconds ? ` · ${formatSensoryDuration(item.duration_seconds)}` : ''}
      </span>

      {isAudio ? (
        <div className="poly-sensory-audio-tile-viz" aria-hidden="true">
          <div style={{ display: 'flex', justifyContent: 'flex-end', color: 'var(--sm-ink-3)' }}>
            <Mic size={14} />
          </div>
          <div className="poly-sensory-audio-bars">
            {bars.map((pct, idx) => (
              <span key={idx} style={{ height: `${pct}%` }} />
            ))}
          </div>
        </div>
      ) : isVisual ? (
        url && !failed ? (
          <img
            src={url}
            alt={item.perceptual_summary || modalityLabel(item.modality)}
            loading="lazy"
          />
        ) : (
          <ImageIcon size={18} style={{ color: 'var(--sm-ink-3)' }} aria-hidden="true" />
        )
      ) : (
        <Film size={20} style={{ color: 'var(--sm-ink-3)' }} aria-hidden="true" />
      )}
    </div>
  );
}

export interface SensoryMemoryGalleryProps {
  agentId: string;
  agentName?: string;
  isPreview?: boolean;
  searchQuery?: string;
  onOpenEngram?: (engramId: string) => void;
}

export function SensoryMemoryGallery({
  agentId,
  agentName,
  isPreview = false,
  searchQuery = '',
  onOpenEngram,
}: SensoryMemoryGalleryProps) {
  const [category, setCategory] = useState<SensoryFilterCategory>('all');
  const [debouncedSearch, setDebouncedSearch] = useState(searchQuery);
  const [items, setItems] = useState<SensoryMemoryItem[]>([]);
  const [loading, setLoading] = useState(!isPreview);
  const [error, setError] = useState<string | null>(null);
  const [macMode, setMacMode] = useState(false);
  const [activeItem, setActiveItem] = useState<SensoryMemoryItem | null>(null);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setDebouncedSearch('');
      return;
    }
    const timer = window.setTimeout(() => setDebouncedSearch(searchQuery), 220);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const loadItems = useCallback(async () => {
    if (isPreview) {
      setLoading(false);
      setError(null);
      setItems([]);
      return;
    }
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await listSensoryMemories({
        agentId,
        modalities: modalitiesForCategory(category),
        search: debouncedSearch,
        limit: 48,
      });
      if (seq !== loadSeqRef.current) return;
      setItems(res.items);
      setMacMode(res.macMemoryMode);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not load visual & audio memories');
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [agentId, category, debouncedSearch, isPreview]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  return (
    <section
      className="poly-sensory"
      aria-label={agentName ? `${agentName}'s visual and audio memories` : 'Visual and audio memories'}
      data-testid="sensory-memory-gallery"
    >
      <div className="poly-sensory-bar">
        <div className="poly-sensory-pills" role="group" aria-label="Filter visual and audio memories">
          {SENSORY_FILTER_PILLS.map((pill) => (
            <button
              key={pill.id}
              type="button"
              className="poly-sensory-pill"
              aria-pressed={category === pill.id}
              onClick={() => setCategory(pill.id)}
              data-testid={`sensory-filter-${pill.id}`}
            >
              {pill.label}
            </button>
          ))}
        </div>
        <span className="poly-sensory-count">
          {loading ? 'Loading…' : `${items.length} ${items.length === 1 ? 'item' : 'items'}`}
        </span>
      </div>

      {macMode ? (
        <p className="poly-sensory-notice ch-consent">
          Mac Memory Mode is active. New cloud visual and audio memories stay paused while Mnemos lives locally on your Mac.
        </p>
      ) : null}

      {error ? (
        <div className="poly-sensory-notice">
          <div>{error}</div>
          <button
            type="button"
            className="poly-sensory-btn"
            style={{ marginTop: 10 }}
            onClick={() => void loadItems()}
          >
            Try again
          </button>
        </div>
      ) : loading ? (
        <div className="poly-sensory-notice" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Loader2 size={14} className="animate-spin" aria-hidden="true" />
          <span>Loading visual &amp; audio memories…</span>
        </div>
      ) : items.length === 0 ? (
        <p className="poly-sensory-empty">
          {isPreview
            ? 'Sign in to browse photos, sketches, and voice notes remembered here.'
            : searchQuery.trim()
              ? 'No visual or audio memories match that search.'
              : 'No visual or audio memories kept yet. Photos, sketches, and voice notes shared in chat appear here.'}
        </p>
      ) : (
        <div className="poly-sensory-grid">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className="poly-sensory-tile"
              onClick={() => setActiveItem(item)}
              data-testid={`sensory-tile-${item.id}`}
            >
              <LazySensoryThumbnail item={item} />
              <div className="poly-sensory-tile-body">
                <p className="poly-sensory-tile-summary">
                  {item.perceptual_summary || item.transcript || modalityLabel(item.modality)}
                </p>
                <div className="poly-sensory-tile-meta">
                  <span>{shortDayStamp(item.created_at)}</span>
                  <span>{item.emotional_tone || item.source_kind.replace(/_/g, ' ')}</span>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {activeItem ? (
        <SensoryMemoryLightbox
          item={activeItem}
          onClose={() => setActiveItem(null)}
          onDeleted={(deletedId) => {
            setItems((prev) => prev.filter((item) => item.id !== deletedId));
            setActiveItem(null);
          }}
          onOpenEngram={onOpenEngram}
        />
      ) : null}
    </section>
  );
}

export interface SensoryLinkedStripProps {
  engramId: string;
  agentId?: string;
  onOpenEngram?: (engramId: string) => void;
}

/**
 * Compact linked sensory memory strip mounted lazily inside
 * `MemoryInspectorPane` and `MemoryDetailDrawer`. Renders nothing when an
 * engram has no linked visual/audio memories.
 */
export function SensoryLinkedStrip({
  engramId,
  agentId,
  onOpenEngram,
}: SensoryLinkedStripProps) {
  const [items, setItems] = useState<SensoryMemoryItem[]>([]);
  const [activeItem, setActiveItem] = useState<SensoryMemoryItem | null>(null);

  useEffect(() => {
    if (!engramId) {
      setItems([]);
      return;
    }
    let active = true;
    setItems([]);
    void listSensoryMemories({ engramId, agentId, limit: 8 })
      .then((res) => {
        if (active) setItems(res.items);
      })
      .catch(() => {
        if (active) setItems([]);
      });
    return () => {
      active = false;
    };
  }, [agentId, engramId]);

  if (items.length === 0) return null;

  return (
    <div className="poly-sensory" style={{ gap: 8 }} data-testid="sensory-linked-strip">
      <div className="poly-sensory-strip">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className="poly-sensory-strip-card"
            onClick={() => setActiveItem(item)}
          >
            <div className="poly-sensory-strip-media">
              {isVisualSensory(item.modality) ? (
                <LazySensoryThumbnail item={item} />
              ) : isAudioSensory(item.modality) ? (
                <Mic size={16} aria-hidden="true" />
              ) : (
                <Film size={16} aria-hidden="true" />
              )}
            </div>
            <span className="poly-sensory-strip-caption">
              {item.perceptual_summary || item.transcript || modalityLabel(item.modality)}
            </span>
          </button>
        ))}
      </div>

      {activeItem ? (
        <SensoryMemoryLightbox
          item={activeItem}
          onClose={() => setActiveItem(null)}
          onDeleted={(deletedId) => {
            setItems((prev) => prev.filter((item) => item.id !== deletedId));
            setActiveItem(null);
          }}
          onOpenEngram={onOpenEngram}
        />
      ) : null}
    </div>
  );
}

export default SensoryMemoryGallery;

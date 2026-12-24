import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Download, ImageOff, Maximize2, Play } from 'lucide-react';
import { refreshAttachment } from '@/lib/attachmentApi';
import { sanitizeSvg, svgToSafeDataUrl } from '@/lib/sanitizeSvg';
import { safeOpenAttachmentUrl } from '@/lib/safeUrl';
import MediaLightbox, { type MediaLightboxItem } from './MediaLightbox';
import VideoPlayer, { formatMediaTime } from './VideoPlayer';

const MAX_GALLERY_REFRESH_RETRIES = 2;

export interface MediaGalleryGridProps {
  items: MediaLightboxItem[];
  onEditItem?: (item: MediaLightboxItem, prompt: string) => void;
  className?: string;
}

async function quickDownloadItem(item: MediaLightboxItem): Promise<void> {
  const base = (item.filename || item.title || item.alt || 'image')
    .replace(/\s+/g, '-')
    .toLowerCase()
    .slice(0, 60) || 'image';
  const hasExt = /\.[a-z0-9]{2,5}$/i.test(base);
  try {
    if (item.kind === 'svg' && item.svgSource) {
      const safeSvg = sanitizeSvg(item.svgSource);
      const blob = new Blob([safeSvg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = hasExt ? base : `${base}.svg`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    const res = await fetch(item.src);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const ext = blob.type.includes('png')
      ? 'png'
      : blob.type.includes('webp')
        ? 'webp'
        : blob.type.includes('gif')
          ? 'gif'
          : 'jpg';
    a.href = url;
    a.download = hasExt ? base : `${base}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  } catch {
    if (item.src) safeOpenAttachmentUrl(item.src);
  }
}

interface MediaTileProps {
  item: MediaLightboxItem;
  index: number;
  isSingleItem: boolean;
  overflowCount: number;
  onOpen: (index: number) => void;
  onMediaError?: (item: MediaLightboxItem) => Promise<boolean>;
  onMediaLoad?: (item: MediaLightboxItem) => void;
}

function MediaTile({
  item,
  index,
  isSingleItem,
  overflowCount,
  onOpen,
  onMediaError,
  onMediaLoad,
}: MediaTileProps) {
  const [loaded, setLoaded] = useState(item.kind !== 'image');
  const [errored, setErrored] = useState(false);
  const [videoDuration, setVideoDuration] = useState(item.durationHint ?? 0);

  useEffect(() => {
    setErrored(false);
    setLoaded(item.kind !== 'image');
  }, [item.src, item.poster, item.kind]);

  const cleanSvgUrl = useMemo(
    () => (item.kind === 'svg' && item.svgSource ? svgToSafeDataUrl(item.svgSource) : ''),
    [item.kind, item.svgSource],
  );

  const handleLoadFailure = () => {
    if (item.attachmentId && onMediaError) {
      void onMediaError(item).then((refreshed) => {
        if (!refreshed) setErrored(true);
      });
      return;
    }
    setErrored(true);
  };

  const isOverflow = overflowCount > 0;
  const descriptor = item.title || item.alt || item.filename || (item.kind === 'video' ? `Video ${index + 1}` : `Image ${index + 1}`);
  const triggerLabel = isOverflow ? `View ${overflowCount} more items` : `Open ${descriptor}`;
  const showQuickActions = !isOverflow && !errored && item.kind !== 'video';

  // Only apply intrinsic aspect-ratio on a single-item image tile (clamped to
  // [0.65, 2.2] with maxHeight: 460 so portraits never leave an empty plate).
  // Multi-image mosaics rely on CSS grid ratios (4/3 etc.) for even rows.
  let tileStyle: React.CSSProperties | undefined;
  if (
    isSingleItem
    && !isOverflow
    && item.kind === 'image'
    && item.width
    && item.height
    && item.width > 0
    && item.height > 0
  ) {
    const ratio = Math.min(2.2, Math.max(0.65, item.width / item.height));
    tileStyle = {
      aspectRatio: `${ratio}`,
      maxHeight: 460,
    };
  } else if (isSingleItem && !isOverflow && item.kind === 'image') {
    tileStyle = { maxHeight: 460 };
  }

  return (
    <div
      className="poly-media-tile"
      data-kind={item.kind}
      data-loaded={loaded ? 'true' : 'false'}
      data-overflow={isOverflow ? 'true' : undefined}
      style={tileStyle}
    >
      <button
        type="button"
        className="poly-media-tile__trigger"
        onClick={() => onOpen(index)}
        aria-label={triggerLabel}
        title={item.revisedPrompt || descriptor}
      >
        {errored ? (
          <span className="poly-media-tile__fallback">
            <ImageOff size={18} strokeWidth={1.6} aria-hidden="true" />
            <span>Unavailable</span>
          </span>
        ) : item.kind === 'video' ? (
          <>
            {item.poster ? (
              <img
                src={item.poster}
                alt={item.alt || descriptor}
                className="poly-media-tile__img"
                loading="lazy"
                decoding="async"
                onLoad={() => onMediaLoad?.(item)}
                onError={handleLoadFailure}
              />
            ) : (
              <video
                src={item.src}
                className="poly-media-tile__img"
                preload="metadata"
                muted
                playsInline
                aria-hidden="true"
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) setVideoDuration(d);
                  onMediaLoad?.(item);
                }}
                onError={handleLoadFailure}
              />
            )}
            {!isOverflow && (
              <>
                <span className="poly-media-tile__play" aria-hidden="true">
                  <Play size={16} fill="currentColor" strokeWidth={1.6} />
                </span>
                {videoDuration > 0 && (
                  <span className="poly-media-tile__duration" aria-hidden="true">
                    {formatMediaTime(videoDuration)}
                  </span>
                )}
              </>
            )}
          </>
        ) : item.kind === 'svg' && cleanSvgUrl ? (
          <span className="poly-media-tile__svg" aria-hidden="true">
            <img src={cleanSvgUrl} alt="" loading="lazy" decoding="async" />
          </span>
        ) : (
          <>
            {!loaded && <span className="poly-media-tile__placeholder" aria-hidden="true" />}
            <img
              src={item.src}
              alt={item.alt || ''}
              width={item.width}
              height={item.height}
              className="poly-media-tile__img"
              loading="lazy"
              decoding="async"
              onLoad={() => {
                setLoaded(true);
                onMediaLoad?.(item);
              }}
              onError={handleLoadFailure}
            />
          </>
        )}

        {isOverflow && (
          <span className="poly-media-tile__overflow" aria-hidden="true">
            +{overflowCount}
          </span>
        )}
      </button>

      {showQuickActions && (
        <div className="poly-media-tile__actions">
          <button
            type="button"
            className="poly-media-icon-btn"
            onClick={(e) => {
              e.stopPropagation();
              void quickDownloadItem(item);
            }}
            aria-label={`Download ${descriptor}`}
            title="Download"
          >
            <Download size={13} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="poly-media-icon-btn"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(index);
            }}
            aria-label={`Expand ${descriptor}`}
            title="Expand"
          >
            <Maximize2 size={13} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

export function MediaGalleryGrid({ items, onEditItem, className }: MediaGalleryGridProps) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [lightboxVideoTime, setLightboxVideoTime] = useState(0);
  const [refreshedUrls, setRefreshedUrls] = useState<
    Record<string, { src: string; poster?: string; expiresAt?: string }>
  >({});
  const retryCountsRef = useRef<Record<string, number>>({});
  const inFlightRef = useRef<Set<string>>(new Set());

  const resolvedItems = useMemo<MediaLightboxItem[]>(
    () =>
      items.map((item) => {
        const override = item.attachmentId ? refreshedUrls[item.attachmentId] : undefined;
        if (!override) return item;
        return {
          ...item,
          src: override.src || item.src,
          poster: override.poster ?? item.poster,
          expiresAt: override.expiresAt ?? item.expiresAt,
        };
      }),
    [items, refreshedUrls],
  );

  const requestRefresh = useCallback(async (attachmentId: string, reason: 'error' | 'expiry'): Promise<boolean> => {
    if (inFlightRef.current.has(attachmentId)) return false;
    if (reason === 'error') {
      const prevRetries = retryCountsRef.current[attachmentId] ?? 0;
      if (prevRetries >= MAX_GALLERY_REFRESH_RETRIES) return false;
      retryCountsRef.current[attachmentId] = prevRetries + 1;
    }
    inFlightRef.current.add(attachmentId);
    try {
      const updated = await refreshAttachment(attachmentId);
      const nextUrl = updated.preview?.url;
      if (!nextUrl) return false;
      setRefreshedUrls((prev) => ({
        ...prev,
        [attachmentId]: {
          src: nextUrl,
          poster: updated.preview?.thumbnailUrl,
          expiresAt: updated.preview?.expiresAt,
        },
      }));
      return true;
    } catch {
      return false;
    } finally {
      inFlightRef.current.delete(attachmentId);
    }
  }, []);

  // Proactively refresh signed URLs 60s before expiry for attachment-backed tiles.
  useEffect(() => {
    const timers: number[] = [];
    for (const item of resolvedItems) {
      if (!item.attachmentId || !item.expiresAt) continue;
      const expiryMs = new Date(item.expiresAt).getTime();
      if (!Number.isFinite(expiryMs)) continue;
      const delay = Math.max(0, expiryMs - Date.now() - 60_000);
      const id = item.attachmentId;
      timers.push(window.setTimeout(() => { void requestRefresh(id, 'expiry'); }, delay));
    }
    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [resolvedItems, requestRefresh]);

  const handleMediaError = useCallback(
    async (item: MediaLightboxItem): Promise<boolean> => {
      if (!item.attachmentId) return false;
      return requestRefresh(item.attachmentId, 'error');
    },
    [requestRefresh],
  );

  const handleMediaLoad = useCallback((item: MediaLightboxItem) => {
    if (item.attachmentId) {
      retryCountsRef.current[item.attachmentId] = 0;
    }
  }, []);

  const lightboxItems = useMemo<MediaLightboxItem[]>(
    () =>
      resolvedItems.map((item) => ({
        ...item,
        canEdit:
          item.canEdit === false
            ? false
            : Boolean(item.kind === 'image' && (item.onEdit || (item.storagePath && onEditItem))),
      })),
    [resolvedItems, onEditItem],
  );

  const count = resolvedItems.length;
  if (count === 0) return null;

  const openAt = (index: number, startTime = 0) => {
    setLightboxVideoTime(startTime);
    setLightboxIndex(index);
  };

  const singleVideo = count === 1 && resolvedItems[0].kind === 'video' ? resolvedItems[0] : null;
  const visible = resolvedItems.slice(0, 4);
  const overflowCount = Math.max(0, count - 4);
  const countAttr = count >= 5 ? '5+' : String(count);
  const videoDerivatives = resolvedItems.filter(
    (it) => it.kind === 'video' && (it.summaryText || it.transcriptText),
  );

  return (
    <>
      {singleVideo ? (
        <div className={`poly-media-single-video${className ? ` ${className}` : ''}`}>
          <VideoPlayer
            src={singleVideo.src}
            poster={singleVideo.poster}
            title={singleVideo.title || singleVideo.filename || singleVideo.alt}
            durationHint={singleVideo.durationHint}
            downloadName={singleVideo.filename || singleVideo.title}
            onExpand={(time) => openAt(0, time)}
            onError={
              singleVideo.attachmentId
                ? () => { void handleMediaError(singleVideo); }
                : undefined
            }
          />
        </div>
      ) : (
        <div
          className={`poly-media-grid${className ? ` ${className}` : ''}`}
          data-count={countAttr}
        >
          {visible.map((item, idx) => (
            <MediaTile
              key={item.id || `${idx}:${item.src}`}
              item={item}
              index={idx}
              isSingleItem={count === 1}
              overflowCount={idx === 3 ? overflowCount : 0}
              onOpen={(i) => openAt(i, 0)}
              onMediaError={handleMediaError}
              onMediaLoad={handleMediaLoad}
            />
          ))}
        </div>
      )}

      {videoDerivatives.length > 0 ? (
        <div className="poly-media-derivatives" style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
          {videoDerivatives.map((v, idx) => (
            <div key={v.id || `vd-${idx}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {v.summaryText ? (
                <div className="durable-media-summary">
                  <span>{videoDerivatives.length > 1 && v.title ? `Scene summary · ${v.title}` : 'Scene summary'}</span>
                  <p>{v.summaryText}</p>
                </div>
              ) : null}
              {v.transcriptText ? (
                <details className="durable-attachment-details">
                  <summary>
                    {videoDerivatives.length > 1 && v.title ? `Transcript · ${v.title}` : 'Transcript'}{' '}
                    <ChevronDown aria-hidden="true" />
                  </summary>
                  <pre className="durable-text-preview">{v.transcriptText}</pre>
                </details>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <MediaLightbox
        open={lightboxIndex !== null}
        onClose={() => setLightboxIndex(null)}
        items={lightboxItems}
        initialIndex={lightboxIndex ?? 0}
        initialTime={lightboxVideoTime}
        onEditItem={onEditItem}
      />
    </>
  );
}

export default MediaGalleryGrid;

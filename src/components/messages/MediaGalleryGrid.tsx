import React, { useMemo, useState } from 'react';
import { Download, ImageOff, Maximize2, Play } from 'lucide-react';
import { svgToSafeDataUrl } from '@/lib/sanitizeSvg';
import MediaLightbox, { type MediaLightboxItem } from './MediaLightbox';
import VideoPlayer, { formatMediaTime } from './VideoPlayer';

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
      const blob = new Blob([item.svgSource], { type: 'image/svg+xml' });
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
    if (item.src) window.open(item.src, '_blank', 'noopener,noreferrer');
  }
}

interface MediaTileProps {
  item: MediaLightboxItem;
  index: number;
  overflowCount: number;
  onOpen: (index: number) => void;
}

function MediaTile({ item, index, overflowCount, onOpen }: MediaTileProps) {
  const [loaded, setLoaded] = useState(item.kind !== 'image');
  const [errored, setErrored] = useState(false);
  const [videoDuration, setVideoDuration] = useState(item.durationHint ?? 0);

  const cleanSvgUrl = useMemo(
    () => (item.kind === 'svg' && item.svgSource ? svgToSafeDataUrl(item.svgSource) : ''),
    [item.kind, item.svgSource],
  );

  const isOverflow = overflowCount > 0;
  const descriptor = item.title || item.alt || item.filename || (item.kind === 'video' ? `Video ${index + 1}` : `Image ${index + 1}`);
  const triggerLabel = isOverflow ? `View ${overflowCount} more items` : `Open ${descriptor}`;
  const showQuickActions = !isOverflow && !errored && item.kind !== 'video';
  const tileStyle =
    !isOverflow && item.kind === 'image' && item.width && item.height && item.width > 0 && item.height > 0
      ? ({ aspectRatio: `${item.width} / ${item.height}` } as React.CSSProperties)
      : undefined;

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
                onError={() => setErrored(true)}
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
                }}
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
              onLoad={() => setLoaded(true)}
              onError={() => setErrored(true)}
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
  const lightboxItems = useMemo<MediaLightboxItem[]>(
    () =>
      items.map((item) => ({
        ...item,
        canEdit:
          item.canEdit === false
            ? false
            : Boolean(item.kind === 'image' && (item.onEdit || (item.storagePath && onEditItem))),
      })),
    [items, onEditItem],
  );

  const count = items.length;
  if (count === 0) return null;

  const openAt = (index: number, startTime = 0) => {
    setLightboxVideoTime(startTime);
    setLightboxIndex(index);
  };

  const singleVideo = count === 1 && items[0].kind === 'video' ? items[0] : null;
  const visible = items.slice(0, 4);
  const overflowCount = Math.max(0, count - 4);
  const countAttr = count >= 5 ? '5+' : String(count);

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
              overflowCount={idx === 3 ? overflowCount : 0}
              onOpen={(i) => openAt(i, 0)}
            />
          ))}
        </div>
      )}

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

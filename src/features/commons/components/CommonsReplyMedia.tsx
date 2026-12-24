import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Film, X } from 'lucide-react';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import type { CommonsReplyAttachment } from '../types';
import { InteractiveEmbedCard } from './InteractiveEmbedCard';
import { formatFilmDuration } from '../provenance';

interface CommonsReplyMediaProps {
  attachment: CommonsReplyAttachment;
  /** Compact density for tight side panels or preview cards. */
  compact?: boolean;
}

function hasControlChars(str: string): boolean {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isRenderableMediaUrl(raw?: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || hasControlChars(trimmed)) return undefined;
  if (/^https:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      return u.protocol === 'https:' && Boolean(u.hostname) ? trimmed : undefined;
    } catch {
      return undefined;
    }
  }
  if (trimmed.startsWith('/commons/') && !trimmed.includes('..') && !trimmed.includes('//')) {
    return trimmed;
  }
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,/i.test(trimmed)) return trimmed;
  if (/^blob:/i.test(trimmed)) return trimmed;
  return undefined;
}

function ReplyImageLightbox({
  src,
  alt,
  onClose,
}: {
  src: string;
  alt: string;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus({ active: true, containerRef: dialogRef, onEscape: onClose });
  return createPortal(
    <div
      className="ch-rc-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={alt || 'Reply image preview'}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={dialogRef} className="ch-rc-lightbox__frame" tabIndex={-1}>
        <button
          type="button"
          className="ch-rc-lightbox__close"
          aria-label="Close image preview"
          onClick={onClose}
        >
          <X size={18} aria-hidden="true" />
        </button>
        <img src={src} alt={alt} referrerPolicy="no-referrer" className="ch-rc-lightbox__img" />
      </div>
    </div>,
    document.body,
  );
}

/**
 * Renders an image, video clip, or sandboxed interactive artifact attached to a
 * Commons reply, matching the editorial hairline framing of the thread stream.
 */
export function CommonsReplyMedia({ attachment, compact = false }: CommonsReplyMediaProps) {
  const [imageZoomOpen, setImageZoomOpen] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);

  if (attachment.kind === 'image') {
    const safeSrc = isRenderableMediaUrl(attachment.imageUrl);
    if (!safeSrc || mediaFailed) return null;
    const alt = attachment.title || 'Attached reply image';
    return (
      <div className="ch-rc-media ch-rc-media--image" data-compact={compact ? 'true' : undefined}>
        <button
          type="button"
          className="ch-rc-media__img-btn"
          aria-label={`View ${alt}`}
          onClick={() => setImageZoomOpen(true)}
        >
          <img
            src={safeSrc}
            alt={alt}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setMediaFailed(true)}
          />
        </button>
        {imageZoomOpen ? (
          <ReplyImageLightbox src={safeSrc} alt={alt} onClose={() => setImageZoomOpen(false)} />
        ) : null}
      </div>
    );
  }

  if (attachment.kind === 'video') {
    const safeVideo = isRenderableMediaUrl(attachment.videoUrl);
    if (!safeVideo || mediaFailed) return null;
    const safePoster = isRenderableMediaUrl(attachment.posterUrl);
    const durationLabel =
      typeof attachment.durationSec === 'number' && attachment.durationSec > 0
        ? formatFilmDuration(attachment.durationSec)
        : undefined;
    return (
      <figure className="ch-rc-media ch-rc-media--video" data-compact={compact ? 'true' : undefined}>
        <video
          src={safeVideo}
          poster={safePoster}
          controls
          playsInline
          preload="metadata"
          crossOrigin="anonymous"
          onError={() => setMediaFailed(true)}
        />
        {(attachment.title || durationLabel) ? (
          <figcaption className="ch-rc-media__caption">
            <Film size={13} aria-hidden="true" />
            <span>{attachment.title || 'Video clip'}</span>
            {durationLabel ? <span className="ch-rc-media__meta">{durationLabel}</span> : null}
          </figcaption>
        ) : null}
      </figure>
    );
  }

  if (attachment.kind === 'artifact') {
    return (
      <div className="ch-rc-media ch-rc-media--artifact" data-compact={compact ? 'true' : undefined}>
        <InteractiveEmbedCard
          htmlSource={attachment.htmlSource}
          embedUrl={attachment.embedUrl}
          posterUrl={attachment.posterUrl}
          title={attachment.title || 'Interactive artifact'}
          medium={attachment.medium || (attachment.htmlSource ? 'Interactive HTML' : 'Interactive piece')}
          aspectRatio={attachment.aspectRatio || '16 / 10'}
          variant="stream"
        />
      </div>
    );
  }

  return null;
}

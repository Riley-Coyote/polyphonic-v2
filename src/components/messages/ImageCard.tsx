import { useEffect, useMemo, useState } from 'react';
import { Maximize2, Download, ImageOff } from 'lucide-react';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { safeOpenExternalUrl } from '@/lib/safeUrl';
import MediaLightbox, { type MediaLightboxItem } from './MediaLightbox';

interface Props {
  src?: string;
  alt?: string;
  agent?: 'luca' | 'vektor' | 'anima';
  /** Storage path for follow-up edits (passed to edit_image tool). */
  storagePath?: string;
  /** Revised prompt returned by the model — shown as caption tooltip. */
  revisedPrompt?: string;
  /** Optional external lightbox handler when hosted inside a parent collection. */
  onOpen?: () => void;
}

function formatAgentName(agent: Props['agent']): string | undefined {
  if (!agent) return undefined;
  return agent.charAt(0).toUpperCase() + agent.slice(1);
}

/**
 * Inline raster image card for generated images. Tap to open lightbox,
 * with quick download. Replaces ImagePreview for `generate_image`/`edit_image`
 * tool results so users get expand + download + edit-with-prompt UX.
 */
export default function ImageCard({ src, alt, agent, storagePath, revisedPrompt, onOpen }: Props) {
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setErrored(false);
  }, [src]);

  const lightboxItems = useMemo<MediaLightboxItem[]>(() => {
    if (!src) return [];
    return [{
      kind: 'image',
      src,
      alt,
      title: alt || 'Generated image',
      filename: alt,
      revisedPrompt,
      agentName: formatAgentName(agent),
      storagePath,
    }];
  }, [src, alt, revisedPrompt, agent, storagePath]);

  if (!src || errored) {
    if (isDesktopShell) {
      return (
        <div className="poly-img-card poly-img-card--empty" data-agent={agent}>
          <ImageOff size={18} strokeWidth={1.6} aria-hidden="true" />
          <span className="poly-img-card__empty-label">{alt || 'Image unavailable'}</span>
        </div>
      );
    }
    return (
      <div className="img-card img-card-empty" data-agent={agent}>
        <span className="img-prev-placeholder">{alt || 'image unavailable'}</span>
      </div>
    );
  }

  const handleOpen = () => {
    if (onOpen) {
      onOpen();
      return;
    }
    setOpen(true);
  };

  const handleQuickDownload = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res = await fetch(src);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const base = (alt || 'image').replace(/\s+/g, '-').toLowerCase().slice(0, 60) || 'image';
      const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
      a.href = url; a.download = `${base}.${ext}`; a.click();
      URL.revokeObjectURL(url);
    } catch {
      safeOpenExternalUrl(src);
    }
  };

  const onEditWithPrompt = (prompt: string) => {
    // Surface a chat instruction so the planner calls edit_image on this image.
    const sourceRef = storagePath ? ` (source storage_path: ${storagePath})` : '';
    const text = `Edit the previous image${sourceRef}: ${prompt}`;
    try {
      window.dispatchEvent(new CustomEvent('luca:prefill-composer', { detail: { text, autoSend: true } }));
    } catch { /* no-op */ }
  };

  if (isDesktopShell) {
    return (
      <>
        <div
          className="poly-img-card"
          data-agent={agent}
          data-loaded={loaded ? 'true' : 'false'}
        >
          <button
            type="button"
            className="poly-img-card__trigger"
            onClick={handleOpen}
            aria-label={`Open ${alt || 'image'} in fullscreen`}
            title={revisedPrompt || alt || 'View image'}
          >
            {!loaded && <span className="poly-img-card__placeholder" aria-hidden="true" />}
            <img
              src={src}
              alt={alt || ''}
              className="poly-img-card__img"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onLoad={() => setLoaded(true)}
              onError={() => setErrored(true)}
            />
          </button>
          <div className="poly-img-card__actions">
            <button
              type="button"
              className="poly-media-icon-btn"
              onClick={handleQuickDownload}
              aria-label={`Download ${alt || 'image'}`}
              title="Download"
            >
              <Download size={13} strokeWidth={1.8} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="poly-media-icon-btn"
              onClick={handleOpen}
              aria-label={`Expand ${alt || 'image'}`}
              title="Expand"
            >
              <Maximize2 size={13} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
        </div>
        {!onOpen && (
          <MediaLightbox
            open={open}
            onClose={() => setOpen(false)}
            src={src}
            alt={alt}
            filename={alt}
            items={lightboxItems}
            onEditWithPrompt={storagePath ? onEditWithPrompt : undefined}
          />
        )}
      </>
    );
  }

  return (
    <>
      <div
        className="img-card"
        data-agent={agent}
        title={revisedPrompt || alt || 'View image'}
      >
        <button
          type="button"
          onClick={handleOpen}
          aria-label={`Open ${alt || 'image'} in fullscreen`}
          style={{
            display: 'block',
            width: '100%',
            padding: 0,
            border: 'none',
            background: 'transparent',
            cursor: 'zoom-in',
          }}
        >
          {!loaded && <div className="img-card-shimmer" aria-hidden="true" />}
          <img
            src={src}
            alt={alt || ''}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setLoaded(true)}
            onError={() => setErrored(true)}
            style={{ opacity: loaded ? 1 : 0 }}
          />
        </button>
        <div className="img-card-overlay">
          <button
            type="button"
            className="img-card-chip"
            onClick={handleOpen}
            aria-label={`Expand ${alt || 'image'}`}
          >
            <Maximize2 size={12} aria-hidden="true" /> expand
          </button>
          <button
            type="button"
            className="img-card-chip"
            onClick={handleQuickDownload}
            aria-label={`Download ${alt || 'image'}`}
          >
            <Download size={12} aria-hidden="true" /> save
          </button>
        </div>
      </div>
      {!onOpen && (
        <MediaLightbox
          open={open}
          onClose={() => setOpen(false)}
          src={src}
          alt={alt}
          filename={alt}
          onEditWithPrompt={storagePath ? onEditWithPrompt : undefined}
        />
      )}
    </>
  );
}

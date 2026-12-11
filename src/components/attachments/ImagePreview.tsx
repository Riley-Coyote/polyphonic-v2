import React, { useState } from 'react';
import { ImageOff } from 'lucide-react';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import MediaLightbox from '@/components/messages/MediaLightbox';

interface Props {
  src?: string;
  alt?: string;
  agent?: 'luca' | 'vektor' | 'anima';
}

export default function ImagePreview({ src, alt = '', agent }: Props) {
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);
  const [open, setOpen] = useState(false);
  const showPlaceholder = !src || errored;

  if (isDesktopShell) {
    if (showPlaceholder) {
      return (
        <div className="poly-img-prev poly-img-prev--empty" data-agent={agent}>
          <ImageOff size={18} strokeWidth={1.6} aria-hidden="true" />
          <span className="poly-img-prev__empty-label">{alt || 'Image unavailable'}</span>
        </div>
      );
    }

    return (
      <>
        <button
          type="button"
          className="poly-img-prev"
          data-agent={agent}
          data-loaded={loaded ? 'true' : 'false'}
          onClick={() => setOpen(true)}
          aria-label={alt ? `Open ${alt} in fullscreen` : 'Open image in fullscreen'}
        >
          {!loaded && <span className="poly-img-prev__placeholder" aria-hidden="true" />}
          <img
            src={src}
            alt={alt}
            loading="lazy"
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={() => setErrored(true)}
          />
        </button>
        <MediaLightbox
          open={open}
          onClose={() => setOpen(false)}
          src={src}
          alt={alt}
          filename={alt || undefined}
        />
      </>
    );
  }

  return (
    <div className="img-prev" data-agent={agent}>
      {showPlaceholder ? (
        <span className="img-prev-placeholder">{alt || 'image'}</span>
      ) : (
        <img src={src} alt={alt} onError={() => setErrored(true)} />
      )}
    </div>
  );
}

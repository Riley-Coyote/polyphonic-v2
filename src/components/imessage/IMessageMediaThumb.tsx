import { useEffect, useState } from 'react';
import { MessageSquareText, Play } from 'lucide-react';
import {
  acquireIMessageMediaUrl,
  isSafeIMessageMediaPath,
  resolveIMessagePublicUrl,
} from '@/lib/imessageHub';

interface IMessageMediaThumbProps {
  src?: string | null;
  alt: string;
  isVideo?: boolean;
  mode?: 'card' | 'lightbox';
  available?: boolean;
  unavailableLabel?: string;
  className?: string;
}

export function IMessageMediaThumb({
  src,
  alt,
  isVideo = false,
  mode = 'card',
  available = true,
  unavailableLabel = 'In your Messages thread',
  className,
}: IMessageMediaThumbProps) {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');

  useEffect(() => {
    const trimmed = String(src ?? '').trim();
    if (!available || !trimmed || !isSafeIMessageMediaPath(trimmed)) {
      setResolvedUrl(null);
      setStatus('error');
      return;
    }

    if (trimmed.startsWith('/brand/')) {
      const publicUrl = resolveIMessagePublicUrl(trimmed);
      setResolvedUrl(publicUrl);
      setStatus(publicUrl ? 'ready' : 'error');
      return;
    }

    const controller = new AbortController();
    let releaseRef: (() => void) | null = null;
    let active = true;
    setResolvedUrl(null);
    setStatus('loading');

    void acquireIMessageMediaUrl(trimmed, controller.signal)
      .then(({ url, release }) => {
        if (!active) {
          release();
          return;
        }
        releaseRef = release;
        setResolvedUrl(url);
        setStatus('ready');
      })
      .catch((err) => {
        if (!active || (err instanceof DOMException && err.name === 'AbortError')) return;
        setResolvedUrl(null);
        setStatus('error');
      });

    return () => {
      active = false;
      controller.abort();
      releaseRef?.();
    };
  }, [src, available]);

  const wrapperClass = [
    'poly-imsg-media',
    mode === 'lightbox' ? 'poly-imsg-media--lightbox' : 'poly-imsg-media--card',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  if (status === 'loading' || status === 'idle') {
    return (
      <div className={wrapperClass} aria-busy="true">
        <div className="poly-imsg-media__skel" aria-hidden="true" />
      </div>
    );
  }

  if (status === 'error' || !resolvedUrl) {
    return (
      <div className={`${wrapperClass} poly-imsg-media--empty`}>
        <MessageSquareText size={18} strokeWidth={1.6} aria-hidden="true" />
        <span>{unavailableLabel}</span>
      </div>
    );
  }

  if (isVideo) {
    return (
      <div className={wrapperClass}>
        <video
          src={resolvedUrl}
          className="poly-imsg-media__el"
          muted={mode === 'card'}
          controls={mode === 'lightbox'}
          playsInline
          preload="metadata"
          aria-label={alt}
          onError={() => setStatus('error')}
        />
        {mode === 'card' && (
          <span className="poly-imsg-media__play" aria-hidden="true">
            <Play size={14} fill="currentColor" strokeWidth={1.5} />
          </span>
        )}
      </div>
    );
  }

  return (
    <div className={wrapperClass}>
      <img
        src={resolvedUrl}
        alt={alt}
        className="poly-imsg-media__el"
        loading={mode === 'card' ? 'lazy' : 'eager'}
        onError={() => setStatus('error')}
      />
    </div>
  );
}

import React, { Suspense, lazy, useEffect, useState } from 'react';
import { AlertCircle, FileCode2, FileText, Film, Music, RotateCw, X } from 'lucide-react';
import type { Attachment } from '@/stores/attachmentStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';

const MediaLightbox = lazy(() => import('@/components/messages/MediaLightbox'));

interface Props {
  attachment: Attachment;
  onRemove: () => void;
  onRetry?: () => void;
}

const CODE_EXTENSIONS = new Set([
  'c', 'cc', 'cpp', 'css', 'go', 'h', 'hpp', 'html', 'java', 'js', 'json',
  'jsx', 'kt', 'md', 'mjs', 'py', 'rb', 'rs', 'scss', 'sh', 'sql', 'svelte',
  'swift', 'toml', 'ts', 'tsx', 'vue', 'xml', 'yaml', 'yml', 'zsh',
]);

const RING_RADIUS = 10;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

function formatDesktopSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatDesktopStatus(attachment: Attachment): string {
  const label = attachment.status.charAt(0).toUpperCase() + attachment.status.slice(1);
  if (attachment.status === 'uploading' && typeof attachment.progress === 'number') {
    return `${label} ${Math.round(attachment.progress)}%`;
  }
  return label;
}

function renderFileIcon(attachment: Attachment): React.ReactNode {
  const mime = (attachment.mime || attachment.file?.type || '').toLowerCase();
  const ext = attachment.name.split('.').pop()?.toLowerCase() ?? '';
  const iconProps = { size: 16, strokeWidth: 1.7, 'aria-hidden': true as const };

  if (mime.startsWith('video/')) return <Film {...iconProps} />;
  if (mime.startsWith('audio/')) return <Music {...iconProps} />;
  if (
    mime.includes('javascript')
    || mime.includes('typescript')
    || mime.includes('json')
    || mime.includes('xml')
    || mime.startsWith('text/x-')
    || CODE_EXTENSIONS.has(ext)
  ) {
    return <FileCode2 {...iconProps} />;
  }
  return <FileText {...iconProps} />;
}

export default function AttachmentChip({ attachment, onRemove, onRetry }: Props) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const busy = ['uploading', 'quarantined', 'scanning', 'extracting'].includes(attachment.status);
  const failed = attachment.status === 'failed' || attachment.status === 'rejected';
  const isImage = Boolean(
    attachment.mime?.startsWith('image/') || attachment.file?.type?.startsWith('image/'),
  );
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    if (!isDesktopShell || !isImage || attachment.url || !attachment.file) {
      setObjectUrl(null);
      return undefined;
    }
    const created = URL.createObjectURL(attachment.file);
    setObjectUrl(created);
    return () => {
      URL.revokeObjectURL(created);
    };
  }, [isDesktopShell, isImage, attachment.url, attachment.file]);

  if (!isDesktopShell) {
    return (
      <span className="att-chip" data-status={attachment.status} aria-busy={busy || undefined} title={attachment.error}>
        <svg className="att-chip-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 2h6l3 3v9H4V2z" />
          <path d="M10 2v3h3" />
        </svg>
        <span className="att-chip-name">{attachment.name}</span>
        <span className="att-chip-size">{formatSize(attachment.size)}</span>
        <span className="att-chip-state" aria-live="polite">
          {busy ? `${attachment.status}${typeof attachment.progress === 'number' ? ` ${attachment.progress}%` : ''}` : failed ? attachment.status : ''}
        </span>
        {busy && <span className="att-chip-progress" style={{ width: `${attachment.progress || 4}%` }} aria-hidden="true" />}
        {failed && onRetry && attachment.status === 'failed' && (
          <button type="button" className="att-chip-retry" onClick={onRetry} aria-label={`Retry ${attachment.name}`}>
            retry
          </button>
        )}
        <button
          type="button"
          className="att-chip-remove"
          onClick={onRemove}
          aria-label={`Remove ${attachment.name}`}
        >
          <svg viewBox="0 0 9 9" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
            <path d="M1 1 L8 8 M8 1 L1 8" />
          </svg>
        </button>
      </span>
    );
  }

  const previewUrl = attachment.url || objectUrl;

  if (isImage && previewUrl) {
    const pct = Math.max(4, Math.min(100, attachment.progress ?? 18));
    const dashOffset = RING_CIRCUMFERENCE * (1 - pct / 100);
    return (
      <>
        <div
          className="att-thumb"
          data-status={attachment.status}
          aria-busy={busy || undefined}
          title={attachment.error || attachment.name}
        >
          <button
            type="button"
            className="att-thumb__btn"
            onClick={() => setPreviewOpen(true)}
            aria-label={`Preview ${attachment.name}`}
          >
            <img src={previewUrl} alt={attachment.name} className="att-thumb__img" />
          </button>
          {busy && (
            <span
              className="att-thumb__ring"
              style={{ background: 'rgba(0, 0, 0, 0.42)' }}
              aria-hidden="true"
            >
              <svg
                width={28}
                height={28}
                viewBox="0 0 28 28"
                style={{ width: 28, height: 28, display: 'block', transform: 'rotate(-90deg)' }}
              >
                <circle
                  className="att-thumb__ring-track"
                  cx="14"
                  cy="14"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="rgba(255, 255, 255, 0.28)"
                  strokeWidth={2.25}
                />
                <circle
                  className="att-thumb__ring-fill"
                  cx="14"
                  cy="14"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth={2.25}
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={dashOffset}
                />
              </svg>
            </span>
          )}
          {failed && (
            <span
              className="att-thumb__error-badge"
              role="status"
              aria-live="polite"
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                padding: '2px 4px',
                borderRadius: 'var(--r-control, 10px)',
                background: 'rgba(185, 28, 28, 0.84)',
                color: '#ffffff',
                fontSize: 9.5,
                fontWeight: 600,
                lineHeight: 1.1,
                textAlign: 'center',
                pointerEvents: 'none',
              }}
            >
              <AlertCircle size={13} strokeWidth={2.2} aria-hidden="true" />
              <span>{attachment.status === 'rejected' ? 'Rejected' : 'Failed'}</span>
            </span>
          )}
          {failed && onRetry && attachment.status === 'failed' && (
            <button
              type="button"
              className="att-thumb__retry"
              onClick={onRetry}
              aria-label={`Retry ${attachment.name}`}
            >
              <RotateCw size={12} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="att-thumb__remove"
            onClick={onRemove}
            aria-label={`Remove ${attachment.name}`}
          >
            <X size={11} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
        {failed && attachment.error ? (
          <span
            className="att-thumb__reason"
            role="alert"
            style={{
              fontSize: 11,
              color: 'var(--red-accent, var(--danger, #dc2626))',
              maxWidth: 180,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={attachment.error}
          >
            {attachment.error}
          </span>
        ) : null}
        {previewOpen && (
          <Suspense fallback={null}>
            <MediaLightbox
              open={previewOpen}
              onClose={() => setPreviewOpen(false)}
              src={previewUrl}
              alt={attachment.name}
              filename={attachment.name}
            />
          </Suspense>
        )}
      </>
    );
  }

  const metaText = failed
    ? (attachment.error || formatDesktopStatus(attachment))
    : busy
      ? formatDesktopStatus(attachment)
      : formatDesktopSize(attachment.size);

  return (
    <div
      className="att-card"
      data-status={attachment.status}
      aria-busy={busy || undefined}
      title={attachment.error || attachment.name}
    >
      <span className="att-card__icon" aria-hidden="true">
        {renderFileIcon(attachment)}
      </span>
      <span className="att-card__body">
        <span className="att-card__name">{attachment.name}</span>
        <span className="att-card__meta" aria-live={busy || failed ? 'polite' : undefined}>
          {metaText}
        </span>
      </span>
      {failed && onRetry && attachment.status === 'failed' && (
        <button
          type="button"
          className="att-card__retry"
          onClick={onRetry}
          aria-label={`Retry ${attachment.name}`}
        >
          <RotateCw size={12} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className="att-card__remove"
        onClick={onRemove}
        aria-label={`Remove ${attachment.name}`}
      >
        <X size={11} strokeWidth={2.2} aria-hidden="true" />
      </button>
      {busy && (
        <span
          className="att-card__bar"
          style={{ width: `${Math.max(4, Math.min(100, attachment.progress ?? 12))}%` }}
          aria-hidden="true"
        />
      )}
    </div>
  );
}

import './sensory-memory.css';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Trash2, X } from 'lucide-react';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { deleteSensoryMemory, signSensoryMemoryUrl } from './api';
import { SensoryAudioPlayer } from './SensoryAudioPlayer';
import {
  formatSensoryDuration,
  isAudioSensory,
  isVisualSensory,
  modalityLabel,
  type SensoryMemoryItem,
} from './types';

export interface SensoryMemoryLightboxProps {
  item: SensoryMemoryItem;
  onClose: () => void;
  onDeleted?: (deletedId: string) => void;
  onOpenEngram?: (engramId: string) => void;
}

function formatDateStamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export function SensoryMemoryLightbox({
  item,
  onClose,
  onDeleted,
  onOpenEngram,
}: SensoryMemoryLightboxProps) {
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();

  useDialogFocus({
    active: true,
    containerRef: dialogRef,
    initialFocusRef: closeBtnRef,
  });

  // Handle Escape on window capture phase so both document/element events
  // and synthetic window Escape dispatches close cleanly without propagating.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  useEffect(() => {
    setConfirmDelete(false);
    setDeleting(false);
    setDeleteError(null);
  }, [item.id]);

  const isVisual = isVisualSensory(item.modality);
  const isAudio = isAudioSensory(item.modality);
  const isVideo = item.modality === 'video_clip';

  useEffect(() => {
    if (isAudio) return;
    let active = true;
    setLoadingMedia(true);
    setMediaError(null);
    setMediaUrl(null);
    void signSensoryMemoryUrl(item.id, 'original')
      .then((res) => {
        if (active) setMediaUrl(res.url);
      })
      .catch((err) => {
        if (active) setMediaError(err instanceof Error ? err.message : 'Preview unavailable');
      })
      .finally(() => {
        if (active) setLoadingMedia(false);
      });
    return () => {
      active = false;
    };
  }, [isAudio, item.id]);

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteSensoryMemory(item.id);
      onDeleted?.(item.id);
      onClose();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Could not delete memory');
      setDeleting(false);
    }
  };

  const dialogNode = (
    <div
      className="poly-sensory poly-sensory-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid="sensory-memory-lightbox"
    >
      <div
        ref={dialogRef}
        className="poly-sensory-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="poly-sensory-stage">
          {isAudio ? (
            <div className="poly-sensory-stage-audio">
              <SensoryAudioPlayer
                sensoryMemoryId={item.id}
                durationSeconds={item.duration_seconds}
                transcript={item.transcript}
                waveformSeed={item.id}
              />
            </div>
          ) : loadingMedia ? (
            <Loader2 size={20} className="animate-spin" style={{ color: 'var(--sm-ink-3)' }} aria-label="Loading preview" />
          ) : mediaError ? (
            <p className="poly-sensory-notice">{mediaError}</p>
          ) : mediaUrl && isVisual ? (
            <img
              src={mediaUrl}
              alt={item.perceptual_summary || `${modalityLabel(item.modality)} memory`}
            />
          ) : mediaUrl && isVideo ? (
            <video src={mediaUrl} controls playsInline preload="metadata" />
          ) : null}
        </div>

        <div className="poly-sensory-meta-pane">
          <div className="poly-sensory-dialog-head">
            <h2 id={titleId} className="poly-sensory-dialog-title">
              {modalityLabel(item.modality)}
              {item.emotional_tone ? ` · ${item.emotional_tone}` : ''}
            </h2>
            <button
              ref={closeBtnRef}
              type="button"
              className="poly-sensory-close"
              onClick={onClose}
              aria-label="Close sensory memory preview"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>

          <p className="poly-sensory-summary-full">
            {item.perceptual_summary || 'No perceptual summary recorded yet.'}
          </p>

          {item.sensory_tags.length > 0 ? (
            <div className="poly-sensory-tags" aria-label="Sensory tags">
              {item.sensory_tags.map((tag) => (
                <span key={tag} className="poly-sensory-tag">
                  {tag}
                </span>
              ))}
            </div>
          ) : null}

          <dl className="poly-sensory-kv">
            <dt>Captured</dt>
            <dd>{formatDateStamp(item.created_at)}</dd>
            <dt>Source</dt>
            <dd>{item.source_kind.replace(/_/g, ' ')}{item.untrusted_origin ? ' · external origin' : ''}</dd>
            {item.width && item.height ? (
              <>
                <dt>Size</dt>
                <dd>{item.width} × {item.height}</dd>
              </>
            ) : null}
            {item.duration_seconds ? (
              <>
                <dt>Length</dt>
                <dd>{formatSensoryDuration(item.duration_seconds)}</dd>
              </>
            ) : null}
          </dl>

          {item.linked_engrams && item.linked_engrams.length > 0 ? (
            <div>
              <span className="poly-sensory-transcript-label">Linked memories</span>
              <ul className="poly-sensory-linked-list" style={{ marginTop: 6 }}>
                {item.linked_engrams.map((linked) => {
                  const preview = linked.content.length > 140
                    ? `${linked.content.slice(0, 139).trimEnd()}…`
                    : linked.content;
                  return (
                    <li key={linked.engram_id}>
                      {onOpenEngram ? (
                        <button
                          type="button"
                          className="poly-sensory-linked-item"
                          onClick={() => {
                            onOpenEngram(linked.engram_id);
                            onClose();
                          }}
                        >
                          {preview}
                        </button>
                      ) : (
                        <div className="poly-sensory-linked-item poly-sensory-linked-item--static">
                          {preview}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {deleteError ? <div className="poly-voice-note-error">{deleteError}</div> : null}

          <div className="poly-sensory-actions">
            {!confirmDelete ? (
              <button
                type="button"
                className="poly-sensory-btn"
                onClick={() => setConfirmDelete(true)}
                data-testid="sensory-delete-btn"
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Trash2 size={13} aria-hidden="true" />
                  Delete
                </span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="poly-sensory-btn poly-sensory-btn--danger"
                  disabled={deleting}
                  onClick={() => void handleDelete()}
                  data-testid="sensory-delete-confirm"
                >
                  {deleting ? 'Deleting…' : 'Confirm delete'}
                </button>
                <button
                  type="button"
                  className="poly-sensory-btn"
                  disabled={deleting}
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancel
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(dialogNode, document.body);
  }
  return dialogNode;
}

export default SensoryMemoryLightbox;

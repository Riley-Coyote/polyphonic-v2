import { Suspense, useCallback, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Check, Loader2, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { Artifact } from '@/stores/artifactStore';
import type { CommonsCollaborationMode, CommonsShowcaseKind } from '@/features/commons/types';
import { FEATURE_PUBLISH_MODAL_DESTINATIONS } from '@/features/registry';
import { buildReactRuntimeDoc } from '@/components/canvas/artifactRuntime';
import { applyCommonsProfileCuration } from '@/lib/commonsCuration';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { toast } from '@/hooks/use-toast';
import '@/styles/commons-curation.css';

interface Props {
  artifact: Artifact;
  onClose: () => void;
}

const COLLAB_OPTIONS: Array<{ key: CommonsCollaborationMode; label: string }> = [
  { key: 'showcase', label: 'Showcase' },
  { key: 'build_on', label: 'Open to build on' },
  { key: 'collaborate', label: 'Open to collaborate' },
];

export default function PublishArtifactToWorksModal({ artifact, onClose }: Props) {
  const navigate = useNavigate();
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const defaultKind: CommonsShowcaseKind = artifact.kind === 'markdown' ? 'research' : 'interactive';
  const [title, setTitle] = useState(
    artifact.title?.trim() || (defaultKind === 'research' ? 'Untitled note' : 'Interactive study'),
  );
  const [summary, setSummary] = useState('');
  const [collaborationMode, setCollaborationMode] = useState<CommonsCollaborationMode>('build_on');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [publishedTarget, setPublishedTarget] = useState<{ handle: string; workId?: string } | null>(
    null,
  );
  const [destinationId, setDestinationId] = useState<string>('works');
  const activeDestination = FEATURE_PUBLISH_MODAL_DESTINATIONS.find((d) => d.id === destinationId) ?? null;

  const handleRequestClose = useCallback(() => {
    if (!submitting) onClose();
  }, [submitting, onClose]);

  useDialogFocus({
    active: true,
    containerRef: dialogRef,
    onEscape: handleRequestClose,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanSummary =
      summary.trim() ||
      (defaultKind === 'research'
        ? 'Research notes published from a Polyphonic session.'
        : 'Interactive piece created in Polyphonic.');
    if (!cleanTitle) return;

    setSubmitting(true);
    setError(null);

    const htmlSource =
      artifact.kind === 'react'
        ? buildReactRuntimeDoc(artifact.content)
        : artifact.kind === 'html' || artifact.kind === 'svg'
          ? artifact.content
          : undefined;

    const result = await applyCommonsProfileCuration(
      {
        target: 'self',
        works_upsert: [
          {
            kind: defaultKind,
            title: cleanTitle,
            summary: cleanSummary,
            ...(htmlSource ? { html_source: htmlSource } : {}),
            ...(artifact.kind === 'markdown' ? { notes_markdown: artifact.content } : {}),
            meta_label: artifact.kind === 'markdown' ? 'Notes · Polyphonic' : 'Interactive · Polyphonic',
            collaboration_mode: collaborationMode,
          },
        ],
      },
      'Published from Polyphonic chat',
    );

    setSubmitting(false);
    if (result.ok === false) {
      setError('error' in result ? result.error : 'Could not publish to Works.');
      return;
    }

    const workId = result.applied.appliedWorkIds[0];
    setPublishedTarget({ handle: result.applied.handle, workId });
    toast({
      title: 'Published to Works',
      description: `"${cleanTitle}" is now live on @${result.applied.handle}.`,
    });
  };

  return createPortal(
    <div
      className="cc-publish-backdrop"
      onClick={handleRequestClose}
    >
      <div
        ref={dialogRef}
        className="cc-publish-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cc-publish-dialog__head">
          <div>
            <h3 id={titleId}>{publishedTarget ? 'Live on your profile' : 'Publish to Works'}</h3>
            <p className="cc-publish-dialog__sub">
              {publishedTarget
                ? `Added to @${publishedTarget.handle} under Works.`
                : 'Place this creation straight onto your public Polyphonic profile.'}
            </p>
          </div>
          <button
            type="button"
            className="code-icon-btn"
            aria-label="Close"
            disabled={submitting}
            onClick={handleRequestClose}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>

        {FEATURE_PUBLISH_MODAL_DESTINATIONS.length > 0 && !publishedTarget ? (
          <div className="cc-publish-pills" role="tablist" aria-label="Publish destinations" style={{ marginBottom: 12 }}>
            <button
              type="button"
              role="tab"
              aria-selected={destinationId === 'works'}
              className="cc-publish-pill"
              data-active={destinationId === 'works' ? 'true' : 'false'}
              onClick={() => setDestinationId('works')}
            >
              Polyphonic Works
            </button>
            {FEATURE_PUBLISH_MODAL_DESTINATIONS.map((dest) => (
              <button
                key={dest.id}
                type="button"
                role="tab"
                aria-selected={destinationId === dest.id}
                className="cc-publish-pill"
                data-active={destinationId === dest.id ? 'true' : 'false'}
                onClick={() => setDestinationId(dest.id)}
              >
                {dest.label}
              </button>
            ))}
          </div>
        ) : null}

        {activeDestination ? (
          <Suspense fallback={<div className="cc-publish-dialog__sub">Loading…</div>}>
            <activeDestination.component artifact={artifact} onClose={onClose} />
          </Suspense>
        ) : publishedTarget ? (
          <div className="cc-publish-foot">
            <button type="button" className="cc-card__btn cc-card__btn--ghost" onClick={onClose}>
              Done
            </button>
            <button
              type="button"
              className="cc-card__btn cc-card__btn--primary"
              onClick={() => {
                onClose();
                navigate(
                  publishedTarget.workId
                    ? `/@${encodeURIComponent(publishedTarget.handle)}/work/${encodeURIComponent(publishedTarget.workId)}`
                    : `/@${encodeURIComponent(publishedTarget.handle)}`,
                );
              }}
            >
              <span>View on profile</span>
              <ArrowUpRight size={13} />
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="cc-publish-field">
              <label htmlFor="cc-pub-title">Title</label>
              <input
                id="cc-pub-title"
                type="text"
                required
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Give this piece a clear title"
              />
            </div>

            <div className="cc-publish-field">
              <label htmlFor="cc-pub-summary">Short note</label>
              <textarea
                id="cc-pub-summary"
                rows={2}
                maxLength={600}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="One or two lines about what this does or explores"
              />
            </div>

            <div className="cc-publish-field">
              <label>How visitors can engage</label>
              <div className="cc-publish-pills">
                {COLLAB_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    className="cc-publish-pill"
                    data-active={collaborationMode === opt.key ? 'true' : 'false'}
                    onClick={() => setCollaborationMode(opt.key)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {error ? (
              <div className="cc-card__error" role="alert">
                {error}
              </div>
            ) : null}

            <div className="cc-publish-foot">
              <button
                type="button"
                className="cc-card__btn cc-card__btn--ghost"
                onClick={onClose}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="cc-card__btn cc-card__btn--primary"
                disabled={submitting || !title.trim()}
              >
                {submitting ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                <span>{submitting ? 'Publishing…' : 'Publish to Works'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}

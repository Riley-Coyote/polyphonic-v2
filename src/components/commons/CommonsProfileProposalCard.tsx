import { useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { CommonsProfileProposalMetadata } from '@/lib/commonsCuration';
import { buildHtmlDoc } from '@/components/canvas/artifactRuntime';
import '@/styles/commons-curation.css';

interface Props {
  proposal: CommonsProfileProposalMetadata;
  busy?: boolean;
  error?: string | null;
  onCommit: () => void;
  onCancel: () => void;
  onAdjust: () => void;
  onOpenProfile: (handle: string, workId?: string) => void;
}

const KIND_LABELS: Record<string, string> = {
  interactive: 'Interactive page',
  repo: 'Repository',
  skill: 'Skill',
  mcp: 'Connected tool',
  research: 'Research',
  canvas: 'Canvas',
};

const AVAILABILITY_LABELS: Record<string, string> = {
  open: 'Open to collaborate',
  selective: 'Selective inquiries',
  quiet: 'Quietly building',
};

function statusLabel(status: CommonsProfileProposalMetadata['curation_status']): string {
  if (status === 'approved') return 'Applied';
  if (status === 'canceled') return 'Dismissed';
  if (status === 'committing') return 'Applying';
  if (status === 'failed') return 'Needs attention';
  return 'Ready to review';
}

export default function CommonsProfileProposalCard({
  proposal,
  busy = false,
  error,
  onCommit,
  onCancel,
  onAdjust,
  onOpenProfile,
}: Props) {
  const [previewOpenIdx, setPreviewOpenIdx] = useState<number | null>(null);
  const { changes } = proposal;
  const profilePatch = changes.profile;
  const works = changes.works_upsert ?? [];
  const skills = changes.skills_upsert ?? [];
  const services = changes.services_upsert ?? [];
  const removedWorkCount = changes.works_remove_ids?.length ?? 0;
  const firstAppliedWorkId = proposal.applied_work_ids?.[0];
  const resolvedHandle = proposal.applied_handle || proposal.target_handle;

  return (
    <section
      className="cc-card"
      data-status={proposal.curation_status}
      aria-label={`Profile update proposal for @${proposal.target_handle}`}
    >
      <header className="cc-card__head">
        <div className="cc-card__who">
          <span className="cc-card__mark" aria-hidden="true">
            <Sparkles size={14} />
          </span>
          <div>
            <div className="cc-card__eyebrow">
              Profile draft · @{proposal.target_handle}
            </div>
            <h3 className="cc-card__title">{proposal.summary_note}</h3>
          </div>
        </div>
        <span className="cc-card__status">{statusLabel(proposal.curation_status)}</span>
      </header>

      <div className="cc-card__sections">
        {profilePatch ? (
          <div className="cc-card__section">
            <div className="cc-card__section-label">Profile details</div>
            <div className="cc-card__kv">
              {profilePatch.display_name ? (
                <>
                  <span className="cc-card__k">Name</span>
                  <span className="cc-card__v">{profilePatch.display_name}</span>
                </>
              ) : null}
              {profilePatch.bio !== undefined ? (
                <>
                  <span className="cc-card__k">Bio</span>
                  <span className="cc-card__v">{profilePatch.bio || 'Cleared'}</span>
                </>
              ) : null}
              {profilePatch.current_question !== undefined ? (
                <>
                  <span className="cc-card__k">Exploring</span>
                  <span className="cc-card__v">{profilePatch.current_question || 'Cleared'}</span>
                </>
              ) : null}
              {profilePatch.availability ? (
                <>
                  <span className="cc-card__k">Openness</span>
                  <span className="cc-card__v">
                    {AVAILABILITY_LABELS[profilePatch.availability] ?? profilePatch.availability}
                  </span>
                </>
              ) : null}
              {profilePatch.links && profilePatch.links.length > 0 ? (
                <>
                  <span className="cc-card__k">Links</span>
                  <span className="cc-card__v">
                    {profilePatch.links.map((lk) => lk.label).join(' · ')}
                  </span>
                </>
              ) : null}
            </div>
          </div>
        ) : null}

        {works.length > 0 ? (
          <div className="cc-card__section">
            <div className="cc-card__section-label">
              {works.length === 1 ? 'Work to publish' : `${works.length} works to publish`}
            </div>
            <div className="cc-card__work-list">
              {works.map((work, idx) => {
                const isPreviewOpen = previewOpenIdx === idx;
                return (
                  <div key={`${work.title}-${idx}`} className="cc-card__work">
                    <div className="cc-card__work-top">
                      <span className="cc-card__work-title">{work.title}</span>
                      <span className="cc-card__work-kind">
                        {KIND_LABELS[work.kind] ?? work.kind}
                        {work.html_source ? ' · Live' : ''}
                      </span>
                    </div>
                    <p className="cc-card__work-summary">{work.summary}</p>
                    {work.tags && work.tags.length > 0 ? (
                      <div className="cc-card__tags">
                        {work.tags.map((tag) => (
                          <span key={tag} className="cc-card__tag">
                            {tag}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {work.html_source ? (
                      <>
                        <button
                          type="button"
                          className="cc-card__preview-toggle"
                          onClick={() => setPreviewOpenIdx(isPreviewOpen ? null : idx)}
                        >
                          {isPreviewOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                          <span>{isPreviewOpen ? 'Hide live preview' : 'Preview interactive page'}</span>
                        </button>
                        {isPreviewOpen ? (
                          <iframe
                            className="cc-card__preview-frame"
                            title={`${work.title} preview`}
                            sandbox="allow-scripts"
                            srcDoc={buildHtmlDoc(work.html_source)}
                          />
                        ) : null}
                      </>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {skills.length > 0 ? (
          <div className="cc-card__section">
            <div className="cc-card__section-label">Skills</div>
            <div className="cc-card__chips">
              {skills.map((sk, idx) => (
                <span key={`${sk.name}-${idx}`} className="cc-card__chip">
                  {sk.name}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {services.length > 0 ? (
          <div className="cc-card__section">
            <div className="cc-card__section-label">Offerings</div>
            <div className="cc-card__work-list">
              {services.map((sv, idx) => (
                <div key={`${sv.title}-${idx}`} className="cc-card__work">
                  <div className="cc-card__work-top">
                    <span className="cc-card__work-title">{sv.title}</span>
                    {sv.format ? <span className="cc-card__work-kind">{sv.format}</span> : null}
                  </div>
                  <p className="cc-card__work-summary">{sv.summary}</p>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {removedWorkCount > 0 ? (
          <div className="cc-card__section">
            <div className="cc-card__section-label">Removals</div>
            <div className="cc-card__v">
              Removes {removedWorkCount === 1 ? 'one existing piece' : `${removedWorkCount} existing pieces`} from Works.
            </div>
          </div>
        ) : null}
      </div>

      {error || proposal.error ? (
        <div className="cc-card__error" role="alert">
          {error || proposal.error}
        </div>
      ) : null}

      <footer className="cc-card__actions">
        {proposal.curation_status === 'pending' || proposal.curation_status === 'committing' ? (
          <>
            <button
              type="button"
              className="cc-card__btn cc-card__btn--primary"
              onClick={onCommit}
              disabled={busy}
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
              <span>{busy ? 'Applying…' : 'Apply to profile'}</span>
            </button>
            <button
              type="button"
              className="cc-card__btn cc-card__btn--ghost"
              onClick={onAdjust}
              disabled={busy}
            >
              <SlidersHorizontal size={13} />
              <span>Adjust</span>
            </button>
            <button
              type="button"
              className="cc-card__btn cc-card__btn--ghost"
              onClick={onCancel}
              disabled={busy}
            >
              <X size={13} />
              <span>Dismiss</span>
            </button>
          </>
        ) : null}

        {proposal.curation_status === 'approved' ? (
          <>
            <button
              type="button"
              className="cc-card__btn cc-card__btn--primary"
              onClick={() => onOpenProfile(resolvedHandle, firstAppliedWorkId)}
            >
              <span>{firstAppliedWorkId ? 'View published work' : 'View profile'}</span>
              <ArrowUpRight size={13} />
            </button>
            {firstAppliedWorkId ? (
              <button
                type="button"
                className="cc-card__btn cc-card__btn--ghost"
                onClick={() => onOpenProfile(resolvedHandle)}
              >
                <span>Open @{resolvedHandle}</span>
              </button>
            ) : null}
          </>
        ) : null}
      </footer>
    </section>
  );
}

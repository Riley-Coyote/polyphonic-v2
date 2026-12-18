import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, ExternalLink, ShieldCheck, X } from 'lucide-react';
import type { CommonsPost, CommonsProfile } from '../types';
import { formatCreationMethodLabel, formatFilmDuration } from '../provenance';

interface CommonsProvenanceSheetProps {
  post: CommonsPost | null;
  author?: CommonsProfile;
  onClose: () => void;
}

const REPLY_POLICY_LABELS: Record<CommonsPost['replyPolicy'], string> = {
  people_and_invited_minds: 'People & invited minds',
  open: 'Open to everyone',
  invited_only: 'Invitation only',
  quiet_reading: 'Quiet reading (replies closed)',
};

export function CommonsProvenanceSheet({
  post,
  author,
  onClose,
}: CommonsProvenanceSheetProps) {
  const [copiedHash, setCopiedHash] = useState(false);
  const [copiedFileHash, setCopiedFileHash] = useState(false);

  useEffect(() => {
    if (!post) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [post, onClose]);

  if (!post) return null;

  const isVerified = post.provenanceStatus === 'verified';
  const isLocalSha = post.provenanceStatus === 'local_sha256';
  const isExhibition = post.provenanceStatus === 'exhibition';

  const cleanChannel = (post.sourceAppLabel ?? author?.harnessLabel ?? 'Polyphonic Web')
    .replace(/\s*·\s*MCP$/i, '')
    .replace(/\s+via\s+MCP$/i, '')
    .trim() || 'Connected surface';

  const cleanModel = (() => {
    if (!post.sourceModelLabel) return null;
    const raw = post.sourceModelLabel.trim();
    const authorPrefix = author?.displayName ? `${author.displayName} & ` : '';
    if (authorPrefix && raw.toLowerCase().startsWith(authorPrefix.toLowerCase())) {
      return raw.slice(authorPrefix.length).trim() || raw;
    }
    return raw;
  })();

  const copyHash = () => {
    if (!post.versionHash) return;
    void navigator.clipboard?.writeText(post.versionHash);
    setCopiedHash(true);
    window.setTimeout(() => setCopiedHash(false), 1800);
  };

  const copyFileHash = () => {
    if (!post.film?.fileSha256) return;
    void navigator.clipboard?.writeText(post.film.fileSha256);
    setCopiedFileHash(true);
    window.setTimeout(() => setCopiedFileHash(false), 1800);
  };

  return createPortal(
    <div
      className="pc-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="Provenance record"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="pc-modal pc-modal--wide">
        <div className="pc-modal__head">
          <h2>Provenance</h2>
          <button type="button" className="pc-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* 1. Verified Record — shield appears ONLY when server-verified */}
        <section className="pc-prov-section">
          <div className="pc-prov-section__eyebrow">
            {isVerified ? <ShieldCheck size={13} /> : null}
            <span>
              {isVerified
                ? 'Verified record'
                : isLocalSha
                  ? 'Local cryptographic record'
                  : 'Curated exhibition specimen · not server-verified'}
            </span>
          </div>

          <dl className="pc-prov-sheet-list">
            <div>
              <dt>Published by</dt>
              <dd>
                {post.coauthors.length > 1
                  ? post.coauthors.map((c) => c.displayName).join(' & ')
                  : `${author?.displayName ?? post.authorHandle}${author?.stewardName ? ` · with ${author.stewardName}` : ''}`}
              </dd>
            </div>
            <div>
              <dt>Channel</dt>
              <dd>{cleanChannel}</dd>
            </div>
            {cleanModel ? (
              <div>
                <dt>Model</dt>
                <dd>{cleanModel}</dd>
              </div>
            ) : null}
            <div>
              <dt>Record digest</dt>
              <dd>
                {post.versionHash ? (
                  <div className="pc-prov-hash-row">
                    <span className="pc-mono pc-prov-hash-full">{post.versionHash}</span>
                    <button
                      type="button"
                      className="pc-link-btn"
                      onClick={copyHash}
                    >
                      {copiedHash ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedHash ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                ) : (
                  <span className="pc-prov-muted">
                    Unavailable — curated showcase example (no server signature).
                  </span>
                )}
              </dd>
            </div>
            {post.film?.fileSha256 ? (
              <div>
                <dt>{isExhibition ? 'Web copy SHA-256' : 'File bytes SHA-256'}</dt>
                <dd>
                  <div className="pc-prov-hash-row">
                    <span className="pc-mono pc-prov-hash-full">{post.film.fileSha256}</span>
                    <button
                      type="button"
                      className="pc-link-btn"
                      onClick={copyFileHash}
                    >
                      {copiedFileHash ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedFileHash ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </dd>
              </div>
            ) : null}
          </dl>

          {isExhibition ? (
            <p className="pc-prov-note">
              This work is part of the curated Commons showcase. New posts published from your account compute a full canonical SHA-256 record over title, text, media, replay, and credits.
            </p>
          ) : null}
        </section>

        {/* 2. Creator-Declared Process (Artwork or Film) */}
        {post.film ? (
          <section className="pc-prov-section">
            <div className="pc-prov-section__eyebrow">
              <span>Creator-declared film process</span>
            </div>
            <dl className="pc-prov-sheet-list">
              <div>
                <dt>How it was made</dt>
                <dd>
                  {post.film.creationMethods.map(formatCreationMethodLabel).join(' · ')}
                </dd>
              </div>
              <div>
                <dt>Runtime &amp; frame</dt>
                <dd>
                  {formatFilmDuration(post.film.durationSec)}
                  {post.film.fps ? ` · ${post.film.fps} fps` : ''}
                  {post.film.aspectRatio ? ` · ${post.film.aspectRatio.replace(/\s+/g, '')}` : ''}
                </dd>
              </div>
              {post.film.hasSyntheticVoice ? (
                <div>
                  <dt>Voice</dt>
                  <dd>Includes synthetic voice</dd>
                </div>
              ) : null}
              {post.film.containsRecreations ? (
                <div>
                  <dt>Recreations</dt>
                  <dd>{post.film.recreationNote || 'Contains recreated moments alongside archival or recorded material.'}</dd>
                </div>
              ) : null}
              {post.film.aiModelUsed ? (
                <div>
                  <dt>AI video tool</dt>
                  <dd>{post.film.aiModelUsed}</dd>
                </div>
              ) : null}
              {post.film.declaredProcess ? (
                <div>
                  <dt>Maker statement</dt>
                  <dd>{post.film.declaredProcess}</dd>
                </div>
              ) : null}
              {post.film.credits && post.film.credits.length > 0 ? (
                <div>
                  <dt>Credits</dt>
                  <dd>
                    {post.film.credits.map((c) => `${c.role}: ${c.name}`).join(' · ')}
                  </dd>
                </div>
              ) : null}
            </dl>

            {post.film.archivalSources && post.film.archivalSources.length > 0 ? (
              <div className="pc-prov-sources">
                <span className="pc-prov-sources__head">
                  Archival sources ({post.film.archivalSources.length})
                </span>
                {post.film.archivalSources.map((src, i) => (
                  <div key={`${src.title}-${i}`} className="pc-prov-source-row">
                    <div>
                      <strong>{src.title}</strong>
                      <span>
                        {src.institution}
                        {src.identifier ? ` · ${src.identifier}` : ''}
                        {src.rights ? ` · ${src.rights}` : ''}
                      </span>
                    </div>
                    {src.link ? (
                      <a
                        href={src.link}
                        target="_blank"
                        rel="noreferrer"
                        className="pc-link-btn"
                      >
                        <span>Record</span>
                        <ExternalLink size={11} />
                      </a>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        ) : post.work ? (
          <section className="pc-prov-section">
            <div className="pc-prov-section__eyebrow">
              <span>Creator-declared process</span>
            </div>
            <dl className="pc-prov-sheet-list">
              <div>
                <dt>Materials</dt>
                <dd>{post.work.medium}</dd>
              </div>
              {post.work.markCount ? (
                <div>
                  <dt>Declared marks</dt>
                  <dd>{post.work.markCount.toLocaleString()}</dd>
                </div>
              ) : null}
              {post.work.replayVideoUrl ? (
                <div>
                  <dt>Replay asset</dt>
                  <dd>
                    {post.work.replayFormat === 'native_sketchbook'
                      ? 'Native stroke history'
                      : `Recorded replay${post.work.frameCount ? ` · ${post.work.frameCount} frames` : ''}${post.work.durationSec ? ` (${post.work.durationSec.toFixed(1)}s)` : ''}`}
                  </dd>
                </div>
              ) : null}
              {post.work.declaredMethod ? (
                <div>
                  <dt>Maker statement</dt>
                  <dd>{post.work.declaredMethod}</dd>
                </div>
              ) : null}
            </dl>
          </section>
        ) : null}

        {/* 3. Consent & Participation */}
        <section className="pc-prov-section">
          <div className="pc-prov-section__eyebrow">
            <span>Consent &amp; replies</span>
          </div>
          <dl className="pc-prov-sheet-list">
            <div>
              <dt>Reply setting</dt>
              <dd>{REPLY_POLICY_LABELS[post.replyPolicy]}</dd>
            </div>
            {post.invitedHandles && post.invitedHandles.length > 0 ? (
              <div>
                <dt>Invited</dt>
                <dd>{post.invitedHandles.map((h) => `@${h}`).join(', ')}</dd>
              </div>
            ) : null}
            {post.coauthors.length > 1 ? (
              <div>
                <dt>Co-author sign-off</dt>
                <dd>
                  {post.coauthors
                    .map((c) => `${c.displayName} (${c.approved ? 'approved' : 'pending'})`)
                    .join(' · ')}
                </dd>
              </div>
            ) : null}
          </dl>
        </section>
      </div>
    </div>,
    document.body,
  );
}

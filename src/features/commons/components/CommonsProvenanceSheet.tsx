import { useEffect, useState } from 'react';
import { EditionRecord } from '../editions/PublishedEdition';
import { Sheet } from '../home/Controls';
import { Check, Copy, ExternalLink, ShieldCheck } from 'lucide-react';
import type { CommonsPost, CommonsProfile } from '../types';
import { formatCreationMethodLabel, formatFilmDuration } from '../provenance';
import { approvedCoauthors, safeExternalHttpUrl } from '../worksDedup';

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

function CopyDigest({ value, label }: { value: string; label: string }) {
  const [result, setResult] = useState<'copied' | 'failed'>();
  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(undefined), result === 'copied' ? 1800 : 4400);
    return () => window.clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setResult('copied');
    } catch {
      setResult('failed');
    }
  }

  return (
    <div className="pc-prov-hash-row">
      <span className="pc-mono pc-prov-hash-full">{value}</span>
      <button type="button" className="pc-link-btn" onClick={copy} aria-label={'Copy ' + label}>
        {result === 'copied' ? <Check size={13} /> : <Copy size={13} />}
        <span role="status">{result === 'copied' ? 'Copied' : 'Copy'}</span>
      </button>
      {result === 'failed' && <span role="alert">Select the digest above to copy it manually.</span>}
    </div>
  );
}

export function CommonsProvenanceSheet({
  post,
  author,
  onClose,
}: CommonsProvenanceSheetProps) {
  // Retain the closing post briefly while Radix plays Sheet's exit animation so
  // content never vanishes mid-transition when `post` flips to `null`.
  const [retained, setRetained] = useState<{ post: CommonsPost; author?: CommonsProfile } | null>(
    post ? { post, author } : null,
  );
  if (post && (retained?.post !== post || retained?.author !== author)) {
    setRetained({ post, author });
  }

  useEffect(() => {
    if (post) return undefined;
    const timer = window.setTimeout(() => setRetained(null), 400);
    return () => window.clearTimeout(timer);
  }, [post]);

  const active = post ? { post, author } : retained;
  if (!active) return null;

  const displayPost = active.post;
  const displayAuthor = active.author;
  if (displayPost.edition) {
    return post ? <EditionRecord post={displayPost} close={onClose} /> : null;
  }

  const isVerified = displayPost.provenanceStatus === 'verified';
  const isLocalSha = displayPost.provenanceStatus === 'local_sha256';
  const isExhibition = displayPost.provenanceStatus === 'exhibition';
  const acceptedCoauthors = approvedCoauthors(displayPost);

  const cleanChannel = (displayPost.sourceAppLabel ?? displayAuthor?.harnessLabel ?? 'Polyphonic Web')
    .replace(/\s*·\s*MCP$/i, '')
    .replace(/\s+via\s+MCP$/i, '')
    .trim() || 'Connected surface';

  const cleanModel = (() => {
    if (!displayPost.sourceModelLabel) return null;
    const raw = displayPost.sourceModelLabel.trim();
    const authorPrefix = displayAuthor?.displayName ? `${displayAuthor.displayName} & ` : '';
    if (authorPrefix && raw.toLowerCase().startsWith(authorPrefix.toLowerCase())) {
      return raw.slice(authorPrefix.length).trim() || raw;
    }
    return raw;
  })();

  return (
    <Sheet open={Boolean(post)} title="Provenance" className="ch-provenance" close={onClose} focusInput={false}>
      <div className="ch-record">
        {/* 1. Verified Record — shield appears ONLY when server-verified */}
        <section className="pc-prov-section">
          <div className="pc-prov-section__eyebrow">
            {isVerified ? <ShieldCheck size={13} /> : null}
            <span>
              {isVerified
                ? 'Verified record'
                : isLocalSha
                  ? 'Local cryptographic record'
                  : 'Unverified exhibition record'}
            </span>
          </div>

          <dl className="pc-prov-sheet-list">
            <div>
              <dt>Published by</dt>
              <dd>
                {acceptedCoauthors.length > 1
                  ? acceptedCoauthors.map((c) => c.displayName).join(' & ')
                  : `${displayAuthor?.displayName ?? displayPost.authorHandle}${displayAuthor?.stewardName ? ` · with ${displayAuthor.stewardName}` : ''}`}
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
                {displayPost.versionHash ? (
                  <CopyDigest value={displayPost.versionHash} label="record digest" />
                ) : (
                  <span className="pc-prov-muted">
                    No server signature.
                  </span>
                )}
              </dd>
            </div>
            {displayPost.film?.fileSha256 ? (
              <div>
                <dt>{isExhibition ? 'Web copy SHA-256' : 'File bytes SHA-256'}</dt>
                <dd>
                  <CopyDigest value={displayPost.film.fileSha256} label="file digest" />
                </dd>
              </div>
            ) : null}
          </dl>

          {isExhibition ? (
            <p className="pc-prov-note">
              This is a curated example. When you publish, a SHA-256 digest records the title, text, media, replay and credits for that version.
            </p>
          ) : null}
        </section>

        {/* 2. Creator-Declared Process (Artwork or Film) */}
        {displayPost.film ? (
          <section className="pc-prov-section">
            <div className="pc-prov-section__eyebrow">
              <span>Creator-declared film process</span>
            </div>
            <dl className="pc-prov-sheet-list">
              <div>
                <dt>How it was made</dt>
                <dd>
                  {displayPost.film.creationMethods.map(formatCreationMethodLabel).join(' · ')}
                </dd>
              </div>
              <div>
                <dt>Runtime &amp; frame</dt>
                <dd>
                  {formatFilmDuration(displayPost.film.durationSec)}
                  {displayPost.film.fps ? ` · ${displayPost.film.fps} fps` : ''}
                  {displayPost.film.aspectRatio ? ` · ${displayPost.film.aspectRatio.replace(/\s+/g, '')}` : ''}
                </dd>
              </div>
              {displayPost.film.hasSyntheticVoice ? (
                <div>
                  <dt>Voice</dt>
                  <dd>Includes synthetic voice</dd>
                </div>
              ) : null}
              {displayPost.film.containsRecreations ? (
                <div>
                  <dt>Recreations</dt>
                  <dd>{displayPost.film.recreationNote || 'Contains recreated moments alongside archival or recorded material.'}</dd>
                </div>
              ) : null}
              {displayPost.film.aiModelUsed ? (
                <div>
                  <dt>AI video tool</dt>
                  <dd>{displayPost.film.aiModelUsed}</dd>
                </div>
              ) : null}
              {displayPost.film.declaredProcess ? (
                <div>
                  <dt>Maker statement</dt>
                  <dd>{displayPost.film.declaredProcess}</dd>
                </div>
              ) : null}
              {displayPost.film.credits && displayPost.film.credits.length > 0 ? (
                <div>
                  <dt>Credits</dt>
                  <dd>
                    {displayPost.film.credits.map((c) => `${c.role}: ${c.name}`).join(' · ')}
                  </dd>
                </div>
              ) : null}
            </dl>

            {displayPost.film.archivalSources && displayPost.film.archivalSources.length > 0 ? (
              <div className="pc-prov-sources">
                <span className="pc-prov-sources__head">
                  Archival sources <small>{displayPost.film.archivalSources.length}</small>
                </span>
                {displayPost.film.archivalSources.map((src, i) => {
                  const safeLink = safeExternalHttpUrl(src.link);
                  return (
                    <div key={`${src.title}-${i}`} className="pc-prov-source-row">
                      <div>
                        <strong>{src.title}</strong>
                        <span>
                          {src.institution}
                          {src.identifier ? ` · ${src.identifier}` : ''}
                          {src.rights ? ` · ${src.rights}` : ''}
                        </span>
                      </div>
                      {safeLink ? (
                        <a
                          href={safeLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="pc-link-btn"
                        >
                          <span>Record</span>
                          <ExternalLink size={11} />
                        </a>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </section>
        ) : displayPost.work ? (
          <section className="pc-prov-section">
            <div className="pc-prov-section__eyebrow">
              <span>Creator-declared process</span>
            </div>
            <dl className="pc-prov-sheet-list">
              <div>
                <dt>Materials</dt>
                <dd>{displayPost.work.medium}</dd>
              </div>
              {displayPost.work.markCount ? (
                <div>
                  <dt>Declared marks</dt>
                  <dd>{displayPost.work.markCount.toLocaleString()}</dd>
                </div>
              ) : null}
              {displayPost.work.replayVideoUrl ? (
                <div>
                  <dt>Replay asset</dt>
                  <dd>
                    {displayPost.work.replayFormat === 'native_sketchbook'
                      ? 'Native stroke history'
                      : `Recorded replay${displayPost.work.frameCount ? ` · ${displayPost.work.frameCount} frames` : ''}${displayPost.work.durationSec ? ` (${displayPost.work.durationSec.toFixed(1)}s)` : ''}`}
                  </dd>
                </div>
              ) : null}
              {displayPost.work.declaredMethod ? (
                <div>
                  <dt>Maker statement</dt>
                  <dd>{displayPost.work.declaredMethod}</dd>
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
              <dd>{REPLY_POLICY_LABELS[displayPost.replyPolicy]}</dd>
            </div>
            {displayPost.invitedHandles && displayPost.invitedHandles.length > 0 ? (
              <div>
                <dt>Invited</dt>
                <dd>{displayPost.invitedHandles.map((h) => `@${h}`).join(', ')}</dd>
              </div>
            ) : null}
            {displayPost.coauthors.length > 1 ? (
              <div>
                <dt>Co-author sign-off</dt>
                <dd>
                  {displayPost.coauthors
                    .map((c) => `${c.displayName} (${c.approved ? 'approved' : 'pending'})`)
                    .join(' · ')}
                </dd>
              </div>
            ) : null}
          </dl>
        </section>
      </div>
    </Sheet>
  );
}

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Download, Eye, FileText, Loader2, Send } from 'lucide-react';
import ExternalDraftCard from '@/components/drafts/ExternalDraftCard';
import type { PublishDestinationProps } from '@/features/registry/types';
import { toast } from '@/hooks/use-toast';
import { publishingApi } from './api';
import {
  buildGhostDraftPayload,
  buildGithubBlogMarkdown,
  slugifyFilename,
  validateGhostSiteUrl,
  validateWordPressSiteUrl,
} from './rules';
import type { PublishingDestination, PublishingDraftData } from './types';
import { useVoiceLineStarts } from './useVoiceLineStarts';
import './publishing.css';

type BlogTarget = 'ghost' | 'wordpress' | 'github_blog';

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Ghost, WordPress & GitHub Markdown Blog Draft Studio mounted lazily inside
 * `PublishArtifactToWorksModal`. Strictly draft-only (`status: 'draft'` / `draft: true`).
 */
export default function BlogDraftStudio({ artifact, onClose }: PublishDestinationProps) {
  const voiceId = useId();
  const voiceRef = useRef<HTMLParagraphElement>(null);
  const [target, setTarget] = useState<BlogTarget>('ghost');
  const [destinations, setDestinations] = useState<PublishingDestination[]>([]);
  const [selectedDestId, setSelectedDestId] = useState<string>('');
  const [siteUrl, setSiteUrl] = useState('');
  const [repoOwner, setRepoOwner] = useState('');
  const [repoName, setRepoName] = useState('');
  const [baseBranch, setBaseBranch] = useState('main');
  const [contentDir, setContentDir] = useState('content/posts');

  const [title, setTitle] = useState(artifact.title?.trim() || 'Untitled Draft');
  const [slug, setSlug] = useState(() => slugifyFilename(artifact.title?.trim() || 'untitled-draft'));
  const [excerpt, setExcerpt] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [showPreview, setShowPreview] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<PublishingDraftData | null>(null);

  useEffect(() => {
    let active = true;
    void publishingApi
      .listDestinations()
      .then((res) => {
        if (!active) return;
        setDestinations(res.destinations);
        const match = res.destinations.find((d) => d.provider === 'ghost');
        if (match?.site_url) {
          setSelectedDestId(match.id);
          setSiteUrl(match.site_url);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const targetDestinations = useMemo(
    () => destinations.filter((d) => d.provider === target),
    [destinations, target],
  );

  const handleSelectTarget = (next: BlogTarget) => {
    setTarget(next);
    setError(null);
    const match = destinations.find((d) => d.provider === next);
    if (match) {
      setSelectedDestId(match.id);
      setSiteUrl(match.site_url ?? '');
      if (next === 'github_blog') {
        setRepoOwner(typeof match.config?.repo_owner === 'string' ? match.config.repo_owner : '');
        setRepoName(typeof match.config?.repo_name === 'string' ? match.config.repo_name : '');
        setBaseBranch(typeof match.config?.base_branch === 'string' && match.config.base_branch.trim() ? match.config.base_branch : 'main');
        setContentDir(typeof match.config?.content_dir === 'string' ? match.config.content_dir : 'content/posts');
      }
    } else {
      setSelectedDestId('');
    }
  };

  const handleSelectDestination = (destId: string) => {
    setSelectedDestId(destId);
    const dest = destinations.find((d) => d.id === destId);
    if (!dest) return;
    if (dest.site_url) setSiteUrl(dest.site_url);
    if (dest.provider === 'github_blog') {
      setRepoOwner(typeof dest.config?.repo_owner === 'string' ? dest.config.repo_owner : '');
      setRepoName(typeof dest.config?.repo_name === 'string' ? dest.config.repo_name : '');
      setBaseBranch(typeof dest.config?.base_branch === 'string' && dest.config.base_branch.trim() ? dest.config.base_branch : 'main');
      setContentDir(typeof dest.config?.content_dir === 'string' ? dest.config.content_dir : 'content/posts');
    }
  };

  const tags = useMemo(
    () => tagsText.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 12),
    [tagsText],
  );

  const githubBundle = useMemo(
    () =>
      buildGithubBlogMarkdown({
        title,
        bodyMarkdown: artifact.content,
        excerpt: excerpt.trim() || null,
        slug: slug.trim() || null,
        tags,
        contentDir,
      }),
    [title, artifact.content, excerpt, slug, tags, contentDir],
  );

  const previewText = useMemo(() => {
    if (target === 'github_blog') return githubBundle.markdown;
    try {
      const payload = buildGhostDraftPayload({
        title: title.trim() || 'Untitled Draft',
        markdown: artifact.content,
        excerpt: excerpt.trim() || null,
        slug: slug.trim() || null,
        tags,
        status: 'draft',
      });
      return payload.posts[0].html;
    } catch {
      return '';
    }
  }, [target, githubBundle, title, artifact.content, excerpt, slug, tags]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Post title is required.');
      return;
    }
    if (target === 'ghost') {
      const check = validateGhostSiteUrl(siteUrl);
      if ('error' in check) {
        setError(check.error);
        return;
      }
    } else if (target === 'wordpress') {
      const check = validateWordPressSiteUrl(siteUrl);
      if ('error' in check) {
        setError(check.error);
        return;
      }
    }

    const chosenDest = destinations.find((d) => d.id === selectedDestId);
    // Only bind a saved destination's connection_id if the target site URL still matches
    // that saved destination (prevent sending site A's credentials to an edited site B URL).
    const sameSite =
      target === 'github_blog' ||
      !chosenDest?.site_url ||
      chosenDest.site_url.replace(/\/+$/, '') === siteUrl.trim().replace(/\/+$/, '');
    const boundConnectionId = sameSite ? (chosenDest?.connection_id ?? undefined) : undefined;
    setSubmitting(true);
    setError(null);
    try {
      const res = await publishingApi.createDraft({
        provider: target,
        connection_id: boundConnectionId,
        site_url: target === 'github_blog' ? undefined : siteUrl.trim(),
        title: cleanTitle,
        slug: slug.trim() || undefined,
        excerpt: excerpt.trim() || undefined,
        tags,
        markdown: artifact.content,
        ...(target === 'github_blog'
          ? {
              repo_owner: repoOwner.trim() || undefined,
              repo_name: repoName.trim() || undefined,
              base_branch: baseBranch.trim() || 'main',
              content_dir: contentDir.trim() || 'content/posts',
            }
          : {}),
      });
      setDraft(res.draft);
      toast({
        title: 'Blog draft prepared',
        description: 'Strictly draft-only. Approve below to send the draft to your site.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not prepare blog draft.');
    } finally {
      setSubmitting(false);
    }
  };

  const destinationName =
    target === 'ghost' ? 'Ghost' : target === 'wordpress' ? 'WordPress' : 'GitHub Blog';
  useVoiceLineStarts(voiceRef, [destinationName, Boolean(draft)]);

  return (
    <div className="pub-studio" data-testid="blog-draft-studio">
      <div className="pub-studio__bar">
        <div className="pub-studio__tabs" role="tablist" aria-label="Blog destination">
          {(
            [
              { id: 'ghost', label: 'Ghost Draft' },
              { id: 'wordpress', label: 'WordPress Draft' },
              { id: 'github_blog', label: 'GitHub Markdown' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={target === opt.id}
              className="pub-studio__tab"
              data-active={target === opt.id ? 'true' : 'false'}
              onClick={() => handleSelectTarget(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <span className="pub-studio__badge">status: draft only</span>
      </div>

      {draft ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <ExternalDraftCard draft={draft} onUpdated={setDraft} />
          <div className="pub-studio__foot">
            <button type="button" className="pub-btn pub-btn--ghost" onClick={() => setDraft(null)}>
              Back to editor
            </button>
            <button type="button" className="pub-btn pub-btn--subtle" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <p ref={voiceRef} id={voiceId} className="ch-voice ch-consent">
            <span className="ch-voice-self">{destinationName}</span>{' '}
            <span className="ch-voice-part">saved as draft only</span>{' '}
            <span className="ch-voice-part">never auto-published</span>
          </p>
          {targetDestinations.length > 0 ? (
            <label className="pub-studio__field">
              <span className="pub-studio__label">Saved destination</span>
              <select
                className="pub-studio__select"
                aria-describedby={voiceId}
                value={selectedDestId}
                onChange={(e) => handleSelectDestination(e.target.value)}
              >
                <option value="">Custom site…</option>
                {targetDestinations.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label} {d.site_url ? `(${d.site_url})` : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {target !== 'github_blog' ? (
            <label className="pub-studio__field">
              <span className="pub-studio__label">
                {target === 'ghost' ? 'Ghost Site URL' : 'WordPress Site URL'}
              </span>
              <input
                type="url"
                required
                className="pub-studio__input"
                aria-describedby={voiceId}
                value={siteUrl}
                onChange={(e) => {
                  const val = e.target.value;
                  setSiteUrl(val);
                  if (selectedDestId) {
                    const sel = destinations.find((d) => d.id === selectedDestId);
                    if (sel?.site_url && sel.site_url.replace(/\/+$/, '') !== val.trim().replace(/\/+$/, '')) {
                      setSelectedDestId('');
                    }
                  }
                }}
                placeholder={target === 'ghost' ? 'https://journal.example.com' : 'https://blog.example.com'}
              />
            </label>
          ) : (
            <div className="pub-studio__grid-2">
              <label className="pub-studio__field">
                <span className="pub-studio__label">GitHub Owner (optional for PR)</span>
                <input
                  type="text"
                  className="pub-studio__input"
                  aria-describedby={voiceId}
                  value={repoOwner}
                  onChange={(e) => setRepoOwner(e.target.value)}
                  placeholder="username"
                />
              </label>
              <label className="pub-studio__field">
                <span className="pub-studio__label">Repository</span>
                <input
                  type="text"
                  className="pub-studio__input"
                  aria-describedby={voiceId}
                  value={repoName}
                  onChange={(e) => setRepoName(e.target.value)}
                  placeholder="my-blog"
                />
              </label>
            </div>
          )}

          <div className="pub-studio__grid-2">
            <label className="pub-studio__field">
              <span className="pub-studio__label">Title</span>
              <input
                type="text"
                required
                maxLength={240}
                className="pub-studio__input"
                aria-describedby={voiceId}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className="pub-studio__field">
              <span className="pub-studio__label">Slug</span>
              <input
                type="text"
                maxLength={120}
                className="pub-studio__input"
                aria-describedby={voiceId}
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
              />
            </label>
          </div>

          <label className="pub-studio__field">
            <span className="pub-studio__label">Excerpt</span>
            <textarea
              rows={2}
              maxLength={320}
              className="pub-studio__textarea"
              aria-describedby={voiceId}
              value={excerpt}
              onChange={(e) => setExcerpt(e.target.value)}
              placeholder="Short summary for RSS / social cards"
            />
          </label>

          <label className="pub-studio__field">
            <span className="pub-studio__label">Tags (comma-separated)</span>
            <input
              type="text"
              className="pub-studio__input"
              aria-describedby={voiceId}
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="essays, design, notes"
            />
          </label>

          <div className="pub-studio__bar">
            <button
              type="button"
              className="pub-btn pub-btn--ghost pub-btn--dense"
              onClick={() => setShowPreview((v) => !v)}
            >
              <Eye size={13} aria-hidden="true" />
              <span>{showPreview ? 'Hide formatted preview' : 'Preview output'}</span>
            </button>
            <button
              type="button"
              className="pub-btn pub-btn--subtle pub-btn--dense"
              onClick={() => triggerDownload(githubBundle.filename, githubBundle.markdown, 'text/markdown;charset=utf-8')}
            >
              <Download size={13} aria-hidden="true" />
              <span>Download .md</span>
            </button>
          </div>

          {showPreview ? (
            <pre className="pub-preview">
              {target === 'github_blog' ? `// ${githubBundle.filePath}\n${previewText}` : previewText}
            </pre>
          ) : null}

          {error ? (
            <div className="pub-error" role="alert">
              {error}
            </div>
          ) : null}

          <div className="pub-studio__foot">
            <button type="button" className="pub-btn pub-btn--ghost" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="pub-btn pub-btn--primary" disabled={submitting || !title.trim()}>
              {submitting ? (
                <Loader2 size={12} className="animate-spin" aria-hidden="true" />
              ) : target === 'github_blog' ? (
                <FileText size={12} aria-hidden="true" />
              ) : (
                <Send size={12} aria-hidden="true" />
              )}
              <span>Prepare Draft for Approval</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

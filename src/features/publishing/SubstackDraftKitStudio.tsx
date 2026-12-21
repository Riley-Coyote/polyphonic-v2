import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Loader2, Mail } from 'lucide-react';
import ExternalDraftCard from '@/components/drafts/ExternalDraftCard';
import type { PublishDestinationProps } from '@/features/registry/types';
import { toast } from '@/hooks/use-toast';
import { publishingApi } from './api';
import { buildSubstackDraftKit, escapeHtml } from './rules';
import type { PublishingDraftData } from './types';
import { useVoiceLineStarts } from './useVoiceLineStarts';
import './publishing.css';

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
 * Honest Substack-Ready Draft Kit mounted lazily inside `PublishArtifactToWorksModal`.
 * Zero fragile cookies — provides one-click formatted Rich Text copy, `.html`/`.md`
 * downloads, direct Open Substack New Draft link, and optional version-locked draft save.
 */
export default function SubstackDraftKitStudio({ artifact, onClose }: PublishDestinationProps) {
  const voiceId = useId();
  const voiceRef = useRef<HTMLParagraphElement>(null);
  const [title, setTitle] = useState(artifact.title?.trim() || 'Untitled Newsletter');
  const [subtitle, setSubtitle] = useState('');
  const [publicationUrl, setPublicationUrl] = useState('');
  const [handoffEmail, setHandoffEmail] = useState('');
  const [previewMode, setPreviewMode] = useState<'html' | 'markdown'>('markdown');
  const [copied, setCopied] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<PublishingDraftData | null>(null);
  useVoiceLineStarts(voiceRef, [Boolean(draft)]);

  useEffect(() => {
    let active = true;
    void publishingApi
      .listDestinations()
      .then((res) => {
        if (!active) return;
        const saved = res.destinations.find((d) => d.provider === 'substack_kit' && d.site_url);
        if (saved?.site_url) {
          setPublicationUrl((prev) => prev || saved.site_url || '');
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const kit = useMemo(
    () =>
      buildSubstackDraftKit({
        title,
        subtitle: subtitle.trim() || null,
        bodyMarkdown: artifact.content,
        publicationUrl: publicationUrl.trim() || null,
      }),
    [title, subtitle, artifact.content, publicationUrl],
  );

  const handleCopyRichText = async () => {
    setError(null);
    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard &&
        typeof navigator.clipboard.write === 'function' &&
        typeof ClipboardItem !== 'undefined'
      ) {
        const item = new ClipboardItem({
          'text/html': new Blob([kit.clipboardHtml], { type: 'text/html' }),
          'text/plain': new Blob([kit.plainText], { type: 'text/plain' }),
        });
        await navigator.clipboard.write([item]);
      } else if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(kit.markdown);
      } else {
        throw new Error('Clipboard access is unavailable in this browser.');
      }
      setCopied(true);
      toast({
        title: 'Formatted rich text copied',
        description: 'Paste directly into Substack’s editor (Cmd/Ctrl+V) to keep headings, links, and quotes.',
      });
      setTimeout(() => setCopied(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not copy to clipboard.');
    }
  };

  const handleSaveKitDraft = async () => {
    setSavingDraft(true);
    setError(null);
    try {
      const res = await publishingApi.createDraft({
        provider: 'substack_kit',
        title: kit.title,
        subtitle: kit.subtitle,
        markdown: artifact.content,
        publication_url: kit.publicationUrl,
        ...(handoffEmail.trim() ? { handoff_email: handoffEmail.trim() } : {}),
      });
      setDraft(res.draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save Substack draft kit.');
    } finally {
      setSavingDraft(false);
    }
  };

  return (
    <div className="pub-studio" data-testid="substack-kit-studio">
      <div className="pub-notice ch-consent">
        Substack does not offer an official write OAuth API. Polyphonic compiles a clean, zero-cookie{' '}
        <strong>Substack-Ready Draft Kit</strong> you can paste directly into Substack’s editor with formatting intact.
      </div>

      {draft ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <ExternalDraftCard draft={draft} onUpdated={setDraft} />
          <div className="pub-studio__foot">
            <button type="button" className="pub-btn pub-btn--ghost" onClick={() => setDraft(null)}>
              Back to kit
            </button>
            <button type="button" className="pub-btn pub-btn--subtle" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      ) : (
        <>
          <p ref={voiceRef} id={voiceId} className="ch-voice ch-consent">
            <span className="ch-voice-self">Substack draft kit</span>{' '}
            <span className="ch-voice-part">stays private until you paste or send</span>
          </p>
          <div className="pub-studio__grid-2">
            <label className="pub-studio__field">
              <span className="pub-studio__label">Newsletter title</span>
              <input
                type="text"
                maxLength={240}
                className="pub-studio__input"
                aria-describedby={voiceId}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className="pub-studio__field">
              <span className="pub-studio__label">Publication URL (optional)</span>
              <input
                type="url"
                className="pub-studio__input"
                aria-describedby={voiceId}
                value={publicationUrl}
                onChange={(e) => setPublicationUrl(e.target.value)}
                placeholder="https://yourpub.substack.com"
              />
            </label>
          </div>

          <div className="pub-studio__grid-2">
            <label className="pub-studio__field">
              <span className="pub-studio__label">Subtitle</span>
              <input
                type="text"
                maxLength={300}
                className="pub-studio__input"
                aria-describedby={voiceId}
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="Optional subtitle line shown below the headline"
              />
            </label>
            <label className="pub-studio__field">
              <span className="pub-studio__label">Agent Mail handoff email (optional)</span>
              <input
                type="email"
                maxLength={200}
                className="pub-studio__input"
                aria-describedby={voiceId}
                value={handoffEmail}
                onChange={(e) => setHandoffEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </label>
          </div>

          <div className="pub-studio__bar">
            <span className="pub-studio__meta">
              {kit.wordCount} words · ~{kit.estimatedReadMinutes} min read
            </span>
            <div className="pub-tweet-card__tools">
              <button
                type="button"
                className={`pub-btn pub-btn--dense ${previewMode === 'markdown' ? 'pub-btn--subtle' : 'pub-btn--ghost'}`}
                onClick={() => setPreviewMode('markdown')}
              >
                Markdown
              </button>
              <button
                type="button"
                className={`pub-btn pub-btn--dense ${previewMode === 'html' ? 'pub-btn--subtle' : 'pub-btn--ghost'}`}
                onClick={() => setPreviewMode('html')}
              >
                Semantic HTML
              </button>
            </div>
          </div>

          <pre className="pub-preview">
            {previewMode === 'html' ? kit.clipboardHtml : kit.markdown}
          </pre>

          {error ? (
            <div className="pub-error" role="alert">
              {error}
            </div>
          ) : null}

          <div className="pub-studio__bar">
            <div className="pub-tweet-card__tools">
              <button
                type="button"
                className="pub-btn pub-btn--primary"
                onClick={() => void handleCopyRichText()}
              >
                {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                <span>{copied ? 'Copied rich text' : 'Copy Formatted Rich Text'}</span>
              </button>
              <button
                type="button"
                className="pub-btn pub-btn--subtle pub-btn--dense"
                onClick={() =>
                  triggerDownload(
                    kit.filenameHtml,
                    `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(kit.title)}</title></head><body>${kit.clipboardHtml}</body></html>`,
                    'text/html;charset=utf-8',
                  )
                }
              >
                <Download size={13} aria-hidden="true" />
                <span>.html</span>
              </button>
              <button
                type="button"
                className="pub-btn pub-btn--subtle pub-btn--dense"
                onClick={() =>
                  triggerDownload(kit.filenameMd, kit.markdown, 'text/markdown;charset=utf-8')
                }
              >
                <Download size={13} aria-hidden="true" />
                <span>.md</span>
              </button>
            </div>

            <a
              href={kit.newDraftUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="pub-btn pub-btn--subtle"
            >
              <span>Open Substack New Draft</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          </div>

          <div className="pub-studio__foot">
            <button
              type="button"
              className="pub-btn pub-btn--ghost"
              onClick={() => void handleSaveKitDraft()}
              disabled={savingDraft}
            >
              {savingDraft ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Mail size={12} aria-hidden="true" />}
              <span>Save as Draft Kit</span>
            </button>
            <button type="button" className="pub-btn pub-btn--ghost" onClick={onClose}>
              Close
            </button>
          </div>
        </>
      )}
    </div>
  );
}

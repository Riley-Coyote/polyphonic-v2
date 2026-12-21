import { useId, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Combine,
  Loader2,
  Plus,
  RotateCcw,
  Scissors,
  Send,
  Trash2,
} from 'lucide-react';
import ExternalDraftCard from '@/components/drafts/ExternalDraftCard';
import type { PublishDestinationProps } from '@/features/registry/types';
import { toast } from '@/hooks/use-toast';
import { publishingApi } from './api';
import {
  MAX_X_THREAD_TWEETS,
  X_POST_LIMIT,
  splitTextIntoXThread,
  validateXThread,
  xThreadTweetLength,
} from './rules';
import type { PublishingDraftData } from './types';
import { useVoiceLineStarts } from './useVoiceLineStarts';
import './publishing.css';

function initialSourceFromArtifact(title: string | null, content: string): string {
  const cleanTitle = (title ?? '').trim();
  const cleanBody = content.trim();
  if (cleanTitle && !cleanBody.toLowerCase().startsWith(cleanTitle.toLowerCase())) {
    return `${cleanTitle}\n\n${cleanBody}`;
  }
  return cleanBody || cleanTitle;
}

/**
 * Interactive X Thread Studio mounted lazily inside `PublishArtifactToWorksModal`.
 * Enforces per-tweet 280-char limits (`xPostLength` + CJK weighting), allows
 * reorder / split / merge, and submits strictly through Wave 0's `ExternalDraftCard`.
 */
export default function XThreadStudio({ artifact, onClose }: PublishDestinationProps) {
  const voiceId = useId();
  const voiceRef = useRef<HTMLParagraphElement>(null);
  const [includeNumbering, setIncludeNumbering] = useState(false);
  const [tweets, setTweets] = useState<string[]>(() =>
    splitTextIntoXThread(initialSourceFromArtifact(artifact.title, artifact.content), {
      includeNumbering: false,
    }),
  );
  const [submitting, setSubmitting] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<PublishingDraftData | null>(null);
  useVoiceLineStarts(voiceRef, [Boolean(draft)]);

  const lengths = useMemo(() => tweets.map((t) => xThreadTweetLength(t)), [tweets]);
  const validation = useMemo(() => validateXThread(tweets), [tweets]);

  const updateTweet = (index: number, value: string) => {
    setTweets((prev) => prev.map((t, i) => (i === index ? value : t)));
  };

  const moveTweet = (index: number, delta: -1 | 1) => {
    setTweets((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const splitTweetAtIndex = (index: number) => {
    setTweets((prev) => {
      if (prev.length >= MAX_X_THREAD_TWEETS) return prev;
      const current = prev[index] ?? '';
      const trimmed = current.trim();
      if (!trimmed) return prev;

      // Prefer splitting on a paragraph break, else sentence/space near midpoint.
      const paraIdx = trimmed.indexOf('\n\n');
      let left = '';
      let right = '';
      if (paraIdx > 0) {
        left = trimmed.slice(0, paraIdx).trim();
        right = trimmed.slice(paraIdx + 2).trim();
      } else {
        const mid = Math.floor(trimmed.length / 2);
        let splitPos = trimmed.lastIndexOf(' ', mid);
        if (splitPos < Math.floor(trimmed.length * 0.25)) {
          splitPos = trimmed.indexOf(' ', mid);
        }
        if (splitPos > 0) {
          left = trimmed.slice(0, splitPos).trim();
          right = trimmed.slice(splitPos + 1).trim();
        } else {
          // Slice by Unicode code points so emoji surrogate pairs are never corrupted.
          const chars = Array.from(trimmed);
          const cpMid = Math.floor(chars.length / 2);
          left = chars.slice(0, cpMid).join('');
          right = chars.slice(cpMid).join('');
        }
      }
      if (!right) return prev;
      return [...prev.slice(0, index), left, right, ...prev.slice(index + 1)];
    });
  };

  const mergeWithNext = (index: number) => {
    setTweets((prev) => {
      if (index < 0 || index >= prev.length - 1) return prev;
      const combined = `${prev[index].trim()}\n\n${prev[index + 1].trim()}`.trim();
      return [...prev.slice(0, index), combined, ...prev.slice(index + 2)];
    });
  };

  const removeTweet = (index: number) => {
    setTweets((prev) => (prev.length <= 1 ? [''] : prev.filter((_, i) => i !== index)));
  };

  const addTweet = () => {
    setTweets((prev) => (prev.length >= MAX_X_THREAD_TWEETS ? prev : [...prev, '']));
  };

  const handleAutoSplit = (numbering: boolean) => {
    setIncludeNumbering(numbering);
    const joined = tweets.map((t) => t.replace(/\s+\d+\/\d+$/, '').trim()).filter(Boolean).join('\n\n');
    setTweets(splitTextIntoXThread(joined, { includeNumbering: numbering }));
  };

  const handleCreateDraft = async () => {
    if ('errors' in validation) {
      setError(validation.errors[0]?.error ?? 'Fix tweet character counts before preparing draft.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await publishingApi.createDraft({
        provider: 'x_threads',
        title: artifact.title?.trim()
          ? `X Thread: ${artifact.title.trim()}`
          : `X Thread (${validation.tweets.length} posts)`,
        tweets: validation.tweets,
      });
      setDraft(res.draft);
      toast({
        title: 'X Thread draft ready',
        description: 'Review the locked draft below and click Approve & Execute when ready to post.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create X thread draft.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResumePartial = async () => {
    if (!draft) return;
    setResuming(true);
    setError(null);
    try {
      const res = await publishingApi.resumeFailedThread(draft.id, draft.version_hash);
      setDraft(res.draft);
      if (res.ok) {
        toast({ title: 'X Thread completed', description: 'Remaining tweets posted cleanly without duplicates.' });
      } else {
        setError(res.error ?? 'Partial resume encountered another error.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resume thread.');
    } finally {
      setResuming(false);
    }
  };

  const canResumePartial =
    draft?.status === 'failed' &&
    Boolean(draft.execution_result && draft.execution_result.can_resume === true);

  return (
    <div className="pub-studio" data-testid="x-thread-studio">
      <div className="pub-studio__bar">
        <span className="pub-studio__meta">
          {tweets.length} {tweets.length === 1 ? 'post' : 'posts'} · {X_POST_LIMIT}-char X weighted limit
        </span>
        <div className="pub-tweet-card__tools">
          <button
            type="button"
            className="pub-btn pub-btn--subtle pub-btn--dense"
            onClick={() => handleAutoSplit(!includeNumbering)}
          >
            {includeNumbering ? 'Numbering: 1/N on' : 'Add 1/N numbering'}
          </button>
          <button
            type="button"
            className="pub-btn pub-btn--subtle pub-btn--dense"
            onClick={addTweet}
            disabled={tweets.length >= MAX_X_THREAD_TWEETS}
          >
            <Plus size={13} aria-hidden="true" />
            <span>Add post</span>
          </button>
        </div>
      </div>

      {draft ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <ExternalDraftCard draft={draft} onUpdated={setDraft} />
          {canResumePartial ? (
            <div className="pub-studio__bar">
              <span className="pub-studio__meta">
                Previously posted tweets are saved; resuming will not double-post.
              </span>
              <button
                type="button"
                className="pub-btn pub-btn--primary"
                onClick={() => void handleResumePartial()}
                disabled={resuming}
              >
                {resuming ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <RotateCcw size={12} aria-hidden="true" />}
                <span>Resume remaining posts</span>
              </button>
            </div>
          ) : null}
          <div className="pub-studio__foot">
            <button
              type="button"
              className="pub-btn pub-btn--ghost"
              onClick={() => setDraft(null)}
            >
              Back to editor
            </button>
            <button type="button" className="pub-btn pub-btn--subtle" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      ) : (
        <>
          <p ref={voiceRef} id={voiceId} className="ch-voice ch-consent">
            <span className="ch-voice-self">X thread</span>{' '}
            <span className="ch-voice-part">public once approved</span>{' '}
            <span className="ch-voice-part">held as draft until you approve</span>
          </p>
          <div className="pub-thread-list">
            {tweets.map((tweet, idx) => {
              const len = lengths[idx] ?? 0;
              const over = len > X_POST_LIMIT;
              return (
                <div
                  key={idx}
                  className="pub-tweet-card"
                  data-over={over ? 'true' : 'false'}
                  data-testid={`x-tweet-card-${idx}`}
                >
                  <div className="pub-tweet-card__head">
                    <span className="pub-tweet-card__index">
                      Post {idx + 1} / {tweets.length}
                    </span>
                    <div className="pub-tweet-card__tools">
                      <span
                        className="pub-tweet-card__count"
                        data-over={over ? 'true' : 'false'}
                        data-testid={`x-tweet-count-${idx}`}
                      >
                        {len} / {X_POST_LIMIT}
                      </span>
                      <button
                        type="button"
                        className="pub-btn pub-btn--ghost pub-btn--icon"
                        onClick={() => moveTweet(idx, -1)}
                        disabled={idx === 0}
                        aria-label={`Move post ${idx + 1} up`}
                        title="Move up"
                      >
                        <ArrowUp size={12} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="pub-btn pub-btn--ghost pub-btn--icon"
                        onClick={() => moveTweet(idx, 1)}
                        disabled={idx === tweets.length - 1}
                        aria-label={`Move post ${idx + 1} down`}
                        title="Move down"
                      >
                        <ArrowDown size={12} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="pub-btn pub-btn--ghost pub-btn--icon"
                        onClick={() => splitTweetAtIndex(idx)}
                        disabled={tweets.length >= MAX_X_THREAD_TWEETS}
                        aria-label={`Split post ${idx + 1}`}
                        title="Split post"
                      >
                        <Scissors size={12} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="pub-btn pub-btn--ghost pub-btn--icon"
                        onClick={() => mergeWithNext(idx)}
                        disabled={idx === tweets.length - 1}
                        aria-label={`Merge post ${idx + 1} with next`}
                        title="Merge with next"
                      >
                        <Combine size={12} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="pub-btn pub-btn--ghost pub-btn--icon"
                        onClick={() => removeTweet(idx)}
                        aria-label={`Delete post ${idx + 1}`}
                        title="Remove post"
                      >
                        <Trash2 size={12} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    className="pub-tweet-card__textarea"
                    aria-label={`Tweet ${idx + 1} text`}
                    aria-describedby={voiceId}
                    value={tweet}
                    onChange={(e) => updateTweet(idx, e.target.value)}
                    placeholder="Write this post in the thread…"
                  />
                </div>
              );
            })}
          </div>

          {error ? (
            <div className="pub-error" role="alert">
              {error}
            </div>
          ) : null}

          <div className="pub-studio__foot">
            <button type="button" className="pub-btn pub-btn--ghost" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button
              type="button"
              className="pub-btn pub-btn--primary"
              onClick={() => void handleCreateDraft()}
              disabled={submitting || !validation.ok}
            >
              {submitting ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Send size={12} aria-hidden="true" />}
              <span>Prepare Draft for Approval</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}

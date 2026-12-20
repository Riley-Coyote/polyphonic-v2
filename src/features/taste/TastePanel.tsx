import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Disc3,
  ExternalLink,
  Loader2,
  MessageSquarePlus,
  Music,
  Podcast,
  RefreshCw,
  Sparkles,
  Upload,
  Youtube,
} from 'lucide-react';
import type { ProfileViewSlotProps } from '@/features/registry/types';
import { useAuthStore } from '@/stores/authStore';
import { toast } from '@/hooks/use-toast';
import { useVoiceLineStarts } from '@/features/publishing/useVoiceLineStarts';
import { tasteApi } from './api';
import type { TasteDigest, TasteItem, TasteProvider, TasteSource } from './types';
import './taste.css';

const PROVIDER_FILTERS: Array<{ id: 'all' | TasteProvider; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'spotify', label: 'Spotify' },
  { id: 'apple_music', label: 'Apple Music' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'podcast_rss', label: 'Podcasts' },
];

function formatDuration(seconds: number | null): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function isSafeDisplayUrl(url: string | null): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function ProviderIcon({ provider }: { provider: TasteProvider }) {
  if (provider === 'spotify') return <Disc3 size={16} aria-hidden="true" />;
  if (provider === 'youtube') return <Youtube size={16} aria-hidden="true" />;
  if (provider === 'podcast_rss') return <Podcast size={16} aria-hidden="true" />;
  return <Music size={16} aria-hidden="true" />;
}

/**
 * Lazy-loaded Taste & Culture panel mounted in `ProfileView` (`profileViewSlots`).
 * Shows quiet cultural atmosphere synthesis, connected sources, RSS/Apple Music import,
 * and recent taste timeline with personal reflection notes.
 */
export default function TastePanel({ agentId }: ProfileViewSlotProps) {
  const user = useAuthStore((s) => s.user);
  const [filter, setFilter] = useState<'all' | TasteProvider>('all');
  const [sources, setSources] = useState<TasteSource[]>([]);
  const [items, setItems] = useState<TasteItem[]>([]);
  const [digest, setDigest] = useState<TasteDigest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [rssInput, setRssInput] = useState('');
  const [addingRss, setAddingRss] = useState(false);
  const [importingApple, setImportingApple] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);

  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const noteVoiceRef = useRef<HTMLParagraphElement>(null);
  const reqSeqRef = useRef(0);
  useVoiceLineStarts(noteVoiceRef, [editingNoteId]);

  const loadData = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    const reqId = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const [srcRes, itemsRes] = await Promise.all([
        tasteApi.listSources(),
        tasteApi.listItems({
          provider: filter === 'all' ? undefined : filter,
          limit: 40,
        }),
      ]);
      if (reqId !== reqSeqRef.current) return;
      setSources(srcRes.sources);
      setItems(itemsRes.items);
    } catch (err) {
      if (reqId !== reqSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not load taste timeline.');
    } finally {
      if (reqId === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [user, filter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAddRss = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = rssInput.trim();
    if (!url) return;
    setAddingRss(true);
    setError(null);
    try {
      const res = await tasteApi.addPodcastRss({ feedUrl: url, agentId });
      setRssInput('');
      toast({
        title: 'Podcast feed added',
        description: res.feed_title
          ? `${res.feed_title} (${res.synced_count ?? 0} episodes synced).`
          : `${res.synced_count ?? 0} episodes synced.`,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add RSS feed.');
    } finally {
      setAddingRss(false);
    }
  };

  const handleAppleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingApple(true);
    setError(null);
    try {
      const content = await file.text();
      const lower = file.name.toLowerCase();
      const format = lower.endsWith('.xml') ? 'xml' : lower.endsWith('.csv') ? 'csv' : 'auto';
      const res = await tasteApi.importAppleMusic({
        content,
        format,
        label: file.name.replace(/\.(xml|csv)$/i, '').slice(0, 100),
        agentId,
      });
      toast({
        title: 'Apple Music library imported',
        description: `${res.imported_count ?? 0} tracks added to your taste timeline.`,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse Apple Music export.');
    } finally {
      setImportingApple(false);
    }
  };

  const handleSynthesize = async () => {
    setSynthesizing(true);
    setError(null);
    try {
      const res = await tasteApi.synthesizeDigest({ agentId, persistToMemory: true });
      setDigest(res.digest);
      toast({
        title: 'Cultural atmosphere updated',
        description: res.digest.mac_memory_mode
          ? 'Summarized locally — cloud memory writes skipped in Mac Memory Mode.'
          : 'Quiet weekly pattern distilled without flooding memory.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not synthesize taste summary.');
    } finally {
      setSynthesizing(false);
    }
  };

  const handleSaveNote = async (itemId: string) => {
    setSavingNote(true);
    setError(null);
    try {
      const res = await tasteApi.addNote(itemId, noteDraft);
      setItems((prev) => prev.map((it) => (it.id === itemId ? res.item : it)));
      setEditingNoteId(null);
      setNoteDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save reflection note.');
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div className="taste-panel" data-testid="taste-panel">
      <div className="taste-panel__head">
        <div>
          <div className="taste-panel__eyebrow">Cultural atmosphere · {sources.length} sources</div>
          <h2 className="taste-panel__title">Taste &amp; Culture</h2>
          <p className="taste-panel__sub ch-consent">
            Music, YouTube, and podcasts held quietly as context — never flooding Mnemos with individual plays.
          </p>
        </div>
        <div className="taste-panel__actions">
          <button
            type="button"
            className="taste-btn taste-btn--subtle"
            onClick={() => fileInputRef.current?.click()}
            disabled={importingApple}
          >
            {importingApple ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Upload size={13} aria-hidden="true" />}
            <span>Import Apple Music XML/CSV</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xml,.csv,.tsv,.txt,text/xml,text/csv,text/tab-separated-values,application/xml"
            style={{ display: 'none' }}
            onChange={(e) => void handleAppleImportFile(e)}
          />
          <button
            type="button"
            className="taste-btn taste-btn--primary"
            onClick={() => void handleSynthesize()}
            disabled={synthesizing || items.length === 0}
          >
            {synthesizing ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Sparkles size={13} aria-hidden="true" />}
            <span>Distill atmosphere</span>
          </button>
        </div>
      </div>

      {digest ? (
        <div className="taste-digest" data-testid="taste-digest-summary">
          <div className="taste-digest__top">
            <span className="taste-digest__kicker">
              Quiet synthesis · {digest.period_key} · {digest.item_count} items
            </span>
            {digest.mac_memory_mode ? (
              <span className="taste-chip">Mac Memory Mode · cloud write skipped</span>
            ) : null}
          </div>
          <p className="taste-digest__text">{digest.summary_text}</p>
          {digest.recurring_creators.length > 0 || digest.top_tags.length > 0 ? (
            <div className="taste-digest__chips">
              {digest.recurring_creators.map((c) => (
                <span key={c.name} className="taste-chip">
                  {c.name} ×{c.count}
                </span>
              ))}
              {digest.top_tags.map((t) => (
                <span key={t.tag} className="taste-chip">
                  #{t.tag}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="taste-toolbar">
        <form className="taste-inline-form" onSubmit={(e) => void handleAddRss(e)}>
          <input
            type="url"
            className="taste-input"
            value={rssInput}
            onChange={(e) => setRssInput(e.target.value)}
            placeholder="Add a public Podcast RSS feed URL (https://...)"
            aria-label="Podcast RSS feed URL"
          />
          <button
            type="submit"
            className="taste-btn taste-btn--subtle"
            disabled={addingRss || !rssInput.trim()}
          >
            {addingRss ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Podcast size={13} aria-hidden="true" />}
            <span>Add RSS</span>
          </button>
          <button
            type="button"
            className="taste-btn taste-btn--ghost taste-btn--dense taste-btn--icon"
            onClick={() => void loadData()}
            disabled={loading}
            aria-label="Refresh taste timeline"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} aria-hidden="true" />
          </button>
        </form>

        <div className="taste-pills" role="tablist" aria-label="Filter taste timeline by source">
          {PROVIDER_FILTERS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={filter === opt.id}
              className="taste-pill"
              data-active={filter === opt.id ? 'true' : 'false'}
              onClick={() => setFilter(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <div className="taste-error" role="alert">
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="taste-empty">Loading taste timeline…</div>
      ) : items.length === 0 ? (
        <div className="taste-empty">
          Nothing synced yet. Connect Spotify or YouTube in Settings → Connected apps, import an Apple Music XML/CSV playlist, or add a Podcast RSS feed above.
        </div>
      ) : (
        <div className="taste-list">
          {items.map((item) => {
            const dur = formatDuration(item.duration_seconds);
            const isEditing = editingNoteId === item.id;
            return (
              <article key={item.id} className="taste-item">
                <div className="taste-item__row">
                  {isSafeDisplayUrl(item.artwork_url) ? (
                    <img
                      src={item.artwork_url}
                      alt=""
                      className="taste-item__art"
                      loading="lazy"
                    />
                  ) : (
                    <div className="taste-item__art-fallback">
                      <ProviderIcon provider={item.provider} />
                    </div>
                  )}

                  <div className="taste-item__body">
                    <div className="taste-item__meta">
                      <span>{item.provider.replace('_', ' ')}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.media_type.replace('_', ' ')}</span>
                      {dur ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{dur}</span>
                        </>
                      ) : null}
                    </div>
                    <h3 className="taste-item__title">
                      {isSafeDisplayUrl(item.url) ? (
                        <a href={item.url} target="_blank" rel="noopener noreferrer">
                          {item.title}{' '}
                          <ExternalLink size={11} style={{ display: 'inline', opacity: 0.6 }} aria-hidden="true" />
                        </a>
                      ) : (
                        item.title
                      )}
                    </h3>
                    {item.creator ? (
                      <div className="taste-item__creator">{item.creator}</div>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    className="taste-btn taste-btn--ghost taste-btn--dense"
                    onClick={() => {
                      setEditingNoteId(isEditing ? null : item.id);
                      setNoteDraft(item.user_note ?? '');
                    }}
                  >
                    <MessageSquarePlus size={13} aria-hidden="true" />
                    <span>{item.user_note ? 'Edit note' : 'Note'}</span>
                  </button>
                </div>

                {isEditing ? (
                  <div className="taste-item__note-editor">
                    <p ref={noteVoiceRef} id={`taste-note-voice-${item.id}`} className="ch-voice ch-consent">
                      <span className="ch-voice-self">Private to your mind</span>{' '}
                      <span className="ch-voice-part">stays in your taste journal</span>
                    </p>
                    <textarea
                      rows={2}
                      className="taste-item__textarea"
                      maxLength={1000}
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      aria-label={`Personal note for ${item.title}`}
                      aria-describedby={`taste-note-voice-${item.id}`}
                      placeholder="What stayed with you about this track, talk, or episode?"
                    />
                    <div className="taste-panel__actions">
                      <button
                        type="button"
                        className="taste-btn taste-btn--primary taste-btn--dense"
                        onClick={() => void handleSaveNote(item.id)}
                        disabled={savingNote}
                      >
                        {savingNote ? 'Saving…' : 'Save note'}
                      </button>
                      <button
                        type="button"
                        className="taste-btn taste-btn--ghost taste-btn--dense"
                        onClick={() => setEditingNoteId(null)}
                        disabled={savingNote}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : item.user_note ? (
                  <div className="taste-item__note-display">
                    <span>{item.user_note}</span>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

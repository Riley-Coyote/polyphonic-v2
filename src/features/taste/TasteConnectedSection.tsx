import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Disc3,
  Loader2,
  Music,
  Podcast,
  RefreshCw,
  Trash2,
  Upload,
  Youtube,
} from 'lucide-react';
import { Section } from '@/components/settings/Section';
import { safeRedirectHttps } from '@/lib/safeUrl';
import { useAuthStore } from '@/stores/authStore';
import { toast } from '@/hooks/use-toast';
import { tasteApi } from './api';
import type {
  TasteConnectionSummary,
  TasteOAuthReadiness,
  TasteProvider,
  TasteSource,
} from './types';
import './taste.css';

const SPOTIFY_SCOPES = [
  'user-read-recently-played',
  'user-top-read',
  'playlist-read-private',
];
const YOUTUBE_SCOPES = ['https://www.googleapis.com/auth/youtube.readonly'];

/**
 * Lazy-loaded Taste & Culture settings section mounted inside `ConnectedAppsSettings`
 * via `src/features/registry/slots/teamG.ts` (`connectedAppsSections`).
 */
export default function TasteConnectedSection() {
  const user = useAuthStore((s) => s.user);
  const [sources, setSources] = useState<TasteSource[]>([]);
  const [connections, setConnections] = useState<TasteConnectionSummary[]>([]);
  const [oauthReady, setOauthReady] = useState<TasteOAuthReadiness>({
    spotify: false,
    youtube: false,
    apple_music_musickit: false,
  });
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [rssUrl, setRssUrl] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [appleToken, setAppleToken] = useState('');
  const appleFileRef = useRef<HTMLInputElement | null>(null);
  const opmlFileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await tasteApi.listSources();
      setSources(Array.isArray(res?.sources) ? res.sources : []);
      setConnections(Array.isArray(res?.connections) ? res.connections : []);
      if (res?.oauth_configured) setOauthReady(res.oauth_configured);
      setError(null);
    } catch {
      // Soft fallback when edge function is not yet deployed in local dev
      setSources([]);
      setConnections([]);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const connByProvider = (provider: string) =>
    connections.find((c) => c.provider === provider && c.status === 'connected') ?? null;

  const handleConnectOAuth = async (provider: 'spotify' | 'youtube') => {
    setBusyKey(`oauth:${provider}`);
    setError(null);
    try {
      const scopes = provider === 'spotify' ? SPOTIFY_SCOPES : YOUTUBE_SCOPES;
      const started = await tasteApi.startOAuth(provider, scopes);
      window.location.assign(safeRedirectHttps(started.bind_url));
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not start ${provider} sign-in.`);
      setBusyKey(null);
    }
  };

  const handleSync = async (opts: { sourceId?: string; provider?: TasteProvider }) => {
    const key = opts.sourceId ?? `sync:${opts.provider}`;
    setBusyKey(key);
    setError(null);
    try {
      const res = await tasteApi.syncSource(opts);
      toast({
        title: 'Taste source synced',
        description: `${res.synced_count} item${res.synced_count === 1 ? '' : 's'} updated.`,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddRss = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rssUrl.trim()) return;
    setBusyKey('rss');
    setError(null);
    try {
      const res = await tasteApi.addPodcastRss({ feedUrl: rssUrl.trim() });
      setRssUrl('');
      toast({
        title: 'Podcast feed connected',
        description: `${res.feed_title ?? 'Feed'} synced (${res.synced_count ?? 0} episodes).`,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add RSS feed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveYouTubeUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!youtubeUrl.trim()) return;
    setBusyKey('yt-url');
    setError(null);
    try {
      const res = await tasteApi.lookupYouTubeUrl(youtubeUrl.trim());
      setYoutubeUrl('');
      toast({ title: 'Saved YouTube item', description: res.item.title });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save YouTube URL.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAppleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusyKey('apple-file');
    setError(null);
    try {
      const content = await file.text();
      const format = file.name.toLowerCase().endsWith('.xml') ? 'xml' : file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'auto';
      const res = await tasteApi.importAppleMusic({
        content,
        format,
        label: file.name.replace(/\.(xml|csv)$/i, '').slice(0, 100),
      });
      toast({
        title: 'Apple Music imported',
        description: `${res.imported_count ?? 0} tracks parsed from ${res.format?.toUpperCase() ?? 'file'}.`,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import Apple Music file.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveAppleToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appleToken.trim()) return;
    setBusyKey('apple-token');
    setError(null);
    try {
      await tasteApi.importAppleMusic({ musicUserToken: appleToken.trim() });
      setAppleToken('');
      toast({ title: 'Apple Music token saved', description: 'Stored encrypted in your private vault.' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save Apple Music user token.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDisconnectConnection = async (connectionId: string, label: string) => {
    setBusyKey(`disc:${connectionId}`);
    setError(null);
    try {
      await tasteApi.disconnectVaultConnection(connectionId);
      toast({
        title: `${label} disconnected`,
        description: 'OAuth credentials removed from your private vault.',
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not disconnect ${label}.`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleOpmlFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusyKey('opml-file');
    setError(null);
    try {
      const opmlXml = await file.text();
      const res = await tasteApi.addPodcastRss({ opmlXml });
      toast({
        title: 'OPML feeds imported',
        description: `Added ${res.imported_count ?? 0} podcast ${(res.imported_count ?? 0) === 1 ? 'feed' : 'feeds'}${res.skipped_unsafe ? ` (${res.skipped_unsafe} unsafe skipped)` : ''}.`,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import OPML file.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteSource = async (sourceId: string) => {
    setBusyKey(`del:${sourceId}`);
    setError(null);
    try {
      await tasteApi.deleteSource(sourceId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove taste source.');
    } finally {
      setBusyKey(null);
    }
  };

  const spotifyConn = connByProvider('spotify');
  const youtubeConn = connByProvider('youtube');

  return (
    <Section
      number="08"
      name={`Taste & Culture · ${sources.length} ${sources.length === 1 ? 'source' : 'sources'}`}
      title="Music, YouTube & Podcasts"
      desc="Read-only cultural context for your companions. Synced into a quiet taste shelf without flooding Mnemos with individual plays."
    >
      <div className="taste-connected" data-testid="taste-connected-section">
        {error ? (
          <div className="taste-error" role="alert" style={{ marginBottom: 12 }}>
            {error}
          </div>
        ) : null}

        <div className="taste-connected__grid">
          {/* Spotify */}
          <div className="taste-connected__card">
            <div>
              <div className="taste-connected__card-title">
                <Disc3 size={15} aria-hidden="true" />
                <span>Spotify</span>
              </div>
              <p className="taste-connected__card-desc ch-consent">
                Read-only PKCE sync for recently played tracks, top listens, and playlists.
              </p>
            </div>
            <div className="taste-panel__actions">
              {spotifyConn ? (
                <>
                  <button
                    type="button"
                    className="taste-btn taste-btn--subtle"
                    onClick={() => void handleSync({ provider: 'spotify' })}
                    disabled={busyKey !== null}
                  >
                    {busyKey === 'sync:spotify' ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={12} aria-hidden="true" />}
                    <span>Sync now</span>
                  </button>
                  <button
                    type="button"
                    className="taste-btn taste-btn--ghost"
                    onClick={() => void handleDisconnectConnection(spotifyConn.id, 'Spotify')}
                    disabled={busyKey !== null}
                  >
                    Disconnect
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="taste-btn taste-btn--primary"
                  onClick={() => void handleConnectOAuth('spotify')}
                  disabled={busyKey !== null || !oauthReady.spotify}
                  title={!oauthReady.spotify ? 'Configure EXT_OAUTH_SPOTIFY_CLIENT_ID to enable OAuth' : undefined}
                >
                  {oauthReady.spotify ? 'Connect Spotify' : 'Ready (OAuth key needed)'}
                </button>
              )}
            </div>
          </div>

          {/* YouTube */}
          <div className="taste-connected__card">
            <div>
              <div className="taste-connected__card-title">
                <Youtube size={15} aria-hidden="true" />
                <span>YouTube</span>
              </div>
              <p className="taste-connected__card-desc ch-consent">
                Read-only liked videos, playlists, and subscriptions — or save individual YouTube links below.
              </p>
            </div>
            <div className="taste-panel__actions">
              {youtubeConn ? (
                <>
                  <button
                    type="button"
                    className="taste-btn taste-btn--subtle"
                    onClick={() => void handleSync({ provider: 'youtube' })}
                    disabled={busyKey !== null}
                  >
                    {busyKey === 'sync:youtube' ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={12} aria-hidden="true" />}
                    <span>Sync now</span>
                  </button>
                  <button
                    type="button"
                    className="taste-btn taste-btn--ghost"
                    onClick={() => void handleDisconnectConnection(youtubeConn.id, 'YouTube')}
                    disabled={busyKey !== null}
                  >
                    Disconnect
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="taste-btn taste-btn--primary"
                  onClick={() => void handleConnectOAuth('youtube')}
                  disabled={busyKey !== null || !oauthReady.youtube}
                  title={!oauthReady.youtube ? 'Configure EXT_OAUTH_GOOGLE_CLIENT_ID to enable OAuth' : undefined}
                >
                  {oauthReady.youtube ? 'Connect YouTube' : 'Ready (Google key needed)'}
                </button>
              )}
            </div>
          </div>

          {/* Apple Music */}
          <div className="taste-connected__card">
            <div>
              <div className="taste-connected__card-title">
                <Music size={15} aria-hidden="true" />
                <span>Apple Music</span>
              </div>
              <p className="taste-connected__card-desc ch-consent">
                Import a Library XML or CSV playlist immediately with zero keys, or attach a MusicKit token.
              </p>
            </div>
            <div className="taste-panel__actions">
              <button
                type="button"
                className="taste-btn taste-btn--primary"
                onClick={() => appleFileRef.current?.click()}
                disabled={busyKey !== null}
              >
                {busyKey === 'apple-file' ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Upload size={12} aria-hidden="true" />}
                <span>Import XML / CSV</span>
              </button>
              <input
                ref={appleFileRef}
                type="file"
                accept=".xml,.csv,.tsv,.txt,text/xml,text/csv,text/tab-separated-values,application/xml"
                style={{ display: 'none' }}
                onChange={(e) => void handleAppleFile(e)}
              />
            </div>
          </div>
        </div>

        {/* Zero-OAuth Podcast RSS & YouTube URL & Optional MusicKit token forms */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
          <form className="taste-inline-form" onSubmit={(e) => void handleAddRss(e)}>
            <input
              type="url"
              className="taste-input"
              value={rssUrl}
              onChange={(e) => setRssUrl(e.target.value)}
              placeholder="Podcast RSS feed URL (e.g. https://feeds.simplecast.com/...)"
              aria-label="Podcast RSS feed URL"
            />
            <button
              type="submit"
              className="taste-btn taste-btn--subtle"
              disabled={busyKey !== null || !rssUrl.trim()}
            >
              {busyKey === 'rss' ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Podcast size={12} aria-hidden="true" />}
              <span>Add Podcast RSS</span>
            </button>
            <button
              type="button"
              className="taste-btn taste-btn--ghost"
              onClick={() => opmlFileRef.current?.click()}
              disabled={busyKey !== null}
            >
              {busyKey === 'opml-file' ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Upload size={12} aria-hidden="true" />}
              <span>Import OPML</span>
            </button>
            <input
              ref={opmlFileRef}
              type="file"
              accept=".opml,.xml,text/xml,application/xml"
              style={{ display: 'none' }}
              onChange={(e) => void handleOpmlFile(e)}
            />
          </form>

          <form className="taste-inline-form" onSubmit={(e) => void handleSaveYouTubeUrl(e)}>
            <input
              type="url"
              className="taste-input"
              value={youtubeUrl}
              onChange={(e) => setYoutubeUrl(e.target.value)}
              placeholder="Save a public YouTube video URL without OAuth (https://youtube.com/watch?v=...)"
              aria-label="YouTube video URL"
            />
            <button
              type="submit"
              className="taste-btn taste-btn--subtle"
              disabled={busyKey !== null || !youtubeUrl.trim()}
            >
              <span>Save video</span>
            </button>
          </form>

          {oauthReady.apple_music_musickit ? (
            <form className="taste-inline-form" onSubmit={(e) => void handleSaveAppleToken(e)}>
              <input
                type="password"
                className="taste-input"
                value={appleToken}
                onChange={(e) => setAppleToken(e.target.value)}
                placeholder="Apple MusicKit User Token (encrypted in private vault)"
                aria-label="Apple MusicKit User Token"
              />
              <button
                type="submit"
                className="taste-btn taste-btn--subtle"
                disabled={busyKey !== null || !appleToken.trim()}
              >
                <span>Connect MusicKit</span>
              </button>
            </form>
          ) : null}
        </div>

        {/* Active Taste Sources */}
        {!loading && sources.length > 0 ? (
          <div className="taste-connected__sources">
            {sources.map((src) => (
              <div key={src.id} className="taste-connected__source-row">
                <div style={{ minWidth: 0 }}>
                  <div className="taste-connected__source-name">{src.label}</div>
                  <div className="taste-item__meta">
                    <span>{src.provider.replace('_', ' ')}</span>
                    {src.last_synced_at ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>synced {new Date(src.last_synced_at).toLocaleDateString()}</span>
                      </>
                    ) : null}
                  </div>
                </div>
                <div className="taste-panel__actions">
                  {(src.provider === 'podcast_rss' ||
                    (src.provider === 'spotify' && Boolean(src.connection_id || spotifyConn)) ||
                    (src.provider === 'youtube' && Boolean(src.connection_id || youtubeConn)) ||
                    (src.provider === 'apple_music' && Boolean(src.connection_id))) ? (
                    <button
                      type="button"
                      className="taste-btn taste-btn--subtle taste-btn--dense"
                      onClick={() => void handleSync({ sourceId: src.id })}
                      disabled={busyKey !== null}
                    >
                      <RefreshCw size={13} className={busyKey === src.id ? 'animate-spin' : undefined} aria-hidden="true" />
                      <span>Sync</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="taste-btn taste-btn--danger taste-btn--dense taste-btn--icon"
                    onClick={() => void handleDeleteSource(src.id)}
                    disabled={busyKey !== null}
                    aria-label={`Remove ${src.label}`}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </Section>
  );
}

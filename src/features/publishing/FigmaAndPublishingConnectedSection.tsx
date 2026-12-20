import { useCallback, useEffect, useState } from 'react';
import {
  Figma,
  FileCode2,
  Globe,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Rss,
  Trash2,
} from 'lucide-react';
import { Section } from '@/components/settings/Section';
import { useAuthStore } from '@/stores/authStore';
import { toast } from '@/hooks/use-toast';
import { publishingApi } from './api';
import type {
  FigmaConnectionSummary,
  FigmaInspectionResponse,
  PublishingConnectionSummary,
  PublishingDestination,
} from './types';
import './publishing.css';

const FIGMA_SCOPES = [
  'file_content:read',
  'file_comments:read',
  'library_content:read',
];

/**
 * Lazy-loaded Figma Visual Context & Publishing Destinations section mounted
 * inside `ConnectedAppsSettings` via `src/features/registry/slots/teamG.ts`.
 */
export default function FigmaAndPublishingConnectedSection() {
  const user = useAuthStore((s) => s.user);
  const [figmaConn, setFigmaConn] = useState<FigmaConnectionSummary | null>(null);
  const [figmaOAuthReady, setFigmaOAuthReady] = useState(false);
  const [figmaPat, setFigmaPat] = useState('');
  const [figmaUrl, setFigmaUrl] = useState('');
  const [inspection, setInspection] = useState<FigmaInspectionResponse | null>(null);

  const [destinations, setDestinations] = useState<PublishingDestination[]>([]);
  const [connections, setConnections] = useState<PublishingConnectionSummary[]>([]);
  const [xOAuthReady, setXOAuthReady] = useState(false);

  const [ghostUrl, setGhostUrl] = useState('');
  const [ghostKey, setGhostKey] = useState('');
  const [wpUrl, setWpUrl] = useState('');
  const [wpUser, setWpUser] = useState('');
  const [wpPass, setWpPass] = useState('');
  const [substackUrl, setSubstackUrl] = useState('');

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [substackSyncSummary, setSubstackSyncSummary] = useState<{
    feedTitle: string;
    count: number;
    titles: string[];
  } | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const [figRes, pubRes] = await Promise.allSettled([
        publishingApi.figmaStatus(),
        publishingApi.listDestinations(),
      ]);
      if (figRes.status === 'fulfilled') {
        setFigmaConn(figRes.value.connection);
        setFigmaOAuthReady(figRes.value.oauth_configured);
      }
      if (pubRes.status === 'fulfilled') {
        setDestinations(pubRes.value.destinations);
        setConnections(pubRes.value.connections);
        setXOAuthReady(pubRes.value.oauth_configured.x_publishing);
      }
    } catch {
      // Soft fallback when edge functions are initializing
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const xConn = connections.find((c) => c.provider === 'x_publishing' && c.status === 'connected') ?? null;
  const xConnected = Boolean(xConn);

  const handleDisconnectConnection = async (connectionId: string, label: string) => {
    setBusyKey(`disc:${connectionId}`);
    setError(null);
    try {
      await publishingApi.disconnectConnection(connectionId);
      if (label === 'Figma') setInspection(null);
      toast({ title: `${label} disconnected`, description: 'Encrypted credentials removed from your vault.' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not disconnect ${label}.`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSyncSubstackRss = async (dest: PublishingDestination) => {
    if (!dest.site_url) return;
    setBusyKey(`rss:${dest.id}`);
    setError(null);
    try {
      const res = await publishingApi.syncSubstackRss(dest.site_url);
      setSubstackSyncSummary({
        feedTitle: res.feed_title,
        count: res.items.length,
        titles: res.items.slice(0, 3).map((item) => item.title),
      });
      toast({
        title: 'Substack archive synced',
        description: `Read ${res.items.length} published ${res.items.length === 1 ? 'post' : 'posts'} from ${res.feed_title}.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sync Substack RSS feed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleStartOAuth = async (provider: 'figma' | 'x_publishing') => {
    setBusyKey(`oauth:${provider}`);
    setError(null);
    try {
      const started = await publishingApi.startOAuth(
        provider,
        provider === 'figma' ? FIGMA_SCOPES : undefined,
      );
      window.location.assign(started.bind_url);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not start ${provider} sign-in.`);
      setBusyKey(null);
    }
  };

  const handleSaveFigmaPat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!figmaPat.trim()) return;
    setBusyKey('figma-pat');
    setError(null);
    try {
      await publishingApi.saveFigmaPat(figmaPat.trim());
      setFigmaPat('');
      toast({ title: 'Figma connected', description: 'Token encrypted in your private vault.' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save Figma token.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleInspectFigma = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!figmaUrl.trim()) return;
    setBusyKey('figma-inspect');
    setError(null);
    try {
      const res = await publishingApi.figmaInspect(figmaUrl.trim());
      setInspection(res.inspection);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not inspect Figma URL.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleExportFrame = async (nodeId: string) => {
    if (!inspection) return;
    setBusyKey(`export:${nodeId}`);
    setError(null);
    try {
      await publishingApi.figmaExportFrames({
        fileKey: inspection.fileKey,
        fileName: inspection.fileName,
        nodeIds: [nodeId],
        rememberVisually: true,
      });
      toast({
        title: 'Figma frame remembered',
        description: `Exported node ${nodeId} privately to Visual Memory.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export Figma frame PNG.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddGhost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ghostUrl.trim() || !ghostKey.trim()) return;
    setBusyKey('ghost');
    setError(null);
    try {
      await publishingApi.upsertDestination({
        provider: 'ghost',
        label: ghostUrl.trim().replace(/^https?:\/\//i, ''),
        site_url: ghostUrl.trim(),
        ghost_admin_key: ghostKey.trim(),
      });
      setGhostUrl('');
      setGhostKey('');
      toast({ title: 'Ghost site connected', description: 'Admin API key encrypted in vault (draft-only).' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect Ghost site.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddWordPress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wpUrl.trim() || !wpUser.trim() || !wpPass.trim()) return;
    setBusyKey('wordpress');
    setError(null);
    try {
      await publishingApi.upsertDestination({
        provider: 'wordpress',
        label: wpUrl.trim().replace(/^https?:\/\//i, ''),
        site_url: wpUrl.trim(),
        wp_username: wpUser.trim(),
        wp_app_password: wpPass.trim(),
      });
      setWpUrl('');
      setWpUser('');
      setWpPass('');
      toast({ title: 'WordPress connected', description: 'Application Password encrypted in vault (draft-only).' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect WordPress site.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddSubstack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!substackUrl.trim()) return;
    setBusyKey('substack');
    setError(null);
    try {
      await publishingApi.upsertDestination({
        provider: 'substack_kit',
        label: substackUrl.trim().replace(/^https?:\/\//i, ''),
        site_url: substackUrl.trim(),
      });
      setSubstackUrl('');
      toast({ title: 'Substack publication saved', description: 'Ready for Draft Kit export and RSS read-sync.' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save Substack publication.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteDestination = async (id: string) => {
    setBusyKey(`del:${id}`);
    try {
      await publishingApi.deleteDestination(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove destination.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <Section
      number="09"
      name={`Design & Publishing · ${destinations.length + (figmaConn ? 1 : 0)} configured`}
      title="Figma Visual Context & Draft-First Publishing"
      desc="Read Figma frames into Visual Memory and stage drafts for X Threads, Ghost, WordPress, GitHub Blogs, and Substack — always requiring steward approval before anything sends."
    >
      <div className="pub-connected" data-testid="figma-publishing-connected-section">
        {error ? (
          <div className="pub-error" role="alert" style={{ marginBottom: 12 }}>
            {error}
          </div>
        ) : null}

        <div className="pub-connected__stack">
          {/* Figma Card */}
          <div className="pub-connected__card">
            <div className="pub-connected__row">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, fontWeight: 560 }}>
                  <Figma size={14} strokeWidth={1.6} aria-hidden="true" />
                  <span>Figma Visual Context</span>
                  <span className="pub-studio__badge">
                    {figmaConn ? 'Connected' : 'Read-only'}
                  </span>
                </div>
                <div className="pub-studio__meta" style={{ marginTop: 4 }}>
                  Reads frame hierarchy &amp; comments inside untrusted boundaries and exports node PNGs to Visual Memory.
                </div>
              </div>

              <div className="pub-tweet-card__tools">
                {figmaConn ? (
                  <button
                    type="button"
                    className="pub-btn pub-btn--ghost"
                    onClick={() => void handleDisconnectConnection(figmaConn.id, 'Figma')}
                    disabled={busyKey !== null}
                  >
                    {busyKey === `disc:${figmaConn.id}` ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
                    <span>Disconnect</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="pub-btn pub-btn--primary"
                    onClick={() => void handleStartOAuth('figma')}
                    disabled={busyKey !== null || !figmaOAuthReady}
                    title={!figmaOAuthReady ? 'Configure EXT_OAUTH_FIGMA_CLIENT_ID or paste a Personal Access Token below' : undefined}
                  >
                    {figmaOAuthReady ? 'Connect Figma OAuth' : 'OAuth ready (or use PAT)'}
                  </button>
                )}
              </div>
            </div>

            {!figmaConn ? (
              <form onSubmit={(e) => void handleSaveFigmaPat(e)} className="pub-studio__bar">
                <input
                  type="password"
                  className="pub-studio__input"
                  style={{ flex: '1 1 220px' }}
                  value={figmaPat}
                  onChange={(e) => setFigmaPat(e.target.value)}
                  placeholder="Or paste a read-only Figma Personal Access Token (stored AES-GCM encrypted)"
                  aria-label="Figma Personal Access Token"
                />
                <button
                  type="submit"
                  className="pub-btn pub-btn--subtle"
                  disabled={busyKey !== null || !figmaPat.trim()}
                >
                  {busyKey === 'figma-pat' ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
                  <span>Save token</span>
                </button>
              </form>
            ) : (
              <form onSubmit={(e) => void handleInspectFigma(e)} className="pub-studio__bar">
                <input
                  type="url"
                  className="pub-studio__input"
                  style={{ flex: '1 1 240px' }}
                  value={figmaUrl}
                  onChange={(e) => setFigmaUrl(e.target.value)}
                  placeholder="Paste a Figma frame URL (https://www.figma.com/design/...?node-id=1-2)"
                  aria-label="Figma file or frame URL"
                />
                <button
                  type="submit"
                  className="pub-btn pub-btn--subtle"
                  disabled={busyKey !== null || !figmaUrl.trim()}
                >
                  {busyKey === 'figma-inspect' ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
                  <span>Inspect frame</span>
                </button>
              </form>
            )}

            {inspection ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="pub-studio__meta">
                  {inspection.fileName} · {inspection.frames.length} layers · {inspection.comments.length} comments
                  {inspection.taintRecorded ? ' · 24h untrusted-input guard active' : ''}
                </div>
                <div className="pub-connected__frames">
                  {inspection.frames.slice(0, 8).map((frame) => (
                    <div key={frame.id} className="pub-connected__frame-item">
                      <span>
                        <strong>{frame.name}</strong>{' '}
                        <span className="pub-studio__meta">
                          [{frame.type} · {frame.id}]
                        </span>
                      </span>
                      <button
                        type="button"
                        className="pub-btn pub-btn--subtle"
                        onClick={() => void handleExportFrame(frame.id)}
                        disabled={busyKey !== null}
                      >
                        {busyKey === `export:${frame.id}` ? (
                          <Loader2 size={11} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <ImageIcon size={11} aria-hidden="true" />
                        )}
                        <span>Remember PNG</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* X Threads & Publishing Destinations Card */}
          <div className="pub-connected__card">
            <div className="pub-connected__row">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, fontWeight: 560 }}>
                  <MessageSquare size={14} strokeWidth={1.6} aria-hidden="true" />
                  <span>X (Threads)</span>
                  <span className="pub-studio__badge">{xConnected ? 'Connected' : 'Draft-first'}</span>
                </div>
                <div className="pub-studio__meta" style={{ marginTop: 4 }}>
                  Sequential reply-chained threads with 280-char validation and partial-failure recovery.
                </div>
              </div>
              <div className="pub-tweet-card__tools">
                {xConn ? (
                  <button
                    type="button"
                    className="pub-btn pub-btn--ghost"
                    onClick={() => void handleDisconnectConnection(xConn.id, 'X')}
                    disabled={busyKey !== null}
                  >
                    {busyKey === `disc:${xConn.id}` ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
                    <span>Disconnect</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  className="pub-btn pub-btn--primary"
                  onClick={() => void handleStartOAuth('x_publishing')}
                  disabled={busyKey !== null || !xOAuthReady}
                  title={!xOAuthReady ? 'Configure EXT_OAUTH_X_CLIENT_ID to enable X OAuth' : undefined}
                >
                  {xConnected ? 'Reconnect X' : xOAuthReady ? 'Connect X' : 'Ready (X OAuth key needed)'}
                </button>
              </div>
            </div>

            {/* Ghost Draft Destination */}
            <form onSubmit={(e) => void handleAddGhost(e)} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 540 }}>
                <Globe size={13} aria-hidden="true" />
                <span>Ghost (Draft-Only Admin API)</span>
              </div>
              <div className="pub-studio__grid-2">
                <input
                  type="url"
                  className="pub-studio__input"
                  value={ghostUrl}
                  onChange={(e) => setGhostUrl(e.target.value)}
                  placeholder="https://journal.example.com"
                  aria-label="Ghost site URL"
                />
                <input
                  type="password"
                  className="pub-studio__input"
                  value={ghostKey}
                  onChange={(e) => setGhostKey(e.target.value)}
                  placeholder="Admin API Key (id:hex_secret)"
                  aria-label="Ghost Admin API Key"
                />
              </div>
              <div>
                <button
                  type="submit"
                  className="pub-btn pub-btn--subtle"
                  disabled={busyKey !== null || !ghostUrl.trim() || !ghostKey.trim()}
                >
                  {busyKey === 'ghost' ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
                  <span>Add Ghost site</span>
                </button>
              </div>
            </form>

            {/* WordPress Draft Destination */}
            <form onSubmit={(e) => void handleAddWordPress(e)} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 540 }}>
                <FileCode2 size={13} aria-hidden="true" />
                <span>WordPress (Draft-Only Application Password)</span>
              </div>
              <div className="pub-studio__grid-2">
                <input
                  type="url"
                  className="pub-studio__input"
                  value={wpUrl}
                  onChange={(e) => setWpUrl(e.target.value)}
                  placeholder="https://blog.example.com"
                  aria-label="WordPress site URL"
                />
                <input
                  type="text"
                  className="pub-studio__input"
                  value={wpUser}
                  onChange={(e) => setWpUser(e.target.value)}
                  placeholder="WordPress username"
                  aria-label="WordPress username"
                />
                <input
                  type="password"
                  className="pub-studio__input"
                  value={wpPass}
                  onChange={(e) => setWpPass(e.target.value)}
                  placeholder="Application Password"
                  aria-label="WordPress Application Password"
                />
              </div>
              <div>
                <button
                  type="submit"
                  className="pub-btn pub-btn--subtle"
                  disabled={busyKey !== null || !wpUrl.trim() || !wpUser.trim() || !wpPass.trim()}
                >
                  {busyKey === 'wordpress' ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
                  <span>Add WordPress site</span>
                </button>
              </div>
            </form>

            {/* Substack Publication RSS */}
            <form onSubmit={(e) => void handleAddSubstack(e)} className="pub-studio__bar">
              <input
                type="url"
                className="pub-studio__input"
                style={{ flex: '1 1 220px' }}
                value={substackUrl}
                onChange={(e) => setSubstackUrl(e.target.value)}
                placeholder="Substack publication URL (https://yourpub.substack.com) for Draft Kit & RSS sync"
                aria-label="Substack publication URL"
              />
              <button
                type="submit"
                className="pub-btn pub-btn--subtle"
                disabled={busyKey !== null || !substackUrl.trim()}
              >
                <Rss size={12} aria-hidden="true" />
                <span>Save Substack</span>
              </button>
            </form>

            {destinations.length > 0 ? (
              <div className="pub-connected__frames" style={{ marginTop: 4 }}>
                {destinations.map((dest) => (
                  <div key={dest.id} className="pub-connected__frame-item">
                    <div>
                      <strong>{dest.label}</strong>{' '}
                      <span className="pub-studio__meta">
                        · {dest.provider.replace('_', ' ')}
                        {dest.site_url ? ` · ${dest.site_url}` : ''}
                      </span>
                    </div>
                    <div className="pub-tweet-card__tools">
                      {dest.provider === 'substack_kit' && dest.site_url ? (
                        <button
                          type="button"
                          className="pub-btn pub-btn--subtle"
                          onClick={() => void handleSyncSubstackRss(dest)}
                          disabled={busyKey !== null}
                        >
                          {busyKey === `rss:${dest.id}` ? (
                            <Loader2 size={11} className="animate-spin" aria-hidden="true" />
                          ) : (
                            <Rss size={11} aria-hidden="true" />
                          )}
                          <span>Sync RSS</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="pub-btn pub-btn--ghost pub-btn--icon"
                        onClick={() => void handleDeleteDestination(dest.id)}
                        disabled={busyKey !== null}
                        aria-label={`Remove ${dest.label}`}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {substackSyncSummary ? (
              <div className="pub-notice" role="status">
                <strong>{substackSyncSummary.feedTitle}</strong> · {substackSyncSummary.count} published{' '}
                {substackSyncSummary.count === 1 ? 'post' : 'posts'} read via RSS
                {substackSyncSummary.titles.length > 0
                  ? `: ${substackSyncSummary.titles.join(' · ')}`
                  : '.'}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </Section>
  );
}

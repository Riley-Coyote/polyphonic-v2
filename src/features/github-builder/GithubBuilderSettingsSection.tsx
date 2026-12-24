import { useCallback, useEffect, useState } from 'react';
import { Section } from '@/components/settings/Section';
import { ConfirmDialog } from '@/components/settings/FormControls';
import { toast } from '@/hooks/use-toast';
import { relativeTime } from '@/lib/connector';
import { safeRedirectHttps } from '@/lib/safeUrl';
import {
  connectGithubBuilderPat,
  disconnectGithubBuilder,
  getGithubBuilderStatus,
  startGithubBuilderOAuth,
  type GithubBuilderConnectionSummary,
  type GithubBuilderScopeTier,
} from './api';
import './github-builder.css';

export default function GithubBuilderSettingsSection() {
  const [loading, setLoading] = useState(true);
  const [oauthConfigured, setOauthConfigured] = useState(false);
  const [connection, setConnection] = useState<GithubBuilderConnectionSummary | null>(null);
  const [scopeTier, setScopeTier] = useState<GithubBuilderScopeTier>('public_repo');
  const [showPatForm, setShowPatForm] = useState(false);
  const [patValue, setPatValue] = useState('');
  const [busy, setBusy] = useState<'oauth' | 'pat' | 'disconnect' | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getGithubBuilderStatus();
      setOauthConfigured(res.oauthConfigured);
      setConnection(res.connection);
      if (res.scopeTier) setScopeTier(res.scopeTier);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load GitHub Builder status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.location.hash) return;
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const extConnected = params.get('ext_connected');
    const extError = params.get('ext_error');
    if (extConnected === 'github_builder') {
      toast({
        title: 'GitHub Builder connected',
        description: 'Encrypted OAuth token stored. Issues and PR reviews stay draft-only.',
      });
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    } else if (extError && !extConnected) {
      setError(`GitHub Builder OAuth could not complete (${extError.replace(/_/g, ' ')}).`);
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }
  }, []);

  const handleOAuthConnect = async () => {
    setBusy('oauth');
    setError(null);
    try {
      const started = await startGithubBuilderOAuth(scopeTier, connection?.id ?? null);
      window.location.assign(safeRedirectHttps(started.bindUrl));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not start GitHub Builder OAuth.';
      setError(msg);
      toast({ title: 'GitHub Builder', description: msg, variant: 'destructive' });
      setBusy(null);
    }
  };

  const handlePatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = patValue.trim();
    if (!trimmed) return;
    setBusy('pat');
    setError(null);
    try {
      const saved = await connectGithubBuilderPat(trimmed, scopeTier);
      setConnection(saved);
      setPatValue('');
      setShowPatForm(false);
      toast({
        title: 'GitHub Builder connected',
        description: saved.account_handle
          ? `Connected as @${saved.account_handle}. Issues and PR reviews stay draft-only.`
          : 'Encrypted token stored. Issues and PR reviews stay draft-only.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save GitHub token.';
      setError(msg);
    } finally {
      setBusy(null);
    }
  };

  const handleDisconnect = async () => {
    setConfirmDisconnect(false);
    setBusy('disconnect');
    setError(null);
    try {
      await disconnectGithubBuilder();
      setConnection(null);
      toast({
        title: 'GitHub Builder disconnected',
        description: 'Encrypted credentials cleared. Your public GitHub profile badge is unchanged.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not disconnect GitHub Builder.';
      setError(msg);
    } finally {
      setBusy(null);
    }
  };

  const connected = connection && connection.status === 'connected';
  const activeTier: GithubBuilderScopeTier = connection?.granted_scopes?.includes('repo')
    ? 'repo'
    : 'public_repo';

  return (
    <Section
      number="10"
      name="GitHub Builder"
      title="Deeper GitHub presence"
      desc="Let companions inspect repositories, file trees, pull requests, diffs (64 KiB cap), and releases — and prepare draft issues or PR review comments for your approval. Separate from your public profile GitHub identity badge."
    >
      <div className="ghb-card">
        {loading ? (
          <div className="ghb-meta">Checking GitHub Builder connection…</div>
        ) : connected ? (
          <>
            <div className="ghb-row">
              <div className="ghb-identity">
                <div className="ghb-handle">
                  {connection.account_handle ? `@${connection.account_handle}` : connection.label}
                </div>
                <div className="ghb-meta">
                  Connected {relativeTime(connection.created_at)} · Encrypted in isolated vault
                </div>
                <div className="ghb-badges">
                  <span className="ghb-pill">
                    {activeTier === 'repo' ? 'scope: repo (public + private)' : 'scope: public_repo'}
                  </span>
                  <span className="ghb-pill">draft-only writes</span>
                  <span className="ghb-pill">64 KiB read cap</span>
                </div>
              </div>
              <div className="ghb-actions">
                {oauthConfigured ? (
                  <button
                    type="button"
                    className="ghb-btn ghb-btn--dense"
                    onClick={() => void handleOAuthConnect()}
                    disabled={busy !== null}
                  >
                    {busy === 'oauth'
                      ? 'Redirecting…'
                      : scopeTier !== activeTier
                        ? `Switch to ${scopeTier}`
                        : 'Reconnect OAuth'}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="ghb-btn ghb-btn--dense"
                  onClick={() => setShowPatForm((v) => !v)}
                  disabled={busy !== null}
                >
                  {showPatForm ? 'Close' : 'Update token'}
                </button>
                <button
                  type="button"
                  className="ghb-btn ghb-btn--dense ghb-btn--danger"
                  onClick={() => setConfirmDisconnect(true)}
                  disabled={busy !== null}
                >
                  {busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}
                </button>
              </div>
            </div>
            {(oauthConfigured || showPatForm) ? (
              <div className="ghb-tier-group" role="group" aria-label="GitHub Builder scope tier">
                <button
                  type="button"
                  className="ghb-tier-option"
                  aria-pressed={scopeTier === 'public_repo'}
                  onClick={() => setScopeTier('public_repo')}
                >
                  <span className="ghb-tier-title">Public repositories</span>
                  <span className="ghb-tier-desc ch-consent">
                    Default (<code className="ghb-inline-code">public_repo</code>). Read public code, PRs, releases, and draft issues or review comments.
                  </span>
                </button>
                <button
                  type="button"
                  className="ghb-tier-option"
                  aria-pressed={scopeTier === 'repo'}
                  onClick={() => setScopeTier('repo')}
                >
                  <span className="ghb-tier-title">Include private repositories</span>
                  <span className="ghb-tier-desc ch-consent">
                    Opt-in (<code className="ghb-inline-code">repo</code>). Adds private repo reading and PR diff review. Public Works hydration stays public-only.
                  </span>
                </button>
              </div>
            ) : null}
            <p className="ghb-note ch-consent">
              Companions can never auto-post issues, approve PRs, or merge code. Every write creates a
              version-locked approval card first, and every GitHub read wraps untrusted repo content with a 24h taint hold.
            </p>
          </>
        ) : (
          <>
            <div className="ghb-tier-group" role="group" aria-label="GitHub Builder scope tier">
              <button
                type="button"
                className="ghb-tier-option"
                aria-pressed={scopeTier === 'public_repo'}
                onClick={() => setScopeTier('public_repo')}
              >
                <span className="ghb-tier-title">Public repositories</span>
                <span className="ghb-tier-desc ch-consent">
                  Default (<code className="ghb-inline-code">public_repo</code>). Read public code, PRs, releases, and draft issues or review comments.
                </span>
              </button>
              <button
                type="button"
                className="ghb-tier-option"
                aria-pressed={scopeTier === 'repo'}
                onClick={() => setScopeTier('repo')}
              >
                <span className="ghb-tier-title">Include private repositories</span>
                <span className="ghb-tier-desc ch-consent">
                  Opt-in (<code className="ghb-inline-code">repo</code>). Adds private repo reading and PR diff review. Public Works hydration still stays public-only.
                </span>
              </button>
            </div>

            <div className="ghb-actions">
              {oauthConfigured ? (
                <button
                  type="button"
                  className="ghb-btn ghb-btn--primary"
                  onClick={() => void handleOAuthConnect()}
                  disabled={busy !== null}
                >
                  {busy === 'oauth' ? 'Redirecting…' : 'Connect GitHub Builder'}
                </button>
              ) : null}
              <button
                type="button"
                className="ghb-btn"
                onClick={() => setShowPatForm((v) => !v)}
                disabled={busy !== null}
              >
                {showPatForm
                  ? 'Cancel token entry'
                  : oauthConfigured
                    ? 'Use personal access token'
                    : 'Connect with GitHub token'}
              </button>
            </div>
            <p className="ghb-note ch-consent">
              Stored in Polyphonic’s encrypted external vault (<code className="ghb-inline-code">github_builder</code>). Does not modify your
              public profile GitHub badge.
            </p>
          </>
        )}

        {showPatForm ? (
          <form className="ghb-pat-form" onSubmit={(e) => void handlePatSubmit(e)}>
            <label htmlFor="ghb-pat-input" className="ghb-meta">
              GitHub personal access token (fine-grained or classic)
            </label>
            <div className="ghb-pat-row">
              <input
                id="ghb-pat-input"
                type="password"
                className="ghb-input"
                autoComplete="off"
                spellCheck={false}
                placeholder="github_pat_… or ghp_…"
                value={patValue}
                onChange={(e) => setPatValue(e.target.value)}
                disabled={busy !== null}
              />
              <button
                type="submit"
                className="ghb-btn ghb-btn--primary"
                disabled={busy !== null || patValue.trim().length < 16}
              >
                {busy === 'pat' ? 'Verifying…' : 'Verify & save'}
              </button>
            </div>
          </form>
        ) : null}

        {error ? (
          <p className="ghb-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      {confirmDisconnect ? (
        <ConfirmDialog
          title="Disconnect GitHub Builder?"
          message="Your encrypted GitHub Builder token will be cleared immediately. Your public profile GitHub identity badge stays untouched."
          confirmLabel="Disconnect"
          onConfirm={() => void handleDisconnect()}
          onCancel={() => setConfirmDisconnect(false)}
        />
      ) : null}
    </Section>
  );
}

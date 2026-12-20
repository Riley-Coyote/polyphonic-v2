import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Section } from '@/components/settings/Section';
import { CodeBlock } from '@/components/settings/CodeBlock';
import { toast } from '@/hooks/use-toast';
import { useAuthStore } from '@/stores/authStore';
import { loadCompanions, relativeTime, type ConnectorCompanion } from '@/lib/connector';
import {
  createCaptureToken,
  listCaptureTokens,
  listRecentCaptures,
  revokeCaptureToken,
  type PersonalCaptureTokenSummary,
  type QuickCaptureItemSummary,
} from './api';
import { QUICK_CAPTURE_ENDPOINT } from './cursorDeeplink';
import './portability.css';

export default function CaptureTokensSettingsSection() {
  const user = useAuthStore((s) => s.user);
  const [loading, setLoading] = useState(true);
  const [tokens, setTokens] = useState<PersonalCaptureTokenSummary[]>([]);
  const [recentCaptures, setRecentCaptures] = useState<QuickCaptureItemSummary[]>([]);
  const [showRecent, setShowRecent] = useState(false);
  const [companions, setCompanions] = useState<ConnectorCompanion[]>([{ id: 'luca', name: 'Luca' }]);
  const [endpointUrl, setEndpointUrl] = useState(QUICK_CAPTURE_ENDPOINT);

  const [label, setLabel] = useState('iPhone Action Button');
  const [agentId, setAgentId] = useState('luca');
  const [allowQuickAsk, setAllowQuickAsk] = useState(false);
  const [expiresInDays, setExpiresInDays] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revealedToken, setRevealedToken] = useState<{ raw: string; label: string } | null>(null);
  const [copiedReveal, setCopiedReveal] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const [tokRes, compRes, capRes] = await Promise.allSettled([
      listCaptureTokens(),
      loadCompanions(user.id),
      listRecentCaptures(10),
    ]);
    if (tokRes.status === 'fulfilled') {
      setTokens(tokRes.value.tokens);
      if (tokRes.value.quickCaptureUrl) setEndpointUrl(tokRes.value.quickCaptureUrl);
    } else {
      setError(
        tokRes.reason instanceof Error ? tokRes.reason.message : 'Could not load capture keys.',
      );
    }
    if (compRes.status === 'fulfilled' && compRes.value.length > 0) {
      setCompanions(compRes.value);
    }
    if (capRes.status === 'fulfilled') {
      setRecentCaptures(capRes.value);
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const days = expiresInDays ? Number(expiresInDays) : null;
      const created = await createCaptureToken({
        label: label.trim() || 'iPhone Action Button',
        agentId,
        allowQuickAsk,
        expiresInDays: days,
      });
      setRevealedToken({ raw: created.token, label: created.record.label });
      setCopiedReveal(false);
      setTokens((prev) => [created.record, ...prev]);
      if (created.quickCaptureUrl) setEndpointUrl(created.quickCaptureUrl);
      toast({
        title: 'Capture key created',
        description: 'Copy it now — Polyphonic stores only its SHA-256 hash and cannot show it again.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create capture key.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (tokenId: string, tokenLabel: string) => {
    setRevokingId(tokenId);
    setError(null);
    try {
      const updated = await revokeCaptureToken(tokenId);
      setTokens((prev) => prev.map((t) => (t.id === tokenId ? updated : t)));
      toast({ title: 'Capture key revoked', description: `"${tokenLabel}" can no longer capture.` });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke capture key.');
    } finally {
      setRevokingId(null);
    }
  };

  const copyRevealed = async () => {
    if (!revealedToken) return;
    try {
      await navigator.clipboard.writeText(revealedToken.raw);
      setCopiedReveal(true);
      setTimeout(() => setCopiedReveal(false), 1800);
    } catch {
      toast({ title: 'Copy failed', description: 'Select and copy the key manually.', variant: 'destructive' });
    }
  };

  const activeTokens = tokens.filter((t) => !t.revoked_at);
  const revokedTokens = tokens.filter((t) => Boolean(t.revoked_at));

  return (
    <Section
      number="11"
      name={`Apple Shortcuts · ${activeTokens.length} active`}
      title="Lock-Screen Quick Capture keys"
      desc={
        <>
          Create narrow, revocable <code>pc_cap_…</code> keys for your iPhone Action Button, Lock
          Screen, or Apple Shortcuts. Keys can only capture notes, links, photos, or voice memos
          (60/hour) — zero access to settings, billing, deletion, or external writes.{' '}
          <Link to="/connect" className="connected-link">
            Shortcut recipe
          </Link>
        </>
      }
    >
      <div className="cap-card">
        <div>
          <div className="cap-label" style={{ marginBottom: 6 }}>
            Quick Capture endpoint
          </div>
          <div className="poly-sec-code">
            <CodeBlock code={endpointUrl} prompt="" />
          </div>
        </div>

        <form className="cap-form" onSubmit={(e) => void handleCreate(e)}>
          <div className="cap-field">
            <label htmlFor="cap-label-input" className="cap-label">
              Key label
            </label>
            <input
              id="cap-label-input"
              type="text"
              className="cap-input"
              maxLength={120}
              placeholder="iPhone Action Button"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              disabled={creating}
            />
          </div>

          <div className="cap-field">
            <label htmlFor="cap-agent-select" className="cap-label">
              Companion
            </label>
            <select
              id="cap-agent-select"
              className="cap-select"
              value={agentId}
              onChange={(e) => setAgentId(e.target.value)}
              disabled={creating}
            >
              {companions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="cap-field">
            <label htmlFor="cap-expiry-select" className="cap-label">
              Expiry
            </label>
            <select
              id="cap-expiry-select"
              className="cap-select"
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(e.target.value)}
              disabled={creating}
            >
              <option value="">Never</option>
              <option value="30">30 days</option>
              <option value="90">90 days</option>
              <option value="365">1 year</option>
            </select>
          </div>

          <div className="cap-toggle-row" style={{ gridColumn: '1 / -1' }}>
            <label className="cap-checkbox-label ch-consent">
              <input
                type="checkbox"
                checked={allowQuickAsk}
                onChange={(e) => setAllowQuickAsk(e.target.checked)}
                disabled={creating}
              />
              <span>Allow spoken Quick Ask replies (uses your OpenRouter key, ≤ 3 sentences)</span>
            </label>
            <button type="submit" className="cap-btn cap-btn--primary" disabled={creating}>
              {creating ? 'Creating…' : 'Create capture key'}
            </button>
          </div>
        </form>

        {revealedToken ? (
          <div className="cap-reveal" role="status" aria-live="polite">
            <div className="cap-reveal-head">
              <span>One-time key for “{revealedToken.label}” — copy now</span>
              <div className="cap-reveal-actions">
                <button type="button" className="cap-btn cap-btn--primary cap-btn--dense" onClick={() => void copyRevealed()}>
                  {copiedReveal ? 'Copied' : 'Copy key'}
                </button>
                <button
                  type="button"
                  className="cap-btn cap-btn--dense"
                  onClick={() => setRevealedToken(null)}
                >
                  Dismiss
                </button>
              </div>
            </div>
            <div className="cap-reveal-token">{revealedToken.raw}</div>
            <div className="cap-row-meta ch-consent">
              Paste into your Apple Shortcut’s <code>Authorization</code> header as{' '}
              <code>Bearer {revealedToken.raw.slice(0, 14)}…</code>. This value is not stored and will not be shown again.
            </div>
          </div>
        ) : null}

        {error ? (
          <p className="cap-error" role="alert">
            {error}
          </p>
        ) : null}

        {loading ? (
          <div className="cap-row-meta">Loading capture keys…</div>
        ) : activeTokens.length === 0 ? (
          <div className="cap-row-meta">
            No active capture keys yet. Create one above for your iPhone Action Button or Share Sheet.
          </div>
        ) : (
          <div className="cap-list">
            {activeTokens.map((tok) => {
              const compName = companions.find((c) => c.id === tok.agent_id)?.name ?? tok.agent_id;
              return (
                <div className="cap-row" key={tok.id}>
                  <div className="cap-row-main">
                    <div className="cap-row-title">
                      <span>{tok.label}</span>
                      <span className="cap-prefix">{tok.token_prefix}…</span>
                      <span className="cap-badge">{compName}</span>
                      {tok.allow_quick_ask ? <span className="cap-badge">quick ask</span> : null}
                    </div>
                    <div className="cap-row-meta">
                      Used {tok.usage_count ?? 0} {(tok.usage_count ?? 0) === 1 ? 'time' : 'times'}
                      {tok.last_used_at ? ` · last used ${relativeTime(tok.last_used_at)}` : ' · unused'}
                      {tok.expires_at ? ` · expires ${new Date(tok.expires_at).toLocaleDateString()}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="cap-btn cap-btn--dense cap-btn--danger"
                    onClick={() => void handleRevoke(tok.id, tok.label)}
                    disabled={revokingId === tok.id}
                  >
                    {revokingId === tok.id ? 'Revoking…' : 'Revoke'}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {revokedTokens.length > 0 ? (
          <div className="cap-row-meta">
            {revokedTokens.length} revoked {revokedTokens.length === 1 ? 'key' : 'keys'} hidden from active use.
          </div>
        ) : null}

        {recentCaptures.length > 0 ? (
          <div className="cap-recent">
            <div className="cap-toggle-row">
              <span className="cap-label">Recent lock-screen captures ({recentCaptures.length})</span>
              <button
                type="button"
                className="cap-btn cap-btn--dense"
                onClick={() => setShowRecent((v) => !v)}
              >
                {showRecent ? 'Hide' : 'Show'}
              </button>
            </div>
            {showRecent ? (
              recentCaptures.map((item) => (
                <div className="cap-recent-item" key={item.id}>
                  <div className="cap-row-title">
                    <span className="cap-badge">{item.mode}</span>
                    <span className="cap-badge">{item.agent_id}</span>
                    {item.local_sync_status === 'pending_mac' ? (
                      <span className="cap-badge">pending Mac sync</span>
                    ) : null}
                    {item.attachment_id ? <span className="cap-badge">media</span> : null}
                    <span className="cap-row-meta">{relativeTime(item.created_at)}</span>
                  </div>
                  <div className="cap-recent-text">
                    {item.text_body || item.source_url || '(Media capture)'}
                  </div>
                </div>
              ))
            ) : null}
          </div>
        ) : null}
      </div>
    </Section>
  );
}

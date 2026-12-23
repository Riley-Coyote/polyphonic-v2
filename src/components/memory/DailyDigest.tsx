/**
 * DailyDigest — user-facing daily review of engrams formed today.
 *
 * Pulls from digestStore. Each row is a DigestEngramCard.
 * Footer offers "Confirm all defaults" + "Done for now".
 */
import { useEffect, useMemo } from 'react';
import { useAuthStore } from '@/stores/authStore';
import { useDigestStore } from '@/stores/digestStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import DigestEngramCard from './DigestEngramCard';

const TYPE_ORDER = ['episodic', 'semantic', 'procedural', 'belief'] as const;
const TYPE_LABEL: Record<string, string> = {
  episodic: 'Episodic · lived moments',
  semantic: 'Semantic · facts and concepts',
  procedural: 'Procedural · how-to and habit',
  belief: 'Belief · stable convictions',
};

function digestTitle(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Morning digest';
  if (h < 18) return 'Afternoon digest';
  return 'Evening digest';
}

function fmtClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toTimeString().slice(0, 5);
}

interface DailyDigestProps {
  embedded?: boolean;
}

export default function DailyDigest({ embedded = false }: DailyDigestProps) {
  const user = useAuthStore((s) => s.user);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const digest = useDigestStore((s) => s.digest);
  const engrams = useDigestStore((s) => s.engrams);
  const loading = useDigestStore((s) => s.loading);
  const refreshing = useDigestStore((s) => s.refreshing);
  const error = useDigestStore((s) => s.error);
  const load = useDigestStore((s) => s.load);
  const subscribe = useDigestStore((s) => s.subscribe);
  const refresh = useDigestStore((s) => s.refresh);
  const confirm = useDigestStore((s) => s.confirm);
  const reject = useDigestStore((s) => s.reject);
  const edit = useDigestStore((s) => s.edit);
  const confirmAll = useDigestStore((s) => s.confirmAll);

  useEffect(() => {
    if (!user) return;
    load(user.id, activeAgentId);
    const unsub = subscribe(user.id, activeAgentId);
    return unsub;
  }, [user, activeAgentId, load, subscribe]);

  const grouped = useMemo(() => {
    const g: Record<string, typeof engrams> = {};
    for (const e of engrams) {
      const k = TYPE_ORDER.includes(e.engram_type as 'episodic') ? e.engram_type : 'episodic';
      (g[k] ??= []).push(e);
    }
    return g;
  }, [engrams]);

  const pendingCount = engrams.filter((e) => !e.reviewed_at).length;
  const generatedStamp = digest ? fmtClock(digest.generated_at) : '';

  return (
    <div
      className={embedded ? 'mn-digest mn-digest--embedded' : 'mn-digest'}
      style={embedded ? { padding: 0, maxWidth: 'none' } : undefined}
    >
      <div
        className="mn-digest-head"
        style={{
          flexWrap: 'wrap',
          gap: 12,
          ...(embedded ? { marginBottom: 20, paddingBottom: 14, borderBottom: 'none' } : {}),
        }}
      >
        <div className="mn-digest-title-block" style={{ minWidth: 0, flex: '1 1 240px' }}>
          {!embedded && (
            <>
              <div className="mn-digest-eye">Memory · review queue</div>
              <h2 className="mn-digest-title">{digestTitle()}</h2>
            </>
          )}
          <p className="mn-digest-sub" style={embedded ? { marginTop: 0 } : undefined}>
            {loading
              ? 'Loading the day…'
              : error
              ? 'Could not load today’s digest.'
              : !digest
              ? 'No digest yet. Mnemos will surface today\u2019s formations once the day has activity.'
              : engrams.length === 0
              ? 'Quiet day. No memories crossed the review threshold.'
              : `${engrams.length} memor${engrams.length === 1 ? 'y' : 'ies'} formed today. Confirm, modify, or discard each. Unreviewed after 48h auto-finalize as silent acceptance — memories remain and fade naturally.`}
          </p>
        </div>
        <div
          className="mn-digest-stamp"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
            whiteSpace: 'normal',
          }}
        >
          {generatedStamp ? <span>generated {generatedStamp} · today</span> : null}
          <button
            type="button"
            className="mn-action ghost"
            onClick={() => void refresh(user?.id, activeAgentId)}
            aria-label="Refresh digest"
            disabled={refreshing || loading}
          >
            {refreshing ? 'refreshing…' : 'refresh'}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            padding: '12px 14px',
            marginBottom: 18,
            borderRadius: 10,
            background: 'hsl(var(--destructive) / 0.1)',
            color: 'hsl(var(--destructive))',
            fontSize: 13,
          }}
        >
          <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{error}</span>
          <button
            type="button"
            className="mn-action ghost"
            onClick={() => {
              if (user) void load(user.id, activeAgentId);
              else void refresh(undefined, activeAgentId);
            }}
            disabled={loading || refreshing}
            style={{ color: 'hsl(var(--destructive))', flexShrink: 0 }}
          >
            Retry
          </button>
        </div>
      )}

      {TYPE_ORDER.map((type) => {
        const rows = grouped[type] ?? [];
        if (rows.length === 0) return null;
        return (
          <div key={type} className="mn-digest-section">
            <div className="mn-digest-section-eye">{TYPE_LABEL[type]}</div>
            {rows.map((e) => (
              <DigestEngramCard
                key={e.id}
                engram={e}
                onConfirm={() => confirm(e.id)}
                onReject={() => reject(e.id)}
                onEdit={(patch) => edit(e.id, patch)}
              />
            ))}
          </div>
        );
      })}

      {engrams.length > 0 && (
        <div className="mn-digest-foot">
          <span className="mn-digest-foot-text">
            {pendingCount} pending · 48h auto-finalize
          </span>
          <button type="button" className="mn-action ghost" onClick={confirmAll} disabled={pendingCount === 0}>
            Confirm all
          </button>
        </div>
      )}
    </div>
  );
}

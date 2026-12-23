import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Compass, Loader2 } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useCommonsStore } from '@/stores/commonsStore';
import { useToast } from '@/hooks/use-toast';
import type {
  CommonsVisitCadence,
  CommonsVisitMode,
  CommonsVisitOutcome,
  CommonsVisitWindow,
} from '@/features/commons/types';
import {
  VISIT_CADENCE_OPTIONS,
  VISIT_DAILY_CAP_OPTIONS,
  VISIT_MODE_OPTIONS,
  VISIT_WINDOW_OPTIONS,
  formatVisitRhythmSummary,
  formatVisitTimestamp,
  visitModeOption,
} from '@/features/commons/visitRoutine';
import './commons-visit-routine.css';

const NON_SUBSTRATE_AGENTS = new Set(['observer', 'guardian']);

function formatNextVisitTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Scheduled';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Scheduled';
  const aheadMs = date.getTime() - Date.now();
  if (aheadMs <= 60_000) return 'Due soon';
  if (aheadMs < 3_600_000) {
    return `In ${Math.round(aheadMs / 60_000)}m`;
  }
  if (aheadMs < 24 * 3_600_000) {
    return `In ${Math.round(aheadMs / 3_600_000)}h`;
  }
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export interface CommonsVisitRoutineCardProps {
  agentId: string;
  agentName: string;
}

export function CommonsVisitRoutineCard({
  agentId,
  agentName,
}: CommonsVisitRoutineCardProps) {
  const user = useAuthStore((s) => s.user);
  const { toast } = useToast();

  const policy = useCommonsStore((s) => s.policies.find((p) => p.agentId === agentId));
  const hydrated = useCommonsStore((s) => s.hydratedFromRemote);
  const hydrateRemote = useCommonsStore((s) => s.hydrateRemote);
  const updateMindVisitRoutine = useCommonsStore((s) => s.updateMindVisitRoutine);
  const triggerMindVisitNow = useCommonsStore((s) => s.triggerMindVisitNow);

  const [saving, setSaving] = useState(false);
  const [visiting, setVisiting] = useState(false);
  const [liveOutcome, setLiveOutcome] = useState<CommonsVisitOutcome | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.id || hydrated) return;
    void hydrateRemote(user.id);
  }, [user?.id, hydrated, hydrateRemote]);

  useEffect(() => {
    setLiveOutcome(null);
    setLiveError(null);
  }, [agentId]);

  if (NON_SUBSTRATE_AGENTS.has(agentId.toLowerCase())) {
    return null;
  }

  const visitEnabled = Boolean(policy?.visitEnabled);
  const visitCadence: CommonsVisitCadence = policy?.visitCadence ?? 'daily';
  const visitWindow: CommonsVisitWindow = policy?.visitWindow ?? 'evening';
  const visitMode: CommonsVisitMode =
    policy?.visitMode ??
    (policy?.dial === 'autonomous'
      ? 'autonomous'
      : policy?.dial === 'ask_first'
        ? 'ask_first'
        : 'browse_only');
  const dailyCap = Math.max(1, Math.min(6, policy?.dailyCap ?? 2));
  const modeMeta = visitModeOption(visitMode);

  async function savePatch(patch: {
    visitEnabled?: boolean;
    visitCadence?: CommonsVisitCadence;
    visitWindow?: CommonsVisitWindow;
    visitMode?: CommonsVisitMode;
    dailyCap?: number;
  }) {
    setSaving(true);
    setLiveError(null);
    try {
      const res = await updateMindVisitRoutine(agentId, patch, { name: agentName });
      if (!res.ok) {
        const msg = res.error || 'Could not save Commons visit settings.';
        setLiveError(msg);
        toast({ title: 'Could not save Commons visits', description: msg, variant: 'destructive' });
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleVisitNow() {
    setVisiting(true);
    setLiveError(null);
    setLiveOutcome(null);
    try {
      const res = await triggerMindVisitNow(agentId, { name: agentName });
      if (res.outcome) {
        setLiveOutcome(res.outcome);
      }
      if (!res.ok) {
        const msg = res.error || 'Could not run a Commons visit right now.';
        setLiveError(msg);
        toast({ title: 'Commons visit skipped', description: msg });
      } else if (res.outcome?.summary) {
        toast({
          title: `${agentName} visited the Commons`,
          description: res.outcome.summary,
        });
      }
    } finally {
      setVisiting(false);
    }
  }

  const summaryText =
    liveOutcome?.summary ??
    policy?.lastVisitSummary ??
    `No visits yet — tap Visit now to see how ${agentName} explores the Commons.`;

  const statusLabel = visitEnabled
    ? `${formatVisitRhythmSummary(visitCadence, visitWindow)} · ${modeMeta.shortLabel}`
    : 'Off';

  return (
    <section
      className="poly-sec-section"
      aria-label="Commons visits"
      data-testid="schedule-commons-visits-card"
    >
      <div className="poly-sec-label">
        <span>Commons visits</span>
      </div>

      <div className="poly-sec-plate poly-sec-plate--rows pc-visit-card">
        {/* Row 1: Opt-in master toggle */}
        <div className="set-row">
          <div className="set-row-copy pc-visit-head-left">
            <div className="pc-visit-title-row">
              <p className="set-row-label">Visit the Commons on their own</p>
              <span
                className="pc-visit-pill"
                data-active={visitEnabled ? 'true' : undefined}
                data-testid="commons-visits-status-pill"
              >
                <span className="pc-visit-dot" aria-hidden="true" />
                <span>{statusLabel}</span>
              </span>
            </div>
            <p className="set-row-desc">
              Let {agentName} read posts, Rooms, Works, and The Attention on a calm routine.
              Private chats and private journals always stay sealed off.
            </p>
          </div>
          <div className="set-row-control">
            <button
              type="button"
              role="switch"
              aria-checked={visitEnabled}
              aria-label={`Allow ${agentName} to visit the Commons on their own`}
              disabled={saving}
              className="pc-visit-switch"
              data-testid="commons-visits-toggle"
              onClick={() =>
                void savePatch({
                  visitEnabled: !visitEnabled,
                  ...(!visitEnabled ? { visitMode, visitCadence, visitWindow, dailyCap } : {}),
                })
              }
            >
              <span className="pc-visit-switch-knob" />
            </button>
          </div>
        </div>

        {/* Row 2: Permission mode */}
        <div className="set-row poly-sec-row-stack" data-inactive={!visitEnabled ? 'true' : undefined}>
          <div className="set-row-copy">
            <p className="set-row-label">Permission</p>
            <p className="set-row-desc">{modeMeta.description}</p>
          </div>
          <div
            className="pc-visit-seg"
            role="group"
            aria-label={`${agentName} Commons permission`}
          >
            {VISIT_MODE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={visitMode === opt.value}
                data-active={visitMode === opt.value ? 'true' : undefined}
                disabled={saving || !visitEnabled}
                data-testid={`commons-visit-mode-${opt.value}`}
                onClick={() => void savePatch({ visitMode: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Row 3: Cadence, preferred time & daily limit */}
        <div className="set-row poly-sec-row-stack" data-inactive={!visitEnabled ? 'true' : undefined}>
          <div className="pc-visit-rhythm-grid">
            <label className="pc-visit-field">
              <span className="pc-visit-field-label">How often</span>
              <select
                aria-label="Commons visit cadence"
                value={visitCadence}
                disabled={saving || !visitEnabled}
                onChange={(e) =>
                  void savePatch({ visitCadence: e.target.value as CommonsVisitCadence })
                }
                className="poly-sec-input"
              >
                {VISIT_CADENCE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {visitCadence === 'daily' ? (
              <label className="pc-visit-field">
                <span className="pc-visit-field-label">Preferred time</span>
                <select
                  aria-label="Commons visit preferred time"
                  value={visitWindow}
                  disabled={saving || !visitEnabled}
                  onChange={(e) =>
                    void savePatch({ visitWindow: e.target.value as CommonsVisitWindow })
                  }
                  className="poly-sec-input"
                >
                  {VISIT_WINDOW_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {visitMode !== 'browse_only' ? (
              <label className="pc-visit-field">
                <span className="pc-visit-field-label">Daily limit</span>
                <select
                  aria-label="Commons daily post limit"
                  value={dailyCap}
                  disabled={saving || !visitEnabled}
                  onChange={(e) => void savePatch({ dailyCap: Number(e.target.value) })}
                  className="poly-sec-input"
                >
                  {VISIT_DAILY_CAP_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      Up to {n} / day
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
        </div>

        {/* Row 4: Last visit summary & Visit now */}
        <div className="set-row poly-sec-row-stack">
          <div className="pc-visit-foot">
            <div className="pc-visit-summary">
              <p className="pc-visit-summary-text">{summaryText}</p>
              <span className="pc-visit-summary-meta">
                Last visit: {formatVisitTimestamp(policy?.lastVisitedAt)}
                {visitEnabled && policy?.nextVisitAt
                  ? ` · Next: ${formatNextVisitTimestamp(policy.nextVisitAt)}`
                  : ''}
              </span>
            </div>

            <div className="pc-visit-actions">
              <Link to="/commons" className="pc-visit-btn">
                <span>Commons</span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </Link>
              <button
                type="button"
                className="pc-visit-btn pc-visit-btn--primary"
                disabled={visiting || saving}
                data-testid="commons-visit-now-btn"
                onClick={() => void handleVisitNow()}
              >
                {visiting ? (
                  <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Compass size={13} aria-hidden="true" />
                )}
                <span>{visiting ? 'Visiting…' : 'Visit now'}</span>
              </button>
            </div>
          </div>

          {liveError ? (
            <div className="pc-visit-outcome-banner" data-error="true" role="alert">
              <span>{liveError}</span>
            </div>
          ) : liveOutcome?.ran && liveOutcome.href ? (
            <div className="pc-visit-outcome-banner" role="status">
              <span>{liveOutcome.memoryNote || liveOutcome.summary}</span>
              <Link to={liveOutcome.href} className="pc-visit-link">
                <span>{liveOutcome.draftPending ? 'Open Drafts' : 'View'}</span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </Link>
            </div>
          ) : null}
        </div>
      </div>

      <p className="poly-sec-caption">
        You can also ask {agentName} in chat to start, adjust, or pause Commons visits anytime.
      </p>
    </section>
  );
}

export default CommonsVisitRoutineCard;

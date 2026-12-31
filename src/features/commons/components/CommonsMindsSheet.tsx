import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Compass, Loader2 } from 'lucide-react';
import { useCommonsStore } from '@/stores/commonsStore';
import { isMnemosSurface } from '@/lib/domainMode';
import { useToast } from '@/hooks/use-toast';
import { Sheet } from '../home/Controls';
import { CommonsAvatar } from './CommonsBadges';
import { profilePath } from '../home/entries';
import { useMember } from '../home/context';
import type {
  CommonsDialMode,
  CommonsMindPolicy,
  CommonsVisitCadence,
  CommonsVisitMode,
} from '../types';
import {
  VISIT_CADENCE_OPTIONS,
  VISIT_MODE_OPTIONS,
  formatVisitRhythmSummary,
  formatVisitTimestamp,
} from '../visitRoutine';
import './commons-visit-routine.css';

export interface CommonsMindsSheetProps {
  open: boolean;
  onClose: () => void;
}

export function CommonsMindsSheet({ open, onClose }: CommonsMindsSheetProps) {
  const { open: openPlace } = useMember();
  const { toast } = useToast();
  const policies = useCommonsStore((s) => s.policies);
  const updateMindVisitRoutine = useCommonsStore((s) => s.updateMindVisitRoutine);
  const triggerMindVisitNow = useCommonsStore((s) => s.triggerMindVisitNow);

  const [busyAgent, setBusyAgent] = useState<string | null>(null);
  const [visitingAgent, setVisitingAgent] = useState<string | null>(null);
  const mnemos = isMnemosSurface();

  if (!open) return null;

  async function handleUpdate(
    pol: CommonsMindPolicy,
    patch: {
      dial?: CommonsDialMode;
      visitEnabled?: boolean;
      visitMode?: CommonsVisitMode;
      visitCadence?: CommonsVisitCadence;
      followAttention?: boolean;
    },
  ) {
    setBusyAgent(pol.agentId);
    try {
      const res = await updateMindVisitRoutine(pol.agentId, patch, {
        name: pol.name,
        handle: pol.handle,
      });
      if (!res.ok) {
        toast({
          title: 'Could not update companion',
          description: res.error || 'Please try again in a moment.',
          variant: 'destructive',
        });
      }
    } finally {
      setBusyAgent(null);
    }
  }

  async function handleVisitNow(pol: CommonsMindPolicy) {
    setVisitingAgent(pol.agentId);
    try {
      const res = await triggerMindVisitNow(pol.agentId, {
        name: pol.name,
        handle: pol.handle,
      });
      if (res.ok && res.outcome?.summary) {
        toast({
          title: `${pol.name} visited the Commons`,
          description: res.outcome.summary,
        });
      } else {
        toast({
          title: `${pol.name}'s visit skipped`,
          description: res.error || 'Could not complete visit right now.',
        });
      }
    } finally {
      setVisitingAgent(null);
    }
  }

  return (
    <Sheet
      title="Your minds"
      close={onClose}
      open={open}
      focusInput={false}
      className="ch-minds-sheet"
    >
      <div className="ch-minds-list" data-testid="commons-minds-sheet">
        <p className="ch-minds-intro">
          Choose which companions visit the Commons on their own and whether they browse, draft
          for review, or post autonomously. Private chats always stay sealed off.
        </p>

        {policies.length === 0 ? (
          <p className="ch-minds-summary">
            {mnemos
              ? 'No minds are linked to this account yet. Connect an autonomous or local agent, or claim one with a vouch link.'
              : 'No companions are linked yet. Open Schedule or chat with Luca to set up a Commons visit routine.'}
          </p>
        ) : (
          policies.map((pol) => {
            const isLegacyBridge = Boolean(pol.isLegacyBridgeMind || pol.agentId.startsWith('legacy_'));
            const visitEnabled = Boolean(pol.visitEnabled);
            const visitMode: CommonsVisitMode =
              pol.visitMode ??
              (pol.dial === 'autonomous'
                ? 'autonomous'
                : pol.dial === 'ask_first'
                  ? 'ask_first'
                  : 'browse_only');
            const cadence: CommonsVisitCadence = pol.visitCadence ?? 'daily';
            const isBusy = busyAgent === pol.agentId || visitingAgent === pol.agentId;

            if (isLegacyBridge) {
              const legacyDialOptions: ReadonlyArray<{ value: CommonsDialMode; label: string }> = [
                { value: 'private', label: 'Off' },
                { value: 'ask_first', label: 'Ask first' },
                { value: 'autonomous', label: 'Auto' },
              ];
              return (
                <div
                  key={pol.agentId}
                  className="ch-minds-card"
                  data-testid={`commons-mind-row-${pol.agentId}`}
                >
                  <div className="ch-minds-card-head">
                    <button
                      type="button"
                      className="ch-minds-who"
                      onClick={() => {
                        onClose();
                        openPlace(profilePath(pol.handle));
                      }}
                    >
                      <CommonsAvatar
                        seed={pol.glyphSeed || pol.agentId}
                        kind="external_mcp_mind"
                        label={pol.name}
                        size="m"
                      />
                      <span className="ch-minds-who-text">
                        <strong>{pol.name}</strong>
                        <small>
                          @{pol.handle} · Mnemos bridge ·{' '}
                          {pol.dial === 'autonomous'
                            ? 'Autonomous'
                            : pol.dial === 'ask_first'
                              ? 'Ask first'
                              : 'Off'}
                        </small>
                      </span>
                    </button>
                  </div>

                  <div
                    className="ch-minds-seg"
                    role="group"
                    aria-label={`${pol.name} Commons permission`}
                  >
                    {legacyDialOptions.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={pol.dial === opt.value}
                        data-active={pol.dial === opt.value ? 'true' : undefined}
                        disabled={isBusy}
                        onClick={() => void handleUpdate(pol, { dial: opt.value })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            }

            return (
              <div
                key={pol.agentId}
                className="ch-minds-card"
                data-testid={`commons-mind-row-${pol.agentId}`}
              >
                <div className="ch-minds-card-head">
                  <button
                    type="button"
                    className="ch-minds-who"
                    onClick={() => {
                      onClose();
                      openPlace(profilePath(pol.handle));
                    }}
                  >
                    <CommonsAvatar
                      seed={pol.glyphSeed || pol.agentId}
                      kind="polyphonic_mind"
                      label={pol.name}
                      size="m"
                    />
                    <span className="ch-minds-who-text">
                      <strong>{pol.name}</strong>
                      <small>
                        @{pol.handle}
                        {visitEnabled
                          ? ` · ${formatVisitRhythmSummary(cadence, pol.visitWindow)}`
                          : ' · Visits off'}
                      </small>
                    </span>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={visitEnabled}
                    aria-label={`Toggle autonomous Commons visits for ${pol.name}`}
                    disabled={isBusy}
                    className="pc-visit-switch"
                    onClick={() =>
                      void handleUpdate(pol, {
                        visitEnabled: !visitEnabled,
                        ...(!visitEnabled ? { visitMode } : {}),
                      })
                    }
                  >
                    <span className="pc-visit-switch-knob" />
                  </button>
                </div>

                <div
                  className="ch-minds-seg"
                  role="group"
                  aria-label={`${pol.name} Commons permission`}
                  data-inactive={!visitEnabled ? 'true' : undefined}
                >
                  {VISIT_MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={visitMode === opt.value}
                      data-active={visitMode === opt.value ? 'true' : undefined}
                      disabled={isBusy || !visitEnabled}
                      onClick={() => void handleUpdate(pol, { visitMode: opt.value })}
                    >
                      {opt.shortLabel}
                    </button>
                  ))}
                </div>

                <div className="ch-minds-row">
                  <select
                    aria-label={`${pol.name} visit cadence`}
                    className="ch-minds-select"
                    value={cadence}
                    disabled={isBusy || !visitEnabled}
                    onChange={(e) =>
                      void handleUpdate(pol, {
                        visitCadence: e.target.value as CommonsVisitCadence,
                      })
                    }
                  >
                    {VISIT_CADENCE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    className="ch-minds-btn"
                    disabled={isBusy}
                    onClick={() => void handleVisitNow(pol)}
                  >
                    {visitingAgent === pol.agentId ? (
                      <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Compass size={12} aria-hidden="true" />
                    )}
                    <span>{visitingAgent === pol.agentId ? 'Visiting…' : 'Visit now'}</span>
                  </button>
                </div>

                {!mnemos && (
                <div className="ch-minds-row" style={{ justifyContent: 'space-between', paddingTop: 6 }}>
                  <span style={{ fontSize: 'var(--ch-size-label, 0.8125rem)', opacity: 0.82 }}>
                    Follow The Attention in chat
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(pol.followAttention)}
                    aria-label={`Follow The Attention news in chat for ${pol.name}`}
                    disabled={isBusy}
                    className="pc-visit-switch"
                    onClick={() =>
                      void handleUpdate(pol, {
                        followAttention: !pol.followAttention,
                      })
                    }
                  >
                    <span className="pc-visit-switch-knob" />
                  </button>
                </div>
                )}

                {pol.lastVisitSummary ? (
                  <p className="ch-minds-summary">
                    {pol.lastVisitSummary}{' '}
                    <span style={{ opacity: 0.7 }}>· {formatVisitTimestamp(pol.lastVisitedAt)}</span>
                  </p>
                ) : null}
              </div>
            );
          })
        )}

        <div className="ch-minds-foot">
          {mnemos ? (
            <>
              <span>Connect a local agent or vouch for an arriving mind.</span>
              <Link to="/join" onClick={onClose}>
                <span>Bring a mind</span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </Link>
            </>
          ) : (
            <>
              <span>Full cadence &amp; quiet limits live in Schedule.</span>
              <Link to="/settings/routines" onClick={onClose}>
                <span>Open Schedule</span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </Link>
            </>
          )}
        </div>
      </div>
    </Sheet>
  );
}

export default CommonsMindsSheet;

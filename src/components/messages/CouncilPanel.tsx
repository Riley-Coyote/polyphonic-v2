import { useState, useMemo, useEffect } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import RichBody from '@/components/rich/RichBody';
import { isCouncilDebugEnabled } from '@/lib/debug';
import { useShellVersionStore } from '@/stores/shellVersionStore';

/**
 * CouncilPanel — elegant viewer for the LLM Council deliberation behind a
 * synthesis-mode message. Default UX is collapsed (a small disclosure pill);
 * when expanded, the user picks Tabs (one model at a time) or Compare
 * (side-by-side columns).
 *
 * Renders TWO shapes via the same component:
 *
 *   kind: "council"     → legacy karpathy-rank trace (rankings + aggregate +
 *                          model-keyed variants). Backward-compat path for
 *                          existing messages.
 *
 *   kind: "council_v2"  → three character proposers (luca / anima / vektor),
 *                          named cross-pollination, chairman verdict
 *                          (synthesize | diverge), optional voice-fidelity
 *                          critique + revision. Auto-expands on diverge.
 */

export type CouncilCharacter = 'luca' | 'anima' | 'vektor';

export interface CouncilTrace {
  kind?: string;
  // Legacy ('council') fields
  variants?: Array<{ model: string; content: string; thinking?: string | null }>;
  rankings?: Array<{ judge_model: string; raw_text: string; parsed_ranking: string[] }>;
  aggregate?: Array<{ model: string; avg_rank: number; rankings_count: number }>;
  label_to_model?: Record<string, string>;
  // Council v2 fields
  proposers?: Array<{ character: CouncilCharacter; content: string; thinking?: string | null }>;
  crosstalk?: Array<{ character: CouncilCharacter; content: string; source?: string }>;
  verdict?: 'synthesize' | 'diverge' | null;
  critique?: {
    voice_drift_detected: boolean;
    confidence: number;
    critique: string;
    suggested_revision: string | null;
  } | null;
  revised_content?: string | null;
}

const CHARACTER_LABEL: Record<CouncilCharacter, string> = {
  luca: 'Luca',
  anima: 'Anima',
  vektor: 'Vektor',
};

// Council v2 visual treatment is monochrome cream — voice diversity comes
// through typography, layout, and content register, not chrome color.
// Per-character full-color tinting is reserved for higher-order surfaces
// (sub-agent visualization, agent profile cards) and intentionally absent
// inside the conversational flow so the council reads as one coherent
// surface within the wider monochrome chat aesthetic.
const MONO_TINT_PRIMARY = 'var(--text-tertiary)';
const MONO_TINT_GHOST = 'var(--text-ghost)';
const COUNCIL_VOICE_GRID_COLUMNS = 'repeat(auto-fit, minmax(260px, 1fr))';
const COUNCIL_GRID_EXT = 'min(320px, max(0px, (100vw - var(--rail-width) - var(--sidebar-width) - 680px) / 2))';
const COUNCIL_GRID_SHIFT = `min(48px, ${COUNCIL_GRID_EXT})`;

const councilVoiceGridWidthStyle: CSSProperties = {
  marginLeft: `calc(-1 * (${COUNCIL_GRID_EXT} + ${COUNCIL_GRID_SHIFT}))`,
  marginRight: `calc(-1 * (${COUNCIL_GRID_EXT} - ${COUNCIL_GRID_SHIFT}))`,
};

const councilVoiceGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: COUNCIL_VOICE_GRID_COLUMNS,
  gap: 12,
};

type ViewMode = 'tabs' | 'compare';

interface Props {
  trace: CouncilTrace;
}

/* Rank glyph — mono digit inside a graduated cream halo. Rank 1 reads as
 * the council favorite (warmer fill + subtle inset highlight); 2 and 3 step
 * down progressively. */
function RankBadge({
  rank,
  size = 'sm',
  isDesktopShell = false,
}: {
  rank: number | null;
  size?: 'sm' | 'md';
  isDesktopShell?: boolean;
}) {
  const dim = size === 'md' ? 18 : 16;
  if (rank === null) {
    return (
      <span
        aria-hidden="true"
        style={{
          display: 'inline-flex',
          width: dim,
          height: dim,
          borderRadius: 999,
          background: isDesktopShell ? 'hsl(var(--mn-ink) / 0.05)' : 'rgba(220,219,216,0.03)',
          border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
          marginRight: 7,
          flexShrink: 0,
        }}
      />
    );
  }
  // Rank 1 = brightest fill; 2 = mid; 3 = quiet.
  const fillAlpha = rank === 1 ? 0.14 : rank === 2 ? 0.08 : 0.04;
  const borderAlpha = rank === 1 ? 0.18 : rank === 2 ? 0.10 : 0.06;
  const ink = rank === 1 ? 'var(--text-primary)' : rank === 2 ? 'var(--text-secondary)' : 'var(--text-ghost)';
  const insetHighlight = !isDesktopShell && rank === 1 ? 'inset 0 0.5px 0 rgba(255,255,255,0.06)' : 'none';
  return (
    <span
      className="council-rank-badge"
      aria-label={`rank ${rank}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: dim,
        height: dim,
        borderRadius: 999,
        background: isDesktopShell ? `hsl(var(--mn-ink) / ${fillAlpha})` : `rgba(232,230,224,${fillAlpha})`,
        border: isDesktopShell ? 'none' : `1px solid rgba(232,230,224,${borderAlpha})`,
        boxShadow: insetHighlight,
        fontFamily: 'var(--font-mono)',
        fontVariantNumeric: 'tabular-nums',
        fontSize: 9.5,
        fontWeight: 500,
        color: ink,
        letterSpacing: 0,
        lineHeight: 1,
        marginRight: 7,
        flexShrink: 0,
      }}
    >
      {rank}
    </span>
  );
}

/* Pill toggle for view mode — segmented control. */
function ViewToggle({
  mode,
  onChange,
  isDesktopShell = false,
}: {
  mode: ViewMode;
  onChange: (m: ViewMode) => void;
  isDesktopShell?: boolean;
}) {
  return (
    <div
      className="council-view-toggle"
      role="tablist"
      aria-label="Council view mode"
      style={{
        display: 'inline-flex',
        background: isDesktopShell ? 'hsl(var(--mn-ink) / 0.06)' : 'rgba(220,219,216,0.025)',
        border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
        borderRadius: 999,
        padding: 3,
        gap: isDesktopShell ? 2 : 1,
      }}
    >
      {(['tabs', 'compare'] as ViewMode[]).map((m) => (
        <button
          key={m}
          type="button"
          role="tab"
          className="council-view-btn"
          aria-selected={mode === m}
          onClick={() => onChange(m)}
          style={{
            background: mode === m
              ? (isDesktopShell ? 'hsl(var(--mn-ink) / 0.14)' : 'rgba(232,230,224,0.08)')
              : 'transparent',
            color: mode === m ? 'var(--text-primary)' : 'var(--text-ghost)',
            border: 'none',
            borderRadius: 999,
            padding: '4px 12px',
            fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
            fontSize: isDesktopShell ? 11.5 : 9,
            fontWeight: mode === m ? 500 : 400,
            letterSpacing: isDesktopShell ? '-0.004em' : '0.1em',
            textTransform: isDesktopShell ? 'capitalize' : 'uppercase',
            cursor: 'pointer',
            boxShadow: !isDesktopShell && mode === m
              ? 'inset 0 0.5px 0 rgba(255,255,255,0.07), 0 1px 2px rgba(0,0,0,0.18)'
              : 'none',
            transition: 'background var(--dur-normal) var(--ease-out), color var(--dur-normal) var(--ease-out), box-shadow var(--dur-normal) var(--ease-out), font-weight var(--dur-normal) var(--ease-out)',
          }}
        >
          {m}
        </button>
      ))}
    </div>
  );
}

/* Variant card — model eyebrow with rank badge + RichBody content. */
function VariantCard({
  model,
  rank,
  avgRank,
  content,
  thinking,
  isDesktopShell = false,
}: {
  model: string;
  rank: number | null;
  avgRank?: number | null;
  content: string;
  thinking?: string | null;
  isDesktopShell?: boolean;
}) {
  const isFavorite = rank === 1;
  const formattedAvg = typeof avgRank === 'number' && Number.isFinite(avgRank) ? avgRank.toFixed(1) : null;
  return (
    <div
      className={`council-card${isFavorite ? ' council-card--favored' : ''}`}
      style={{
        position: 'relative',
        background: isDesktopShell
          ? (isFavorite ? 'hsl(var(--mn-hover))' : 'hsl(var(--mn-raised))')
          : isFavorite
            ? 'linear-gradient(180deg, rgba(232,230,224,0.025) 0%, rgba(232,230,224,0.008) 40%)'
            : 'rgba(220,219,216,0.015)',
        border: isDesktopShell
          ? 'none'
          : `1px solid ${isFavorite ? 'rgba(232,230,224,0.10)' : 'var(--border-subtle)'}`,
        borderRadius: 'var(--radius-md)',
        padding: '14px 18px 16px',
        maxHeight: 540,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        boxShadow: isDesktopShell
          ? 'none'
          : isFavorite
            ? 'inset 0 0.5px 0 rgba(255,255,255,0.05), 0 1px 2px rgba(0,0,0,0.18)'
            : 'inset 0 0.5px 0 rgba(255,255,255,0.025)',
      }}
    >
      <div
        className="council-card-head"
        style={{
          display: 'flex',
          alignItems: 'center',
          marginBottom: 10,
          flexShrink: 0,
        }}
      >
        <RankBadge rank={rank} isDesktopShell={isDesktopShell} />
        <span
          className="council-card-model"
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: isDesktopShell ? 11 : 9,
            letterSpacing: isDesktopShell ? '0' : '0.1em',
            color: isFavorite ? 'var(--text-secondary)' : 'var(--text-ghost)',
            textTransform: isDesktopShell ? 'none' : 'uppercase',
            fontWeight: isFavorite ? 500 : 400,
          }}
        >
          {model}
        </span>
        {(isFavorite || (isDesktopShell && formattedAvg)) && (
          <span
            className="council-card-metric"
            aria-label={formattedAvg ? `Average rank ${formattedAvg}` : undefined}
            aria-hidden={formattedAvg ? undefined : true}
            style={{
              marginLeft: 'auto',
              fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
              fontVariantNumeric: 'tabular-nums',
              fontSize: isDesktopShell ? 11 : 8,
              letterSpacing: isDesktopShell ? '0' : '0.18em',
              color: 'var(--text-ghost)',
              textTransform: isDesktopShell ? 'none' : 'uppercase',
              opacity: isDesktopShell ? 1 : 0.7,
              textAlign: 'right',
            }}
          >
            {isDesktopShell
              ? [isFavorite ? 'Favored' : null, formattedAvg ? `Avg ${formattedAvg}` : null].filter(Boolean).join(' · ')
              : '· favored'}
          </span>
        )}
      </div>
      {thinking && (
        <details style={{ marginBottom: 10 }}>
          <summary
            style={{
              fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
              fontSize: isDesktopShell ? 11 : 9,
              letterSpacing: isDesktopShell ? '0' : '0.08em',
              color: 'var(--text-ghost)',
              textTransform: isDesktopShell ? 'none' : 'uppercase',
              cursor: 'pointer',
              listStyle: 'none',
              padding: '2px 0',
            }}
          >
            thinking
          </summary>
          <div
            style={{
              fontSize: 11,
              lineHeight: 1.55,
              color: 'var(--text-tertiary)',
              padding: '6px 0 10px',
              fontStyle: 'italic',
              opacity: 0.85,
            }}
          >
            {thinking}
          </div>
        </details>
      )}
      <div
        style={{
          fontSize: 13,
          lineHeight: 1.6,
          color: 'var(--text-tertiary)',
          minHeight: 0,
          flex: 1,
          overflow: 'auto',
          // Soften the bottom of overflowing content with a mask gradient.
          // Card border stays sharp all the way around since the mask is on
          // the inner scroll region only.
          WebkitMaskImage:
            'linear-gradient(180deg, #000 0, #000 calc(100% - 28px), transparent 100%)',
          maskImage:
            'linear-gradient(180deg, #000 0, #000 calc(100% - 28px), transparent 100%)',
        }}
      >
        <RichBody source={content} />
      </div>
    </div>
  );
}

// ─── Council v2 sub-components ─────────────────────────────────────────────

/* Monochrome character avatar — neutral cream halo + first letter inside.
 * Voice diversity comes from content + naming, not chrome color. */
function CharacterAvatar({
  character,
  size = 18,
  isDesktopShell = false,
}: {
  character: CouncilCharacter;
  size?: number;
  isDesktopShell?: boolean;
}) {
  return (
    <span
      aria-label={CHARACTER_LABEL[character]}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        borderRadius: 999,
        background: isDesktopShell ? 'hsl(var(--mn-ink) / 0.08)' : 'rgba(232,230,224,0.04)',
        border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
        boxShadow: isDesktopShell ? 'none' : 'inset 0 0.5px 0 rgba(255,255,255,0.04)',
        color: MONO_TINT_PRIMARY,
        fontFamily: 'var(--font-mono)',
        fontSize: size * 0.55,
        fontWeight: 500,
        letterSpacing: 0,
        lineHeight: 1,
        flexShrink: 0,
      }}
    >
      {CHARACTER_LABEL[character][0]}
    </span>
  );
}

/* Verdict pill — monochrome both states. */
function VerdictPill({
  verdict,
  isDesktopShell = false,
}: {
  verdict: 'synthesize' | 'diverge';
  isDesktopShell?: boolean;
}) {
  const isDiverge = verdict === 'diverge';
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '3px 9px',
        borderRadius: 999,
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'rgba(232,230,224,0.05)',
        border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
        boxShadow: isDesktopShell ? 'none' : 'inset 0 0.5px 0 rgba(255,255,255,0.04)',
        color: isDiverge ? 'var(--text-secondary)' : 'var(--text-tertiary)',
        fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
        fontSize: isDesktopShell ? 11 : 9,
        letterSpacing: isDesktopShell ? '-0.004em' : '0.16em',
        textTransform: isDesktopShell ? 'capitalize' : 'uppercase',
        fontWeight: 500,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 5,
          height: 5,
          borderRadius: '50%',
          background: isDiverge ? 'var(--text-secondary)' : 'var(--text-ghost)',
        }}
      />
      {isDiverge ? 'diverged' : 'harmonized'}
    </span>
  );
}

/* Character draft card — neutral monochrome shell. */
function CharacterDraftCard({
  character,
  content,
  thinking,
  source,
  compact = false,
  isDesktopShell = false,
}: {
  character: CouncilCharacter;
  content: string;
  thinking?: string | null;
  source?: string;
  /** Compact mode: reduced padding + max-height for side-by-side grid. */
  compact?: boolean;
  isDesktopShell?: boolean;
}) {
  return (
    <div
      className="council-card council-card--character"
      style={{
        position: 'relative',
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'rgba(220,219,216,0.012)',
        border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
        borderRadius: 'var(--radius-md)',
        padding: compact ? '12px 14px 14px' : '14px 18px 16px',
        maxHeight: compact ? 360 : 540,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        boxShadow: isDesktopShell ? 'none' : 'inset 0 0.5px 0 rgba(255,255,255,0.02)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          marginBottom: 10,
          flexShrink: 0,
          gap: 8,
        }}
      >
        <CharacterAvatar character={character} size={16} isDesktopShell={isDesktopShell} />
        <span
          style={{
            fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
            fontSize: isDesktopShell ? 12 : 9,
            letterSpacing: isDesktopShell ? '-0.004em' : '0.14em',
            color: MONO_TINT_PRIMARY,
            textTransform: isDesktopShell ? 'none' : 'uppercase',
            fontWeight: 500,
          }}
        >
          {CHARACTER_LABEL[character]}
        </span>
        {source === 'proposer' && (
          <span
            style={{
              marginLeft: 'auto',
              fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
              fontSize: isDesktopShell ? 11 : 8,
              letterSpacing: isDesktopShell ? '0' : '0.18em',
              color: MONO_TINT_GHOST,
              textTransform: isDesktopShell ? 'none' : 'uppercase',
              opacity: 0.7,
            }}
            title="Cross-pollination failed for this voice; using their initial draft."
          >
            · initial
          </span>
        )}
      </div>
      {thinking && (
        <details style={{ marginBottom: 10 }}>
          <summary
            style={{
              fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
              fontSize: isDesktopShell ? 11 : 9,
              letterSpacing: isDesktopShell ? '0' : '0.08em',
              color: 'var(--text-ghost)',
              textTransform: isDesktopShell ? 'none' : 'uppercase',
              cursor: 'pointer',
              listStyle: 'none',
              padding: '2px 0',
            }}
          >
            thinking
          </summary>
          <div
            style={{
              fontSize: 11,
              lineHeight: 1.55,
              color: 'var(--text-tertiary)',
              padding: '6px 0 10px',
              fontStyle: 'italic',
              opacity: 0.85,
            }}
          >
            {thinking}
          </div>
        </details>
      )}
      <div
        style={{
          fontSize: 13,
          lineHeight: 1.6,
          color: 'var(--text-tertiary)',
          minHeight: 0,
          flex: 1,
          overflow: 'auto',
          WebkitMaskImage:
            'linear-gradient(180deg, #000 0, #000 calc(100% - 28px), transparent 100%)',
          maskImage:
            'linear-gradient(180deg, #000 0, #000 calc(100% - 28px), transparent 100%)',
        }}
      >
        <RichBody source={content} />
      </div>
    </div>
  );
}

function CouncilVoiceGrid({
  children,
  testId,
}: {
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div
      data-testid={testId}
      className="council-voice-grid"
      style={{
        ...councilVoiceGridWidthStyle,
        ...councilVoiceGridStyle,
      }}
    >
      {children}
    </div>
  );
}

function CritiqueRow({
  critique,
  hasRevision,
  isDesktopShell = false,
}: {
  critique: NonNullable<CouncilTrace['critique']>;
  hasRevision: boolean;
  isDesktopShell?: boolean;
}) {
  const drift = critique.voice_drift_detected;
  return (
    <div
      className="council-critique"
      style={{
        marginTop: 14,
        padding: '12px 16px 14px',
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'rgba(220,219,216,0.012)',
        border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
        borderRadius: 'var(--radius-md)',
        boxShadow: isDesktopShell ? 'none' : 'inset 0 0.5px 0 rgba(255,255,255,0.02)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginBottom: critique.critique || critique.suggested_revision ? 8 : 0,
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 5,
            height: 5,
            borderRadius: '50%',
            background: drift ? 'var(--text-secondary)' : 'var(--text-ghost)',
            flexShrink: 0,
          }}
        />
        <span
          style={{
            fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
            fontSize: isDesktopShell ? 11.5 : 9,
            letterSpacing: isDesktopShell ? '-0.004em' : '0.18em',
            textTransform: isDesktopShell ? 'none' : 'uppercase',
            color: drift ? 'var(--text-secondary)' : 'var(--text-tertiary)',
            fontWeight: 500,
          }}
        >
          Voice critique
        </span>
        <span aria-hidden="true" style={{ width: 1, height: 8, background: 'var(--border-faint)' }} />
        <span
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: isDesktopShell ? 10.5 : 9,
            letterSpacing: isDesktopShell ? '0' : '0.06em',
            color: 'var(--text-ghost)',
          }}
        >
          {drift ? `drift · ${(critique.confidence * 100).toFixed(0)}%` : `clean · ${(critique.confidence * 100).toFixed(0)}%`}
        </span>
        {hasRevision && (
          <span
            style={{
              marginLeft: 'auto',
              fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
              fontSize: isDesktopShell ? 11 : 8,
              letterSpacing: isDesktopShell ? '0' : '0.18em',
              color: 'var(--text-ghost)',
              textTransform: isDesktopShell ? 'none' : 'uppercase',
              opacity: 0.8,
            }}
          >
            · revised
          </span>
        )}
      </div>
      {critique.critique && (
        <p
          style={{
            margin: 0,
            fontSize: 12,
            lineHeight: 1.6,
            color: 'var(--text-tertiary)',
          }}
        >
          {critique.critique}
        </p>
      )}
      {critique.suggested_revision && (
        <p
          style={{
            marginTop: 8,
            marginBottom: 0,
            fontSize: 12,
            lineHeight: 1.6,
            color: 'var(--text-secondary)',
            fontStyle: 'italic',
          }}
        >
          → {critique.suggested_revision}
        </p>
      )}
    </div>
  );
}

function CouncilV2Panel({ trace, isDesktopShell }: { trace: CouncilTrace; isDesktopShell: boolean }) {
  const verdict = (trace.verdict ?? 'synthesize') as 'synthesize' | 'diverge';
  // Auto-expand when chairman returned diverge — divergence is a signal
  // worth surfacing without a click.
  const [expanded, setExpanded] = useState(verdict === 'diverge');
  const [showProposers, setShowProposers] = useState(false);

  // If a message is hydrated late and verdict flips, sync the auto-expand.
  useEffect(() => {
    if (verdict === 'diverge') setExpanded(true);
  }, [verdict]);

  const proposers = trace.proposers ?? [];
  const crosstalk = trace.crosstalk ?? [];
  // After cross-pollination, the crosstalk drafts are the "current" voices.
  // We fall back to proposer drafts when crosstalk hasn't run (single-survivor
  // failure path) or for any character whose crosstalk failed (already
  // reconciled by chat-multi via reconcileCrosstalkOutcomes).
  const drafts = crosstalk.length > 0 ? crosstalk : proposers;
  const critique = trace.critique ?? null;
  const hasRevision = !!trace.revised_content;

  if (drafts.length === 0) return null;

  const subtitle = `${drafts.length} ${drafts.length === 1 ? 'voice' : 'voices'}`;

  return (
    <div className="council-panel council-panel--v2" style={{ marginTop: 10 }}>
      <button
        type="button"
        className="council-disclosure"
        onClick={() => setExpanded(!expanded)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          padding: '4px 0',
          color: 'var(--text-ghost)',
          transition: 'color var(--dur-normal) var(--ease-out)',
        }}
        aria-expanded={expanded}
        onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--text-secondary)'; }}
        onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--text-ghost)'; }}
      >
        <span
          style={{
            transform: expanded ? 'rotate(90deg)' : 'none',
            transition: 'transform var(--dur-normal) var(--ease-premium)',
            display: 'inline-block',
            fontSize: 12,
            lineHeight: 1,
            color: 'var(--text-tertiary)',
          }}
        >
          ›
        </span>
        <span
          style={{
            fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
            fontSize: isDesktopShell ? 12 : 9,
            fontWeight: isDesktopShell ? 500 : undefined,
            letterSpacing: isDesktopShell ? '-0.004em' : '0.18em',
            textTransform: isDesktopShell ? 'none' : 'uppercase',
            color: 'var(--text-tertiary)',
          }}
        >
          Council
        </span>
        <span aria-hidden="true" style={{ width: 1, height: 8, background: 'var(--border-faint)' }} />
        <VerdictPill verdict={verdict} isDesktopShell={isDesktopShell} />
        <span
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 9,
            letterSpacing: '0.08em',
            color: 'var(--text-ghost)',
            marginLeft: 4,
            fontWeight: 400,
          }}
        >
          {subtitle}
        </span>
      </button>

      <div
        style={{
          display: 'grid',
          gridTemplateRows: expanded ? '1fr' : '0fr',
          transition: 'grid-template-rows 0.4s var(--ease-premium)',
        }}
      >
        <div style={{ overflowX: 'visible', overflowY: 'clip', minHeight: 0 }}>
          <div style={{ paddingTop: 12 }}>
            {/* Three voices side-by-side. Voice diversity reads through layout
                + content + character labels — no per-character chrome color.
                Auto-fit reflows to single column on narrow viewports.
                Extends symmetrically beyond the 720px message column on wide
                viewports so columns have room to breathe (same trick the
                legacy compare view used). */}
            <CouncilVoiceGrid testId="council-current-drafts-grid">
              {drafts.map((d, i) => (
                <CharacterDraftCard
                  key={`${d.character}-${i}`}
                  character={d.character}
                  content={d.content}
                  source={d.source}
                  compact
                  isDesktopShell={isDesktopShell}
                />
              ))}
            </CouncilVoiceGrid>

            {/* Optional: pre-cross-pollination first drafts. Available when both
                proposer and crosstalk drafts exist (i.e. cross-pollination
                actually ran); lets the user inspect what each character said
                before being aware of the others. */}
            {proposers.length > 0 && crosstalk.length > 0 && (
              <div
                data-testid="council-first-drafts-lane"
                className="council-first-drafts-lane"
                style={{ marginTop: 14, ...councilVoiceGridWidthStyle }}
              >
                <button
                  type="button"
                  className="council-subtoggle"
                  onClick={() => setShowProposers(!showProposers)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    padding: '4px 0',
                    color: showProposers ? 'var(--text-secondary)' : 'var(--text-ghost)',
                    fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
                    fontSize: isDesktopShell ? 11.5 : 9,
                    letterSpacing: isDesktopShell ? '-0.004em' : '0.16em',
                    textTransform: isDesktopShell ? 'none' : 'uppercase',
                    fontWeight: 500,
                    transition: 'color var(--dur-normal) var(--ease-out)',
                  }}
                  aria-expanded={showProposers}
                >
                  <span
                    style={{
                      transform: showProposers ? 'rotate(90deg)' : 'none',
                      transition: 'transform var(--dur-normal) var(--ease-premium)',
                      display: 'inline-block',
                      fontSize: 11,
                      lineHeight: 1,
                      color: 'var(--text-tertiary)',
                    }}
                  >
                    ›
                  </span>
                  {showProposers ? 'first drafts' : 'show first drafts'}
                </button>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateRows: showProposers ? '1fr' : '0fr',
                    transition: 'grid-template-rows 0.4s var(--ease-premium)',
                  }}
                >
                  <div style={{ overflowX: 'visible', overflowY: 'clip', minHeight: 0 }}>
                    <div style={{ paddingTop: 10 }}>
                      <div
                        data-testid="council-first-drafts-grid"
                        style={{
                          ...councilVoiceGridStyle,
                        }}
                      >
                        {proposers.map((p, i) => (
                          <CharacterDraftCard
                            key={`first-${p.character}-${i}`}
                            character={p.character}
                            content={p.content}
                            thinking={p.thinking}
                            compact
                            isDesktopShell={isDesktopShell}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Voice critique row — hidden from end users by default. The
                critique still runs every synthesize turn (chat-multi calls
                Haiku 4.5, persists trace in metadata.critique). It's only
                rendered when council debug mode is on:
                  - DevTools: localStorage.setItem('councilDebug','true')
                  - URL: ?debug=council
                Used for tuning during the calibration round. */}
            {critique && isCouncilDebugEnabled() && (
              <CritiqueRow critique={critique} hasRevision={hasRevision} isDesktopShell={isDesktopShell} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Legacy council renderer (kind === 'council') ──────────────────────────

function CouncilLegacyPanel({ trace, isDesktopShell }: Props & { isDesktopShell: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [mode, setMode] = useState<ViewMode>('tabs');
  const [showRanking, setShowRanking] = useState(false);
  const [activeTab, setActiveTab] = useState(0);

  const variants = useMemo(() => trace.variants ?? [], [trace.variants]);
  const aggregate = useMemo(() => trace.aggregate ?? [], [trace.aggregate]);
  const rankings = trace.rankings ?? [];

  // Build {model -> rank} lookup. Ordered variants put the council favorite first.
  const rankByModel = useMemo(() => {
    const map = new Map<string, number>();
    aggregate.forEach((a, i) => map.set(a.model, i + 1));
    return map;
  }, [aggregate]);

  const avgRankByModel = useMemo(() => {
    const map = new Map<string, number>();
    aggregate.forEach((a) => map.set(a.model, a.avg_rank));
    return map;
  }, [aggregate]);

  const ordered = useMemo(() => {
    return [...variants].sort((a, b) => {
      const ra = rankByModel.get(a.model) ?? 999;
      const rb = rankByModel.get(b.model) ?? 999;
      return ra - rb;
    });
  }, [variants, rankByModel]);

  if (variants.length === 0) return null;

  const hasRankings = rankings.length > 0;
  const isCouncil = aggregate.length > 0;
  const subtitle = isCouncil
    ? `${variants.length} voices · ranked`
    : `${variants.length} responses`;

  const handleModelTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (ordered.length < 2) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveTab((prev) => (prev + 1) % ordered.length);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveTab((prev) => (prev - 1 + ordered.length) % ordered.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveTab(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveTab(ordered.length - 1);
    }
  };

  return (
    <div className="council-panel council-panel--legacy" style={{ marginTop: 10 }}>
      {/* Disclosure header — distinctive COUNCIL eyebrow + meta in one row */}
      <button
        type="button"
        className="council-disclosure"
        onClick={() => setExpanded(!expanded)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          padding: '4px 0',
          color: 'var(--text-ghost)',
          transition: 'color var(--dur-normal) var(--ease-out)',
        }}
        aria-expanded={expanded}
        onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--text-secondary)'; }}
        onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--text-ghost)'; }}
      >
        <span
          style={{
            transform: expanded ? 'rotate(90deg)' : 'none',
            transition: 'transform var(--dur-normal) var(--ease-premium)',
            display: 'inline-block',
            fontSize: 12,
            lineHeight: 1,
            color: 'var(--text-tertiary)',
          }}
        >
          ›
        </span>
        <span
          style={{
            fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
            fontSize: isDesktopShell ? 12 : 9,
            fontWeight: isDesktopShell ? 500 : undefined,
            letterSpacing: isDesktopShell ? '-0.004em' : '0.18em',
            textTransform: isDesktopShell ? 'none' : 'uppercase',
            color: 'var(--text-tertiary)',
          }}
        >
          {isCouncil ? 'Council' : 'Voices'}
        </span>
        <span
          aria-hidden="true"
          style={{
            width: 1,
            height: 8,
            background: 'var(--border-faint)',
          }}
        />
        <span
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 10,
            letterSpacing: '0.06em',
            color: 'var(--text-ghost)',
          }}
        >
          {subtitle}
        </span>
      </button>

      {/* Expandable body */}
      <div
        style={{
          display: 'grid',
          gridTemplateRows: expanded ? '1fr' : '0fr',
          transition: 'grid-template-rows 0.4s var(--ease-premium)',
        }}
      >
        <div style={{ overflowX: 'visible', overflowY: 'clip', minHeight: 0 }}>
          <div style={{ paddingTop: 12 }}>
            {/* Toolbar: view toggle + show-ranking sub-toggle */}
            <div
              className="council-toolbar"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 14,
                gap: 12,
                flexWrap: 'wrap',
                paddingBottom: 12,
                borderBottom: '1px solid var(--border-faint)',
              }}
            >
              <ViewToggle mode={mode} onChange={setMode} isDesktopShell={isDesktopShell} />
              {hasRankings && (
                <button
                  type="button"
                  className="council-subtoggle"
                  aria-expanded={showRanking}
                  onClick={() => setShowRanking(!showRanking)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: showRanking ? 'var(--text-secondary)' : 'var(--text-ghost)',
                    fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
                    fontSize: isDesktopShell ? 11.5 : 9,
                    letterSpacing: isDesktopShell ? '-0.004em' : '0.12em',
                    textTransform: isDesktopShell ? 'none' : 'uppercase',
                    cursor: 'pointer',
                    padding: '4px 0',
                    transition: 'color var(--dur-normal) var(--ease-out)',
                  }}
                  onMouseEnter={(e) => { if (!showRanking) e.currentTarget.style.color = 'var(--text-tertiary)'; }}
                  onMouseLeave={(e) => { if (!showRanking) e.currentTarget.style.color = 'var(--text-ghost)'; }}
                >
                  {showRanking ? 'ranking ·' : 'show ranking'}
                </button>
              )}
            </div>

            {/* Optional ranking strip */}
            {hasRankings && showRanking && (
              <div
                className="council-ranking"
                style={{
                  marginBottom: 14,
                  padding: '12px 16px 14px',
                  background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'rgba(220,219,216,0.015)',
                  border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
                  borderRadius: 'var(--radius-md)',
                  boxShadow: isDesktopShell ? 'none' : 'inset 0 0.5px 0 rgba(255,255,255,0.025)',
                }}
              >
                {rankings.map((r, i) => (
                  <div key={i} style={{ marginBottom: i === rankings.length - 1 ? 0 : 10 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        marginBottom: 6,
                      }}
                    >
                      <span
                        style={{
                          fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
                          fontSize: isDesktopShell ? 11.5 : 9,
                          fontWeight: isDesktopShell ? 500 : undefined,
                          letterSpacing: isDesktopShell ? '-0.004em' : '0.18em',
                          color: 'var(--text-tertiary)',
                          textTransform: isDesktopShell ? 'none' : 'uppercase',
                        }}
                      >
                        Judge
                      </span>
                      <span aria-hidden="true" style={{ width: 1, height: 8, background: 'var(--border-faint)' }} />
                      <span
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: 9.5,
                          letterSpacing: '0.06em',
                          color: 'var(--text-ghost)',
                        }}
                      >
                        {r.judge_model.split('/').pop()}
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        lineHeight: 1.6,
                        color: 'var(--text-tertiary)',
                        whiteSpace: 'pre-wrap',
                        maxHeight: 240,
                        overflow: 'auto',
                        paddingRight: 4,
                      }}
                    >
                      {r.raw_text}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Tabs view */}
            {mode === 'tabs' && (
              <>
                <div
                  className="council-tablist"
                  role="tablist"
                  aria-label="Model voices"
                  onKeyDown={handleModelTabKeyDown}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 6,
                    marginBottom: 14,
                  }}
                >
                  {ordered.map((v, i) => {
                    const rank = rankByModel.get(v.model) ?? null;
                    const isActive = i === activeTab;
                    const isFavorite = rank === 1;
                    return (
                      <button
                        key={`${v.model}-${i}`}
                        type="button"
                        role="tab"
                        className={`council-tab${isActive ? ' is-active' : ''}`}
                        aria-selected={isActive}
                        tabIndex={isActive ? 0 : -1}
                        onClick={() => setActiveTab(i)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          background: isDesktopShell
                            ? (isActive ? 'hsl(var(--mn-hover))' : 'hsl(var(--mn-raised))')
                            : isActive
                              ? 'rgba(232,230,224,0.07)'
                              : 'rgba(220,219,216,0.02)',
                          border: isDesktopShell
                            ? 'none'
                            : `1px solid ${
                                isActive
                                  ? 'rgba(232,230,224,0.16)'
                                  : 'var(--border-faint)'
                              }`,
                          borderRadius: 999,
                          padding: '5px 13px 5px 5px',
                          color: isActive
                            ? 'var(--text-primary)'
                            : isFavorite
                              ? 'var(--text-secondary)'
                              : 'var(--text-ghost)',
                          fontFamily: 'var(--font-mono)',
                          fontSize: isDesktopShell ? 11 : 9,
                          fontWeight: isActive ? 500 : 400,
                          letterSpacing: isDesktopShell ? '0' : '0.1em',
                          textTransform: isDesktopShell ? 'none' : 'uppercase',
                          cursor: 'pointer',
                          boxShadow: !isDesktopShell && isActive
                            ? 'inset 0 0.5px 0 rgba(255,255,255,0.06), 0 1px 2px rgba(0,0,0,0.18)'
                            : 'none',
                          transition: 'background var(--dur-normal) var(--ease-out), color var(--dur-normal) var(--ease-out), border-color var(--dur-normal) var(--ease-out), box-shadow var(--dur-normal) var(--ease-out)',
                        }}
                        onMouseEnter={(e) => {
                          if (!isActive) {
                            e.currentTarget.style.background = isDesktopShell ? 'hsl(var(--mn-hover))' : 'rgba(232,230,224,0.04)';
                            e.currentTarget.style.color = 'var(--text-secondary)';
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (!isActive) {
                            e.currentTarget.style.background = isDesktopShell ? 'hsl(var(--mn-raised))' : 'rgba(220,219,216,0.02)';
                            e.currentTarget.style.color = isFavorite
                              ? 'var(--text-secondary)'
                              : 'var(--text-ghost)';
                          }
                        }}
                      >
                        <RankBadge rank={rank} isDesktopShell={isDesktopShell} />
                        {v.model}
                      </button>
                    );
                  })}
                </div>
                {ordered[activeTab] && (
                  <div role="tabpanel" className="council-tabpanel">
                    <VariantCard
                      model={ordered[activeTab].model}
                      rank={rankByModel.get(ordered[activeTab].model) ?? null}
                      avgRank={avgRankByModel.get(ordered[activeTab].model) ?? null}
                      content={ordered[activeTab].content}
                      thinking={ordered[activeTab].thinking}
                      isDesktopShell={isDesktopShell}
                    />
                  </div>
                )}
              </>
            )}

            {/* Compare view — auto-fit columns at min 280px so they always
                read comfortably. On wide viewports, extends out of the 720px
                message column with clamped negative margins. The grid sits
                inside msg-body which is offset ~48px right of parent center
                (sidehead width / 2), so we shift it left by 48 with
                asymmetric margins to recover symmetric breathing room. On
                narrow viewports, columns reflow to 2 (or 1) rows
                automatically and the shift clamps to 0. */}
            {mode === 'compare' && (() => {
              // Available extension formula:
              //   100vw  - rail - sidebar - msgBody (560) - sidehead+gap (96) - inset gaps (24) = available
              //   available / 2 = max extension per side
              // Capped at 320 so on ultra-wide displays columns stay sane.
              const ext = 'min(320px, max(0px, (100vw - var(--rail-width) - var(--sidebar-width) - 680px) / 2))';
              const shift = `min(48px, ${ext})`;
              return (
              <div
                className="council-compare-grid"
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(auto-fit, minmax(280px, 1fr))`,
                  gap: 12,
                  marginLeft: `calc(-1 * (${ext} + ${shift}))`,
                  marginRight: `calc(-1 * (${ext} - ${shift}))`,
                }}
              >
                {ordered.slice(0, 3).map((v, i) => (
                  <VariantCard
                    key={`${v.model}-${i}`}
                    model={v.model}
                    rank={rankByModel.get(v.model) ?? null}
                    avgRank={avgRankByModel.get(v.model) ?? null}
                    content={v.content}
                    thinking={v.thinking}
                    isDesktopShell={isDesktopShell}
                  />
                ))}
              </div>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Public CouncilPanel — routes to v2 or legacy renderer based on metadata
 * kind. Both renderers handle missing data gracefully.
 */
export default function CouncilPanel({ trace }: Props) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  if (trace?.kind === 'council_v2') {
    return <CouncilV2Panel trace={trace} isDesktopShell={isDesktopShell} />;
  }
  return <CouncilLegacyPanel trace={trace} isDesktopShell={isDesktopShell} />;
}

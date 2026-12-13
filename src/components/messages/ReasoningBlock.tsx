import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { extractReasoningPeek, parseReasoningContent } from '@/lib/reasoningFormat';

export type ReasoningBlockState = 'waiting' | 'streaming' | 'settling' | 'complete';

export interface ReasoningBlockProps {
  content: string;
  state: ReasoningBlockState;
  duration?: number;
  /** Overrides the state-derived label (used for Council phases). */
  customLabel?: string | null;
}

function activeLabelForState(state: ReasoningBlockState, fallbackComplete: string): string {
  switch (state) {
    case 'waiting':
      return 'Thinking…';
    case 'streaming':
      return 'Reasoning…';
    case 'settling':
      return 'Settling…';
    case 'complete':
      return fallbackComplete;
  }
}

/**
 * Quiet, borderless reasoning disclosure shared across live streaming and
 * persisted messages. Uses the same flat hairline material as the left rail
 * and right drawer, hides hollow startup boilerplate, and never expands into
 * an empty box when no reasoning text has arrived yet.
 */
export function ReasoningBlock({
  content,
  state,
  duration,
  customLabel,
}: ReasoningBlockProps) {
  const [expanded, setExpanded] = useState(false);
  const parsed = useMemo(() => parseReasoningContent(content), [content]);
  const peek = useMemo(() => extractReasoningPeek(content), [content]);

  const isActive = state === 'waiting' || state === 'streaming' || state === 'settling';
  const canExpand = parsed.hasContent;

  // Completed messages with no genuine reasoning or tool steps never render a hollow block.
  if (!isActive && !canExpand) return null;

  const isOpen = canExpand && expanded;
  const baseLabel = customLabel || activeLabelForState(state, parsed.defaultLabel);
  const durationLabel =
    isActive && duration != null && duration >= 2
      ? `${Math.round(duration)}s`
      : null;

  const headerInner = (
    <>
      {isActive ? (
        <span className="reasoning-dots" aria-hidden="true">
          {Array.from({ length: 9 }).map((_, i) => (
            <span key={i} className="rd" />
          ))}
        </span>
      ) : null}
      <span className="reasoning-label">{baseLabel}</span>
      {durationLabel ? (
        <span className="reasoning-meta">{durationLabel}</span>
      ) : null}
      {canExpand ? (
        <ChevronRight
          size={13}
          strokeWidth={1.8}
          className="reasoning-chevron"
          aria-hidden="true"
        />
      ) : null}
    </>
  );

  return (
    <div
      className={`reasoning-block${isOpen ? ' is-open' : ''}`}
      data-state={state}
      data-expandable={canExpand ? 'true' : 'false'}
    >
      {canExpand ? (
        <button
          type="button"
          className="reasoning-trigger"
          aria-expanded={isOpen}
          onClick={() => setExpanded((v) => !v)}
        >
          {headerInner}
        </button>
      ) : (
        <div className="reasoning-trigger reasoning-trigger--static" role="status" aria-live="polite">
          {headerInner}
        </div>
      )}

      {/* Quiet marginal tail preview while actively streaming & collapsed */}
      {isActive && peek && !isOpen ? (
        <div className="reasoning-peek" aria-hidden="true">
          <div className="reasoning-peek-text">{peek}</div>
        </div>
      ) : null}

      {/* Smooth grid-row reveal along a single flat left hairline */}
      {canExpand ? (
        <div className="reasoning-body" aria-hidden={!isOpen}>
          <div className="reasoning-body-track">
            <div className="reasoning-body-inner">
              {parsed.steps.length > 0 ? (
                <ul className="reasoning-steps">
                  {parsed.steps.map((step, idx) => (
                    <li key={`${idx}-${step.slice(0, 24)}`} className="reasoning-step">
                      {step}
                    </li>
                  ))}
                </ul>
              ) : null}
              {parsed.prose ? (
                <div className="reasoning-prose">
                  {parsed.prose}
                  {isActive ? <span className="streaming-cursor-inline" /> : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default ReasoningBlock;

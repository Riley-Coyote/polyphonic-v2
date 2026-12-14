export {
  formatExpressionColor,
  fromLab,
  mixExpressionColors,
  parseExpressionColor,
  toLab,
  type RGB,
} from "./expressionColorMath";

export {
  EXPRESSION_IMPULSES,
  parseExpressionSyntax,
  type ExpressionImpulse,
  type ExpressionMotion,
  type ExpressionSpec,
} from "./expressionSyntax";

export {
  buildExpressionTree,
  segmentGraphemes,
  type ExpressionNode,
} from "./expressionTree";

export {
  inkContrast,
  inkLuminance,
  inkNoise,
  legibleInk,
  LIVING_INK,
  livingInkColor,
  livingInkGive,
  livingInkPhase,
  livingInkPress,
  livingInkRate,
  livingInkSeed,
  livingInkSheen,
  livingInkTake,
} from "./livingInkMath";

export {
  decorateLandNeighbours,
  decorateLivingInk,
} from "./livingInkTree";

export {
  default as remarkExpressionColors,
  EXPRESSION_COLORS,
  EXPRESSION_SCHEMES,
  expressionColor,
  expressionValue,
  type ExpressionColorName,
} from "./remarkExpressionColors";

export {
  inkGestureKey,
  InkGestureLedger,
} from "./inkGestureLifecycle";

export {
  default as rehypeInkHeard,
  inkHeardEqual,
  inkHeardOf,
  type InkHeard,
} from "./inkHeard";

export {
  inkAnnotations,
  resetInkHeardFreshness,
  type InkAnnotations,
  type InkMessage,
  type InkMessageRole,
} from "./inkAnnotations";

export {
  plainExpressionTail,
  plainExpressionText,
} from "./plainExpressionText";

export {
  attachInkLight,
  INK_LIGHT_IDLE_MS,
  INK_LIGHT_SLOPE,
  inkDrawableBox,
  inkLightAlong,
  inkLightTarget,
  stepInkLight,
  type InkLight,
} from "./inkLight";

export {
  attachLivingInk,
  canReplayLivingInk,
  replayLivingInk,
  resetLivingInkClocks,
} from "./livingInk";

export {
  advanceProgressiveMarkdownSnapshot,
  openInkLinkStart,
  progressiveMarkdownTailIsStructurallyStable,
  progressiveMarkdownTailMode,
  splitProgressiveMarkdown,
  splitProgressiveMarkdownBlocks,
  STREAMING_HOLD_LIMITS,
  streamingOpenCodeBlock,
  streamingTailShown,
  type ProgressiveMarkdownBlock,
  type ProgressiveMarkdownBlocks,
  type ProgressiveMarkdownSegments,
  type ProgressiveMarkdownSnapshot,
  type ProgressiveMarkdownTailMode,
  type StreamingOpenCodeBlock,
} from "./progressiveMarkdown";

export {
  createStreamingWordSchedule,
  DEFAULT_STREAMING_TEXT_EFFECT,
  default as rehypeStreamingWords,
  inkMayHold,
  naturalPhrasingDeltaMs,
  STREAMING_BLOCK_PAUSE_MS,
  STREAMING_COMMA_PAUSE_MS,
  STREAMING_CONNECTIVE_NUDGE_MS,
  STREAMING_DASH_PAUSE_MS,
  STREAMING_EASE,
  STREAMING_EFFECT_ATTRIBUTE,
  STREAMING_GAP_FIRST_MS,
  STREAMING_GAP_MIN_MS,
  STREAMING_GAP_RAMP_WORDS,
  STREAMING_GAP_STEADY_MS,
  STREAMING_LINGER_LETTER_MS,
  STREAMING_RUSH_GAP_MS,
  STREAMING_SENTENCE_PAUSE_MS,
  STREAMING_SETTLE_GRACE_MS,
  STREAMING_TAIL_BUDGET_MS,
  STREAMING_TEXT_EFFECTS,
  STREAMING_WORD_ANIMATIONS,
  STREAMING_WORD_ATTRIBUTE,
  STREAMING_WORD_CLASS,
  STREAMING_WORD_MS,
  STREAMING_WORD_SELECTOR,
  STREAMING_WORD_STILL,
  streamingWordAnimation,
  streamingWordGapMs,
  streamingWordProgress,
  writeOnWord,
  type StreamingTextEffect,
  type StreamingWordAnimation,
  type StreamingWordEffect,
  type StreamingWordInk,
  type StreamingWordKind,
  type StreamingWordPace,
  type StreamingWordSchedule,
  type StreamingWordStart,
} from "./markdownStreamingText";

export {
  usePrefersReducedMotion,
  useStreamingWordEffect,
  type StreamingWordState,
} from "./useStreamingWordEffect";

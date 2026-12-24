import * as React from "react";

import "@/styles/living-ink.css";

import { segmentGraphemes } from "./expressionTree";
import {
  createStreamingWordSchedule,
  STREAMING_SETTLE_GRACE_MS,
  STREAMING_WORD_SELECTOR,
  STREAMING_WORD_STILL,
  type StreamingTextEffect,
  type StreamingWordInk,
  streamingWordAnimation,
  streamingWordProgress,
  writeOnWord,
} from "./markdownStreamingText";

/** The passage whose hold or pace a word's clock answers to. */
const INK_TIMING_SELECTOR = "[data-expression-hold], [data-expression-tempo]";

/**
 * What living ink asks of this word: a hold if it is the first word of a held
 * passage, and its passage's pace. When nothing may move, only the hold is
 * kept — it is time, not motion.
 */
function inkOf(
  root: Element,
  word: Element,
  still: boolean,
): StreamingWordInk | undefined {
  const passage = word.closest(INK_TIMING_SELECTOR);
  if (!passage || !root.contains(passage)) return undefined;
  const hold = passage.getAttribute("data-expression-hold");
  const holds =
    hold !== null && passage.querySelector(STREAMING_WORD_SELECTOR) === word;
  const tempo = still ? null : passage.getAttribute("data-expression-tempo");
  if (!holds && tempo !== "linger" && tempo !== "rush") return undefined;
  return {
    holdMs: holds ? Number(hold) * 1000 : undefined,
    tempo: tempo === "linger" || tempo === "rush" ? tempo : undefined,
    letters: segmentGraphemes(word.textContent ?? "").length,
  };
}

/** A lingering word is written on; the rest take the row's own effect. */
function lingers(word: Element): boolean {
  return (
    word.closest(INK_TIMING_SELECTOR)?.getAttribute("data-expression-tempo") ===
    "linger"
  );
}

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeToReducedMotion(onChange: () => void): () => void {
  const query = globalThis.matchMedia?.(REDUCED_MOTION_QUERY);
  if (!query) return () => {};
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function reducedMotionSnapshot(): boolean {
  return globalThis.matchMedia?.(REDUCED_MOTION_QUERY).matches ?? false;
}

/** Device-level motion preference, read live so a mid-stream change lands. */
export function usePrefersReducedMotion(): boolean {
  return React.useSyncExternalStore(
    subscribeToReducedMotion,
    reducedMotionSnapshot,
    () => false,
  );
}

/**
 * Which top-level block of the markdown root a word sits in, by position
 * rather than by node identity.
 */
function blockIndexOf(root: Element, word: Element): number {
  let node: Element | null = word;
  while (node?.parentElement && node.parentElement !== root) {
    node = node.parentElement;
  }
  if (!node || node.parentElement !== root) return -1;
  return Array.prototype.indexOf.call(root.children, node);
}

export type StreamingWordState = {
  /** Render word spans for this pass. */
  wordSpans: boolean;
  /** Value for the root's `data-md-stream-effect`, or undefined when idle. */
  effectAttribute: string | undefined;
};

const IDLE: StreamingWordState = {
  wordSpans: false,
  effectAttribute: undefined,
};

type Phase = "idle" | "running" | "settling";

/**
 * Drives one streaming row's words from a single animation frame loop.
 *
 * Word spans stay mounted once a row has streamed (avoiding sub-pixel settle
 * re-wrap jumps); history rows never create word spans. Under Reduce Motion,
 * words show immediately without motion, while `hold` pauses are preserved.
 */
export function useStreamingWordEffect(
  rootRef: React.RefObject<HTMLElement | null>,
  options: {
    active: boolean;
    effect: StreamingTextEffect;
    /** The reply may hold a breath (living ink's `hold`). */
    holds?: boolean;
  },
): StreamingWordState {
  const { active, effect, holds = false } = options;
  const reducedMotion = usePrefersReducedMotion();
  // Sticky: a hold still waiting when the stream ends must still finish.
  const holdsRef = React.useRef(false);
  if (holds) holdsRef.current = true;

  const animation =
    (reducedMotion ? null : streamingWordAnimation(effect)) ??
    (holdsRef.current ? STREAMING_WORD_STILL : null);
  const still = animation === STREAMING_WORD_STILL;

  const [phase, setPhase] = React.useState<Phase>("idle");
  const scheduleRef = React.useRef(createStreamingWordSchedule());
  const firstUnsettledRef = React.useRef(0);
  const lastBlockIndexRef = React.useRef(-1);
  const wordsRef = React.useRef<HTMLElement[]>([]);
  const staleRef = React.useRef(true);
  const rescanRef = React.useRef(true);
  const everWordSpannedRef = React.useRef(false);

  // Derived during render so the very first streamed paint already carries spans.
  let resolvedPhase = phase;
  if (!animation && phase !== "idle") resolvedPhase = "idle";
  else if (active && animation && phase !== "running")
    resolvedPhase = "running";
  if (resolvedPhase !== phase) setPhase(resolvedPhase);
  if (resolvedPhase !== "idle") everWordSpannedRef.current = true;

  const running = resolvedPhase === "running";

  const paint = React.useCallback(
    (nowMs: number): boolean => {
      const root = rootRef.current;
      const current = animation;
      if (!root || !current) return true;

      const schedule = scheduleRef.current;
      if (staleRef.current || wordsRef.current.length === 0) {
        const prevCount = wordsRef.current.length;
        const nextWords = Array.from(
          root.querySelectorAll<HTMLElement>(STREAMING_WORD_SELECTOR),
        );
        wordsRef.current = nextWords;
        staleRef.current = false;
        const assigned = schedule.assignedCount();
        // Only rescan from index 0 if the word list shrank, hasn't started yet,
        // or an already-assigned prefix shifted (e.g. emphasis closing mid-stream).
        const checkIdx = Math.min(assigned, nextWords.length) - 1;
        const tailUnchanged =
          assigned > 0 &&
          nextWords.length >= prevCount &&
          checkIdx >= 0 &&
          schedule.assignedAtMs(checkIdx, nextWords[checkIdx]?.textContent ?? "") !== null;
        rescanRef.current = !tailUnchanged;
      }
      const words = wordsRef.current;

      const from = rescanRef.current
        ? 0
        : Math.max(0, schedule.assignedCount() - 1);
      rescanRef.current = false;
      for (let i = from; i < words.length; i += 1) {
        const word = words[i];
        if (!word) continue;
        const text = word.textContent ?? "";
        if (schedule.assignedAtMs(i, text) !== null) continue;
        const blockIndex = blockIndexOf(root, word);
        const startsBlock =
          lastBlockIndexRef.current >= 0 &&
          blockIndex !== lastBlockIndexRef.current;
        schedule.startAtMs(
          i,
          text,
          startsBlock,
          nowMs,
          words.length - i,
          inkOf(root, word, still),
          current,
        );
        lastBlockIndexRef.current = blockIndex;
        if (i < firstUnsettledRef.current) firstUnsettledRef.current = i;
      }

      let firstUnsettled = firstUnsettledRef.current;
      for (let i = firstUnsettled; i < words.length; i += 1) {
        const word = words[i];
        const startedAt = word
          ? schedule.assignedAtMs(i, word.textContent ?? "")
          : null;
        if (!word || startedAt === null) continue;
        const progress = streamingWordProgress(
          startedAt,
          nowMs,
          schedule.assignedDurationMs(i),
        );
        if (!still && lingers(word)) writeOnWord(word, progress);
        else current.apply(word, progress);
        if (progress >= 1 && i === firstUnsettled) firstUnsettled = i + 1;
      }
      firstUnsettledRef.current = firstUnsettled;

      return (
        firstUnsettled >= words.length &&
        schedule.assignedCount() >= words.length
      );
    },
    [animation, rootRef, still],
  );

  // Paint synchronously after every commit so a new word never flashes full strength.
  React.useLayoutEffect(() => {
    if (!running) return;
    staleRef.current = true;
    paint(performance.now());
  });

  React.useEffect(() => {
    if (!running) return;
    let frame = 0;
    const tick = () => {
      const settled = paint(performance.now());
      if (!active && settled) {
        setPhase("settling");
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, paint, running]);

  React.useEffect(() => {
    if (resolvedPhase !== "settling") return;
    wordsRef.current = [];
    staleRef.current = true;
    const timer = window.setTimeout(
      () => setPhase("idle"),
      STREAMING_SETTLE_GRACE_MS + 40,
    );
    return () => window.clearTimeout(timer);
  }, [resolvedPhase]);

  if (resolvedPhase === "idle") {
    return everWordSpannedRef.current
      ? { effectAttribute: undefined, wordSpans: true }
      : IDLE;
  }
  return {
    wordSpans: true,
    effectAttribute: running ? effect : "settling",
  };
}

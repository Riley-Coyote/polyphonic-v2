import type { CompactTurn } from '@/components/chat/compactChat';
import { articlePath } from './model';
import { prepareReading, recentReading, type ReadingPoint } from './sharedReading';
import { createContext, useContext, useMemo, useState } from 'react';
import { createStore, useStore } from 'zustand';
import type { CommonsPost, CommonsReply, QuotedPassage } from '../types';
import type { TrailWork } from './ideas';
import type { Passage } from './model';
import type { Trail } from './useTrail';

export type Thread = { passage: QuotedPassage; location: Passage; notes: CommonsReply[]; works: TrailWork[] };
export type FigurePoint = { row: number; column: number };
// A plot can change dozens of times a second. Subscribe the tiny location
// label, never the reader or the chat transcript, to its cursor.
export function createPlot() {
  return createStore<{
    point: FigurePoint;
    inspecting: boolean;
    show: (point: FigurePoint) => void;
  } | null>(() => null);
}
export type PlotHandle = ReturnType<typeof createPlot>;
const noPlot = createPlot();

export function currentDatum(page?: ReadingPage | null) {
  const cursor = page?.plot.getState();
  if (cursor && (cursor.inspecting || page.section.id === 'figure-1')) return cursor.point;
}

export function useFigureCursor(page?: ReadingPage | null) {
  return useStore(page?.plot ?? noPlot, (cursor) =>
    cursor && (cursor.inspecting || page?.section.id === 'figure-1') ? cursor.point : undefined,
  );
}
type Discussion = {
  post: CommonsPost;
  trail: Trail;
  threads: Thread[];
  lit?: Passage;
  /** The sentence a reply panel is about. It stays marked while the panel is open and after a reply. */
  quoted?: Passage;
  respond: (passage?: QuotedPassage, choices?: QuotedPassage[]) => void;
  show: (passage: QuotedPassage, onObscured?: () => void) => void;
  peek?: (passage?: QuotedPassage) => void;
  plot: PlotHandle;
};
export const Reading = createContext<Discussion>(null);

export function useReadingHighlight() {
  return useContext(Reading)?.lit;
}

export function useQuotedPassage() {
  return useContext(Reading)?.quoted;
}

// Only the active, published edition can be paired with a conversation. The
// scroll position and selection are ephemeral; nothing here is an agent turn.
export type ReadingPage = {
  post: CommonsPost;
  section: { id: string; heading: string };
  paragraphAt?: () => number | undefined;
  points?: ReadingPoint[];
  show: Discussion['show'];
  peek?: (passage?: QuotedPassage) => void;
  plot: PlotHandle;
  leaveFocus?: () => void;
};
export const ReadingChat = createContext<{
  page: ReadingPage | null;
  report: (page: ReadingPage | null) => void;
  paired: boolean;
  selection?: QuotedPassage;
  datum?: FigurePoint;
  start: (passage?: QuotedPassage, datum?: FigurePoint) => void;
  stop: () => void;
  clear: () => void;
} | null>(null);

export function usePaper(turn: CompactTurn, limit = 32000) {
  const room = useContext(ReadingChat);
  const page = room?.paired ? room.page : null;
  const selection = room?.selection;
  const datum = room?.datum;
  const post = page?.post;
  const followUp = useMemo(
    () =>
      post &&
      recentReading(
        turn.messages
          .slice(-8)
          .filter((m) => m.role === 'user' && !m.metadata?.send_failed)
          .map((m) => m.content || ''),
        articlePath(post.id),
      ),
    [turn.messages, post],
  );
  const target = selection ?? datum ?? post?.id;
  const [choice, setChoice] = useState<{ id: string; target: typeof target; full: boolean }>();
  const full =
    choice && choice.id === post?.id && (!choice.full || choice.target === target)
      ? choice.full
      : !(selection || datum || followUp);
  const budget = Math.min(20000, limit - turn.input.trim().length - 2);
  // Resolve the chart and the book only on Send. The ordinary composer and
  // its persisted draft never contain a copy of the reader's surroundings.
  function prepare() {
    if (!page) return;
    return prepareReading(page, page.points ?? [], {
      selection,
      datum: selection ? undefined : (datum ?? currentDatum(page)),
      concise: !full,
      budget,
    });
  }
  return {
    room,
    page,
    prepare,
    full,
    setFull: (full: boolean) => setChoice({ id: post.id, target, full }),
    // Pins describe one question. Release them only after it has been saved,
    // and never clear another passage selected while the request was pending.
    saved: () => {
      if (page) room.clear();
      setChoice((current) => (current === choice && current?.full ? undefined : current));
    },
  };
}

// Reading together, the chat is part of the page: a column beside the paper on a wide screen, a sheet
// under it on a phone. The sheet rests at 40% of the screen, rises to 85% and lowers to 25% to show
// what a reply points at.
export type SheetHeight = 'rest' | 'full' | 'low';
export const sheetShare: Record<SheetHeight, number> = { low: 0.25, rest: 0.4, full: 0.85 };
export const ReadingDock = createContext<{
  mode?: 'column' | 'sheet';
  sheet: SheetHeight;
  setSheet: (height: SheetHeight) => void;
} | null>(null);

/** The reply panel on a passage takes the margin. A docked chat steps aside to its button while the
 * panel is open, keeping its conversation, and comes back when it closes. Holds the post's id. */
export const marginPanel = createStore<{ post: string | null }>(() => ({ post: null }));

// A page that will be folded arrives folded. When a reader mounts or leaves, the fold it causes is
// settled before the first paint instead of sliding the page that just arrived.
export const arrival = { at: -Infinity };
function foldPart(el: Element | null) {
  return (
    el instanceof Element &&
    (el.matches('.ch-home, .ch-home > .ch-main, .poly-rail-slot, .ch-sidebar') || !!el.closest('.ch-nav'))
  );
}
export function settleFold() {
  for (const animation of document.getAnimations()) {
    if (animation instanceof CSSTransition && foldPart((animation.effect as KeyframeEffect | null)?.target ?? null))
      animation.finish();
  }
}

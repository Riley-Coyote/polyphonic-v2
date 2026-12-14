import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  ArrowUp,
  Bot,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  Eye,
  Folder,
  Hash,
  ListFilter,
  MessagesSquare,
  Mic,
  Moon,
  NotebookText,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Sun,
  Waypoints,
} from 'lucide-react';
import PolyphonicMark from '@/components/PolyphonicMark';
import { AlpinePaintingCanvas } from '@/components/frontdoor/AlpinePaintingCanvas';
import RichBody from '@/components/rich/RichBody';
import { AgentDendrite } from '@/components/shell/AgentDendrite';
import { CompanionOrbDock } from '@/components/shell/CompanionOrb';
import { ShellMarksLayer } from '@/components/shell/ShellMarks';
import {
  inkAnnotations,
  openInkLinkStart,
  plainExpressionText,
  resetInkHeardFreshness,
  resetLivingInkClocks,
  usePrefersReducedMotion,
} from '@/lib/ink';
import type { LivingInkMode } from '@/stores/themeStore';
import {
  SHOWCASE_CHAPTERS,
  SHOWCASE_SIDEBAR_AGENTS,
  SHOWCASE_SIDEBAR_GROUPS,
  SHOWCASE_SIDEBAR_PROJECTS,
  estimateStreamDurationMs,
  tokenizeLivingInkStream,
} from './livingInkShowcaseScenes';
import './living-ink-showcase.css';

const READER_MODES: Array<{ value: LivingInkMode; label: string }> = [
  { value: 'full', label: 'Full' },
  { value: 'calm', label: 'Calm' },
  { value: 'plain', label: 'Plain' },
];

export default function LivingInkShowcasePage() {
  const chapters = SHOWCASE_CHAPTERS;
  const reducedMotion = usePrefersReducedMotion();

  // Showcase-scoped surface & comfort mode state: never writes to localStorage
  // and works identically for both Desktop and Classic shell visitors.
  const [surface, setSurface] = React.useState<'dark' | 'light'>('dark');
  const [livingInkMode, setLivingInkMode] = React.useState<LivingInkMode>('full');
  const resolvedDark = surface === 'dark';

  const userPickedThemeRef = React.useRef(false);
  const userPickedInkModeRef = React.useRef(false);

  // Snapshot & restore <html> presentation attributes cleanly on mount/unmount
  // so autonomous Paper previews never pollute the visitor's real app state.
  React.useLayoutEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const root = document.documentElement;
    const hadDark = root.classList.contains('dark');
    const hadLight = root.classList.contains('light');
    const prevInkMode = root.getAttribute('data-living-ink-mode');
    const prevFloor = root.style.getPropertyValue('--mn-floor');
    const prevSurface = root.style.getPropertyValue('--mn-surface');
    const prevColorScheme = root.style.colorScheme;

    return () => {
      root.classList.toggle('dark', hadDark);
      root.classList.toggle('light', hadLight);
      if (prevInkMode === null) root.removeAttribute('data-living-ink-mode');
      else root.setAttribute('data-living-ink-mode', prevInkMode);
      if (prevFloor) root.style.setProperty('--mn-floor', prevFloor);
      else root.style.removeProperty('--mn-floor');
      if (prevSurface) root.style.setProperty('--mn-surface', prevSurface);
      else root.style.removeProperty('--mn-surface');
      root.style.colorScheme = prevColorScheme;
    };
  }, []);

  React.useLayoutEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const isDark = surface === 'dark';
    root.classList.toggle('dark', isDark);
    root.classList.toggle('light', !isDark);
    root.style.colorScheme = isDark ? 'dark' : 'light';
    root.setAttribute('data-living-ink-mode', livingInkMode);
    root.style.setProperty('--mn-floor', isDark ? '0 0% 0%' : '0 0% 92.5%');
    root.style.setProperty('--mn-surface', isDark ? '0 0% 1.6%' : '0 0% 100%');
  }, [surface, livingInkMode]);

  // Cinema director state
  const [chapterIndex, setChapterIndex] = React.useState(0);
  const [runId, setRunId] = React.useState(0);
  const [playing, setPlaying] = React.useState(true);
  const [tabHidden, setTabHidden] = React.useState(
    () => typeof document !== 'undefined' && document.hidden,
  );

  // Stream & beat state
  const [streamStep, setStreamStep] = React.useState(0);
  const [isStreaming, setIsStreaming] = React.useState(true);
  const [beatIndex, setBeatIndex] = React.useState(-1);
  const [composerDraft, setComposerDraft] = React.useState('');
  const [sendPressing, setSendPressing] = React.useState(false);
  const [sentFollowUp, setSentFollowUp] = React.useState(false);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [progress, setProgress] = React.useState(0);

  // Desktop window layout state
  const [railOpen, setRailOpen] = React.useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 980,
  );
  const timelineRef = React.useRef<HTMLDivElement | null>(null);
  const assistantRichBodyRef = React.useRef<HTMLDivElement | null>(null);

  // Pause timers cleanly while the browser tab is hidden
  React.useEffect(() => {
    const onVisibility = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const safeIndex = chapterIndex < chapters.length ? chapterIndex : 0;
  const chapter = chapters[safeIndex];
  const streamSteps = React.useMemo(
    () => tokenizeLivingInkStream(chapter.assistantMessage.content),
    [chapter.assistantMessage.content],
  );
  const totalBeatsMs = React.useMemo(
    () => chapter.beats.reduce((sum, b) => sum + b.durationMs, 0),
    [chapter.beats],
  );
  const estStreamMs = React.useMemo(
    () => (reducedMotion ? 160 : estimateStreamDurationMs(chapter.assistantMessage.content)),
    [chapter.assistantMessage.content, reducedMotion],
  );
  const streamProgressWeight = React.useMemo(
    () =>
      reducedMotion
        ? 0.04
        : Math.min(0.42, Math.max(0.18, estStreamMs / Math.max(1, estStreamMs + totalBeatsMs))),
    [estStreamMs, totalBeatsMs, reducedMotion],
  );

  // Phase-accurate progress & beat timer refs (freeze cleanly on pause with zero drift)
  const streamElapsedMsRef = React.useRef(0);
  const lastFrameAtRef = React.useRef(0);
  const maxProgressRef = React.useRef(0);
  const beatRemainingRef = React.useRef<number>(0);
  const beatStartedAtRef = React.useRef<number>(0);
  const lastBeatKeyRef = React.useRef<string>('');

  // Synchronously reset every chapter-scoped visual state before switching chapters
  const activateChapter = React.useCallback(
    (nextIndex: number, nextRunId: number) => {
      const wrapped =
        ((nextIndex % chapters.length) + chapters.length) % chapters.length;
      const targetChapter = chapters[wrapped];
      const targetSteps = tokenizeLivingInkStream(targetChapter.assistantMessage.content);

      resetLivingInkClocks();
      resetInkHeardFreshness();
      streamElapsedMsRef.current = 0;
      maxProgressRef.current = 0;
      lastBeatKeyRef.current = '';

      setChapterIndex(wrapped);
      setRunId(nextRunId);
      setProgress(0);
      setComposerDraft('');
      setSendPressing(false);
      setSentFollowUp(false);

      if (wrapped < chapters.length - 1) {
        if (!userPickedThemeRef.current) setSurface('dark');
        if (!userPickedInkModeRef.current) setLivingInkMode('full');
      }

      if (reducedMotion) {
        setStreamStep(targetSteps.length);
        setIsStreaming(false);
        setBeatIndex(0);
      } else {
        setStreamStep(0);
        setIsStreaming(true);
        setBeatIndex(-1);
      }

      if (timelineRef.current) {
        timelineRef.current.scrollTop = 0;
      }
    },
    [chapters, reducedMotion],
  );

  // Sync reduced-motion preference dynamically on initial mount or toggle
  React.useEffect(() => {
    if (reducedMotion && isStreaming) {
      setStreamStep(streamSteps.length);
      setIsStreaming(false);
      setBeatIndex(0);
    }
  }, [reducedMotion, isStreaming, streamSteps.length]);

  // Natural word- and ink-boundary token streaming loop
  React.useEffect(() => {
    if (!isStreaming || !playing || tabHidden || reducedMotion) return undefined;

    if (streamStep >= streamSteps.length) {
      const finishTimer = window.setTimeout(() => {
        setIsStreaming(false);
      }, 120);
      return () => window.clearTimeout(finishTimer);
    }

    const step = streamSteps[streamStep];
    const prevDelay = streamStep > 0 ? streamSteps[streamStep - 1].delayAfterMs : 120;
    const waitMs = Math.max(16, prevDelay + step.delayBeforeMs);

    const timer = window.setTimeout(() => {
      setStreamStep((prev) => prev + 1);
    }, waitMs);

    return () => window.clearTimeout(timer);
  }, [isStreaming, playing, tabHidden, reducedMotion, streamStep, streamSteps]);

  // Wait for `useStreamingWordEffect` to finish settling before entering Beat 0
  React.useEffect(() => {
    if (isStreaming || beatIndex !== -1 || !playing || tabHidden) return undefined;

    const host = assistantRichBodyRef.current;
    if (reducedMotion || !host || !host.hasAttribute('data-md-stream-effect')) {
      const readyTimer = window.setTimeout(() => setBeatIndex(0), 160);
      return () => window.clearTimeout(readyTimer);
    }

    let done = false;
    let readyTimer = 0;
    const enterFirstBeat = () => {
      if (done) return;
      done = true;
      observer.disconnect();
      readyTimer = window.setTimeout(() => setBeatIndex(0), 140);
    };

    const observer = new MutationObserver(() => {
      if (!host.hasAttribute('data-md-stream-effect')) {
        enterFirstBeat();
      }
    });
    observer.observe(host, {
      attributes: true,
      attributeFilter: ['data-md-stream-effect'],
    });

    const safetyTimer = window.setTimeout(enterFirstBeat, 5500);

    return () => {
      done = true;
      observer.disconnect();
      window.clearTimeout(readyTimer);
      window.clearTimeout(safetyTimer);
    };
  }, [isStreaming, beatIndex, playing, tabHidden, reducedMotion, safeIndex, runId]);

  const activeBeat =
    !isStreaming && beatIndex >= 0 && beatIndex < chapter.beats.length
      ? chapter.beats[beatIndex]
      : null;

  // Phase-accurate, GPU-composited progress bar synchronized with stream + beat clocks
  React.useEffect(() => {
    if (!playing || tabHidden) return undefined;
    let raf = 0;
    lastFrameAtRef.current = performance.now();
    const priorBeatsMs =
      beatIndex > 0
        ? chapter.beats.slice(0, beatIndex).reduce((sum, b) => sum + b.durationMs, 0)
        : 0;

    const tick = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - lastFrameAtRef.current));
      lastFrameAtRef.current = now;

      let target = maxProgressRef.current;
      if (beatIndex < 0 || !activeBeat) {
        streamElapsedMsRef.current += dt;
        const tokenFrac = streamSteps.length > 0 ? streamStep / streamSteps.length : 1;
        const timeFrac = Math.min(0.96, streamElapsedMsRef.current / Math.max(300, estStreamMs));
        const rawStream = isStreaming
          ? Math.max(tokenFrac * 0.82, timeFrac * 0.88)
          : Math.min(0.99, Math.max(0.84, timeFrac));
        target = streamProgressWeight * rawStream;
      } else {
        const spentSinceResume =
          beatStartedAtRef.current > 0 ? Math.max(0, now - beatStartedAtRef.current) : 0;
        const remainingNow = Math.max(0, beatRemainingRef.current - spentSinceResume);
        const elapsedInBeat = Math.min(
          activeBeat.durationMs,
          Math.max(0, activeBeat.durationMs - remainingNow),
        );
        const beatFrac = (priorBeatsMs + elapsedInBeat) / Math.max(1, totalBeatsMs);
        target = streamProgressWeight + (1 - streamProgressWeight) * beatFrac;
      }

      const clamped = Math.min(1, Math.max(maxProgressRef.current, target));
      maxProgressRef.current = clamped;
      setProgress(clamped);
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [
    playing,
    tabHidden,
    isStreaming,
    streamStep,
    streamSteps.length,
    estStreamMs,
    streamProgressWeight,
    beatIndex,
    activeBeat,
    chapter.beats,
    totalBeatsMs,
    safeIndex,
    runId,
  ]);

  // Apply calm side-effects when entering a choreographed beat
  React.useEffect(() => {
    if (!activeBeat) return undefined;

    if (activeBeat.previewSurface && !userPickedThemeRef.current) {
      setSurface(activeBeat.previewSurface);
    }
    if (activeBeat.previewInkMode && !userPickedInkModeRef.current) {
      setLivingInkMode(activeBeat.previewInkMode);
    }

    if (activeBeat.composeReply) {
      setSendPressing(false);
      setComposerDraft(reducedMotion ? activeBeat.composeReply : '');
    } else if (activeBeat.sendReply) {
      setSendPressing(false);
      setComposerDraft('');
      setSentFollowUp(true);
    }
    return undefined;
  }, [activeBeat, reducedMotion]);

  // Pause-aware live composer character typing for Chapter 1's drying moment
  const composeTarget = activeBeat?.composeReply ?? null;
  React.useEffect(() => {
    if (!composeTarget || reducedMotion || !playing || tabHidden) return undefined;

    if (composerDraft.length < composeTarget.length) {
      const prevChar = composerDraft.length > 0 ? composerDraft[composerDraft.length - 1] : '';
      const delay =
        composerDraft.length === 0
          ? 240
          : prevChar === '.'
            ? 160
            : prevChar === ' '
              ? 42
              : 34;
      const timer = window.setTimeout(() => {
        setComposerDraft(composeTarget.slice(0, composerDraft.length + 1));
      }, delay);
      return () => window.clearTimeout(timer);
    }

    if (!sendPressing) {
      const pressTimer = window.setTimeout(() => setSendPressing(true), 220);
      return () => window.clearTimeout(pressTimer);
    }
    return undefined;
  }, [composeTarget, composerDraft, sendPressing, playing, tabHidden, reducedMotion]);

  // Advance beat timer cleanly (pauses without losing position)
  React.useEffect(() => {
    if (!activeBeat || !playing || tabHidden) return undefined;

    const beatKey = `${safeIndex}:${runId}:${beatIndex}`;
    if (lastBeatKeyRef.current !== beatKey) {
      lastBeatKeyRef.current = beatKey;
      beatRemainingRef.current = activeBeat.durationMs;
    }

    beatStartedAtRef.current = performance.now();
    const waitMs = Math.max(120, beatRemainingRef.current);

    const timer = window.setTimeout(() => {
      beatRemainingRef.current = 0;
      if (beatIndex + 1 < chapter.beats.length) {
        setBeatIndex((prev) => prev + 1);
      } else {
        activateChapter(safeIndex + 1, runId + 1);
      }
    }, waitMs);

    return () => {
      window.clearTimeout(timer);
      const spent = performance.now() - beatStartedAtRef.current;
      beatRemainingRef.current = Math.max(250, beatRemainingRef.current - spent);
      beatStartedAtRef.current = 0;
    };
  }, [
    activeBeat,
    activateChapter,
    beatIndex,
    chapter.beats.length,
    safeIndex,
    playing,
    runId,
    tabHidden,
  ]);

  // Only gently reveal bottom when a follow-up reply lands and overflows — never fight scroll per token
  React.useEffect(() => {
    const el = timelineRef.current;
    if (!el || !sentFollowUp) return;
    if (el.scrollHeight > el.clientHeight + 4 && typeof el.scrollTo === 'function') {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    }
  }, [sentFollowUp, reducedMotion]);

  const rawAssistantSlice = React.useMemo(() => {
    if (!isStreaming) return chapter.assistantMessage.content;
    return streamSteps
      .slice(0, streamStep)
      .map((s) => s.chunk)
      .join('');
  }, [chapter.assistantMessage.content, isStreaming, streamSteps, streamStep]);

  const visibleAssistantContent = React.useMemo(() => {
    if (!isStreaming) return rawAssistantSlice;
    const openAt = openInkLinkStart(rawAssistantSlice);
    return openAt === -1 ? rawAssistantSlice : rawAssistantSlice.slice(0, openAt);
  }, [isStreaming, rawAssistantSlice]);

  // Compute live `inkAnnotations` (wet-ink drying) without re-triggering during idle
  const assistantLiveStampRef = React.useRef<number>(Date.now());
  React.useEffect(() => {
    assistantLiveStampRef.current = Date.now();
  }, [safeIndex, runId]);

  const annotations = React.useMemo(() => {
    const threadMessages = [
      ...chapter.priorMessages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        createdAt: m.createdAt,
      })),
      {
        id: chapter.assistantMessage.id,
        role: 'assistant' as const,
        content: visibleAssistantContent,
        createdAt: assistantLiveStampRef.current,
      },
      ...(sentFollowUp && chapter.followUpUserMessage
        ? [
            {
              id: chapter.followUpUserMessage.id,
              role: 'user' as const,
              content: chapter.followUpUserMessage.content,
              createdAt: Date.now(),
            },
          ]
        : []),
    ];
    return inkAnnotations(threadMessages, Date.now());
  }, [
    chapter.priorMessages,
    chapter.assistantMessage.id,
    chapter.followUpUserMessage,
    visibleAssistantContent,
    sentFollowUp,
  ]);

  const currentEyebrow = activeBeat?.eyebrow ?? chapter.streamEyebrow;
  const currentCaption = activeBeat?.caption ?? chapter.streamCaption;

  const jumpToChapter = React.useCallback(
    (index: number) => {
      activateChapter(index, runId + 1);
      setPlaying(true);
    },
    [activateChapter, runId],
  );

  const replayCurrentChapter = React.useCallback(() => {
    activateChapter(safeIndex, runId + 1);
    setPlaying(true);
  }, [activateChapter, safeIndex, runId]);

  const handleToggleTheme = React.useCallback(() => {
    userPickedThemeRef.current = true;
    setSurface((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleSelectInkMode = React.useCallback((mode: LivingInkMode) => {
    userPickedInkModeRef.current = true;
    setLivingInkMode(mode);
  }, []);

  const handleCopyPlain = React.useCallback((messageId: string, content: string) => {
    const plain = plainExpressionText(content);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(plain).catch(() => {});
    }
    setCopiedId(messageId);
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === messageId ? null : cur));
    }, 1600);
  }, []);

  // Keyboard navigation (`Space` pause/play, `ArrowLeft`/`ArrowRight` chapter step)
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) return;

      if (event.key === ' ' && tag !== 'button' && tag !== 'a') {
        event.preventDefault();
        setPlaying((p) => !p);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        jumpToChapter(safeIndex + 1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        jumpToChapter(safeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [safeIndex, jumpToChapter]);

  const canUseMarks = typeof ResizeObserver !== 'undefined';
  const assistantAnswered = annotations.answered.has(chapter.assistantMessage.id);

  return (
    <div
      className="li-stage"
      data-surface={resolvedDark ? 'dark' : 'paper'}
      data-ink-mode={livingInkMode}
    >
      {/* Full-bleed living oil painting backdrop (Still Sea Moonrise / Pale Alpine Mist) */}
      <AlpinePaintingCanvas state="idle" intensity="full" className="li-painting-bg" />
      <div className="li-painting-veil" aria-hidden="true" />

      {/* Whisper-quiet transparent floating header */}
      <header className="li-topbar">
        <div className="li-topbar__left">
          <Link to="/" className="li-brand" aria-label="Polyphonic home">
            <PolyphonicMark size={20} variant={resolvedDark ? 'dark' : 'light'} />
            <span className="li-brand__name">Polyphonic</span>
            <span className="li-brand__sep" aria-hidden="true">
              /
            </span>
            <span className="li-brand__feature">Living Ink</span>
          </Link>
        </div>

        <div className="li-topbar__controls">
          <div
            className="li-segmented"
            role="group"
            aria-label="Living Ink comfort mode"
          >
            {READER_MODES.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className="li-segmented__btn"
                aria-pressed={livingInkMode === opt.value}
                data-active={livingInkMode === opt.value ? 'true' : 'false'}
                onClick={() => handleSelectInkMode(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="li-hud-btn"
            onClick={handleToggleTheme}
            aria-label={resolvedDark ? 'Switch to Daylight Paper' : 'Switch to Obsidian Black'}
            title={resolvedDark ? 'Switch to Daylight Paper' : 'Switch to Obsidian Black'}
          >
            {resolvedDark ? <Sun size={13} strokeWidth={1.75} /> : <Moon size={13} strokeWidth={1.75} />}
            <span>{resolvedDark ? 'Paper' : 'Obsidian'}</span>
          </button>

          <Link to="/" className="li-cta">
            <span>Open Polyphonic</span>
            <ArrowRight size={13} strokeWidth={1.8} />
          </Link>
        </div>
      </header>

      {/* Centerpiece: Floating pixel-faithful Polyphonic Desktop window */}
      <main className="li-window-stage">
        <section
          className="li-window"
          aria-label="Polyphonic Desktop — Living Ink live demonstration"
          data-rail-open={railOpen ? 'true' : 'false'}
        >
          {/* ── Authentic 36px L-frame Top Lip ── */}
          <div className="li-lip" data-rail-open={railOpen ? 'true' : 'false'}>
            <button
              type="button"
              className="li-lip-brand"
              onClick={replayCurrentChapter}
              aria-label="Polyphonic — Replay current chapter"
              title="Replay current chapter"
            >
              <PolyphonicMark size={20} variant={resolvedDark ? 'dark' : 'light'} />
            </button>

            <button
              type="button"
              className="li-lip-button li-lip-toggle"
              onClick={() => setRailOpen((o) => !o)}
              aria-label={railOpen ? 'Hide sidebar' : 'Show sidebar'}
              aria-expanded={railOpen}
              title={railOpen ? 'Hide sidebar' : 'Show sidebar'}
            >
              <PanelLeft size={15} strokeWidth={1.7} />
            </button>

            <div className="li-lip-card">
              <div className="li-lip-history">
                <button
                  type="button"
                  className="li-lip-button"
                  onClick={() => jumpToChapter(safeIndex - 1)}
                  aria-label="Previous chapter"
                  title="Previous chapter"
                >
                  <ChevronLeft size={15} strokeWidth={1.7} />
                </button>
                <button
                  type="button"
                  className="li-lip-button"
                  onClick={() => jumpToChapter(safeIndex + 1)}
                  aria-label="Next chapter"
                  title="Next chapter"
                >
                  <ChevronRight size={15} strokeWidth={1.7} />
                </button>
              </div>

              <div className="li-lip-name" title={chapter.threadTitle}>
                <span className="li-lip-name__text">{chapter.threadTitle}</span>
              </div>

              <div className="li-lip-actions">
                <span
                  className="li-lip-button li-lip-button--secondary li-lip-button--chrome"
                  aria-hidden="true"
                >
                  <Columns2 size={15} strokeWidth={1.7} />
                </span>
                <span
                  className="li-lip-button li-lip-button--secondary li-lip-button--chrome"
                  aria-hidden="true"
                >
                  <Waypoints size={15} strokeWidth={1.7} />
                </span>
                <span
                  className="li-lip-button li-lip-button--secondary li-lip-button--chrome"
                  aria-hidden="true"
                >
                  <Eye size={15} strokeWidth={1.7} />
                </span>
                <span
                  className="li-lip-button li-lip-button--secondary li-lip-button--chrome"
                  aria-hidden="true"
                >
                  <PanelRight size={15} strokeWidth={1.7} />
                </span>
              </div>
            </div>
          </div>

          {/* ── Authentic 44px Far-Left Places Column ── */}
          <nav className="li-places" aria-label="Workspace places">
            {canUseMarks ? (
              <ShellMarksLayer
                selector="[data-current]"
                pieceClassName="luca-mark luca-mark--place"
                material="plate"
                watchKey="living-ink"
              />
            ) : null}

            <button
              type="button"
              className="li-place-btn li-place-btn--search"
              onClick={() => jumpToChapter((safeIndex + 1) % chapters.length)}
              aria-label="Jump to next chapter"
              title="Browse chapters"
            >
              <Search size={16} strokeWidth={1.7} />
            </button>

            <div className="li-places-main">
              <button
                type="button"
                className="li-place-btn"
                data-current=""
                data-mark-id="place-chats"
                aria-label="Chats"
                aria-current="page"
                onClick={replayCurrentChapter}
              >
                <MessagesSquare size={16} strokeWidth={1.7} />
              </button>
              <button
                type="button"
                className="li-place-btn"
                aria-label="Agents"
                onClick={() => jumpToChapter(0)}
              >
                <Bot size={16} strokeWidth={1.7} />
              </button>
              <button
                type="button"
                className="li-place-btn"
                aria-label="Notes"
                onClick={() => jumpToChapter(Math.min(1, chapters.length - 1))}
              >
                <NotebookText size={16} strokeWidth={1.7} />
              </button>
            </div>

            <div className="li-places-bottom">
              <button
                type="button"
                className="li-place-btn"
                aria-label="Activity"
                onClick={() => jumpToChapter(Math.min(2, chapters.length - 1))}
              >
                <Activity size={16} strokeWidth={1.7} />
              </button>
              <button
                type="button"
                className="li-place-btn"
                aria-label="Appearance"
                onClick={handleToggleTheme}
              >
                <Settings size={16} strokeWidth={1.7} />
              </button>
              <span className="li-place-avatar" aria-hidden="true">
                R
              </span>
            </div>
          </nav>

          {/* ── Main Shell Row: One-Card Desktop Layout ── */}
          <div className="li-shell-row">
            <div className="li-one-card">
              {/* ── 220px Chats Context Rail ── */}
              <aside
                className="li-rail-slot"
                data-open={railOpen ? 'true' : 'false'}
                aria-label="Conversations"
              >
                <div className="li-rail-inner">
                  <div className="li-rail-scroll" data-shell-rail="">
                    {canUseMarks ? (
                      <ShellMarksLayer
                        selector=".li-rail-session[data-active='true']"
                        pieceClassName="luca-mark luca-mark--rail"
                        material="plate"
                        watchKey={chapter.id}
                      />
                    ) : null}

                    {/* Chats section */}
                    <div className="li-rail-section">
                      <div className="li-rail-section-head">
                        <span>Chats</span>
                        <span className="li-rail-section-actions" aria-hidden="true">
                          <span className="li-rail-section-icon">
                            <ListFilter size={13} strokeWidth={1.7} />
                          </span>
                          <span className="li-rail-section-icon">
                            <Plus size={13} strokeWidth={1.7} />
                          </span>
                        </span>
                      </div>

                      <div className="li-rail-branch">
                        <div className="li-rail-row li-rail-row--main">
                          <span className="li-rail-face">
                            <AgentDendrite residentKey="luca" size={18} group="li-showcase-rail" />
                          </span>
                          <span className="li-rail-label">Luca</span>
                        </div>

                        <div
                          className="li-rail-sessions"
                          role="list"
                          aria-label="Living Ink chapters"
                        >
                          {chapters.map((item, idx) => {
                            const active = idx === safeIndex;
                            return (
                              <div
                                key={item.id}
                                role="listitem"
                                className="li-rail-session"
                                data-active={active ? 'true' : 'false'}
                                data-mark-id={item.id}
                              >
                                <button
                                  type="button"
                                  className="li-rail-session-btn"
                                  aria-current={active ? 'true' : undefined}
                                  onClick={() => jumpToChapter(idx)}
                                >
                                  <span className="li-rail-session-title">
                                    {item.threadTitle}
                                  </span>
                                  <span className="li-rail-session-ago">{item.threadAgo}</span>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                      {SHOWCASE_SIDEBAR_AGENTS.map((agent) => (
                        <div key={agent.id} className="li-rail-row li-rail-row--quiet">
                          <span className="li-rail-face">
                            <AgentDendrite residentKey={agent.id} size={18} group="li-showcase-rail" />
                          </span>
                          <span className="li-rail-label">{agent.name}</span>
                        </div>
                      ))}
                    </div>

                    {/* Quiet authentic secondary sections matching Polyphonic Desktop */}
                    <div className="li-rail-section">
                      <div className="li-rail-section-head">
                        <span>Groups</span>
                      </div>
                      {SHOWCASE_SIDEBAR_GROUPS.map((grp) => (
                        <div key={grp.id} className="li-rail-row li-rail-row--quiet">
                          <span className="li-rail-face li-rail-face--glyph">
                            <Hash size={13} strokeWidth={1.7} />
                          </span>
                          <span className="li-rail-label">{grp.label}</span>
                          <span className="li-rail-meta">{grp.count}</span>
                        </div>
                      ))}
                    </div>

                    <div className="li-rail-section">
                      <div className="li-rail-section-head">
                        <span>Projects</span>
                      </div>
                      {SHOWCASE_SIDEBAR_PROJECTS.map((proj) => (
                        <div key={proj.id} className="li-rail-row li-rail-row--quiet">
                          <span className="li-rail-face li-rail-face--glyph">
                            <Folder size={14} strokeWidth={1.65} />
                          </span>
                          <span className="li-rail-label">{proj.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </aside>

              {/* ── Center 1:1 Conversation Stage ── */}
              <div className="li-chat-pane" data-luca-top-edge="">
                {/* Top 5-stop progressive scroll veil */}
                <div className="li-top-edge" aria-hidden="true" />

                {/* Authentic calm, uncoupled 1:1 Companion Orb header */}
                <CompanionOrbDock
                  residentKey="luca"
                  name="Luca"
                  working={false}
                  allowMindDust={false}
                />

                {/* Scrollable message timeline */}
                <div
                  ref={timelineRef}
                  className="li-timeline"
                  data-luca-timeline-viewport=""
                >
                  <div key={`${chapter.id}-${runId}`} className="li-timeline-inner">
                    <div className="li-day-wrap">
                      <span className="li-day-pill">Today</span>
                    </div>

                    {/* Settled prior conversation history */}
                    {chapter.priorMessages.map((msg) => {
                      const heard =
                        msg.role === 'user' ? annotations.heard.get(msg.id) : undefined;
                      const isUser = msg.role === 'user';

                      return (
                        <div
                          key={msg.id}
                          className={`msg-row li-msg-row ${isUser ? 'msg-row--user li-msg-row--user' : 'li-msg-row--assistant'}`}
                          data-message-id={msg.id}
                          data-ink-answered="true"
                        >
                          <div className="msg-body li-msg-body">
                            <RichBody
                              source={msg.content}
                              livingInk={!isUser}
                              livingInkModeOverride={livingInkMode}
                              inkHeard={heard}
                              messageId={msg.id}
                            />
                          </div>
                        </div>
                      );
                    })}

                    {/* Luca's live turn (unboxed 1:1 prose, zero repeated name header) */}
                    <div
                      key={`${chapter.assistantMessage.id}-${runId}`}
                      className={`msg-row li-msg-row li-msg-row--assistant${isStreaming ? ' msg-row--streaming' : ''}`}
                      data-message-id={chapter.assistantMessage.id}
                      data-ink-answered={assistantAnswered ? 'true' : undefined}
                    >
                      <div className="msg-body li-msg-body">
                        <RichBody
                          source={visibleAssistantContent}
                          streaming={isStreaming}
                          livingInk
                          livingInkModeOverride={livingInkMode}
                          contentRef={assistantRichBodyRef}
                          freshFade={!assistantAnswered}
                          messageId={chapter.assistantMessage.id}
                        />
                      </div>

                      {!isStreaming ? (
                        <div className="li-msg-actions" aria-label="Message actions">
                          <button
                            type="button"
                            className="li-msg-action-btn"
                            onClick={() =>
                              handleCopyPlain(
                                chapter.assistantMessage.id,
                                chapter.assistantMessage.content,
                              )
                            }
                            aria-label="Copy plain text"
                            title="Copy plain text"
                          >
                            {copiedId === chapter.assistantMessage.id ? (
                              <Check size={13} strokeWidth={1.8} />
                            ) : (
                              <Copy size={13} strokeWidth={1.7} />
                            )}
                          </button>

                          <span className="li-msg-action-time">
                            {chapter.assistantMessage.timeLabel}
                          </span>
                        </div>
                      ) : null}
                    </div>

                    {/* Live human reply arriving in Living Ink Chapter 1 (dries wet ink matte) */}
                    {sentFollowUp && chapter.followUpUserMessage ? (
                      <div
                        className="msg-row msg-row--user li-msg-row li-msg-row--user li-msg-arrive-own"
                        data-message-id={chapter.followUpUserMessage.id}
                      >
                        <div className="msg-body li-msg-body">
                          <RichBody
                            source={chapter.followUpUserMessage.content}
                            livingInk={false}
                            livingInkModeOverride={livingInkMode}
                            messageId={chapter.followUpUserMessage.id}
                          />
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Bottom grain-registered scroll edge veil + borderless frosted 46px composer */}
                <div className="li-composer-wrap">
                  <div className="li-scroll-edge" aria-hidden="true">
                    <div className="li-scroll-edge-dim" />
                  </div>

                  <div className="li-composer-inner">
                    <div className="li-cmp-pill" data-armed={composerDraft.length > 0 ? 'true' : 'false'}>
                      <span className="li-cmp-lead" aria-hidden="true">
                        <Plus size={16} strokeWidth={1.8} />
                      </span>

                      <div className="li-cmp-field" aria-live="off">
                        {composerDraft.length > 0 ? (
                          <span className="li-cmp-typed">
                            <span>{composerDraft}</span>
                            <span className="li-cmp-caret" aria-hidden="true" />
                          </span>
                        ) : (
                          <span className="li-cmp-placeholder">Message Luca…</span>
                        )}
                      </div>

                      <div className="li-cmp-trail" aria-hidden="true">
                        <span className="li-cmp-target">
                          <span>Luca</span>
                          <ChevronDown size={11} strokeWidth={1.9} />
                        </span>
                        <span className="li-cmp-mic">
                          <Mic size={15} strokeWidth={1.7} />
                        </span>
                      </div>

                      <span
                        className="li-cmp-send"
                        data-armed={composerDraft.length > 0 ? 'true' : 'false'}
                        data-pressing={sendPressing ? 'true' : 'false'}
                        aria-hidden="true"
                      >
                        <ArrowUp size={15} strokeWidth={2.1} />
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Whisper-quiet bottom cinema director dock */}
      <footer className="li-director" aria-label="Showcase playback controls">
        <div className="li-caption-track" aria-live="polite">
          <div key={`${chapter.id}-${currentEyebrow}`} className="li-caption-line">
            <span className="li-caption-eyebrow">{currentEyebrow}</span>
            <span className="li-caption-dot" aria-hidden="true">
              ·
            </span>
            <span className="li-caption-text">{currentCaption}</span>
          </div>
        </div>

        <div className="li-dock">
          <button
            type="button"
            className="li-dock-icon-btn"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? 'Pause showcase' : 'Play showcase'}
            title={playing ? 'Pause (Space)' : 'Play (Space)'}
          >
            {playing ? <Pause size={13} strokeWidth={1.9} /> : <Play size={13} strokeWidth={1.9} />}
          </button>

          <div
            className="li-dock-chapters"
            role="tablist"
            aria-label="Living Ink chapters"
          >
            {chapters.map((item, idx) => {
              const isActive = idx === safeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={`${item.number} ${item.label}`}
                  data-active={isActive ? 'true' : 'false'}
                  className="li-chapter-pill"
                  onClick={() => jumpToChapter(idx)}
                >
                  <span className="li-chapter-pill__num">{item.number}</span>
                  <span className="li-chapter-pill__label li-chapter-pill__label--full">
                    {item.label}
                  </span>
                  <span className="li-chapter-pill__label li-chapter-pill__label--short">
                    {item.shortLabel}
                  </span>
                  {isActive ? (
                    <span className="li-chapter-pill__rail" aria-hidden="true">
                      <span
                        className="li-chapter-pill__fill"
                        style={{ transform: `scaleX(${progress.toFixed(4)})` }}
                      />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className="li-dock-icon-btn"
            onClick={replayCurrentChapter}
            aria-label="Replay current chapter"
            title="Replay chapter"
          >
            <RotateCcw size={13} strokeWidth={1.85} />
          </button>
        </div>
      </footer>
    </div>
  );
}

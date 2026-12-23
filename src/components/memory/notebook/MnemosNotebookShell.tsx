import '@/styles/mnemos-notebook.css';
import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { BookText } from 'lucide-react';
import {
  LET_GO_AFTER_MS,
  newestWords,
  plural,
  type MnemosRoomId,
  type NotebookBundle,
} from '@/lib/mnemos';
import {
  BusyMark,
  LOADING_REVEAL_DELAY_MS,
  SkeletonBar,
  SkeletonReveal,
} from '@/components/shell/LoadingLanguage';
import { MobileSubTabs } from '@/components/shell/MobileSubTabs';
import { useNotebookData } from './useNotebookData';
import { GlanceBoard } from './GlanceBoard';
import { LogRoom } from './LogRoom';
import { MemoriesRoom } from './MemoriesRoom';
import { BeliefsRoom } from './BeliefsRoom';
import { QuestionsRoom } from './QuestionsRoom';
import { JournalRoom } from './JournalRoom';
import { NotesRoom } from './NotesRoom';
import { SharedRoom } from './SharedRoom';
import { CarryingForwardRoom } from './CarryingForwardRoom';
import { HoursRoom } from './HoursRoom';
import { MnemosSettingsRoom } from './MnemosSettingsRoom';
import { MnemosSetupState } from './MnemosSetupState';

export type MnemosShellRoom = MnemosRoomId | 'digest' | 'imports';

export interface MindStageProps {
  bundle: NotebookBundle;
  agentName: string;
  initialMemoryId?: string | null;
  onOpenMemory?: (memoryId: string) => void;
  onBackToMemories?: () => void;
  fallback2D?: ReactNode;
  shown?: boolean;
  loading?: boolean;
  className?: string;
}

const LazyMindStage = lazy<React.ComponentType<MindStageProps>>(() =>
  import('@/components/memory/mind/MindStage').then((m) => ({
    default: m.MindStage,
  })),
);

const LazyDailyDigest = lazy(() => import('@/components/memory/DailyDigest'));
const LazyImportsTab = lazy(() => import('@/components/memory/ImportsTab'));

interface BoundaryState {
  hasError: boolean;
}

class MindErrorBoundary extends Component<
  { onRetry: () => void; onOpenMemories: () => void; children: ReactNode },
  BoundaryState
> {
  state: BoundaryState = { hasError: false };

  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    /* Quiet desktop-parity recovery plate; never reverts to the legacy 2D web graph */
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="poly-mind-stage" data-state="cannot">
          <p className="poly-mind-note" data-testid="mnemos-mind-cannot">
            This browser can’t draw the mind just now.{' '}
            <button
              type="button"
              className="poly-mind-link"
              onClick={() => {
                this.setState({ hasError: false });
                this.props.onRetry();
              }}
            >
              Try again
            </button>{' '}
            ·{' '}
            <button
              type="button"
              className="poly-mind-link"
              onClick={this.props.onOpenMemories}
            >
              Open Memories
            </button>
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

const MOBILE_ROOMS: Array<{ id: MnemosShellRoom; label: string }> = [
  { id: 'glance', label: 'At a glance' },
  { id: 'mind', label: 'The mind' },
  { id: 'log', label: 'Log' },
  { id: 'memories', label: 'Memories' },
  { id: 'shared', label: 'Shared' },
  { id: 'beliefs', label: 'Beliefs' },
  { id: 'questions', label: 'Questions' },
  { id: 'journal', label: 'Journal' },
  { id: 'notes', label: 'Notes' },
  { id: 'carrying', label: 'Carrying forward' },
  { id: 'hours', label: 'Hours' },
  { id: 'digest', label: 'Digest' },
  { id: 'imports', label: 'Imports' },
  { id: 'settings', label: 'Settings' },
];

export interface MnemosNotebookShellProps {
  room: MnemosShellRoom;
  onRoomChange: (room: MnemosShellRoom, itemId?: string | null) => void;
  agentId: string;
  agentName: string;
  /** Optional pre-built NotebookBundle (used by offline DEV preview harness). */
  bundle?: NotebookBundle;
  selectedMemoryId?: string | null;
  selectedItemId?: string | null;
  onSelectMemory?: (memoryId: string | null) => void;
  onCorrectMemory?: (
    id: string,
    nextContent: string,
    prevContent: string,
  ) => Promise<void>;
  onForgetMemory?: (id: string) => Promise<void>;
  hideMobileTabs?: boolean;
  className?: string;
}

/**
 * Pure reusable beta.14 + MCP Notebook shell for Mnemos.
 * Shared by `MemoryView`, `MindView`, `JournalView`, and `ShellPreviewHarness`.
 */
export function MnemosNotebookShell({
  room,
  onRoomChange,
  agentId,
  agentName,
  bundle: overrideBundle,
  selectedMemoryId: controlledMemoryId,
  selectedItemId,
  onSelectMemory: controlledOnSelectMemory,
  onCorrectMemory: externalCorrect,
  onForgetMemory: externalForget,
  hideMobileTabs = false,
  className,
}: MnemosNotebookShellProps) {
  const {
    bundle,
    loading,
    loadErrorSummary,
    isMacMode,
    refresh,
    correctMemory,
    forgetMemory,
    updateCloudSettings,
  } = useNotebookData({
    agentId,
    agentName,
    overrideBundle,
  });

  const [uncontrolledMemId, setUncontrolledMemId] = useState<string | null>(
    room === 'memories' || room === 'mind' ? selectedItemId ?? null : null,
  );

  // WP-85 parity: keep The mind mounted (paused via `shown={false}`) while
  // browsing sibling Mnemos rooms so jumping back is instant, and release WebGL
  // cleanly after 2 minutes hidden or whenever switching agents.
  const [mindKeptForAgent, setMindKeptForAgent] = useState<string | null>(
    room === 'mind' ? agentId : null,
  );
  if (room === 'mind' && mindKeptForAgent !== agentId) {
    setMindKeptForAgent(agentId);
  }
  useEffect(() => {
    if (mindKeptForAgent !== agentId || room === 'mind') return;
    const timer = window.setTimeout(() => {
      setMindKeptForAgent((cur) => (cur === agentId ? null : cur));
    }, LET_GO_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [agentId, mindKeptForAgent, room]);
  const keepMindMounted = room === 'mind' || mindKeptForAgent === agentId;

  const selectedMemoryId =
    controlledMemoryId !== undefined
      ? controlledMemoryId
      : room === 'memories' || room === 'mind'
        ? selectedItemId ?? uncontrolledMemId
        : uncontrolledMemId;

  const handleSelectMemory = useCallback(
    (id: string | null) => {
      setUncontrolledMemId(id);
      if (controlledOnSelectMemory) {
        controlledOnSelectMemory(id);
      } else if (room === 'memories') {
        onRoomChange('memories', id);
      }
    },
    [controlledOnSelectMemory, onRoomChange, room],
  );

  const handleGoTo = useCallback(
    (target: MnemosShellRoom, itemId?: string | null) => {
      if (target === 'memories' && itemId) {
        setUncontrolledMemId(itemId);
        controlledOnSelectMemory?.(itemId);
      }
      onRoomChange(target, itemId ?? null);
    },
    [controlledOnSelectMemory, onRoomChange],
  );

  const handleSeeInMind = useCallback(
    (memoryId: string) => {
      setUncontrolledMemId(memoryId);
      onRoomChange('mind', memoryId);
    },
    [onRoomChange],
  );

  const handleCorrect = externalCorrect ?? correctMemory;
  const handleForget = externalForget ?? forgetMemory;

  const { life } = bundle;
  const displayName = life.identity.agentName || life.identity.name || agentName;
  const reachCount =
    life.memory.states.active + life.memory.states.dormant;
  const newestLabel = useMemo(
    () => newestWords(life.memory.newest),
    [life.memory.newest],
  );

  const macDisconnected =
    !overrideBundle &&
    isMacMode &&
    room !== 'settings' &&
    room !== 'imports' &&
    bundle.memories.memories.length === 0 &&
    bundle.macStatus?.state !== 'connected';

  const hasAnyContent =
    reachCount > 0 ||
    life.journal.length > 0 ||
    life.notes.length > 0 ||
    life.beliefs.length > 0 ||
    life.hours.length > 0 ||
    life.handoffs.length > 0;

  const showInitialLoading =
    loading &&
    !overrideBundle &&
    !macDisconnected &&
    !hasAnyContent &&
    room !== 'settings' &&
    room !== 'imports' &&
    room !== 'digest';

  const isBrandEmpty =
    !loading &&
    !macDisconnected &&
    room === 'glance' &&
    !hasAnyContent;

  const [mindRetryKey, setMindRetryKey] = useState(0);

  const notebookLoadingFallback = (
    <div
      style={{ display: 'grid', gap: 12 }}
      role="status"
      aria-label="Loading notebook"
    >
      <div className="poly-mnemos-plate" style={{ gap: 10 }}>
        <SkeletonBar style={{ width: '32%', height: 12 }} />
        <SkeletonBar style={{ width: '78%', height: 14 }} />
        <SkeletonBar style={{ width: '58%', height: 14 }} />
      </div>
      <div className="poly-mnemos-plate" style={{ gap: 10 }}>
        <SkeletonBar style={{ width: '24%', height: 12 }} />
        <SkeletonBar style={{ width: '66%', height: 14 }} />
      </div>
    </div>
  );

  const axisClass =
    room === 'memories'
      ? 'poly-mnemos-axis poly-mnemos-axis--memories'
      : room === 'journal' || room === 'notes' || room === 'carrying' || room === 'shared'
        ? 'poly-mnemos-axis poly-mnemos-axis--reading'
        : 'poly-mnemos-axis';

  const rootClass = className ? `poly-mnemos ${className}` : 'poly-mnemos';

  const mindChunkFallback = (
    <div
      className="poly-mind-stage"
      data-shown={String(room === 'mind')}
      data-state="drawing"
      role="status"
    >
      <p className="poly-mind-note">Drawing the mind…</p>
    </div>
  );

  const mindInitialLoading =
    loading && !overrideBundle && bundle.memories.memories.length === 0;

  return (
    <div
      className={rootClass}
      data-mnemos-room={room}
      data-testid="mnemos-notebook-shell"
    >
      {!hideMobileTabs ? (
        <MobileSubTabs
          ariaLabel="Mnemos sections"
          items={MOBILE_ROOMS}
          activeId={room}
          onSelect={(id) => handleGoTo(id as MnemosShellRoom)}
        />
      ) : null}

      {keepMindMounted ? (
        <div
          className="poly-mnemos-mind-fill"
          data-shown={String(room === 'mind')}
          data-testid="mnemos-mind-stage-host"
          aria-hidden={room === 'mind' ? undefined : true}
        >
          {room === 'mind' ? <h1 className="sr-only">{displayName} — Mind</h1> : null}
          <MindErrorBoundary
            onRetry={() => setMindRetryKey((k) => k + 1)}
            onOpenMemories={() => handleGoTo('memories', selectedMemoryId)}
          >
            <Suspense fallback={mindChunkFallback}>
              <LazyMindStage
                key={`${agentId}:${mindRetryKey}`}
                bundle={bundle}
                agentName={displayName}
                initialMemoryId={room === 'mind' ? selectedMemoryId : null}
                onOpenMemory={(memoryId) => handleGoTo('memories', memoryId)}
                onBackToMemories={() => handleGoTo('memories', selectedMemoryId)}
                shown={room === 'mind'}
                loading={mindInitialLoading}
              />
            </Suspense>
          </MindErrorBoundary>
        </div>
      ) : null}

      {room !== 'mind' ? (
        <div className="poly-mnemos-scroll">
          <div className={axisClass}>
            {/* Shared beta.14 mind header */}
            <header className="poly-mnemos-head">
              <span className="poly-mnemos-head-tile" aria-hidden="true">
                <BookText size={18} strokeWidth={1.65} />
              </span>
              <div style={{ minWidth: 0 }}>
                <h1 className="poly-mnemos-head-title">{displayName}</h1>
                <p className="poly-mnemos-head-sub">
                  {plural(reachCount, 'memory', 'memories')} they can reach
                  {newestLabel ? ` · ${newestLabel}` : ''}
                  {life.identity.onlyReadIn ? ` · read-only` : ''}
                </p>
              </div>
            </header>

            {loadErrorSummary ? (
              <p
                role="status"
                className="poly-mnemos-plate"
                style={{
                  marginBottom: 20,
                  padding: '10px 14px',
                  fontSize: '0.8125rem',
                  color: 'var(--ink-2)',
                }}
              >
                {loadErrorSummary}
              </p>
            ) : null}

            {macDisconnected ? (
              <MnemosSetupState
                agentName={displayName}
                variant={
                  bundle.macStatus?.state === 'offline'
                    ? 'mac-offline'
                    : 'mac-unpaired'
                }
                macStatus={bundle.macStatus}
                onOpenSettings={() => handleGoTo('settings')}
                onRefresh={() => void refresh()}
              />
            ) : isBrandEmpty ? (
              <MnemosSetupState
                agentName={displayName}
                variant="empty"
                onOpenImports={() => handleGoTo('imports')}
                onOpenSettings={() => handleGoTo('settings')}
              />
            ) : (
              <SkeletonReveal
                loading={showInitialLoading}
                fallback={notebookLoadingFallback}
              >
                {room === 'glance' ? (
                  <GlanceBoard bundle={bundle} onGoTo={handleGoTo} />
                ) : null}

                {room === 'log' ? (
                  <LogRoom
                    bundle={bundle}
                    selectedItemId={selectedItemId}
                    onGoTo={handleGoTo}
                  />
                ) : null}

                {room === 'memories' ? (
                  <MemoriesRoom
                    bundle={bundle}
                    selectedMemoryId={selectedMemoryId}
                    onSelectMemory={handleSelectMemory}
                    onSeeInMind={handleSeeInMind}
                    onGoTo={handleGoTo}
                    onCorrect={handleCorrect}
                    onForget={handleForget}
                  />
                ) : null}

                {room === 'shared' ? <SharedRoom bundle={bundle} /> : null}

                {room === 'beliefs' ? (
                  <BeliefsRoom
                    bundle={bundle}
                    selectedItemId={selectedItemId}
                    onGoTo={handleGoTo}
                  />
                ) : null}

                {room === 'questions' ? (
                  <QuestionsRoom
                    bundle={bundle}
                    selectedItemId={selectedItemId}
                    onGoTo={handleGoTo}
                  />
                ) : null}

                {room === 'journal' ? (
                  <JournalRoom
                    bundle={bundle}
                    selectedItemId={selectedItemId}
                  />
                ) : null}

                {room === 'notes' ? (
                  <NotesRoom bundle={bundle} selectedItemId={selectedItemId} />
                ) : null}

                {room === 'carrying' ? (
                  <CarryingForwardRoom
                    bundle={bundle}
                    selectedItemId={selectedItemId}
                  />
                ) : null}

                {room === 'hours' ? (
                  <HoursRoom
                    bundle={bundle}
                    selectedItemId={selectedItemId}
                    onGoTo={handleGoTo}
                  />
                ) : null}

                {room === 'settings' ? (
                  <MnemosSettingsRoom
                    bundle={bundle}
                    onUpdateCloudSettings={updateCloudSettings}
                  />
                ) : null}

                {room === 'digest' ? (
                  <Suspense
                    fallback={
                      <BusyMark
                        label="Loading daily digest…"
                        delayMs={LOADING_REVEAL_DELAY_MS}
                      />
                    }
                  >
                    <LazyDailyDigest embedded />
                  </Suspense>
                ) : null}

                {room === 'imports' ? (
                  <Suspense
                    fallback={
                      <BusyMark
                        label="Loading imports…"
                        delayMs={LOADING_REVEAL_DELAY_MS}
                      />
                    }
                  >
                    <LazyImportsTab embedded />
                  </Suspense>
                ) : null}
              </SkeletonReveal>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default MnemosNotebookShell;

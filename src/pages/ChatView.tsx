import React, { useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo } from 'react';
import '@/styles/rich-inline-media.css';
import '@/styles/workspace-features.css';
import { arrivalRef, useMessageArrivals } from '@/hooks/useMessageArrival';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { splitCitation, splitReading, withCitation, type CompactChat, type PreviewChat } from '@/components/chat/compactChat';
import { useQuery } from '@tanstack/react-query';
import { useThreadStore } from '@/stores/threadStore';
import { useStreamBufferStore } from '@/stores/streamBufferStore';
import { ChatTargetPicker, type ChatTarget } from '@/components/composer/ChatTargetPicker';
import { ObserverEyeChip } from '@/components/composer/ObserverEyeChip';
import ModesDropdown from '@/components/composer/ModesDropdown';
import DictationButton from '@/components/composer/DictationButton';
import Composer, { ObserverWell } from '@/components/composer/Composer';
import {
  ComposerTokenPalette,
  ComposerTokenTray,
  buildPaletteEntries,
  paletteOptionId,
  type ComposerPaletteEntry,
} from '@/components/composer/ComposerTokenPalette';
import {
  BUILT_IN_SLASH_COMMANDS,
  buildPromptWithTokens,
  detectComposerTrigger,
  replaceTriggerRange,
  resolveInlineChatMentions,
  type ComposerAttachedToken,
  type ComposerContextItem,
  type ComposerMentionAgent,
  type ComposerSkillItem,
  type ComposerSlashCommand,
  type ResolvedInlineChatMention,
} from '@/lib/composerTokens';
import { useAgentSkills } from '@/hooks/useAgentSkills';
import MacMemoryNotice from '@/components/memory/MacMemoryNotice';
import EffortControl from '@/components/composer/EffortControl';
import VoiceModeButton from '@/components/voice/VoiceModeButton';
import { speak, stopSpeaking } from '@/lib/voicePlayback';
import { useDictation } from '@/hooks/useDictation';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { isModelMindConfig, isModelMindId, resolveModelMindId } from '@/lib/modelMinds';
import { resolvePendingProjectId } from '@/lib/draftOwnership';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { sortProjects, useProjectStore } from '@/stores/projectStore';
import { useAuthStore } from '@/stores/authStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useDrawerStore } from '@/stores/drawerStore';
import { useLiveMindStore } from '@/stores/liveMindStore';
import { useTokenGateStore } from '@/stores/tokenGateStore';
import { useSidebarStore } from '@/stores/sidebarStore';
import { useLucaGuideStore } from '@/stores/lucaGuideStore';

import EchoField from '@/components/EchoField';
const LazyExpressiveField = React.lazy(() => import('@/components/ExpressiveField'));
import ConnectOpenRouter from '@/components/ConnectOpenRouter';
import RichBody from '@/components/rich/RichBody';
import AttachmentDropOverlay from '@/components/attachments/AttachmentDropOverlay';
import AttachmentChip from '@/components/attachments/AttachmentChip';
import AttachmentSourceControl from '@/components/attachments/AttachmentSourceControl';
import CouncilPanel from '@/components/messages/CouncilPanel';
import { ReasoningBlock, type ReasoningBlockState } from '@/components/messages/ReasoningBlock';
import MediaGeneratingCard, { type MediaGeneratingCardProps } from '@/components/messages/MediaGeneratingCard';
import MessageItem from '@/components/messages/MessageItem';
import { ComposerEditStrip, ComposerReplyStrip } from '@/components/messages/QuotedReplyBanner';
import { ConnectionBanner } from '@/components/messages/ConnectionBanner';
import { ConversationFindBar } from '@/components/messages/ConversationFindBar';
import {
  buildReplyPromptPrefix,
  makeReplyExcerpt,
  scrollToAndHighlightMessage,
  type QuotedReplyRef,
} from '@/lib/quotedReplies';
import { chatScrollKey, readConversationScroll, saveConversationScroll } from '@/lib/scrollMemory';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import PermissionInline from '@/components/permissions/PermissionInline';
import WelcomeBackCard, { type WelcomeBackData } from '@/components/chat/WelcomeBackCard';
import { AtSign, Camera, Columns2, Eye, FileUp, ImagePlus, PanelRight, Phone, Plus, Sparkles, Waypoints } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatShortcut, useShellStore } from '@/stores/shellStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useThemeStore } from '@/stores/themeStore';
import { TopoContourCanvas } from '@/components/chat/TopoContourCanvas';
import { NewChatHero, NewChatStarterDeck } from '@/components/chat/NewChatStage';
import { CompanionOrbDock } from '@/components/shell/CompanionOrb';
const LazyAlpinePaintingCanvas = React.lazy(() => import('@/components/frontdoor/AlpinePaintingCanvas'));
import { HarnessLogo, harnessHasLogo, harnessIdFromRuntimeId } from '@/components/shell/HarnessLogo';
import LandingAmbient from '@/components/chat/LandingAmbient';
import AgentErroredCard from '@/components/states/AgentErroredCard';
import ArtifactChip, { StreamingArtifactChip } from '@/components/canvas/ArtifactChip';
import { useArtifactStore } from '@/stores/artifactStore';
import { useCanvasStore } from '@/stores/canvasStore';
import { useAttachmentStore, type Attachment } from '@/stores/attachmentStore';
import type { Message, MessageAttachment as PersistedAttachment } from '@/stores/threadStore';
import SubAgentRow from '@/components/subagents/SubAgentRow';
import { useSubAgentStore } from '@/stores/subAgentStore';
import { useAgentConsultRealtime } from '@/hooks/useAgentConsultRealtime';
import { useLiveMindSync } from '@/hooks/useLiveMindSync';
import AgentDialogueChip from '@/components/agents/AgentDialogueChip';
import { consumeQueuedChatPrefill } from '@/lib/imessageHub';
import AgentForgeCard from '@/components/agents/AgentForgeCard';
import { shapeForAgent, GENESIS_POOL } from '@/lib/genesisShapes';
import { useAgentConsultStore, selectByThread as selectConsultsByThread } from '@/stores/agentConsultStore';
import { supabase } from '@/integrations/supabase/client';
import { parseEdgeError, friendlyMessage } from '@/lib/edgeError';
import { insertMessageWithFreshSession, isMessagePersistenceAuthError } from '@/lib/messagePersistence';
import {
  clearLandingChatTransitionFlag,
  consumeLandingAutosendFlag,
  consumeLandingHiddenHandoffFlag,
  readLandingChatTransitionFlag,
  readLandingPrompt,
} from '@/lib/guestChat';
import { getForgeProposalMetadata } from '@/lib/agentForge';
import {
  cancelCommonsProfileCuration,
  commitCommonsProfileCuration,
  getCommonsCurationProposalMetadata,
} from '@/lib/commonsCuration';
import CommonsProfileProposalCard from '@/components/commons/CommonsProfileProposalCard';
import { isAnonymousUser, resolveAccessTier, type ModelKeyStatus } from '@/lib/accessTier';
import { appendStreamingDelta } from '@/lib/streamingText';
import { extractStreamingArtifacts } from '@/lib/streamingArtifacts';
import {
  normalizeStreamComparableContent,
  shouldHideStreamingMirrorMessage,
} from '@/lib/streamingMirror';
import { looksLikeSimulationTurnRequest, withClientSimulationTurnDirective } from '@/lib/simulationTurnIntent';
import CanvasPane from '@/components/canvas/CanvasPane';
import {
  CHAT_MODEL_OPTIONS,
  DEFAULT_CHAT_MODEL,
  defaultRuntimeForAgent,
  getChatModelCapabilities,
  getChatModelLabel,
  getChatModelReasoningEfforts,
  getReasoningEffortLabel,
  normalizeChatModelReasoningEffort,
  normalizeChatTargetPreference,
  normalizeThreadRuntimeMode,
  type ReasoningEffort,
} from '@/lib/chatRuntime';
import { clearHighlightCache } from '@/components/rich/highlightCache';
import {
  chatDraftKey,
  clearConversationDraft,
  readConversationDraft,
  writeConversationDraft,
} from '@/lib/draftStore';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  getChatAttachmentAccept,
  isChatAttachmentSupported,
  MAX_CHAT_ATTACHMENT_BYTES,
  MAX_CHAT_ATTACHMENTS,
} from '@/lib/chatAttachments';
import {
  bindChatAttachments,
  cancelChatAttachment,
  descriptorToLegacyAttachment,
  retryChatAttachment,
  uploadChatAttachment,
} from '@/lib/attachmentApi';
import { STREAM_SNAPSHOT_INTERVAL_MS } from '@/lib/chatPerformance';
import { connectedChatRequest, isConnectedChat, readConnectedChatStream, requiresOpenRouterKey } from '@/lib/connectedChat';
import {
  DEFAULT_STREAMING_TEXT_EFFECT,
  inkAnnotations,
  inkMayHold,
  openInkLinkStart,
  plainExpressionTail,
  plainExpressionText,
  useStreamingWordEffect,
} from '@/lib/ink';

/* The voice-call engine is large; fetch it only when a call is started. */
const LiveCallOverlay = React.lazy(() =>
  import('@/components/voice/LiveCallOverlay').then((m) => ({ default: m.LiveCallOverlay })),
);

/* ─── Smooth word-clock streaming text component ───
 * Withholds incomplete `[words](ink:...` / `[words](color:...` tails via
 * `openInkLinkStart()` so raw syntax never flashes mid-stream, and drives
 * per-word arrival with `useStreamingWordEffect` (`bloom` default — zero blur
 * reflow, sticky spans after settle, `hold` pauses kept under Reduce Motion).
 */
function StreamingText({
  content,
  isStreaming,
  className,
  style,
  onSettled,
}: {
  content: string;
  isStreaming: boolean;
  className?: string;
  style?: React.CSSProperties;
  onSettled?: () => void;
}) {
  const richBodyRef = useRef<HTMLDivElement | null>(null);
  const settledFiredRef = useRef(false);

  // While streaming, hold back any unfinished `[words](ink:...` or `(color:...`
  // phrase (including nested `hsl(...)` parens) until its closing `)` arrives.
  const visibleContent = useMemo(() => {
    if (!isStreaming) return content;
    const openAt = openInkLinkStart(content);
    return openAt === -1 ? content : content.slice(0, openAt);
  }, [content, isStreaming]);

  const holds = useMemo(() => inkMayHold(visibleContent), [visibleContent]);
  const { wordSpans, effectAttribute } = useStreamingWordEffect(richBodyRef, {
    active: isStreaming,
    effect: DEFAULT_STREAMING_TEXT_EFFECT,
    holds,
  });

  const finished = !isStreaming && content.length > 0 && effectAttribute === undefined;

  // Notify parent once the word clock (and any `hold` / `linger` / settle grace)
  // completes so the parent can swap seamlessly to the persisted row.
  useEffect(() => {
    if (!finished) {
      settledFiredRef.current = false;
      return undefined;
    }
    const t = window.setTimeout(() => {
      if (!settledFiredRef.current) {
        settledFiredRef.current = true;
        onSettled?.();
      }
    }, 60);
    return () => window.clearTimeout(t);
  }, [finished, onSettled]);

  return (
    <div className={className} style={style}>
      <RichBody
        source={visibleContent}
        streaming={isStreaming}
        freshFade
        contentRef={richBodyRef}
        streamWordSpans={wordSpans}
        streamEffectAttribute={effectAttribute}
        suppressArtifactFences
      />
    </div>
  );
}

/* ─── Static message renderer (delegates to RichBody for unified styling) ─── */
function MessageContent({ content }: { content: string }) {
  return <RichBody source={content} />;
}

/* ─── Live artifacts extracted from the in-progress stream ───
   Memoized + isolated so the per-render scan only re-runs when the stream
   content (or thread/user) actually changes — not on every unrelated ChatView
   re-render (input keystrokes, scroll, focus, drag state, etc.). */
const StreamingArtifacts = React.memo(function StreamingArtifacts({
  content,
  threadId,
  userId,
}: {
  content: string;
  threadId: string;
  userId: string;
}) {
  const artifacts = useMemo(
    () => extractStreamingArtifacts(content, { threadId, userId }),
    [content, threadId, userId],
  );
  return (
    <>
      {artifacts.map((art) => (
        <StreamingArtifactChip key={art.id} artifact={art} />
      ))}
    </>
  );
});

function getAgentDisplayName(agentId: string | null | undefined, names: Map<string, string>) {
  if (!agentId) return 'Luca';
  const fromStore = names.get(agentId);
  if (fromStore) return fromStore;
  if (agentId === 'guardian' || agentId === 'observer') return 'Observer';
  return agentId.charAt(0).toUpperCase() + agentId.slice(1);
}

function LucaOnlyPill({
  label = 'luca',
  title = 'Talking to Luca',
}: {
  label?: string;
  title?: string;
}) {
  return (
    <button type="button" className="agent-pill targeted luca-only-pill" title={title} aria-label={title}>
      {label}
    </button>
  );
}

/* ─── Agent trace formatting for reasoning disclosure ─── */
function compactTraceValue(value: unknown, max = 180): string {
  if (value == null) return '';
  const raw = typeof value === 'string' ? value : JSON.stringify(value);
  const compact = raw.replace(/\s+/g, ' ').trim();
  return compact.length > max ? `${compact.slice(0, max)}...` : compact;
}

function humanToolName(tool: unknown): string {
  if (tool === 'run_code') return 'cloud workspace';
  return String(tool || 'tool').replace(/_/g, ' ');
}

const IMAGE_GENERATION_TOOLS = new Set([
  'generate_image',
  'edit_image',
  'anima-image-create',
  'anima-image-edit',
]);

type MediaGenAspectRatio = NonNullable<MediaGeneratingCardProps['aspectRatio']>;

type StreamingMediaGenState = {
  id: string;
  threadId: string;
  mode: 'create' | 'edit';
  status: 'generating' | 'error';
  prompt?: string;
  aspectRatio: MediaGenAspectRatio;
  errorMessage?: string;
  retryPrompt: string;
};

type CouncilPhase = 'idle' | 'voices' | 'deliberating' | 'speaking' | 'critiquing';

/**
 * Leaf streaming bubble — subscribes directly to `useStreamBufferStore` so
 * high-frequency token updates never re-render `ChatView` or mounted
 * `<MessageItem />` rows.
 */
const StreamingTurnRow = React.memo(function StreamingTurnRow({
  isStreaming,
  lingeringStream,
  lingeringThinking,
  turnTime,
  showTimestamps,
  showThinking,
  isDesktopShell,
  isMultiAgentThread,
  currentResponderLabel,
  activeStreamingHarness,
  councilPhase,
  streamingProposersCount,
  streamingCrosstalkCount,
  streamingVariantsCount,
  streamingMediaGen,
  currentThreadId,
  userId,
  onRetryMediaGen,
  onSettled,
}: {
  isStreaming: boolean;
  lingeringStream: string | null;
  lingeringThinking: string | null;
  turnTime: string;
  showTimestamps: boolean;
  showThinking: boolean;
  isDesktopShell: boolean;
  isMultiAgentThread: boolean;
  currentResponderLabel: string;
  activeStreamingHarness: ReturnType<typeof harnessIdFromRuntimeId>;
  councilPhase: CouncilPhase;
  streamingProposersCount: number;
  streamingCrosstalkCount: number;
  streamingVariantsCount: number;
  streamingMediaGen: StreamingMediaGenState | null;
  currentThreadId: string | null;
  userId: string | null;
  onRetryMediaGen: () => void;
  onSettled: () => void;
}) {
  const streamingContent = useStreamBufferStore((s) => s.content);
  const streamingThinking = useStreamBufferStore((s) => s.thinking);

  if (!isStreaming && !lingeringStream) return null;

  const displayContent = streamingContent || lingeringStream || '';
  const displayThinking = isStreaming ? streamingThinking : (lingeringThinking || streamingThinking || '');

  const isCouncilActive =
    councilPhase !== 'idle' ||
    streamingProposersCount > 0 ||
    streamingCrosstalkCount > 0 ||
    streamingVariantsCount > 0;

  let reasoningNode: React.ReactNode = null;
  if ((isStreaming || Boolean(lingeringStream)) && showThinking) {
    if (!isStreaming) {
      // Keep ReasoningBlock mounted during lingering handover so the reply
      // never jumps upward ~36px before the saved MessageItem swaps in.
      if (displayThinking) {
        reasoningNode = <ReasoningBlock content={displayThinking} state="complete" />;
      }
    } else {
      let councilLabel: string | null = null;
      if (isCouncilActive) {
        if (councilPhase === 'speaking' || streamingContent) {
          councilLabel = 'speaking…';
        } else if (councilPhase === 'critiquing') {
          councilLabel = 'reviewing…';
        } else if (councilPhase === 'deliberating') {
          councilLabel = 'deliberating…';
        } else if (councilPhase === 'voices' || streamingProposersCount > 0) {
          const n = streamingProposersCount || streamingVariantsCount;
          councilLabel = n > 0 ? `${n}/3 voices…` : 'voices weighing in…';
        } else {
          councilLabel = 'thinking…';
        }
      }
      const showInSingleMode = !streamingContent || Boolean(streamingThinking);
      if (isCouncilActive || showInSingleMode) {
        const state: ReasoningBlockState =
          streamingContent && streamingThinking
            ? 'settling'
            : streamingThinking
              ? 'streaming'
              : 'waiting';
        reasoningNode = (
          <ReasoningBlock
            content={streamingThinking || ''}
            state={state}
            customLabel={councilLabel}
          />
        );
      }
    }
  }

  return (
    <div
      className="msg-row msg-row--streaming"
      style={isDesktopShell ? undefined : { animation: 'msgEnter var(--dur-settle) var(--ease-premium) both' }}
    >
      {(!isDesktopShell || isMultiAgentThread) ? (
        <div className="msg-sidehead">
          {showTimestamps && (
            <div className="msg-time">{turnTime}</div>
          )}
          <div className="msg-author">
            <span>{currentResponderLabel}</span>
            {isDesktopShell && harnessHasLogo(activeStreamingHarness) ? (
              <HarnessLogo
                harness={activeStreamingHarness}
                size={12}
                className="luca-message-runtime"
              />
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="msg-body">
        {reasoningNode}

        {isDesktopShell && streamingMediaGen && (!currentThreadId || streamingMediaGen.threadId === currentThreadId) && (
          <div style={{ margin: '6px 0 10px' }}>
            <MediaGeneratingCard
              key={streamingMediaGen.id}
              kind="image"
              status={streamingMediaGen.status}
              label={streamingMediaGen.mode === 'edit' ? 'Editing image…' : 'Creating image…'}
              prompt={streamingMediaGen.prompt}
              aspectRatio={streamingMediaGen.aspectRatio}
              errorMessage={streamingMediaGen.errorMessage}
              onRetry={streamingMediaGen.status === 'error' ? onRetryMediaGen : undefined}
            />
          </div>
        )}

        {displayContent && (
          <StreamingText
            content={displayContent}
            isStreaming={isStreaming}
            style={{
              fontSize: 'var(--text-reading, 1rem)',
              lineHeight: isDesktopShell ? 'var(--type-body-leading, 1.58)' : 1.62,
              color: isDesktopShell ? 'hsl(var(--mn-ink) / 0.94)' : 'var(--text-body)',
            }}
            onSettled={onSettled}
          />
        )}

        {displayContent && currentThreadId && userId && (
          <StreamingArtifacts
            content={displayContent}
            threadId={currentThreadId}
            userId={userId}
          />
        )}

        {isDesktopShell && displayContent ? (
          <div className="msg-actions msg-actions--room" aria-hidden="true">
            <span className="msg-trace-button">&nbsp;</span>
          </div>
        ) : null}
      </div>
    </div>
  );
});

function isImageGenerationTool(tool: unknown): tool is string {
  return typeof tool === 'string' && IMAGE_GENERATION_TOOLS.has(tool);
}

function isImageEditTool(tool: string): boolean {
  return tool === 'edit_image' || tool === 'anima-image-edit';
}

function mapImageAspectRatio(raw: unknown): MediaGenAspectRatio {
  if (typeof raw !== 'string') return '4 / 3';
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'square' || normalized === '1:1' || normalized === '1 / 1') return '1 / 1';
  if (
    normalized === 'portrait'
    || normalized === '3:4'
    || normalized === '3 / 4'
    || normalized === '2:3'
    || normalized === '9:16'
  ) {
    return '3 / 4';
  }
  if (normalized === 'landscape' || normalized === '16:9' || normalized === '16 / 9') return '16 / 9';
  return '4 / 3';
}

function parseImageToolError(output: unknown, explicitError?: unknown): string | null {
  if (typeof explicitError === 'string' && explicitError.trim()) {
    return explicitError.trim();
  }
  if (output && typeof output === 'object') {
    const record = output as { ok?: unknown; error?: unknown; message?: unknown };
    if (typeof record.error === 'string' && record.error.trim()) return record.error.trim();
    if (record.ok === false) {
      return typeof record.message === 'string' && record.message.trim()
        ? record.message.trim()
        : 'Couldn’t generate image.';
    }
    return null;
  }
  if (typeof output === 'string') {
    const trimmed = output.trim();
    if (!trimmed) return null;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        return parseImageToolError(parsed);
      }
    } catch {
      const errorMatch = /^\{\s*(?:"ok"\s*:\s*false\s*,\s*)?"error"\s*:\s*"([^"]+)"/.exec(trimmed);
      if (errorMatch?.[1]) return errorMatch[1];
      if (/^\{\s*"ok"\s*:\s*false\b/.test(trimmed)) return 'Couldn’t generate image.';
    }
  }
  return null;
}

function agentTraceLine(data: any): string | null {
  if (!data || typeof data !== 'object') return null;
  const tool = humanToolName(data.tool);
  if (data.type === 'agent_runtime') {
    return null;
  }
  if (data.type === 'tool_progress') {
    return typeof data.text === 'string' ? data.text : `${tool} is running.`;
  }
  if (data.type === 'tool_start') {
    if (data.tool === 'memory_read') return 'Checking continuity and memory context.';
    if (data.tool === 'web_search' || data.tool === 'read_url') return null;
    return `Using ${tool}.`;
  }
  if (data.type === 'tool_result') {
    const output = compactTraceValue(data.output);
    return output ? `${tool} finished: ${output}` : `${tool} finished.`;
  }
  return null;
}

/* ─── Multi-model helpers ─── */
function isMultiModelThinking(thinkingContent: string): boolean {
  try {
    const parsed = JSON.parse(thinkingContent);
    return parsed?.type === 'multi_model' && Array.isArray(parsed?.variants);
  } catch { return false; }
}

function parseMultiModelVariants(thinkingContent: string): Array<{ model: string; content: string }> {
  try {
    const parsed = JSON.parse(thinkingContent);
    if (parsed?.type === 'multi_model' && Array.isArray(parsed?.variants)) {
      return parsed.variants;
    }
  } catch {
    // Thinking content can be legacy plain text.
  }
  return [];
}

/* ─── Live activity context strip ───
 * Renders SubAgentRow + AgentDialogueChip when either has live state for
 * the active thread. Otherwise returns null so the conversation starts
 * flush against the natural top of the message column. */
function ContextStrip() {
  const subAgents = useSubAgentStore((s) => s.agents);
  const currentThreadId = useThreadStore((s) => s.currentThreadId);
  const consults = useAgentConsultStore(selectConsultsByThread(currentThreadId));
  const hasSubAgents = useMemo(
    () => !!currentThreadId && Object.values(subAgents).some((a) => a.parentAgent === 'luca' && a.threadId === currentThreadId),
    [subAgents, currentThreadId],
  );
  if (!hasSubAgents && consults.length === 0) return null;
  return (
    <div
      style={{
        marginBottom: 16,
        display: 'flex',
        flexWrap: 'wrap',
        gap: 12,
        alignItems: 'center',
      }}
    >
      <SubAgentRow parentAgent="luca" threadId={currentThreadId} />
      <AgentDialogueChip />
    </div>
  );
}

function formatChatDayKey(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatChatDayLabel(iso?: string | null): string {
  if (!iso) return 'Today';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Today';
  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
  if (sameDay(date, now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return 'Yesterday';
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/**
 * Day divider: bare text at rest in the reading flow, gathering frosted glass
 * pill over 160ms strictly when `[data-stuck="true"]` at the top scroll edge.
 */
function StickyDayDivider({
  label,
  scrollRootRef,
}: {
  label: string;
  scrollRootRef: React.RefObject<HTMLDivElement | null>;
}) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const root = scrollRootRef.current;
    const sentinel = sentinelRef.current;
    if (!root || !sentinel || typeof IntersectionObserver === 'undefined') {
      setStuck(false);
      return undefined;
    }
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const rootTop = entry.rootBounds?.top ?? 0;
        setStuck(!entry.isIntersecting && entry.boundingClientRect.top < rootTop + 16);
      },
      { root, threshold: 0 },
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, [scrollRootRef, label]);

  return (
    <>
      <div ref={sentinelRef} className="poly-day-sentinel" aria-hidden="true" />
      <div className="poly-day-pill-wrap" data-day-stuck={stuck ? 'true' : undefined}>
        <span className="poly-day-pill" data-stuck={stuck ? 'true' : undefined}>
          {label}
        </span>
      </div>
    </>
  );
}

/* ─── Main ChatView ─── */

/**
 * Does this browser auto-size a textarea from its content? Cached once: the
 * answer cannot change for the life of the page, and the composer asks on
 * every keystroke.
 */
let fieldSizingSupport: boolean | null = null;
function supportsFieldSizing(): boolean {
  if (fieldSizingSupport === null) {
    fieldSizingSupport =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('field-sizing', 'content');
  }
  return fieldSizingSupport;
}

type FirstTurnHandoff = {
  id: string;
  text: string;
  agentLabel: string;
  attachmentCount: number;
  startedAt: string;
};

type ChatRetryTarget = {
  runtimeMode: 'classic' | 'agent';
  modelId: string;
  agentId: string;
  targetLabel: string;
  reasoningEffort: ReasoningEffort;
};

type SendMessageOptions = {
  text?: string;
  reading?: string;
  onSaved?: () => void;
  attachments?: PersistedAttachment[];
  hiddenHandoff?: boolean;
  target?: ChatRetryTarget;
  turnOverride?: boolean;
  existingUserMessageId?: string;
  threadIdOverride?: string;
  queuedMentions?: ResolvedInlineChatMention[];
  connectedUserMessageId?: string;
  onConnectedRecovery?: () => void;
  replyTo?: QuotedReplyRef | null;
};

interface ChatViewProps {
  preview?: PreviewChat;
  compact?: CompactChat;
}

function CompactChatRender({
  compact,
  isStreaming,
  changing,
  baseProps,
}: {
  compact: CompactChat;
  isStreaming: boolean;
  changing: boolean;
  baseProps: Omit<Parameters<CompactChat['render']>[0], 'response'>;
}) {
  const compactStreamingContent = useStreamBufferStore((s) => s.content);
  return compact.render({
    ...baseProps,
    response: isStreaming && !changing ? compactStreamingContent : '',
  });
}

export default function ChatView({ preview, compact }: ChatViewProps = {}) {
  const local = import.meta.env.DEV ? preview : undefined;
  const { threadId: routeThreadId } = useParams();
  const threadId = compact ? compact.threadId : routeThreadId;
  const embedded = Boolean(compact);
  const onCreate = compact?.onCreate;
  const routeState = useLocation().state;
  const draftAgent = compact?.agentId ?? (!threadId && typeof routeState?.commonsChatAgent === 'string'
    ? routeState.commonsChatAgent as string : undefined);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const setSidebarVisible = useSidebarStore((s) => s.setVisible);
  const sidebarVisible = useSidebarStore((s) => s.visible);

  const [landingThreadEnter] = useState(() => !draftAgent && !local && readLandingChatTransitionFlag());

  // iOS Safari keyboard handling: with `interactive-widget=resizes-content`
  // in the viewport meta + `100dvh` on the shell, the layout reflows
  // automatically when the keyboard opens. We just nudge the scroller
  // back to the bottom on resize so the latest message stays visible.
  React.useEffect(() => {
    if (!isMobile || embedded) return;
    const vv = window.visualViewport;
    if (!vv) return;
    let rafId = 0;
    const onResize = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        if (!userPinnedRef.current) return;
        const scroller = scrollRef.current ?? (document.querySelector('.chat-scroll-area') as HTMLElement | null);
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      });
    };
    vv.addEventListener('resize', onResize);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      vv.removeEventListener('resize', onResize);
    };
  }, [isMobile, embedded]);

  React.useLayoutEffect(() => {
    if (landingThreadEnter && !isMobile) {
      setSidebarVisible(false);
    }
    if (!landingThreadEnter) return;
    const timeout = window.setTimeout(() => clearLandingChatTransitionFlag(), 900);
    return () => window.clearTimeout(timeout);
  }, [landingThreadEnter, isMobile, setSidebarVisible]);

  // Reactive viewport-aware sphere size for mobile. Scales with both width
  // and height so the field always has a comfortable margin and never
  // collides with the app bar / wordmark / composer.
  const [mobileFieldSize, setMobileFieldSize] = React.useState(() => {
    if (typeof window === 'undefined') return 320;
    const w = window.innerWidth;
    const h = window.innerHeight;
    return Math.max(220, Math.min(460, Math.min(w * 0.88, h * 0.48)));
  });
  React.useEffect(() => {
    if (!isMobile) return;
    let rafId = 0;
    const recompute = () => {
      const vv = window.visualViewport;
      const w = vv?.width ?? window.innerWidth;
      const h = vv?.height ?? window.innerHeight;
      const next = Math.round(Math.max(220, Math.min(460, Math.min(w * 0.88, h * 0.48))));
      setMobileFieldSize((prev) => (prev === next ? prev : next));
    };
    const scheduleRecompute = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        recompute();
      });
    };
    recompute();
    window.addEventListener('resize', scheduleRecompute);
    window.visualViewport?.addEventListener('resize', scheduleRecompute);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleRecompute);
      window.visualViewport?.removeEventListener('resize', scheduleRecompute);
    };
  }, [isMobile]);

  const user = useAuthStore((s) => s.user);
  const tokenGateStatus = useTokenGateStore((s) => s.status);
  // Narrow selectors — streaming tokens live in isolated `useStreamBufferStore`
  // consumed by leaf `<StreamingTurnRow />`, so per-token updates never re-render
  // `ChatView` or any mounted `<MessageItem />`.
  const messages = useThreadStore((s) => s.messages);
  const currentThreadId = useThreadStore((s) => s.currentThreadId);
  const isStreaming = useThreadStore((s) => s.isStreaming);
  const threads = useThreadStore((s) => s.threads);
  const loadMessages = useThreadStore((s) => s.loadMessages);
  const loadOlderMessages = useThreadStore((s) => s.loadOlderMessages);
  const syncLatestMessages = useThreadStore((s) => s.syncLatestMessages);
  const hasOlderMessages = useThreadStore((s) => s.hasOlderMessages);
  const loadingOlderMessages = useThreadStore((s) => s.loadingOlderMessages);
  const realtimeDegraded = useThreadStore((s) => s.realtimeDegraded);
  const subscribeMessages = useThreadStore((s) => s.subscribeMessages);
  const setCurrentThread = useThreadStore((s) => s.setCurrentThread);
  const createThread = useThreadStore((s) => s.createThread);
  const addMessage = useThreadStore((s) => s.addMessage);
  const patchMessage = useThreadStore((s) => s.patchMessage);
  const editMessage = useThreadStore((s) => s.editMessage);
  const removeMessage = useThreadStore((s) => s.removeMessage);
  const setStreaming = useThreadStore((s) => s.setStreaming);
  const loadThreads = useThreadStore((s) => s.loadThreads);

  // Coalesce streaming token writes to at most 1 RAF/frame; flush synchronously on done/reset.
  const pendingStreamContentRef = useRef('');
  const pendingStreamThinkingRef = useRef('');
  const streamFlushRafRef = useRef(0);
  const scheduleStreamBufferUpdate = useCallback((nextContent: string, nextThinking: string) => {
    pendingStreamContentRef.current = nextContent;
    pendingStreamThinkingRef.current = nextThinking;
    if (streamFlushRafRef.current) return;
    streamFlushRafRef.current = window.requestAnimationFrame(() => {
      streamFlushRafRef.current = 0;
      useStreamBufferStore.getState().setBoth(
        pendingStreamContentRef.current,
        pendingStreamThinkingRef.current,
      );
    });
  }, []);
  const flushStreamBufferNow = useCallback((nextContent: string, nextThinking: string) => {
    if (streamFlushRafRef.current) {
      window.cancelAnimationFrame(streamFlushRafRef.current);
      streamFlushRafRef.current = 0;
    }
    pendingStreamContentRef.current = nextContent;
    pendingStreamThinkingRef.current = nextThinking;
    useStreamBufferStore.getState().setBoth(nextContent, nextThinking);
  }, []);
  useEffect(() => () => {
    if (streamFlushRafRef.current) {
      window.cancelAnimationFrame(streamFlushRafRef.current);
      streamFlushRafRef.current = 0;
    }
  }, []);
  const updateThreadAgent = useThreadStore((s) => s.updateThreadAgent);
  const updateThreadSelectedModel = useThreadStore((s) => s.updateThreadSelectedModel);
  const setGuideOpen = useLucaGuideStore((s) => s.setOpen);
  const loadArtifacts = useArtifactStore((s) => s.loadForThread);
  const addLocalArtifacts = useArtifactStore((s) => s.addLocalArtifacts);
  const artifactsByThread = useArtifactStore((s) => s.byThread);
  const canvasWidth = useCanvasStore((s) => s.width);
  const canvasIsOpen = useCanvasStore((s) => s.isOpen);
  const canvasFullscreen = useCanvasStore((s) => s.fullscreen);
  const openCanvas = useCanvasStore((s) => s.open);
  const closeCanvas = useCanvasStore((s) => s.close);
  const markCanvasSeen = useCanvasStore((s) => s.markSeen);
  // Set true right before reloading artifacts after a finished turn, so the
  // canvas auto-opens for a freshly-created artifact (but not on thread revisit).
  const justStreamedRef = useRef(false);
  const threadArtifacts = useMemo(
    () => currentThreadId ? (artifactsByThread[currentThreadId] || []) : [],
    [artifactsByThread, currentThreadId],
  );
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const agents = useAgentSettingsStore((s) => s.agents);
  const availableScopeAgents = useAgentScopeStore((s) => s.availableAgents);
  const projects = useProjectStore((s) => s.projects);
  const agentsLoading = useAgentSettingsStore((s) => s.loading);
  const loadAgentSettings = useAgentSettingsStore((s) => s.load);
  const currentThread = useMemo(
    () => threads.find((t) => t.id === currentThreadId),
    [threads, currentThreadId],
  );
  useEffect(() => {
    if (!embedded && currentThread?.funding_mode === 'account_credits') navigate(`/chat/credits/${currentThread.id}`, { replace: true });
  }, [currentThread?.id, currentThread?.funding_mode, navigate, embedded]);
  const connectedChatActive = isConnectedChat(currentThread);
  const threadMetadataPending = !!currentThreadId && !currentThread;
  const showThinking = useSettingsStore((s) => s.show_thinking);
  const showTimestamps = useSettingsStore((s) => s.show_timestamps);
  const defaultModel = useSettingsStore((s) => s.default_model);
  const defaultEffort = useSettingsStore((s) => s.reasoning_effort);
  const updateSetting = useSettingsStore((s) => s.updateSetting);
  const setLastChatTarget = useSettingsStore((s) => s.setLastChatTarget);
  const settingsLoaded = useSettingsStore((s) => s.loaded);
  const persistedLastTargetKind = useSettingsStore((s) => s.last_chat_target_kind);
  const persistedLastTargetId = useSettingsStore((s) => s.last_chat_target_id);
  const draftMind = draftAgent && !threadId
    ? agents.find((a) => a.id === draftAgent && isModelMindConfig(a))
    : undefined;
  const initialTarget = draftMind?.model
    ? { kind: 'model' as const, id: draftMind.model }
    : draftAgent ? { kind: 'agent' as const, id: draftAgent } : normalizeChatTargetPreference(
    useSettingsStore.getState().last_chat_target_kind,
    useSettingsStore.getState().last_chat_target_id || useSettingsStore.getState().landing_agent_id,
    useSettingsStore.getState().default_model || DEFAULT_CHAT_MODEL,
  );
  const [pendingTargetKind, setPendingTargetKind] = useState<'agent' | 'model'>(initialTarget.kind);
  const [pendingAgentId, setPendingAgentId] = useState<string>(() => {
    if (initialTarget.kind !== 'agent') return 'luca';
    if (draftAgent) return draftAgent;
    if (initialTarget.id === 'luca' || initialTarget.id === 'anima' || initialTarget.id === 'vektor') {
      return initialTarget.id;
    }
    const knownAgents = useAgentSettingsStore.getState().agents;
    return knownAgents.some((a) => a.id === initialTarget.id) ? initialTarget.id : 'luca';
  });
  const [pendingChatModelId, setPendingChatModelId] = useState(() => (
    initialTarget.kind === 'model' ? initialTarget.id : useSettingsStore.getState().default_model || DEFAULT_CHAT_MODEL
  ));
  const [pendingProjectId, setPendingProjectId] = useState<string | null>(null);
  const [agentSettingsLoadedForUser, setAgentSettingsLoadedForUser] = useState<string | null>(null);
  const activeAgentId = currentThread?.agent_id || compact?.agentId || pendingAgentId;

  const persistChatTarget = useCallback((target: ChatTarget) => {
    void setLastChatTarget(target);
  }, [setLastChatTarget]);

  const pendingPromptAutosendRef = useRef<string | null>(null);

  // Honor `/chat?agent=<id>`, `/chat?project=<id>`, and `/chat?prompt=<text>`
  // draft deep links without eagerly creating empty "New conversation" DB rows.
  useEffect(() => {
    // Commons URLs are untrusted chat input. Even a prompt/agent/autosend
    // query on a shared post must have no effect on the private composer.
    if (embedded) return;
    if (threadId) {
      setPendingProjectId(null);
      return;
    }
    const requestedAgent = searchParams.get('agent')?.trim() || '';
    const requestedProject = resolvePendingProjectId(searchParams, false);
    const requestedPrompt = searchParams.get('prompt')?.trim() || '';
    const wantsAutosend = searchParams.get('autosend') === '1';
    // An agent-only or plain chat draft explicitly leaves any prior project.
    setPendingProjectId(requestedProject);
    if (!requestedAgent && !requestedProject && !requestedPrompt) return;

    if (requestedAgent) {
      const matchedConfig = agents.find((a) => a.id === requestedAgent);
      const treatsAsModelMind = isModelMindId(requestedAgent) || isModelMindConfig(matchedConfig);
      if (treatsAsModelMind) {
        const resolvedModel =
          matchedConfig?.model
          || CHAT_MODEL_OPTIONS.find((opt) => resolveModelMindId(opt.id) === requestedAgent)?.id
          || DEFAULT_CHAT_MODEL;
        setPendingTargetKind('model');
        setPendingChatModelId(resolvedModel);
        setPendingAgentId('luca');
        persistChatTarget({ kind: 'model', id: resolvedModel });
      } else {
        setPendingTargetKind('agent');
        setPendingAgentId(requestedAgent);
        persistChatTarget({ kind: 'agent', id: requestedAgent });
      }
      setEnsembleArmed(false);
      setEnsembleLocked(false);
    }

    if (requestedPrompt) {
      setInput(requestedPrompt);
      if (wantsAutosend) {
        pendingPromptAutosendRef.current = requestedPrompt;
      }
    }

    const next = new URLSearchParams(searchParams);
    next.delete('agent');
    next.delete('prompt');
    next.delete('autosend');
    // Keep project ownership in the draft URL until the first message creates
    // its thread, so a later agent-only or plain draft can explicitly clear it.
    setSearchParams(next, { replace: true });
  }, [embedded, threadId, searchParams, setSearchParams, agents, persistChatTarget]);
  // NOTE: ensemble is intentionally NOT read from settings here. The composer
  // toggle (⌘E / shift-click) is the sole source of truth so the visual state
  // always matches reality. The Settings page's `multi_model_enabled` row is
  // preserved for future use but does not auto-arm the composer.

  const [landingHiddenHandoff] = useState(() => !draftAgent && !local && consumeLandingHiddenHandoffFlag());
  const [landingInitialPrompt] = useState(() => local || draftAgent ? '' : readLandingPrompt());
  const hiddenLandingPromptRef = useRef(landingHiddenHandoff ? landingInitialPrompt : '');
  const activeDraftKey = (local ? 'preview:' + local.actor + ':' : '') + (
    !threadId && draftAgent ? `chat:commons:${user?.id ?? 'local'}:${draftAgent}` : chatDraftKey(threadId ?? null)
  );
  const [input, setInput] = useState(() => {
    if (landingHiddenHandoff) return '';
    if (landingInitialPrompt) return landingInitialPrompt;
    return readConversationDraft(activeDraftKey);
  });
  const draftKeyRef = useRef(activeDraftKey);
  const [forgeBusyById, setForgeBusyById] = useState<Record<string, boolean>>({});
  const [forgeErrorById, setForgeErrorById] = useState<Record<string, string | null>>({});
  const [curationBusyById, setCurationBusyById] = useState<Record<string, boolean>>({});
  const [curationErrorById, setCurationErrorById] = useState<Record<string, string | null>>({});
  const [landingAutosend] = useState(() => !draftAgent && !local && consumeLandingAutosendFlag());
  const [focused, setFocused] = useState(false);
  const [replyTarget, setReplyTarget] = useState<QuotedReplyRef | null>(null);
  const replyTargetRef = useRef<QuotedReplyRef | null>(null);
  replyTargetRef.current = replyTarget;
  const [editingMessage, setEditingMessage] = useState<{ id: string; original: string } | null>(null);
  const scrollRestoredThreadRef = useRef<string | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findIndex, setFindIndex] = useState(0);
  const [firstTurnHandoff, setFirstTurnHandoff] = useState<FirstTurnHandoff | null>(null);
  const [composerSending, setComposerSending] = useState(false);
  const [liveCallOpen, setLiveCallOpen] = useState(false);
  const lastSpokenIdRef = useRef<string | null>(null);
  const [alcoveOpen, setAlcoveOpen] = useState(false);
  const [composerCaret, setComposerCaret] = useState(0);
  const [attachedTokens, setAttachedTokens] = useState<ComposerAttachedToken[]>([]);
  const [paletteDismissedAt, setPaletteDismissedAt] = useState<number | null>(null);
  const [paletteIndex, setPaletteIndex] = useState(0);
  const pendingTriggerFocusRef = useRef<number | null>(null);
  const paletteListboxId = 'poly-composer-token-palette';
  const paletteEnabled = isDesktopShell && !alcoveOpen && !connectedChatActive;
  const agentSkills = useAgentSkills(!embedded && isDesktopShell && !alcoveOpen);
  const [thinkingEffort, setThinkingEffort] = useState<ReasoningEffort>(defaultEffort || 'medium');
  // Ensemble skill: armed = next message only; locked = persistent until toggled off
  const [ensembleArmed, setEnsembleArmed] = useState(false);
  const [ensembleLocked, setEnsembleLocked] = useState(false);
  const rawEnsembleActive = ensembleArmed || ensembleLocked;
  const [modelKeyStatus, setModelKeyStatus] = useState<ModelKeyStatus>('checking');
  const accessTier = useMemo(
    () => resolveAccessTier({ user, modelKeyStatus, gateStatus: tokenGateStatus }),
    [user, modelKeyStatus, tokenGateStatus],
  );
  const byokEnabled = accessTier === 'byok';
  const ensembleActive = !connectedChatActive && byokEnabled && rawEnsembleActive;
  const threadRuntimeMode = currentThread
    ? normalizeThreadRuntimeMode(currentThread.runtime_mode, 'agent')
    : (pendingTargetKind === 'model' ? 'classic' : defaultRuntimeForAgent(activeAgentId));
  const selectedChatModel = currentThread?.selected_model || pendingChatModelId || defaultModel || DEFAULT_CHAT_MODEL;
  const supportedReasoningEfforts = useMemo(
    () => getChatModelReasoningEfforts(selectedChatModel),
    [selectedChatModel],
  );
  const effectiveThinkingEffort = normalizeChatModelReasoningEffort(selectedChatModel, thinkingEffort);
  const reasoningEffortFixed = supportedReasoningEfforts.length === 1;
  const classicChatActive = threadRuntimeMode === 'classic';
  const activeModelCapabilities = useMemo(
    () => classicChatActive ? getChatModelCapabilities(selectedChatModel) : null,
    [classicChatActive, selectedChatModel],
  );
  const activeAttachmentAccept = useMemo(
    () => getChatAttachmentAccept(activeModelCapabilities?.inputModalities),
    [activeModelCapabilities],
  );
  const effectiveRuntimeMode = classicChatActive ? 'classic' : 'agent';
  const activeMindAgentId = classicChatActive
    ? resolveModelMindId(selectedChatModel)
    : activeAgentId;
  const handleOpenActiveMindRoom = useCallback(() => {
    if (!activeMindAgentId) return;
    navigate(`/agents/${activeMindAgentId}`);
  }, [activeMindAgentId, navigate]);
  const activeMessageAgent = classicChatActive ? activeMindAgentId : activeAgentId;
  const memoryEnabled = currentThread?.memory_enabled !== false;

  // Dictation — Web Speech API → composer textarea. Final segments append
  // to `input` with a separating space. ExpressiveField listens for
  // `dictationListening` to flip into 'listening' state. The mic button
  // toggles via toggleDictation below.
  const {
    isListening: dictationListening,
    supported: dictationSupported,
    start: startDictation,
    stop: stopDictation,
  } = useDictation({
    onResult: (text, isFinal) => {
      if (!isFinal) return;
      const trimmed = text.trim();
      if (!trimmed) return;
      setInput((prev) => (prev ? `${prev.replace(/\s+$/, '')} ${trimmed}` : trimmed));
    },
  });
  const toggleDictation = useCallback(() => {
    if (dictationListening) stopDictation();
    else startDictation();
  }, [dictationListening, startDictation, stopDictation]);

  // Allow inline UI (e.g. ImageCard "Edit with prompt") to prefill the
  // composer and optionally auto-send. Listens for window event dispatched
  // from MediaLightbox/ImageCard.
  const sendMessageRef = useRef<((opts?: SendMessageOptions) => void) | null>(null);
  useEffect(() => {
    if (embedded) return;
    const queued = consumeQueuedChatPrefill();
    if (queued) setInput(queued);
    const onPrefill = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      const text: string = detail.text || '';
      if (!text) return;
      setInput(text);
      if (detail.autoSend) {
        setTimeout(() => { void sendMessageRef.current?.({ text }); }, 30);
      }
    };
    const onInsertPrompt = (e: Event) => {
      const text = String(((e as CustomEvent).detail as { text?: string } | undefined)?.text ?? '');
      if (!text.trim()) return;
      setInput((prev) => (prev.trim() ? `${prev.replace(/\s+$/, '')}\n\n${text}` : text));
      requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
    };
    const onJumpMessage = (e: Event) => {
      const mid = String(((e as CustomEvent).detail as { messageId?: string } | undefined)?.messageId ?? '');
      if (!mid) return;
      const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(mid) : mid;
      const node = document.querySelector<HTMLElement>(`[data-message-id="${escaped}"]`);
      if (!node) return;
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
      node.animate(
        [{ opacity: 0.55 }, { opacity: 1 }],
        { duration: 520, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    };
    window.addEventListener('luca:prefill-composer', onPrefill as EventListener);
    window.addEventListener('polyphonic:insert-prompt', onInsertPrompt as EventListener);
    window.addEventListener('polyphonic:jump-message', onJumpMessage as EventListener);
    return () => {
      window.removeEventListener('luca:prefill-composer', onPrefill as EventListener);
      window.removeEventListener('polyphonic:insert-prompt', onInsertPrompt as EventListener);
      window.removeEventListener('polyphonic:jump-message', onJumpMessage as EventListener);
    };
  }, [embedded]);
  // Observer enclave state. DB rows keep the legacy agent tag "guardian".
  const [guardianMessages, setGuardianMessages] = useState<Array<{ role: string; content: string; created_at?: string }>>([]);
  const [guardianStreaming, setGuardianStreaming] = useState(false);
  const [guardianStreamingContent, setGuardianStreamingContent] = useState('');
  const guardianScrollRef = useRef<HTMLDivElement>(null);
  const [streamingVariants, setStreamingVariants] = useState<Array<{ model: string; content: string; thinking?: string | null }>>([]);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  // Council (LLM-Council pattern) streaming state. Captures peer-rank judge output
  // and aggregate ordering as Stage 2 events arrive over SSE (legacy 'council' shape).
  type RankingEntry = { judge_model: string; raw_text: string; parsed_ranking: string[] };
  type AggregateEntry = { model: string; avg_rank: number; rankings_count: number };
  const [streamingRankings, setStreamingRankings] = useState<RankingEntry[]>([]);
  const [streamingAggregate, setStreamingAggregate] = useState<AggregateEntry[]>([]);
  // Council v2 streaming state — three character proposers + cross-pollination
  // + chairman verdict + critique. Final message hydrates these into
  // msg.metadata kind='council_v2'.
  type CouncilV2Character = 'luca' | 'anima' | 'vektor';
  type CouncilV2Proposer = { character: CouncilV2Character; content: string; thinking?: string | null };
  type CouncilV2Crosstalk = { character: CouncilV2Character; content: string; source?: string };
  type CouncilV2Critique = { voice_drift_detected: boolean; confidence: number; critique: string; suggested_revision: string | null };
  const [streamingProposers, setStreamingProposers] = useState<CouncilV2Proposer[]>([]);
  const [streamingCrosstalk, setStreamingCrosstalk] = useState<CouncilV2Crosstalk[]>([]);
  const [streamingVerdict, setStreamingVerdict] = useState<'synthesize' | 'diverge' | null>(null);
  const [streamingCritique, setStreamingCritique] = useState<CouncilV2Critique | null>(null);
  const [streamingRevised, setStreamingRevised] = useState<string | null>(null);
  const [councilPhase, setCouncilPhase] = useState<CouncilPhase>('idle');
  const [streamingMediaGen, setStreamingMediaGen] = useState<StreamingMediaGenState | null>(null);
  const pendingMediaRetryRef = useRef<string | null>(null);
  // Alive-feeling features
  const [welcomeBack, setWelcomeBack] = useState<WelcomeBackData | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const messageColumnRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeClientTurnIdRef = useRef<string | null>(null);
  const activeConnectedTurnRef = useRef(false);
  const activeConnectedUserMessageRef = useRef<string | null>(null);
  const cancelRequestedTurnIdRef = useRef<string | null>(null);
  const activeSendTargetRef = useRef<ChatRetryTarget | null>(null);
  const guardianAbortRef = useRef<AbortController | null>(null);
  const inputCaptureRef = useRef('');
  const sendInFlightRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const uploadBatchIdRef = useRef(crypto.randomUUID());
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const [desktopToolsOpen, setDesktopToolsOpen] = useState(false);
  const landingHandoffStartedAtRef = useRef(new Date().toISOString());
  // The full composer's file tray may still contain an unsent upload.
  const fullAttachments = useAttachmentStore((s) => s.pending);
  const pendingAttachments = useMemo(() => embedded ? [] : fullAttachments, [embedded, fullAttachments]);
  const addAttachments = useAttachmentStore((s) => s.add);
  const removeAttachment = useAttachmentStore((s) => s.remove);
  const clearAttachments = useAttachmentStore((s) => s.clear);
  const setAttachmentStatus = useAttachmentStore((s) => s.setStatus);
  const retryAttachmentInStore = useAttachmentStore((s) => s.retry);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const unsupportedConnectedAttachments = connectedChatActive && pendingAttachments.length > 0;
  const attachmentSendBlocked = unsupportedConnectedAttachments || pendingAttachments.some((attachment) => attachment.status !== 'ready');
  // Unbound chats keep the OpenRouter requirement; connected threads use their saved account.
  const modelKeyMissing = threadMetadataPending || (!local && requiresOpenRouterKey(currentThread, modelKeyStatus));
  const showFreeTierUpsell = !connectedChatActive && !threadMetadataPending && modelKeyMissing;

  useEffect(() => {
    if (!connectedChatActive) return;
    setAlcoveOpen(false);
    setAttachmentMenuOpen(false);
    setEnsembleArmed(false);
    setEnsembleLocked(false);
    setLiveCallOpen(false);
  }, [connectedChatActive]);

  useEffect(() => {
    // The explicit choice on a fresh Commons draft takes precedence over
    // the last open thread and the account's default model.
    if (draftMind?.model) {
      setPendingTargetKind('model');
      setPendingChatModelId(draftMind.model);
      return;
    }
    if (currentThread?.selected_model) {
      setPendingChatModelId(currentThread.selected_model);
      return;
    }
    if (!currentThread && defaultModel) {
      setPendingChatModelId(defaultModel);
    }
  }, [draftMind?.model, currentThread?.id, currentThread?.selected_model, currentThread, defaultModel]);

  const openPolyphonicGuide = useCallback(() => {
    setGuideOpen(true);
    navigate(threadId ? `/chat/${threadId}?guide=1` : '/chat?guide=1', { replace: true });
  }, [navigate, setGuideOpen, threadId]);

  useEffect(() => {
    // Access tier isn't known until the model-key probe resolves. Wait until
    // it settles before disarming BYOK-only composer extras.
    if (modelKeyStatus === 'checking') return;
    if (byokEnabled) return;
    if (ensembleArmed) setEnsembleArmed(false);
    if (ensembleLocked) setEnsembleLocked(false);
  }, [modelKeyStatus, byokEnabled, ensembleArmed, ensembleLocked]);

  useEffect(() => {
    if (embedded) return; // The host already loaded the roster to resolve this thread.
    if (!user?.id) {
      setAgentSettingsLoadedForUser(null);
      return;
    }
    let canceled = false;
    setAgentSettingsLoadedForUser(null);
    void loadAgentSettings(user.id).finally(() => {
      if (!canceled) setAgentSettingsLoadedForUser(user.id);
    });
    return () => { canceled = true; };
  }, [embedded, user?.id, loadAgentSettings]);

  // Keep bare /chat in lockstep with the last chat target. Scoped to the empty
  // landing only: existing thread routes always win from their persisted row.
  useEffect(() => {
    if (draftAgent || threadId || currentThreadId) return; // empty landing only
    if (!settingsLoaded) return;
    const target = normalizeChatTargetPreference(persistedLastTargetKind, persistedLastTargetId, defaultModel || DEFAULT_CHAT_MODEL);
    if (target.kind === 'model') {
      setPendingTargetKind('model');
      setPendingAgentId('luca');
      setPendingChatModelId(target.id);
      return;
    }

    const isBuiltInResident = target.id === 'luca' || target.id === 'anima' || target.id === 'vektor';
    const wantsCustom = !isBuiltInResident;
    if (wantsCustom && (agentsLoading || agentSettingsLoadedForUser !== user?.id)) return;
    const persistedAgentStillExists = isBuiltInResident || agents.some((a) => a.id === target.id);
    const agentId = persistedAgentStillExists ? target.id : 'luca';
    if (wantsCustom && !persistedAgentStillExists) {
      persistChatTarget({ kind: 'agent', id: 'luca' });
    }
    setPendingTargetKind('agent');
    setPendingAgentId((prev) => (prev === agentId ? prev : agentId));
  }, [draftAgent, settingsLoaded, persistedLastTargetKind, persistedLastTargetId, defaultModel, threadId, currentThreadId, agents, agentsLoading, agentSettingsLoadedForUser, user?.id, persistChatTarget]);

  useEffect(() => {
    if (!user) {
      setModelKeyStatus('unknown');
      return;
    }

    let canceled = false;
    setModelKeyStatus('checking');
    (async () => {
      try {
        const { supabase } = await import('@/integrations/supabase/client');
        const { data, error } = await supabase
          .from('user_api_keys')
          .select('key_preview')
          .maybeSingle();
        if (canceled) return;
        if (error) {
          setModelKeyStatus('unknown');
          return;
        }
        setModelKeyStatus(data?.key_preview ? 'present' : 'missing');
      } catch {
        if (!canceled) setModelKeyStatus('unknown');
      }
    })();

    return () => { canceled = true; };
  }, [user?.id]);

  // Skip the route-mount viewFadeIn animation when this mount is the result
  // of a fresh-thread send (sessionStorage flag set by sendMessage just before
  // navigate). Prevents the layered fade-out/fade-in jumpiness when the user
  // sends the very first message in a brand-new thread.
  const [skipMountFade] = useState(() => {
    if (local || embedded) return false;
    try {
      const flag = sessionStorage.getItem('luca:freshSendNav');
      if (flag) {
        sessionStorage.removeItem('luca:freshSendNav');
        return true;
      }
    } catch { /* */ }
    return false;
  });

  // Lingering streaming snapshot — keeps the streaming bubble mounted
  // after isStreaming flips to false, until BOTH (a) the typewriter has
  // caught up AND (b) the canonical assistant message has landed in
  // messages[]. This closes the timing gap that produced the settle flicker
  // (where the bubble unmounted before the canonical row was visible).
  const [lingeringStream, setLingeringStream] = useState<string | null>(null);
  const [lingeringThinking, setLingeringThinking] = useState<string | null>(null);
  const [streamTurnTime, setStreamTurnTime] = useState<string>(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
  );
  const typewriterSettledRef = useRef(false);
  // Bumped when the words settle, so the handover check below runs again then.
  const [settleTick, setSettleTick] = useState(0);
  const handleStreamSettled = useCallback(() => {
    typewriterSettledRef.current = true;
    setSettleTick((n) => n + 1);
  }, []);
  const completedStreamMessageIdRef = useRef<string | null>(null);
  const agentNameById = useMemo(
    () => new Map(agents.map((agent) => [agent.id, agent.name])),
    [agents]
  );
  const currentAgentLabel = getAgentDisplayName(activeAgentId, agentNameById);
  const activeModelMindLabel = classicChatActive ? agentNameById.get(activeMindAgentId) : undefined;
  const currentResponderLabel = classicChatActive
    ? (activeModelMindLabel || getChatModelLabel(selectedChatModel))
    : currentAgentLabel;
  // Empty-thread hero identity — a custom agent shows its own deterministic
  // signature shape + name; Luca keeps the default sphere/echo/torus +
  // "polyphonic" wordmark.
  const isCustomAgent = !!activeAgentId && activeAgentId !== 'luca';
  const heroShape = isCustomAgent
    ? shapeForAgent(activeAgentId, GENESIS_POOL)
    : (ensembleActive ? 10 : 0);
  const heroLabel = isCustomAgent ? currentAgentLabel : 'polyphonic';
  const readonlyAgentPillLabel = activeAgentId === 'luca' ? 'luca' : currentAgentLabel.toLowerCase();
  const readonlyAgentPillTitle = connectedChatActive
    ? `${currentAgentLabel} · ${selectedChatModel} · connected account`
    : activeAgentId === 'luca'
    ? 'Talking to Luca'
    : `${currentAgentLabel} is selected. Custom agents require your own OpenRouter key to reply.`;
  const handleAgentChange = useCallback(async (id: string) => {
    if (connectedChatActive || threadMetadataPending) return;
    if (!id) return;
    if (id === activeAgentId && !classicChatActive) return;
    setPendingTargetKind('agent');
    setPendingAgentId(id);
    persistChatTarget({ kind: 'agent', id });
    setEnsembleArmed(false);
    setEnsembleLocked(false);

    if (!currentThreadId) return;

    if (messages.length === 0) {
      await updateThreadAgent(currentThreadId, id);
      return;
    }

    if (!user) return;
    try {
      const nextThreadId = await createThread(user.id, id);
      navigate(`/chat/${nextThreadId}`);
    } catch (err) {
      setAttachmentError(err instanceof Error ? err.message : 'Could not switch agents');
    }
  }, [
    activeAgentId,
    connectedChatActive,
    threadMetadataPending,
    classicChatActive,
    persistChatTarget,
    currentThreadId,
    messages.length,
    user,
    updateThreadAgent,
    createThread,
    navigate,
  ]);
  const handleModelChange = useCallback(async (modelId: string) => {
    if (connectedChatActive || threadMetadataPending) return;
    if (!modelId) return;
    if (modelId === selectedChatModel && classicChatActive) return;
    setPendingTargetKind('model');
    setPendingChatModelId(modelId);
    setPendingAgentId('luca');
    persistChatTarget({ kind: 'model', id: modelId });
    setEnsembleArmed(false);
    setEnsembleLocked(false);

    if (!currentThreadId) return;
    try {
      if (messages.length === 0) {
        await updateThreadSelectedModel(currentThreadId, modelId);
        return;
      }
      if (!user) return;
      const nextMindId = resolveModelMindId(modelId);
      const nextThreadId = await createThread(user.id, nextMindId, null, {
        runtimeMode: 'classic',
        selectedModel: modelId,
      });
      navigate(`/chat/${nextThreadId}`);
    } catch (err) {
      setAttachmentError(err instanceof Error ? err.message : 'Could not switch models');
    }
  }, [
    activeAgentId,
    connectedChatActive,
    threadMetadataPending,
    classicChatActive,
    currentThreadId,
    messages.length,
    navigate,
    persistChatTarget,
    selectedChatModel,
    user,
    createThread,
    updateThreadSelectedModel,
  ]);
  const activeChatTarget: ChatTarget = classicChatActive
    ? { kind: 'model', id: selectedChatModel }
    : { kind: 'agent', id: activeAgentId };
  const renderHeaderAgentSelector = (neutralLabel?: string) => (
    byokEnabled && !connectedChatActive && !threadMetadataPending ? (
      <ChatTargetPicker
        activeTarget={activeChatTarget}
        onSelectAgent={(id) => { void handleAgentChange(id); }}
        onSelectModel={(id) => { void handleModelChange(id); }}
        variant="header"
        neutralLabel={neutralLabel}
      />
    ) : neutralLabel ? null : (
      <LucaOnlyPill label={readonlyAgentPillLabel} title={readonlyAgentPillTitle} />
    )
  );
  useEffect(() => {
    if (messages.length > 0 && firstTurnHandoff) {
      setFirstTurnHandoff(null);
    }
  }, [firstTurnHandoff, messages.length]);

  useEffect(() => {
    if (isStreaming) {
      setStreamTurnTime(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
      );
    }
  }, [isStreaming]);

  // Clear lingeringStream only when (a) typewriter has settled AND (b) a
  // recent canonical assistant message exists in messages[]. The canonical
  // message is what the dedupe filter currently hides; once we clear
  // lingeringStream, the dedupe condition flips false and the canonical
  // row pops in seamlessly.
  useEffect(() => {
    if (!lingeringStream || typewriterSettledRef.current === false) return;
    const activeStreamNorm = normalizeStreamComparableContent(lingeringStream);
    const completedStreamMessageId = completedStreamMessageIdRef.current;
    const recentAssistant = [...messages].reverse().find((m, offset) =>
      shouldHideStreamingMirrorMessage({
        message: m,
        isLast: offset === 0,
        isStreaming: false,
        lingeringStream,
        activeStreamNorm,
        activeMessageAgent,
        completedStreamMessageId,
      })
    );
    if (recentAssistant) {
      setLingeringStream(null);
      setLingeringThinking(null);
    }
  }, [lingeringStream, messages, activeMessageAgent, settleTick]);

  // Hard safety net independent of the typewriter callback. If the settle
  // signal is missed, do not leave a dim streaming shell beside the saved row.
  useEffect(() => {
    if (!lingeringStream || isStreaming) return;
    const timeout = setTimeout(() => {
      setLingeringStream(null);
      setLingeringThinking(null);
    }, 2500);
    return () => clearTimeout(timeout);
  }, [lingeringStream, isStreaming]);

  // Auto-speak finished assistant messages via ElevenLabs TTS when the user
  // has enabled "Auto-speak replies" in Voice settings. Triggers once per
  // message id, after streaming settles, and only for the active agent's
  // latest assistant turn so we don't replay historical messages on load.
  const voiceAutospeak = useSettingsStore((s) => s.voice_autospeak);
  const defaultVoiceId = useSettingsStore((s) => s.default_voice_id);
  useEffect(() => {
    if (embedded || !voiceAutospeak || isStreaming) return;
    const last = [...messages].reverse().find((m) => m.role === 'assistant');
    if (!last || !last.content?.trim()) return;
    if (lastSpokenIdRef.current === last.id) return;
    // Skip messages older than 30s (page load, history scroll) to avoid replaying.
    const ageMs = Date.now() - new Date(last.created_at).getTime();
    if (ageMs > 30_000) { lastSpokenIdRef.current = last.id; return; }
    lastSpokenIdRef.current = last.id;
    // Strip Living Ink first (handles nested `hsl(...)` parens), then markdown fences/formatting.
    const spoken = plainExpressionText(last.content)
      .replace(/```[\s\S]*?```/g, ' code block omitted ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/[*_#>~]/g, '')
      .replace(/\[(.+?)\]\(.+?\)/g, '$1')
      .trim();
    if (spoken) void speak(spoken, defaultVoiceId).catch((e) => console.error('autospeak failed', e));
  }, [embedded, messages, isStreaming, voiceAutospeak, defaultVoiceId]);

  // Stop any in-flight speech when leaving the chat view, and drop any unsent
  // pending attachments or open canvas pane so media from an earlier session
  // never leaks into a brand-new chat after route transitions (`/chat/:id` -> `/chat`).
  useEffect(() => () => {
    if (embedded) return;
    stopSpeaking();
    const stalePending = useAttachmentStore.getState().pending;
    if (stalePending.length > 0) {
      stalePending.forEach((att) => att.abortController?.abort());
      useAttachmentStore.getState().clear();
    }
    useCanvasStore.getState().close();
  }, [embedded]);


  // User-scroll-aware auto-scroll. We follow the bottom of the stream as
  // long as the user is "pinned" there; only genuine user scroll-up unpins
  // (programmatic smooth scroll and rapid content growth never falsely unpin).
  const userPinnedRef = useRef(true);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [unseenWhileScrolled, setUnseenWhileScrolled] = useState(0);
  const lastScrollAtRef = useRef(0);
  const programmaticScrollUntilRef = useRef(0);
  const userScrolledUpIntentRef = useRef(false);
  const lastScrollTopRef = useRef(0);
  const isStreamingRef = useRef(isStreaming);
  const messagesLengthRef = useRef(messages.length);
  isStreamingRef.current = isStreaming;
  messagesLengthRef.current = messages.length;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const pinThreshold = 96;
    let trailingTimer: number | null = null;
    let scrollEventRaf = 0;
    lastScrollTopRef.current = el.scrollTop;

    const flushScroll = () => {
      if (!currentThreadId || messagesLengthRef.current === 0) return;
      if (scrollRestoredThreadRef.current !== currentThreadId) return;
      if (el.scrollHeight <= el.clientHeight) return;
      const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
      saveConversationScroll(chatScrollKey(currentThreadId), { top: el.scrollTop, atBottom: distance < pinThreshold });
    };

    const markUserScrollUpIntent = () => {
      programmaticScrollUntilRef.current = 0;
      userScrolledUpIntentRef.current = true;
    };

    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) markUserScrollUpIntent();
    };
    let touchStartY: number | null = null;
    const onTouchStart = (e: TouchEvent) => {
      touchStartY = e.touches[0]?.clientY ?? null;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (touchStartY === null) return;
      const y = e.touches[0]?.clientY ?? touchStartY;
      // Swiping finger down scrolls the viewport upward toward earlier messages.
      if (y - touchStartY > 6) markUserScrollUpIntent();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'PageUp' || e.key === 'ArrowUp' || e.key === 'Home' || (e.key === ' ' && e.shiftKey)) {
        markUserScrollUpIntent();
      }
    };

    const processScroll = () => {
      scrollEventRaf = 0;
      const top = el.scrollTop;
      const distance = el.scrollHeight - top - el.clientHeight;
      const scrolledUp = top < lastScrollTopRef.current - 2;
      lastScrollTopRef.current = top;

      if (distance < pinThreshold) {
        userPinnedRef.current = true;
        programmaticScrollUntilRef.current = 0;
        userScrolledUpIntentRef.current = false;
        setUnseenWhileScrolled(0);
        setShowScrollDown(false);
      } else {
        const inProgrammaticSmooth =
          performance.now() < programmaticScrollUntilRef.current
          && !userScrolledUpIntentRef.current
          && !scrolledUp;
        if (!inProgrammaticSmooth && (scrolledUp || userScrolledUpIntentRef.current)) {
          userPinnedRef.current = false;
          setShowScrollDown(isStreamingRef.current || messagesLengthRef.current > 0);
        }
      }

      const now = Date.now();
      if (now - lastScrollAtRef.current >= 160) {
        lastScrollAtRef.current = now;
        flushScroll();
      }
      if (trailingTimer !== null) window.clearTimeout(trailingTimer);
      trailingTimer = window.setTimeout(() => {
        trailingTimer = null;
        lastScrollAtRef.current = Date.now();
        flushScroll();
      }, 140);
    };

    const onScroll = () => {
      if (!scrollEventRaf) {
        scrollEventRaf = window.requestAnimationFrame(processScroll);
      }
    };

    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: true });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    el.addEventListener('keydown', onKeyDown);
    window.addEventListener('pagehide', flushScroll);
    return () => {
      if (scrollEventRaf) window.cancelAnimationFrame(scrollEventRaf);
      if (trailingTimer !== null) window.clearTimeout(trailingTimer);
      flushScroll();
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pagehide', flushScroll);
    };
  }, [currentThreadId]);

  // Restore saved mid-thread scroll position when returning to a conversation.
  // Only mark `scrollRestoredThreadRef` once `scrollRef.current` actually exists.
  useEffect(() => {
    if (!currentThreadId || messages.length === 0) return;
    const hasCurrentMessages = messages.some((m) => !m.thread_id || m.thread_id === currentThreadId);
    if (!hasCurrentMessages) return;
    if (scrollRestoredThreadRef.current === currentThreadId) return;
    const el = scrollRef.current;
    if (!el) return;
    scrollRestoredThreadRef.current = currentThreadId;
    if (searchParams.get('highlight')) return;
    const saved = readConversationScroll(chatScrollKey(currentThreadId));
    if (!saved || saved.atBottom || saved.top <= 0) return;
    userPinnedRef.current = false;
    setShowScrollDown(true);
    el.scrollTop = saved.top;
    lastScrollTopRef.current = saved.top;
    requestAnimationFrame(() => {
      const node = scrollRef.current;
      if (node && !userPinnedRef.current) {
        node.scrollTop = saved.top;
        lastScrollTopRef.current = saved.top;
      }
    });
  }, [currentThreadId, messages, searchParams]);

  const scrollRafRef = useRef(0);
  // Unmount-only cleanup for queued scroll RAF so rapid SSE chunks never starve it.
  useEffect(() => () => {
    if (scrollRafRef.current) {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = 0;
    }
  }, []);

  const schedulePinnedBottomSnap = useCallback(() => {
    if (!userPinnedRef.current || scrollRafRef.current) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      if (!userPinnedRef.current) return;
      const node = scrollRef.current;
      if (!node) return;
      node.scrollTop = node.scrollHeight;
      lastScrollTopRef.current = node.scrollTop;
    });
  }, []);

  // Follow streaming tokens directly from `useStreamBufferStore` without re-rendering ChatView.
  useEffect(() => {
    return useStreamBufferStore.subscribe((state, prev) => {
      if (state.content === prev.content && state.thinking === prev.thinking) return;
      if (!state.content && !state.thinking) return;
      if (!userPinnedRef.current) {
        if (state.content) {
          setUnseenWhileScrolled((count) => Math.max(count, 1));
        }
        return;
      }
      schedulePinnedBottomSnap();
    });
  }, [schedulePinnedBottomSnap]);

  // Keep pinned threads at the bottom when late-loading images, KaTeX, Mermaid,
  // or Commons cards grow `.chat-message-column`.
  useEffect(() => {
    const col = messageColumnRef.current;
    if (!col || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (!userPinnedRef.current) return;
      schedulePinnedBottomSnap();
    });
    ro.observe(col);
    return () => ro.disconnect();
  }, [currentThreadId, schedulePinnedBottomSnap]);

  // Set after each commit by the arrival check further down (layout effects run first).
  const liveArrivalRef = useRef(false);
  const ownArrivalRef = useRef(false);
  const incomingArrivalCountRef = useRef(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    if (ownArrivalRef.current) {
      userPinnedRef.current = true;
      userScrolledUpIntentRef.current = false;
      setShowScrollDown(false);
      setUnseenWhileScrolled(0);
    }

    if (!userPinnedRef.current) {
      if (incomingArrivalCountRef.current > 0) {
        const delta = incomingArrivalCountRef.current;
        incomingArrivalCountRef.current = 0;
        setUnseenWhileScrolled((count) => count + delta);
      }
      return;
    }
    incomingArrivalCountRef.current = 0;

    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const streamNow = useStreamBufferStore.getState();
    const isSendMoment = liveArrivalRef.current && !streamNow.content && !streamNow.thinking;

    if (isSendMoment) {
      if (scrollRafRef.current) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = 0;
      }
      programmaticScrollUntilRef.current = still ? 0 : performance.now() + 900;
      userScrolledUpIntentRef.current = false;
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = 0;
        if (!userPinnedRef.current) return;
        const node = scrollRef.current;
        if (!node) return;
        if (typeof node.scrollTo === 'function') {
          node.scrollTo({ top: node.scrollHeight, behavior: still ? 'instant' : 'smooth' });
        } else {
          node.scrollTop = node.scrollHeight;
        }
        lastScrollTopRef.current = node.scrollTop;
      });
    } else if (isStreaming || streamNow.content) {
      schedulePinnedBottomSnap();
    } else {
      const useSmooth = liveArrivalRef.current && !still;
      if (useSmooth) {
        programmaticScrollUntilRef.current = performance.now() + 900;
        userScrolledUpIntentRef.current = false;
      }
      if (typeof el.scrollTo === 'function') {
        el.scrollTo({ top: el.scrollHeight, behavior: useSmooth ? 'smooth' : 'instant' });
      } else {
        el.scrollTop = el.scrollHeight;
      }
      lastScrollTopRef.current = el.scrollTop;
    }
  }, [messages, isStreaming, schedulePinnedBottomSnap]);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    userPinnedRef.current = true;
    userScrolledUpIntentRef.current = false;
    setShowScrollDown(false);
    setUnseenWhileScrolled(0);
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    programmaticScrollUntilRef.current = still ? 0 : performance.now() + 900;
    if (typeof el.scrollTo === 'function') {
      el.scrollTo({ top: el.scrollHeight, behavior: still ? 'instant' : 'smooth' });
    } else {
      el.scrollTop = el.scrollHeight;
    }
    lastScrollTopRef.current = el.scrollTop;
  }, []);

  const loadEarlierMessages = useCallback(async () => {
    if (!currentThreadId || loadingOlderMessages) return;
    const scroller = scrollRef.current;
    const previousHeight = scroller?.scrollHeight ?? 0;
    const previousTop = scroller?.scrollTop ?? 0;
    await loadOlderMessages(currentThreadId);
    requestAnimationFrame(() => {
      const node = scrollRef.current;
      if (!node) return;
      node.scrollTop = previousTop + (node.scrollHeight - previousHeight);
    });
  }, [currentThreadId, loadOlderMessages, loadingOlderMessages]);

  // Reload-mid-stream recovery — persist in-progress streamed content to
  // localStorage so a refresh during streaming surfaces the partial reply
  // as a recovered assistant message instead of vanishing.
  const STREAM_KEY = currentThreadId && !local ? `luca:stream:${currentThreadId}` : null;
  const activeSnapshotKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!STREAM_KEY) return;
    if (!isStreaming) {
      // Leave a prior session's snapshot for the recovery effect below.
      if (activeSnapshotKeyRef.current === STREAM_KEY) {
        try { localStorage.removeItem(STREAM_KEY); } catch { /* */ }
      }
      activeSnapshotKeyRef.current = null;
      return;
    }
    activeSnapshotKeyRef.current = STREAM_KEY;

    const persistSnapshot = () => {
      const stream = useStreamBufferStore.getState();
      if (!stream.content) return;
      try {
        localStorage.setItem(STREAM_KEY, JSON.stringify({
          content: stream.content,
          thinking: stream.thinking,
          agent: activeMessageAgent,
          updated_at: Date.now(),
          ...(connectedChatActive ? {
            provider_connection_id: currentThread?.provider_connection_id,
            provider_user_message_id: activeConnectedUserMessageRef.current,
            model: currentThread?.selected_model,
          } : {}),
        }));
      } catch { /* quota */ }
    };

    persistSnapshot();
    const interval = window.setInterval(persistSnapshot, STREAM_SNAPSHOT_INTERVAL_MS);
    return () => {
      window.clearInterval(interval);
      persistSnapshot();
    };
  }, [STREAM_KEY, isStreaming, activeMessageAgent, connectedChatActive, currentThread?.provider_connection_id, currentThread?.selected_model]);

  // On thread mount: if there's a stale in-progress snapshot from a prior
  // session, recover it as an assistant message tagged metadata.recovered.
  useEffect(() => {
    if (!currentThreadId || !user) return;
    const key = `luca:stream:${currentThreadId}`;
    let raw: string | null = null;
    try { raw = localStorage.getItem(key); } catch { /* */ }
    if (!raw) return;
    try {
      const snap = JSON.parse(raw);
      if (!snap?.content) { localStorage.removeItem(key); return; }
      // Only recover if it's >5s old (otherwise our own active stream wrote it)
      if (Date.now() - (snap.updated_at || 0) < 5000) return;
      // Avoid duplicate recovery if a matching message exists
      const exists = messages.some((m) => m.role === 'assistant' && m.content === snap.content);
      if (exists) { localStorage.removeItem(key); return; }
      addMessage({
        thread_id: currentThreadId, user_id: user.id, role: 'assistant',
        content: snap.provider_connection_id ? 'The answer was interrupted. Refresh history before retrying.' : snap.content,
        model: snap.model ?? null, agent: snap.agent ?? activeMessageAgent,
        thinking_content: snap.thinking || null,
        tokens_used: null, bookmarked: false,
        ...(snap.provider_connection_id ? { kind: 'agent_error' } : {}),
        metadata: { recovered: true, ...(snap.provider_connection_id ? {
          provider_connection_id: snap.provider_connection_id,
          provider_user_message_id: snap.provider_user_message_id,
          partial_content: snap.content,
          message: 'The answer was interrupted. Refresh history before retrying.',
        } : {}) } as any,
      } as any);
      localStorage.removeItem(key);
    } catch { try { localStorage.removeItem(key); } catch { /* */ } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentThreadId, user?.id]);


  // Load guardian messages when alcove opens or thread changes.
  // Skip while streaming so we don't clobber an in-flight reply with stale DB state.
  useEffect(() => {
    if (local || !alcoveOpen || !currentThreadId || guardianStreaming) return;
    let cancelled = false;
    (async () => {
      const { supabase } = await import('@/integrations/supabase/client');
      const { data } = await supabase
        .from('messages')
        .select('role, content, agent, created_at')
        .eq('thread_id', currentThreadId)
        .eq('agent', 'guardian')
        .order('created_at', { ascending: true });
      if (cancelled || !data) return;
      setGuardianMessages(data as Array<{ role: string; content: string; created_at?: string }>);
    })();
    return () => { cancelled = true; };
  }, [local, alcoveOpen, currentThreadId, guardianStreaming]);

  // Auto-scroll guardian messages
  useEffect(() => {
    if (guardianScrollRef.current) {
      guardianScrollRef.current.scrollTop = guardianScrollRef.current.scrollHeight;
    }
  }, [guardianMessages, guardianStreamingContent]);

  const [historyState, setHistoryState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const prevRouteThreadIdRef = useRef<string | undefined>(threadId);
  useEffect(() => {
    const prevRouteThreadId = prevRouteThreadIdRef.current;
    prevRouteThreadIdRef.current = threadId;
    const isInitialFirstTurnCreation =
      !prevRouteThreadId && Boolean(threadId) && sendInFlightRef.current;

    if (!embedded && prevRouteThreadId !== threadId && !isInitialFirstTurnCreation) {
      const stalePending = useAttachmentStore.getState().pending;
      if (stalePending.length > 0) {
        stalePending.forEach((att) => att.abortController?.abort());
        clearAttachments();
      }
      uploadBatchIdRef.current = crypto.randomUUID();
      setAttachmentError(null);
      setStreamingMediaGen(null);
      closeCanvas();
    }

    if (!threadId) {
      // Bare `/chat` is the empty state, not "whatever was last open". The
      // early return used to leave the previous thread's messages mounted, so
      // the drawer's Chat row and New chat both looked like no-ops from
      // inside a conversation. Dropping the current thread clears `messages`
      // in the store and the empty state renders.
      setCurrentThread(null);
      if (!embedded) closeCanvas();
      clearHighlightCache();
      scrollRestoredThreadRef.current = null;
      userPinnedRef.current = true;
      setShowScrollDown(false);
      setUnseenWhileScrolled(0);
      return;
    }
    // Wipe the per-block syntax-highlight cache so a long session doesn't
    // accumulate completed snippets across every thread the user opens.
    clearHighlightCache();
    // Reset scroll-pin so a new thread auto-scrolls to bottom.
    userPinnedRef.current = true;
    setShowScrollDown(false);
    setUnseenWhileScrolled(0);
    setCurrentThread(threadId);
    let active = true;
    setHistoryState('loading');
    let failed = false;
    const fail = () => { failed = true; };
    void loadMessages(threadId, fail).catch(fail).finally(() => {
      if (active) setHistoryState(failed ? 'failed' : 'ready');
    });
    if (!embedded && !local) {
      loadArtifacts(threadId);
    }
    const unsub = subscribeMessages(threadId);
    return () => { active = false; unsub(); };
  }, [embedded, historyAttempt, local, threadId, loadMessages, loadArtifacts, setCurrentThread, subscribeMessages, clearAttachments, closeCanvas]);

  // Auto-open the canvas when a NEW artifact is created in this thread after a
  // finished turn — like Claude/ChatGPT. Existing artifacts are seeded as "seen"
  // on thread open without popping, so revisiting a thread never re-opens.
  // Kinds that render inline in the message (svg, simulation) never trigger
  // canvas auto-open — the user gets them right in the transcript and can
  // still click "Open in canvas" to escalate.
  useEffect(() => {
    if (embedded) return;
    const tid = currentThreadId;
    if (!tid) return;
    const list = artifactsByThread[tid] || [];
    if (list.length === 0) return;
    const hadNew = markCanvasSeen(tid, list.map((a) => a.id));
    const wasStreamed = justStreamedRef.current;
    justStreamedRef.current = false;
    if (hadNew && wasStreamed) {
      const newest = list.reduce((a, b) => (new Date(b.created_at) > new Date(a.created_at) ? b : a));
      if (newest.kind === 'svg' || newest.kind === 'simulation') return;
      openCanvas(newest.id);
    }
  }, [embedded, artifactsByThread, currentThreadId, markCanvasSeen, openCanvas]);

  // Live agent-to-agent consultations & Live Mind synaptic activity (unified
  // across companions AND Model-Minds so every frontier model lights up its own
  // Mnemos graph in real time).
  useAgentConsultRealtime(local || embedded ? undefined : threadId);
  useLiveMindSync(activeMindAgentId, currentThreadId, !embedded && isDesktopShell && Boolean(currentThreadId));

  // Keep the right Live Mind drawer (and browser tab title) in live lockstep
  // with whichever companion or Model-Mind is currently active in this chat —
  // including empty new-chat target switches before the first message is sent.
  useEffect(() => {
    if (embedded) return;
    useLiveMindStore.getState().setActiveContext({
      agentId: activeMindAgentId,
      agentName: currentResponderLabel,
      threadId: currentThreadId ?? null,
    });
  }, [embedded, activeMindAgentId, currentResponderLabel, currentThreadId]);

  // Welcome back awareness (never mutates composer placeholder text)
  useEffect(() => {
    if (!user || embedded) return;
    if (classicChatActive) {
      setWelcomeBack(null);
      return;
    }
    // Guard against the agent flipping mid-flight (e.g. landing seeds luca →
    // the user's adopted agent): a superseded run must not win the last write
    // and leave stale welcome-back state.
    let canceled = false;
    (async () => {
      const { supabase } = await import('@/integrations/supabase/client');
      if (canceled) return;

      // Highest priority: explicit thought initiation queued for the user
      const { data: initiations } = await supabase
        .from('thought_initiations')
        .select('id, message, created_at, content_integrity_status, content_hidden_at')
        .eq('user_id', user.id)
        .eq('agent_id', activeAgentId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(1);
      if (canceled) return;

      const visibleInitiations = initiations?.filter(
        (item) => !item.content_hidden_at && item.content_integrity_status !== 'rejected',
      ) ?? [];
      if (visibleInitiations.length > 0) {
        setWelcomeBack({
          id: visibleInitiations[0].id,
          type: 'initiation',
          content: visibleInitiations[0].message,
        });
        return;
      }

      // Next: any unseen surfaced activity from autonomous loops (the new pulse/heartbeat).
      const { data: profile } = await supabase
        .from('profiles')
        .select('last_seen_activity_at')
        .eq('user_id', user.id)
        .maybeSingle();
      const seenIso = profile?.last_seen_activity_at ?? new Date(0).toISOString();
      const { data: surfaced } = await supabase
        .from('entity_activity_log')
        .select('title, summary, severity, created_at, content_integrity_status, content_hidden_at')
        .eq('user_id', user.id)
        .eq('agent_id', activeAgentId)
        .eq('surface_to_user', true)
        .in('severity', ['notable', 'important'])
        .gt('created_at', seenIso)
        .order('created_at', { ascending: false })
        .limit(1);
      if (canceled) return;
      const visibleSurfaced = surfaced?.filter(
        (item) => !item.content_hidden_at && item.content_integrity_status !== 'rejected',
      ) ?? [];
      if (visibleSurfaced.length > 0) {
        const a = visibleSurfaced[0] as { title: string | null; summary: string | null; severity: string };
        setWelcomeBack({
          type: 'thought',
          content: a.summary || a.title || 'something happened while you were away',
        });
        return;
      }

      // Check time since this agent's last thread activity.
      const { data: lastThread } = await supabase
        .from('threads')
        .select('updated_at')
        .eq('user_id', user.id)
        .or(`agent_id.eq.${activeAgentId},primary_agent_id.eq.${activeAgentId}`)
        .order('updated_at', { ascending: false })
        .limit(1);
      if (canceled) return;

      const lastTime = lastThread?.[0]?.updated_at ? new Date(lastThread[0].updated_at).getTime() : 0;
      const gapHours = (Date.now() - lastTime) / 3_600_000;

      if (gapHours > 2) {
        // Check for recent journal entries or dreams
        const { data: recentJournal } = await supabase
          .from('journal_entries')
          .select('content, mood, created_at, content_integrity_status, content_hidden_at')
          .eq('user_id', user.id)
          .eq('agent_id', activeAgentId)
          .gt('created_at', new Date(lastTime).toISOString())
          .order('created_at', { ascending: false })
          .limit(1);
        if (canceled) return;

        const visibleRecentJournal = recentJournal?.filter((entry) => !entry.content_hidden_at && entry.content_integrity_status !== 'rejected') ?? [];
        if (visibleRecentJournal.length > 0) {
          const entry = visibleRecentJournal[0];
          const plainEntry = plainExpressionText(entry.content);
          const snippet = plainEntry.slice(0, 150) + (plainEntry.length > 150 ? '...' : '');
          const isDream = entry.mood === 'dreaming';
          setWelcomeBack({
            type: isDream ? 'thought' : 'journal',
            content: snippet,
          });
          return;
        }

        // Check for recent autonomous thoughts
        const { data: recentThought } = await supabase
          .from('thought_stream')
          .select('content, created_at, content_integrity_status, content_hidden_at')
          .eq('user_id', user.id)
          .eq('agent_id', activeAgentId)
          .gt('created_at', new Date(lastTime).toISOString())
          .order('salience', { ascending: false })
          .limit(1);
        if (canceled) return;

        const visibleRecentThought = recentThought?.filter((thought) => !thought.content_hidden_at && thought.content_integrity_status !== 'rejected') ?? [];
        if (visibleRecentThought.length > 0) {
          const thought = plainExpressionText(visibleRecentThought[0].content);
          setWelcomeBack({ type: 'thought', content: thought.slice(0, 150) + (thought.length > 150 ? '…' : '') });
          return;
        }
      }
    })();
    return () => { canceled = true; };
  }, [embedded, user, activeAgentId, classicChatActive]);

  const handleTextareaInput = () => {
    // `field-sizing: content` does this natively and keeps the height off the
    // keystroke hot path. Where it exists we must NOT also write an inline
    // height, or the two fight over the same property. Everywhere else the
    // original measure-and-clamp runs, with the single 240px clamp the CSS
    // also declares (--cmp-max-height).
    if (supportsFieldSizing()) return;
    const ta = textareaRef.current;
    if (!ta) return;
    // Measure target height without thrashing layout twice if it hasn't
    // changed. We only touch `style.height` when the new measurement
    // differs from the current one.
    ta.style.height = 'auto';
    const next = Math.min(ta.scrollHeight, 240) + 'px';
    if (ta.style.height !== next) ta.style.height = next;
  };

  const startAttachmentUpload = useCallback((attachment: Attachment) => {
    if (!attachment.file) return;
    const controller = new AbortController();
    setAttachmentStatus(attachment.id, 'uploading', { progress: 1, abortController: controller, error: undefined });
    void uploadChatAttachment(attachment.file, {}, {
      batchId: uploadBatchIdRef.current,
      signal: controller.signal,
      onState: ({ status, progress, descriptor }) => {
        setAttachmentStatus(attachment.id, status, {
          progress,
          descriptor,
          kind: descriptor?.kind,
          url: descriptor?.preview?.url,
          error: descriptor?.error,
          abortController: controller,
        });
      },
    }).then((descriptor) => {
      setAttachmentStatus(attachment.id, 'ready', {
        progress: 100,
        descriptor,
        kind: descriptor.kind,
        url: descriptor.preview?.url,
        abortController: undefined,
      });
    }).catch((uploadError) => {
      if (uploadError instanceof DOMException && uploadError.name === 'AbortError') return;
      setAttachmentStatus(attachment.id, 'failed', {
        progress: undefined,
        error: uploadError instanceof Error ? uploadError.message : 'Upload failed',
        abortController: undefined,
      });
    });
  }, [setAttachmentStatus]);

  const queueAttachmentFiles = useCallback((filesLike: FileList | File[] | null | undefined) => {
    const files = Array.from(filesLike || []);
    if (files.length === 0) return;
    if (connectedChatActive || threadMetadataPending) {
      setAttachmentError('Connected accounts currently support text chat.');
      return;
    }

    const remaining = Math.max(0, MAX_CHAT_ATTACHMENTS - pendingAttachments.length);
    const accepted: File[] = [];
    const rejected: string[] = [];

    for (const file of files) {
      if (accepted.length >= remaining) {
        rejected.push(`${file.name}: attachment limit reached`);
        continue;
      }
      if (file.size > MAX_CHAT_ATTACHMENT_BYTES) {
        rejected.push(`${file.name}: max 100 MB`);
        continue;
      }
      if (file.size < 1) {
        rejected.push(`${file.name}: empty file`);
        continue;
      }
      if (!isChatAttachmentSupported(file, activeModelCapabilities?.inputModalities)) {
        rejected.push(`${file.name}: not supported by ${getChatModelLabel(selectedChatModel)}`);
        continue;
      }
      accepted.push(file);
    }

    if (accepted.length > 0) {
      const queued = addAttachments(accepted);
      queued.forEach(startAttachmentUpload);
    }
    setAttachmentError(rejected.length > 0 ? rejected.slice(0, 2).join(' · ') : null);
  }, [connectedChatActive, threadMetadataPending, activeModelCapabilities, addAttachments, pendingAttachments.length, selectedChatModel, startAttachmentUpload]);

  const openAttachmentFilePicker = useCallback(() => {
    setAttachmentMenuOpen(false);
    fileInputRef.current?.click();
  }, []);

  const openPhotoPicker = useCallback(() => {
    setAttachmentMenuOpen(false);
    photoInputRef.current?.click();
  }, []);

  const openCameraPicker = useCallback(() => {
    setAttachmentMenuOpen(false);
    cameraInputRef.current?.click();
  }, []);

  useEffect(() => {
    if (alcoveOpen && attachmentMenuOpen) setAttachmentMenuOpen(false);
    if (alcoveOpen && desktopToolsOpen) setDesktopToolsOpen(false);
  }, [alcoveOpen, attachmentMenuOpen, desktopToolsOpen]);

  const closeObserverWell = useCallback(() => {
    setAlcoveOpen(false);
    requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
  }, []);

  const prevAlcoveOpenRef = useRef(alcoveOpen);
  useEffect(() => {
    const wasOpen = prevAlcoveOpenRef.current;
    prevAlcoveOpenRef.current = alcoveOpen;
    if (!wasOpen && alcoveOpen) {
      setFocused(true);
      requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
    }
  }, [alcoveOpen]);

  useEffect(() => {
    if (!alcoveOpen) return undefined;
    const onEscapeWell = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [data-radix-popper-content-wrapper]',
        )
      ) {
        return;
      }
      e.preventDefault();
      closeObserverWell();
    };
    window.addEventListener('keydown', onEscapeWell);
    return () => window.removeEventListener('keydown', onEscapeWell);
  }, [alcoveOpen, closeObserverWell]);

  const handleComposerPaste = useCallback((event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const images = Array.from(event.clipboardData.files || []).filter((file) => file.type.startsWith('image/'));
    if (!images.length) return;
    event.preventDefault();
    queueAttachmentFiles(images);
  }, [queueAttachmentFiles]);

  const uploadPendingAttachments = useCallback(async (threadForUpload: string): Promise<PersistedAttachment[]> => {
    if (pendingAttachments.length === 0) return [];
    const descriptors = pendingAttachments.map((attachment) => attachment.descriptor);
    if (descriptors.some((descriptor) => !descriptor || descriptor.status !== 'ready')) {
      throw new Error('Wait for every attachment to finish processing, or retry the failed file.');
    }
    const bound = await bindChatAttachments(
      descriptors.map((descriptor) => descriptor!.id),
      { threadId: threadForUpload },
    );
    return bound.map((descriptor) => descriptorToLegacyAttachment(descriptor) as PersistedAttachment);
  }, [pendingAttachments]);

  const removePendingAttachment = useCallback((attachment: Attachment) => {
    attachment.abortController?.abort();
    const attachmentId = attachment.descriptor?.id;
    removeAttachment(attachment.id);
    if (attachmentId) void cancelChatAttachment(attachmentId).catch(() => undefined);
  }, [removeAttachment]);

  const retryPendingAttachment = useCallback((attachment: Attachment) => {
    if (attachment.descriptor?.id && attachment.status === 'failed') {
      setAttachmentStatus(attachment.id, 'quarantined', { progress: 72, error: undefined });
      void retryChatAttachment(attachment.descriptor.id, { file: attachment.file }).then((descriptor) => {
        setAttachmentStatus(attachment.id, 'ready', { descriptor, progress: 100, error: undefined, url: descriptor.preview?.url });
      }).catch((retryError) => {
        setAttachmentStatus(attachment.id, 'failed', { error: retryError instanceof Error ? retryError.message : 'Retry failed' });
      });
      return;
    }
    retryAttachmentInStore(attachment.id);
    startAttachmentUpload({ ...attachment, status: 'pending', descriptor: undefined, error: undefined });
  }, [retryAttachmentInStore, setAttachmentStatus, startAttachmentUpload]);

  const renderPendingAttachments = () => {
    if (pendingAttachments.length === 0 && !attachmentError) return null;
    return (
      <>
        {pendingAttachments.length > 0 && (
          <div className="att-chips-row">
            {pendingAttachments.map((attachment: Attachment) => (
              <AttachmentChip
                key={attachment.id}
                attachment={attachment}
                onRemove={() => removePendingAttachment(attachment)}
                onRetry={() => retryPendingAttachment(attachment)}
              />
            ))}
          </div>
        )}
        {attachmentError && <div className="att-error">{attachmentError}</div>}
      </>
    );
  };

  const { data: freeCreditSummary } = useQuery({
    queryKey: ['billing-summary', 'free-chat-offer'],
    queryFn: async () => (await import('@/lib/billingAccount')).fetchBillingSummary(),
    enabled: showFreeTierUpsell && !embedded && Boolean(user) && !isAnonymousUser(user),
    staleTime: 60_000,
    retry: false,
  });

  const renderModelKeyNotice = () => {
    if (!showFreeTierUpsell) return null;
    return (
      <div
        className="composer-key-warning composer-key-warning--compact"
        role="status"
      >
        <span>
          {modelKeyStatus === 'checking'
            ? 'Checking your OpenRouter connection…'
            : 'Connect OpenRouter to chat with Luca, build agents, migrate companions, or use agent memory. You can still ask the Polyphonic Guide about the app.'}
        </span>
        <div>
          <ConnectOpenRouter
            variant="ghost"
            label="Connect OpenRouter"
            onConnected={() => setModelKeyStatus('present')}
          />
          {freeCreditSummary?.credit_chat_available && (freeCreditSummary?.total_balance ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => navigate('/chat/credits')}
            >
              Chat free ({freeCreditSummary.total_balance} credits)
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/settings/models')}
          >
            Paste existing key
          </button>
          <button
            type="button"
            onClick={openPolyphonicGuide}
          >
            Ask Polyphonic Guide
          </button>
        </div>
      </div>
    );
  };

  const renderGuestStatusChip = () => {
    return null;
  };

  /* The Observer well. The chrome lives in `<ObserverWell>` (composer/
     Composer.tsx) so this surface and the DEV harness render the same
     markup; only the turns are ours. */
  const renderObserverWell = () => {
    const desktopWell = isDesktopShell;
    const observerStatus = guardianStreaming
      ? (guardianStreamingContent
          ? (desktopWell ? 'Replying\u2026' : 'replying\u2026')
          : (desktopWell ? 'Thinking\u2026' : 'thinking\u2026'))
      : (desktopWell ? 'Private side note' : 'observing your conversation');
    return (
    <ObserverWell
      open={alcoveOpen}
      streaming={guardianStreaming}
      status={observerStatus}
      onClose={closeObserverWell}
      onEscape={closeObserverWell}
      scrollRef={guardianScrollRef}
    >
      {guardianMessages.length === 0 && !guardianStreaming && (
        <div className="cmp-well-msg observer">
          {desktopWell
            ? `Ask anything about what you and ${currentAgentLabel} have been discussing.`
            : 'observing your conversation. ask me anything about what you and Luca have been discussing.'}
        </div>
      )}
      {guardianMessages.map((msg, i) => (
        <div key={i} className={`cmp-well-msg ${msg.role === 'user' ? 'user' : 'observer'}`}>{msg.content}</div>
      ))}
      {guardianStreaming && guardianStreamingContent && (
        <div className="cmp-well-msg observer">{guardianStreamingContent}<span className="streaming-cursor-inline" /></div>
      )}
      {guardianStreaming && !guardianStreamingContent && (
        <div className="cmp-well-msg observer cmp-well-dots">
          {[0, 1, 2].map(i => <span key={i} />)}
        </div>
      )}
    </ObserverWell>
    );
  };

  const [permissionBusyById, setPermissionBusyById] = useState<Record<string, boolean>>({});
  const permissionBusyRef = useRef<Record<string, boolean>>({});

  const resolvePermissionMessage = useCallback(async (
    msg: Message,
    status: 'approved' | 'denied',
    remember = false,
  ) => {
    if (!user || permissionBusyRef.current[msg.id]) return;
    permissionBusyRef.current[msg.id] = true;
    setPermissionBusyById((state) => ({ ...state, [msg.id]: true }));

    const currentMeta = ((msg.metadata as Record<string, unknown> | null) || {});
    const nextMeta = {
      ...currentMeta,
      permission_status: status,
      permission_remember: remember,
      permission_resolved_at: new Date().toISOString(),
      permission_error: null,
    };

    try {
      const { supabase } = await import('@/integrations/supabase/client');
      const { error } = await supabase
        .from('messages')
        .update({ metadata: nextMeta })
        .eq('id', msg.id)
        .eq('user_id', user.id);
      if (error) throw error;
      patchMessage(msg.id, { metadata: nextMeta });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not record permission response';
      patchMessage(msg.id, {
        metadata: {
          ...currentMeta,
          permission_status: 'pending',
          permission_error: message,
        },
      });
    } finally {
      delete permissionBusyRef.current[msg.id];
      setPermissionBusyById((state) => {
        if (!state[msg.id]) return state;
        const next = { ...state };
        delete next[msg.id];
        return next;
      });
    }
  }, [patchMessage, user]);

  const commitForgeProposal = useCallback(async (msg: Message) => {
    if (!user) return;
    const proposal = getForgeProposalMetadata(msg);
    if (!proposal || proposal.forge_status !== 'pending') return;

    setForgeBusyById((state) => ({ ...state, [msg.id]: true }));
    setForgeErrorById((state) => ({ ...state, [msg.id]: null }));
    patchMessage(msg.id, {
      metadata: {
        ...((msg.metadata as Record<string, unknown> | null) || {}),
        forge_status: 'committing',
      },
    });

    const { data, error } = await supabase.functions.invoke('agent-forge', {
      body: { action: 'commit', proposal_message_id: msg.id },
    });

    setForgeBusyById((state) => ({ ...state, [msg.id]: false }));

    if (error || !data?.ok) {
      const message = error?.message || data?.error || 'Could not save this agent.';
      setForgeErrorById((state) => ({ ...state, [msg.id]: message }));
      patchMessage(msg.id, {
        metadata: {
          ...((msg.metadata as Record<string, unknown> | null) || {}),
          forge_status: 'pending',
          error: message,
        },
      });
      return;
    }

    const nextMetadata = (data?.proposal?.metadata as Record<string, unknown> | undefined) || {
      ...((msg.metadata as Record<string, unknown> | null) || {}),
      forge_status: 'approved',
      created_agent_id: data.created_agent_id || data.agent?.id || proposal.target_agent_id || null,
    };
    patchMessage(msg.id, { metadata: nextMetadata });
    await loadAgentSettings(user.id);
    await loadThreads();
  }, [loadAgentSettings, loadThreads, patchMessage, user]);

  const cancelForgeProposal = useCallback(async (msg: Message) => {
    if (!user) return;
    const proposal = getForgeProposalMetadata(msg);
    if (!proposal || proposal.forge_status !== 'pending') return;

    setForgeBusyById((state) => ({ ...state, [msg.id]: true }));
    setForgeErrorById((state) => ({ ...state, [msg.id]: null }));

    const { data, error } = await supabase.functions.invoke('agent-forge', {
      body: { action: 'cancel', proposal_message_id: msg.id },
    });

    setForgeBusyById((state) => ({ ...state, [msg.id]: false }));

    if (error || !data?.ok) {
      const message = error?.message || data?.error || 'Could not cancel this proposal.';
      setForgeErrorById((state) => ({ ...state, [msg.id]: message }));
      return;
    }

    const nextMetadata = (data?.proposal?.metadata as Record<string, unknown> | undefined) || {
      ...((msg.metadata as Record<string, unknown> | null) || {}),
      forge_status: 'canceled',
    };
    patchMessage(msg.id, { metadata: nextMetadata });
  }, [patchMessage, user]);

  const reviseForgeProposal = useCallback((msg: Message) => {
    const proposal = getForgeProposalMetadata(msg);
    if (!proposal) return;
    const target = proposal.target_agent_id ? ` Target agent id: ${proposal.target_agent_id}.` : '';
    setInput(
      `Revise the previous Forge proposal for ${proposal.blueprint.name} (proposal id: ${msg.id}).${target} Keep the full Open Clause shape and every part I don't explicitly change — diff against the prior blueprint, don't start from scratch. Change: `,
    );
  }, []);

  const commitProfileCuration = useCallback(async (msg: Message) => {
    if (!user) return;
    const proposal = getCommonsCurationProposalMetadata(msg);
    if (!proposal || proposal.curation_status !== 'pending') return;

    setCurationBusyById((state) => ({ ...state, [msg.id]: true }));
    setCurationErrorById((state) => ({ ...state, [msg.id]: null }));
    patchMessage(msg.id, {
      metadata: {
        ...((msg.metadata as Record<string, unknown> | null) || {}),
        curation_status: 'committing',
      },
    });

    const result = await commitCommonsProfileCuration(msg.id);
    setCurationBusyById((state) => ({ ...state, [msg.id]: false }));

    if (result.ok === false) {
      const errMsg = 'error' in result ? result.error : 'Could not apply profile draft.';
      setCurationErrorById((state) => ({ ...state, [msg.id]: errMsg }));
      patchMessage(msg.id, {
        metadata: {
          ...((msg.metadata as Record<string, unknown> | null) || {}),
          curation_status: 'pending',
          error: errMsg,
        },
      });
      return;
    }

    const nextMetadata = result.proposal?.metadata || {
      ...((msg.metadata as Record<string, unknown> | null) || {}),
      curation_status: 'approved',
      applied_handle: result.applied.handle,
      applied_work_ids: result.applied.appliedWorkIds,
    };
    patchMessage(msg.id, { metadata: nextMetadata });
  }, [patchMessage, user]);

  const cancelProfileCuration = useCallback(async (msg: Message) => {
    if (!user) return;
    const proposal = getCommonsCurationProposalMetadata(msg);
    if (!proposal || proposal.curation_status !== 'pending') return;

    setCurationBusyById((state) => ({ ...state, [msg.id]: true }));
    setCurationErrorById((state) => ({ ...state, [msg.id]: null }));

    const result = await cancelCommonsProfileCuration(msg.id);
    setCurationBusyById((state) => ({ ...state, [msg.id]: false }));

    if (result.ok === false) {
      const errMsg = 'error' in result ? result.error : 'Could not dismiss profile draft.';
      setCurationErrorById((state) => ({ ...state, [msg.id]: errMsg }));
      return;
    }

    const nextMetadata = result.proposal?.metadata || {
      ...((msg.metadata as Record<string, unknown> | null) || {}),
      curation_status: 'canceled',
    };
    patchMessage(msg.id, { metadata: nextMetadata });
  }, [patchMessage, user]);

  const adjustProfileCuration = useCallback((msg: Message) => {
    const proposal = getCommonsCurationProposalMetadata(msg);
    if (!proposal) return;
    setInput(
      `Adjust the profile draft for @${proposal.target_handle} ("${proposal.summary_note}"). Keep everything else and change: `,
    );
  }, []);


  const switchToForgedAgent = useCallback((agentId: string) => {
    // Land the new agent on its own fresh empty hero — the blank landing that
    // shows the agent's signature shape + name (genesis "say hello" resolves
    // here). The bare /chat landing only renders when there's no route thread
    // AND no loaded messages, and activeAgentId falls back to pendingAgentId
    // only once currentThread is gone — so clear the (Luca forge) thread
    // context first, otherwise the stale thread keeps Luca's shape and its
    // message list hides the hero. Also persist this as the user's default
    // landing. The first message will create a thread under this agent.
    setPendingTargetKind('agent');
    setPendingAgentId(agentId);
    persistChatTarget({ kind: 'agent', id: agentId });
    useThreadStore.setState({ currentThreadId: null, messages: [] });
    navigate('/chat');
  }, [navigate, persistChatTarget]);

  const sendGuardianMessage = useCallback(async () => {
    if (connectedChatActive || threadMetadataPending) return;
    if (!input.trim() || !user || guardianStreaming || modelKeyMissing) return;

    const messageText = input.trim();
    let tid = currentThreadId;
    if (!tid) {
      tid = await createThread(user.id, pendingTargetKind === 'agent' ? pendingAgentId : 'luca', pendingProjectId, { runtimeMode: 'agent' });
      setPendingProjectId(null);
      navigate(`/chat/${tid}`, { replace: true });
    }

    // Add user message to guardian conversation
    setGuardianMessages((prev) => [...prev, { role: 'user', content: messageText }]);

    // Save user message to DB — tag it as `guardian` so it stays in the
    // observer alcove and never appears in the main chat thread.
    try {
      await insertMessageWithFreshSession({
        thread_id: tid,
        user_id: user.id,
        role: 'user',
        content: messageText,
        agent: 'guardian',
      });
    } catch (err) {
      setGuardianMessages((prev) => [...prev, {
        role: 'assistant',
        content: err instanceof Error ? `Could not save that observer note: ${err.message}` : 'Could not save that observer note.',
      }]);
      return;
    }

    setInput('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    if (!isMobile && useShellVersionStore.getState().version === 'desktop') {
      requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
    }

    // Stream Observer response
    setGuardianStreaming(true);
    setGuardianStreamingContent('');

    try {
      const { supabase } = await import('@/integrations/supabase/client');
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const session = (await supabase.auth.getSession()).data.session;
      const controller = new AbortController();
      guardianAbortRef.current = controller;
      const resp = await fetch(`${supabaseUrl}/functions/v1/chat-guardian`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({ thread_id: tid, message: messageText }),
        signal: controller.signal,
      });

      if (!resp.ok) {
        const err = await parseEdgeError(resp.clone()).catch(() => ({ message: `Request failed (${resp.status})` } as any));
        const isMissingKey = /api key/i.test(err.message || '') || err.code === 'unauthorized';
        const friendly = isMissingKey
          ? 'No model API key configured. Open Settings -> Models to add your OpenRouter key.'
          : friendlyMessage(err);
        setGuardianMessages((prev) => [...prev, { role: 'assistant', content: friendly }]);
        return;
      }

      const reader = resp.body?.getReader();
      const decoder = new TextDecoder();
      let fullContent = '';
      let committed = false;

      const commitFinal = (content: string) => {
        if (committed || !content) return;
        committed = true;
        // Atomically swap streaming buffer → committed message to avoid
        // a frame where both the streaming bubble and the final message
        // are visible (which looked like a duplicate).
        setGuardianMessages((prev) => [...prev, { role: 'assistant', content }]);
        setGuardianStreamingContent('');
        setGuardianStreaming(false);
      };

      const processGuardianLine = (line: string) => {
        if (!line.startsWith('data: ')) return;
        const payload = line.slice(6).trim();
        if (!payload || payload.startsWith(':')) return;
        try {
          const data = JSON.parse(payload);
          if (data.type === 'content') {
            fullContent += data.text;
            setGuardianStreamingContent(fullContent);
          } else if (data.type === 'error') {
            committed = true;
            setGuardianMessages((prev) => [...prev, { role: 'assistant', content: data.text || 'Observer encountered an error.' }]);
            setGuardianStreamingContent('');
            fullContent = '';
          } else if (data.type === 'done') {
            commitFinal(fullContent);
          }
        } catch {
          // Skip non-JSON lines (heartbeats, etc)
        }
      };

      if (reader) {
        let lineBuffer = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          lineBuffer += decoder.decode(value, { stream: true });
          const lines = lineBuffer.split(/\r?\n/);
          lineBuffer = lines.pop() ?? '';
          for (const line of lines) {
            processGuardianLine(line);
          }
        }
        const tail = `${lineBuffer}${decoder.decode()}`;
        if (tail.trim()) {
          for (const line of tail.split(/\r?\n/)) {
            processGuardianLine(line);
          }
        }
      }

      // Fallback: stream ended without a `done` event
      commitFinal(fullContent);
    } catch (e: any) {
      if (e?.name !== 'AbortError') {
        setGuardianMessages((prev) => [...prev, { role: 'assistant', content: 'Connection lost. Please try again.' }]);
      }
    } finally {
      setGuardianStreaming(false);
      setGuardianStreamingContent('');
      guardianAbortRef.current = null;
      loadThreads();
    }
  }, [connectedChatActive, threadMetadataPending, input, user, currentThreadId, guardianStreaming, modelKeyMissing, createThread, pendingTargetKind, pendingAgentId, navigate, loadThreads]);

  const sendMessage = useCallback(async (options?: SendMessageOptions) => {
    const connectedRetryMessage = connectedChatActive && options?.connectedUserMessageId
      ? messages.find((message) => message.id === options.connectedUserMessageId && message.role === 'user' && message.thread_id === currentThreadId)
      : null;
    const sourceText = connectedRetryMessage?.content ?? (typeof options?.text === 'string' ? options.text : input);
    // The manuscript joins this one turn only when the reader presses Send.
    // Keep the editable draft (including on failure) to the author's own words.
    const submitted = withCitation(sourceText.trim(), embedded ? options?.reading : undefined);
    if (embedded && submitted.length > 32000) {
      setAttachmentError('The message and reading are too long. Select a shorter passage or shorten your question.');
      return;
    }
    if (local) {
      if (pendingAttachments.length) {
        setAttachmentError('File uploads require a signed-in chat.');
        return;
      }
      if (!sourceText.trim()) return;
      const id = local.send(threadId, submitted, activeAgentId, pendingProjectId, embedded);
      options?.onSaved?.();
      clearConversationDraft(draftKeyRef.current);
      setInput('');
      setReplyTarget(null);
      setAttachedTokens([]);
      if (id !== threadId) {
        if (onCreate) onCreate(id);
        else navigate('/chat/' + id);
      }
      if (embedded && local.sampleReply) {
        setComposerSending(true);
        try { await local.sampleReply(id); } finally { setComposerSending(false); }
      }
      return;
    }
    const replayAttachments = options?.attachments ?? null;
    const hiddenHandoff = options?.hiddenHandoff === true;
    if (modelKeyMissing) return;
    if (connectedChatActive && (hiddenHandoff || pendingAttachments.length || replayAttachments?.length || !currentThread?.selected_model)) {
      setAttachmentError('This connected conversation needs a saved model and supports text chat only.');
      return;
    }
    if (options?.connectedUserMessageId && !connectedRetryMessage) {
      setAttachmentError('Refresh history before recovering this saved user message.');
      return;
    }
    if ((!sourceText.trim() && pendingAttachments.length === 0 && !replayAttachments?.length) || !user || isStreaming || firstTurnHandoff) return;
    if (!replayAttachments && attachmentSendBlocked) {
      setAttachmentError('Wait for every attachment to finish processing, or retry the failed file.');
      return;
    }
    if (sendInFlightRef.current) return;
    sendInFlightRef.current = true;
    const clientTurnId = crypto.randomUUID();
    activeClientTurnIdRef.current = clientTurnId;
    activeConnectedTurnRef.current = connectedChatActive;
    activeConnectedUserMessageRef.current = connectedRetryMessage?.id ?? null;
    const connectedAbort = connectedChatActive ? new AbortController() : null;
    if (connectedAbort) abortRef.current = connectedAbort;
    cancelRequestedTurnIdRef.current = null;
    const rawTrimmed = submitted;
    const isComposerTextSend = !connectedRetryMessage
      && !hiddenHandoff
      && (typeof options?.text !== 'string' || options.text === input);
    const sentTokens = isDesktopShell && isComposerTextSend && attachedTokens.length > 0
      ? attachedTokens
      : [];
    const quotedReplyForSend =
      options?.replyTo !== undefined
        ? options.replyTo
        : (isComposerTextSend && !options?.existingUserMessageId ? replyTargetRef.current : null);
    const baseMessageText = rawTrimmed || 'Attached files.';
    const messageText = sentTokens.length > 0
      ? buildPromptWithTokens(baseMessageText, sentTokens)
      : baseMessageText;

    // Resolve inline `@model` / `@companion` tags when the user tags another
    // voice directly inside a regular chat (e.g. `@GPT-6.3 Astra` or `@Anima`).
    let resolvedMentionTargets: ResolvedInlineChatMention[] = [];
    if (!embedded && !connectedChatActive && !hiddenHandoff && !options?.target && !options?.existingUserMessageId && byokEnabled) {
      const candidateCompanions = agents.map((a) => ({ id: a.id, name: a.name }));
      const authoredText = splitReading(messageText)?.text ?? splitCitation(messageText, window.location.origin).text;
      resolvedMentionTargets = resolveInlineChatMentions(authoredText, sentTokens, candidateCompanions);
    }
    const primaryInlineMention = resolvedMentionTargets[0] ?? null;
    const isDifferentFromThreadDefault = primaryInlineMention
      ? (primaryInlineMention.kind === 'model'
        ? !(effectiveRuntimeMode === 'classic' && primaryInlineMention.id === selectedChatModel)
        : !(effectiveRuntimeMode === 'agent' && primaryInlineMention.id === activeAgentId))
      : false;
    const inlineOverrideActive = Boolean(
      primaryInlineMention && (isDifferentFromThreadDefault || resolvedMentionTargets.length > 1),
    );
    const turnOverride = options?.turnOverride === true || inlineOverrideActive;
    const remainingQueuedMentions: ResolvedInlineChatMention[] = options?.queuedMentions
      ?? (inlineOverrideActive ? resolvedMentionTargets.slice(1) : []);

    const requestRuntimeMode = connectedChatActive
      ? effectiveRuntimeMode
      : options?.target?.runtimeMode
        ?? (inlineOverrideActive && primaryInlineMention
          ? (primaryInlineMention.kind === 'model' ? 'classic' : 'agent')
          : effectiveRuntimeMode);
    const requestModel = connectedChatActive
      ? currentThread!.selected_model!
      : options?.target?.modelId
        ?? (inlineOverrideActive && primaryInlineMention?.kind === 'model'
          ? primaryInlineMention.id
          : selectedChatModel);
    const requestAgentId = connectedChatActive
      ? activeAgentId
      : options?.target?.agentId
        ?? (inlineOverrideActive && primaryInlineMention
          ? (primaryInlineMention.kind === 'agent'
            ? primaryInlineMention.id
            : resolveModelMindId(primaryInlineMention.id))
          : (requestRuntimeMode === 'classic' ? resolveModelMindId(requestModel) : activeAgentId));
    const requestMessageAgent = requestAgentId;
    const requestReasoningEffort = normalizeChatModelReasoningEffort(
      requestModel,
      options?.target?.reasoningEffort ?? thinkingEffort,
    );
    const requestResponderLabel = options?.target?.targetLabel
      ?? (inlineOverrideActive && primaryInlineMention
        ? (primaryInlineMention.kind === 'model'
          ? (agentNameById.get(resolveModelMindId(primaryInlineMention.id)) || primaryInlineMention.label)
          : primaryInlineMention.label)
        : (requestRuntimeMode === 'classic'
          ? (agentNameById.get(resolveModelMindId(requestModel)) || getChatModelLabel(requestModel))
          : getAgentDisplayName(requestAgentId, agentNameById)));
    // Lazily materialize a persistent Model-Mind the moment a user talks to or
    // tags a frontier model (never before first contact).
    if (user && !connectedChatActive && byokEnabled && requestRuntimeMode === 'classic' && requestModel) {
      void useAgentSettingsStore.getState().ensureModelMind(user.id, requestModel);
    }
    const retryTarget: ChatRetryTarget = {
      runtimeMode: requestRuntimeMode,
      modelId: requestModel,
      agentId: requestAgentId,
      targetLabel: requestResponderLabel,
      reasoningEffort: requestReasoningEffort,
    };
    activeSendTargetRef.current = retryTarget;
    const targetMetadata = {
      target_kind: requestRuntimeMode === 'classic' ? 'model' : 'agent',
      target_id: requestRuntimeMode === 'classic' ? requestModel : requestAgentId,
      target_label: requestResponderLabel,
      ...(turnOverride ? { guest_turn: true } : {}),
      reasoning_effort: requestReasoningEffort,
      retry_target: retryTarget,
      retry_text: messageText,
      ...(connectedChatActive ? { provider_connection_id: currentThread!.provider_connection_id } : {}),
    };

    // Dismiss welcome back on first message
    if (welcomeBack) setWelcomeBack(null);

    inputCaptureRef.current = messageText;
    if (!turnOverride) {
      persistChatTarget(requestRuntimeMode === 'classic'
        ? { kind: 'model', id: requestModel }
        : { kind: 'agent', id: requestAgentId });
    }
    const skipUserInsert = Boolean(options?.existingUserMessageId);
    const isFirstTurn = !hiddenHandoff && !skipUserInsert && !currentThreadId && !options?.threadIdOverride && messages.length === 0 && !options?.text;

    /* ── THE SEND MOMENT ──────────────────────────────────────────────
       Everything the eye needs happens here, before the first `await`:
       your message is on screen, the box is empty, and the reply
       placeholder is mounted. The database round trip that follows is
       bookkeeping — it must never be something you wait to see.

       The optimistic row carries a client-side id and is inserted under
       that SAME id, so there is no swap: threadStore.addMessage returns
       early on a duplicate id, and mergeRealtimeMessage keeps the row
       already present. Failure keeps the row and marks it; it never
       erases what you wrote. */
    const optimisticThreadId = options?.threadIdOverride ?? currentThreadId;
    const optimisticId = crypto.randomUUID();
    const useOptimisticRow = !connectedRetryMessage && !hiddenHandoff && !skipUserInsert && !isFirstTurn && !!optimisticThreadId;
    const shouldClearComposer = !skipUserInsert && (hiddenHandoff || !options?.text || options.text === input);
    const clearComposer = () => {
      clearConversationDraft(draftKeyRef.current);
      setInput('');
      setComposerCaret(0);
      setAttachedTokens([]);
      setReplyTarget(null);
      setPaletteDismissedAt(null);
      if (!embedded) clearAttachments();
      uploadBatchIdRef.current = crypto.randomUUID();
      setAttachmentError(null);
      if (textareaRef.current) textareaRef.current.style.height = 'auto';
      if (!isMobile && useShellVersionStore.getState().version === 'desktop') {
        requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
      }
    };
    const markOptimisticRowFailed = (detail: string) => {
      if (!useOptimisticRow) return;
      patchMessage(optimisticId, {
        metadata: {
          client_turn_id: clientTurnId,
          idempotency_key: `chat:${optimisticThreadId}:${clientTurnId}`,
          access_tier: accessTier,
          send_failed: true,
          send_error: detail,
          ...(connectedChatActive ? { provider_connection_id: currentThread!.provider_connection_id } : {}),
        },
      } as Partial<Message>);
    };

    setComposerSending(true);

    if (isFirstTurn) {
      setFirstTurnHandoff({
        id: crypto.randomUUID(),
        text: messageText,
        agentLabel: requestResponderLabel,
        attachmentCount: pendingAttachments.length + (replayAttachments?.length ?? 0),
        startedAt: new Date().toISOString(),
      });
      clearConversationDraft(draftKeyRef.current);
      setInput('');
      setComposerCaret(0);
      setAttachedTokens([]);
      setReplyTarget(null);
      setPaletteDismissedAt(null);
      if (textareaRef.current) textareaRef.current.style.height = 'auto';
      if (!isMobile && useShellVersionStore.getState().version === 'desktop') {
        requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
      }
    } else if (useOptimisticRow) {
      addMessage({
        id: optimisticId,
        thread_id: optimisticThreadId!,
        user_id: user.id,
        role: 'user',
        content: messageText,
        model: null,
        agent: null,
        thinking_content: null,
        tokens_used: null,
        bookmarked: false,
        attachment_ids: [],
        attachments: replayAttachments ?? null,
        metadata: {
          client_turn_id: clientTurnId,
          idempotency_key: `chat:${optimisticThreadId}:${clientTurnId}`,
          access_tier: accessTier,
          ...(quotedReplyForSend ? { reply_to: quotedReplyForSend } : {}),
          ...(connectedChatActive ? { provider_connection_id: currentThread!.provider_connection_id } : {}),
        },
      } as any);
      if (shouldClearComposer) clearComposer();
    }

    // Mount the reply placeholder in the same tick, so the most anxious
    // window — did it hear me? — is never the silent one.
    if (!hiddenHandoff) {
      completedStreamMessageIdRef.current = null;
      setLingeringStream(null);
      setLingeringThinking(null);
      setStreaming(true);
      flushStreamBufferNow('', '');
      setStreamingVariants([]);
      setIsSynthesizing(false);
      setStreamingMediaGen(null);
    }

    let tid = options?.threadIdOverride ?? currentThreadId;
    let createdThread = false;
    if (!tid) {
      try {
        tid = await createThread(user.id, turnOverride ? activeMindAgentId : requestAgentId, pendingProjectId, {
          runtimeMode: turnOverride ? effectiveRuntimeMode : requestRuntimeMode,
          selectedModel: (turnOverride ? effectiveRuntimeMode : requestRuntimeMode) === 'classic'
            ? (turnOverride ? selectedChatModel : requestModel)
            : null,
        });
        setPendingProjectId(null);
        createdThread = true;
      } catch (err) {
        sendInFlightRef.current = false;
        activeClientTurnIdRef.current = null;
        activeConnectedTurnRef.current = false;
        activeConnectedUserMessageRef.current = null;
        if (connectedAbort) abortRef.current = null;
        activeSendTargetRef.current = null;
        setFirstTurnHandoff(null);
        setComposerSending(false);
        setStreaming(false);
        if (isFirstTurn && !options?.text) {
          setInput(sourceText);
          if (sentTokens.length > 0) setAttachedTokens(sentTokens);
        }
        setAttachmentError(err instanceof Error ? err.message : 'Could not start a new conversation');
        return;
      }
    }

    let uploadedAttachments: PersistedAttachment[] = replayAttachments ?? [];
    try {
      if (!replayAttachments) {
        uploadedAttachments = await uploadPendingAttachments(tid);
      }
    } catch (err) {
      sendInFlightRef.current = false;
      activeClientTurnIdRef.current = null;
      activeConnectedTurnRef.current = false;
      activeConnectedUserMessageRef.current = null;
      if (connectedAbort) abortRef.current = null;
      activeSendTargetRef.current = null;
      setFirstTurnHandoff(null);
      setComposerSending(false);
      setStreaming(false);
      // If we just created an empty thread on a first turn and attachment
      // upload failed before any message persisted, remove the orphaned empty
      // thread so it doesn't strand a blank "New conversation" in the rail.
      if (createdThread && tid) {
        void useThreadStore.getState().deleteThread(tid);
      }
      // The row is already on screen — mark it rather than deleting what the
      // person wrote (MESSAGING_FEEL_AUDIT P4: failures must not self-erase).
      markOptimisticRowFailed(err instanceof Error ? err.message : 'Attachment upload failed');
      if (isFirstTurn && !options?.text) setInput(sourceText);
      setAttachmentError(err instanceof Error ? err.message : 'Attachment upload failed');
      return;
    }

    let persistedUserMessage: Message | null = connectedRetryMessage
      ?? (options?.existingUserMessageId
        ? ({ id: options.existingUserMessageId, content: messageText } as Message)
        : null);
    const uploadedAttachmentIds = uploadedAttachments
      .map((attachment) => attachment.descriptor?.id || (attachment.meta?.attachment_id as string | undefined))
      .filter((id): id is string => Boolean(id));
    const persistChatError = async (
      content: string,
      metadata: Record<string, unknown>,
    ) => {
      const id = crypto.randomUUID();
      const row = {
        id,
        thread_id: tid!,
        user_id: user.id,
        role: 'assistant',
        content,
        model: connectedChatActive || requestRuntimeMode === 'classic' ? requestModel : null,
        agent: requestMessageAgent,
        thinking_content: null,
        tokens_used: null,
        bookmarked: false,
        kind: 'agent_error' as const,
        metadata: {
          agent: requestMessageAgent,
          ...targetMetadata,
          retry_attachments: uploadedAttachments.length > 0 ? uploadedAttachments : null,
          client_turn_id: clientTurnId,
          ...(connectedChatActive ? { provider_user_message_id: persistedUserMessage?.id ?? null } : {}),
          ...metadata,
        },
      };
      addMessage(row as any);
      try {
        await insertMessageWithFreshSession(row as any);
      } catch (persistError) {
        console.warn('persist chat error failed', persistError);
      }
    };
    if (!hiddenHandoff && !connectedRetryMessage && !skipUserInsert) {
      try {
        const inserted = await insertMessageWithFreshSession({
          // Same id the optimistic row already carries, so the persisted row
          // IS that row — addMessage returns early on a duplicate id and
          // realtime keeps the one already present. No swap, no flicker.
          ...(useOptimisticRow ? { id: optimisticId } : {}),
          thread_id: tid,
          user_id: user.id,
          role: 'user',
          content: messageText,
          attachment_ids: uploadedAttachmentIds,
          attachments: uploadedAttachments.length > 0 ? uploadedAttachments as any : null,
          metadata: {
            client_turn_id: clientTurnId,
            idempotency_key: `chat:${tid}:${clientTurnId}`,
            access_tier: accessTier,
            ...(quotedReplyForSend ? { reply_to: quotedReplyForSend } : {}),
            ...(connectedChatActive ? { provider_connection_id: currentThread!.provider_connection_id } : {}),
          },
        } as any);
        persistedUserMessage = inserted as unknown as Message;
      } catch (insertUserError) {
        sendInFlightRef.current = false;
        activeClientTurnIdRef.current = null;
        activeConnectedTurnRef.current = false;
        activeConnectedUserMessageRef.current = null;
        if (connectedAbort) abortRef.current = null;
        activeSendTargetRef.current = null;
        setFirstTurnHandoff(null);
        setComposerSending(false);
        setStreaming(false);
        if (isFirstTurn && !options?.text) {
          setInput(sourceText);
          if (sentTokens.length > 0) setAttachedTokens(sentTokens);
        }
        const authExpired = isMessagePersistenceAuthError(insertUserError);
        // The compact composer has no retry card. Keep the unsent draft on
        // the allocated thread, so a retry won't create a second chat.
        if (onCreate) {
          if (useOptimisticRow) removeMessage(optimisticId);
          writeConversationDraft(chatDraftKey(tid), sourceText);
          if (createdThread) onCreate(tid);
          else setInput(sourceText);
          setAttachmentError(authExpired
            ? 'Couldn’t save this message. Sign in again to retry.'
            : 'Couldn’t save this message. Your draft is here.');
          return;
        }
        const detail = insertUserError instanceof Error ? insertUserError.message : String(insertUserError);
        // The row stays where it is, marked — the retry card below carries
        // `retry_text`, so nothing the person wrote is ever lost. The composer
        // is NOT refilled: a half-restored box is worse than an honest failure.
        markOptimisticRowFailed(detail);
        addMessage({
          thread_id: tid, user_id: user.id, role: 'assistant',
          content: authExpired ? 'Could not save your message. Please sign in again, then retry.' : 'Could not save your message. Please try again.',
          model: requestRuntimeMode === 'classic' ? requestModel : null, agent: requestMessageAgent, thinking_content: null, tokens_used: null, bookmarked: false,
          kind: 'agent_error',
          metadata: {
            agent: requestMessageAgent,
            ...targetMetadata,
            message: authExpired ? 'Could not save your message. Sign in again, then retry.' : 'Could not save your message.',
            detail,
            retry_text: messageText,
            retry_attachments: uploadedAttachments.length > 0 ? uploadedAttachments : null,
            auth_expired: authExpired,
          },
        } as any);
        return;
      }

      if (useOptimisticRow) {
        // The row is already on screen under this id; only the attachment
        // payload the upload produced is new.
        patchMessage(optimisticId, {
          attachment_ids: uploadedAttachmentIds,
          attachments: uploadedAttachments.length > 0 ? uploadedAttachments : null,
        } as Partial<Message>);
      } else {
        addMessage({
          ...persistedUserMessage!,
          attachment_ids: uploadedAttachmentIds,
          attachments: uploadedAttachments.length > 0 ? uploadedAttachments : null,
        } as Message);
      }
    }
    if (persistedUserMessage) options?.onSaved?.();
    if (connectedChatActive) activeConnectedUserMessageRef.current = persistedUserMessage?.id ?? null;
    setFirstTurnHandoff(null);
    setComposerSending(false);

    if (!useOptimisticRow && shouldClearComposer) {
      clearComposer();
    }

    if (createdThread && onCreate) {
      onCreate(tid);
    } else if (createdThread) {
      // Signal to the next mount that this is a continuation of an in-flight
      // send, not a fresh navigation — skip the route-level viewFadeIn so the
      // first message animates seamlessly with the rest of the message list.
      try { sessionStorage.setItem('luca:freshSendNav', '1'); } catch { /* */ }
      navigate(`/chat/${tid}`, { replace: true });
    }

    // Stream response. The placeholder already mounted in the send moment
    // above; this only covers the hidden-handoff path, which has no composer.
    if (hiddenHandoff) {
      completedStreamMessageIdRef.current = null;
      setLingeringStream(null);
      setLingeringThinking(null);
      setStreaming(true);
      flushStreamBufferNow('', '');
      setStreamingVariants([]);
      setIsSynthesizing(false);
      setStreamingMediaGen(null);
    }

    const controller = connectedAbort ?? new AbortController();
    abortRef.current = controller;
    let fullContent = '';
    let fullThinking = '';
    let streamAborted = false;
    let suppressLingeringOnExit = false;

    try {
      const { supabase } = await import('@/integrations/supabase/client');
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const session = (await supabase.auth.getSession()).data.session;
      const edgeMessageTextRaw =
        !connectedChatActive && requestAgentId === 'luca' && requestRuntimeMode === 'agent' &&
        !splitReading(messageText) && looksLikeSimulationTurnRequest(messageText)
          ? withClientSimulationTurnDirective(messageText)
          : messageText;
      const edgeMessageText = quotedReplyForSend
        ? `${buildReplyPromptPrefix(quotedReplyForSend)}${edgeMessageTextRaw}`
        : edgeMessageTextRaw;
      const resp = await fetch(`${supabaseUrl}/functions/v1/${connectedChatActive ? 'provider-chat' : 'chat-multi'}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`,
          'Idempotency-Key': `chat:${tid}:${clientTurnId}`,
        },
          body: JSON.stringify(connectedChatActive ? connectedChatRequest(currentThread!, persistedUserMessage!) : {
            thread_id: tid,
            message: edgeMessageText,
            source_message_id: persistedUserMessage?.id,
            client_turn_id: clientTurnId,
            attachment_ids: uploadedAttachmentIds,
            attachments: uploadedAttachments,
            model: requestModel,
            runtime_mode: requestRuntimeMode,
            ...(turnOverride ? { turn_override: true } : {}),
            ...(turnOverride && requestRuntimeMode === 'agent' ? { target_agent_id: requestAgentId } : {}),
            memory_enabled: memoryEnabled,
            reasoning_effort: requestReasoningEffort,
            ensemble: !turnOverride && byokEnabled && ensembleActive,
            agent_mode: requestRuntimeMode === 'agent' ? 'agent' : 'chat',
            client_context: {
              route: embedded ? '/chat/' + tid : window.location.pathname,
              view: 'chat',
              thread_id: tid,
              active_agent_id: requestAgentId,
              active_agent_name: requestRuntimeMode === 'classic' ? requestResponderLabel : currentAgentLabel,
              selected_model: requestModel,
              runtime_mode: requestRuntimeMode,
              access_tier: accessTier,
              composer_surface: hiddenHandoff ? 'hidden_onboarding_handoff' : landingAutosend ? 'landing_handoff' : 'chat',
              onboarding_handoff: hiddenHandoff,
              sidebar_visible: sidebarVisible,
            observer_alcove_open: alcoveOpen,
          },
        }),
        signal: controller.signal,
      });

      if (!resp.ok) {
        const err = await parseEdgeError(resp.clone()).catch(() => ({ message: `Request failed (${resp.status})` } as any));
        const friendly = friendlyMessage(err);
        const isMissingKey = !connectedChatActive && (/api key/i.test(err.message || '') || err.code === 'unauthorized');
        const message = isMissingKey
          ? 'No model API key configured.'
          : friendly;
        const detail = [
          err.code ? `code: ${err.code}` : null,
          err.requestId ? `request_id: ${err.requestId}` : null,
          `status: ${resp.status}`,
        ].filter(Boolean).join('  •  ');
        await persistChatError(
          isMissingKey
            ? `${message}\n\n[Open Settings → Models](/settings/models) to add your OpenRouter key.`
            : message,
          {
            message,
            detail,
            provider_status: resp.status,
            code: err.code,
            request_id: err.requestId,
          },
        );
        return;
      }

      if (connectedChatActive) {
        const result = await readConnectedChatStream(resp, (content) => {
          fullContent = content;
          scheduleStreamBufferUpdate(content, fullThinking);
        });
        if (result.status === 'complete') {
          fullContent = result.content;
          flushStreamBufferNow(fullContent, fullThinking);
          completedStreamMessageIdRef.current = result.messageId;
          addMessage({
            id: result.messageId, thread_id: tid!, user_id: user.id, role: 'assistant',
            content: result.content, model: result.model, agent: requestMessageAgent,
            thinking_content: null, tokens_used: result.tokensUsed, bookmarked: false,
            metadata: { ...targetMetadata, provider_turn_id: persistedUserMessage!.id, provider_status: 'complete', local_stream_stub: true },
          });
          options?.onConnectedRecovery?.();
          void loadMessages(tid!);
        } else {
          suppressLingeringOnExit = true;
          await persistChatError(result.message, { message: result.message, code: result.code, partial_content: result.content || null, provider_status: 'interrupted' });
          setLingeringStream(null);
          setLingeringThinking(null);
        }
        return;
      }

      const reader = resp.body?.getReader();
      const decoder = new TextDecoder();
      const collectedVariants: Array<{ model: string; content: string; thinking?: string | null }> = [];
      const collectedRankings: RankingEntry[] = [];
      let collectedAggregate: AggregateEntry[] = [];
      let collectedLabelToModel: Record<string, string> = {};
      // Council v2 trace assembly (parallel to legacy collected*).
      const collectedProposers: CouncilV2Proposer[] = [];
      const collectedCrosstalk: CouncilV2Crosstalk[] = [];
      let collectedVerdict: 'synthesize' | 'diverge' | null = null;
      let collectedCritique: CouncilV2Critique | null = null;
      let collectedRevised: string | null = null;
      let agentTraceStarted = false;
      let sawInlineProposalTool = false;

      const appendAgentTrace = (line: string | null) => {
        if (!line) return;
        const prefix = agentTraceStarted ? '' : '— Agent activity —\n';
        agentTraceStarted = true;
        fullThinking += `${fullThinking ? '\n' : ''}${prefix}${line}`;
        scheduleStreamBufferUpdate(fullContent, fullThinking);
      };

      const handleSseBlock = (block: string) => {
        const payload = block
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n');
        if (!payload || payload === '[DONE]') return;
        try {
          const data = JSON.parse(payload);
          if (
            data.type === 'agent_runtime' ||
            data.type === 'tool_progress' ||
            data.type === 'tool_start' ||
            data.type === 'tool_result'
          ) {
            appendAgentTrace(agentTraceLine(data));
            if (data.tool === 'propose_commons_profile_update') {
              sawInlineProposalTool = true;
            }
          }
          if (isImageGenerationTool(data.tool) && tid) {
            const mode: 'create' | 'edit' = isImageEditTool(data.tool) ? 'edit' : 'create';
            if (data.type === 'tool_start') {
              const toolInput = data.input && typeof data.input === 'object'
                ? (data.input as Record<string, unknown>)
                : null;
              const prompt = typeof toolInput?.prompt === 'string' && toolInput.prompt.trim()
                ? toolInput.prompt.trim()
                : undefined;
              const aspectRatio = mapImageAspectRatio(toolInput?.aspect_ratio ?? toolInput?.aspectRatio);
              setStreamingMediaGen({
                id: crypto.randomUUID(),
                threadId: tid,
                mode,
                status: 'generating',
                prompt,
                aspectRatio,
                retryPrompt: messageText,
              });
            } else if (data.type === 'tool_progress') {
              setStreamingMediaGen((prev) => (
                prev && prev.status === 'generating' && prev.threadId === tid
                  ? prev
                  : {
                      id: crypto.randomUUID(),
                      threadId: tid,
                      mode,
                      status: 'generating',
                      aspectRatio: '4 / 3',
                      retryPrompt: messageText,
                    }
              ));
            } else if (data.type === 'tool_result') {
              const toolErr = parseImageToolError(data.output, data.error);
              if (toolErr) {
                setStreamingMediaGen((prev) => ({
                  id: prev?.id ?? crypto.randomUUID(),
                  threadId: tid,
                  mode: prev?.mode ?? mode,
                  status: 'error',
                  prompt: prev?.prompt,
                  aspectRatio: prev?.aspectRatio ?? '4 / 3',
                  errorMessage: toolErr,
                  retryPrompt: prev?.retryPrompt ?? messageText,
                }));
              } else {
                setStreamingMediaGen(null);
              }
            } else if (data.type === 'tool_error' || data.type === 'agent_tool_error') {
              const fallbackErr = mode === 'edit' ? 'Couldn’t edit image' : 'Couldn’t create image';
              const toolErr = parseImageToolError(data.output, data.error ?? data.text) ?? fallbackErr;
              setStreamingMediaGen((prev) => ({
                id: prev?.id ?? crypto.randomUUID(),
                threadId: tid,
                mode: prev?.mode ?? mode,
                status: 'error',
                prompt: prev?.prompt,
                aspectRatio: prev?.aspectRatio ?? '4 / 3',
                errorMessage: toolErr,
                retryPrompt: prev?.retryPrompt ?? messageText,
              }));
            }
          }
          if (data.type === 'variant') {
                // Council v2 keys variants by character; legacy by model.
                if (data.character) {
                  collectedProposers.push({
                    character: data.character as CouncilV2Character,
                    content: data.text,
                    thinking: data.thinking || null,
                  });
                  setStreamingProposers([...collectedProposers]);
                  // Surface this proposer's reasoning in the peek window so
                  // the user sees actual content flowing during the council
                  // pre-content stages, not just a phase label.
                  if (data.thinking) {
                    const label = (data.character as string).charAt(0).toUpperCase() + (data.character as string).slice(1);
                    fullThinking += (fullThinking ? '\n\n' : '') + `— ${label} —\n${data.thinking}`;
                    scheduleStreamBufferUpdate(fullContent, fullThinking);
                  }
                } else {
                  collectedVariants.push({ model: data.model, content: data.text, thinking: data.thinking || null });
                  setStreamingVariants([...collectedVariants]);
                }
                setCouncilPhase((prev) => (prev === 'idle' ? 'voices' : prev));
              } else if (data.type === 'proposer_thinking') {
                // Council v2 emits this when a proposer's reasoning lands
                // (separate from the variant's content). Pipe into the same
                // peek-window stream so the reasoning hub stays alive across
                // the whole council pipeline.
                if (data.text && data.character) {
                  const label = (data.character as string).charAt(0).toUpperCase() + (data.character as string).slice(1);
                  fullThinking += (fullThinking ? '\n\n' : '') + `— ${label} —\n${data.text}`;
                  scheduleStreamBufferUpdate(fullContent, fullThinking);
                }
              } else if (data.type === 'crosstalk') {
                collectedCrosstalk.push({
                  character: data.character as CouncilV2Character,
                  content: data.text,
                  source: 'crosstalk',
                });
                setStreamingCrosstalk([...collectedCrosstalk]);
                setCouncilPhase('deliberating');
                // Briefly surface the cross-pollinated draft in the peek
                // window too (truncated) so the deliberation reads as
                // actually moving through phases.
                if (data.text) {
                  const label = (data.character as string).charAt(0).toUpperCase() + (data.character as string).slice(1);
                  const snippet = String(data.text).slice(0, 320);
                  fullThinking += (fullThinking ? '\n\n' : '') + `— ${label} (revised) —\n${snippet}${String(data.text).length > 320 ? '…' : ''}`;
                  scheduleStreamBufferUpdate(fullContent, fullThinking);
                }
              } else if (data.type === 'crosstalk_starting') {
                setCouncilPhase('deliberating');
              } else if (data.type === 'crosstalk_done' || data.type === 'crosstalk_skipped') {
                /* phase will advance on chairman_starting */
              } else if (data.type === 'crosstalk_error') {
                /* surfaced in metadata.crosstalk via the source='proposer' fallback */
              } else if (data.type === 'verdict') {
                collectedVerdict = data.verdict;
                setStreamingVerdict(data.verdict);
              } else if (data.type === 'critique_starting') {
                setCouncilPhase('critiquing');
              } else if (data.type === 'critique') {
                collectedCritique = {
                  voice_drift_detected: !!data.voice_drift_detected,
                  confidence: typeof data.confidence === 'number' ? data.confidence : 0,
                  critique: data.critique || '',
                  suggested_revision: data.suggested_revision ?? null,
                };
                setStreamingCritique(collectedCritique);
              } else if (data.type === 'revised_content') {
                collectedRevised = data.text;
                setStreamingRevised(data.text);
                // Replace the streaming content with the revised version so
                // the user sees the polished pass.
                fullContent = data.text;
                flushStreamBufferNow(fullContent, fullThinking);
              } else if (data.type === 'ranking_starting') {
                setCouncilPhase('deliberating');
              } else if (data.type === 'ranking') {
                collectedRankings.push({
                  judge_model: data.judge_model,
                  raw_text: data.raw_text,
                  parsed_ranking: data.parsed_ranking,
                });
                setStreamingRankings([...collectedRankings]);
              } else if (data.type === 'aggregate_ranking') {
                collectedAggregate = data.ordering as AggregateEntry[];
                setStreamingAggregate(collectedAggregate);
                if (data.label_to_model) collectedLabelToModel = data.label_to_model;
              } else if (data.type === 'chairman_starting' || data.type === 'synthesizing') {
                setCouncilPhase('speaking');
                setIsSynthesizing(true);
              } else if (data.type === 'recall' && Array.isArray(data.items)) {
                const items = (data.items as Array<Record<string, unknown>>)
                  .filter((it) => typeof it?.id === 'string' && it.id.trim().length > 0)
                  .map((it) => ({
                    id: String(it.id),
                    excerpt: typeof it.excerpt === 'string' ? it.excerpt : '',
                    activation: typeof it.activation === 'number' ? it.activation : null,
                    score: typeof it.score === 'number' ? it.score : null,
                    tags: Array.isArray(it.tags)
                      ? it.tags.filter((t): t is string => typeof t === 'string').slice(0, 3)
                      : [],
                    timestamp: null,
                  }));
                if (items.length > 0) {
                  const burstAgentId =
                    typeof data.agent_id === 'string' && data.agent_id
                      ? data.agent_id
                      : (requestAgentId || activeMindAgentId);
                  const burstThreadId =
                    typeof data.thread_id === 'string' && data.thread_id
                      ? data.thread_id
                      : tid ?? null;
                  useLiveMindStore.getState().pushBurst({
                    key: `sse:${burstThreadId ?? 'none'}:${burstAgentId}:${items.map((x) => x.id).join(',')}`,
                    kind: 'recall',
                    agentId: burstAgentId,
                    threadId: burstThreadId,
                    messageId: null,
                    at: new Date().toISOString(),
                    items,
                    writes: [],
                    animate: true,
                  });
                }
              } else if (data.type === 'content') {
                fullContent += data.text;
                scheduleStreamBufferUpdate(fullContent, fullThinking);
              } else if (data.type === 'thinking') {
                // In council mode, fullThinking already carries proposer +
                // crosstalk segments with character headers. Insert a
                // Chairman header on the first chairman thinking chunk so
                // the trail stays readable when expanded after stream ends.
                const isCouncilTrail = collectedProposers.length > 0 && /— [A-Z]/.test(fullThinking);
                const needsChairmanHeader = isCouncilTrail && !fullThinking.includes('— Chairman —');
                if (needsChairmanHeader) {
                  fullThinking += (fullThinking ? '\n\n' : '') + '— Chairman —\n' + String(data.text || '').trimStart();
                } else {
                  fullThinking = appendStreamingDelta(fullThinking, data.text);
                }
                scheduleStreamBufferUpdate(fullContent, fullThinking);
              } else if (data.type === 'done') {
                flushStreamBufferNow(fullContent, fullThinking);
                if (typeof data.message_id === 'string') {
                  completedStreamMessageIdRef.current = data.message_id;
                }
                if (data.duplicate) {
                  if (tid) {
                    void loadMessages(tid);
                    void loadThreads();
                    void loadArtifacts(tid);
                  }
                  return;
                }
                // Hydrate council trace into message metadata. Prefer council_v2
                // shape when the new pipeline ran; fall back to legacy 'council'
                // for backward compat with any pre-v2 traffic.
                let councilMetadata: any = null;
                if (collectedProposers.length > 0) {
                  councilMetadata = {
                    kind: 'council_v2',
                    proposers: collectedProposers,
                    crosstalk: collectedCrosstalk,
                    verdict: collectedVerdict ?? 'synthesize',
                    critique: collectedCritique,
                    revised_content: collectedRevised,
                  };
                } else if (collectedVariants.length > 0) {
                  councilMetadata = {
                    kind: 'council',
                    variants: collectedVariants,
                    rankings: collectedRankings,
                    aggregate: collectedAggregate,
                    label_to_model: collectedLabelToModel,
                  };
                }
                const assistantMessageId = typeof data.message_id === 'string' ? data.message_id : crypto.randomUUID();
                completedStreamMessageIdRef.current = assistantMessageId;
                const assistantAttachments = Array.isArray(data.attachments) ? data.attachments : null;
                const hasGeneratedImage = Boolean(assistantAttachments?.some((att: any) => att?.type === 'image'));
                setStreamingMediaGen((prev) => (hasGeneratedImage || prev?.status !== 'error' ? null : prev));
                addMessage({
                  id: assistantMessageId,
                  thread_id: tid!, user_id: user.id, role: 'assistant',
                  content: fullContent, model: data.model || requestModel, agent: requestMessageAgent,
                  thinking_content: fullThinking || null,
                  tokens_used: data.tokens_used || null,
                  bookmarked: false,
                  attachments: assistantAttachments,
                  // Store variants as extra metadata on the message object (legacy convenience)
                  ...(collectedVariants.length > 0 ? { variants: collectedVariants } : {}),
                  metadata: {
                    ...(councilMetadata || {}),
                    ...targetMetadata,
                    request_id: data.request_id || null,
                    provider_status: 'completed',
                    local_stream_stub: true,
                  },
                } as any);
                const localSimulationArtifacts = extractStreamingArtifacts(fullContent, { threadId: tid!, userId: user.id })
                  .filter((artifact) => artifact.kind === 'simulation')
                  .map((artifact) => ({
                    ...artifact,
                    id: artifact.id.replace(/^stream-/, `local-${assistantMessageId}-`),
                    source_message_id: assistantMessageId,
                    created_at: new Date().toISOString(),
                  }));
                if (localSimulationArtifacts.length > 0) {
                  addLocalArtifacts(tid!, localSimulationArtifacts);
                }
                justStreamedRef.current = true;
                if (tid) {
                  loadArtifacts(tid);
                  if (sawInlineProposalTool || data.reload_messages === true) {
                    void loadMessages(tid);
                  }
                }
              } else if (data.type === 'error') {
                setStreamingMediaGen(null);
                void persistChatError(
                  data.text || 'The model stream failed mid-response.',
                  {
                    message: data.text || 'Stream error',
                    detail: data.detail || null,
                    provider_status: data.status || null,
                    code: data.code || 'upstream_error',
                    request_id: data.request_id || null,
                    partial_content: fullContent || null,
                  },
                );
              }
        } catch {
          // The stream may already have ended or the fallback row may fail locally.
        }
      };

      if (reader) {
        let sseBuffer = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const blocks = sseBuffer.split(/\r?\n\r?\n/);
          sseBuffer = blocks.pop() ?? '';
          blocks.forEach(handleSseBlock);
        }
        const tail = `${sseBuffer}${decoder.decode()}`;
        if (tail.trim()) handleSseBlock(tail);
      }
    } catch (e: any) {
      setStreamingMediaGen(null);
      if (e?.name === 'AbortError') streamAborted = true;
      if (connectedChatActive || e.name !== 'AbortError') {
        const interruptedMessage = connectedChatActive ? 'The answer was interrupted. Refresh history before retrying.' : 'Connection lost while streaming.';
        await persistChatError(interruptedMessage, {
          message: interruptedMessage,
          detail: connectedChatActive ? null : String(e?.message || e),
          provider_status: 'connection_lost',
          code: 'connection_lost',
          partial_content: fullContent || null,
        });
        if (connectedChatActive) {
          suppressLingeringOnExit = true;
          setLingeringStream(null);
          setLingeringThinking(null);
        }
      }
    } finally {
      // Capture lingeringStream ONCE on isStreaming true -> false so the
      // handover stays seamless without per-token ChatView re-renders.
      if (!suppressLingeringOnExit && !streamAborted && fullContent) {
        setLingeringStream(fullContent);
        setLingeringThinking(fullThinking || null);
        typewriterSettledRef.current = false;
      }
      setStreaming(false);
      flushStreamBufferNow('', '');
      setStreamingVariants([]);
      setStreamingRankings([]);
      setStreamingAggregate([]);
      setStreamingProposers([]);
      setStreamingCrosstalk([]);
      setStreamingVerdict(null);
      setStreamingCritique(null);
      setStreamingRevised(null);
      setCouncilPhase('idle');
      setIsSynthesizing(false);
      setStreamingMediaGen((prev) => (prev?.status === 'error' ? prev : null));
      abortRef.current = null;
      sendInFlightRef.current = false;
      activeClientTurnIdRef.current = null;
      activeConnectedTurnRef.current = false;
      activeConnectedUserMessageRef.current = null;
      activeSendTargetRef.current = null;
      loadThreads();

      // If the user tagged multiple models or companions in one message
      // (e.g. `@GPT-6.3 Astra @Gemini 4 Neon`), chain the remaining guest
      // replies sequentially so each reads the prior response before replying.
      if (
        !streamAborted
        && !connectedChatActive
        && remainingQueuedMentions.length > 0
        && tid
        && persistedUserMessage?.id
      ) {
        const [nextMention, ...restMentions] = remainingQueuedMentions;
        const nextRuntimeMode: 'classic' | 'agent' = nextMention.kind === 'model' ? 'classic' : 'agent';
        const nextModelId = nextMention.kind === 'model' ? nextMention.id : selectedChatModel;
        const nextAgentId = nextMention.kind === 'agent' ? nextMention.id : resolveModelMindId(nextMention.id);
        const nextEffort = normalizeChatModelReasoningEffort(nextModelId, thinkingEffort);
        window.setTimeout(() => {
          sendMessageRef.current?.({
            text: messageText,
            existingUserMessageId: persistedUserMessage!.id,
            threadIdOverride: tid!,
            turnOverride: true,
            queuedMentions: restMentions,
            target: {
              runtimeMode: nextRuntimeMode,
              modelId: nextModelId,
              agentId: nextAgentId,
              targetLabel: nextMention.label,
              reasoningEffort: nextEffort,
            },
          });
        }, 40);
      }
    }
  }, [
    embedded, onCreate, local, threadId, pendingProjectId, removeMessage,
    isDesktopShell, attachedTokens, connectedChatActive, currentThread, input,
    modelKeyMissing, pendingAttachments.length, attachmentSendBlocked, user, currentThreadId,
    messages, isStreaming, firstTurnHandoff, createThread,
    navigate, thinkingEffort, ensembleActive, effectiveRuntimeMode, selectedChatModel,
    memoryEnabled, byokEnabled, accessTier, activeAgentId, agentNameById,
    agents, persistChatTarget, landingAutosend, sidebarVisible, alcoveOpen,
    loadMessages, loadArtifacts, addLocalArtifacts, uploadPendingAttachments, addMessage,
    patchMessage, clearAttachments, loadThreads, activeMindAgentId,
    currentAgentLabel, isMobile, setStreaming, scheduleStreamBufferUpdate, flushStreamBufferNow,
    welcomeBack,
  ]);
  // Keep the prefill listener pointed at the latest sendMessage closure.
  useEffect(() => { sendMessageRef.current = sendMessage; }, [sendMessage]);

  useEffect(() => {
    setStreamingMediaGen((prev) => (prev && prev.threadId !== (currentThreadId ?? '') ? null : prev));
    pendingMediaRetryRef.current = null;
  }, [currentThreadId]);

  const handleRetryMediaGen = useCallback(() => {
    const promptToRetry = streamingMediaGen?.retryPrompt?.trim();
    setStreamingMediaGen(null);
    if (!promptToRetry) return;
    if (isStreaming || sendInFlightRef.current) {
      pendingMediaRetryRef.current = promptToRetry;
      abortRef.current?.abort();
      return;
    }
    void sendMessageRef.current?.({ text: promptToRetry });
  }, [isStreaming, streamingMediaGen?.retryPrompt]);

  useEffect(() => {
    if (isStreaming || sendInFlightRef.current) return;
    const queued = pendingMediaRetryRef.current;
    if (!queued) return;
    pendingMediaRetryRef.current = null;
    void sendMessageRef.current?.({ text: queued });
  }, [isStreaming]);

  const landingAutosendConsumedRef = useRef(false);
  useEffect(() => {
    if (!landingAutosend || landingAutosendConsumedRef.current) return;
    if (!user || isStreaming || firstTurnHandoff) return;
    if (threadId && currentThreadId !== threadId) return;
    const text = (landingHiddenHandoff ? hiddenLandingPromptRef.current : input).trim();
    if (!text) return;
    landingAutosendConsumedRef.current = true;
    window.setTimeout(() => {
      void sendMessageRef.current?.({ text, hiddenHandoff: landingHiddenHandoff });
    }, 80);
  }, [landingAutosend, landingHiddenHandoff, user?.id, isStreaming, firstTurnHandoff, threadId, currentThreadId, input]);

  // Single-fire autosend for explicit deep-link CTAs like "Set up with a mind"
  // (`/chat?agent=luca&prompt=...&autosend=1`).
  useEffect(() => {
    const queuedPrompt = pendingPromptAutosendRef.current;
    if (!queuedPrompt) return;
    if (!user || isStreaming || firstTurnHandoff || threadId || modelKeyMissing) return;
    pendingPromptAutosendRef.current = null;
    window.setTimeout(() => {
      void sendMessageRef.current?.({ text: queuedPrompt });
    }, 80);
  }, [user?.id, isStreaming, firstTurnHandoff, threadId, modelKeyMissing, input]);

  // Auto-disarm one-shot ensemble after a successful send (locked stays on).
  const prevStreamingRef = useRef(isStreaming);
  useEffect(() => {
    if (prevStreamingRef.current && !isStreaming && ensembleArmed) {
      setEnsembleArmed(false);
    }
    prevStreamingRef.current = isStreaming;
  }, [isStreaming, ensembleArmed]);

  useEffect(() => {
    if ((classicChatActive || connectedChatActive) && alcoveOpen) {
      setAlcoveOpen(false);
    }
  }, [classicChatActive, connectedChatActive, alcoveOpen]);

  // ⌘E / Ctrl+E toggles ensemble arm
  useEffect(() => {
    if (embedded) return;
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        if (!byokEnabled || connectedChatActive || threadMetadataPending) return;
        if (e.shiftKey) {
          setEnsembleLocked((v) => !v);
        } else {
          setEnsembleArmed((v) => !v);
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [embedded, byokEnabled, connectedChatActive, threadMetadataPending]);

  // ⌘J / Ctrl+J opens the Observer enclave.
  useEffect(() => {
    if (embedded) return;
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        if (connectedChatActive || threadMetadataPending) return;
        setAlcoveOpen((v) => !v);
        setFocused(true);
        requestAnimationFrame(() => textareaRef.current?.focus());
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [embedded, connectedChatActive, threadMetadataPending]);

  const toggleEnsemble = (e: React.MouseEvent) => {
    if (!byokEnabled || connectedChatActive || threadMetadataPending) return;
    if (e.shiftKey) {
      setEnsembleLocked((v) => !v);
      setEnsembleArmed(false);
    } else {
      if (ensembleLocked) {
        setEnsembleLocked(false);
        setEnsembleArmed(false);
      } else {
        setEnsembleArmed((v) => !v);
      }
    }
  };

  const stopStreaming = useCallback(async () => {
    if (guardianStreaming) {
      guardianAbortRef.current?.abort();
      setGuardianStreaming(false);
      setGuardianStreamingContent('');
      return;
    }

    abortRef.current?.abort();
    if (activeConnectedTurnRef.current) return;
    // Persist partial content so cancellation survives reload.
    const { content: partial, thinking: partialThinking } = useStreamBufferStore.getState();
    if (currentThreadId && user && (partial || partialThinking || activeClientTurnIdRef.current)) {
      const clientTurnId = activeClientTurnIdRef.current;
      if (clientTurnId && cancelRequestedTurnIdRef.current === clientTurnId) return;
      cancelRequestedTurnIdRef.current = clientTurnId;
      const md = {
        canceled: true,
        canceled_at: new Date().toISOString(),
        ...(clientTurnId ? { client_turn_id: clientTurnId } : {}),
        ...(activeSendTargetRef.current ? {
          target_kind: activeSendTargetRef.current.runtimeMode === 'classic' ? 'model' : 'agent',
          target_id: activeSendTargetRef.current.runtimeMode === 'classic'
            ? activeSendTargetRef.current.modelId
            : activeSendTargetRef.current.agentId,
          target_label: activeSendTargetRef.current.targetLabel,
          reasoning_effort: activeSendTargetRef.current.reasoningEffort,
        } : {}),
      };
      const canceledModel = activeSendTargetRef.current?.runtimeMode === 'classic'
        ? activeSendTargetRef.current.modelId
        : null;
      const canceledAgent = activeSendTargetRef.current?.runtimeMode === 'classic'
        ? null
        : activeSendTargetRef.current?.agentId ?? activeMessageAgent;
      addMessage({
        thread_id: currentThreadId, user_id: user.id, role: 'assistant',
        content: partial || '_(canceled before any content)_',
        model: canceledModel, agent: canceledAgent,
        thinking_content: partialThinking || null,
        tokens_used: null, bookmarked: false,
        metadata: { ...md, local_stream_stub: true } as any,
      } as any);
      try {
        await insertMessageWithFreshSession({
          thread_id: currentThreadId, user_id: user.id, role: 'assistant',
          content: partial || '_(canceled before any content)_',
          model: canceledModel,
          agent: canceledAgent,
          thinking_content: partialThinking || null,
          metadata: md as any,
        });
      } catch (e) { console.warn('persist canceled stream failed', e); }
    }
  }, [guardianStreaming, currentThreadId, user, activeMessageAgent, addMessage]);

  useEffect(() => {
    setAttachedTokens([]);
    setReplyTarget(null);
    setEditingMessage(null);
    setFindOpen(false);
    setFindQuery('');
    setFindIndex(0);
    setPaletteDismissedAt(null);
    setPaletteIndex(0);
  }, [currentThreadId, threadId]);

  const network = useNetworkStatus({
    realtimeDegraded,
    onReconnect: () => {
      if (currentThreadId) void syncLatestMessages(currentThreadId);
    },
  });

  const findMatchIds = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!findOpen || !q) return [];
    const ids: string[] = [];
    for (const m of messages) {
      const visible = m.role === 'user' && m.content ? splitReading(m.content)?.text ?? m.content : m.content;
      if (visible?.toLowerCase().includes(q)) {
        ids.push(m.id);
      }
    }
    return ids;
  }, [findOpen, findQuery, messages]);

  const safeFindIndex = findMatchIds.length > 0 ? Math.min(findIndex, findMatchIds.length - 1) : 0;
  const activeFindMessageId = findOpen && findMatchIds.length > 0 ? findMatchIds[safeFindIndex] : null;

  useEffect(() => {
    setFindIndex(0);
  }, [findQuery]);

  useEffect(() => {
    if (!activeFindMessageId) return;
    scrollToAndHighlightMessage(scrollRef.current, activeFindMessageId);
  }, [activeFindMessageId]);

  // ⌘F / Ctrl+F opens in-conversation Find while viewing a thread.
  useEffect(() => {
    if (embedded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' && currentThreadId && messages.length > 0) {
        e.preventDefault();
        setFindOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [embedded, currentThreadId, messages.length]);

  // Deep-link jump from global search (`?highlight=<messageId>`).
  const highlightParam = embedded ? null : searchParams.get('highlight');
  useEffect(() => {
    if (!highlightParam || messages.length === 0) return;
    if (!messages.some((m) => m.id === highlightParam)) return;
    const raf = requestAnimationFrame(() => {
      const ok = scrollToAndHighlightMessage(scrollRef.current, highlightParam);
      if (ok) {
        const next = new URLSearchParams(searchParams);
        next.delete('highlight');
        setSearchParams(next, { replace: true });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [highlightParam, messages, searchParams, setSearchParams]);

  const handleReplyMessage = useCallback((ref: QuotedReplyRef) => {
    setEditingMessage(null);
    setReplyTarget(ref);
    requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
  }, []);

  const handleStartEditMessage = useCallback((targetMsg: Message) => {
    if (targetMsg.role !== 'user') return;
    setReplyTarget(null);
    setEditingMessage({ id: targetMsg.id, original: targetMsg.content });
    const text = splitReading(targetMsg.content)?.text ?? targetMsg.content;
    setInput(text);
    setComposerCaret(text.length);
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus({ preventScroll: true });
        ta.setSelectionRange(text.length, text.length);
        handleTextareaInput();
      }
    });
  }, []);

  const handleCancelEdit = useCallback(() => {
    setEditingMessage(null);
    const restored = readConversationDraft(draftKeyRef.current);
    setInput(restored);
    setComposerCaret(restored.length);
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
        textareaRef.current.focus({ preventScroll: true });
      }
    });
  }, []);

  const handleCommitEdit = useCallback(async () => {
    if (!editingMessage || !user?.id) return;
    const trimmed = input.trim();
    if (!trimmed) {
      handleCancelEdit();
      return;
    }
    const targetId = editingMessage.id;
    setEditingMessage(null);
    setInput(readConversationDraft(draftKeyRef.current));
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    // Editing a past question must keep its original reading position, even if
    // the reader has since scrolled, closed the paper or opened a different one.
    const next = withCitation(trimmed, splitReading(editingMessage.original)?.quote);
    if (next !== editingMessage.original.trim()) {
      await editMessage(targetId, next, user.id);
    }
  }, [editMessage, editingMessage, handleCancelEdit, input, user?.id]);

  const handleJumpToMessage = useCallback((messageId: string) => {
    scrollToAndHighlightMessage(scrollRef.current, messageId);
  }, []);

  const handleRegenerateMessage = useCallback((assistantMessageId: string) => {
    const list = useThreadStore.getState().messages;
    const idx = list.findIndex((m) => m.id === assistantMessageId);
    if (idx <= 0) return;
    const targetMsg = list[idx];
    const prevUser = [...list.slice(0, idx)].reverse().find((m) => m.role === 'user');
    if (!prevUser) return;
    const md = (targetMsg.metadata && typeof targetMsg.metadata === 'object'
      ? targetMsg.metadata
      : {}) as Record<string, unknown>;
    const rawTarget = md.retry_target && typeof md.retry_target === 'object'
      ? (md.retry_target as Record<string, unknown>)
      : null;
    const retryTarget: ChatRetryTarget | undefined = rawTarget &&
      (rawTarget.runtimeMode === 'classic' || rawTarget.runtimeMode === 'agent') &&
      typeof rawTarget.modelId === 'string' &&
      typeof rawTarget.agentId === 'string' &&
      typeof rawTarget.targetLabel === 'string'
      ? {
          runtimeMode: rawTarget.runtimeMode,
          modelId: rawTarget.modelId,
          agentId: rawTarget.agentId,
          targetLabel: rawTarget.targetLabel,
          reasoningEffort: normalizeChatModelReasoningEffort(
            rawTarget.modelId,
            typeof rawTarget.reasoningEffort === 'string' ? rawTarget.reasoningEffort : null,
          ),
        }
      : undefined;
    void sendMessageRef.current?.({
      text: prevUser.content,
      attachments: (prevUser.attachments || []) as PersistedAttachment[],
      existingUserMessageId: prevUser.id,
      target: retryTarget,
    });
  }, []);

  useEffect(() => {
    if (alcoveOpen || editingMessage) return;
    if (draftKeyRef.current !== activeDraftKey) {
      draftKeyRef.current = activeDraftKey;
      const restored = readConversationDraft(activeDraftKey);
      setInput(restored);
      setComposerCaret(restored.length);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.style.height = 'auto';
          handleTextareaInput();
        }
      });
      return;
    }
    if (landingAutosend && !threadId) return;
    writeConversationDraft(activeDraftKey, input);
  }, [activeDraftKey, alcoveOpen, editingMessage, input, landingAutosend, threadId]);

  const handleRetryFailedMessage = useCallback(
    (failedMsg: Message) => {
      removeMessage(failedMsg.id);
      const replay = Array.isArray(failedMsg.attachments) && failedMsg.attachments.length > 0
        ? (failedMsg.attachments as PersistedAttachment[])
        : undefined;
      void sendMessageRef.current?.({
        text: failedMsg.content,
        attachments: replay,
      });
    },
    [removeMessage],
  );

  const mentionAgents = useMemo<ComposerMentionAgent[]>(() => {
    const roleById = new Map(agents.map((a) => [a.id, a.role]));
    const seenIds = new Set<string>();
    const coreCompanions: ComposerMentionAgent[] = [];
    const customCompanions: ComposerMentionAgent[] = [];

    const pushCore = (id: string, name: string) => {
      if (seenIds.has(id)) return;
      seenIds.add(id);
      coreCompanions.push({
        id,
        name,
        kind: 'agent',
        section: 'Companions',
        role: 'Companion',
        working: isStreaming && activeAgentId === id,
      });
    };

    pushCore('luca', 'Luca');
    pushCore('anima', 'Anima');

    for (const agent of availableScopeAgents) {
      if (seenIds.has(agent.id)) continue;
      seenIds.add(agent.id);
      customCompanions.push({
        id: agent.id,
        name: agent.name,
        kind: 'agent',
        section: 'Your companions',
        role: roleById.get(agent.id) || 'Companion',
        working: isStreaming && activeAgentId === agent.id,
      });
    }

    const labLabels: Record<string, string> = {
      anthropic: 'Anthropic',
      openai: 'OpenAI',
      google: 'Google',
      'x-ai': 'xAI',
      moonshotai: 'Moonshot',
      deepseek: 'DeepSeek',
      qwen: 'Qwen',
      meta: 'Meta',
      'meta-llama': 'Meta',
      'z-ai': 'Z.ai',
      mistralai: 'Mistral',
      minimax: 'MiniMax',
    };

    const models: ComposerMentionAgent[] = byokEnabled
      ? CHAT_MODEL_OPTIONS.map((m) => {
          const provider = m.id.split('/')[0] || '';
          return {
            id: `model:${m.id}`,
            name: m.name,
            kind: 'model',
            section: 'Models',
            role: labLabels[provider] || provider,
            model: m.id,
            featured: m.featured,
          };
        })
      : [];

    // Order Luca & Anima right beside Frontier Models so both are immediately
    // visible without scrolling, followed by any custom companions.
    return [...coreCompanions, ...models, ...customCompanions];
  }, [agents, availableScopeAgents, isStreaming, activeAgentId, byokEnabled]);

  const contextItems = useMemo<ComposerContextItem[]>(() => {
    const projectEntries: ComposerContextItem[] = sortProjects(projects.filter((p) => !p.archived))
      .slice(0, 4)
      .map((project) => ({
        id: project.id,
        kind: 'project',
        label: project.name,
        meta: 'Project',
      }));
    const threadEntries: ComposerContextItem[] = [...threads]
      .filter((t) => !t.archived && t.id !== currentThreadId)
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
      .slice(0, 3)
      .map((t) => ({
        id: t.id,
        kind: 'thread',
        label: (t.title ? plainExpressionTail(plainExpressionText(t.title)) : '') || 'Untitled chat',
        meta: 'Recent chat',
      }));
    return [...projectEntries, ...threadEntries];
  }, [projects, threads, currentThreadId]);

  const detectedTrigger = useMemo(
    () => (paletteEnabled ? detectComposerTrigger(input, composerCaret) : null),
    [paletteEnabled, input, composerCaret],
  );

  useEffect(() => {
    if (paletteDismissedAt !== null && (!detectedTrigger || detectedTrigger.start !== paletteDismissedAt)) {
      setPaletteDismissedAt(null);
    }
  }, [detectedTrigger, paletteDismissedAt]);

  const activeTrigger = detectedTrigger && paletteDismissedAt !== detectedTrigger.start
    ? detectedTrigger
    : null;
  const hasActiveThread = Boolean(currentThreadId);
  const paletteEntries = useMemo(
    () => (activeTrigger
      ? buildPaletteEntries({
          kind: activeTrigger.kind,
          query: activeTrigger.query,
          commands: BUILT_IN_SLASH_COMMANDS,
          skills: agentSkills,
          agents: mentionAgents,
          contextItems,
          hasTokens: attachedTokens.length > 0,
          hasThread: hasActiveThread,
        })
      : []),
    [activeTrigger, agentSkills, mentionAgents, contextItems, attachedTokens.length, hasActiveThread],
  );
  const paletteOpen = activeTrigger !== null;
  const safePaletteIndex = paletteEntries.length > 0
    ? Math.min(paletteIndex, paletteEntries.length - 1)
    : 0;

  useEffect(() => {
    setPaletteIndex(0);
  }, [activeTrigger?.kind, activeTrigger?.query, activeTrigger?.start]);

  const applyInputWithCaret = (nextValue: string, nextCaret: number) => {
    setInput(nextValue);
    setComposerCaret(nextCaret);
    setPaletteDismissedAt(null);
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus({ preventScroll: true });
        ta.setSelectionRange(nextCaret, nextCaret);
      }
      handleTextareaInput();
    });
  };

  const appendUniqueToken = (token: ComposerAttachedToken) => {
    setAttachedTokens((prev) => (prev.some((existing) => existing.id === token.id) ? prev : [...prev, token]));
  };

  const handleRemoveToken = (id: string) => {
    setAttachedTokens((prev) => prev.filter((token) => token.id !== id));
  };

  const handleSelectSlashCommand = (cmd: ComposerSlashCommand) => {
    if (!activeTrigger) return;
    const replacement = cmd.mode === 'prefill' ? (cmd.prefill ?? '') : '';
    const updated = replaceTriggerRange(input, activeTrigger, replacement);
    applyInputWithCaret(updated.value, updated.caret);

    if (cmd.mode === 'token') {
      appendUniqueToken({
        id: `command:${cmd.id}`,
        kind: 'command',
        label: cmd.label,
        subtitle: cmd.hint,
        value: cmd.id,
      });
      return;
    }

    if (cmd.mode === 'action') {
      switch (cmd.id) {
        case 'observer':
          setAlcoveOpen((v) => !v);
          break;
        case 'details':
          if (currentThreadId) {
            useDrawerStore.getState().open('thread-detail', { threadId: currentThreadId });
          }
          break;
        case 'split':
          useShellStore.getState().toggleSplit();
          break;
        case 'new':
          setAttachedTokens([]);
          setCurrentThread(null);
          navigate('/chat');
          break;
        case 'clear':
          setAttachedTokens([]);
          break;
        default:
          break;
      }
    }
  };

  const handleSelectSkill = (skill: ComposerSkillItem) => {
    if (!activeTrigger) return;
    const updated = replaceTriggerRange(input, activeTrigger, '');
    applyInputWithCaret(updated.value, updated.caret);
    appendUniqueToken({
      id: `skill:${skill.id}`,
      kind: 'skill',
      label: skill.name,
      value: skill.name,
      content: skill.content,
    });
  };

  const handleSelectMentionAgent = (agent: ComposerMentionAgent) => {
    if (!activeTrigger) return;
    const updated = replaceTriggerRange(input, activeTrigger, `@${agent.name} `);
    applyInputWithCaret(updated.value, updated.caret);
    if (agent.kind === 'model') {
      const modelId = agent.model || agent.id.replace(/^model:/, '');
      appendUniqueToken({
        id: `model:${modelId}`,
        kind: 'agent',
        targetKind: 'model',
        modelId,
        label: agent.name,
        value: agent.name,
        agentId: `model:${modelId}`,
      });
      return;
    }
    appendUniqueToken({
      id: `agent:${agent.id}`,
      kind: 'agent',
      targetKind: 'agent',
      label: agent.name,
      value: agent.name,
      agentId: agent.id,
    });
  };

  const handleSelectContextItem = (item: ComposerContextItem) => {
    if (!activeTrigger) return;
    const updated = replaceTriggerRange(input, activeTrigger, '');
    applyInputWithCaret(updated.value, updated.caret);
    appendUniqueToken({
      id: `context:${item.kind}:${item.id}`,
      kind: 'context',
      label: item.label,
      subtitle: item.kind,
      value: item.id,
    });
  };

  const handleSelectPaletteEntry = (entry: ComposerPaletteEntry) => {
    if (entry.type === 'command') handleSelectSlashCommand(entry.command);
    else if (entry.type === 'skill') handleSelectSkill(entry.skill);
    else if (entry.type === 'agent') handleSelectMentionAgent(entry.agent);
    else handleSelectContextItem(entry.item);
  };

  const insertComposerTrigger = (sigil: '/' | '@') => {
    const ta = textareaRef.current;
    const start = ta ? (ta.selectionStart ?? input.length) : input.length;
    const end = ta ? (ta.selectionEnd ?? start) : start;
    const needsLeadingSpace = start > 0 && !/\s/.test(input[start - 1]);
    const insertion = `${needsLeadingSpace ? ' ' : ''}${sigil}`;
    const nextValue = `${input.slice(0, start)}${insertion}${input.slice(end)}`;
    const nextCaret = start + insertion.length;
    pendingTriggerFocusRef.current = nextCaret;
    applyInputWithCaret(nextValue, nextCaret);
  };

  const [palettePlacement, setPalettePlacement] = useState<'top' | 'bottom'>('bottom');
  useLayoutEffect(() => {
    if (hasActiveThread || isMobile) {
      setPalettePlacement('top');
      return;
    }
    if (!paletteOpen) return;
    const rect = textareaRef.current?.getBoundingClientRect();
    if (rect && typeof window !== 'undefined' && window.innerHeight - rect.bottom < 280) {
      setPalettePlacement('top');
    } else {
      setPalettePlacement('bottom');
    }
  }, [paletteOpen, hasActiveThread, isMobile]);

  const desktopComposerPalette = activeTrigger ? (
    <ComposerTokenPalette
      open={paletteOpen}
      kind={activeTrigger.kind}
      query={activeTrigger.query}
      commands={BUILT_IN_SLASH_COMMANDS}
      skills={agentSkills}
      agents={mentionAgents}
      contextItems={contextItems}
      hasTokens={attachedTokens.length > 0}
      hasThread={hasActiveThread}
      highlightedIndex={safePaletteIndex}
      onHighlightChange={setPaletteIndex}
      onSelectCommand={handleSelectSlashCommand}
      onSelectSkill={handleSelectSkill}
      onSelectAgent={handleSelectMentionAgent}
      onSelectContext={handleSelectContextItem}
      listboxId={paletteListboxId}
      placement={palettePlacement}
    />
  ) : null;

  const desktopComposerTokens = paletteEnabled && attachedTokens.length > 0 ? (
    <ComposerTokenTray tokens={attachedTokens} onRemove={handleRemoveToken} />
  ) : null;

  const composerActiveDescendant = paletteOpen && paletteEntries.length > 0
    ? paletteOptionId(paletteListboxId, safePaletteIndex)
    : undefined;

  const handleComposerChange = (next: string) => {
    setInput(next);
    setComposerCaret(textareaRef.current?.selectionStart ?? next.length);
    handleTextareaInput();
  };

  const handleComposerSelect = (e: React.SyntheticEvent<HTMLTextAreaElement>) => {
    setComposerCaret(e.currentTarget.selectionStart ?? e.currentTarget.value.length);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // IME guard. While an input method is composing, Enter commits the
    // candidate — it is not a send. Without this a Japanese/Chinese/Korean
    // writer cannot finish a word without firing the message. `keyCode 229`
    // covers the browsers that do not set `isComposing`.
    const native = e.nativeEvent as KeyboardEvent;
    if (native?.isComposing || native?.keyCode === 229) return;
    if (paletteOpen && activeTrigger) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPaletteDismissedAt(activeTrigger.start);
        return;
      }
      if (paletteEntries.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setPaletteIndex((i) => (i + 1) % paletteEntries.length);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setPaletteIndex((i) => (i - 1 + paletteEntries.length) % paletteEntries.length);
          return;
        }
        if (e.key === 'Home') {
          e.preventDefault();
          setPaletteIndex(0);
          return;
        }
        if (e.key === 'End') {
          e.preventDefault();
          setPaletteIndex(paletteEntries.length - 1);
          return;
        }
        if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
          e.preventDefault();
          const chosen = paletteEntries[safePaletteIndex];
          if (chosen) handleSelectPaletteEntry(chosen);
          return;
        }
      }
    }
    if (e.key === 'Backspace' && paletteEnabled && attachedTokens.length > 0) {
      const target = e.currentTarget as HTMLTextAreaElement;
      if (input === '' || (target.selectionStart === 0 && target.selectionEnd === 0)) {
        e.preventDefault();
        setAttachedTokens((prev) => prev.slice(0, -1));
        return;
      }
    }
    if (
      e.key === 'ArrowUp'
      && !e.shiftKey
      && !e.metaKey
      && !e.ctrlKey
      && !e.altKey
      && !alcoveOpen
      && !editingMessage
      && !input.trim()
      && !isStreaming
    ) {
      const lastOwn = [...messages].reverse().find((m) => m.role === 'user' && m.content.trim().length > 0);
      if (lastOwn) {
        e.preventDefault();
        handleStartEditMessage(lastOwn);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !isMobile) {
      e.preventDefault();
      // Stop dictation cleanly when the message goes out so the next
      // recognition session starts fresh.
      if (dictationListening) stopDictation();
      if (editingMessage) {
        void handleCommitEdit();
        return;
      }
      if (alcoveOpen) sendGuardianMessage();
      else {
        if (
          isEmpty
          && isDesktopShell
          && !isMobile
          && !(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
        ) {
          const rect = emptyComposerWrapRef.current?.querySelector('.cmp')?.getBoundingClientRect();
          if (rect) pendingDropFromBottomRef.current = rect.bottom;
        }
        sendMessage();
      }
      return;
    }
    if (e.key === 'Escape' && editingMessage) {
      e.preventDefault();
      handleCancelEdit();
      return;
    }
    if (e.key === 'Escape' && replyTarget) {
      e.preventDefault();
      setReplyTarget(null);
      return;
    }
    if (e.key === 'Escape' && alcoveOpen) {
      e.preventDefault();
      closeObserverWell();
      return;
    }
    if (e.key === 'Escape' && dictationListening) {
      e.preventDefault();
      stopDictation();
      return;
    }
    if (e.key === 'Escape' && composerStreaming) {
      e.preventDefault();
      void stopStreaming();
    }
  };

  const threadTitle = useMemo(() => {
    const raw = useThreadStore.getState().threads.find(t => t.id === currentThreadId)?.title;
    return raw ? plainExpressionTail(plainExpressionText(raw)) : raw;
  }, [currentThreadId, messages]);

  const threadInk = useMemo(() => inkAnnotations(messages), [messages]);

  // Drag-and-drop overlay. File drops queue into the same pending attachment
  // path as the paperclip control.
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const resetDragState = useCallback(() => {
    dragDepthRef.current = 0;
    setIsDragging(false);
  }, []);

  useEffect(() => {
    window.addEventListener('dragend', resetDragState);
    window.addEventListener('drop', resetDragState);
    window.addEventListener('blur', resetDragState);
    return () => {
      window.removeEventListener('dragend', resetDragState);
      window.removeEventListener('drop', resetDragState);
      window.removeEventListener('blur', resetDragState);
    };
  }, [resetDragState]);

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    if (!e.dataTransfer?.types?.includes('Files') || connectedChatActive || threadMetadataPending) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  }, [connectedChatActive, threadMetadataPending]);
  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
  }, []);
  const handleDragLeave = useCallback((e: React.DragEvent) => {
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragging(false);
  }, []);
  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    resetDragState();
    queueAttachmentFiles(e.dataTransfer?.files);
  }, [queueAttachmentFiles, resetDragState]);

  const landingAutosendPreviewText =
    !landingHiddenHandoff && landingAutosend && messages.length === 0 && !isStreaming ? input.trim() : '';
  const displayFirstTurnHandoff: FirstTurnHandoff | null = firstTurnHandoff ?? (
    landingAutosendPreviewText
      ? {
            id: 'landing-autosend-preview',
            text: landingAutosendPreviewText,
            agentLabel: currentResponderLabel,
            attachmentCount: 0,
          startedAt: landingHandoffStartedAtRef.current,
        }
      : null
  );

  // Only what arrives while you're here moves; what was already there is simply there.
  const arrivals = useMessageArrivals(messages, {
    threadId: currentThreadId,
    streamAgent: activeMessageAgent,
    streamActive: isStreaming || lingeringStream != null,
    ownStandIn: displayFirstTurnHandoff !== null,
  });
  useLayoutEffect(() => {
    liveArrivalRef.current = arrivals.size > 0;
    let hasOwn = false;
    let incomingCount = 0;
    for (const kind of arrivals.values()) {
      if (kind === 'own') {
        hasOwn = true;
      } else {
        incomingCount += 1;
      }
    }
    ownArrivalRef.current = hasOwn;
    if (incomingCount > 0) {
      incomingArrivalCountRef.current += incomingCount;
    }
  });

  const messageDayGroups = useMemo(() => {
    const groups: Array<{
      key: string;
      label: string | null;
      entries: Array<{ msg: Message; index: number }>;
    }> = [];
    messages.forEach((msg, index) => {
      const dayKey = formatChatDayKey(msg.created_at) || 'undated';
      const prev = groups[groups.length - 1];
      if (prev && prev.key === dayKey) {
        prev.entries.push({ msg, index });
      } else {
        groups.push({
          key: dayKey,
          label: dayKey === 'undated' ? null : formatChatDayLabel(msg.created_at),
          entries: [{ msg, index }],
        });
      }
    });
    return groups;
  }, [messages]);
  const isFirstTurnHandoff = !!displayFirstTurnHandoff && messages.length === 0 && !isStreaming;
  // The Guide keeps its own conversation, so on its address no first message is on its way here.
  const landingHandoffPending = landingThreadEnter && searchParams.get('guide') !== '1'
    && messages.length === 0 && !isStreaming;
  const isEmpty = !threadId && messages.length === 0 && !isStreaming && !displayFirstTurnHandoff && !landingHandoffPending;
  /* The send affordance arms only with content, and only when nothing blocks
     the send. It is the exact inverse of the old button's `disabled`, kept in
     one place now that two call sites render the same circle. */
  const composerStreaming = isStreaming || guardianStreaming;
  const composerSendArmed = !composerStreaming && (
    alcoveOpen
      ? (!modelKeyMissing && !!input.trim())
      : (!displayFirstTurnHandoff
        && !modelKeyMissing
        && !attachmentSendBlocked
        && (!!input.trim() || pendingAttachments.length > 0))
  );
  const composerSendLabel = composerStreaming
    ? 'Stop response'
    : unsupportedConnectedAttachments
      ? 'Remove attachments to send text'
      : attachmentSendBlocked
      ? 'Files are still processing'
      : alcoveOpen
        ? 'Send observer message'
        : 'Send message';
  const composerCollapsed =
    isMobile && !focused && !input.trim() && pendingAttachments.length === 0 && !attachmentMenuOpen;

  // Auto-focus desktop composer textarea when opening or switching a thread.
  useEffect(() => {
    if (!isDesktopShell || isMobile) return undefined;
    const raf = requestAnimationFrame(() => {
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [data-radix-popper-content-wrapper]',
        )
      ) {
        return;
      }
      textareaRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [isDesktopShell, isMobile, threadId, currentThreadId]);

  const normalizedDefaultEffort = normalizeChatModelReasoningEffort(
    selectedChatModel,
    defaultEffort || 'medium',
  );
  const canAdjustEffort =
    !connectedChatActive && !reasoningEffortFixed && supportedReasoningEfforts.length >= 2;
  const showInlineEffortChip =
    isDesktopShell
    && !alcoveOpen
    && canAdjustEffort
    && effectiveThinkingEffort !== normalizedDefaultEffort;
  const canToggleEnsemble =
    !alcoveOpen && !connectedChatActive && byokEnabled && activeAgentId === 'luca';

  const renderDesktopComposerLeading = () => {
    if (alcoveOpen) {
      return <span className="poly-cmp-observer-tag">Observer</span>;
    }
    if (connectedChatActive || threadMetadataPending) return null;
    return (
      <DropdownMenu open={desktopToolsOpen} onOpenChange={setDesktopToolsOpen}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="attach-btn"
                aria-label="Add files or adjust options"
              >
                <Plus size={16} strokeWidth={1.65} aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="top">Add files & options</TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          side="top"
          align="start"
          sideOffset={10}
          className="w-60"
          onCloseAutoFocus={(e) => {
            const pendingCaret = pendingTriggerFocusRef.current;
            if (pendingCaret === null) return;
            pendingTriggerFocusRef.current = null;
            e.preventDefault();
            const ta = textareaRef.current;
            if (ta) {
              ta.focus({ preventScroll: true });
              ta.setSelectionRange(pendingCaret, pendingCaret);
            }
          }}
        >
          <DropdownMenuItem onSelect={openAttachmentFilePicker}>
            <FileUp size={15} strokeWidth={1.65} className="mr-2" aria-hidden="true" />
            <span>Upload files</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={openPhotoPicker}>
            <ImagePlus size={15} strokeWidth={1.65} className="mr-2" aria-hidden="true" />
            <span>Photo library</span>
          </DropdownMenuItem>
          {isMobile ? (
            <DropdownMenuItem onSelect={openCameraPicker}>
              <Camera size={15} strokeWidth={1.65} className="mr-2" aria-hidden="true" />
              <span>Take a photo</span>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => insertComposerTrigger('/')}>
            <Sparkles size={15} strokeWidth={1.65} className="mr-2" aria-hidden="true" />
            <span>Commands &amp; skills</span>
            <span className="ml-auto text-xs text-muted-foreground" aria-hidden="true">/</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => insertComposerTrigger('@')}>
            <AtSign size={15} strokeWidth={1.65} className="mr-2" aria-hidden="true" />
            <span>Mention agent or project</span>
            <span className="ml-auto text-xs text-muted-foreground" aria-hidden="true">@</span>
          </DropdownMenuItem>
          {!connectedChatActive ? (
            <DropdownMenuItem
              disabled={modelKeyMissing || isStreaming || guardianStreaming}
              onSelect={() => setLiveCallOpen(true)}
            >
              <Phone size={15} strokeWidth={1.65} className="mr-2" aria-hidden="true" />
              <span>Start live voice call</span>
            </DropdownMenuItem>
          ) : null}
          {canToggleEnsemble ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem
                checked={ensembleActive}
                onSelect={(e) => {
                  e.preventDefault();
                  if (ensembleLocked) {
                    setEnsembleLocked(false);
                    setEnsembleArmed(false);
                  } else {
                    setEnsembleArmed((v) => !v);
                  }
                }}
              >
                {ensembleLocked ? 'Ensemble (locked)' : 'Ensemble'}
              </DropdownMenuCheckboxItem>
            </>
          ) : null}
          {canAdjustEffort ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">
                Thinking effort
              </DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={effectiveThinkingEffort}
                onValueChange={(next) => {
                  setThinkingEffort(next as ReasoningEffort);
                }}
              >
                {supportedReasoningEfforts.map((effortOption) => (
                  <DropdownMenuRadioItem key={effortOption} value={effortOption}>
                    {getReasoningEffortLabel(effortOption)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const renderDesktopComposerTrailing = () => {
    const showTargetPicker =
      byokEnabled && !connectedChatActive && !threadMetadataPending && !alcoveOpen;
    const showEnsembleChip = canToggleEnsemble && ensembleActive;
    const showMic = dictationSupported;
    if (!showTargetPicker && !showInlineEffortChip && !showEnsembleChip && !showMic) return undefined;
    return (
      <>
        {showEnsembleChip ? (
          <button
            type="button"
            className="poly-cmp-effort-chip"
            aria-label="Reply mode: Ensemble"
            onClick={() => setDesktopToolsOpen(true)}
          >
            Ensemble
          </button>
        ) : null}
        {showInlineEffortChip ? (
          <button
            type="button"
            className="poly-cmp-effort-chip"
            aria-label={`Thinking effort: ${getReasoningEffortLabel(effectiveThinkingEffort)}`}
            onClick={() => setDesktopToolsOpen(true)}
          >
            {getReasoningEffortLabel(effectiveThinkingEffort)}
          </button>
        ) : null}
        {showTargetPicker ? (
          <ChatTargetPicker
            activeTarget={activeChatTarget}
            onSelectAgent={(id) => { void handleAgentChange(id); }}
            onSelectModel={(id) => { void handleModelChange(id); }}
            variant="composer"
            align="end"
            preferredSide={isEmpty ? 'bottom' : 'top'}
            startsNewChat={messages.length > 0}
          />
        ) : null}
        <DictationButton
          isListening={dictationListening}
          supported={dictationSupported}
          disabled={modelKeyMissing || isStreaming || guardianStreaming}
          onClick={toggleDictation}
        />
      </>
    );
  };

  const hasMultipleAssistantVoices = useMemo(() => {
    const seen = new Set<string>();
    for (const m of messages) {
      if (m.role !== 'assistant') continue;
      const md = ((m as { metadata?: Record<string, unknown> | null }).metadata || {});
      if (md.guest_turn === true) return true;
      const voiceKey =
        (typeof md.target_kind === 'string' && typeof md.target_id === 'string'
          ? `${md.target_kind}:${md.target_id}`
          : null)
        || (m.agent ? `agent:${m.agent}` : null)
        || (m.model ? `model:${m.model}` : null);
      if (voiceKey) {
        seen.add(voiceKey);
        if (seen.size > 1) return true;
      }
    }
    return false;
  }, [messages]);

  const firstUserIndex = useMemo(
    () => messages.findIndex((m) => m.role === 'user'),
    [messages],
  );

  const isMultiAgentThread = useMemo(() => {
    const participants = new Set((currentThread?.participating_agent_ids ?? []).filter(Boolean));
    if (participants.size > 1) return true;
    return hasMultipleAssistantVoices;
  }, [currentThread?.participating_agent_ids, hasMultipleAssistantVoices]);
  const emptyStageBg = useThemeStore((s) => s.emptyStageBg ?? 'horizon');
  const emptyComposerWrapRef = useRef<HTMLDivElement>(null);
  const dockedInputZoneRef = useRef<HTMLDivElement>(null);
  const pendingDropFromBottomRef = useRef<number | null>(null);
  const [firstSendDropping, setFirstSendDropping] = useState(false);
  const [dropFromY, setDropFromY] = useState(0);

  const captureFirstSendDropOrigin = () => {
    if (!isEmpty || !isDesktopShell || isMobile) return;
    if (
      typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const rect = emptyComposerWrapRef.current?.querySelector('.cmp')?.getBoundingClientRect();
    if (rect) pendingDropFromBottomRef.current = rect.bottom;
  };

  useLayoutEffect(() => {
    if (isEmpty) return undefined;
    const fromBottom = pendingDropFromBottomRef.current;
    if (fromBottom === null || !isDesktopShell || isMobile) {
      pendingDropFromBottomRef.current = null;
      return undefined;
    }
    pendingDropFromBottomRef.current = null;
    const dockedRect = dockedInputZoneRef.current?.querySelector('.cmp')?.getBoundingClientRect();
    const delta = dockedRect ? Math.round(fromBottom - dockedRect.bottom) : -220;
    if (delta >= -24) return undefined;
    setDropFromY(delta);
    setFirstSendDropping(true);
    const timer = window.setTimeout(() => setFirstSendDropping(false), 780);
    return () => window.clearTimeout(timer);
  }, [isEmpty, isDesktopShell, isMobile]);

  const handleComposerSend = () => {
    if (dictationListening) stopDictation();
    if (editingMessage) {
      void handleCommitEdit();
      return;
    }
    if (alcoveOpen) {
      void sendGuardianMessage();
    } else {
      captureFirstSendDropOrigin();
      void sendMessage();
    }
  };
  const handleComposerFocusChange = (next: boolean) => {
    if (next) setFocused(true);
    else if (!alcoveOpen) setFocused(false);
  };
  const activeStreamNorm = useMemo(() => {
    if (!isStreaming && !lingeringStream) return '';
    const activeStreamBody = (isStreaming ? useStreamBufferStore.getState().content : '') || lingeringStream || '';
    return normalizeStreamComparableContent(activeStreamBody);
  }, [isStreaming, lingeringStream]);
  const orphanArtifacts = useMemo(() => {
    if (threadArtifacts.length === 0) return [];
    const firstT = messages.length > 0 ? new Date(messages[0].created_at).getTime() : null;
    return threadArtifacts.filter((artifact) => {
      if (artifact.source_message_id) return false;
      if (firstT === null) return true;
      return new Date(artifact.created_at).getTime() < firstT;
    });
  }, [threadArtifacts, messages]);
  const visibleMessageDayGroups = useMemo(() => {
    const completedId = completedStreamMessageIdRef.current;
    return messageDayGroups
      .map((group) => ({
        ...group,
        visibleEntries: group.entries.filter(({ msg, index: i }) => !shouldHideStreamingMirrorMessage({
          message: msg,
          isLast: i === messages.length - 1,
          isStreaming,
          lingeringStream,
          activeStreamNorm,
          activeMessageAgent,
          completedStreamMessageId: completedId,
        })),
      }))
      .filter((group) => group.visibleEntries.length > 0);
  }, [messageDayGroups, messages.length, isStreaming, lingeringStream, activeStreamNorm, activeMessageAgent]);
  const splitEnabled = useShellStore((s) => s.split.enabled);
  const toggleSplit = useShellStore((s) => s.toggleSplit);
  const setLip = useShellStore((s) => s.setLip);
  const activeDrawer = useDrawerStore((s) => s.active);
  const openDrawer = useDrawerStore((s) => s.open);
  const closeDrawer = useDrawerStore((s) => s.close);

  useEffect(() => {
    if (embedded || isMobile || !isDesktopShell) return;
    const observerShortcut = formatShortcut('⌘⇧O', 'Ctrl+Shift+O');
    const detailsShortcut = formatShortcut('⌘⌥I', 'Ctrl+Alt+I');
    const detailsDisabled = isEmpty || !currentThreadId;
    const normalizedThreadTitle = threadTitle?.trim() || '';
    const hasDistinctThreadTitle =
      Boolean(normalizedThreadTitle)
      && normalizedThreadTitle.toLowerCase() !== currentResponderLabel.trim().toLowerCase();
    const pendingProjectName =
      isEmpty && pendingProjectId
        ? projects.find((p) => p.id === pendingProjectId)?.name?.trim() || undefined
        : undefined;
    setLip({
      title: isEmpty
        ? 'New chat'
        : (hasDistinctThreadTitle ? normalizedThreadTitle : ''),
      parent: pendingProjectName,
      centerNode: undefined,
      actionsNode: (
        <>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="luca-lip-button"
                data-active={splitEnabled ? 'true' : undefined}
                aria-label={splitEnabled ? 'Close split view' : 'Open split view'}
                onClick={toggleSplit}
              >
                <Columns2 aria-hidden="true" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {splitEnabled ? 'Close split view' : 'Split view'}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="luca-lip-button"
                data-active={activeDrawer === 'live-mind' ? 'true' : undefined}
                data-testid="chat-live-mind-toggle"
                aria-expanded={activeDrawer === 'live-mind'}
                aria-label="Live mind"
                onClick={() =>
                  activeDrawer === 'live-mind'
                    ? closeDrawer()
                    : openDrawer('live-mind', {})
                }
              >
                <Waypoints aria-hidden="true" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Live mind</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="luca-lip-button"
                data-active={activeDrawer === 'observer' ? 'true' : undefined}
                aria-expanded={activeDrawer === 'observer'}
                aria-label="Observer notes"
                onClick={() =>
                  activeDrawer === 'observer'
                    ? closeDrawer()
                    : openDrawer('observer', { threadId: currentThreadId ?? undefined })
                }
              >
                <Eye aria-hidden="true" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Observer {observerShortcut}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <span style={{ display: 'inline-flex' }}>
                <button
                  type="button"
                  className="luca-lip-button"
                  disabled={detailsDisabled}
                  data-active={!detailsDisabled && activeDrawer === 'thread-detail' ? 'true' : undefined}
                  aria-expanded={!detailsDisabled && activeDrawer === 'thread-detail'}
                  aria-label="Conversation details"
                  onClick={() => {
                    if (detailsDisabled) return;
                    if (activeDrawer === 'thread-detail') closeDrawer();
                    else openDrawer('thread-detail', { threadId: currentThreadId ?? undefined });
                  }}
                >
                  <PanelRight aria-hidden="true" />
                </button>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom">Details {detailsShortcut}</TooltipContent>
          </Tooltip>
        </>
      ),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile, isDesktopShell, isEmpty, pendingProjectId, projects, byokEnabled, connectedChatActive, threadMetadataPending, currentThreadId, currentResponderLabel, threadTitle, activeAgentId, activeMindAgentId, classicChatActive, selectedChatModel, splitEnabled, activeDrawer, toggleSplit, setLip, openDrawer, closeDrawer]);

  if (compact) {
    const changing = currentThreadId !== (threadId ?? null);
    const failed = Boolean(threadId) && historyState === 'failed';
    const loading = changing || (!!threadId && historyState === 'loading') ||
      (!local && !connectedChatActive && modelKeyStatus === 'checking');
    return (
      <CompactChatRender
        compact={compact}
        isStreaming={isStreaming}
        changing={changing}
        baseProps={{
          messages: changing || !threadId ? [] : messages.filter((m) => m.thread_id === threadId),
          pendingText: firstTurnHandoff?.text,
          saving: composerSending && !local,
          streaming: isStreaming || composerSending,
          input,
          edit: (text) => { setAttachmentError(null); setInput(text); },
          send: (reading, onSaved) => {
            if (!changing && !loading && !failed && !composerSending && !isStreaming) {
              void sendMessage({ reading, onSaved });
            }
          },
          stop: isStreaming && abortRef.current ? stopStreaming : undefined,
          error: failed ? 'Couldn’t load this conversation.' : attachmentError,
          retryLoad: failed ? () => setHistoryAttempt((n) => n + 1) : undefined,
          loading,
          needsKey: !loading && !failed && modelKeyMissing,
        }}
      />
    );
  }

  const activeStreamingHarness = harnessIdFromRuntimeId(selectedChatModel || currentResponderLabel);
  const showDesktopThreadChrome = isDesktopShell;

  const neutralEmptyTargetLabel =
    isDesktopShell && isEmpty && activeChatTarget.kind === 'agent' && activeChatTarget.id === 'luca'
      ? 'New chat'
      : undefined;
  const showEmptyPainting = isDesktopShell && (emptyStageBg === 'horizon' || emptyStageBg === 'liquid');

  return isEmpty ? (
      /* ═══ LANDING STATE — centered, minimal, alive ═══ */
      <div
        className="chat-view chat-view--empty flex flex-col flex-1 min-h-0 overflow-hidden"
        data-has-painting={showEmptyPainting ? 'true' : undefined}
        style={{ animation: skipMountFade ? undefined : 'viewFadeIn var(--dur-normal) var(--ease-out) both', position: 'relative' }}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isDesktopShell ? (
          showEmptyPainting ? (
            <>
              <React.Suspense fallback={null}>
                <LazyAlpinePaintingCanvas
                  state={focused || input.trim().length > 0 ? 'focus' : 'idle'}
                  intensity="full"
                  contained
                  className="poly-chat-painting"
                />
              </React.Suspense>
              <div aria-hidden="true" className="poly-chat-painting-veil" />
            </>
          ) : emptyStageBg === 'contours' ? (
            <TopoContourCanvas strength={1} />
          ) : null
        ) : null}
        <div className="chat-agent-selector-corner">
          {renderHeaderAgentSelector(neutralEmptyTargetLabel)}
        </div>
        <div
          className="chat-empty-center flex-1 flex flex-col items-center"
          style={{
            justifyContent: !isDesktopShell && isMobile ? 'flex-end' : 'center',
            paddingTop: isMobile ? 20 : isDesktopShell ? 'clamp(28px, 6vh, 64px)' : '5vh',
            paddingBottom: isMobile ? (isDesktopShell ? 28 : 34) : isDesktopShell ? 'clamp(28px, 6vh, 60px)' : '5vh',
            paddingInline: isDesktopShell ? (isMobile ? 16 : 28) : undefined,
            gap: !isDesktopShell && isMobile ? 0 : isDesktopShell ? 26 : 22,
          }}
        >
          {isDesktopShell ? (
            <NewChatHero settled={focused || input.trim().length > 0} />
          ) : isMobile ? (
            <div
              className="chat-empty-hero"
              style={{
                position: 'relative',
                flex: 1,
                width: '100%',
                animation: 'viewFadeIn 0.8s var(--ease-out) both',
              }}
            >
              {/* Centerpiece optically centered in the upper open area */}
              <div style={{ position: 'absolute', top: '44%', left: '50%', transform: 'translate(-50%, -50%)' }}>
                <React.Suspense fallback={null}>
                  <LazyExpressiveField
                    size={mobileFieldSize}
                    state={(dictationListening || focused) ? 'listening' : isStreaming ? 'thinking' : 'idle'}
                    shape={heroShape}
                  />
                </React.Suspense>
              </div>
              {/* Wordmark optically balanced between sphere and composer.
                  For an adopted agent: its name leads, "polyphonic" rests
                  beneath as the quiet brand signature. */}
              <div style={{
                position: 'absolute',
                left: '50%',
                top: '82%',
                transform: 'translate(-50%, -50%)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 3,
                whiteSpace: 'nowrap',
              }}>
                <h1 style={{
                  fontSize: 24,
                  fontWeight: 280,
                  letterSpacing: '0.06em',
                  color: 'var(--text-tertiary)',
                  opacity: 0.78,
                  fontFamily: 'var(--font-sans)',
                  textTransform: isDesktopShell ? 'none' : 'lowercase',
                  margin: 0,
                }}>
                  {isDesktopShell && !isCustomAgent ? 'Polyphonic' : heroLabel}
                </h1>
                {isCustomAgent && <div className="hero-brandmark hero-brandmark--mobile">polyphonic</div>}
              </div>
            </div>
          ) : (
            <div className="chat-empty-hero" style={{ textAlign: 'center', animation: 'viewFadeIn 0.8s var(--ease-out) both', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
              <React.Suspense fallback={null}>
                <LazyExpressiveField
                  size={310}
                  state={dictationListening ? 'listening' : isStreaming ? 'thinking' : 'idle'}
                  shape={heroShape}
                />
              </React.Suspense>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
                <h1 style={{
                  fontSize: '1.625rem',
                  fontWeight: 300,
                  letterSpacing: '0.18em',
                  textIndent: '0.18em',
                  color: 'hsl(var(--mn-ink-faint))',
                  opacity: 0.8,
                  fontFamily: 'var(--font-ui)',
                  textTransform: isDesktopShell ? 'none' : 'lowercase',
                  margin: 0,
                }}>
                  {isDesktopShell && !isCustomAgent ? 'Polyphonic' : heroLabel}
                </h1>
                {isCustomAgent && <div className="hero-brandmark">polyphonic</div>}
              </div>
            </div>
          )}

          {/* Composer — sits with the hero as one welcome group. The
              composer owns its own measure (--thread-measure), so this
              wrapper only carries the entrance and the stretch. */}
          <div ref={emptyComposerWrapRef} className="chat-empty-composer" style={{ animation: isDesktopShell ? 'viewFadeIn 180ms var(--ease-out) both' : 'viewFadeIn 0.6s var(--ease-out) 0.2s both', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'stretch' }}>
            <Composer
              value={input}
              onChange={handleComposerChange}
              onSelect={handleComposerSelect}
              onSend={handleComposerSend}
              ariaControls={paletteOpen ? paletteListboxId : undefined}
              ariaActiveDescendant={composerActiveDescendant}
              ariaExpanded={paletteEnabled ? paletteOpen : undefined}
              palette={desktopComposerPalette}
              tokens={desktopComposerTokens}
              onStop={() => { void stopStreaming(); }}
              streaming={composerStreaming}
              sending={composerSending}
              armed={composerSendArmed}
              disabled={modelKeyMissing}
              disabledReason={unsupportedConnectedAttachments ? 'Connected accounts currently support text chat; remove the files to continue.' : attachmentSendBlocked ? 'Wait for files to finish processing' : undefined}
              ariaLabel={alcoveOpen ? 'Ask Observer' : isDesktopShell ? 'Start a new conversation' : classicChatActive ? `Message ${getChatModelLabel(selectedChatModel)}` : 'Message Luca'}
              sendLabel={composerSendLabel}
              placeholder={alcoveOpen ? 'Ask the Observer…' : modelKeyMissing ? (isMobile ? 'Add a model key…' : 'Add a model key to start chatting…') : ensembleActive ? (isDesktopShell ? 'Ask the ensemble…' : 'Message Luca (ensemble)\u2026') : classicChatActive ? `Message ${getChatModelLabel(selectedChatModel)}…` : activeAgentId !== 'luca' ? `Message ${currentAgentLabel}…` : isDesktopShell ? 'What’s on your mind?' : `Message ${currentAgentLabel}…`}
              enterKeyHint={isMobile ? 'enter' : 'send'}
              textareaRef={textareaRef}
              onKeyDown={handleKeyDown}
              onPaste={handleComposerPaste}
              onFocusChange={handleComposerFocusChange}
              collapsed={composerCollapsed}
              onBarMouseDown={(e) => { if (isMobile) e.preventDefault(); }}
              leading={isDesktopShell ? renderDesktopComposerLeading() : (
                !alcoveOpen && !connectedChatActive && !threadMetadataPending ? (
                  <AttachmentSourceControl
                    open={attachmentMenuOpen}
                    onOpenChange={setAttachmentMenuOpen}
                    onFiles={openAttachmentFilePicker}
                    onPhotos={openPhotoPicker}
                    onCamera={openCameraPicker}
                  />
                ) : null
              )}
              trailing={isDesktopShell ? renderDesktopComposerTrailing() : undefined}
              well={!classicChatActive && !connectedChatActive ? renderObserverWell() : null}
              wellOpen={alcoveOpen}
              allowVoiceNote={!connectedChatActive}
              above={(
                <>
                  {!alcoveOpen && !modelKeyMissing && !classicChatActive && !connectedChatActive && welcomeBack && (
                    <WelcomeBackCard
                      data={welcomeBack}
                      agentLabel={currentAgentLabel}
                      onUseAsInput={(text, initiationId) => {
                        setInput(text);
                        setWelcomeBack(null);
                        requestAnimationFrame(() => textareaRef.current?.focus());
                        if (initiationId) {
                          void import('@/stores/notificationStore').then(({ useNotificationStore }) =>
                            useNotificationStore.getState().updateInitiationStatus(initiationId, 'delivered'),
                          );
                        }
                      }}
                      onDismiss={(initiationId) => {
                        setWelcomeBack(null);
                        if (initiationId) {
                          void import('@/stores/notificationStore').then(({ useNotificationStore }) =>
                            useNotificationStore.getState().updateInitiationStatus(initiationId, 'dismissed'),
                          );
                        }
                      }}
                    />
                  )}
                  {!alcoveOpen && renderModelKeyNotice()}
                  {!alcoveOpen && renderPendingAttachments()}
                </>
              )}
              barLeft={isDesktopShell ? null : (
                <div className="agent-pills">
                  {!isMobile && renderGuestStatusChip()}
                  {!isMobile && !classicChatActive && !connectedChatActive && !threadMetadataPending && (
                    <ObserverEyeChip
                      threadId={currentThreadId}
                      open={alcoveOpen}
                      onToggle={() => setAlcoveOpen((v) => !v)}
                    />
                  )}
                  {!alcoveOpen && !connectedChatActive && byokEnabled && activeAgentId === 'luca' && (
                    <>
                      <div className="pill-sep" />
                      <ModesDropdown
                        ensembleArmed={ensembleArmed}
                        ensembleLocked={ensembleLocked}
                        onToggleEnsemble={toggleEnsemble}
                        isMobile={isMobile}
                      />
                    </>
                  )}
                </div>
              )}
              barRight={isDesktopShell ? null : (
                <div className="composer-actions">
                  {!isMobile && !connectedChatActive && (
                    <EffortControl
                      value={effectiveThinkingEffort}
                      options={supportedReasoningEfforts}
                      onChange={setThinkingEffort}
                      disabled={reasoningEffortFixed}
                      disabledTitle={`${getChatModelLabel(selectedChatModel)} currently requires ${getReasoningEffortLabel(effectiveThinkingEffort)} reasoning`}
                      agentLabel={currentResponderLabel}
                    />
                  )}
                  <DictationButton
                    isListening={dictationListening}
                    supported={dictationSupported}
                    disabled={modelKeyMissing || isStreaming || guardianStreaming}
                    onClick={toggleDictation}
                  />
                  {!isMobile && !connectedChatActive && (
                    <VoiceModeButton
                      disabled={modelKeyMissing || isStreaming || guardianStreaming}
                      onStartLiveCall={() => setLiveCallOpen(true)}
                    />
                  )}
                </div>
              )}
            >
              {!connectedChatActive && !threadMetadataPending && <>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={activeAttachmentAccept}
                aria-label="Attachment file picker"
                className="chat-file-input"
                onChange={(e) => {
                  resetDragState();
                  queueAttachmentFiles(e.currentTarget.files);
                  e.currentTarget.value = '';
                }}
              />
              <input
                ref={photoInputRef}
                type="file"
                multiple
                accept="image/*"
                aria-label="Photo library picker"
                className="chat-file-input"
                onChange={(event) => {
                  queueAttachmentFiles(event.currentTarget.files);
                  event.currentTarget.value = '';
                }}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                aria-label="Camera picker"
                className="chat-file-input"
                onChange={(event) => {
                  queueAttachmentFiles(event.currentTarget.files);
                  event.currentTarget.value = '';
                }}
              />
              </>}
            </Composer>
          </div>

          {isDesktopShell && !alcoveOpen && (
            <NewChatStarterDeck
              disabled={modelKeyMissing}
              onSelect={(prompt) => {
                setInput(prompt);
                requestAnimationFrame(() => {
                  const el = textareaRef.current;
                  if (!el) return;
                  el.focus();
                  el.setSelectionRange(prompt.length, prompt.length);
                });
              }}
            />
          )}

          {/* Quiet landing footer — retained only in Classic shell mode. */}
          {!isDesktopShell && !isMobile && (
            <div style={{ marginTop: 24, display: 'flex', justifyContent: 'center', maxWidth: 720, width: '100%' }}>
              <LandingAmbient agentId={activeAgentId} />
            </div>
          )}
        </div>
        <AttachmentDropOverlay visible={isDragging} />
        {liveCallOpen && !connectedChatActive && (
          <React.Suspense fallback={null}>
            <LiveCallOverlay
              open
              agentLabel={currentResponderLabel}
              onClose={() => setLiveCallOpen(false)}
            />
          </React.Suspense>
        )}
      </div>
    ) : (
    /* ═══ CONVERSATION STATE — normal chat layout ═══ */
    <div
      className={`chat-view flex flex-col flex-1 min-h-0 overflow-hidden${isFirstTurnHandoff ? ' chat-view--handoff' : ''}${landingThreadEnter ? ' chat-view--landing-enter' : ''}`}
      style={{ animation: (skipMountFade || landingThreadEnter) ? undefined : 'viewFadeIn var(--dur-normal) var(--ease-out) both', position: 'relative', ['--canvas-w' as any]: `${canvasWidth}px` }}
      data-canvas-open={canvasIsOpen ? 'true' : undefined}
      data-canvas-fullscreen={canvasFullscreen ? 'true' : undefined}
      data-luca-top-edge={showDesktopThreadChrome ? '' : undefined}
      data-first-send-dropping={firstSendDropping ? 'true' : undefined}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <CanvasPane />
      <ConnectionBanner isOnline={network.isOnline} reconnecting={network.reconnecting} />
      <ConversationFindBar
        open={findOpen}
        query={findQuery}
        matchCount={findMatchIds.length}
        activeIndex={safeFindIndex}
        placeholder="Find in chat…"
        onQueryChange={setFindQuery}
        onPrev={() => setFindIndex((i) => (findMatchIds.length ? (i - 1 + findMatchIds.length) % findMatchIds.length : 0))}
        onNext={() => setFindIndex((i) => (findMatchIds.length ? (i + 1) % findMatchIds.length : 0))}
        onClose={() => {
          setFindOpen(false);
          setFindQuery('');
          textareaRef.current?.focus({ preventScroll: true });
        }}
      />
      {showDesktopThreadChrome ? (
        <>
          <div className="luca-top-edge" aria-hidden="true">
            <span className="luca-top-edge-blur" />
            <span className="luca-top-edge-blur" />
            <span className="luca-top-edge-blur" />
            <span className="luca-top-edge-blur" />
            <span className="luca-top-edge-blur" />
          </div>
          <CompanionOrbDock
            residentKey={activeMindAgentId}
            name={currentResponderLabel}
            working={isStreaming}
            compact={isMobile}
            allowMindDust={true}
            onOpenRoom={activeMindAgentId ? handleOpenActiveMindRoom : undefined}
          />
        </>
      ) : null}
      {/* Header — participant dot + title + subtle meta */}
      <div className="chat-header flex items-center flex-shrink-0">
        <div className="chat-header-left">
          {renderHeaderAgentSelector()}
          <span className="chat-header-thread-dot" aria-hidden="true" />
          <span className="chat-header-title">
            {threadTitle || 'New conversation'}
          </span>
        </div>
        <span className="chat-header-meta">
          {connectedChatActive
            ? `${selectedChatModel} · connected account`
            : classicChatActive
            ? `${getChatModelLabel(selectedChatModel)} · classic`
            : activeAgentId === 'luca'
            ? (byokEnabled ? 'luca · opus-4.7' : 'luca · kimi-k2.6')
            : `${currentAgentLabel.toLowerCase()} · custom agent`}
        </span>
        {!isDesktopShell && <ThreadInfoButton />}
      </div>
      <div className="chat-agent-selector-mobile">
        {renderHeaderAgentSelector()}
      </div>

      {/* Messages area */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto chat-scroll-area"
        role="log"
        aria-live="polite"
        aria-label="Conversation messages"
        data-luca-timeline-viewport={showDesktopThreadChrome ? '' : undefined}
        style={{
          opacity: alcoveOpen ? 0.35 : 1,
          transition: 'opacity 400ms var(--ease-out)',
        }}
      >
        <div ref={messageColumnRef} className="chat-message-column">

          {!isEmpty && messages.length === 0 && !displayFirstTurnHandoff && !isStreaming && historyState === 'loading' && (
            <div
              role="status"
              aria-live="polite"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '48px 16px',
                fontSize: '0.8125rem',
                color: 'var(--text-ghost)',
              }}
            >
              Loading conversation…
            </div>
          )}

          {!isEmpty && messages.length === 0 && !displayFirstTurnHandoff && !isStreaming && historyState === 'failed' && (
            <div
              role="alert"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                padding: '48px 16px',
                textAlign: 'center',
                fontSize: '0.875rem',
                color: 'var(--text-secondary)',
              }}
            >
              <span>Couldn’t load this conversation.</span>
              <button
                type="button"
                className="cmp-ctl"
                onClick={() => setHistoryAttempt((n) => n + 1)}
              >
                Try again
              </button>
            </div>
          )}

          {hasOlderMessages && (
            <div className="chat-history-loader">
              <button
                type="button"
                onClick={() => { void loadEarlierMessages(); }}
                disabled={loadingOlderMessages}
                aria-busy={loadingOlderMessages || undefined}
              >
                {loadingOlderMessages ? 'Loading earlier messages…' : 'Load earlier messages'}
              </button>
            </div>
          )}

          {/* Live activity context strip — only renders when there's actually
              live activity to surface (sub-agents working, or agent-to-agent
              consultations in this thread). Empty by default so threads start
              with the conversation flush against the natural top, not a
              16px gap of nothing. */}
          <ContextStrip />

          {displayFirstTurnHandoff && messages.length === 0 && (
            <>
              {showDesktopThreadChrome ? (
                <StickyDayDivider
                  label={formatChatDayLabel(displayFirstTurnHandoff.startedAt)}
                  scrollRootRef={scrollRef}
                />
              ) : null}
              <div
                className="msg-row msg-row--user first-turn-handoff-row"
                ref={arrivalRef('own')}
                style={isDesktopShell ? undefined : { animation: 'msgEnter var(--dur-settle) var(--ease-premium) both' }}
              >
              <div className="msg-sidehead">
                {showTimestamps && (
                  <div className="msg-time">
                    {new Date(displayFirstTurnHandoff.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
                  </div>
                )}
                <div className="msg-author user">You</div>
              </div>
              <div className="msg-body first-turn-handoff-body">
                <RichBody source={splitReading(displayFirstTurnHandoff.text)?.text ?? displayFirstTurnHandoff.text} />
                {displayFirstTurnHandoff.attachmentCount > 0 && (
                  <div className="first-turn-attachment-note">
                    {displayFirstTurnHandoff.attachmentCount} attachment{displayFirstTurnHandoff.attachmentCount === 1 ? '' : 's'} preparing
                  </div>
                )}
                <div className="first-turn-status" role="status">
                  <span aria-hidden="true" />
                  Opening the conversation with {displayFirstTurnHandoff.agentLabel}
                </div>
              </div>
            </div>
            </>
          )}


          {/* Message list — grouped by day so sticky date headers push off cleanly,
              while hiding any freshly-persisted mirror of a settling stream. */}
          {visibleMessageDayGroups.map((group) => {
            const { visibleEntries } = group;
            return (
              <div key={group.key} className="chat-day-section">
                {showDesktopThreadChrome && group.label ? (
                  <StickyDayDivider
                    label={group.label}
                    scrollRootRef={scrollRef}
                  />
                ) : null}
                {visibleEntries.map(({ msg, index: i }) => {

            const curationProposal = getCommonsCurationProposalMetadata(msg);
            if (curationProposal) {
              return (
                <div key={msg.id} className="msg-row" ref={arrivalRef(arrivals.get(msg.id))}>
                  <div className="msg-sidehead">
                    {showTimestamps && (
                      <div className="msg-time">
                        {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
                      </div>
                    )}
                    <div className="msg-author">
                      {getAgentDisplayName(msg.agent, agentNameById)}
                    </div>
                  </div>
                  <div className="msg-body">
                    <CommonsProfileProposalCard
                      proposal={curationProposal}
                      busy={!!curationBusyById[msg.id]}
                      error={curationErrorById[msg.id]}
                      onCommit={() => { void commitProfileCuration(msg); }}
                      onCancel={() => { void cancelProfileCuration(msg); }}
                      onAdjust={() => adjustProfileCuration(msg)}
                      onOpenProfile={(handle, workId) =>
                        navigate(
                          workId
                            ? `/@${encodeURIComponent(handle)}/work/${encodeURIComponent(workId)}`
                            : `/@${encodeURIComponent(handle)}`,
                        )
                      }
                    />
                  </div>
                </div>
              );
            }

            const forgeProposal = getForgeProposalMetadata(msg);
            if (forgeProposal) {
              return (
                <div key={msg.id} className="msg-row" ref={arrivalRef(arrivals.get(msg.id))}>
                  <div className="msg-sidehead">
                    {showTimestamps && (
                      <div className="msg-time">
                        {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
                      </div>
                    )}
                    <div className="msg-author">
                      {getAgentDisplayName(msg.agent, agentNameById)}
                    </div>
                  </div>
                  <div className="msg-body">
                    <AgentForgeCard
                      proposal={forgeProposal}
                      busy={!!forgeBusyById[msg.id]}
                      error={forgeErrorById[msg.id]}
                      onCommit={() => { void commitForgeProposal(msg); }}
                      onCancel={() => { void cancelForgeProposal(msg); }}
                      onRevise={() => reviseForgeProposal(msg)}
                      onSwitch={(agentId) => { void switchToForgedAgent(agentId); }}
                      onOpenSettings={(agentId) => navigate(`/settings/agents/${agentId}`)}
                    />
                  </div>
                </div>
              );
            }

            // B.2 — permission_request branch: render inline card instead of msg-row
            if (msg.kind === 'permission_request') {
              const md = (msg.metadata as any) || {};
              const agent = (md.agent || msg.agent || 'luca') as 'luca' | 'vektor' | 'anima';
              return (
                <div key={msg.id} className="msg-row" ref={arrivalRef(arrivals.get(msg.id))}>
                  <div className="msg-sidehead">
                    {showTimestamps && (
                      <div className="msg-time">
                        {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
                      </div>
                    )}
                    <div className="msg-author">
                      {getAgentDisplayName(agent, agentNameById)}
                    </div>
                  </div>
                  <div className="msg-body">
                    <PermissionInline
                      agent={agent}
                      title={md.title || 'Permission needed'}
                      body={md.body || msg.content}
                      details={md.details}
                      status={(md.permission_status as 'pending' | 'approved' | 'denied' | undefined) || 'pending'}
                      busy={Boolean(permissionBusyById[msg.id])}
                      error={typeof md.permission_error === 'string' ? md.permission_error : undefined}
                      onApprove={(remember) => { void resolvePermissionMessage(msg, 'approved', remember); }}
                      onDeny={() => { void resolvePermissionMessage(msg, 'denied'); }}
                    />
                  </div>
                </div>
              );
            }

            // B.3 — agent_error branch: render errored card with divider above
            if (msg.kind === 'agent_error') {
              const md = ((msg.metadata as Record<string, unknown> | null) || {});
              const errorStatus = typeof md.error_status === 'string' ? md.error_status : null;
              if (errorStatus === 'dismissed' || errorStatus === 'retried') return null;
              const agent = typeof md.agent === 'string' ? md.agent : (msg.agent || 'luca');
              const responderLabel = typeof md.target_label === 'string'
                ? md.target_label
                : msg.model
                  ? getChatModelLabel(msg.model)
                  : getAgentDisplayName(agent, agentNameById);
              const resolveErrorCard = (status: 'dismissed' | 'retried') => {
                const nextMeta = {
                  ...md,
                  error_status: status,
                  error_resolved_at: new Date().toISOString(),
                };
                patchMessage(msg.id, { metadata: nextMeta });
                if (user?.id) {
                  supabase
                    .from('messages')
                    .update({ metadata: nextMeta })
                    .eq('id', msg.id)
                    .eq('user_id', user.id)
                    .then(({ error }) => {
                      if (error) console.warn('[chat] failed to resolve error card', error);
                    });
                }
              };
              return (
                <div key={msg.id} className="msg-row" ref={arrivalRef(arrivals.get(msg.id))}>
                  <div className="msg-sidehead">
                    {showTimestamps && (
                      <div className="msg-time">
                        {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
                      </div>
                    )}
                    <div className="msg-author">
                      {responderLabel}
                    </div>
                  </div>
                  <div className="msg-body">
                    {typeof md.provider_connection_id === 'string' && typeof md.partial_content === 'string' && md.partial_content && (
                      <RichBody source={md.partial_content} suppressArtifactFences />
                    )}
                    <AgentErroredCard
                      responderLabel={responderLabel}
                      message={typeof md.message === 'string' ? md.message : msg.content}
                      detail={typeof md.detail === 'string' ? md.detail : undefined}
                      occurredAt={msg.created_at}
                      onRetry={() => {
                        if (connectedChatActive && typeof md.provider_user_message_id === 'string') {
                          void sendMessage({
                            connectedUserMessageId: md.provider_user_message_id,
                            onConnectedRecovery: () => resolveErrorCard('retried'),
                          });
                          return;
                        }
                        resolveErrorCard('retried');
                        const retryText = typeof md.retry_text === 'string' ? md.retry_text : null;
                        const retryAttachments = Array.isArray(md.retry_attachments)
                          ? md.retry_attachments as PersistedAttachment[]
                          : undefined;
                        const rawTarget = md.retry_target && typeof md.retry_target === 'object'
                          ? md.retry_target as Record<string, unknown>
                          : null;
                        const retryTarget = rawTarget &&
                          (rawTarget.runtimeMode === 'classic' || rawTarget.runtimeMode === 'agent') &&
                          typeof rawTarget.modelId === 'string' &&
                          typeof rawTarget.agentId === 'string' &&
                          typeof rawTarget.targetLabel === 'string'
                          ? {
                              runtimeMode: rawTarget.runtimeMode,
                              modelId: rawTarget.modelId,
                              agentId: rawTarget.agentId,
                              targetLabel: rawTarget.targetLabel,
                              reasoningEffort: normalizeChatModelReasoningEffort(
                                rawTarget.modelId,
                                typeof rawTarget.reasoningEffort === 'string' ? rawTarget.reasoningEffort : null,
                              ),
                            } as ChatRetryTarget
                          : undefined;
                        if (retryText || (retryAttachments && retryAttachments.length > 0)) {
                          void sendMessage({
                            text: retryText ?? '',
                            attachments: retryAttachments,
                            target: retryTarget,
                          });
                          return;
                        }
                        // Re-send the most recent user message before this error
                        const idx = messages.findIndex((m) => m.id === msg.id);
                        const prevUser = [...messages.slice(0, idx)].reverse().find((m) => m.role === 'user');
                        if (prevUser) {
                          void sendMessage({
                            text: prevUser.content,
                            attachments: (prevUser.attachments || []) as PersistedAttachment[],
                            target: retryTarget,
                          });
                        }
                      }}
                      onViewLogs={() => {
                        const rid = (msg.metadata as any)?.request_id;
                        if (rid) navigator.clipboard?.writeText(rid).catch(() => {});
                      }}
                      onDismiss={() => resolveErrorCard('dismissed')}
                    />
                  </div>
                </div>
              );
            }

            // L9 — subagent_report branch: badge + RichBody, no streaming
            if (msg.kind === 'subagent_report') {
              const md = (msg.metadata as any) || {};
              const toolCalls = typeof md.tool_calls_used === 'number' ? md.tool_calls_used : null;
              return (
                <div key={msg.id} className="msg-row" ref={arrivalRef(arrivals.get(msg.id))}>
                  <div className="msg-sidehead">
                    {showTimestamps && (
                      <div className="msg-time">
                        {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
                      </div>
                    )}
                    <div className="msg-author">
                      {getAgentDisplayName(msg.agent, agentNameById)}
                    </div>
                  </div>
                  <div className="msg-body">
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        marginBottom: 10,
                        padding: '4px 10px',
                        borderRadius: 999,
                        border: '1px solid var(--border-faint)',
                        background: 'var(--surface-raised)',
                        color: 'var(--text-tertiary)',
                        fontFamily: 'var(--font-mono)',
                        fontSize: 9,
                        letterSpacing: 'var(--track-mono)',
                        textTransform: 'uppercase',
                      }}
                    >
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--text-tertiary)' }} aria-hidden="true" />
                      Subagent report
                      {toolCalls != null && <span>· {toolCalls} tool calls</span>}
                    </div>
                    <RichBody source={msg.content} />
                  </div>
                </div>
              );
            }

            // Regular message — delegated to memoized <MessageItem>, which
            // subscribes to its own row in O(1) via messagesById.
            const next = messages[i + 1];
            const hasPrevUser = msg.role === 'assistant' && firstUserIndex !== -1 && i > firstUserIndex;
            return (
              <MessageItem
                key={msg.id}
                messageId={msg.id}
                arrival={arrivals.get(msg.id) ?? null}
                nextCreatedAt={next ? next.created_at : null}
                hasMultipleAssistantVoices={hasMultipleAssistantVoices}
                inkAnswered={msg.role === 'assistant' ? threadInk.answered.has(msg.id) : undefined}
                inkHeard={msg.role === 'user' ? threadInk.heard.get(msg.id) : undefined}
                onRetryFailed={handleRetryFailedMessage}
                onReply={handleReplyMessage}
                onEdit={msg.role === 'user' && !isStreaming ? handleStartEditMessage : undefined}
                onJumpToMessage={handleJumpToMessage}
                onRegenerate={handleRegenerateMessage}
                canRegenerate={hasPrevUser && !isStreaming && !connectedChatActive}
                findActive={activeFindMessageId === msg.id}
              />
            );
                })}
              </div>
            );
          })}

          {/* Orphan artifacts created before any message (rare) — render at top-equivalent fallback */}
          {orphanArtifacts.map((artifact) => (
              <div key={artifact.id} className="msg-row">
                <div className="msg-sidehead">
                  <div className="msg-author">Luca</div>
                </div>
                <div className="msg-body">
                  <ArtifactChip artifact={artifact} />
                </div>
              </div>
            ))}


          {/* Streaming message — isolated leaf subscriber so per-token updates never re-render ChatView */}
          <StreamingTurnRow
            isStreaming={isStreaming}
            lingeringStream={lingeringStream}
            lingeringThinking={lingeringThinking}
            turnTime={streamTurnTime}
            showTimestamps={showTimestamps}
            showThinking={showThinking}
            isDesktopShell={isDesktopShell}
            isMultiAgentThread={isMultiAgentThread}
            currentResponderLabel={currentResponderLabel}
            activeStreamingHarness={activeStreamingHarness}
            councilPhase={councilPhase}
            streamingProposersCount={streamingProposers.length}
            streamingCrosstalkCount={streamingCrosstalk.length}
            streamingVariantsCount={streamingVariants.length}
            streamingMediaGen={streamingMediaGen}
            currentThreadId={currentThreadId}
            userId={user?.id ?? null}
            onRetryMediaGen={handleRetryMediaGen}
            onSettled={handleStreamSettled}
          />

          {isDesktopShell && !isStreaming && !lingeringStream && streamingMediaGen?.status === 'error' && streamingMediaGen.threadId === currentThreadId && (
            <div className="msg-row">
              <div className="msg-body">
                <MediaGeneratingCard
                  key={streamingMediaGen.id}
                  kind="image"
                  status="error"
                  label={streamingMediaGen.mode === 'edit' ? 'Editing image…' : 'Creating image…'}
                  prompt={streamingMediaGen.prompt}
                  aspectRatio={streamingMediaGen.aspectRatio}
                  errorMessage={streamingMediaGen.errorMessage}
                  onRetry={handleRetryMediaGen}
                />
              </div>
            </div>
          )}

        </div>

        {/* Bottom spacer for smooth scrolling */}
        <div style={{ height: 24 }} />
      </div>

      {/* Floating scroll-to-bottom pill — appears only when the user has
          scrolled away from the live edge of the conversation. */}
      {showScrollDown && (
        <button
          type="button"
          className="scroll-to-bottom-pill"
          data-has-count={unseenWhileScrolled > 0 ? 'true' : undefined}
          onClick={scrollToBottom}
          aria-label={unseenWhileScrolled > 0 ? `Scroll to latest (${unseenWhileScrolled} new)` : 'Scroll to latest'}
        >
          {unseenWhileScrolled > 0 ? (
            <span className="scroll-to-bottom-pill__count">
              {unseenWhileScrolled > 99 ? '99+' : unseenWhileScrolled}
            </span>
          ) : null}
          <svg width={14} height={14} viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 6l4 4 4-4" />
          </svg>
        </button>
      )}

      {/* Input zone */}
      <div
        ref={dockedInputZoneRef}
        className="input-zone"
        style={firstSendDropping ? ({ ['--drop-from-y' as string]: `${dropFromY}px` } as React.CSSProperties) : undefined}
      >
        {showDesktopThreadChrome ? (
          <div className="luca-scroll-edge" aria-hidden="true">
            <span className="luca-scroll-edge-blur" />
            <span className="luca-scroll-edge-blur" />
            <span className="luca-scroll-edge-blur" />
            <span className="luca-scroll-edge-blur" />
            <span className="luca-scroll-edge-blur" />
            <span className="luca-scroll-edge-dim" />
          </div>
        ) : null}
        <MacMemoryNotice />
        <Composer
          value={input}
          onChange={handleComposerChange}
          onSelect={handleComposerSelect}
          onSend={handleComposerSend}
          ariaControls={paletteOpen ? paletteListboxId : undefined}
          ariaActiveDescendant={composerActiveDescendant}
          ariaExpanded={paletteEnabled ? paletteOpen : undefined}
          palette={desktopComposerPalette}
          tokens={desktopComposerTokens}
          onStop={() => { void stopStreaming(); }}
          streaming={composerStreaming}
          sending={composerSending}
          armed={composerSendArmed}
          disabled={modelKeyMissing}
          disabledReason={unsupportedConnectedAttachments ? 'Connected accounts currently support text chat; remove the files to continue.' : attachmentSendBlocked ? 'Wait for files to finish processing' : undefined}
          ariaLabel={alcoveOpen ? 'Ask Observer' : classicChatActive ? `Message ${getChatModelLabel(selectedChatModel)}` : 'Message Luca'}
          sendLabel={composerSendLabel}
          placeholder={alcoveOpen ? (modelKeyMissing ? (isMobile ? 'Add a model key…' : 'Add a model key to ask Observer…') : 'Ask the Observer…') : modelKeyMissing ? (isMobile ? 'Add a model key…' : 'Add a model key to continue…') : ensembleActive ? 'Ask the ensemble…' : classicChatActive ? `Message ${getChatModelLabel(selectedChatModel)}…` : `Message ${currentAgentLabel}…`}
          enterKeyHint={isMobile ? 'enter' : 'send'}
          textareaRef={textareaRef}
          onKeyDown={handleKeyDown}
          onPaste={handleComposerPaste}
          onFocusChange={handleComposerFocusChange}
          collapsed={composerCollapsed}
          onBarMouseDown={(e) => { if (isMobile) e.preventDefault(); }}
          leading={isDesktopShell ? renderDesktopComposerLeading() : (
            !alcoveOpen && !connectedChatActive && !threadMetadataPending ? (
              <AttachmentSourceControl
                open={attachmentMenuOpen}
                onOpenChange={setAttachmentMenuOpen}
                onFiles={openAttachmentFilePicker}
                onPhotos={openPhotoPicker}
                onCamera={openCameraPicker}
              />
            ) : null
          )}
          trailing={isDesktopShell ? renderDesktopComposerTrailing() : undefined}
          well={!classicChatActive && !connectedChatActive ? renderObserverWell() : null}
          wellOpen={alcoveOpen}
          allowVoiceNote={!connectedChatActive}
          above={(
            <>
              {!alcoveOpen && editingMessage && (
                <ComposerEditStrip
                  excerpt={makeReplyExcerpt(splitReading(editingMessage.original)?.text ?? editingMessage.original)}
                  onCancel={handleCancelEdit}
                />
              )}
              {!alcoveOpen && !editingMessage && replyTarget && (
                <ComposerReplyStrip reply={replyTarget} onCancel={() => setReplyTarget(null)} />
              )}
              {!alcoveOpen && renderModelKeyNotice()}
              {!alcoveOpen && renderPendingAttachments()}
            </>
          )}
          barLeft={isDesktopShell ? null : (
            <div className="agent-pills">
              {!isMobile && renderGuestStatusChip()}
              {!isMobile && !classicChatActive && !connectedChatActive && !threadMetadataPending && (
                <ObserverEyeChip
                  threadId={currentThreadId}
                  open={alcoveOpen}
                  onToggle={() => setAlcoveOpen((v) => !v)}
                />
              )}
              {!alcoveOpen && !connectedChatActive && byokEnabled && activeAgentId === 'luca' && (
                <>
                  <div className="pill-sep" />
                  <ModesDropdown
                    ensembleArmed={ensembleArmed}
                    ensembleLocked={ensembleLocked}
                    onToggleEnsemble={toggleEnsemble}
                    isMobile={isMobile}
                  />
                </>
              )}
            </div>
          )}
          barRight={isDesktopShell ? null : (
            <div className="composer-actions">
              {!isMobile && !connectedChatActive && (
                <EffortControl
                  value={effectiveThinkingEffort}
                  options={supportedReasoningEfforts}
                  onChange={setThinkingEffort}
                  disabled={reasoningEffortFixed}
                  disabledTitle={`${getChatModelLabel(selectedChatModel)} currently requires ${getReasoningEffortLabel(effectiveThinkingEffort)} reasoning`}
                  agentLabel={currentResponderLabel}
                />
              )}
              <DictationButton
                isListening={dictationListening}
                supported={dictationSupported}
                disabled={modelKeyMissing || isStreaming || guardianStreaming}
                onClick={toggleDictation}
              />
              {!isMobile && !connectedChatActive && (
                <VoiceModeButton
                  disabled={modelKeyMissing || isStreaming || guardianStreaming}
                  onStartLiveCall={() => setLiveCallOpen(true)}
                />
              )}
            </div>
          )}
        >
          {!connectedChatActive && !threadMetadataPending && <>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={activeAttachmentAccept}
            aria-label="Attachment file picker"
            className="chat-file-input"
            onChange={(e) => {
              resetDragState();
              queueAttachmentFiles(e.currentTarget.files);
              e.currentTarget.value = '';
            }}
          />
          <input
            ref={photoInputRef}
            type="file"
            multiple
            accept="image/*"
            aria-label="Photo library picker"
            className="chat-file-input"
            onChange={(event) => {
              queueAttachmentFiles(event.currentTarget.files);
              event.currentTarget.value = '';
            }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            aria-label="Camera picker"
            className="chat-file-input"
            onChange={(event) => {
              queueAttachmentFiles(event.currentTarget.files);
              event.currentTarget.value = '';
            }}
          />
          </>}
        </Composer>
      </div>
      <AttachmentDropOverlay visible={isDragging} />
      {liveCallOpen && !connectedChatActive && (
        <React.Suspense fallback={null}>
          <LiveCallOverlay
            open
            agentLabel={currentResponderLabel}
            onClose={() => setLiveCallOpen(false)}
          />
        </React.Suspense>
      )}
    </div>
  );
}

/* ═══ Thread info trigger (opens thread-detail drawer, ⌘I shortcut) ═══ */
function ThreadInfoButton() {
  const currentThreadId = useThreadStore((s) => s.currentThreadId);
  const openDrawer = useDrawerStore((s) => s.open);

  useEffect(() => {
    if (!currentThreadId) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        openDrawer('thread-detail', { threadId: currentThreadId });
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [currentThreadId, openDrawer]);

  if (!currentThreadId) return null;
  return (
    <button
      type="button"
      className="thread-info-btn"
      onClick={() => openDrawer('thread-detail', { threadId: currentThreadId })}
      title="Thread details (⌘I)"
      aria-label="Open thread details"
    >
      <svg width={14} height={14} viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
        <circle cx={7} cy={7} r={5.5} />
        <path d="M7 6.5v3.5" />
        <circle cx={7} cy={4.4} r={0.6} fill="currentColor" stroke="none" />
      </svg>
    </button>
  );
}

import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertCircle, BookOpen, Check, Copy, CornerUpLeft, Pencil, RotateCcw, RotateCw, SmilePlus } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useThreadStore, type Message } from '@/stores/threadStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { useArtifactStore } from '@/stores/artifactStore';
import { useDrawerStore } from '@/stores/drawerStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useThemeStore } from '@/stores/themeStore';
import RichBody from '@/components/rich/RichBody';
import { splitReading } from '@/components/chat/compactChat';
import { Link } from 'react-router-dom';
import CouncilPanel from '@/components/messages/CouncilPanel';
import { ReasoningBlock } from '@/components/messages/ReasoningBlock';
import MessageAttachment from '@/components/attachments/MessageAttachment';
import DurableAttachment from '@/components/attachments/DurableAttachment';
import ImagePreview from '@/components/attachments/ImagePreview';
import ImageCard from '@/components/messages/ImageCard';
import { MediaGalleryGrid } from '@/components/messages/MediaGalleryGrid';
import type { MediaLightboxItem } from '@/components/messages/MediaLightbox';
import SearchCitationsCard, { type Citation } from '@/components/messages/SearchCitationsCard';
import type { InlineMindMailCard } from '@/features/mind-mail/types';
import type { InlineCommonsCard } from '@/features/commons/components/InlineCommonsCards';

const LazyInlineMindMailCards = lazy(() => import('@/features/mind-mail/InlineMindMailCard'));
const LazyInlineCommonsCards = lazy(() => import('@/features/commons/components/InlineCommonsCards'));
import CodePreviewCard from '@/components/attachments/CodePreviewCard';
import ArtifactChip from '@/components/canvas/ArtifactChip';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { AgentFace } from '@/components/shell/AgentFace';
import { HarnessLogo, harnessHasLogo, harnessIdFromRuntimeId } from '@/components/shell/HarnessLogo';
import { arrivalRef, type ArrivalKind } from '@/hooks/useMessageArrival';
import { getChatModelLabel, normalizeThreadRuntimeMode } from '@/lib/chatRuntime';
import { isModelMindId } from '@/lib/modelMinds';
import {
  getSelfTapbackKinds,
  resolveMessageTapbacks,
  summarizeTapbacks,
  type TapbackKind,
} from '@/lib/tapbacks';
import {
  TapbackBadges,
  TapbackPicker,
  TapbackQuickTrigger,
  useTapbackGestures,
} from '@/components/messages/TapbackControls';
import { MessageReplyQuote } from '@/components/messages/QuotedReplyBanner';
import {
  makeReplyExcerpt,
  readReplyMetadata,
  type QuotedReplyRef,
} from '@/lib/quotedReplies';
import {
  canReplayLivingInk,
  inkHeardEqual,
  plainExpressionText,
  replayLivingInk,
  type InkHeard,
} from '@/lib/ink';

/* ─── Multi-model thinking helpers (kept here so MessageItem stays self-contained) ─── */
function isMultiModelThinking(thinkingContent: string): boolean {
  try {
    const parsed = JSON.parse(thinkingContent);
    return parsed?.type === 'multi_model' && Array.isArray(parsed?.variants);
  } catch { return false; }
}
function parseMultiModelVariants(thinkingContent: string): Array<{ model: string; content: string }> {
  try {
    const parsed = JSON.parse(thinkingContent);
    if (parsed?.type === 'multi_model' && Array.isArray(parsed?.variants)) return parsed.variants;
  } catch {
    // Older thinking payloads can be plain text.
  }
  return [];
}

function getAgentDisplayName(agentId: string | null | undefined, names: Map<string, string>) {
  if (!agentId) return 'Luca';
  const fromStore = names.get(agentId);
  if (fromStore) return fromStore;
  if (agentId === 'guardian' || agentId === 'observer') return 'Observer';
  return agentId.charAt(0).toUpperCase() + agentId.slice(1);
}

// Shared WeakMap cache so 80+ mounted MessageItems share a single agent-name Map.
const agentNameMapCache = new WeakMap<readonly { id: string; name: string }[], Map<string, string>>();
function getSharedAgentNameMap(agents: readonly { id: string; name: string }[]): Map<string, string> {
  let cached = agentNameMapCache.get(agents);
  if (!cached) {
    cached = new Map(agents.map((a) => [a.id, a.name]));
    agentNameMapCache.set(agents, cached);
  }
  return cached;
}

// Stable empty array reference so the artifact selector returns the same
// value across renders when there are no artifacts for this thread —
// keeps React.memo on MessageItem effective.
const EMPTY_ARTIFACTS: import('@/stores/artifactStore').Artifact[] = [];

interface Props {
  messageId: string;
  /** Created-at of the next message, or null if this is the last. Used to
   *  decide whether an artifact created between this and the next message
   *  should attach here. Primitive string keeps React.memo effective. */
  nextCreatedAt: string | null;
  /** @deprecated Unused internally; kept optional for legacy callers/tests. */
  isLast?: boolean;
  /** Precomputed flag from ChatView to avoid O(N^2) per-message message-list scans. */
  hasMultipleAssistantVoices?: boolean;
  /** Phrases echoed by assistant replies answering this user message. */
  inkHeard?: readonly InkHeard[] | null;
  /** True for messages before the user's latest turn (wet ink has dried). */
  inkAnswered?: boolean;
  /** Set only on the render where this message arrives live (see useMessageArrivals). */
  arrival?: ArrivalKind | null;
  /** Retry sending a user message whose optimistic delivery failed. */
  onRetryFailed?: (msg: Message) => void;
  /** Start a quoted reply referencing this message. */
  onReply?: (ref: QuotedReplyRef) => void;
  /** Begin editing this user message in the composer. */
  onEdit?: (msg: Message) => void;
  /** Jump to and highlight a quoted original message by id. */
  onJumpToMessage?: (messageId: string) => void;
  /** Regenerate this assistant message from its preceding user prompt. */
  onRegenerate?: (messageId: string) => void;
  /** Whether Regenerate should be offered on this assistant reply. */
  canRegenerate?: boolean;
  /** Highlighted as the active in-chat Find match. */
  findActive?: boolean;
}

/**
 * Memoized per-message renderer for the regular "text + thinking + council
 * panel + attachments + inline artifacts" branch.
 *
 * Subscribes to its own message via a narrow `messages.find(id)` selector,
 * so when only the streaming buffer in the parent updates, this component's
 * Zustand subscription is a no-op and React.memo blocks the re-render.
 *
 * Special branches (permission_request, agent_error, subagent_report) stay
 * in the parent — they're rare and don't need memoization.
 */
function MessageItemImpl({
  messageId,
  nextCreatedAt,
  hasMultipleAssistantVoices: hasMultipleAssistantVoicesProp,
  inkHeard,
  inkAnswered,
  arrival,
  onRetryFailed,
  onReply,
  onEdit,
  onJumpToMessage,
  onRegenerate,
  canRegenerate = false,
  findActive = false,
}: Props) {
  const msg = useThreadStore((s) => s.messagesById?.[messageId] ?? s.messages.find((m) => m.id === messageId));
  const toggleMessageTapback = useThreadStore((s) => s.toggleMessageTapback);
  const selfUserId = useAuthStore((s) => s.user?.id ?? 'local-user');
  const showThinking = useSettingsStore((s) => s.show_thinking);
  const showTimestamps = useSettingsStore((s) => s.show_timestamps);
  const agents = useAgentSettingsStore((s) => s.agents);
  const currentThreadId = useThreadStore((s) => s.currentThreadId);
  // Select only primitive thread fields so `loadThreads()` object refreshes never
  // force all 80+ mounted MessageItem rows to re-render.
  const threadRuntimeModeRaw = useThreadStore((s) => {
    if (!s.currentThreadId) return null;
    const t = s.threadsById?.[s.currentThreadId] ?? s.threads.find((x) => x.id === s.currentThreadId);
    return t?.runtime_mode ?? null;
  });
  const threadSelectedModel = useThreadStore((s) => {
    if (!s.currentThreadId) return null;
    const t = s.threadsById?.[s.currentThreadId] ?? s.threads.find((x) => x.id === s.currentThreadId);
    return t?.selected_model ?? null;
  });
  const threadHasMultipleParticipants = useThreadStore((s) => {
    if (!s.currentThreadId) return false;
    const t = s.threadsById?.[s.currentThreadId] ?? s.threads.find((x) => x.id === s.currentThreadId);
    const ids = t?.participating_agent_ids;
    if (!ids || ids.length <= 1) return false;
    const seen = new Set<string>();
    for (const id of ids) {
      if (id) {
        seen.add(id);
        if (seen.size > 1) return true;
      }
    }
    return false;
  });
  const computedMultipleVoices = useThreadStore((s) => {
    if (hasMultipleAssistantVoicesProp !== undefined) return false;
    const seen = new Set<string>();
    for (const m of s.messages) {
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
  });
  const hasMultipleAssistantVoices = hasMultipleAssistantVoicesProp ?? computedMultipleVoices;
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const livingInkMode = useThemeStore((s) => s.livingInkMode);
  const openDrawer = useDrawerStore((s) => s.open);
  const closeDrawer = useDrawerStore((s) => s.close);
  const isTraceOpen = useDrawerStore(
    (s) => s.active === 'continuity-trace' && s.payload?.messageId === messageId,
  );
  const threadArtifacts = useArtifactStore(
    (s) => (currentThreadId ? s.byThread[currentThreadId] ?? EMPTY_ARTIFACTS : EMPTY_ARTIFACTS),
  );

  const [copied, setCopied] = useState(false);
  const [replayable, setReplayable] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const mountedFreshness = useMemo(() => {
    if (!msg?.created_at) return false;
    const parsed = Date.parse(msg.created_at);
    return Number.isFinite(parsed) && Date.now() - parsed < 90_000;
  }, [msg?.created_at]);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  const original = msg?.content ?? '';
  const reading = msg?.role === 'user' ? splitReading(original) : undefined;
  const msgContent = reading?.text ?? original;
  const msgRole = msg?.role;
  const mayHaveInk =
    msgRole === 'assistant' &&
    (msgContent.includes('(ink:') || msgContent.includes('(color:'));

  // Child <RichBody> attaches Living Ink before this parent effect fires, so
  // `canReplayLivingInk(messageId)` reflects mounted pigment/gesture nodes.
  useEffect(() => {
    if (!mayHaveInk || livingInkMode !== 'full') {
      setReplayable(false);
      return undefined;
    }
    const sync = () => setReplayable(canReplayLivingInk(messageId));
    sync();
    const queries = [
      '(prefers-reduced-motion: reduce)',
      '(forced-colors: active)',
    ].flatMap((q) => {
      const mql = globalThis.matchMedia?.(q);
      return mql ? [mql] : [];
    });
    for (const mql of queries) mql.addEventListener('change', sync);
    return () => {
      for (const mql of queries) mql.removeEventListener('change', sync);
    };
  }, [mayHaveInk, livingInkMode, messageId, msgContent]);

  const markCopied = useCallback(() => {
    setCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1500);
  }, []);

  const handleCopy = useCallback(() => {
    const plain = plainExpressionText(msgContent);
    const fallbackCopy = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = plain;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        ta.style.pointerEvents = 'none';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        // Clipboard access may be blocked in restricted browser contexts.
      }
      markCopied();
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(plain).then(markCopied).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  }, [msgContent, markCopied]);

  const agentNameById = getSharedAgentNameMap(agents);

  const handleEditMediaItem = useCallback((item: MediaLightboxItem, prompt: string) => {
    if (!item.storagePath) return;
    const text = `Edit the previous image (source storage_path: ${item.storagePath}): ${prompt}`;
    try {
      window.dispatchEvent(new CustomEvent('luca:prefill-composer', { detail: { text, autoSend: true } }));
    } catch { /* no-op */ }
  }, []);

  const [tapbackOpen, setTapbackOpen] = useState(false);
  const toggleTapbackOpen = useCallback(() => setTapbackOpen((v) => !v), []);
  const closeTapback = useCallback(() => setTapbackOpen(false), []);

  const tapbacks = useMemo(
    () => (msg ? resolveMessageTapbacks(msg.id, msg.metadata ?? null) : []),
    [msg],
  );
  const tapbackSummaries = useMemo(
    () => summarizeTapbacks(tapbacks, selfUserId),
    [tapbacks, selfUserId],
  );
  const selfTapbackKinds = useMemo(
    () => getSelfTapbackKinds(tapbacks, selfUserId),
    [tapbacks, selfUserId],
  );

  const handleTapback = useCallback(
    (kind: TapbackKind) => {
      if (!msg) return;
      void toggleMessageTapback?.(msg.id, kind, selfUserId, 'You');
    },
    [msg, selfUserId, toggleMessageTapback],
  );

  const tapbackGestures = useTapbackGestures({
    enabled: Boolean(msg) && isDesktopShell,
    enableDoubleClick: msg?.role === 'user',
    onOpen: toggleTapbackOpen,
  });

  const msgId = msg?.id;
  const msgCreatedAt = msg?.created_at;
  const attachedArtifacts = useMemo(() => {
    if (!msgId || !msgCreatedAt || threadArtifacts.length === 0) return EMPTY_ARTIFACTS;
    const mT = Date.parse(msgCreatedAt);
    const nextT = nextCreatedAt ? Date.parse(nextCreatedAt) : Number.POSITIVE_INFINITY;
    let matched: typeof threadArtifacts | null = null;
    for (const artifact of threadArtifacts) {
      let include = false;
      if (artifact.source_message_id === msgId) {
        include = true;
      } else if (!artifact.source_message_id) {
        const aT = Date.parse(artifact.created_at);
        if (mT <= aT && aT < nextT) include = true;
      }
      if (include) {
        if (!matched) matched = [];
        matched.push(artifact);
      }
    }
    return matched ?? EMPTY_ARTIFACTS;
  }, [msgId, msgCreatedAt, nextCreatedAt, threadArtifacts]);

  if (!msg) return null;

  const msgMeta = ((msg as { metadata?: Record<string, unknown> | null }).metadata || {});
  const isGuestTurn = msgMeta.guest_turn === true;
  const threadRuntimeMode = normalizeThreadRuntimeMode(threadRuntimeModeRaw, 'agent');
  const isModelMindReply = msg.role === 'assistant' && isModelMindId(msg.agent);
  const isModelReply =
    msg.role === 'assistant'
    && (isModelMindReply || msgMeta.target_kind === 'model' || (threadRuntimeMode === 'classic' && !msg.agent && msgMeta.target_kind !== 'agent'));
  const customModelMindName = isModelMindReply && msg.agent ? agentNameById.get(msg.agent) : undefined;
  const assistantLabel =
    customModelMindName
      || (typeof msgMeta.target_label === 'string' && msgMeta.target_label.trim()
        ? msgMeta.target_label.trim()
        : isModelReply
        ? getChatModelLabel((msg.model as string | null) || threadSelectedModel || null)
        : msg.agent === 'guardian'
          ? 'Observer'
          : getAgentDisplayName(msg.agent, agentNameById));
  const assistantHarness = harnessIdFromRuntimeId(
    (msg.model as string | null) || threadSelectedModel || msg.agent || assistantLabel,
  );
  const showHarnessLogo =
    isDesktopShell && msg.role === 'assistant' && harnessHasLogo(assistantHarness);
  const isMultiAgentChat =
    isGuestTurn
    || threadHasMultipleParticipants
    || hasMultipleAssistantVoices
    || msg.agent === 'guardian'
    || msg.agent === 'observer';
  const omitDesktopAssistantHead =
    isDesktopShell && msg.role === 'assistant' && !isMultiAgentChat;

  const isUserMsg = msg.role === 'user';
  const isSendFailed = isUserMsg && msgMeta.send_failed === true;
  const sendErrorText =
    typeof msgMeta.send_error === 'string' && msgMeta.send_error.trim()
      ? msgMeta.send_error.trim()
      : null;
  const quotedReply = readReplyMetadata(msgMeta);
  const isEdited = typeof msgMeta.edited_at === 'string' && msgMeta.edited_at.length > 0;
  const hasCornerTapback = isDesktopShell && isUserMsg && tapbackSummaries.length > 0;
  const replyAuthorLabel = isUserMsg ? 'You' : assistantLabel;

  const triggerReply = () => {
    if (!onReply) return;
    onReply({
      id: msg.id,
      author: replyAuthorLabel,
      excerpt: makeReplyExcerpt(plainExpressionText(msgContent), {
        attachmentCount: Array.isArray(msg.attachments) ? msg.attachments.length : 0,
      }),
    });
  };

  const omitDesktopUserSidehead = isDesktopShell && isUserMsg;
  const returnToReading = reading && (import.meta.env.DEV || !reading.path.includes('?sample=')) && (
    <Link
      className={omitDesktopUserSidehead ? 'poly-user-action-btn msg-return-reading' : 'ml-2 inline-flex align-middle'}
      state={{ readingThread: msg.thread_id }}
      to={reading.path + (reading.path.includes('?') ? '&' : '?') + 'layout=app&read=1' + reading.hash}
      aria-label="Return to the reading"
      title={'Return to ' + reading.title}
    >
      <BookOpen size={14} strokeWidth={1.7} aria-hidden="true" />
    </Link>
  );

  return (
    <div
      className={`msg-row${isUserMsg ? ' msg-row--user' : ''}`}
      data-message-id={msg.id}
      data-ink-answered={inkAnswered ? '' : undefined}
      data-has-tapback={hasCornerTapback ? 'true' : undefined}
      data-tapback-open={tapbackOpen ? 'true' : undefined}
      data-send-failed={isSendFailed ? 'true' : undefined}
      data-find-active={findActive ? 'true' : undefined}
      ref={arrivalRef(arrival)}
    >
      {omitDesktopUserSidehead ? (
        <span className="sr-only">You</span>
      ) : !omitDesktopAssistantHead ? (
        <div className="msg-sidehead">
          {showTimestamps && (
            <div className="msg-time">
              {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
              {isEdited ? <span className="poly-msg-edited"> · edited</span> : null}
            </div>
          )}
          {!showTimestamps && isEdited ? (
            <span className="poly-msg-edited">edited</span>
          ) : null}
          <div className={`msg-author${isUserMsg ? ' user' : ''}`} style={!isUserMsg ? { display: 'inline-flex', alignItems: 'center', gap: 6 } : undefined}>
            {isUserMsg ? <>You{returnToReading}</> : (
              <>
                <span>{assistantLabel}</span>
                {showHarnessLogo ? (
                  <HarnessLogo
                    harness={assistantHarness}
                    size={12}
                    className="luca-message-runtime"
                  />
                ) : null}
                {!isModelReply ? (
                  <AgentFace id={msg.agent || 'luca'} name={assistantLabel} size={14} variant="inline" />
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}

      <div className="msg-body" {...tapbackGestures}>
        {isDesktopShell && isUserMsg ? (
          <TapbackPicker
            open={tapbackOpen}
            align="right"
            selectedKinds={selfTapbackKinds}
            onSelect={handleTapback}
            onClose={closeTapback}
          />
        ) : null}
        {hasCornerTapback ? (
          <TapbackBadges
            summaries={tapbackSummaries}
            placement="corner"
            align="right"
            onToggleKind={handleTapback}
          />
        ) : null}
        {msg.thinking_content && showThinking && !isMultiModelThinking(msg.thinking_content) && (
          <ReasoningBlock content={msg.thinking_content} state="complete" />
        )}

        {quotedReply ? (
          <MessageReplyQuote
            reply={quotedReply}
            align={isUserMsg ? 'right' : 'left'}
            onJump={onJumpToMessage}
          />
        ) : null}

        <RichBody
          source={msgContent}
          messageId={msg.id}
          inkHeard={msg.role === 'user' ? inkHeard : undefined}
          freshFade={
            msg.role === 'assistant' &&
            !inkAnswered &&
            (Boolean(arrival) || mountedFreshness)
          }
          suppressArtifactFences
        />

        {(() => {
          const md = (msg as any).metadata;
          if (md && md.kind === 'council_v2'
              && ((Array.isArray(md.proposers) && md.proposers.length > 0)
                  || (Array.isArray(md.crosstalk) && md.crosstalk.length > 0))) {
            return <CouncilPanel trace={md} />;
          }
          if (md && md.kind === 'council' && Array.isArray(md.variants) && md.variants.length > 0) {
            return <CouncilPanel trace={md} />;
          }
          if ((msg as any).variants && (msg as any).variants.length > 0) {
            return <CouncilPanel trace={{ variants: (msg as any).variants }} />;
          }
          if (msg.thinking_content && isMultiModelThinking(msg.thinking_content)) {
            return <CouncilPanel trace={{ variants: parseMultiModelVariants(msg.thinking_content) }} />;
          }
          return null;
        })()}

        {Array.isArray(msg.attachments) && msg.attachments.length > 0 && (
          <div className="msg-attachments">
            {isDesktopShell
              ? (() => {
                  type AttachmentEntry = NonNullable<typeof msg.attachments>[number];
                  type AttachmentRun =
                    | { kind: 'gallery'; key: string; items: MediaLightboxItem[] }
                    | { kind: 'single'; key: string; att: AttachmentEntry; idx: number };

                  const toVisualItem = (att: AttachmentEntry, idx: number): MediaLightboxItem | null => {
                    const meta = (att.meta || {}) as Record<string, unknown>;
                    if (att.descriptor) {
                      const d = att.descriptor;
                      if ((d.kind === 'image' || d.kind === 'video') && d.preview?.url) {
                        const rawDuration = d.metadata?.duration ?? d.metadata?.durationSeconds ?? d.metadata?.duration_seconds;
                        const summaryText = d.derivatives?.find((item) => item.kind === 'summary')?.text || undefined;
                        const transcriptText = d.derivatives?.find((item) => item.kind === 'transcript')?.text || undefined;
                        return {
                          id: d.id,
                          attachmentId: d.id,
                          expiresAt: d.preview.expiresAt,
                          kind: d.kind,
                          src: d.preview.url,
                          poster: d.preview.thumbnailUrl,
                          alt: d.name,
                          title: d.name,
                          filename: d.name,
                          sizeBytes: d.sizeBytes,
                          mimeType: d.mimeType,
                          createdAt: msg.created_at,
                          width: typeof d.metadata?.width === 'number' ? d.metadata.width : undefined,
                          height: typeof d.metadata?.height === 'number' ? d.metadata.height : undefined,
                          durationHint: typeof rawDuration === 'number' && rawDuration > 0 ? rawDuration : undefined,
                          storagePath: typeof meta.storage_path === 'string' ? meta.storage_path : undefined,
                          summaryText,
                          transcriptText,
                        };
                      }
                      return null;
                    }
                    if (att.type === 'image' && att.url) {
                      const revisedPrompt = typeof meta.revised_prompt === 'string' ? meta.revised_prompt : undefined;
                      const altText = revisedPrompt || (typeof meta.alt === 'string' ? meta.alt : undefined);
                      const agentId = typeof meta.agent === 'string' ? meta.agent : undefined;
                      return {
                        id: `${msg.id}-att-${idx}`,
                        kind: 'image',
                        src: att.url,
                        alt: altText || '',
                        title:
                          (typeof meta.title === 'string' && meta.title)
                          || (typeof meta.alt === 'string' && meta.alt)
                          || (revisedPrompt ? 'Generated image' : undefined),
                        filename:
                          (typeof meta.filename === 'string' && meta.filename)
                          || (typeof meta.name === 'string' && meta.name)
                          || (typeof meta.alt === 'string' && meta.alt)
                          || undefined,
                        revisedPrompt,
                        agentName: agentId ? getAgentDisplayName(agentId, agentNameById) : undefined,
                        storagePath: typeof meta.storage_path === 'string' ? meta.storage_path : undefined,
                        createdAt: msg.created_at,
                        width: typeof meta.width === 'number' ? meta.width : undefined,
                        height: typeof meta.height === 'number' ? meta.height : undefined,
                        sizeBytes: typeof meta.size === 'number' ? meta.size : undefined,
                        mimeType: typeof meta.mime === 'string' ? meta.mime : undefined,
                      };
                    }
                    return null;
                  };

                  const runs: AttachmentRun[] = [];
                  msg.attachments.forEach((att, idx) => {
                    const visual = toVisualItem(att, idx);
                    if (visual) {
                      const prev = runs[runs.length - 1];
                      if (prev && prev.kind === 'gallery') {
                        prev.items.push(visual);
                      } else {
                        runs.push({ kind: 'gallery', key: `gallery-${visual.id || idx}`, items: [visual] });
                      }
                      return;
                    }
                    runs.push({ kind: 'single', key: att.descriptor?.id || `att-${idx}`, att, idx });
                  });

                  return runs.map((run) => {
                    if (run.kind === 'gallery') {
                      const hasEditable = run.items.some((item) => Boolean(item.storagePath));
                      return (
                        <MediaGalleryGrid
                          key={run.key}
                          items={run.items}
                          onEditItem={hasEditable ? handleEditMediaItem : undefined}
                        />
                      );
                    }
                    const { att, idx } = run;
                    const meta = (att.meta || {}) as any;
                    if (att.descriptor) {
                      return <DurableAttachment key={run.key} initial={att.descriptor} />;
                    }
                    if (att.type === 'image') {
                      if (meta.kind === 'generate_image' || meta.kind === 'edit_image') {
                        return (
                          <ImageCard
                            key={idx}
                            src={att.url}
                            alt={meta.revised_prompt || meta.alt}
                            agent={meta.agent}
                            storagePath={meta.storage_path}
                            revisedPrompt={meta.revised_prompt}
                          />
                        );
                      }
                      return <ImagePreview key={idx} src={att.url} alt={meta.alt} agent={meta.agent} />;
                    }
                    if (att.type === 'code') return <CodePreviewCard key={idx} code={meta.code || ''} lang={meta.lang} label={meta.label} />;
                    return <MessageAttachment key={idx} name={meta.name || 'file'} size={meta.size} mime={meta.mime} url={att.url} />;
                  });
                })()
              : msg.attachments.map((att, idx) => {
                  const meta = (att.meta || {}) as any;
                  if (att.descriptor) {
                    return <DurableAttachment key={att.descriptor.id || idx} initial={att.descriptor} />;
                  }
                  if (att.type === 'image') {
                    if (meta.kind === 'generate_image' || meta.kind === 'edit_image') {
                      return (
                        <ImageCard
                          key={idx}
                          src={att.url}
                          alt={meta.revised_prompt || meta.alt}
                          agent={meta.agent}
                          storagePath={meta.storage_path}
                          revisedPrompt={meta.revised_prompt}
                        />
                      );
                    }
                    return <ImagePreview key={idx} src={att.url} alt={meta.alt} agent={meta.agent} />;
                  }
                  if (att.type === 'code') return <CodePreviewCard key={idx} code={meta.code || ''} lang={meta.lang} label={meta.label} />;
                  return <MessageAttachment key={idx} name={meta.name || 'file'} size={meta.size} mime={meta.mime} url={att.url} />;
                })}
          </div>
        )}

        {(() => {
          const md = (msg as any).metadata;
          const cites: Citation[] | undefined = md?.citations;
          const mailCards: InlineMindMailCard[] | undefined = Array.isArray(md?.mind_mail_cards)
            ? md.mind_mail_cards
            : undefined;
          const commonsCards: InlineCommonsCard[] | undefined = Array.isArray(md?.commons_cards)
            ? md.commons_cards
            : undefined;
          return (
            <>
              {Array.isArray(cites) && cites.length > 0 ? (
                <SearchCitationsCard citations={cites} query={md?.search_query} />
              ) : null}
              {mailCards && mailCards.length > 0 ? (
                <Suspense fallback={null}>
                  <LazyInlineMindMailCards cards={mailCards} />
                </Suspense>
              ) : null}
              {commonsCards && commonsCards.length > 0 ? (
                <Suspense fallback={null}>
                  <LazyInlineCommonsCards cards={commonsCards} />
                </Suspense>
              ) : null}
            </>
          );
        })()}

        {attachedArtifacts.map((artifact) => (
          <ArtifactChip key={artifact.id} artifact={artifact} />
        ))}

        {isDesktopShell && msg.role === 'assistant' && tapbackSummaries.length > 0 && (
          <TapbackBadges
            summaries={tapbackSummaries}
            placement="inline"
            align="left"
            onToggleKind={handleTapback}
          />
        )}

        {msg.role === 'assistant' && (
          <div className="msg-actions" data-active={tapbackOpen ? 'true' : undefined}>
            {isDesktopShell ? (
              <TapbackPicker
                open={tapbackOpen}
                align="left"
                selectedKinds={selfTapbackKinds}
                onSelect={handleTapback}
                onClose={closeTapback}
              />
            ) : null}
            {isDesktopShell ? (
              <TooltipProvider delayDuration={350}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      className="poly-user-action-btn msg-action-icon-btn"
                      data-active={tapbackOpen ? 'true' : undefined}
                      aria-expanded={tapbackOpen}
                      onClick={toggleTapbackOpen}
                      aria-label="Add tapback reaction"
                    >
                      <SmilePlus size={13} strokeWidth={1.7} aria-hidden="true" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">React</TooltipContent>
                </Tooltip>
                {onReply ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="poly-user-action-btn msg-action-icon-btn"
                        onClick={triggerReply}
                        aria-label="Reply to this message"
                      >
                        <CornerUpLeft size={13} strokeWidth={1.7} aria-hidden="true" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">Reply</TooltipContent>
                  </Tooltip>
                ) : null}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      className="poly-user-action-btn msg-action-icon-btn"
                      data-confirmed={copied ? 'true' : undefined}
                      onClick={handleCopy}
                      aria-label={copied ? 'Copied message' : 'Copy message'}
                    >
                      <span className="poly-confirm-icon" key={copied ? 'check' : 'copy'}>
                        {copied ? (
                          <Check size={13} strokeWidth={1.8} aria-hidden="true" />
                        ) : (
                          <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
                        )}
                      </span>
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{copied ? 'Copied' : 'Copy'}</TooltipContent>
                </Tooltip>
                {canRegenerate && onRegenerate ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="poly-user-action-btn msg-action-icon-btn"
                        onClick={() => onRegenerate(msg.id)}
                        aria-label="Regenerate response"
                      >
                        <RotateCw size={13} strokeWidth={1.7} aria-hidden="true" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">Regenerate</TooltipContent>
                  </Tooltip>
                ) : null}
                {replayable ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="poly-user-action-btn msg-action-icon-btn"
                        onClick={() => replayLivingInk(msg.id)}
                        aria-label="Replay living ink for this response"
                      >
                        <RotateCcw size={13} strokeWidth={1.7} aria-hidden="true" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">Replay ink</TooltipContent>
                  </Tooltip>
                ) : null}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      className="poly-user-action-btn msg-action-icon-btn"
                      data-active={isTraceOpen ? 'true' : undefined}
                      aria-pressed={isTraceOpen}
                      onClick={() => {
                        if (isTraceOpen) {
                          closeDrawer();
                          return;
                        }
                        openDrawer('continuity-trace', { messageId: msg.id, threadId: msg.thread_id });
                      }}
                      aria-label={isTraceOpen ? 'Close Continuity Trace for this response' : 'Open Continuity Trace for this response'}
                    >
                      <Activity size={13} strokeWidth={1.7} aria-hidden="true" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{isTraceOpen ? 'Close trace' : 'Continuity trace'}</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            ) : (
              <>
                {onReply ? (
                  <button
                    type="button"
                    className="msg-trace-button"
                    onClick={triggerReply}
                    title="Reply to this message"
                    aria-label="Reply to this message"
                  >
                    <CornerUpLeft size={12} strokeWidth={1.7} aria-hidden="true" />
                    <span>Reply</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  className="msg-trace-button"
                  data-confirmed={copied ? 'true' : undefined}
                  onClick={handleCopy}
                  title={copied ? 'Copied plain text' : 'Copy message'}
                  aria-label={copied ? 'Copied message' : 'Copy message'}
                >
                  <span className="poly-confirm-icon" key={copied ? 'check' : 'copy'}>
                    {copied ? (
                      <Check size={12} strokeWidth={1.7} aria-hidden="true" />
                    ) : (
                      <Copy size={12} strokeWidth={1.7} aria-hidden="true" />
                    )}
                  </span>
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                {canRegenerate && onRegenerate ? (
                  <button
                    type="button"
                    className="msg-trace-button"
                    onClick={() => onRegenerate(msg.id)}
                    title="Regenerate response"
                    aria-label="Regenerate response"
                  >
                    <RotateCw size={12} strokeWidth={1.7} aria-hidden="true" />
                    <span>Regenerate</span>
                  </button>
                ) : null}
                {replayable ? (
                  <button
                    type="button"
                    className="msg-trace-button"
                    onClick={() => replayLivingInk(msg.id)}
                    title="Replay ink"
                    aria-label="Replay living ink for this response"
                  >
                    <RotateCcw size={12} strokeWidth={1.7} aria-hidden="true" />
                    <span>Replay ink</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  className="msg-trace-button"
                  onClick={() => {
                    openDrawer('continuity-trace', { messageId: msg.id, threadId: msg.thread_id });
                  }}
                  title="Open Continuity Trace"
                  aria-label="Open Continuity Trace for this response"
                >
                  <Activity size={12} strokeWidth={1.7} aria-hidden="true" />
                  <span>Trace</span>
                </button>
              </>
            )}
            {omitDesktopAssistantHead && showHarnessLogo ? (
              <HarnessLogo
                harness={assistantHarness}
                size={11}
                className="luca-message-runtime"
              />
            ) : null}
            <span className="sr-only" role="status" aria-live="polite">
              {copied ? 'Copied to clipboard' : ''}
            </span>
          </div>
        )}
      </div>

      {isSendFailed ? (
        <div className="msg-send-failed" role="alert">
          <AlertCircle size={12} strokeWidth={1.8} aria-hidden="true" />
          <span className="msg-send-failed__label" title={sendErrorText ?? undefined}>
            Not delivered{sendErrorText && sendErrorText.length <= 64 ? ` · ${sendErrorText}` : ''}
          </span>
          {onRetryFailed ? (
            <button
              type="button"
              className="msg-send-failed__retry"
              onClick={() => onRetryFailed(msg)}
            >
              <RotateCcw size={11} strokeWidth={1.8} aria-hidden="true" />
              <span>Retry</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {omitDesktopUserSidehead ? (
        <div className="msg-user-footer" data-active={tapbackOpen || copied ? 'true' : undefined}>
          {showTimestamps ? (
            <span className="msg-user-footer__time">
              {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
              {isEdited ? <span className="poly-msg-edited"> · edited</span> : null}
            </span>
          ) : isEdited ? (
            <span className="poly-msg-edited">edited</span>
          ) : null}
          {returnToReading}
          <TapbackQuickTrigger
            open={tapbackOpen}
            onToggle={toggleTapbackOpen}
          />
          {onReply ? (
            <button
              type="button"
              className="poly-user-action-btn"
              onClick={triggerReply}
              title="Reply to message"
              aria-label="Reply to message"
            >
              <CornerUpLeft size={13} strokeWidth={1.7} aria-hidden="true" />
            </button>
          ) : null}
          {onEdit ? (
            <button
              type="button"
              className="poly-user-action-btn"
              onClick={() => onEdit(msg)}
              title="Edit message"
              aria-label="Edit message"
            >
              <Pencil size={12.5} strokeWidth={1.7} aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="button"
            className="poly-user-action-btn"
            data-confirmed={copied ? 'true' : undefined}
            onClick={handleCopy}
            title={copied ? 'Copied' : 'Copy message'}
            aria-label={copied ? 'Copied message' : 'Copy message'}
          >
            <span className="poly-confirm-icon" key={copied ? 'check' : 'copy'}>
              {copied ? (
                <Check size={13} strokeWidth={1.8} aria-hidden="true" />
              ) : (
                <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
              )}
            </span>
          </button>
          <span className="sr-only" role="status" aria-live="polite">
            {copied ? 'Copied to clipboard' : ''}
          </span>
        </div>
      ) : null}
    </div>
  );
}

// `arrival` is read once, when the row mounts, so it is left out on purpose:
// the render after an arrival clears it without re-rendering the row.
const MessageItem = React.memo(
  MessageItemImpl,
  (prev, next) =>
    prev.messageId === next.messageId &&
    prev.nextCreatedAt === next.nextCreatedAt &&
    prev.hasMultipleAssistantVoices === next.hasMultipleAssistantVoices &&
    prev.inkAnswered === next.inkAnswered &&
    prev.onRetryFailed === next.onRetryFailed &&
    prev.onReply === next.onReply &&
    prev.onEdit === next.onEdit &&
    prev.onJumpToMessage === next.onJumpToMessage &&
    prev.onRegenerate === next.onRegenerate &&
    prev.canRegenerate === next.canRegenerate &&
    prev.findActive === next.findActive &&
    inkHeardEqual(prev.inkHeard ?? undefined, next.inkHeard ?? undefined),
);
export default MessageItem;

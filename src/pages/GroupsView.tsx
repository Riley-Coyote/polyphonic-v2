import { Fragment, forwardRef, lazy, memo, Suspense, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ComponentPropsWithoutRef, type ReactNode, type RefObject } from 'react';
import '@/styles/rich-inline-media.css';
import '@/styles/workspace-features.css';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { arrivalRef, useGroupMessageArrivals, type ArrivalKind } from '@/hooks/useMessageArrival';
import { useSlidingMark } from '@/hooks/useSlidingMark';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUp,
  AtSign,
  Bell,
  BellOff,
  Brain,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  Copy,
  CornerUpLeft,
  Cpu,
  FileUp,
  ImagePlus,
  Link as LinkIcon,
  Lock,
  LogOut,
  MessageSquarePlus,
  MessagesSquare,
  MoreHorizontal,
  Paperclip,
  PanelRightOpen,
  Pause,
  Pencil,
  Plus,
  Repeat2,
  RotateCcw,
  Send,
  Shield,
  SmilePlus,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import '@/styles/shell-groups.css';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { useGroupRoomStore, type GroupRoomState, type GroupRoundtableState } from '@/stores/groupRoomStore';
import { useShellStore } from '@/stores/shellStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import type { Attachment } from '@/stores/attachmentStore';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  clearConversationDraft,
  groupDraftKey,
  readConversationDraft,
  writeConversationDraft,
} from '@/lib/draftStore';
import RichBody from '@/components/rich/RichBody';
import { MediaGalleryGrid } from '@/components/messages/MediaGalleryGrid';
import type { MediaLightboxItem } from '@/components/messages/MediaLightbox';
import { ComposerEditStrip, ComposerReplyStrip, MessageReplyQuote } from '@/components/messages/QuotedReplyBanner';
import { ConversationFindBar } from '@/components/messages/ConversationFindBar';
import {
  makeReplyExcerpt,
  readLocalReplyLink,
  readReplyMetadata,
  scrollToAndHighlightMessage,
  type QuotedReplyRef,
} from '@/lib/quotedReplies';
import { groupScrollKey, readConversationScroll, saveConversationScroll } from '@/lib/scrollMemory';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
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
  type ComposerAttachedToken,
  type ComposerMentionAgent,
  type ComposerSkillItem,
  type ComposerSlashCommand,
} from '@/lib/composerTokens';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import AttachmentChip from '@/components/attachments/AttachmentChip';
import AttachmentDropOverlay from '@/components/attachments/AttachmentDropOverlay';
import DurableAttachment from '@/components/attachments/DurableAttachment';
import { openLegacyGroupAttachment } from '@/lib/groupAttachmentLinks';
import AttachmentSourceControl from '@/components/attachments/AttachmentSourceControl';
import { cancelChatAttachment, retryChatAttachment, uploadChatAttachment } from '@/lib/attachmentApi';
import { CHAT_ATTACHMENT_ACCEPT, MAX_CHAT_ATTACHMENTS, MAX_CHAT_ATTACHMENT_BYTES } from '@/lib/chatAttachments';
import { isCanonicalAttachment, type AttachmentDescriptor, type AttachmentStatus } from '@/types/attachments';
import {
  extractGroupModelId,
  groupAgentDisplayLabel,
  groupAgentMentionKey,
  groupMemberDisplayName,
  groupParticipantDisplayLabel,
  isGroupModelAgentId,
  makeGroupModelAgentId,
  normalizeGroupReplyMode,
  resolveEffectiveReplyMode,
  shouldShowGroupJobUnderMessage,
  type EffectiveGroupReplyMode,
  type GroupAgentJob,
  type GroupMemoryCandidate,
  type GroupMessage,
  type GroupReplyMode,
  type GroupRoomAgent,
  type GroupRoomMember,
} from '@/lib/groupRooms';
import { AgentOrb } from '@/components/shell/AgentOrb';
import { CHAT_MODEL_OPTIONS, getChatModelLabel } from '@/lib/chatRuntime';
import {
  getSelfTapbackKinds,
  resolveMessageTapbacks,
  summarizeTapbacks,
  type TapbackKind,
} from '@/lib/tapbacks';
import {
  TapbackBadges,
  TapbackPicker,
  useTapbackGestures,
} from '@/components/messages/TapbackControls';

const CirclePresetPicker = lazy(() => import('@/features/circles/CirclePresetPicker'));
const CirclePanels = lazy(() => import('@/features/circles/CirclePanels'));

type RightPanel = 'members' | 'agents' | 'cast' | 'sessions' | 'board' | 'memory' | 'settings';
type PrimaryPanelTab = 'agents' | 'members' | 'memory' | 'studio' | 'settings';
type StudioSubTab = 'cast' | 'sessions' | 'board';

const PRIMARY_PANEL_TABS: ReadonlyArray<{ id: PrimaryPanelTab; label: string }> = [
  { id: 'agents', label: 'Minds' },
  { id: 'members', label: 'Members' },
  { id: 'memory', label: 'Memory' },
  { id: 'studio', label: 'Studio' },
  { id: 'settings', label: 'Settings' },
];

const STUDIO_SUB_TABS: ReadonlyArray<{ id: StudioSubTab; label: string }> = [
  { id: 'cast', label: 'Roles' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'board', label: 'Board' },
];

const REPLY_MODE_OPTIONS: ReadonlyArray<{
  value: GroupReplyMode;
  label: string;
  description: string;
}> = [
  {
    value: 'auto',
    label: 'Auto',
    description: 'Adapts automatically to solo or multi-person rooms',
  },
  {
    value: 'natural',
    label: 'Natural',
    description: 'Minds reply when it makes sense',
  },
  {
    value: 'roundtable',
    label: 'Roundtable',
    description: 'Minds respond and trade bounded turns',
  },
  {
    value: 'mentions',
    label: 'Mentions',
    description: 'Only minds you @mention reply',
  },
];

function ActionTooltip({
  label,
  hint,
  side = 'top',
  sideOffset = 6,
  children,
}: {
  label: string;
  hint?: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  sideOffset?: number;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} sideOffset={sideOffset} className="groups-tooltip">
        <span>{label}</span>
        {hint ? <span className="groups-tooltip__hint">{hint}</span> : null}
      </TooltipContent>
    </Tooltip>
  );
}

const MenuTooltip = forwardRef<
  HTMLButtonElement,
  {
    label: string;
    suppressed: boolean;
    side?: 'top' | 'bottom' | 'left' | 'right';
    sideOffset?: number;
    children: ReactNode;
  } & Omit<ComponentPropsWithoutRef<typeof TooltipTrigger>, 'children'>
>(function MenuTooltip({ label, suppressed, side = 'top', sideOffset = 6, children, onPointerEnter, ...triggerProps }, ref) {
  const [open, setOpen] = useState(false);
  const prevSuppressedRef = useRef(suppressed);
  const blockUntilRef = useRef(0);

  useLayoutEffect(() => {
    if (suppressed) {
      setOpen(false);
    } else if (prevSuppressedRef.current) {
      // Radix DropdownMenu restores focus to its trigger on close; ignore that
      // programmatic focus-open briefly so dismissing a menu never ghost-pops
      // the tooltip back open while the pointer has moved away.
      setOpen(false);
      blockUntilRef.current = Date.now() + 220;
    }
    prevSuppressedRef.current = suppressed;
  }, [suppressed]);

  return (
    <Tooltip
      open={suppressed ? false : open}
      onOpenChange={(next) => {
        if (suppressed) {
          setOpen(false);
          return;
        }
        if (next && (prevSuppressedRef.current || Date.now() < blockUntilRef.current)) {
          return;
        }
        setOpen(next);
      }}
    >
      <TooltipTrigger
        asChild
        ref={ref}
        {...triggerProps}
        onPointerEnter={(event) => {
          blockUntilRef.current = 0;
          onPointerEnter?.(event);
        }}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side={side} sideOffset={sideOffset} className="groups-tooltip">
        <span>{label}</span>
      </TooltipContent>
    </Tooltip>
  );
});

const QUICK_ROOM_MODELS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'anthropic/claude-opus-5.5', label: 'Claude Opus 5.5' },
  { id: 'openai/gpt-6.3-astra', label: 'GPT-6.3 Astra' },
  { id: 'google/gemini-4-neon', label: 'Gemini 4 Neon' },
  { id: 'x-ai/grok-4.7', label: 'Grok 4.7' },
  { id: 'moonshotai/kimi-k3.1-pro', label: 'Kimi K3.1 Pro' },
  { id: 'deepseek/deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
  { id: 'qwen/qwen4-max', label: 'Qwen4 Max' },
];

const BUILT_IN_GROUP_COMPANIONS: ReadonlyArray<{ id: string; name: string }> = [
  { id: 'luca', name: 'Luca' },
  { id: 'anima', name: 'Anima' },
  { id: 'vektor', name: 'Vektor' },
];

const QUICK_CREATE_SEATS: ReadonlyArray<{ id: string; kind: 'model' | 'agent'; label: string }> = [
  { id: 'anthropic/claude-opus-5.5', kind: 'model', label: 'Claude Opus 5.5' },
  { id: 'openai/gpt-6.3-astra', kind: 'model', label: 'GPT-6.3 Astra' },
  { id: 'google/gemini-4-neon', kind: 'model', label: 'Gemini 4 Neon' },
  { id: 'x-ai/grok-4.7', kind: 'model', label: 'Grok 4.7' },
  { id: 'luca', kind: 'agent', label: 'Luca' },
  { id: 'anima', kind: 'agent', label: 'Anima' },
];

const GROUP_SLASH_COMMANDS: readonly ComposerSlashCommand[] = [
  {
    id: 'roundtable',
    command: '/roundtable',
    label: '/roundtable',
    description: 'Toggle bounded model-to-model turns',
    icon: 'split',
    mode: 'action',
    aliases: ['loop', 'models', 'discuss'],
  },
  ...BUILT_IN_SLASH_COMMANDS
    .filter((cmd) => cmd.id === 'details' || cmd.id === 'clear')
    .map((cmd) => (
      cmd.id === 'details'
        ? { ...cmd, description: 'Toggle room panel', shortcut: undefined }
        : cmd
    )),
];

const EMPTY_SKILLS: readonly ComposerSkillItem[] = [];
const EMPTY_MEMBERS: GroupRoomMember[] = [];
const EMPTY_AGENTS: GroupRoomAgent[] = [];
const EMPTY_MESSAGES: GroupMessage[] = [];
const EMPTY_JOBS: GroupAgentJob[] = [];
const EMPTY_MEMORY: GroupMemoryCandidate[] = [];
const EMPTY_RECORD_MEMBERS: Record<string, GroupRoomMember[]> = {};
const EMPTY_RECORD_AGENTS: Record<string, GroupRoomAgent[]> = {};
const EMPTY_RECORD_MESSAGES: Record<string, GroupMessage[]> = {};
const DEFAULT_ROUNDTABLE: GroupRoundtableState = {
  enabled: false,
  running: false,
  paused: false,
  maxTurns: 3,
  currentTurn: 0,
};

/**
 * Narrow Zustand selector wrapper that stays compatible with unit tests
 * mocking `useGroupRoomStore: vi.fn(() => mockStore)` without forwarding the selector.
 */
function useGroupRoomSelector<T>(selector: (state: GroupRoomState) => T): T {
  const selected = useGroupRoomStore(selector);
  if (
    selected
    && typeof selected === 'object'
    && 'loadRooms' in (selected as Record<string, unknown>)
    && 'messagesByRoom' in (selected as Record<string, unknown>)
  ) {
    return selector(selected as unknown as GroupRoomState);
  }
  return selected;
}

function escapeRegExpForMention(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function composerContainsTokenMention(text: string, token: ComposerAttachedToken): boolean {
  const candidates = [token.value, token.label].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  return candidates.some((candidate) => {
    const re = new RegExp(`(^|[\\s(\\[{])@${escapeRegExpForMention(candidate.trim())}(?=$|[\\s,?!;:)\\]]|\\.(?!\\d))`, 'i');
    return re.test(text);
  });
}

function formatGroupDayKey(iso?: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatGroupDayLabel(iso?: string | null): string {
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

function formatFullDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function capitalizeLabel(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function getGroupMessageReactKey(message: GroupMessage): string {
  const cid = message.metadata?.client_message_id;
  return typeof cid === 'string' && cid.trim() ? `client:${cid.trim()}` : message.id;
}

function toChipAttachment(item: GroupPendingAttachment): Attachment {
  return {
    id: item.localId,
    name: item.file.name,
    size: item.file.size,
    mime: item.file.type || item.descriptor?.mimeType || 'application/octet-stream',
    status: item.status,
    file: item.file,
    url: item.descriptor?.preview?.url ?? undefined,
    error: item.error,
    progress: item.progress,
    descriptor: item.descriptor,
  };
}

interface GroupPendingAttachment {
  localId: string;
  file: File;
  status: AttachmentStatus | 'pending';
  progress: number;
  descriptor?: AttachmentDescriptor;
  error?: string;
  controller?: AbortController;
}

interface GroupComposerHandle {
  insertMention: (mentionText: string) => void;
  addFiles: (files: File[]) => void;
  setReply: (ref: QuotedReplyRef | null) => void;
  startEdit: (target: GroupMessage) => void;
  focus: () => void;
  hasOpenFlow: () => boolean;
}

export default function GroupsView() {
  const { roomId } = useParams();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const agents = useAgentSettingsStore((s) => s.agents);
  const loadAgents = useAgentSettingsStore((s) => s.load);

  const isDesktopShell = useShellVersionStore((s) => s.version !== 'classic');
  const isMobile = useIsMobile();

  // Narrow, roomId-scoped store selectors so updates in other rooms never re-render this view.
  const rooms = useGroupRoomSelector((s) => s.rooms);
  const members = useGroupRoomSelector((s) => (roomId ? (s.membersByRoom[roomId] ?? EMPTY_MEMBERS) : EMPTY_MEMBERS));
  const roomAgents = useGroupRoomSelector((s) => (roomId ? (s.agentsByRoom[roomId] ?? EMPTY_AGENTS) : EMPTY_AGENTS));
  const messages = useGroupRoomSelector((s) => (roomId ? (s.messagesByRoom[roomId] ?? EMPTY_MESSAGES) : EMPTY_MESSAGES));
  const hasOlderMessages = useGroupRoomSelector((s) => Boolean(roomId && s.hasOlderByRoom?.[roomId]));
  const loadingOlderMessages = useGroupRoomSelector((s) => Boolean(roomId && s.loadingOlderRoomId === roomId));
  const jobs = useGroupRoomSelector((s) => (roomId ? (s.jobsByRoom[roomId] ?? EMPTY_JOBS) : EMPTY_JOBS));
  const memoryCandidates = useGroupRoomSelector((s) => (roomId ? (s.memoryByRoom[roomId] ?? EMPTY_MEMORY) : EMPTY_MEMORY));
  const roundtable = useGroupRoomSelector((s) => (roomId ? (s.roundtableByRoom?.[roomId] ?? DEFAULT_ROUNDTABLE) : DEFAULT_ROUNDTABLE));
  const roomReplyModeOverride = useGroupRoomSelector((s) => (roomId ? s.replyModeByRoom?.[roomId] : undefined));
  const roomInviteUrl = useGroupRoomSelector((s) => (roomId ? (s.inviteUrlByRoom?.[roomId] ?? null) : null));
  const loadingRooms = useGroupRoomSelector((s) => s.loadingRooms);
  const loadingRoomId = useGroupRoomSelector((s) => s.loadingRoomId);
  const creatingRoom = useGroupRoomSelector((s) => s.creatingRoom);
  const error = useGroupRoomSelector((s) => s.error);
  const realtimeDegraded = useGroupRoomSelector((s) => s.realtimeDegraded);

  // Room-list summary maps are only needed on the /groups landing route or Classic sidebar.
  const needsRoomListMaps = !roomId || !isDesktopShell;
  const membersByRoom = useGroupRoomSelector((s) => (needsRoomListMaps ? s.membersByRoom : EMPTY_RECORD_MEMBERS));
  const agentsByRoom = useGroupRoomSelector((s) => (needsRoomListMaps ? s.agentsByRoom : EMPTY_RECORD_AGENTS));
  const messagesByRoom = useGroupRoomSelector((s) => (needsRoomListMaps ? s.messagesByRoom : EMPTY_RECORD_MESSAGES));

  const loadRooms = useGroupRoomSelector((s) => s.loadRooms);
  const loadRoom = useGroupRoomSelector((s) => s.loadRoom);
  const loadOlderMessages = useGroupRoomSelector((s) => s.loadOlderMessages);
  const syncLatestRoomMessages = useGroupRoomSelector((s) => s.syncLatestRoomMessages);
  const subscribeRoom = useGroupRoomSelector((s) => s.subscribeRoom);
  const createRoom = useGroupRoomSelector((s) => s.createRoom);
  const renameRoom = useGroupRoomSelector((s) => s.renameRoom);
  const setReplyMode = useGroupRoomSelector((s) => s.setReplyMode);
  const inviteRoom = useGroupRoomSelector((s) => s.inviteRoom);
  const acceptInvite = useGroupRoomSelector((s) => s.acceptInvite);
  const addAgent = useGroupRoomSelector((s) => s.addAgent);
  const addModel = useGroupRoomSelector((s) => s.addModel);
  const removeAgent = useGroupRoomSelector((s) => s.removeAgent);
  const sendMessage = useGroupRoomSelector((s) => s.sendMessage);
  const retryAgentJob = useGroupRoomSelector((s) => s.retryAgentJob);
  const setRoundtableEnabled = useGroupRoomSelector((s) => s.setRoundtableEnabled);
  const pauseRoundtable = useGroupRoomSelector((s) => s.pauseRoundtable);
  const toggleTapback = useGroupRoomSelector((s) => s.toggleTapback);
  const editMessage = useGroupRoomSelector((s) => s.editMessage);
  const deleteMessage = useGroupRoomSelector((s) => s.deleteMessage);
  const updateMember = useGroupRoomSelector((s) => s.updateMember);
  const createMemoryCandidate = useGroupRoomSelector((s) => s.createMemoryCandidate);
  const reviewMemoryCandidate = useGroupRoomSelector((s) => s.reviewMemoryCandidate);
  const roomUnreadSummary = useGroupRoomSelector((s) => s.roomUnreadSummary);
  const roomUnreadCount = useGroupRoomSelector((s) => s.roomUnreadCount);
  const clearError = useGroupRoomSelector((s) => s.clearError);

  const [newRoomTitle, setNewRoomTitle] = useState('');
  const [starterSeats, setStarterSeats] = useState<string[]>([
    'model:anthropic/claude-opus-5.5',
    'model:openai/gpt-6.3-astra',
  ]);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [modeSwitchSeq, setModeSwitchSeq] = useState(0);
  const [inviteHandle, setInviteHandle] = useState('');
  const [inviteCopied, setInviteCopied] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [selectedModelId, setSelectedModelId] = useState('');
  const [mentionPolicy, setMentionPolicy] = useState<GroupRoomAgent['mention_policy']>('members');
  const [rightPanel, setRightPanel] = useState<RightPanel>('agents');
  const [studioSubTab, setStudioSubTab] = useState<StudioSubTab>('cast');
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [transcriptScrolled, setTranscriptScrolled] = useState(false);
  const [showCirclePresets, setShowCirclePresets] = useState(false);
  const [hasOpenedCirclePresets, setHasOpenedCirclePresets] = useState(false);
  const [pendingDeleteMessage, setPendingDeleteMessage] = useState<{ id: string; excerpt: string } | null>(null);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [deletingMessageIds, setDeletingMessageIds] = useState<Set<string>>(() => new Set());
  const deleteTimersRef = useRef<Map<string, { timer: number; flush: () => void }>>(new Map());
  const isMountedRef = useRef(true);
  const sideTabsMark = useSlidingMark<HTMLDivElement>(':scope > button[role="tab"][aria-selected="true"]');
  const studioSubTabsMark = useSlidingMark<HTMLDivElement>(':scope > button[role="tab"][aria-selected="true"]');
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());
  const [typingHumans, setTypingHumans] = useState<Record<string, { label: string; expiresAt: number }>>({});
  const presenceChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const lastScrollSaveRef = useRef(0);
  const [unreadAnchorId, setUnreadAnchorId] = useState<string | null>(null);
  const unreadAnchorCapturedRoomRef = useRef<string | undefined>(undefined);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findIndex, setFindIndex] = useState(0);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [unseenWhileScrolled, setUnseenWhileScrolled] = useState(0);
  const [atLiveBottom, setAtLiveBottom] = useState(true);
  const [openTapbackMessageId, setOpenTapbackMessageId] = useState<string | null>(null);
  const [openActionsMessageId, setOpenActionsMessageId] = useState<string | null>(null);
  const transcriptRef = useRef<HTMLDivElement | null>(null);
  const composerApiRef = useRef<GroupComposerHandle | null>(null);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const userPinnedRef = useRef(true);
  const lastScrolledRoomRef = useRef<string | undefined>(undefined);
  const liveArrivalRef = useRef<boolean>(false);
  const ownArrivalRef = useRef<boolean>(false);
  const prevJobCountRef = useRef(0);
  const prevRowOffsetTopRef = useRef<Map<string, number>>(new Map());
  const flipRoomRef = useRef<string | undefined>(undefined);
  const flipPrevJobCountRef = useRef(0);
  const dragDepthRef = useRef(0);

  const room = useMemo(() => (roomId ? rooms.find((item) => item.id === roomId) ?? null : null), [roomId, rooms]);
  const selfMember = useMemo(
    () => (user && roomId ? members.find((member) => member.user_id === user.id) ?? null : null),
    [user, roomId, members],
  );
  const isManager = selfMember?.role === 'owner' || selfMember?.role === 'admin';
  const getRoomUnread = useCallback((targetRoomId: string) => {
    if (!user) return 0;
    if (typeof roomUnreadSummary === 'function') {
      return roomUnreadSummary(targetRoomId, user.id).unreadCount;
    }
    return roomUnreadCount(targetRoomId, user.id);
  }, [roomUnreadCount, roomUnreadSummary, user]);

  const membersByUser = useMemo(() => new Map(members.map((member) => [member.user_id, member])), [members]);
  const agentsByOwnerAndId = useMemo(
    () => new Map(roomAgents.map((agent) => [`${agent.owner_user_id}:${agent.agent_id}`, agent])),
    [roomAgents],
  );

  useEffect(() => {
    if (!user) return;
    void loadRooms(user.id);
    void loadAgents(user.id);
  }, [user?.id, loadRooms, loadAgents]);

  useEffect(() => {
    if (!user) return;
    const token = searchParams.get('invite');
    if (!token) return;
    let cancelled = false;
    void acceptInvite(token).then((acceptedRoomId) => {
      if (cancelled) return;
      setSearchParams({});
      if (acceptedRoomId) navigate(`/groups/${acceptedRoomId}`, { replace: true });
    });
    return () => { cancelled = true; };
  }, [user?.id, searchParams, acceptInvite, navigate, setSearchParams]);

  useEffect(() => {
    if (!roomId) return;
    void loadRoom(roomId);
    const unsubscribe = subscribeRoom(roomId);
    return unsubscribe;
  }, [roomId, loadRoom, subscribeRoom]);

  useEffect(() => {
    setDraggingFiles(false);
    setInviteCopied(false);
    setModeSwitchSeq(0);
    setConfirmLeaveOpen(false);
    deleteTimersRef.current.forEach((entry) => {
      window.clearTimeout(entry.timer);
      entry.flush();
    });
    deleteTimersRef.current.clear();
    setDeletingMessageIds(new Set());
    setUnseenWhileScrolled(0);
    setAtLiveBottom(true);
    setTranscriptScrolled(false);
    setPendingDeleteMessage(null);
    setOpenTapbackMessageId(null);
    setOpenActionsMessageId(null);
    setUnreadAnchorId(null);
    unreadAnchorCapturedRoomRef.current = undefined;
    setTypingHumans({});
    setFindOpen(false);
    setFindQuery('');
    setFindIndex(0);
    dragDepthRef.current = 0;
  }, [roomId]);

  useEffect(() => {
    isMountedRef.current = true;
    const deleteTimers = deleteTimersRef.current;
    return () => {
      isMountedRef.current = false;
      deleteTimers.forEach((entry) => {
        window.clearTimeout(entry.timer);
        entry.flush();
      });
      deleteTimers.clear();
    };
  }, []);

  const resetDragState = useCallback(() => {
    dragDepthRef.current = 0;
    setDraggingFiles(false);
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

  useEffect(() => {
    if (!roomId || !user) return;
    const channel = supabase.channel(`group-presence:${roomId}`, {
      config: { presence: { key: user.id } },
    });
    presenceChannelRef.current = channel;
    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        setOnlineUserIds(new Set(Object.keys(state)));
      })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const data = payload as { userId?: string; label?: string; typing?: boolean } | null;
        if (!data?.userId || data.userId === user.id) return;
        const actorId = data.userId;
        if (!data.typing) {
          setTypingHumans((prev) => {
            if (!(actorId in prev)) return prev;
            const next = { ...prev };
            delete next[actorId];
            return next;
          });
          return;
        }
        const label = typeof data.label === 'string' && data.label.trim() ? data.label.trim() : 'Someone';
        setTypingHumans((prev) => ({
          ...prev,
          [actorId]: { label, expiresAt: Date.now() + 3600 },
        }));
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void channel.track({ user_id: user.id, at: new Date().toISOString() });
        }
      });
    return () => {
      if (presenceChannelRef.current === channel) {
        presenceChannelRef.current = null;
      }
      void supabase.removeChannel(channel);
    };
  }, [roomId, user?.id]);

  // Expire stale remote human typing indicators smoothly.
  useEffect(() => {
    const entries = Object.entries(typingHumans);
    if (entries.length === 0) return undefined;
    const nextExpiry = Math.min(...entries.map(([, v]) => v.expiresAt));
    const waitMs = Math.max(200, nextExpiry - Date.now() + 40);
    const timer = window.setTimeout(() => {
      const now = Date.now();
      setTypingHumans((prev) => {
        const next: typeof prev = {};
        let changed = false;
        for (const [k, v] of Object.entries(prev)) {
          if (v.expiresAt > now) next[k] = v;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, waitMs);
    return () => window.clearTimeout(timer);
  }, [typingHumans]);

  const network = useNetworkStatus({
    realtimeDegraded,
    onReconnect: () => {
      if (roomId) void syncLatestRoomMessages?.(roomId);
    },
  });

  // Snapshot the first unread message boundary once per room visit so a calm
  // "New messages" hairline marks where you left off even after mark_read fires.
  useEffect(() => {
    if (!roomId || !selfMember || !user?.id || messages.length === 0) return;
    if (unreadAnchorCapturedRoomRef.current === roomId) return;
    unreadAnchorCapturedRoomRef.current = roomId;
    const lastReadId = selfMember.last_read_message_id;
    if (!lastReadId) return;
    const lastReadIdx = messages.findIndex((m) => m.id === lastReadId);
    if (lastReadIdx < 0) return;
    const firstUnread = messages
      .slice(lastReadIdx + 1)
      .find((m) => m.state === 'visible' && m.role !== 'system' && m.sender_user_id !== user.id);
    if (firstUnread) {
      setUnreadAnchorId(firstUnread.id);
    }
  }, [messages, roomId, selfMember, user?.id]);

  // In-room Find (⌘F / Ctrl+F) + deep-link highlight (`?highlight=<messageId>`).
  const findMatchIds = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!findOpen || !q) return [];
    const ids: string[] = [];
    for (const m of messages) {
      if (m.state === 'visible' && m.content && m.content.toLowerCase().includes(q)) {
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
    scrollToAndHighlightMessage(transcriptRef.current, activeFindMessageId);
  }, [activeFindMessageId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' && roomId && messages.length > 0) {
        e.preventDefault();
        setFindOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [roomId, messages.length]);

  const highlightParam = searchParams.get('highlight');
  useEffect(() => {
    if (!highlightParam || !roomId || messages.length === 0) return;
    if (!messages.some((m) => m.id === highlightParam)) return;
    const raf = requestAnimationFrame(() => {
      const ok = scrollToAndHighlightMessage(transcriptRef.current, highlightParam);
      if (ok) {
        const next = new URLSearchParams(searchParams);
        next.delete('highlight');
        setSearchParams(next, { replace: true });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [highlightParam, messages, roomId, searchParams, setSearchParams]);

  const groupArrivals = useGroupMessageArrivals(messages, {
    roomId,
    selfUserId: user?.id ?? '',
    loading: loadingRoomId === roomId,
  });

  useLayoutEffect(() => {
    liveArrivalRef.current = groupArrivals.size > 0;
    let hasOwn = false;
    for (const kind of groupArrivals.values()) {
      if (kind === 'own') {
        hasOwn = true;
        break;
      }
    }
    ownArrivalRef.current = hasOwn;
  });

  // Smooth GPU FLIP glide for existing rows whenever a new message or live
  // reply pill pushes a short bottom-anchored room upward. Uses offsetTop so
  // tall scrollable rooms rely solely on smooth scroll with zero conflict.
  useLayoutEffect(() => {
    const container = transcriptRef.current;
    if (!container) return;

    const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-group-msg-key]'));
    const nextOffsets = new Map<string, number>();
    for (const row of rows) {
      const key = row.dataset.groupMsgKey;
      if (key) nextOffsets.set(key, row.offsetTop);
    }

    const roomChanged = flipRoomRef.current !== roomId;
    const jobCountChanged = jobs.length !== flipPrevJobCountRef.current;
    const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (!roomChanged && !still && (liveArrivalRef.current || jobCountChanged)) {
      const prevOffsets = prevRowOffsetTopRef.current;
      for (const row of rows) {
        const key = row.dataset.groupMsgKey;
        if (!key || row.hasAttribute('data-arrive')) continue;
        const prevTop = prevOffsets.get(key);
        const nextTop = nextOffsets.get(key);
        if (prevTop === undefined || nextTop === undefined) continue;
        const deltaY = prevTop - nextTop;
        if (Math.abs(deltaY) > 1 && Math.abs(deltaY) < 420 && typeof row.animate === 'function') {
          row.animate(
            [
              { transform: `translate3d(0, ${deltaY}px, 0)` },
              { transform: 'translate3d(0, 0, 0)' },
            ],
            {
              duration: 290,
              easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
            },
          );
        }
      }
    }

    flipRoomRef.current = roomId;
    flipPrevJobCountRef.current = jobs.length;
    prevRowOffsetTopRef.current = nextOffsets;
  }, [roomId, messages, jobs.length]);

  // Track whether the user is near the live bottom edge of the group transcript,
  // coalesced through a single RAF gate and reading messagesRef so the listener
  // never tears down/re-attaches on incoming messages.
  useEffect(() => {
    const node = transcriptRef.current;
    if (!node) return;
    const pinThreshold = 96;
    let trailingTimer: number | null = null;
    let scrollRaf: number | null = null;
    const flushScroll = () => {
      if (!roomId || messagesRef.current.length === 0) return;
      if (lastScrolledRoomRef.current !== roomId) return;
      if (node.scrollHeight <= node.clientHeight) return;
      const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
      saveConversationScroll(groupScrollKey(roomId), { top: node.scrollTop, atBottom: distance < pinThreshold });
    };
    const processScroll = () => {
      scrollRaf = null;
      const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
      const pinned = distance < pinThreshold;
      userPinnedRef.current = pinned;
      setAtLiveBottom(pinned);
      setTranscriptScrolled(node.scrollTop > 8);
      setShowScrollDown(!pinned && messagesRef.current.length > 0);
      if (pinned) setUnseenWhileScrolled(0);
      const now = Date.now();
      if (now - lastScrollSaveRef.current >= 160) {
        lastScrollSaveRef.current = now;
        flushScroll();
      }
      if (trailingTimer !== null) window.clearTimeout(trailingTimer);
      trailingTimer = window.setTimeout(() => {
        trailingTimer = null;
        lastScrollSaveRef.current = Date.now();
        flushScroll();
      }, 140);
    };
    const onScroll = () => {
      if (scrollRaf !== null) return;
      scrollRaf = window.requestAnimationFrame(processScroll);
    };
    node.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', flushScroll);
    return () => {
      if (scrollRaf !== null) window.cancelAnimationFrame(scrollRaf);
      if (trailingTimer !== null) window.clearTimeout(trailingTimer);
      flushScroll();
      node.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', flushScroll);
    };
  }, [roomId]);

  // Smoothly glide on live message/job arrivals; stay instant on room open/switch,
  // restore mid-room scroll memory when returning, and never yank scrolled readers.
  useEffect(() => {
    const node = transcriptRef.current;
    if (!node) return;

    const roomChanged = lastScrolledRoomRef.current !== roomId;
    const jobAdded = jobs.length > prevJobCountRef.current;
    prevJobCountRef.current = jobs.length;

    if (roomChanged) {
      if (messages.length === 0 && loadingRoomId === roomId) return;
      lastScrolledRoomRef.current = roomId;
      const saved = !searchParams.get('highlight') ? readConversationScroll(groupScrollKey(roomId)) : null;
      if (saved && !saved.atBottom && saved.top > 0) {
        userPinnedRef.current = false;
        setAtLiveBottom(false);
        setShowScrollDown(true);
        setUnseenWhileScrolled(0);
        node.scrollTop = saved.top;
        return;
      }
      userPinnedRef.current = true;
      setAtLiveBottom(true);
      setShowScrollDown(false);
      setUnseenWhileScrolled(0);
      if (typeof node.scrollTo === 'function') {
        node.scrollTo({ top: node.scrollHeight, behavior: 'instant' });
      } else {
        node.scrollTop = node.scrollHeight;
      }
      return;
    }

    if (ownArrivalRef.current) {
      userPinnedRef.current = true;
      setAtLiveBottom(true);
      setShowScrollDown(false);
      setUnseenWhileScrolled(0);
    }

    if (!userPinnedRef.current) {
      if (groupArrivals.size > 0 && !ownArrivalRef.current) {
        setUnseenWhileScrolled((count) => count + groupArrivals.size);
        setShowScrollDown(true);
      }
      return;
    }

    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const shouldSmooth = !still && (liveArrivalRef.current || jobAdded);
    const scrollNow = () => {
      if (typeof node.scrollTo === 'function') {
        node.scrollTo({ top: node.scrollHeight, behavior: shouldSmooth ? 'smooth' : 'instant' });
      } else {
        node.scrollTop = node.scrollHeight;
      }
    };

    if (shouldSmooth) {
      const raf = requestAnimationFrame(scrollNow);
      return () => cancelAnimationFrame(raf);
    }
    scrollNow();
  }, [roomId, messages, jobs.length, groupArrivals.size]);

  const scrollTranscriptToBottom = useCallback(() => {
    const node = transcriptRef.current;
    if (!node) return;
    userPinnedRef.current = true;
    setAtLiveBottom(true);
    setShowScrollDown(false);
    setUnseenWhileScrolled(0);
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (typeof node.scrollTo === 'function') {
      node.scrollTo({ top: node.scrollHeight, behavior: still ? 'instant' : 'smooth' });
    } else {
      node.scrollTop = node.scrollHeight;
    }
  }, []);

  const handleLoadOlderMessages = useCallback(async () => {
    if (!roomId || loadingOlderMessages || !loadOlderMessages) return;
    const node = transcriptRef.current;
    const prevHeight = node?.scrollHeight ?? 0;
    const prevTop = node?.scrollTop ?? 0;
    const loadedCount = await loadOlderMessages(roomId);
    if (loadedCount > 0) {
      requestAnimationFrame(() => {
        const scroller = transcriptRef.current;
        if (!scroller) return;
        scroller.scrollTop = prevTop + (scroller.scrollHeight - prevHeight);
      });
    }
  }, [roomId, loadingOlderMessages, loadOlderMessages]);

  // Only mark messages read when the user is actually at the bottom of the
  // room in a visible tab, and skip redundant requests for the same message.
  useEffect(() => {
    if (!roomId || !messages.length || !atLiveBottom) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const latest = [...messages].reverse().find((message) => message.state === 'visible' && !message.id.startsWith('optimistic:'));
    if (!latest || latest.id === selfMember?.last_read_message_id) return;
    const handle = window.setTimeout(() => {
      if (!userPinnedRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void updateMember(roomId, 'mark_read', { message_id: latest.id });
    }, 600);
    return () => window.clearTimeout(handle);
  }, [roomId, messages, atLiveBottom, selfMember?.last_read_message_id, updateMember]);

  const toggleStarterSeat = (seatKey: string) => {
    setStarterSeats((prev) =>
      prev.includes(seatKey) ? prev.filter((item) => item !== seatKey) : [...prev, seatKey],
    );
  };

  const handleCreateRoom = async (withStarterSeats = false) => {
    clearError();
    const roomTitle = newRoomTitle.trim() || 'New group room';
    const seatIds = withStarterSeats && starterSeats.length > 0 ? starterSeats : undefined;
    const created = await createRoom(roomTitle, {
      ...(seatIds ? { agentIds: seatIds } : {}),
      replyMode: 'auto',
    });
    if (created) {
      setNewRoomTitle('');
      navigate(`/groups/${created.id}`);
    }
  };

  const handleCreateCircle = async (
    preset: {
      id: 'creative_studio' | 'editorial_desk' | 'research_salon' | 'critique_table';
      charter: string;
      defaultCadenceExpr: string;
      defaultOpeningAgenda: string;
      starterSeats: Array<{ id: string; kind: 'model' | 'agent' }>;
    },
    circleTitle: string,
  ) => {
    clearError();
    const seatIds = preset.starterSeats.map((seat) =>
      seat.kind === 'model' ? makeGroupModelAgentId(seat.id) : seat.id,
    );
    const created = await createRoom(circleTitle, {
      agentIds: seatIds,
      replyMode: 'roundtable',
    });
    if (!created) return;
    try {
      const { configureCircle, startCircleSession } = await import('@/features/circles/api');
      await configureCircle({
        roomId: created.id,
        studioPreset: preset.id,
        charter: preset.charter,
        cadenceExpr: preset.defaultCadenceExpr,
        cadenceEnabled: false,
        applyPresetRoles: true,
      });
      await startCircleSession({
        roomId: created.id,
        title: 'Session 1',
        agenda: preset.defaultOpeningAgenda,
      });
    } catch {
      // Room is created even if circle configuration is completed later in the panel.
    }
    setRightPanel('cast');
    setDesktopSideOpen(true);
    navigate(`/groups/${created.id}`);
  };

  const handleInvite = async () => {
    if (!roomId) return;
    await inviteRoom(roomId, inviteHandle.trim() || undefined);
    setInviteHandle('');
  };

  const handleAddAgent = async () => {
    if (!roomId || !selectedAgentId) return;
    await addAgent(roomId, selectedAgentId, mentionPolicy);
    setSelectedAgentId('');
  };

  const handleAddModel = async (
    modelIdOverride?: string,
    policyOverride?: GroupRoomAgent['mention_policy'],
  ) => {
    const targetModelId = modelIdOverride || selectedModelId;
    if (!roomId || !targetModelId) return;
    const effectivePolicy = policyOverride ?? mentionPolicy;
    if (addModel) {
      await addModel(roomId, targetModelId, effectivePolicy);
    } else {
      await addAgent(roomId, makeGroupModelAgentId(targetModelId), effectivePolicy);
    }
    if (!modelIdOverride) setSelectedModelId('');
  };

  const handleQuickAddSeat = async (seatId: string, kind: 'model' | 'agent') => {
    if (!roomId) return;
    if (kind === 'model') {
      await handleAddModel(seatId, 'members');
    } else {
      await addAgent(roomId, seatId, 'members');
    }
  };

  const insertMentionChip = useCallback((mentionText: string) => {
    composerApiRef.current?.insertMention(mentionText);
  }, []);

  const handleComposerSendStart = useCallback(() => {
    userPinnedRef.current = true;
    setShowScrollDown(false);
    setUnreadAnchorId(null);
  }, []);

  const copyInvite = async () => {
    if (!roomInviteUrl) return;
    await navigator.clipboard?.writeText(roomInviteUrl).catch(() => undefined);
    setInviteCopied(true);
    window.setTimeout(() => setInviteCopied(false), 1600);
  };

  const activeMembers = useMemo(() => members.filter((member) => member.state === 'active'), [members]);
  const activeAgents = useMemo(() => roomAgents.filter((agent) => agent.state === 'active'), [roomAgents]);
  const runningAgentKeys = useMemo(
    () =>
      new Set(
        jobs
          .filter((job) => job.status === 'queued' || job.status === 'running')
          .map((job) => `${job.agent_owner_user_id}:${job.agent_id}`),
      ),
    [jobs],
  );
  const storedReplyMode: GroupReplyMode = normalizeGroupReplyMode(
    roomReplyModeOverride ?? room?.reply_mode,
  );
  const effectiveReplyMode: EffectiveGroupReplyMode = resolveEffectiveReplyMode(
    storedReplyMode,
    Math.max(1, activeMembers.length),
    roundtable.enabled,
  );
  const replyModeLabel = roundtable.running && roundtable.currentTurn > 0
    ? `Roundtable · ${roundtable.currentTurn}/${roundtable.maxTurns}`
    : effectiveReplyMode === 'roundtable'
      ? 'Roundtable'
      : effectiveReplyMode === 'mentions'
        ? 'Mentions'
        : 'Natural';
  const activePrimaryTab: PrimaryPanelTab =
    rightPanel === 'cast' || rightPanel === 'sessions' || rightPanel === 'board'
      ? 'studio'
      : rightPanel;
  const muted = selfMember?.muted === true;
  const setLip = useShellStore((s) => s.setLip);
  const clearLip = useShellStore((s) => s.clearLip);
  const splitEnabled = useShellStore((s) => s.split.enabled);
  const toggleSplit = useShellStore((s) => s.toggleSplit);
  const [desktopSideOpen, setDesktopSideOpen] = useState(false);

  const openPanelTab = useCallback((panel: RightPanel) => {
    if (panel === 'cast' || panel === 'sessions' || panel === 'board') {
      setStudioSubTab(panel);
    }
    setRightPanel(panel);
    if (isMobile) setMobilePanelOpen(true);
    else setDesktopSideOpen(true);
  }, [isMobile]);

  const toggleRoomPanel = useCallback(() => {
    if (isMobile) setMobilePanelOpen((v) => !v);
    else setDesktopSideOpen((v) => !v);
  }, [isMobile]);

  const { mentionEntries, mentionTokenById, summonTargetById } = useMemo(() => {
    const runningAgents = new Set(
      jobs
        .filter((job) => job.status === 'queued' || job.status === 'running')
        .map((job) => `${job.agent_owner_user_id}:${job.agent_id}`),
    );
    const slugCounts = new Map<string, number>();
    const seatedIds = new Set<string>();
    activeAgents.forEach((agent) => {
      slugCounts.set(agent.agent_id, (slugCounts.get(agent.agent_id) ?? 0) + 1);
      seatedIds.add(agent.agent_id.toLowerCase());
    });

    const entries: ComposerMentionAgent[] = [];
    const tokenMap = new Map<string, string>();
    const summonMap = new Map<string, { kind: 'agent' | 'model'; targetId: string }>();

    if (activeAgents.length >= 2) {
      entries.push({
        id: 'everyone',
        name: 'everyone',
        kind: 'agent',
        section: 'In this room',
        role: `Ask all ${activeAgents.length} models & companions`,
      });
      tokenMap.set('everyone', 'everyone');
    }

    activeAgents.forEach((agent) => {
      const id = (slugCounts.get(agent.agent_id) ?? 0) > 1
        ? `${agent.agent_id}-${agent.owner_user_id.slice(0, 6)}`
        : agent.agent_id;
      const isModel = isGroupModelAgentId(agent.agent_id);
      const modelId = isModel ? extractGroupModelId(agent.agent_id) : null;
      const displayName = agent.display_name?.trim() || (modelId ? getChatModelLabel(modelId) : agent.agent_id);
      const mentionKey = groupAgentMentionKey(agent);
      const owner = membersByUser.get(agent.owner_user_id);
      entries.push({
        id,
        name: displayName,
        kind: isModel ? 'model' : 'agent',
        section: 'In this room',
        role: isModel ? 'Model in room' : (owner ? `Companion · ${groupMemberDisplayName(owner)}` : 'Companion'),
        model: mentionKey,
        working: runningAgents.has(`${agent.owner_user_id}:${agent.agent_id}`),
        featured: true,
      });
      tokenMap.set(id, /\s/.test(displayName) ? mentionKey : displayName);
    });

    // Unseated built-in companions & frontier models that can be tagged and brought straight in.
    for (const builtIn of BUILT_IN_GROUP_COMPANIONS) {
      if (seatedIds.has(builtIn.id)) continue;
      const entryId = `summon:${builtIn.id}`;
      entries.push({
        id: entryId,
        name: builtIn.name,
        kind: 'agent',
        section: 'Bring into room',
        role: 'Add companion & ask',
      });
      tokenMap.set(entryId, builtIn.name);
      summonMap.set(entryId, { kind: 'agent', targetId: builtIn.id });
    }

    for (const model of CHAT_MODEL_OPTIONS) {
      const participantId = makeGroupModelAgentId(model.id);
      if (seatedIds.has(participantId.toLowerCase())) continue;
      const entryId = `summon:${participantId}`;
      const handle = groupAgentMentionKey({ agent_id: participantId, display_name: model.name });
      entries.push({
        id: entryId,
        name: model.name,
        kind: 'model',
        section: 'Bring into room',
        role: 'Add model & ask',
        model: model.id,
        featured: model.featured,
      });
      tokenMap.set(entryId, handle);
      summonMap.set(entryId, { kind: 'model', targetId: model.id });
    }

    activeMembers.forEach((member) => {
      const id = `member:${member.user_id}`;
      const displayName = groupMemberDisplayName(member).replace(/^@/, '');
      const handle = member.display_snapshot?.handle?.trim().replace(/^@/, '') || '';
      const roleLabel = capitalizeLabel(member.role);
      entries.push({
        id,
        name: displayName,
        kind: 'member',
        role: member.user_id === user?.id ? `${roleLabel} · you` : roleLabel,
        model: handle ? `@${handle}` : undefined,
        working: onlineUserIds.has(member.user_id),
      });
      tokenMap.set(id, /\s/.test(displayName) && handle ? handle : displayName);
    });

    return { mentionEntries: entries, mentionTokenById: tokenMap, summonTargetById: summonMap };
  }, [activeAgents, activeMembers, jobs, membersByUser, onlineUserIds, user?.id]);

  // Pressing Escape dismisses active mobile actions first, then closes the room
  // side panel only when no modal, dropdown, find bar, or inline flow is open.
  useEffect(() => {
    const onEscapePanel = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (
        findOpen
        || openTapbackMessageId
        || pendingDeleteMessage
        || confirmLeaveOpen
        || modeMenuOpen
        || composerApiRef.current?.hasOpenFlow()
      ) {
        return;
      }
      if (
        typeof document !== 'undefined'
        && document.querySelector('[role="menu"], [role="alertdialog"], [role="dialog"], [role="listbox"]')
      ) {
        return;
      }
      if (openActionsMessageId) {
        setOpenActionsMessageId(null);
        return;
      }
      if (isMobile && mobilePanelOpen) {
        setMobilePanelOpen(false);
      } else if (!isMobile && desktopSideOpen) {
        setDesktopSideOpen(false);
      }
    };
    window.addEventListener('keydown', onEscapePanel);
    return () => window.removeEventListener('keydown', onEscapePanel);
  }, [
    confirmLeaveOpen,
    desktopSideOpen,
    findOpen,
    isMobile,
    mobilePanelOpen,
    modeMenuOpen,
    openActionsMessageId,
    openTapbackMessageId,
    pendingDeleteMessage,
  ]);

  // Dismiss mobile tapped message action pill when tapping outside the active row.
  useEffect(() => {
    if (!openActionsMessageId) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[role="menu"], [role="alertdialog"], [data-radix-popper-content-wrapper]')) return;
      const hostRow = target.closest<HTMLElement>('[data-group-msg-id]');
      if (hostRow?.dataset.groupMsgId === openActionsMessageId) return;
      setOpenActionsMessageId(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [openActionsMessageId]);

  useEffect(() => {
    const ownerPath = location.pathname;
    setLip({
      parent: undefined,
      ownerPath,
      title: roomId ? 'Groups' : 'Group rooms',
      actionsNode: roomId ? (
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
                <Columns2 />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Split view</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="luca-lip-button"
                aria-expanded={desktopSideOpen}
                aria-label="Toggle room details"
                onClick={() => setDesktopSideOpen((v) => !v)}
              >
                <PanelRightOpen />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Room details</TooltipContent>
          </Tooltip>
        </>
      ) : null,
    });
    return () => {
      if (useShellStore.getState().lip.ownerPath === ownerPath) {
        clearLip();
      }
    };
  }, [roomId, splitEnabled, desktopSideOpen, location.pathname, setLip, clearLip, toggleSplit]);

  const maxFacepileOrbs = isMobile ? 2 : 5;
  const visibleFacepileAgents = activeAgents.slice(0, maxFacepileOrbs);
  const overflowFacepileCount = Math.max(0, activeAgents.length - visibleFacepileAgents.length);
  const handleSelectReplyMode = useCallback((nextMode: GroupReplyMode) => {
    if (!roomId || !isManager) return;
    const nextEffective = resolveEffectiveReplyMode(
      nextMode,
      Math.max(1, activeMembers.length),
      nextMode === 'roundtable',
    );
    if (nextEffective !== effectiveReplyMode) {
      setModeSwitchSeq((seq) => seq + 1);
    }
    if (setReplyMode) {
      void setReplyMode(roomId, nextMode);
    } else if (nextMode === 'roundtable') {
      setRoundtableEnabled?.(roomId, true);
    } else {
      setRoundtableEnabled?.(roomId, false);
    }
  }, [activeMembers.length, effectiveReplyMode, isManager, roomId, setReplyMode, setRoundtableEnabled]);

  // Memoize transcript rows, O(1) lookup maps, and per-message jobs so typing
  // or unrelated state updates never re-scan O(M * J) or recreate row props.
  const { visibleMessages, lastOwnVisibleId, jobsByMessageId, resolvedReplyByMessageId } = useMemo(() => {
    const deletedIdsInRoom = new Set(
      messages.filter((m) => m.state === 'deleted').map((m) => m.id),
    );
    const visible = messages.filter((m) => {
      if (m.role === 'system' && m.metadata?.event === 'message_deleted') {
        const targetId = typeof m.metadata?.message_id === 'string' ? m.metadata.message_id : null;
        if (!targetId || deletedIdsInRoom.has(targetId)) return false;
      }
      return true;
    });
    const byId = new Map(visible.map((m) => [m.id, m]));
    const lastVisible = [...visible].reverse().find((m) => m.state === 'visible' && m.role !== 'system');
    const lastOwnId =
      lastVisible && (lastVisible.id.startsWith('optimistic:') || (user?.id && lastVisible.sender_user_id === user.id))
        ? lastVisible.id
        : null;

    const jobMap = new Map<string, GroupAgentJob[]>();
    const nowMs = Date.now();
    for (const job of jobs) {
      if (!job.trigger_message_id) continue;
      if (!shouldShowGroupJobUnderMessage(job, job.trigger_message_id, nowMs)) continue;
      const list = jobMap.get(job.trigger_message_id);
      if (list) list.push(job);
      else jobMap.set(job.trigger_message_id, [job]);
    }

    const replyMap = new Map<string, QuotedReplyRef | null>();
    for (const msg of visible) {
      const linkedId = msg.reply_to_id;
      let resolved: QuotedReplyRef | null = null;
      if (linkedId) {
        const orig = byId.get(linkedId);
        if (orig) {
          resolved = {
            id: orig.id,
            author: getMessageLabel(orig, membersByUser, agentsByOwnerAndId),
            excerpt: makeReplyExcerpt(orig.content, {
              attachmentCount: orig.attachments.length,
              deleted: orig.state === 'deleted',
            }),
          };
        }
      }
      if (!resolved) {
        resolved = readReplyMetadata(msg.metadata, linkedId) ?? readLocalReplyLink(msg.id);
      }
      replyMap.set(msg.id, resolved);
    }

    return {
      visibleMessages: visible,
      lastOwnVisibleId: lastOwnId,
      jobsByMessageId: jobMap,
      resolvedReplyByMessageId: replyMap,
    };
  }, [agentsByOwnerAndId, jobs, membersByUser, messages, user?.id]);

  const selfDisplayLabel = useMemo(
    () => (selfMember ? groupMemberDisplayName(selfMember) : 'You'),
    [selfMember],
  );

  // Stable row callbacks so React.memo(MessageRow) actually skips re-renders.
  const handleToggleRowActions = useCallback((messageId: string) => {
    setOpenActionsMessageId((cur) => (cur === messageId ? null : messageId));
  }, []);

  const handleCloseRowActions = useCallback((messageId: string) => {
    setOpenActionsMessageId((cur) => (cur === messageId ? null : cur));
  }, []);

  const handleToggleRowTapback = useCallback((messageId: string) => {
    setOpenActionsMessageId(null);
    setOpenTapbackMessageId((cur) => (cur === messageId ? null : messageId));
  }, []);

  const handleCloseRowTapback = useCallback((messageId: string) => {
    setOpenTapbackMessageId((cur) => (cur === messageId ? null : cur));
  }, []);

  const handleReactRow = useCallback((messageId: string, kind: TapbackKind) => {
    if (!roomId || !user?.id) return;
    void toggleTapback?.(roomId, messageId, kind, user.id, selfDisplayLabel);
  }, [roomId, selfDisplayLabel, toggleTapback, user?.id]);

  const handleReplyRow = useCallback((ref: QuotedReplyRef) => {
    composerApiRef.current?.setReply(ref);
  }, []);

  const handleEditRow = useCallback((target: GroupMessage) => {
    composerApiRef.current?.startEdit(target);
  }, []);

  const handleJumpRow = useCallback((targetId: string) => {
    scrollToAndHighlightMessage(transcriptRef.current, targetId);
  }, []);

  const handleRequestDeleteRow = useCallback((target: GroupMessage) => {
    setPendingDeleteMessage({
      id: target.id,
      excerpt: makeReplyExcerpt(target.content, { attachmentCount: target.attachments.length }),
    });
  }, []);

  const handleRememberRow = useCallback((target: GroupMessage, visibility: 'private' | 'room') => {
    if (!roomId) return;
    void createMemoryCandidate(roomId, target.id, target.content, visibility);
  }, [createMemoryCandidate, roomId]);

  const handleRetryRowJob = useCallback((job: GroupAgentJob) => {
    void retryAgentJob?.(job);
  }, [retryAgentJob]);

  const handleOpenSettingsTarget = useCallback((target: 'account' | 'models') => {
    navigate(target === 'models' ? '/settings/models' : '/settings/account');
  }, [navigate]);

  const handleConfirmDeleteMessage = useCallback(() => {
    if (!roomId || !pendingDeleteMessage) {
      setPendingDeleteMessage(null);
      return;
    }
    const targetRoomId = roomId;
    const targetId = pendingDeleteMessage.id;
    setPendingDeleteMessage(null);

    const hasMatchMedia = typeof window !== 'undefined' && typeof window.matchMedia === 'function';
    const reducedMotion = hasMatchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!hasMatchMedia || reducedMotion) {
      void deleteMessage(targetRoomId, targetId);
      return;
    }

    setDeletingMessageIds((prev) => {
      const next = new Set(prev);
      next.add(targetId);
      return next;
    });

    const existing = deleteTimersRef.current.get(targetId);
    if (existing) window.clearTimeout(existing.timer);
    let flushed = false;
    const flush = () => {
      if (flushed) return;
      flushed = true;
      deleteTimersRef.current.delete(targetId);
      void Promise.resolve(deleteMessage(targetRoomId, targetId)).finally(() => {
        if (!isMountedRef.current) return;
        setDeletingMessageIds((prev) => {
          if (!prev.has(targetId)) return prev;
          const next = new Set(prev);
          next.delete(targetId);
          return next;
        });
      });
    };
    const timer = window.setTimeout(flush, 180);
    deleteTimersRef.current.set(targetId, { timer, flush });
  }, [deleteMessage, pendingDeleteMessage, roomId]);

  return (
    <TooltipProvider delayDuration={450} skipDelayDuration={280} disableHoverableContent>
    <div className="groups-page">
      <section className="groups-list" aria-label="Group rooms">
        <div className="groups-list__header">
          <div>
            <div className="groups-kicker">Groups</div>
            <h1>Rooms</h1>
          </div>
          <MessagesSquare size={18} strokeWidth={1.6} />
        </div>
        <div className="groups-create">
          <input
            value={newRoomTitle}
            onChange={(event) => setNewRoomTitle(event.target.value)}
            placeholder="Room name"
            aria-label="Room name"
            onKeyDown={(event) => {
              if (event.key === 'Enter') void handleCreateRoom();
            }}
          />
          <ActionTooltip label={creatingRoom ? 'Creating room' : 'Create room'} side="bottom">
            <button
              type="button"
              className="groups-icon-button groups-icon-button--primary"
              onClick={() => void handleCreateRoom()}
              aria-label="Create room"
              aria-busy={creatingRoom}
              disabled={creatingRoom}
            >
              <Plus size={15} />
            </button>
          </ActionTooltip>
        </div>
        {error && !roomId && !isDesktopShell && (
          <div className="groups-error groups-error--list" role="status">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{error}</span>
            <button
              type="button"
              className="groups-error__dismiss"
              aria-label="Dismiss error"
              onClick={clearError}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        )}
        <div className="groups-list__rooms">
          {loadingRooms && <div className="groups-loading">Loading rooms...</div>}
          {!loadingRooms && rooms.length === 0 && (
            <div className="groups-empty">
              <MessageSquarePlus size={18} />
              <span>No group rooms yet</span>
            </div>
          )}
          {rooms.map((item) => {
            const unread = getRoomUnread(item.id);
            const memberCount = membersByRoom[item.id]?.filter((member) => member.state === 'active').length ?? 0;
            return (
              <button
                key={item.id}
                type="button"
                className="groups-room-row"
                data-active={item.id === roomId ? 'true' : undefined}
                onClick={() => navigate(`/groups/${item.id}`)}
              >
                <span className="groups-room-row__title">{item.title}</span>
                <span className="groups-room-row__meta">
                  <Users size={12} /> {memberCount || 1}
                  {unread > 0 && <span className="groups-unread">{unread}</span>}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section
        className="groups-room"
        onDragEnter={(event) => {
          if (!roomId || !event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          dragDepthRef.current += 1;
          setDraggingFiles(true);
        }}
        onDragOver={(event) => {
          if (!roomId || !event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
        }}
        onDragLeave={(event) => {
          if (!roomId || !event.dataTransfer.types.includes('Files')) return;
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) setDraggingFiles(false);
        }}
        onDrop={(event) => {
          if (!roomId) return;
          event.preventDefault();
          resetDragState();
          const dropped = Array.from(event.dataTransfer.files);
          if (dropped.length) composerApiRef.current?.addFiles(dropped);
        }}
      >
        {isDesktopShell && roomId && (
          <AttachmentDropOverlay visible={draggingFiles} text="Drop files to share with the room" />
        )}
        {!roomId && (
          <div className="groups-room__blank">
            <div className="groups-blank__shell">
              <div className="groups-blank__intro">
                <h2>Group rooms</h2>
                <p>Talk with frontier models, companions, and friends in one quiet thread.</p>
              </div>

              {error && isDesktopShell && (
                <div className="groups-error groups-error--list" role="status">
                  <AlertTriangle size={14} aria-hidden="true" />
                  <span>{error}</span>
                  <button
                    type="button"
                    className="groups-error__dismiss"
                    aria-label="Dismiss error"
                    onClick={clearError}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                </div>
              )}

              <div className="groups-blank__composer-card">
                <div className="groups-create groups-create--landing">
                  <input
                    value={newRoomTitle}
                    onChange={(event) => setNewRoomTitle(event.target.value)}
                    placeholder="Name a new room…"
                    aria-label="New room name"
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void handleCreateRoom(true);
                    }}
                  />
                  <button
                    type="button"
                    className="groups-create__submit"
                    onClick={() => void handleCreateRoom(true)}
                    aria-label="Create room"
                    disabled={creatingRoom}
                  >
                    <Plus size={14} aria-hidden="true" />
                    <span>{creatingRoom ? 'Creating…' : 'New room'}</span>
                  </button>
                </div>

                <div className="groups-starter-seats" aria-label="Choose starting models and companions">
                  <span className="groups-starter-seats__label">Start with</span>
                  <div className="groups-starter-seats__chips">
                    {QUICK_CREATE_SEATS.map((seat) => {
                      const seatKey = seat.kind === 'model' ? makeGroupModelAgentId(seat.id) : seat.id;
                      const active = starterSeats.includes(seatKey);
                      return (
                        <button
                          key={seatKey}
                          type="button"
                          className="groups-seat-chip"
                          data-selected={active ? 'true' : undefined}
                          aria-pressed={active}
                          onClick={() => toggleStarterSeat(seatKey)}
                        >
                          <AgentOrb residentKey={seatKey} size={15} />
                          <span>{seat.label}</span>
                          {active && (
                            <span className="poly-confirm-icon">
                              <Check size={11} className="groups-seat-chip__check" aria-hidden="true" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {rooms.length > 0 && (
                <section className="groups-blank__recent" aria-label="Your rooms">
                  <div className="groups-blank__section-head">
                    <span>Your rooms</span>
                    <span className="groups-blank__count">{rooms.length}</span>
                  </div>
                  <div className="groups-blank__room-list">
                    {rooms.map((item) => {
                      const unread = getRoomUnread(item.id);
                      const roomSeated = (agentsByRoom[item.id] ?? EMPTY_AGENTS).filter((a) => a.state === 'active');
                      const roomMemberCount = (membersByRoom[item.id] ?? EMPTY_MEMBERS).filter((m) => m.state === 'active').length;
                      const lastMsg = [...(messagesByRoom[item.id] ?? EMPTY_MESSAGES)]
                        .reverse()
                        .find((m) => m.state === 'visible' && m.role !== 'system');
                      return (
                        <Link
                          key={item.id}
                          to={`/groups/${item.id}`}
                          className="groups-blank__room-row"
                        >
                          <div className="groups-blank__room-copy">
                            <span className="groups-blank__room-title">{item.title}</span>
                            {lastMsg?.content ? (
                              <span className="groups-blank__room-excerpt">{lastMsg.content}</span>
                            ) : (
                              <span className="groups-blank__room-excerpt">
                                {roomMemberCount || 1} {(roomMemberCount || 1) === 1 ? 'member' : 'members'}
                              </span>
                            )}
                          </div>
                          <div className="groups-blank__room-trail">
                            {roomSeated.length > 0 && (
                              <span className="groups-blank__room-orbs" aria-hidden="true">
                                {roomSeated.slice(0, 3).map((agent) => (
                                  <AgentOrb key={agent.id} residentKey={agent.agent_id} size={18} />
                                ))}
                              </span>
                            )}
                            {unread > 0 && <span className="groups-unread">{unread}</span>}
                            <ChevronRight size={14} className="groups-blank__room-chevron" aria-hidden="true" />
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </section>
              )}

              <div className="groups-blank__studio">
                <button
                  type="button"
                  className="groups-blank__studio-toggle"
                  aria-expanded={showCirclePresets}
                  onClick={() => {
                    setHasOpenedCirclePresets(true);
                    setShowCirclePresets((open) => !open);
                  }}
                >
                  <span>Start from a studio preset</span>
                  <ChevronDown
                    size={14}
                    className="groups-blank__studio-caret"
                    data-open={showCirclePresets ? 'true' : undefined}
                    aria-hidden="true"
                  />
                </button>
                <div
                  className="groups-disclosure-body"
                  data-open={showCirclePresets ? 'true' : 'false'}
                  aria-hidden={!showCirclePresets}
                  ref={(el) => {
                    if (el) el.inert = !showCirclePresets;
                  }}
                >
                  <div className="groups-disclosure-body__inner">
                    {hasOpenedCirclePresets && (
                      <Suspense fallback={null}>
                        <CirclePresetPicker creating={creatingRoom} onCreateCircle={handleCreateCircle} />
                      </Suspense>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {roomId && (
          <>
            <header
              className="groups-room__header"
              data-scrolled={transcriptScrolled ? 'true' : undefined}
            >
              <div className="groups-room__heading" style={isDesktopShell ? undefined : { display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="groups-mobile-back"
                  aria-label="Back to rooms"
                  onClick={() => navigate('/groups')}
                >
                  <ArrowLeft size={16} />
                </button>
                <div className="groups-room__title-row">
                  <h1>{room?.title || 'Group room'}</h1>
                  {(!room?.visibility || room.visibility === 'invite_only') && (
                    <ActionTooltip label="Invite-only room" side="bottom">
                      <span className="groups-room__lock" aria-label="Invite-only room" tabIndex={0}>
                        <Lock size={11.5} strokeWidth={1.8} aria-hidden="true" />
                      </span>
                    </ActionTooltip>
                  )}
                  {(!network.isOnline || network.reconnecting) && (
                    <ActionTooltip
                      label={!network.isOnline ? 'Offline — new messages will pause' : 'Reconnecting and catching up…'}
                      side="bottom"
                    >
                      <span
                        className="groups-conn-dot"
                        data-state={!network.isOnline ? 'offline' : 'reconnecting'}
                        role="status"
                        aria-live="polite"
                        aria-label={!network.isOnline ? 'Offline' : 'Reconnecting'}
                        tabIndex={0}
                      />
                    </ActionTooltip>
                  )}
                </div>

                <div className="groups-facepile" aria-label="Seated models and companions">
                  {visibleFacepileAgents.length > 0 && (
                    <div className="groups-facepile__stack">
                      {visibleFacepileAgents.map((agent) => {
                        const mentionKey = groupAgentMentionKey(agent);
                        const label = agent.display_name?.trim() || agent.agent_id;
                        const working = runningAgentKeys.has(`${agent.owner_user_id}:${agent.agent_id}`);
                        return (
                          <ActionTooltip
                            key={agent.id}
                            label={`@${label}`}
                            hint={working ? 'Replying…' : 'Mention'}
                            side="bottom"
                          >
                            <button
                              type="button"
                              className="groups-facepile__orb"
                              data-working={working ? 'true' : undefined}
                              aria-label={`Mention @${label}`}
                              onClick={() => insertMentionChip(/\s/.test(label) ? mentionKey : label)}
                            >
                              <AgentOrb residentKey={agent.agent_id} size={18} working={working} />
                            </button>
                          </ActionTooltip>
                        );
                      })}
                      {overflowFacepileCount > 0 && (
                        <ActionTooltip label={`${overflowFacepileCount} more seated minds`} side="bottom">
                          <button
                            type="button"
                            className="groups-facepile__more"
                            aria-label={`${overflowFacepileCount} more seated minds`}
                            onClick={() => openPanelTab('agents')}
                          >
                            +{overflowFacepileCount}
                          </button>
                        </ActionTooltip>
                      )}
                    </div>
                  )}
                  {visibleFacepileAgents.length > 0 && (
                    <span className="groups-facepile__sep" aria-hidden="true" />
                  )}
                  {activeAgents.length >= 2 && (
                    <ActionTooltip label="Mention @everyone" side="bottom">
                      <button
                        type="button"
                        className="groups-facepile__action"
                        aria-label="Mention @everyone"
                        onClick={() => insertMentionChip('everyone')}
                      >
                        <AtSign size={12} strokeWidth={1.85} aria-hidden="true" />
                      </button>
                    </ActionTooltip>
                  )}
                  <ActionTooltip label="Add or manage minds" side="bottom">
                    <button
                      type="button"
                      className="groups-facepile__action"
                      aria-label="Add or manage minds"
                      onClick={() => openPanelTab('agents')}
                    >
                      <Plus size={12.5} strokeWidth={1.9} aria-hidden="true" />
                    </button>
                  </ActionTooltip>
                </div>
              </div>

              <div className="groups-header-actions">
                {isManager ? (
                  <DropdownMenu open={modeMenuOpen} onOpenChange={setModeMenuOpen}>
                    <DropdownMenuTrigger asChild>
                      <MenuTooltip label="Reply mode" suppressed={modeMenuOpen} side="bottom">
                        <button
                          type="button"
                          className="groups-mode-trigger"
                          data-mode={effectiveReplyMode}
                          data-auto={storedReplyMode === 'auto' ? 'true' : undefined}
                          data-running={roundtable.running ? 'true' : undefined}
                          data-menu-open={modeMenuOpen ? 'true' : undefined}
                          aria-label={`Reply mode: ${replyModeLabel}${storedReplyMode === 'auto' ? ' (Auto)' : ''}`}
                        >
                          <span
                            key={modeSwitchSeq}
                            className="groups-mode-trigger__content"
                            data-switched={modeSwitchSeq > 0 ? 'true' : undefined}
                          >
                            {effectiveReplyMode === 'roundtable' ? (
                              <Repeat2 size={12.5} strokeWidth={1.8} aria-hidden="true" />
                            ) : effectiveReplyMode === 'mentions' ? (
                              <AtSign size={12.5} strokeWidth={1.8} aria-hidden="true" />
                            ) : (
                              <Sparkles size={12} strokeWidth={1.75} aria-hidden="true" />
                            )}
                            <span className="groups-mode-trigger__label">
                              {replyModeLabel}
                              {storedReplyMode === 'auto' && !roundtable.running ? (
                                <span className="groups-mode-trigger__auto">auto</span>
                              ) : null}
                            </span>
                          </span>
                          <ChevronDown size={12} strokeWidth={1.8} className="groups-mode-trigger__caret" aria-hidden="true" />
                        </button>
                      </MenuTooltip>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="bottom" align="end" sideOffset={8} className="groups-mode-menu">
                      <DropdownMenuRadioGroup
                        value={storedReplyMode}
                        onValueChange={(value) => handleSelectReplyMode(value as GroupReplyMode)}
                      >
                        {REPLY_MODE_OPTIONS.map((option) => (
                          <DropdownMenuRadioItem
                            key={option.value}
                            value={option.value}
                            className="groups-mode-menu__item"
                          >
                            <span className="groups-mode-menu__copy">
                              <span className="groups-mode-menu__title">{option.label}</span>
                              <span className="groups-mode-menu__desc">{option.description}</span>
                            </span>
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <ActionTooltip
                    label={`Reply mode: ${replyModeLabel}${storedReplyMode === 'auto' ? ' (Auto)' : ''}`}
                    hint="Only room owners & admins can change this"
                    side="bottom"
                  >
                    <span
                      className="groups-mode-trigger groups-mode-trigger--readonly"
                      data-mode={effectiveReplyMode}
                      data-auto={storedReplyMode === 'auto' ? 'true' : undefined}
                      data-running={roundtable.running ? 'true' : undefined}
                      role="status"
                      tabIndex={0}
                      aria-label={`Reply mode: ${replyModeLabel} (managed by room owner)`}
                    >
                      <span className="groups-mode-trigger__content">
                        {effectiveReplyMode === 'roundtable' ? (
                          <Repeat2 size={12.5} strokeWidth={1.8} aria-hidden="true" />
                        ) : effectiveReplyMode === 'mentions' ? (
                          <AtSign size={12.5} strokeWidth={1.8} aria-hidden="true" />
                        ) : (
                          <Sparkles size={12} strokeWidth={1.75} aria-hidden="true" />
                        )}
                        <span className="groups-mode-trigger__label">
                          {replyModeLabel}
                          {storedReplyMode === 'auto' && !roundtable.running ? (
                            <span className="groups-mode-trigger__auto">auto</span>
                          ) : null}
                        </span>
                      </span>
                    </span>
                  </ActionTooltip>
                )}

                {roundtable.running && (
                  <ActionTooltip label="Pause roundtable" side="bottom">
                    <button
                      type="button"
                      className="groups-chip-button groups-roundtable-pause"
                      aria-label="Pause roundtable"
                      onClick={() => roomId && pauseRoundtable?.(roomId)}
                    >
                      <Pause size={12} aria-hidden="true" />
                      <span>Pause</span>
                    </button>
                  </ActionTooltip>
                )}

                {!isMobile && (
                  <ActionTooltip
                    label={`${activeMembers.length} ${activeMembers.length === 1 ? 'member' : 'members'}`}
                    side="bottom"
                  >
                    <button
                      type="button"
                      className="groups-header-people"
                      data-active={desktopSideOpen && rightPanel === 'members' ? 'true' : undefined}
                      aria-label={`${activeMembers.length} ${activeMembers.length === 1 ? 'member' : 'members'}`}
                      onClick={() => openPanelTab('members')}
                    >
                      <Users size={13.5} strokeWidth={1.75} aria-hidden="true" />
                      <span>{activeMembers.length}</span>
                    </button>
                  </ActionTooltip>
                )}

                {(!isDesktopShell || isMobile) && (
                  <ActionTooltip label="Room details" side="bottom">
                    <button
                      type="button"
                      className="groups-icon-button"
                      aria-expanded={isMobile ? mobilePanelOpen : desktopSideOpen}
                      onClick={toggleRoomPanel}
                      aria-label="Toggle room panel"
                    >
                      <PanelRightOpen size={16} strokeWidth={1.7} aria-hidden="true" />
                    </button>
                  </ActionTooltip>
                )}
              </div>
            </header>

            <ConversationFindBar
              open={findOpen}
              query={findQuery}
              matchCount={findMatchIds.length}
              activeIndex={safeFindIndex}
              placeholder="Find in room…"
              onQueryChange={setFindQuery}
              onPrev={() => setFindIndex((i) => (findMatchIds.length ? (i - 1 + findMatchIds.length) % findMatchIds.length : 0))}
              onNext={() => setFindIndex((i) => (findMatchIds.length ? (i + 1) % findMatchIds.length : 0))}
              onClose={() => {
                setFindOpen(false);
                setFindQuery('');
                composerApiRef.current?.focus();
              }}
            />

            {error && (
              <div className="groups-error" role="status">
                <AlertTriangle size={14} aria-hidden="true" />
                <span>{error}</span>
                <button
                  type="button"
                  className="groups-error__dismiss"
                  aria-label="Dismiss error"
                  onClick={clearError}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
            )}

            {loadingRoomId === roomId && messages.length === 0 ? (
              <div className="groups-loading groups-loading--room">Loading room...</div>
            ) : (
              <div ref={transcriptRef} className="groups-transcript" role="log" aria-live="polite" aria-label="Room transcript">
                {hasOlderMessages && (
                  <div className="groups-history-loader">
                    <button
                      type="button"
                      className="groups-chip-button"
                      onClick={() => void handleLoadOlderMessages()}
                      disabled={loadingOlderMessages}
                      aria-busy={loadingOlderMessages || undefined}
                    >
                      {loadingOlderMessages ? 'Loading earlier messages…' : 'Load earlier messages'}
                    </button>
                  </div>
                )}
                {messages.length === 0 && (
                  <div className="groups-transcript__empty">
                    <MessagesSquare size={20} style={{ flex: 'none' }} />
                    <span>
                      {activeAgents.length > 0
                        ? effectiveReplyMode === 'natural'
                          ? 'Write anything below — seated minds will reply naturally, or tag one with @'
                          : effectiveReplyMode === 'roundtable'
                            ? 'Roundtable is on — send a message to hear seated minds respond and trade thoughts'
                            : 'Tag a seated mind with @ or @everyone to invite them into the conversation'
                        : 'Seat a model or companion below, or tag one with @ in the composer'}
                    </span>
                    {activeAgents.length === 0 && (
                      <div className="groups-starter-seats__chips" style={{ marginTop: 10 }}>
                        {QUICK_CREATE_SEATS.map((seat) => {
                          const seatKey = seat.kind === 'model' ? makeGroupModelAgentId(seat.id) : seat.id;
                          return (
                            <button
                              key={seat.id}
                              type="button"
                              className="groups-seat-chip"
                              onClick={() => void handleQuickAddSeat(seat.id, seat.kind)}
                            >
                              <AgentOrb residentKey={seatKey} size={14} />
                              <span>{seat.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
                {visibleMessages.map((message, index) => {
                  const rowKey = getGroupMessageReactKey(message);
                  const prev = visibleMessages[index - 1];
                  const next = visibleMessages[index + 1];
                  const prevDayKey = prev ? formatGroupDayKey(prev.created_at) : null;
                  const curDayKey = formatGroupDayKey(message.created_at);
                  const showDayDivider = Boolean(curDayKey) && curDayKey !== prevDayKey;
                  const showUnreadDivider = Boolean(unreadAnchorId && message.id === unreadAnchorId);
                  const prevJobs = prev ? (jobsByMessageId.get(prev.id) ?? EMPTY_JOBS) : EMPTY_JOBS;
                  const rowJobs = jobsByMessageId.get(message.id) ?? EMPTY_JOBS;
                  const isGroupedWithPrev = !showDayDivider && !showUnreadDivider && prevJobs.length === 0 && sameSenderWithinStreak(prev, message, user?.id);
                  const isStreakEnd = rowJobs.length > 0 || !sameSenderWithinStreak(message, next, user?.id);
                  const isLatestOwn = lastOwnVisibleId === message.id;
                  const resolvedReply = resolvedReplyByMessageId.get(message.id) ?? null;
                  const canEdit = message.role === 'user' && message.sender_user_id === user?.id && !message.id.startsWith('optimistic:');

                  return (
                    <Fragment key={rowKey}>
                      {showDayDivider && (
                        <div className="groups-day-divider" role="separator" aria-label={formatGroupDayLabel(message.created_at)}>
                          <span>{formatGroupDayLabel(message.created_at)}</span>
                        </div>
                      )}
                      {showUnreadDivider && (
                        <div className="groups-unread-divider" role="separator" aria-label="New messages">
                          <span>New messages</span>
                        </div>
                      )}
                      <MessageRow
                        rowKey={rowKey}
                        message={message}
                        arrival={groupArrivals.get(message.id) ?? null}
                        isDesktopShell={isDesktopShell}
                        selfUserId={user?.id ?? ''}
                        membersByUser={membersByUser}
                        agentsByOwnerAndId={agentsByOwnerAndId}
                        jobs={rowJobs}
                        isGroupedWithPrev={isGroupedWithPrev}
                        isStreakEnd={isStreakEnd}
                        isLatestOwn={isLatestOwn}
                        quotedReply={resolvedReply}
                        findActive={activeFindMessageId === message.id}
                        deleting={deletingMessageIds.has(message.id)}
                        actionsOpen={openActionsMessageId === message.id}
                        onToggleActions={handleToggleRowActions}
                        onCloseActions={handleCloseRowActions}
                        tapbackOpen={openTapbackMessageId === message.id}
                        onToggleTapbackPicker={handleToggleRowTapback}
                        onCloseTapbackPicker={handleCloseRowTapback}
                        onReact={handleReactRow}
                        onReply={handleReplyRow}
                        canEdit={canEdit}
                        onEdit={handleEditRow}
                        onJumpToMessage={handleJumpRow}
                        canDelete={message.sender_user_id === user?.id || isManager}
                        onDelete={handleRequestDeleteRow}
                        onRemember={handleRememberRow}
                        onRetryJob={handleRetryRowJob}
                        onOpenSettingsTarget={handleOpenSettingsTarget}
                      />
                    </Fragment>
                  );
                })}
                {(() => {
                  const typers = Object.values(typingHumans).map((t) => t.label);
                  if (typers.length === 0) return null;
                  const label = typers.length === 1
                    ? `${typers[0]} is typing…`
                    : typers.length === 2
                      ? `${typers[0]} and ${typers[1]} are typing…`
                      : `${typers[0]} and ${typers.length - 1} others are typing…`;
                  return (
                    <div className="groups-human-typing" role="status" aria-live="polite">
                      <span className="groups-job-dots" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </span>
                      <span>{label}</span>
                    </div>
                  );
                })()}
              </div>
            )}

            {!network.isOnline && (
              <div className="groups-offline-pill" role="status" aria-live="polite">
                <span className="groups-conn-dot" data-state="offline" aria-hidden="true" />
                <span>Offline — messages will pause until you reconnect</span>
              </div>
            )}

            <MenuTooltip
              label={unseenWhileScrolled > 0 ? `${unseenWhileScrolled} new ${unseenWhileScrolled === 1 ? 'message' : 'messages'}` : 'Jump to latest'}
              suppressed={!showScrollDown}
              side="top"
            >
              <button
                type="button"
                className="groups-scroll-bottom"
                data-visible={showScrollDown ? 'true' : 'false'}
                data-has-count={unseenWhileScrolled > 0 ? 'true' : undefined}
                aria-hidden={!showScrollDown}
                tabIndex={showScrollDown ? 0 : -1}
                onClick={scrollTranscriptToBottom}
                aria-label={unseenWhileScrolled > 0 ? `Scroll to ${unseenWhileScrolled} new ${unseenWhileScrolled === 1 ? 'message' : 'messages'}` : 'Scroll to latest'}
              >
                {unseenWhileScrolled > 0 && (
                  <span className="groups-scroll-bottom__count">
                    {unseenWhileScrolled > 99 ? '99+' : unseenWhileScrolled} new
                  </span>
                )}
                <svg width={14} height={14} viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 6l4 4 4-4" />
                </svg>
              </button>
            </MenuTooltip>

            <GroupComposer
              ref={composerApiRef}
              roomId={roomId}
              userId={user?.id}
              selfDisplayLabel={selfDisplayLabel}
              isDesktopShell={isDesktopShell}
              isMobile={isMobile}
              isManager={isManager}
              draggingFiles={draggingFiles}
              roundtableEnabled={roundtable.enabled}
              mentionEntries={mentionEntries}
              mentionTokenById={mentionTokenById}
              summonTargetById={summonTargetById}
              messagesRef={messagesRef}
              presenceChannelRef={presenceChannelRef}
              sendMessage={sendMessage}
              editMessage={editMessage}
              setRoundtableEnabled={setRoundtableEnabled}
              onToggleRoomPanel={toggleRoomPanel}
              onSendStart={handleComposerSendStart}
            />
          </>
        )}
      </section>

      {roomId && (desktopSideOpen || mobilePanelOpen) && (
        <div
          className="groups-side-backdrop"
          aria-hidden="true"
          onClick={() => {
            setDesktopSideOpen(false);
            setMobilePanelOpen(false);
          }}
        />
      )}

      {roomId && (
        <aside
          className="groups-side"
          data-open={mobilePanelOpen ? 'true' : undefined}
          data-desktop-open={desktopSideOpen ? 'true' : 'false'}
        >
          <div className="groups-side__inner">
          <div className="groups-side__header">
            <div
              ref={sideTabsMark}
              className="groups-side__tabs"
              role="tablist"
              aria-label="Room panels"
              onKeyDown={(event) => {
                const tabs = Array.from(
                  event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="tab"]'),
                );
                const idx = tabs.findIndex((t) => t === document.activeElement);
                if (idx < 0 || tabs.length <= 1) return;
                let next = -1;
                if (event.key === 'ArrowRight') next = (idx + 1) % tabs.length;
                else if (event.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
                else if (event.key === 'Home') next = 0;
                else if (event.key === 'End') next = tabs.length - 1;
                if (next >= 0) {
                  event.preventDefault();
                  tabs[next]?.focus({ preventScroll: true });
                  tabs[next]?.click();
                }
              }}
            >
              {PRIMARY_PANEL_TABS.map((tab) => {
                const selected = activePrimaryTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    tabIndex={selected ? 0 : -1}
                    aria-selected={selected}
                    data-active={selected ? 'true' : undefined}
                    onClick={() => {
                      if (tab.id === 'studio') {
                        setRightPanel(studioSubTab);
                      } else {
                        setRightPanel(tab.id);
                      }
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <ActionTooltip label="Close panel" side="bottom">
              <button
                type="button"
                className="groups-side__close"
                onClick={() => {
                  setDesktopSideOpen(false);
                  setMobilePanelOpen(false);
                }}
                aria-label="Close panel"
              >
                <X size={14} />
              </button>
            </ActionTooltip>
          </div>

          <div key={activePrimaryTab} className="groups-side__body">
          {rightPanel === 'members' && (
            <MembersPanel
              members={members}
              onlineUserIds={onlineUserIds}
              isManager={isManager}
              selfUserId={user?.id ?? ''}
              onRemove={(targetUserId) => roomId && void updateMember(roomId, 'remove_member', { target_user_id: targetUserId })}
              onReveal={(targetUserId) => roomId && void updateMember(roomId, 'reveal_history', { target_user_id: targetUserId })}
            />
          )}

          {rightPanel === 'agents' && (
            <AgentsPanel
              userId={user?.id ?? ''}
              isManager={isManager}
              agents={agents}
              roomAgents={roomAgents}
              membersByUser={membersByUser}
              selectedAgentId={selectedAgentId}
              selectedModelId={selectedModelId}
              mentionPolicy={mentionPolicy}
              onSelectAgent={setSelectedAgentId}
              onSelectModel={setSelectedModelId}
              onMentionPolicy={setMentionPolicy}
              onAddAgent={() => void handleAddAgent()}
              onAddModel={(modelId, policy) => void handleAddModel(modelId, policy)}
              onUpdatePolicy={(agent, nextPolicy) =>
                roomId && void addAgent(roomId, agent.agent_id, nextPolicy, agent.display_name)
              }
              onRemove={(agent) => roomId && void removeAgent(roomId, agent.agent_id, agent.owner_user_id)}
            />
          )}

          {(rightPanel === 'cast' || rightPanel === 'sessions' || rightPanel === 'board') && (
            <div className="groups-studio-wrap">
              <div
                ref={studioSubTabsMark}
                className="groups-studio-subtabs"
                role="tablist"
                aria-label="Studio views"
                onKeyDown={(event) => {
                  const tabs = Array.from(
                    event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="tab"]'),
                  );
                  const idx = tabs.findIndex((t) => t === document.activeElement);
                  if (idx < 0 || tabs.length <= 1) return;
                  let next = -1;
                  if (event.key === 'ArrowRight') next = (idx + 1) % tabs.length;
                  else if (event.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
                  else if (event.key === 'Home') next = 0;
                  else if (event.key === 'End') next = tabs.length - 1;
                  if (next >= 0) {
                    event.preventDefault();
                    tabs[next]?.focus({ preventScroll: true });
                    tabs[next]?.click();
                  }
                }}
              >
                {STUDIO_SUB_TABS.map((sub) => {
                  const selected = rightPanel === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      role="tab"
                      tabIndex={selected ? 0 : -1}
                      aria-selected={selected}
                      data-active={selected ? 'true' : undefined}
                      onClick={() => {
                        setStudioSubTab(sub.id);
                        setRightPanel(sub.id);
                      }}
                    >
                      {sub.label}
                    </button>
                  );
                })}
              </div>
              <div key={rightPanel} className="groups-studio-pane">
                <Suspense fallback={<div className="groups-loading" style={{ padding: 16 }}>Loading studio…</div>}>
                  <CirclePanels
                    mode={rightPanel}
                    roomId={roomId}
                    isManager={isManager}
                    selfUserId={user?.id ?? ''}
                    roomAgents={roomAgents}
                    messages={messages}
                  />
                </Suspense>
              </div>
            </div>
          )}

          {rightPanel === 'memory' && (
            <MemoryPanel
              candidates={memoryCandidates}
              onReview={(candidateId, action) => roomId && void reviewMemoryCandidate(roomId, candidateId, action)}
            />
          )}

          {rightPanel === 'settings' && (
            <SettingsPanel
              roomTitle={room?.title || ''}
              canRename={isManager}
              replyMode={storedReplyMode}
              effectiveReplyMode={effectiveReplyMode}
              onReplyModeChange={handleSelectReplyMode}
              onRename={async (nextTitle) => {
                if (!roomId || !renameRoom) return false;
                const updated = await renameRoom(roomId, nextTitle);
                return Boolean(updated);
              }}
              muted={muted}
              inviteHandle={inviteHandle}
              inviteUrl={roomInviteUrl}
              inviteCopied={inviteCopied}
              onInviteHandle={setInviteHandle}
              onInvite={() => void handleInvite()}
              onCopyInvite={() => void copyInvite()}
              onToggleMute={() => roomId && void updateMember(roomId, muted ? 'unmute' : 'mute')}
              onLeave={() => {
                if (!roomId) return;
                setConfirmLeaveOpen(true);
              }}
            />
          )}
          </div>
          </div>
        </aside>
      )}

      <AlertDialog
        open={Boolean(pendingDeleteMessage)}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteMessage(null);
        }}
      >
        <AlertDialogContent className="groups-delete-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this message?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the message from the room transcript and can’t be undone.
              {pendingDeleteMessage?.excerpt ? (
                <span className="groups-delete-dialog__excerpt">“{pendingDeleteMessage.excerpt}”</span>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="groups-delete-dialog__cancel">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="groups-delete-dialog__confirm"
              onClick={handleConfirmDeleteMessage}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmLeaveOpen} onOpenChange={setConfirmLeaveOpen}>
        <AlertDialogContent className="groups-delete-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Leave {room?.title || 'this room'}?</AlertDialogTitle>
            <AlertDialogDescription>
              {activeMembers.length <= 1
                ? 'You are the only member here. Leaving will archive this room and remove its seated minds.'
                : 'You will lose access to this room and any minds you added here will be removed.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="groups-delete-dialog__cancel">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="groups-delete-dialog__confirm"
              onClick={() => {
                setConfirmLeaveOpen(false);
                if (!roomId) return;
                void updateMember(roomId, 'leave').then(() => navigate('/groups'));
              }}
            >
              Leave room
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
    </TooltipProvider>
  );
}

function sameSenderWithinStreak(
  a: GroupMessage | undefined,
  b: GroupMessage | undefined,
  selfUserId?: string,
): boolean {
  if (!a || !b) return false;
  if (a.state !== 'visible' || b.state !== 'visible') return false;
  if (a.role === 'system' || b.role === 'system' || a.role !== b.role) return false;
  if (formatGroupDayKey(a.created_at) !== formatGroupDayKey(b.created_at)) return false;
  const dt = Math.abs(new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  if (Number.isFinite(dt) && dt > 180_000) return false;
  if (a.role === 'user') {
    const aSelf = a.id.startsWith('optimistic:') || (Boolean(selfUserId) && a.sender_user_id === selfUserId);
    const bSelf = b.id.startsWith('optimistic:') || (Boolean(selfUserId) && b.sender_user_id === selfUserId);
    if (aSelf && bSelf) return true;
    return Boolean(a.sender_user_id && a.sender_user_id === b.sender_user_id);
  }
  return (
    a.sender_agent_owner_user_id === b.sender_agent_owner_user_id
    && a.sender_agent_id === b.sender_agent_id
  );
}

interface GroupComposerProps {
  roomId: string;
  userId?: string;
  selfDisplayLabel: string;
  isDesktopShell: boolean;
  isMobile: boolean;
  isManager: boolean;
  draggingFiles: boolean;
  roundtableEnabled: boolean;
  mentionEntries: ComposerMentionAgent[];
  mentionTokenById: Map<string, string>;
  summonTargetById: Map<string, { kind: 'agent' | 'model'; targetId: string }>;
  messagesRef: RefObject<GroupMessage[]>;
  presenceChannelRef: RefObject<ReturnType<typeof supabase.channel> | null>;
  sendMessage: GroupRoomState['sendMessage'];
  editMessage: GroupRoomState['editMessage'];
  setRoundtableEnabled: GroupRoomState['setRoundtableEnabled'];
  onToggleRoomPanel: () => void;
  onSendStart: () => void;
}

const GroupComposer = memo(forwardRef<GroupComposerHandle, GroupComposerProps>(function GroupComposer(
  {
    roomId,
    userId,
    selfDisplayLabel,
    isDesktopShell,
    isMobile,
    isManager,
    draggingFiles,
    roundtableEnabled,
    mentionEntries,
    mentionTokenById,
    summonTargetById,
    messagesRef,
    presenceChannelRef,
    sendMessage,
    editMessage,
    setRoundtableEnabled,
    onToggleRoomPanel,
    onSendStart,
  },
  ref,
) {
  const [composer, setComposer] = useState(() => readConversationDraft(groupDraftKey(roomId)));
  const composerRef = useRef(composer);
  composerRef.current = composer;
  const [composerCaret, setComposerCaret] = useState(0);
  const [composerMultiline, setComposerMultiline] = useState(false);
  const [attachedTokens, setAttachedTokens] = useState<ComposerAttachedToken[]>([]);
  const [paletteDismissedAt, setPaletteDismissedAt] = useState<number | null>(null);
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [pendingAttachments, setPendingAttachments] = useState<GroupPendingAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const [mentionPulse, setMentionPulse] = useState(false);
  const [replyTarget, setReplyTarget] = useState<QuotedReplyRef | null>(null);
  const [editingMessage, setEditingMessage] = useState<{ id: string; original: string } | null>(null);

  const mentionPulseTimerRef = useRef<number | null>(null);
  const lastTypingBroadcastRef = useRef(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingTriggerFocusRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const uploadBatchIdRef = useRef(crypto.randomUUID());

  const slashCommands = useMemo(
    () => (isManager ? GROUP_SLASH_COMMANDS : GROUP_SLASH_COMMANDS.filter((cmd) => cmd.id !== 'roundtable')),
    [isManager],
  );

  const syncTextareaHeight = useCallback((node?: HTMLTextAreaElement | null) => {
    const ta = node ?? textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    const nextHeight = Math.min(160, ta.scrollHeight);
    ta.style.height = `${nextHeight}px`;
    setComposerMultiline(nextHeight > 44 || ta.value.includes('\n'));
  }, []);

  const updateComposerText = useCallback((nextValue: string) => {
    setComposer(nextValue);
    // Keep summon/mention tokens strictly in sync with composer text so manually
    // deleting an @handle from the textarea never ghost-summons a model on send.
    setAttachedTokens((prev) => {
      if (prev.length === 0) return prev;
      const pruned = prev.filter((token) =>
        token.kind !== 'agent' || composerContainsTokenMention(nextValue, token),
      );
      return pruned.length === prev.length ? prev : pruned;
    });
    if (!editingMessage) {
      writeConversationDraft(groupDraftKey(roomId), nextValue);
    }
    const channel = presenceChannelRef.current;
    if (!channel || !userId || !roomId) return;
    const isTyping = nextValue.trim().length > 0;
    const now = Date.now();
    if (!isTyping) {
      lastTypingBroadcastRef.current = 0;
      void channel.send?.({
        type: 'broadcast',
        event: 'typing',
        payload: { userId, label: selfDisplayLabel, typing: false },
      });
      return;
    }
    if (now - lastTypingBroadcastRef.current >= 1800) {
      lastTypingBroadcastRef.current = now;
      void channel.send?.({
        type: 'broadcast',
        event: 'typing',
        payload: { userId, label: selfDisplayLabel, typing: true },
      });
    }
  }, [editingMessage, presenceChannelRef, roomId, selfDisplayLabel, userId]);

  useEffect(() => {
    const savedDraft = readConversationDraft(groupDraftKey(roomId));
    setComposer(savedDraft);
    setPendingAttachments((current) => {
      current.forEach((attachment) => attachment.controller?.abort());
      return [];
    });
    setFileError(null);
    setAttachmentMenuOpen(false);
    setAttachedTokens([]);
    setPaletteDismissedAt(null);
    setComposerCaret(savedDraft.length);
    setComposerMultiline(savedDraft.includes('\n'));
    setMentionPulse(false);
    if (mentionPulseTimerRef.current !== null) {
      window.clearTimeout(mentionPulseTimerRef.current);
      mentionPulseTimerRef.current = null;
    }
    setReplyTarget(null);
    setEditingMessage(null);
    uploadBatchIdRef.current = crypto.randomUUID();
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      ta.style.height = 'auto';
      if (savedDraft) {
        const nextHeight = Math.min(160, ta.scrollHeight);
        ta.style.height = `${nextHeight}px`;
        setComposerMultiline(nextHeight > 44 || savedDraft.includes('\n'));
      }
    });
  }, [roomId]);

  useEffect(() => () => {
    if (mentionPulseTimerRef.current !== null) {
      window.clearTimeout(mentionPulseTimerRef.current);
    }
  }, []);

  const patchPendingAttachment = useCallback((localId: string, patch: Partial<GroupPendingAttachment>) => {
    setPendingAttachments((current) => current.map((attachment) => (
      attachment.localId === localId ? { ...attachment, ...patch } : attachment
    )));
  }, []);

  const startGroupAttachmentUpload = useCallback((attachment: GroupPendingAttachment) => {
    if (!roomId) return;
    const controller = new AbortController();
    patchPendingAttachment(attachment.localId, { status: 'uploading', progress: 1, controller, error: undefined });
    void uploadChatAttachment(attachment.file, { roomId }, {
      batchId: uploadBatchIdRef.current,
      signal: controller.signal,
      onState: ({ status, progress, descriptor }) => {
        patchPendingAttachment(attachment.localId, { status, progress, descriptor, controller, error: descriptor?.error });
      },
    }).then((descriptor) => {
      patchPendingAttachment(attachment.localId, { status: 'ready', progress: 100, descriptor, controller: undefined });
    }).catch((uploadError) => {
      if (uploadError instanceof DOMException && uploadError.name === 'AbortError') return;
      patchPendingAttachment(attachment.localId, {
        status: 'failed',
        progress: 0,
        error: uploadError instanceof Error ? uploadError.message : 'Upload failed',
        controller: undefined,
      });
    });
  }, [patchPendingAttachment, roomId]);

  const addFiles = useCallback((incoming: File[]) => {
    setFileError(null);
    if (!roomId) return;
    if (pendingAttachments.length + incoming.length > MAX_CHAT_ATTACHMENTS) {
      setFileError(`Add up to ${MAX_CHAT_ATTACHMENTS} files per message.`);
      return;
    }
    const oversized = incoming.find((file) => file.size > MAX_CHAT_ATTACHMENT_BYTES);
    if (oversized) {
      setFileError(`${oversized.name} is larger than 100 MB.`);
      return;
    }
    const empty = incoming.find((file) => file.size < 1);
    if (empty) {
      setFileError(`${empty.name} is empty.`);
      return;
    }
    const queued = incoming.map((file): GroupPendingAttachment => ({
      localId: crypto.randomUUID(),
      file,
      status: 'uploading',
      progress: 0,
    }));
    setPendingAttachments((current) => [...current, ...queued]);
    queued.forEach(startGroupAttachmentUpload);
  }, [pendingAttachments.length, roomId, startGroupAttachmentUpload]);

  const removeGroupAttachment = (attachment: GroupPendingAttachment) => {
    attachment.controller?.abort();
    setPendingAttachments((current) => current.filter((item) => item.localId !== attachment.localId));
    if (attachment.descriptor?.id) void cancelChatAttachment(attachment.descriptor.id).catch(() => undefined);
  };

  const retryGroupAttachment = (attachment: GroupPendingAttachment) => {
    if (attachment.descriptor?.id && attachment.descriptor.status === 'failed') {
      const controller = new AbortController();
      patchPendingAttachment(attachment.localId, { status: 'quarantined', progress: 72, error: undefined, controller });
      void retryChatAttachment(attachment.descriptor.id, {
        file: attachment.file,
        signal: controller.signal,
        onState: ({ status, progress, descriptor }) => {
          patchPendingAttachment(attachment.localId, { status, progress, descriptor, controller, error: descriptor?.error });
        },
      }).then((descriptor) => {
        patchPendingAttachment(attachment.localId, { status: 'ready', progress: 100, descriptor, controller: undefined });
      }).catch((retryError) => {
        patchPendingAttachment(attachment.localId, {
          status: 'failed',
          progress: 0,
          error: retryError instanceof Error ? retryError.message : 'Retry failed',
          controller: undefined,
        });
      });
      return;
    }
    startGroupAttachmentUpload({ ...attachment, descriptor: undefined, error: undefined });
  };

  const handleStartEditMessage = useCallback((target: GroupMessage) => {
    setReplyTarget(null);
    setEditingMessage({ id: target.id, original: target.content });
    setComposer(target.content);
    setComposerCaret(target.content.length);
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus({ preventScroll: true });
        ta.setSelectionRange(target.content.length, target.content.length);
        syncTextareaHeight(ta);
      }
    });
  }, [syncTextareaHeight]);

  const handleCancelEdit = useCallback(() => {
    setEditingMessage(null);
    const restored = readConversationDraft(groupDraftKey(roomId));
    setComposer(restored);
    setComposerCaret(restored.length);
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.style.height = 'auto';
        if (restored) syncTextareaHeight(ta);
        ta.focus({ preventScroll: true });
      }
    });
  }, [roomId, syncTextareaHeight]);

  const paletteListboxId = 'groups-composer-token-palette';
  const paletteEnabled = isDesktopShell && Boolean(roomId);

  const detectedTrigger = useMemo(
    () => (paletteEnabled ? detectComposerTrigger(composer, composerCaret) : null),
    [paletteEnabled, composer, composerCaret],
  );

  useEffect(() => {
    if (paletteDismissedAt !== null && (!detectedTrigger || detectedTrigger.start !== paletteDismissedAt)) {
      setPaletteDismissedAt(null);
    }
  }, [detectedTrigger, paletteDismissedAt]);

  const activeTrigger = detectedTrigger && paletteDismissedAt !== detectedTrigger.start
    ? detectedTrigger
    : null;

  const paletteEntries = useMemo(
    () => (activeTrigger
      ? buildPaletteEntries({
          kind: activeTrigger.kind,
          query: activeTrigger.query,
          commands: slashCommands,
          skills: EMPTY_SKILLS,
          agents: mentionEntries,
          hasTokens: attachedTokens.length > 0,
          hasThread: Boolean(roomId),
        })
      : []),
    [activeTrigger, slashCommands, mentionEntries, attachedTokens.length, roomId],
  );

  const paletteOpen = activeTrigger !== null;
  const safePaletteIndex = paletteEntries.length > 0
    ? Math.min(paletteIndex, paletteEntries.length - 1)
    : 0;

  useEffect(() => {
    setPaletteIndex(0);
  }, [activeTrigger?.kind, activeTrigger?.query, activeTrigger?.start]);

  const applyComposerWithCaret = useCallback((nextValue: string, nextCaret: number) => {
    updateComposerText(nextValue);
    setComposerCaret(nextCaret);
    setPaletteDismissedAt(null);
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus({ preventScroll: true });
        ta.setSelectionRange(nextCaret, nextCaret);
        syncTextareaHeight(ta);
      }
    });
  }, [syncTextareaHeight, updateComposerText]);

  const appendUniqueToken = useCallback((token: ComposerAttachedToken) => {
    setAttachedTokens((prev) => (prev.some((existing) => existing.id === token.id) ? prev : [...prev, token]));
  }, []);

  const handleRemoveToken = useCallback((id: string) => {
    setAttachedTokens((prev) => prev.filter((token) => token.id !== id));
  }, []);

  const handleSelectSlashCommand = (cmd: ComposerSlashCommand) => {
    if (!activeTrigger) return;
    const replacement = cmd.mode === 'prefill' ? (cmd.prefill ?? '') : '';
    const updated = replaceTriggerRange(composer, activeTrigger, replacement);
    applyComposerWithCaret(updated.value, updated.caret);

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
      if (cmd.id === 'details') {
        onToggleRoomPanel();
      } else if (cmd.id === 'roundtable' && roomId && isManager) {
        setRoundtableEnabled?.(roomId, !roundtableEnabled);
      } else if (cmd.id === 'clear') {
        updateComposerText('');
        setAttachedTokens([]);
      }
    }
  };

  const handleSelectSkill = (skill: ComposerSkillItem) => {
    if (!activeTrigger) return;
    const updated = replaceTriggerRange(composer, activeTrigger, '');
    applyComposerWithCaret(updated.value, updated.caret);
    appendUniqueToken({
      id: `skill:${skill.id}`,
      kind: 'skill',
      label: skill.name,
      value: skill.name,
      content: skill.content,
    });
  };

  const handleSelectMention = (entry: ComposerMentionAgent) => {
    if (!activeTrigger) return;
    const tokenText = mentionTokenById.get(entry.id) ?? entry.name;
    const updated = replaceTriggerRange(composer, activeTrigger, `@${tokenText} `);
    applyComposerWithCaret(updated.value, updated.caret);
    // Human room members are plain text @mentions — never attach fake agent chips.
    if (entry.kind === 'member') return;
    const summon = summonTargetById.get(entry.id);
    if (summon) {
      appendUniqueToken({
        id: `summon:${entry.id}`,
        kind: 'agent',
        targetKind: summon.kind,
        modelId: summon.kind === 'model' ? summon.targetId : undefined,
        subtitle: 'summon',
        label: entry.name,
        value: tokenText,
        agentId: summon.kind === 'agent' ? summon.targetId : makeGroupModelAgentId(summon.targetId),
      });
      return;
    }
    appendUniqueToken({
      id: `agent:${entry.id}`,
      kind: 'agent',
      targetKind: entry.kind === 'model' ? 'model' : 'agent',
      label: tokenText,
      value: tokenText,
      agentId: entry.id,
    });
  };

  const handleSelectPaletteEntry = (entry: ComposerPaletteEntry) => {
    if (entry.type === 'command') handleSelectSlashCommand(entry.command);
    else if (entry.type === 'skill') handleSelectSkill(entry.skill);
    else if (entry.type === 'agent') handleSelectMention(entry.agent);
  };

  const insertComposerTrigger = (sigil: '/' | '@') => {
    const ta = textareaRef.current;
    const start = ta ? (ta.selectionStart ?? composer.length) : composer.length;
    const end = ta ? (ta.selectionEnd ?? start) : start;
    const needsLeadingSpace = start > 0 && !/\s/.test(composer[start - 1]);
    const insertion = `${needsLeadingSpace ? ' ' : ''}${sigil}`;
    const nextValue = `${composer.slice(0, start)}${insertion}${composer.slice(end)}`;
    const nextCaret = start + insertion.length;
    pendingTriggerFocusRef.current = nextCaret;
    applyComposerWithCaret(nextValue, nextCaret);
  };

  const handleSend = async () => {
    if (!roomId) return;
    if (editingMessage) {
      const trimmed = composer.trim();
      const targetId = editingMessage.id;
      const original = editingMessage.original;
      setEditingMessage(null);
      const restored = readConversationDraft(groupDraftKey(roomId));
      setComposer(restored);
      if (textareaRef.current) textareaRef.current.style.height = 'auto';
      if (trimmed && trimmed !== original.trim()) {
        await editMessage?.(roomId, targetId, trimmed);
      }
      return;
    }
    const rawComposer = composer;
    const sentTokens = isDesktopShell
      ? attachedTokens.filter((t) => t.kind !== 'agent' || composerContainsTokenMention(rawComposer, t))
      : [];
    const sentPendingAttachments = pendingAttachments;
    const built = sentTokens.length > 0 ? buildPromptWithTokens(rawComposer, sentTokens) : rawComposer;
    const content = built.trim();
    const descriptors = sentPendingAttachments.map((attachment) => attachment.descriptor);
    if ((!content && sentPendingAttachments.length === 0) || sending) return;
    if (descriptors.some((descriptor) => !descriptor || descriptor.status !== 'ready')) {
      setFileError('Wait for every attachment to finish processing, or retry the failed file.');
      return;
    }
    setSending(true);
    setPaletteDismissedAt(null);
    onSendStart();

    setComposer('');
    clearConversationDraft(groupDraftKey(roomId));
    setComposerCaret(0);
    setComposerMultiline(false);
    setAttachedTokens([]);
    setPendingAttachments([]);
    setFileError(null);
    uploadBatchIdRef.current = crypto.randomUUID();
    const sentReplyTarget = replyTarget;
    if (presenceChannelRef.current && userId) {
      lastTypingBroadcastRef.current = 0;
      void presenceChannelRef.current.send?.({
        type: 'broadcast',
        event: 'typing',
        payload: { userId, label: selfDisplayLabel, typing: false },
      });
    }
    setReplyTarget(null);
    setEditingMessage(null);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      if (isDesktopShell && !isMobile) {
        requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
      }
    }

    const summonTargets = sentTokens
      .filter((t) => t.kind === 'agent' && t.subtitle === 'summon')
      .map((t) => (t.targetKind === 'model' && t.modelId ? makeGroupModelAgentId(t.modelId) : (t.agentId || '')))
      .filter(Boolean);
    const restoreDraftIfStillEmpty = () => {
      if (!composerRef.current.trim()) {
        setComposer(rawComposer);
        writeConversationDraft(groupDraftKey(roomId), rawComposer);
      }
      if (sentTokens.length > 0) setAttachedTokens(sentTokens);
      if (sentPendingAttachments.length > 0) setPendingAttachments(sentPendingAttachments);
      if (sentReplyTarget) setReplyTarget(sentReplyTarget);
    };
    try {
      const message = await sendMessage(
        roomId,
        content,
        descriptors as AttachmentDescriptor[],
        {
          ...(summonTargets.length > 0 ? { summonTargets } : {}),
          ...(userId ? { senderUserId: userId } : {}),
          ...(sentReplyTarget ? { replyTo: sentReplyTarget } : {}),
        },
      );
      if (!message) {
        restoreDraftIfStillEmpty();
      }
    } catch {
      restoreDraftIfStillEmpty();
    } finally {
      setSending(false);
    }
  };

  const handleComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const native = event.nativeEvent;
    if (native.isComposing || native.keyCode === 229) return;
    if (paletteOpen && activeTrigger) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setPaletteDismissedAt(activeTrigger.start);
        return;
      }
      if (paletteEntries.length > 0) {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setPaletteIndex((i) => (i + 1) % paletteEntries.length);
          return;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          setPaletteIndex((i) => (i - 1 + paletteEntries.length) % paletteEntries.length);
          return;
        }
        if (event.key === 'Home') {
          event.preventDefault();
          setPaletteIndex(0);
          return;
        }
        if (event.key === 'End') {
          event.preventDefault();
          setPaletteIndex(paletteEntries.length - 1);
          return;
        }
        if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
          event.preventDefault();
          const chosen = paletteEntries[safePaletteIndex];
          if (chosen) handleSelectPaletteEntry(chosen);
          return;
        }
      }
    }
    if (event.key === 'Backspace' && paletteEnabled && attachedTokens.length > 0) {
      const target = event.currentTarget;
      if (composer === '' || (target.selectionStart === 0 && target.selectionEnd === 0)) {
        event.preventDefault();
        setAttachedTokens((prev) => prev.slice(0, -1));
        return;
      }
    }
    if (
      event.key === 'ArrowUp'
      && !event.shiftKey
      && !event.metaKey
      && !event.ctrlKey
      && !event.altKey
      && !editingMessage
      && !composer.trim()
      && userId
    ) {
      const lastOwn = [...(messagesRef.current ?? EMPTY_MESSAGES)]
        .reverse()
        .find((m) => m.state === 'visible' && m.role === 'user' && m.sender_user_id === userId && m.content.trim().length > 0);
      if (lastOwn) {
        event.preventDefault();
        handleStartEditMessage(lastOwn);
        return;
      }
    }
    if (event.key === 'Escape' && editingMessage) {
      event.preventDefault();
      handleCancelEdit();
      return;
    }
    if (event.key === 'Escape' && replyTarget) {
      event.preventDefault();
      setReplyTarget(null);
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey && !isMobile) {
      event.preventDefault();
      void handleSend();
    }
  };

  useImperativeHandle(ref, () => ({
    insertMention: (mentionText: string) => {
      const ta = textareaRef.current;
      const cur = composerRef.current;
      const prefix = cur.trim().length > 0 && !/\s$/.test(cur) ? ' ' : '';
      const nextValue = `${cur}${prefix}@${mentionText} `;
      updateComposerText(nextValue);
      setComposerCaret(nextValue.length);
      if (mentionPulseTimerRef.current !== null) {
        window.clearTimeout(mentionPulseTimerRef.current);
      }
      setMentionPulse(true);
      mentionPulseTimerRef.current = window.setTimeout(() => {
        setMentionPulse(false);
        mentionPulseTimerRef.current = null;
      }, 280);
      requestAnimationFrame(() => {
        if (ta) {
          ta.focus({ preventScroll: true });
          ta.setSelectionRange(nextValue.length, nextValue.length);
          syncTextareaHeight(ta);
        }
      });
    },
    addFiles,
    setReply: (nextReply: QuotedReplyRef | null) => {
      setEditingMessage(null);
      setReplyTarget(nextReply);
      requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
    },
    startEdit: handleStartEditMessage,
    focus: () => {
      textareaRef.current?.focus({ preventScroll: true });
    },
    hasOpenFlow: () => Boolean(replyTarget || editingMessage || paletteOpen || attachmentMenuOpen),
  }), [addFiles, attachmentMenuOpen, editingMessage, handleStartEditMessage, paletteOpen, replyTarget, syncTextareaHeight, updateComposerText]);

  const attachmentsReady = pendingAttachments.every((attachment) => attachment.status === 'ready');
  const composerActiveDescendant = paletteOpen && paletteEntries.length > 0
    ? paletteOptionId(paletteListboxId, safePaletteIndex)
    : undefined;
  const canSend = !sending
    && attachmentsReady
    && (Boolean(composer.trim()) || (isDesktopShell && attachedTokens.length > 0) || pendingAttachments.length > 0);
  const atAttachmentLimit = pendingAttachments.length >= MAX_CHAT_ATTACHMENTS;

  return (
    <footer
      className="groups-composer"
      data-dragging={draggingFiles ? 'true' : undefined}
      onPaste={(event) => {
        const pasted = Array.from(event.clipboardData.files);
        if (pasted.length) {
          event.preventDefault();
          addFiles(pasted);
        }
      }}
    >
      <input
        ref={fileInputRef}
        className="chat-file-input"
        type="file"
        multiple
        accept={CHAT_ATTACHMENT_ACCEPT}
        aria-label="File picker"
        onChange={(event) => {
          addFiles(Array.from(event.target.files ?? []));
          event.currentTarget.value = '';
        }}
      />
      <input
        ref={photoInputRef}
        className="chat-file-input"
        type="file"
        multiple
        accept="image/*"
        aria-label="Photo picker"
        onChange={(event) => {
          addFiles(Array.from(event.target.files ?? []));
          event.currentTarget.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        className="chat-file-input"
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="Camera picker"
        onChange={(event) => {
          addFiles(Array.from(event.target.files ?? []));
          event.currentTarget.value = '';
        }}
      />
      {isDesktopShell ? (
        <div className="groups-cmp-anchor">
          {activeTrigger && (
            <ComposerTokenPalette
              open={paletteOpen}
              kind={activeTrigger.kind}
              query={activeTrigger.query}
              commands={slashCommands}
              skills={EMPTY_SKILLS}
              agents={mentionEntries}
              hasTokens={attachedTokens.length > 0}
              hasThread={Boolean(roomId)}
              highlightedIndex={safePaletteIndex}
              onHighlightChange={setPaletteIndex}
              onSelectCommand={handleSelectSlashCommand}
              onSelectSkill={handleSelectSkill}
              onSelectAgent={handleSelectMention}
              onSelectContext={() => undefined}
              listboxId={paletteListboxId}
            />
          )}
          {editingMessage && (
            <ComposerEditStrip
              excerpt={makeReplyExcerpt(editingMessage.original)}
              onCancel={handleCancelEdit}
            />
          )}
          {!editingMessage && replyTarget && (
            <ComposerReplyStrip reply={replyTarget} onCancel={() => setReplyTarget(null)} />
          )}
          {fileError && <div className="groups-file-error" role="alert">{fileError}</div>}
          {pendingAttachments.length > 0 && (
            <div className="att-chips-row groups-att-row" aria-live="polite">
              {pendingAttachments.map((attachment) => (
                <AttachmentChip
                  key={attachment.localId}
                  attachment={toChipAttachment(attachment)}
                  onRemove={() => removeGroupAttachment(attachment)}
                  onRetry={() => retryGroupAttachment(attachment)}
                />
              ))}
            </div>
          )}
          {attachedTokens.length > 0 && (
            <ComposerTokenTray tokens={attachedTokens} onRemove={handleRemoveToken} />
          )}
          <div
            className="groups-cmp-pill"
            data-multiline={composerMultiline ? 'true' : undefined}
            data-mention-pulse={mentionPulse ? 'true' : undefined}
          >
            <DropdownMenu open={attachmentMenuOpen} onOpenChange={setAttachmentMenuOpen}>
              <DropdownMenuTrigger asChild>
                <MenuTooltip label="Add files & options" suppressed={attachmentMenuOpen} side="top">
                  <button
                    type="button"
                    className="groups-cmp-add"
                    data-menu-open={attachmentMenuOpen ? 'true' : undefined}
                    aria-label="Add files, commands, or mentions"
                  >
                    <Plus size={16} strokeWidth={1.65} aria-hidden="true" />
                  </button>
                </MenuTooltip>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="top"
                align="start"
                alignOffset={-7}
                sideOffset={10}
                className="groups-cmp-menu"
                onCloseAutoFocus={(event) => {
                  const pendingCaret = pendingTriggerFocusRef.current;
                  if (pendingCaret === null) return;
                  pendingTriggerFocusRef.current = null;
                  event.preventDefault();
                  const ta = textareaRef.current;
                  if (ta) {
                    ta.focus({ preventScroll: true });
                    ta.setSelectionRange(pendingCaret, pendingCaret);
                  }
                }}
              >
                <DropdownMenuItem disabled={atAttachmentLimit} onSelect={() => fileInputRef.current?.click()}>
                  <FileUp size={15} strokeWidth={1.65} className="mr-2" aria-hidden="true" />
                  <span>Upload files</span>
                </DropdownMenuItem>
                <DropdownMenuItem disabled={atAttachmentLimit} onSelect={() => photoInputRef.current?.click()}>
                  <ImagePlus size={15} strokeWidth={1.65} className="mr-2" aria-hidden="true" />
                  <span>Photo library</span>
                </DropdownMenuItem>
                {isMobile ? (
                  <DropdownMenuItem disabled={atAttachmentLimit} onSelect={() => cameraInputRef.current?.click()}>
                    <Camera size={15} strokeWidth={1.65} className="mr-2" aria-hidden="true" />
                    <span>Take a photo</span>
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => insertComposerTrigger('/')}>
                  <Sparkles size={15} strokeWidth={1.65} className="mr-2" aria-hidden="true" />
                  <span>Commands &amp; skills</span>
                  <span className="groups-cmp-menu__hint" aria-hidden="true">/</span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => insertComposerTrigger('@')}>
                  <AtSign size={15} strokeWidth={1.65} className="mr-2" aria-hidden="true" />
                  <span>Tag model, companion, or member</span>
                  <span className="groups-cmp-menu__hint" aria-hidden="true">@</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <textarea
              ref={textareaRef}
              value={composer}
              onChange={(event) => {
                updateComposerText(event.target.value);
                setComposerCaret(event.currentTarget.selectionStart ?? event.target.value.length);
                syncTextareaHeight(event.currentTarget);
              }}
              onSelect={(event) => {
                setComposerCaret(event.currentTarget.selectionStart ?? event.currentTarget.value.length);
              }}
              placeholder="Message the room"
              aria-label="Message the room"
              aria-expanded={paletteOpen}
              aria-controls={paletteOpen ? paletteListboxId : undefined}
              aria-activedescendant={composerActiveDescendant}
              aria-autocomplete="list"
              enterKeyHint={isMobile ? 'enter' : 'send'}
              rows={1}
              onKeyDown={handleComposerKeyDown}
            />
            <button
              type="button"
              className="groups-cmp-send"
              onClick={() => void handleSend()}
              aria-label={sending ? 'Sending message' : !attachmentsReady ? 'Wait for attachments to finish' : 'Send message'}
              disabled={!canSend}
            >
              <ArrowUp size={16} strokeWidth={2.1} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <>
          {editingMessage && (
            <ComposerEditStrip
              excerpt={makeReplyExcerpt(editingMessage.original)}
              onCancel={handleCancelEdit}
            />
          )}
          {!editingMessage && replyTarget && (
            <ComposerReplyStrip reply={replyTarget} onCancel={() => setReplyTarget(null)} />
          )}
          {fileError && <div className="groups-file-error" role="alert">{fileError}</div>}
          {pendingAttachments.length > 0 && (
            <div className="groups-file-strip" aria-live="polite">
              {pendingAttachments.map((attachment) => (
                <ActionTooltip
                  key={attachment.localId}
                  label={attachment.error || attachment.file.name}
                  side="top"
                >
                  <span
                    className="groups-file-pill"
                    data-status={attachment.status}
                  >
                    <span className="groups-file-pill__copy">
                      <strong>{attachment.file.name}</strong>
                      <small>
                        {attachment.status === 'ready'
                          ? 'Ready'
                          : attachment.status === 'failed' || attachment.status === 'rejected'
                            ? attachment.error || 'Processing failed'
                            : `${attachment.status} · ${Math.round(attachment.progress)}%`}
                      </small>
                    </span>
                    {attachment.status === 'failed' && (
                      <ActionTooltip label="Retry" side="top">
                        <button
                          type="button"
                          aria-label={`Retry ${attachment.file.name}`}
                          onClick={() => retryGroupAttachment(attachment)}
                        >
                          <RotateCcw size={12} />
                        </button>
                      </ActionTooltip>
                    )}
                    <button
                      type="button"
                      aria-label={`Remove ${attachment.file.name}`}
                      onClick={() => removeGroupAttachment(attachment)}
                    >
                      <X size={12} />
                    </button>
                    {attachment.status !== 'ready' && attachment.status !== 'failed' && attachment.status !== 'rejected' && (
                      <i aria-hidden="true" style={{ width: `${Math.max(3, attachment.progress)}%` }} />
                    )}
                  </span>
                </ActionTooltip>
              ))}
            </div>
          )}
          <div className="groups-composer__row">
            <AttachmentSourceControl
              open={attachmentMenuOpen}
              onOpenChange={setAttachmentMenuOpen}
              onFiles={() => fileInputRef.current?.click()}
              onPhotos={() => photoInputRef.current?.click()}
              onCamera={() => cameraInputRef.current?.click()}
              disabled={atAttachmentLimit}
            />
            <textarea
              ref={textareaRef}
              value={composer}
              onChange={(event) => updateComposerText(event.target.value)}
              placeholder="Message the room"
              aria-label="Message the room"
              enterKeyHint={isMobile ? 'enter' : 'send'}
              rows={1}
              onKeyDown={(event) => {
                const native = event.nativeEvent;
                if (native.isComposing || native.keyCode === 229) return;
                if (event.key === 'Enter' && !event.shiftKey && !isMobile) {
                  event.preventDefault();
                  void handleSend();
                }
              }}
            />
            <button
              type="button"
              className="groups-icon-button groups-icon-button--primary"
              onClick={() => void handleSend()}
              aria-label={sending ? 'Sending message' : !attachmentsReady ? 'Wait for attachments to finish' : 'Send message'}
              disabled={!canSend}
            >
              <Send size={15} />
            </button>
          </div>
        </>
      )}
    </footer>
  );
}));

const MessageRow = memo(function MessageRow({
  rowKey,
  message,
  arrival,
  isDesktopShell,
  selfUserId,
  membersByUser,
  agentsByOwnerAndId,
  jobs,
  isGroupedWithPrev,
  isStreakEnd,
  isLatestOwn,
  quotedReply,
  findActive,
  deleting,
  actionsOpen,
  onToggleActions,
  onCloseActions,
  tapbackOpen,
  onToggleTapbackPicker,
  onCloseTapbackPicker,
  onReact,
  onReply,
  canEdit,
  onEdit,
  onJumpToMessage,
  canDelete,
  onDelete,
  onRemember,
  onRetryJob,
  onOpenSettingsTarget,
}: {
  rowKey: string;
  message: GroupMessage;
  arrival?: ArrivalKind | null;
  isDesktopShell: boolean;
  selfUserId: string;
  membersByUser: Map<string, GroupRoomMember>;
  agentsByOwnerAndId: Map<string, GroupRoomAgent>;
  jobs: GroupAgentJob[];
  isGroupedWithPrev: boolean;
  isStreakEnd: boolean;
  isLatestOwn: boolean;
  quotedReply?: QuotedReplyRef | null;
  findActive?: boolean;
  deleting?: boolean;
  actionsOpen: boolean;
  onToggleActions: (messageId: string) => void;
  onCloseActions: (messageId: string) => void;
  tapbackOpen: boolean;
  onToggleTapbackPicker: (messageId: string) => void;
  onCloseTapbackPicker: (messageId: string) => void;
  onReact: (messageId: string, kind: TapbackKind) => void;
  onReply?: (ref: QuotedReplyRef) => void;
  canEdit?: boolean;
  onEdit?: (message: GroupMessage) => void;
  onJumpToMessage?: (targetId: string) => void;
  canDelete: boolean;
  onDelete: (message: GroupMessage) => void;
  onRemember: (message: GroupMessage, visibility: 'private' | 'room') => void;
  onRetryJob?: (job: GroupAgentJob) => void;
  onOpenSettingsTarget?: (target: 'account' | 'models') => void;
}) {
  const [copied, setCopied] = useState(false);
  const [savedScope, setSavedScope] = useState<'private' | 'room' | null>(null);
  const [statusAnnouncement, setStatusAnnouncement] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [activeToolIdx, setActiveToolIdx] = useState(0);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
  }, []);

  const isOptimistic = message.id.startsWith('optimistic:');
  const isSelf = isOptimistic || (Boolean(selfUserId) && message.sender_user_id === selfUserId);
  const label = getMessageLabel(message, membersByUser, agentsByOwnerAndId);
  const isAssistant = message.role === 'assistant';
  const isSystem = message.role === 'system';
  const canTapback = !isSystem && !isOptimistic && message.state === 'visible';
  const senderAgent = isAssistant
    ? agentsByOwnerAndId.get(`${message.sender_agent_owner_user_id}:${message.sender_agent_id}`)
    : undefined;
  const isEdited = typeof message.metadata?.edited_at === 'string';

  const tapbacks = useMemo(
    () => resolveMessageTapbacks(message.id, message.metadata),
    [message.id, message.metadata],
  );
  const tapbackSummaries = useMemo(
    () => summarizeTapbacks(tapbacks, selfUserId),
    [tapbacks, selfUserId],
  );
  const selfTapbackKinds = useMemo(
    () => getSelfTapbackKinds(tapbacks, selfUserId),
    [tapbacks, selfUserId],
  );
  const hasCornerTapback = isSelf && tapbackSummaries.length > 0;

  const handleOpenTapbackForRow = useCallback(() => {
    onToggleTapbackPicker(message.id);
  }, [message.id, onToggleTapbackPicker]);

  const handleCloseTapbackForRow = useCallback(() => {
    onCloseTapbackPicker(message.id);
  }, [message.id, onCloseTapbackPicker]);

  const handleReactForRow = useCallback((kind: TapbackKind) => {
    onReact(message.id, kind);
  }, [message.id, onReact]);

  const gestureHandlers = useTapbackGestures({
    enabled: canTapback,
    enableDoubleClick: true,
    onOpen: handleOpenTapbackForRow,
  });

  const handleCopyMessage = useCallback(() => {
    if (!message.content) return;
    void navigator.clipboard?.writeText(message.content).catch(() => undefined);
    setCopied(true);
    setStatusAnnouncement('Copied to clipboard');
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      setStatusAnnouncement('');
      copyTimerRef.current = null;
    }, 1400);
  }, [message.content]);

  const handleRememberClick = useCallback((visibility: 'private' | 'room') => {
    onRemember(message, visibility);
    setSavedScope(visibility);
    setStatusAnnouncement(visibility === 'private' ? 'Saved to private memory' : 'Saved to room memory');
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      setSavedScope((prev) => (prev === visibility ? null : prev));
      setStatusAnnouncement('');
      saveTimerRef.current = null;
    }, 1500);
  }, [message, onRemember]);

  const showEditInline = Boolean(isSelf && canEdit && onEdit);
  const showCopyInline = Boolean(!showEditInline && message.content);
  const showMetaHeader = !isGroupedWithPrev && !(isDesktopShell && isSelf && !isSystem);

  const hasReplyAction = Boolean(onReply);
  const hasThirdAction = Boolean((showEditInline && onEdit) || showCopyInline);
  const reactToolIdx = 0;
  const replyToolIdx = hasReplyAction ? 1 : -1;
  const thirdToolIdx = hasThirdAction ? (hasReplyAction ? 2 : 1) : -1;
  const moreToolIdx = 1 + (hasReplyAction ? 1 : 0) + (hasThirdAction ? 1 : 0);
  const safeActiveToolIdx = Math.min(activeToolIdx, moreToolIdx);

  const handleToolbarKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    const host = toolbarRef.current;
    if (!host) return;
    const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    if (buttons.length <= 1) return;
    const current = buttons.findIndex((btn) => btn === document.activeElement);
    let next = -1;
    if (event.key === 'ArrowRight') next = ((current >= 0 ? current : safeActiveToolIdx) + 1) % buttons.length;
    else if (event.key === 'ArrowLeft') next = ((current >= 0 ? current : safeActiveToolIdx) - 1 + buttons.length) % buttons.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = buttons.length - 1;
    if (next >= 0) {
      event.preventDefault();
      setActiveToolIdx(next);
      buttons[next]?.focus({ preventScroll: true });
    }
  }, [safeActiveToolIdx]);

  const toolbarButtons = canTapback ? (
    <div
      ref={toolbarRef}
      className="groups-msg-toolbar"
      role="toolbar"
      aria-label="Message actions"
      data-align={isSelf ? 'self' : 'other'}
      data-active={copied || savedScope || moreOpen ? 'true' : undefined}
      data-hidden-for-tapback={tapbackOpen ? 'true' : undefined}
      onKeyDown={handleToolbarKeyDown}
    >
      <ActionTooltip label="React" side="top" sideOffset={4}>
        <button
          type="button"
          className="groups-msg-action"
          tabIndex={safeActiveToolIdx === reactToolIdx ? 0 : -1}
          aria-label="React"
          aria-expanded={tapbackOpen}
          data-confirmed={selfTapbackKinds.size > 0 ? 'true' : undefined}
          onFocus={() => setActiveToolIdx(reactToolIdx)}
          onClick={() => {
            onCloseActions(message.id);
            onToggleTapbackPicker(message.id);
          }}
        >
          <SmilePlus size={14.5} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </ActionTooltip>

      {onReply ? (
        <ActionTooltip label="Reply" side="top" sideOffset={4}>
          <button
            type="button"
            className="groups-msg-action"
            tabIndex={safeActiveToolIdx === replyToolIdx ? 0 : -1}
            aria-label="Reply"
            onFocus={() => setActiveToolIdx(replyToolIdx)}
            onClick={() => {
              onCloseActions(message.id);
              onReply({
                id: message.id,
                author: label,
                excerpt: makeReplyExcerpt(message.content, { attachmentCount: message.attachments.length }),
              });
            }}
          >
            <CornerUpLeft size={14.5} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </ActionTooltip>
      ) : null}

      {showEditInline && onEdit ? (
        <ActionTooltip label="Edit" side="top" sideOffset={4}>
          <button
            type="button"
            className="groups-msg-action"
            tabIndex={safeActiveToolIdx === thirdToolIdx ? 0 : -1}
            aria-label="Edit message"
            onFocus={() => setActiveToolIdx(thirdToolIdx)}
            onClick={() => {
              onCloseActions(message.id);
              onEdit(message);
            }}
          >
            <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </ActionTooltip>
      ) : showCopyInline ? (
        <ActionTooltip label={copied ? 'Copied' : 'Copy'} side="top" sideOffset={4}>
          <button
            type="button"
            className="groups-msg-action"
            tabIndex={safeActiveToolIdx === thirdToolIdx ? 0 : -1}
            aria-label={copied ? 'Copied message' : 'Copy message'}
            data-confirmed={copied ? 'true' : undefined}
            onFocus={() => setActiveToolIdx(thirdToolIdx)}
            onClick={handleCopyMessage}
          >
            <span className="poly-confirm-icon" key={copied ? 'check' : 'copy'}>
              {copied ? <Check size={14.5} strokeWidth={1.9} aria-hidden="true" /> : <Copy size={14} strokeWidth={1.75} aria-hidden="true" />}
            </span>
          </button>
        </ActionTooltip>
      ) : null}

      <DropdownMenu open={moreOpen} onOpenChange={setMoreOpen}>
        <DropdownMenuTrigger asChild>
          <MenuTooltip label={savedScope ? 'Saved to memory' : 'More'} suppressed={moreOpen} side="top" sideOffset={4}>
            <button
              type="button"
              className="groups-msg-action"
              tabIndex={safeActiveToolIdx === moreToolIdx ? 0 : -1}
              aria-label="More actions"
              data-confirmed={savedScope ? 'true' : undefined}
              onFocus={() => setActiveToolIdx(moreToolIdx)}
            >
              {savedScope ? (
                <span className="poly-confirm-icon" key={`saved-${savedScope}`}>
                  <Check size={14.5} strokeWidth={1.9} aria-hidden="true" />
                </span>
              ) : (
                <MoreHorizontal size={15} strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>
          </MenuTooltip>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="bottom"
          align="end"
          sideOffset={6}
          collisionPadding={14}
          className="groups-msg-menu"
        >
          {showEditInline && message.content ? (
            <DropdownMenuItem
              onSelect={() => {
                onCloseActions(message.id);
                handleCopyMessage();
              }}
            >
              {copied ? <Check size={14} strokeWidth={1.8} className="mr-2" aria-hidden="true" /> : <Copy size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />}
              <span>{copied ? 'Copied' : 'Copy text'}</span>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            onSelect={() => {
              onCloseActions(message.id);
              handleRememberClick('private');
            }}
          >
            {savedScope === 'private' ? <Check size={14} strokeWidth={1.8} className="mr-2" aria-hidden="true" /> : <Brain size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />}
            <span>{savedScope === 'private' ? 'Saved to private memory' : 'Save to private memory'}</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              onCloseActions(message.id);
              handleRememberClick('room');
            }}
          >
            {savedScope === 'room' ? <Check size={14} strokeWidth={1.8} className="mr-2" aria-hidden="true" /> : <Users size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />}
            <span>{savedScope === 'room' ? 'Saved to room memory' : 'Save to room memory'}</span>
          </DropdownMenuItem>
          {canDelete ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="groups-msg-menu__danger"
                onSelect={() => {
                  onCloseActions(message.id);
                  onDelete(message);
                }}
              >
                <Trash2 size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
                <span>Delete message</span>
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <span className="sr-only" role="status" aria-live="polite">
        {statusAnnouncement}
      </span>
    </div>
  ) : null;

  return (
    <article
      ref={arrivalRef(arrival)}
      className="groups-message"
      data-group-msg-key={rowKey}
      data-group-msg-id={message.id}
      data-self={isSelf ? 'true' : undefined}
      data-system={isSystem ? 'true' : undefined}
      data-optimistic={isOptimistic ? 'true' : undefined}
      data-grouped={isGroupedWithPrev ? 'true' : undefined}
      data-streak-end={isStreakEnd ? 'true' : undefined}
      data-tapback-open={tapbackOpen ? 'true' : undefined}
      data-actions-open={actionsOpen ? 'true' : undefined}
      data-menu-open={moreOpen ? 'true' : undefined}
      data-find-active={findActive ? 'true' : undefined}
      data-deleting={deleting ? 'true' : undefined}
    >
      {!isSelf && toolbarButtons}
      {showMetaHeader && (
        <div className="groups-message__meta">
          {isDesktopShell && !isSelf && !isSystem && (
            isAssistant ? (
              <AgentOrb residentKey={message.sender_agent_id || label} size={16} />
            ) : (
              <span
                className="groups-author-dot"
                data-kind="member"
                data-color={senderAgent?.avatar_color || 'neutral'}
                aria-hidden="true"
              />
            )
          )}
          <span className="groups-message__author">{label}</span>
          {(() => {
            const fullTime = formatFullDateTime(message.created_at);
            const timeEl = (
              <time dateTime={message.created_at}>
                {formatTime(message.created_at)}
              </time>
            );
            return fullTime ? <ActionTooltip label={fullTime} side="top">{timeEl}</ActionTooltip> : timeEl;
          })()}
          {isEdited ? (() => {
            const editedTime = formatFullDateTime(String(message.metadata?.edited_at));
            const editedEl = <span className="poly-msg-edited">edited</span>;
            return editedTime ? <ActionTooltip label={`Edited ${editedTime}`} side="top">{editedEl}</ActionTooltip> : editedEl;
          })() : null}
        </div>
      )}
      <div
        className={`groups-message__bubble-row${isSelf ? ' groups-message__bubble-row--self' : ''}`}
      >
        {isSelf && !isSystem && (isDesktopShell || isGroupedWithPrev) && (
          <span className="groups-self-gutter">
            {isEdited && isDesktopShell ? (() => {
              const editedTime = formatFullDateTime(String(message.metadata?.edited_at));
              const editedEl = <span className="poly-msg-edited">edited</span>;
              return editedTime ? <ActionTooltip label={`Edited ${editedTime}`} side="top">{editedEl}</ActionTooltip> : editedEl;
            })() : null}
            {(() => {
              const fullTime = formatFullDateTime(message.created_at);
              const timeEl = (
                <time
                  className="groups-grouped-time"
                  dateTime={message.created_at}
                >
                  {formatTime(message.created_at)}
                </time>
              );
              return fullTime ? <ActionTooltip label={fullTime} side="top">{timeEl}</ActionTooltip> : timeEl;
            })()}
          </span>
        )}
        <div
          className={`poly-tapback-host ${isSelf ? 'poly-tapback-host--self' : 'poly-tapback-host--other'}${hasCornerTapback ? ' poly-tapback-host--has-corner' : ''}`}
        >
          {isSelf && toolbarButtons}
          <TapbackPicker
            open={tapbackOpen}
            align={isSelf ? 'right' : 'left'}
            selectedKinds={selfTapbackKinds}
            onSelect={handleReactForRow}
            onClose={handleCloseTapbackForRow}
          />
          {hasCornerTapback && (
            <TapbackBadges
              summaries={tapbackSummaries}
              placement="corner"
              align="right"
              onToggleKind={handleReactForRow}
            />
          )}
          <div
            className="groups-message__body"
            data-assistant={isAssistant ? 'true' : undefined}
            {...gestureHandlers}
            onClick={(event) => {
              if (isSystem || message.state !== 'visible') return;
              const target = event.target as HTMLElement | null;
              if (target?.closest('a, button, img, video, pre, code')) return;
              const isTouchOrNarrow =
                typeof window !== 'undefined'
                && (window.innerWidth <= 767 || Boolean(window.matchMedia?.('(hover: none), (pointer: coarse)').matches));
              if (isTouchOrNarrow) {
                onToggleActions(message.id);
              }
            }}
          >
            {quotedReply && message.state === 'visible' && !isSystem ? (
              <MessageReplyQuote
                reply={quotedReply}
                align={isSelf ? 'right' : 'left'}
                onJump={onJumpToMessage}
              />
            ) : null}
            {message.state === 'deleted' ? (
              <em>Message deleted</em>
            ) : isSystem ? (
              message.content
            ) : message.content ? (
              <RichBody source={message.content} messageId={message.id} suppressArtifactFences />
            ) : null}
            {message.attachments.length > 0 && (
              <div className="groups-attachments">
                {isDesktopShell
                  ? (() => {
                      type AttEntry = (typeof message.attachments)[number];
                      type AttRun =
                        | { kind: 'gallery'; key: string; items: MediaLightboxItem[] }
                        | { kind: 'single'; key: string; att: AttEntry; index: number };

                      const runs: AttRun[] = [];
                      message.attachments.forEach((att, index) => {
                        if (isCanonicalAttachment(att) && (att.kind === 'image' || att.kind === 'video') && att.preview?.url) {
                          const rawDuration = att.metadata?.duration ?? att.metadata?.durationSeconds ?? att.metadata?.duration_seconds;
                          const visual: MediaLightboxItem = {
                            id: att.id,
                            kind: att.kind,
                            src: att.preview.url,
                            poster: att.preview.thumbnailUrl,
                            alt: att.name,
                            title: att.name,
                            filename: att.name,
                            sizeBytes: att.sizeBytes,
                            mimeType: att.mimeType,
                            createdAt: message.created_at,
                            width: typeof att.metadata?.width === 'number' ? att.metadata.width : undefined,
                            height: typeof att.metadata?.height === 'number' ? att.metadata.height : undefined,
                            durationHint: typeof rawDuration === 'number' && rawDuration > 0 ? rawDuration : undefined,
                          };
                          const prevRun = runs[runs.length - 1];
                          if (prevRun && prevRun.kind === 'gallery') {
                            prevRun.items.push(visual);
                          } else {
                            runs.push({ kind: 'gallery', key: `gallery-${att.id || index}`, items: [visual] });
                          }
                          return;
                        }
                        runs.push({
                          kind: 'single',
                          key: isCanonicalAttachment(att) ? att.id : `${att.path}-${index}`,
                          att,
                          index,
                        });
                      });

                      return runs.map((run) => {
                        if (run.kind === 'gallery') {
                          return <MediaGalleryGrid key={run.key} items={run.items} />;
                        }
                        return isCanonicalAttachment(run.att) ? (
                          <DurableAttachment key={run.key} initial={run.att} />
                        ) : (
                          <a key={run.key} href="#" onClick={(event) => { event.preventDefault(); void openLegacyGroupAttachment((run.att as { path?: string }).path); }}>
                            <Paperclip size={12} /> {run.att.name}
                          </a>
                        );
                      });
                    })()
                  : message.attachments.map((attachment, index) => isCanonicalAttachment(attachment)
                    ? <DurableAttachment key={attachment.id} initial={attachment} />
                    : (
                      <a key={`${attachment.path}-${index}`} href="#" onClick={(event) => { event.preventDefault(); void openLegacyGroupAttachment(attachment.path); }}>
                        <Paperclip size={12} /> {attachment.name}
                      </a>
                    ))}
              </div>
            )}
          </div>
          {!isSelf && tapbackSummaries.length > 0 && (
            <TapbackBadges
              summaries={tapbackSummaries}
              placement="inline"
              align="left"
              onToggleKind={handleReactForRow}
              onOpenPicker={canTapback ? handleOpenTapbackForRow : undefined}
            />
          )}
        </div>
      </div>
      {isSelf && isLatestOwn && (
        <div
          className="groups-delivery-status"
          data-state={isOptimistic ? 'sending' : 'delivered'}
          aria-live="polite"
        >
          {isOptimistic ? 'Sending…' : 'Delivered'}
        </div>
      )}
      {jobs.map((job) => (
        <JobCard
          key={job.id}
          job={job}
          agentsByOwnerAndId={agentsByOwnerAndId}
          onRetry={onRetryJob}
          onOpenSettingsTarget={onOpenSettingsTarget}
        />
      ))}
    </article>
  );
});

function JobCard({
  job,
  agentsByOwnerAndId,
  onRetry,
  onOpenSettingsTarget,
}: {
  job: GroupAgentJob;
  agentsByOwnerAndId: Map<string, GroupRoomAgent>;
  onRetry?: (job: GroupAgentJob) => void;
  onOpenSettingsTarget?: (target: 'account' | 'models') => void;
}) {
  const agent = agentsByOwnerAndId.get(`${job.agent_owner_user_id}:${job.agent_id}`);
  const title = agent?.display_name || (isGroupModelAgentId(job.agent_id) ? getChatModelLabel(extractGroupModelId(job.agent_id) || job.agent_id) : job.agent_id);
  const isFailed = job.status === 'failed';
  const isQueued = job.status === 'queued';
  const isRunning = job.status === 'running';
  const reason = typeof job.metadata?.reason === 'string' ? job.metadata.reason : '';
  const errorText = job.error || '';
  const isCreditReason = reason === 'insufficient_credits' || reason === 'plan_required';
  const isKeyReason = reason === 'missing_api_key';
  const mentionsCredit = /credit|plan/i.test(errorText);
  const mentionsKey = /openrouter|key/i.test(errorText);
  const needsCreditsOrKey = isFailed && (isCreditReason || isKeyReason || mentionsCredit || mentionsKey);

  return (
    <div className="groups-job-card" data-status={job.status} role="status" aria-live="polite">
      <AgentOrb residentKey={job.agent_id} size={16} working={isRunning} />
      <span className="groups-job-card__copy">
        <span className="groups-job-card__headline">
          {isFailed
            ? `${title} could not reply`
            : isQueued
              ? `${title} · Waiting…`
              : `${title} is replying`}
          {isRunning && (
            <span className="groups-job-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          )}
        </span>
        {job.error && <small>{job.error}</small>}
      </span>
      {isFailed && (
        <span className="groups-job-card__actions">
          {needsCreditsOrKey && onOpenSettingsTarget && (
            isKeyReason ? (
              <>
                <button
                  type="button"
                  className="groups-job-card__btn"
                  onClick={() => onOpenSettingsTarget('models')}
                >
                  Connect key
                </button>
                <button
                  type="button"
                  className="groups-job-card__btn"
                  onClick={() => onOpenSettingsTarget('account')}
                >
                  Add credits
                </button>
              </>
            ) : isCreditReason ? (
              <>
                <button
                  type="button"
                  className="groups-job-card__btn"
                  onClick={() => onOpenSettingsTarget('account')}
                >
                  {reason === 'plan_required' ? 'Manage plan' : 'Add credits'}
                </button>
                <button
                  type="button"
                  className="groups-job-card__btn"
                  onClick={() => onOpenSettingsTarget('models')}
                >
                  Connect key
                </button>
              </>
            ) : mentionsCredit && mentionsKey ? (
              <>
                <button
                  type="button"
                  className="groups-job-card__btn"
                  onClick={() => onOpenSettingsTarget('account')}
                >
                  Credits &amp; keys
                </button>
                <button
                  type="button"
                  className="groups-job-card__btn"
                  onClick={() => onOpenSettingsTarget('models')}
                >
                  Connect key
                </button>
              </>
            ) : mentionsKey ? (
              <button
                type="button"
                className="groups-job-card__btn"
                onClick={() => onOpenSettingsTarget('models')}
              >
                Connect key
              </button>
            ) : (
              <button
                type="button"
                className="groups-job-card__btn"
                onClick={() => onOpenSettingsTarget('account')}
              >
                Add credits
              </button>
            )
          )}
          {onRetry && (
            <button
              type="button"
              className="groups-job-card__btn groups-job-card__btn--primary"
              onClick={() => onRetry(job)}
              aria-label={`Retry ${title}`}
            >
              <RotateCcw size={11} aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}
        </span>
      )}
    </div>
  );
}

function MembersPanel({
  members,
  onlineUserIds,
  isManager,
  selfUserId,
  onRemove,
  onReveal,
}: {
  members: GroupRoomMember[];
  onlineUserIds: Set<string>;
  isManager: boolean;
  selfUserId: string;
  onRemove: (targetUserId: string) => void;
  onReveal: (targetUserId: string) => void;
}) {
  const [showPastMembers, setShowPastMembers] = useState(false);
  const activeMembers = useMemo(() => members.filter((m) => m.state === 'active'), [members]);
  const pastMembers = useMemo(() => members.filter((m) => m.state !== 'active'), [members]);

  return (
    <div className="groups-panel">
      <PanelHeader icon={<Users size={15} />} title="Members" count={activeMembers.length} />
      <div className="groups-panel-list">
        {activeMembers.map((member) => (
          <div key={member.id} className="groups-member-row" data-state={member.state}>
            <span className="groups-presence" data-online={onlineUserIds.has(member.user_id) ? 'true' : undefined} />
            <div className="groups-row-copy">
              <strong>{groupMemberDisplayName(member)}</strong>
              <small>{capitalizeLabel(member.role)}</small>
            </div>
            {isManager && member.user_id !== selfUserId && (
              <div className="groups-row-actions">
                {!member.can_see_history_before_join && (
                  <ActionTooltip label="Reveal earlier history" side="left">
                    <button type="button" onClick={() => onReveal(member.user_id)} aria-label="Reveal history">
                      <Shield size={13} />
                    </button>
                  </ActionTooltip>
                )}
                <ActionTooltip label="Remove member" side="left">
                  <button type="button" onClick={() => onRemove(member.user_id)} aria-label="Remove member">
                    <X size={13} />
                  </button>
                </ActionTooltip>
              </div>
            )}
          </div>
        ))}
      </div>
      {pastMembers.length > 0 && (
        <div className="groups-panel-section">
          <button
            type="button"
            className="groups-panel-disclosure"
            aria-expanded={showPastMembers}
            onClick={() => setShowPastMembers((v) => !v)}
          >
            <span>Past members ({pastMembers.length})</span>
            <ChevronDown
              size={13}
              className="groups-panel-disclosure__caret"
              data-open={showPastMembers ? 'true' : undefined}
              aria-hidden="true"
            />
          </button>
          <div
            className="groups-disclosure-body"
            data-open={showPastMembers ? 'true' : 'false'}
            aria-hidden={!showPastMembers}
            ref={(el) => {
              if (el) el.inert = !showPastMembers;
            }}
          >
            <div className="groups-disclosure-body__inner">
              <div className="groups-panel-list">
                {pastMembers.map((member) => (
                  <div key={member.id} className="groups-member-row" data-state={member.state}>
                    <span className="groups-presence" />
                    <div className="groups-row-copy">
                      <strong>{groupMemberDisplayName(member)}</strong>
                      <small>{capitalizeLabel(member.role)} · {member.state}</small>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AgentsPanel({
  userId,
  isManager,
  agents,
  roomAgents,
  membersByUser,
  selectedAgentId,
  selectedModelId,
  mentionPolicy,
  onSelectAgent,
  onSelectModel,
  onMentionPolicy,
  onAddAgent,
  onAddModel,
  onUpdatePolicy,
  onRemove,
}: {
  userId: string;
  isManager: boolean;
  agents: { id: string; name: string }[];
  roomAgents: GroupRoomAgent[];
  membersByUser: Map<string, GroupRoomMember>;
  selectedAgentId: string;
  selectedModelId: string;
  mentionPolicy: GroupRoomAgent['mention_policy'];
  onSelectAgent: (id: string) => void;
  onSelectModel: (id: string) => void;
  onMentionPolicy: (policy: GroupRoomAgent['mention_policy']) => void;
  onAddAgent: () => void;
  onAddModel: (modelId?: string, policy?: GroupRoomAgent['mention_policy']) => void;
  onUpdatePolicy: (agent: GroupRoomAgent, policy: GroupRoomAgent['mention_policy']) => void;
  onRemove: (agent: GroupRoomAgent) => void;
}) {
  const [addKind, setAddKind] = useState<'model' | 'companion'>('model');
  const [showAdvancedAdd, setShowAdvancedAdd] = useState(false);
  const addKindMark = useSlidingMark<HTMLDivElement>(':scope > button[role="tab"][aria-selected="true"]');
  const activeRoomAgents = roomAgents.filter((agent) => agent.state === 'active');
  const seatedIds = new Set(activeRoomAgents.map((a) => a.agent_id.toLowerCase()));
  const duplicateAgentIds = new Set<string>();
  const idCounts = new Map<string, number>();
  for (const a of activeRoomAgents) {
    idCounts.set(a.agent_id, (idCounts.get(a.agent_id) ?? 0) + 1);
    if ((idCounts.get(a.agent_id) ?? 0) > 1) duplicateAgentIds.add(a.agent_id);
  }

  const companionOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ id: string; name: string }> = [];
    for (const b of BUILT_IN_GROUP_COMPANIONS) {
      seen.add(b.id);
      out.push(b);
    }
    for (const a of agents) {
      if (a.id === 'observer' || a.id === 'guardian' || seen.has(a.id)) continue;
      seen.add(a.id);
      out.push({ id: a.id, name: a.name });
    }
    return out;
  }, [agents]);

  return (
    <div className="groups-panel">
      <PanelHeader icon={<Cpu size={15} />} title="Seated minds" count={activeRoomAgents.length} />

      {activeRoomAgents.length === 0 ? (
        <div className="groups-panel-empty">No minds seated in this room yet.</div>
      ) : (
        <div className="groups-panel-list">
          {activeRoomAgents.map((agent) => {
            const isModel = isGroupModelAgentId(agent.agent_id);
            const isOwner = agent.owner_user_id === userId;
            const canRemove = isOwner || isManager;
            const displayLabel = groupParticipantDisplayLabel(
              agent,
              membersByUser.get(agent.owner_user_id),
              duplicateAgentIds.has(agent.agent_id),
            );
            return (
              <div key={agent.id} className="groups-agent-row">
                <AgentOrb residentKey={agent.agent_id} size={26} />
                <div className="groups-row-copy">
                  <strong>{displayLabel}</strong>
                  <small>
                    {isModel ? 'Model' : 'Companion'} · {agent.mention_policy === 'members' ? 'Everyone may tag' : agent.mention_policy === 'blocked' ? 'No summons' : 'Owner only'}
                  </small>
                  {isOwner && (
                    <Select
                      value={agent.mention_policy}
                      onValueChange={(value) => onUpdatePolicy(agent, value as GroupRoomAgent['mention_policy'])}
                    >
                      <SelectTrigger
                        className="groups-select-trigger groups-agent-policy-trigger"
                        aria-label={`Mention policy for ${displayLabel}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent sideOffset={4} className="groups-select-content">
                        <SelectItem value="members">Everyone may tag</SelectItem>
                        <SelectItem value="owner">Owner only</SelectItem>
                        <SelectItem value="blocked">No summons</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </div>
                {canRemove && (
                  <ActionTooltip label={`Remove ${displayLabel}`} side="left">
                    <button
                      type="button"
                      className="groups-agent-row__remove"
                      onClick={() => onRemove(agent)}
                      aria-label={`Remove ${agent.display_name}`}
                    >
                      <X size={13} />
                    </button>
                  </ActionTooltip>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="groups-panel-section">
        <div className="groups-panel-section__head">
          <span>Add a mind</span>
        </div>

        <div
          ref={addKindMark}
          className="groups-add-segmented"
          role="tablist"
          aria-label="Add participant type"
          onKeyDown={(event) => {
            const tabs = Array.from(
              event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="tab"]'),
            );
            const idx = tabs.findIndex((t) => t === document.activeElement);
            if (idx < 0 || tabs.length <= 1) return;
            let next = -1;
            if (event.key === 'ArrowRight') next = (idx + 1) % tabs.length;
            else if (event.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
            else if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = tabs.length - 1;
            if (next >= 0) {
              event.preventDefault();
              tabs[next]?.focus({ preventScroll: true });
              tabs[next]?.click();
            }
          }}
        >
          <button
            type="button"
            role="tab"
            tabIndex={addKind === 'model' ? 0 : -1}
            aria-selected={addKind === 'model'}
            data-active={addKind === 'model' ? 'true' : undefined}
            onClick={() => setAddKind('model')}
          >
            Models
          </button>
          <button
            type="button"
            role="tab"
            tabIndex={addKind === 'companion' ? 0 : -1}
            aria-selected={addKind === 'companion'}
            data-active={addKind === 'companion' ? 'true' : undefined}
            onClick={() => setAddKind('companion')}
          >
            Companions
          </button>
        </div>

        {addKind === 'model' ? (
          <>
            <div className="groups-quick-models" aria-label="Quick add flagship models">
              {QUICK_ROOM_MODELS.map((model) => {
                const participantId = makeGroupModelAgentId(model.id);
                const seated = seatedIds.has(participantId.toLowerCase());
                return (
                  <button
                    key={model.id}
                    type="button"
                    className="groups-quick-model-chip"
                    data-seated={seated ? 'true' : undefined}
                    disabled={seated}
                    onClick={() => onAddModel(model.id, 'members')}
                  >
                    <AgentOrb residentKey={participantId} size={14} />
                    <span>{model.label}</span>
                    {seated && (
                      <span className="poly-confirm-icon" key="seated-check">
                        <Check size={11} className="groups-seat-chip__check" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="groups-panel-disclosure"
              aria-expanded={showAdvancedAdd}
              onClick={() => setShowAdvancedAdd((open) => !open)}
            >
              <span>All models &amp; mention policy</span>
              <ChevronDown
                size={13}
                className="groups-panel-disclosure__caret"
                data-open={showAdvancedAdd ? 'true' : undefined}
                aria-hidden="true"
              />
            </button>

            <div
              className="groups-disclosure-body"
              data-open={showAdvancedAdd ? 'true' : 'false'}
              aria-hidden={!showAdvancedAdd}
              ref={(el) => {
                if (el) el.inert = !showAdvancedAdd;
              }}
            >
              <div className="groups-disclosure-body__inner">
                <div className="groups-agent-add">
                  <Select value={selectedModelId} onValueChange={onSelectModel}>
                    <SelectTrigger className="groups-select-trigger" aria-label="All frontier models">
                      <SelectValue placeholder="All frontier models…" />
                    </SelectTrigger>
                    <SelectContent sideOffset={4} className="groups-select-content">
                      {CHAT_MODEL_OPTIONS.map((model) => (
                        <SelectItem key={model.id} value={model.id}>{model.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select value={mentionPolicy} onValueChange={(v) => onMentionPolicy(v as GroupRoomAgent['mention_policy'])}>
                    <SelectTrigger className="groups-select-trigger" aria-label="Mention policy">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent sideOffset={4} className="groups-select-content">
                      <SelectItem value="members">Members may mention</SelectItem>
                      <SelectItem value="owner">Owner only</SelectItem>
                      <SelectItem value="blocked">No summons</SelectItem>
                    </SelectContent>
                  </Select>
                  <button type="button" className="groups-chip-button" onClick={() => onAddModel()} disabled={!selectedModelId}>
                    <Plus size={13} /> Add model
                  </button>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="groups-agent-add">
            <Select value={selectedAgentId} onValueChange={onSelectAgent}>
              <SelectTrigger className="groups-select-trigger" aria-label="Companion">
                <SelectValue placeholder="Select companion…" />
              </SelectTrigger>
              <SelectContent sideOffset={4} className="groups-select-content">
                {companionOptions.map((agent) => (
                  <SelectItem key={agent.id} value={agent.id}>{agent.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={mentionPolicy} onValueChange={(v) => onMentionPolicy(v as GroupRoomAgent['mention_policy'])}>
              <SelectTrigger className="groups-select-trigger" aria-label="Mention policy">
                <SelectValue />
              </SelectTrigger>
              <SelectContent sideOffset={4} className="groups-select-content">
                <SelectItem value="members">Members may mention</SelectItem>
                <SelectItem value="owner">Owner only</SelectItem>
                <SelectItem value="blocked">No summons</SelectItem>
              </SelectContent>
            </Select>
            <button type="button" className="groups-chip-button" onClick={onAddAgent} disabled={!selectedAgentId}>
              <Plus size={13} /> Add companion
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function MemoryPanel({
  candidates,
  onReview,
}: {
  candidates: { id: string; content: string; visibility: 'private' | 'room'; status: string }[];
  onReview: (candidateId: string, action: 'approve' | 'reject') => void;
}) {
  return (
    <div className="groups-panel">
      <PanelHeader icon={<Brain size={15} />} title="Memory" count={candidates.length || undefined} />
      {candidates.length === 0 && <div className="groups-panel-empty">No memory candidates yet. Save a message from its More menu.</div>}
      {candidates.map((candidate) => (
        <div key={candidate.id} className="groups-memory-row" data-status={candidate.status}>
          <small>{capitalizeLabel(candidate.visibility)} · {candidate.status}</small>
          <p>{candidate.content}</p>
          {candidate.status === 'pending' && (
            <div className="groups-row-actions">
              <ActionTooltip label="Approve memory" side="top">
                <button type="button" onClick={() => onReview(candidate.id, 'approve')} aria-label="Approve memory">
                  <Check size={13} />
                </button>
              </ActionTooltip>
              <ActionTooltip label="Dismiss memory" side="top">
                <button type="button" onClick={() => onReview(candidate.id, 'reject')} aria-label="Dismiss memory">
                  <X size={13} />
                </button>
              </ActionTooltip>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function SettingsPanel({
  roomTitle,
  canRename,
  replyMode,
  effectiveReplyMode,
  onReplyModeChange,
  onRename,
  muted,
  inviteHandle,
  inviteUrl,
  inviteCopied,
  onInviteHandle,
  onInvite,
  onCopyInvite,
  onToggleMute,
  onLeave,
}: {
  roomTitle: string;
  canRename: boolean;
  replyMode: GroupReplyMode;
  effectiveReplyMode: EffectiveGroupReplyMode;
  onReplyModeChange: (mode: GroupReplyMode) => void;
  onRename: (nextTitle: string) => Promise<boolean>;
  muted: boolean;
  inviteHandle: string;
  inviteUrl: string | null;
  inviteCopied: boolean;
  onInviteHandle: (value: string) => void;
  onInvite: () => void;
  onCopyInvite: () => void;
  onToggleMute: () => void;
  onLeave: () => void;
}) {
  const [titleDraft, setTitleDraft] = useState(roomTitle);
  const [savingTitle, setSavingTitle] = useState(false);
  const [savedTitle, setSavedTitle] = useState(false);

  useEffect(() => {
    setTitleDraft(roomTitle);
    setSavedTitle(false);
  }, [roomTitle]);

  const titleChanged = titleDraft.trim().length > 0 && titleDraft.trim() !== roomTitle.trim();

  const submitRename = async () => {
    if (!titleChanged || savingTitle) return;
    setSavingTitle(true);
    const ok = await onRename(titleDraft.trim());
    setSavingTitle(false);
    if (ok) {
      setSavedTitle(true);
      window.setTimeout(() => setSavedTitle(false), 1800);
    }
  };

  return (
    <div className="groups-panel">
      <PanelHeader icon={<LinkIcon size={16} />} title="Room" />
      {canRename && (
        <div className="groups-rename-form">
          <div className="groups-invite-box groups-rename-form__row">
            <input
              value={titleDraft}
              onChange={(event) => {
                setTitleDraft(event.target.value);
                setSavedTitle(false);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void submitRename();
                }
              }}
              placeholder="Room name"
              aria-label="Rename room"
              maxLength={80}
            />
            <button
              type="button"
              className="groups-chip-button"
              disabled={!titleChanged || savingTitle}
              onClick={() => void submitRename()}
            >
              {savingTitle ? 'Saving…' : 'Save'}
            </button>
          </div>
          {savedTitle && (
            <span className="groups-rename-form__status" role="status">
              <Check size={12} aria-hidden="true" /> Room name updated
            </span>
          )}
        </div>
      )}
      {canRename && (
        <div className="groups-settings-mode">
          <span className="groups-settings-mode__label" id="groups-reply-mode-label">
            Reply behavior
          </span>
          <Select value={replyMode} onValueChange={(v) => onReplyModeChange(v as GroupReplyMode)}>
            <SelectTrigger
              id="groups-reply-mode-select"
              className="groups-select-trigger"
              aria-labelledby="groups-reply-mode-label"
              aria-label="Room reply behavior"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent sideOffset={4} className="groups-select-content">
              <SelectItem value="auto">
                Auto ({effectiveReplyMode === 'natural' ? 'Natural solo' : 'Mentions with friends'})
              </SelectItem>
              <SelectItem value="natural">Natural — minds reply when helpful</SelectItem>
              <SelectItem value="roundtable">Roundtable — bounded multi-mind turns</SelectItem>
              <SelectItem value="mentions">Mentions only — @name or @everyone</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
      {canRename && (
        <>
          <div className="groups-invite-box">
            <input
              value={inviteHandle}
              onChange={(event) => onInviteHandle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && inviteHandle.trim()) {
                  event.preventDefault();
                  onInvite();
                }
              }}
              placeholder="@handle"
              aria-label="Invite handle"
            />
            <button
              type="button"
              className="groups-chip-button"
              disabled={!inviteHandle.trim()}
              onClick={onInvite}
            >
              <LinkIcon size={13} /> Invite
            </button>
          </div>
          {inviteUrl && (
            <button
              type="button"
              className="groups-copy-url"
              data-copied={inviteCopied ? 'true' : undefined}
              onClick={onCopyInvite}
            >
              <span className="poly-confirm-icon" key={inviteCopied ? 'check' : 'copy'}>
                {inviteCopied ? <Check size={13} /> : <Copy size={13} />}
              </span>
              <span>{inviteCopied ? 'Invite link copied' : inviteUrl}</span>
            </button>
          )}
        </>
      )}
      <button type="button" className="groups-settings-row" onClick={onToggleMute}>
        {muted ? <BellOff size={14} /> : <Bell size={14} />}
        {muted ? 'Muted' : 'Notifications on'}
      </button>
      <button type="button" className="groups-settings-row groups-settings-row--danger" onClick={onLeave}>
        <LogOut size={14} /> Leave room
      </button>
    </div>
  );
}

function PanelHeader({ icon, title, count }: { icon: ReactNode; title: string; count?: number }) {
  return (
    <div className="groups-panel__header">
      {icon}
      <h2>{title}</h2>
      {typeof count === 'number' && count > 0 ? (
        <span className="groups-panel__count">{count}</span>
      ) : null}
    </div>
  );
}

function getMessageLabel(
  message: GroupMessage,
  membersByUser: Map<string, GroupRoomMember>,
  agentsByOwnerAndId: Map<string, GroupRoomAgent>,
): string {
  if (message.role === 'system') return 'Room';
  if (message.role === 'assistant') {
    const agent = agentsByOwnerAndId.get(`${message.sender_agent_owner_user_id}:${message.sender_agent_id}`);
    const owner = message.sender_agent_owner_user_id ? membersByUser.get(message.sender_agent_owner_user_id) : null;
    if (agent) {
      return groupParticipantDisplayLabel(agent, owner);
    }
    if (isGroupModelAgentId(message.sender_agent_id)) {
      const modelId = extractGroupModelId(message.sender_agent_id);
      return modelId ? getChatModelLabel(modelId) : 'Model';
    }
    return `${message.sender_agent_id || 'Companion'} · former owner`;
  }
  if (!message.sender_user_id) return 'Former member';
  return groupMemberDisplayName(membersByUser.get(message.sender_user_id));
}

function formatTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(value));
}

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  MessageSquare,
  MessageSquareText,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { toast } from '@/hooks/use-toast';
import { isAnonymousUser } from '@/lib/accessTier';
import { safeRedirectHttps } from '@/lib/safeUrl';
import {
  BILLING_MESSAGES_NUMBER,
  IMESSAGE_HOME_URL,
  messagesLinkUrl,
  messagesOpenUrl,
  type IMessageWebTab,
} from '@/lib/imessageBilling';
import {
  formatIMessageLinkCode,
  IMESSAGE_LINK_CODE_PATTERN,
  imessageLinkErrorMessage,
} from '@/lib/imessageLink';
import {
  FALLBACK_CHAT_PROVIDERS,
  FALLBACK_MEDIA_PROVIDERS,
  IMessageHubError,
  buildDiscussInChatPrompt,
  cancelIMessageReminder,
  createIMessageMcpServer,
  createIMessageNote,
  deleteIMessageChatProvider,
  deleteIMessageDrop,
  deleteIMessageLibraryItem,
  deleteIMessageMcpServer,
  deleteIMessageMediaProvider,
  deleteIMessageNote,
  downloadIMessageMemoryBackup,
  fetchIMessageBootstrap,
  fetchIMessageLibrary,
  fetchIMessageRoutines,
  isAuthOnlyMediaPath,
  isChecklistLibraryItem,
  isNoteLibraryItem,
  isSafeIMessageMediaPath,
  isVideoLibraryItem,
  normalizeChecklist,
  openIMessageMediaFile,
  normalizeIMessageTab,
  queueChatPrefill,
  refreshIMessageMcpServer,
  resolveBootstrapMinds,
  resolveIMessagePublicUrl,
  saveIMessageChatProvider,
  saveIMessageMediaProvider,
  sendIMessageDropNow,
  sendIMessageLibraryItemToPhone,
  setIMessagePrimaryAgent,
  startIMessageOpenRouterConnect,
  syncIMessageWebMinds,
  unlinkIMessageAccount,
  updateIMessageBillingModel,
  updateIMessageDrop,
  updateIMessageMcpServer,
  updateIMessageNote,
  updateIMessageQuietHours,
  type IMessageBootstrap,
  type IMessageChecklistItem,
  type IMessageDropCadence,
  type IMessageDropMediaMix,
  type IMessageDropRoutine,
  type IMessageLibraryCounts,
  type IMessageLibraryItem,
  type IMessageLibraryTab,
  type IMessageRoutinesResponse,
} from '@/lib/imessageHub';
import { IMessageMediaThumb } from '@/components/imessage/IMessageMediaThumb';
import { AgentDot, SettingsPage } from '@/components/settings/SettingsPage';
import { ConfirmDialog } from '@/components/settings/FormControls';
import { useClock } from '@/components/settings/useClock';
import { BusyMark, LOADING_REVEAL_DELAY_MS } from '@/components/shell/LoadingLanguage';
import { RailGlyphMark } from '@/components/shell/rails/AgentsRail';
import '@/styles/shell-secondary.css';
import '@/styles/imessage-hub.css';

const HUB_TABS: ReadonlyArray<{ id: IMessageWebTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'library', label: 'Library' },
  { id: 'routines', label: 'Routines' },
  { id: 'setup', label: 'Setup' },
];

const LIBRARY_FILTERS: ReadonlyArray<{ id: IMessageLibraryTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'docs', label: 'Docs' },
  { id: 'sketches', label: 'Sketches' },
  { id: 'media', label: 'Media' },
  { id: 'notes', label: 'Notes' },
];

const CHAT_PROVIDER_ORDER = ['anthropic', 'openai', 'gemini', 'xai', 'openrouter'] as const;
const CUSTOM_MODEL_VALUE = '__custom__';
const VISIBILITY_REFRESH_COOLDOWN_MS = 4000;
const SEARCH_DEBOUNCE_MS = 220;
const DEFAULT_LINE_DISPLAY = '+1 (415) 823-4581';

const KEY_PLACEHOLDERS: Record<string, string> = {
  anthropic: 'sk-ant-…',
  openai: 'sk-…',
  gemini: 'AIza…',
  xai: 'xai-…',
  openrouter: 'sk-or-v1-…',
  fal: 'key_id:key_secret…',
};

const CADENCE_OPTIONS: ReadonlyArray<{ value: IMessageDropCadence; label: string }> = [
  { value: 'daily', label: 'Daily' },
  { value: 'twice_daily', label: 'Twice daily' },
  { value: 'every_2_days', label: 'Every 2 days' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'custom_hours', label: 'Custom interval' },
];

const MEDIA_MIX_OPTIONS: ReadonlyArray<{ value: IMessageDropMediaMix; label: string }> = [
  { value: 'rich', label: 'Balanced mix' },
  { value: 'photos', label: 'Photos' },
  { value: 'scans', label: 'Archive scans' },
  { value: 'videos', label: 'Videos' },
  { value: 'cards', label: 'Visual cards' },
  { value: 'creative_ai', label: 'Generated art' },
];

const COMMON_TIMEZONES = [
  'America/Los_Angeles',
  'America/Denver',
  'America/Phoenix',
  'America/Chicago',
  'America/New_York',
  'America/Anchorage',
  'Pacific/Honolulu',
  'America/Toronto',
  'America/Vancouver',
  'Europe/London',
  'Europe/Dublin',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Amsterdam',
  'Europe/Stockholm',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Australia/Sydney',
  'Pacific/Auckland',
  'UTC',
];

const KIND_LABELS: Record<string, string> = {
  card: 'Card',
  deck: 'Deck',
  reader_pdf: 'PDF',
  pdf_brief: 'PDF',
  motion: 'Motion',
  scan: 'Scan',
  photo: 'Photo',
  archive_video: 'Video',
  ai_image: 'Image',
  ai_video: 'Video',
  keepsake: 'Keepsake',
  invite: 'Invite',
  artifact: 'Page',
  sketch: 'Sketch',
  note: 'Note',
  list: 'Checklist',
  video: 'Video',
  image: 'Photo',
};

const MEDIA_LIKE_KINDS = new Set([
  'photo',
  'image',
  'media',
  'video',
  'archive_video',
  'ai_image',
  'ai_video',
  'motion',
  'scan',
  'sketch',
  'keepsake',
  'card',
]);

function formatKindLabel(item: IMessageLibraryItem): string {
  if (isChecklistLibraryItem(item)) return 'Checklist';
  const raw = String(item.kind ?? item.type ?? 'item').trim().toLowerCase();
  return KIND_LABELS[raw] || raw.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

function formatRelativeDate(iso?: string | null): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec >= -30 && diffSec < 60) return 'Just now';
  if (diffSec >= 60 && diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec >= 3600 && diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec >= 86400 && diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d ago`;
  try {
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

function formatDueDate(iso?: string | null): string {
  if (!iso) return 'Scheduled';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  try {
    return new Date(ts).toLocaleString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function formatHourLabel(hour: number, minute = 0): string {
  const h = ((hour % 24) + 24) % 24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const mm = String(Math.max(0, Math.min(59, minute))).padStart(2, '0');
  return `${h12}:${mm} ${suffix}`;
}

function formatDropSchedule(drop: IMessageDropRoutine): string {
  if (drop.cadenceLabel) return drop.cadenceLabel;
  if (drop.cadence === 'custom_hours' && drop.intervalHours) {
    return `Every ${drop.intervalHours}h`;
  }
  const label = CADENCE_OPTIONS.find((opt) => opt.value === drop.cadence)?.label ?? 'Scheduled';
  if (drop.cadence === 'custom_hours') return label;
  return `${label} · ${formatHourLabel(drop.preferredHour, drop.preferredMinute)}`;
}

function formatThemeLabel(raw: string): string {
  const acronyms: Record<string, string> = {
    uap: 'UAP',
    ufo: 'UFO',
    ai: 'AI',
    pdf: 'PDF',
    cia: 'CIA',
    fbi: 'FBI',
    nasa: 'NASA',
    foia: 'FOIA',
  };
  return raw
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word, index) => {
      const hit = acronyms[word.toLowerCase()];
      if (hit) return hit;
      return index === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word;
    })
    .join(' ');
}

function getHostLabel(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).host || rawUrl;
  } catch {
    return rawUrl;
  }
}

function getBrowserTimezoneHint(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles';
  } catch {
    return 'America/Los_Angeles';
  }
}

function resolveCardPreviewPath(item: IMessageLibraryItem): string | null {
  const raw = item.previewUrl || item.thumbnailUrl || null;
  return isSafeIMessageMediaPath(raw) ? raw : null;
}

function shouldShowCardVisual(item: IMessageLibraryItem): boolean {
  if (isNoteLibraryItem(item)) return false;
  if (resolveCardPreviewPath(item)) return true;
  if (item.available === false) return true;
  const kind = String(item.kind ?? item.type ?? '').toLowerCase();
  return MEDIA_LIKE_KINDS.has(kind);
}

function resolveCardOpenTarget(
  item: IMessageLibraryItem,
): { kind: 'auth-media'; path: string } | { kind: 'link'; href: string } | null {
  const primary = item.openUrl || item.sharePath || item.url || item.previewUrl || '';
  if (item.available !== false && primary) {
    if (isAuthOnlyMediaPath(primary) && isSafeIMessageMediaPath(primary)) {
      return { kind: 'auth-media', path: primary };
    }
    const href = resolveIMessagePublicUrl(primary);
    if (href && !isAuthOnlyMediaPath(href)) {
      return { kind: 'link', href };
    }
  }
  if (item.sourceUrl) {
    const href = resolveIMessagePublicUrl(item.sourceUrl);
    if (href && !isAuthOnlyMediaPath(href)) {
      return { kind: 'link', href };
    }
  }
  return null;
}

async function extractInvokeReason(error: unknown): Promise<string | undefined> {
  const context = (error as { context?: unknown } | null)?.context;
  if (!(context instanceof Response)) return undefined;
  try {
    const body = (await context.json()) as { reason?: unknown };
    return typeof body.reason === 'string' ? body.reason : undefined;
  } catch {
    return undefined;
  }
}

function itemKey(item: IMessageLibraryItem): string {
  return `${item.source ?? item.kind ?? 'item'}:${item.id}`;
}

function ToggleSwitch({
  checked,
  disabled,
  ariaLabel,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  ariaLabel: string;
  onToggle: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      className="poly-imsg__switch"
      onClick={() => onToggle(!checked)}
    >
      <span className="poly-imsg__switch-knob" aria-hidden="true" />
    </button>
  );
}

interface DropDraft {
  id: string;
  title: string;
  cadence: IMessageDropCadence;
  intervalHours: string;
  preferredHour: number;
  preferredMinute: number;
  mediaMix: IMessageDropMediaMix;
  themesText: string;
}

function buildMessagesLinkHref(lineNumber?: string | null): string {
  const num = (lineNumber || '').trim();
  return num ? `sms:${num}?&body=LINK` : messagesLinkUrl();
}

function buildMessagesOpenHref(lineNumber?: string | null): string {
  const num = (lineNumber || '').trim();
  return num ? `sms:${num}` : messagesOpenUrl();
}

export default function IMessageHubPage() {
  const user = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.loading);
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const time = useClock();

  const isGuest = !user || isAnonymousUser(user);
  const activeTab = useMemo<IMessageWebTab>(
    () => normalizeIMessageTab(searchParams.get('tab') || location.hash),
    [searchParams, location.hash],
  );

  // Core bootstrap status
  const [phase, setPhase] = useState<'loading' | 'linked' | 'unlinked' | 'error'>('loading');
  const [bootstrap, setBootstrap] = useState<IMessageBootstrap | null>(null);
  const [unlinkedLine, setUnlinkedLine] = useState({
    number: BILLING_MESSAGES_NUMBER,
    display: DEFAULT_LINE_DISPLAY,
  });
  const [errorMessage, setErrorMessage] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  // Unlinked inline code connect state
  const [linkCode, setLinkCode] = useState('');
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [copiedNumber, setCopiedNumber] = useState(false);

  // Overview recent strip
  const [recentItems, setRecentItems] = useState<IMessageLibraryItem[]>([]);
  const [recentLoading, setRecentLoading] = useState(false);
  const [primaryBusyHandle, setPrimaryBusyHandle] = useState<string | null>(null);
  const [syncingMinds, setSyncingMinds] = useState(false);

  // Library state
  const [libTab, setLibTab] = useState<IMessageLibraryTab>('all');
  const [libQueryInput, setLibQueryInput] = useState('');
  const [libQuery, setLibQuery] = useState('');
  const [libItems, setLibItems] = useState<IMessageLibraryItem[]>([]);
  const [libCounts, setLibCounts] = useState<IMessageLibraryCounts | null>(null);
  const [libNextCursor, setLibNextCursor] = useState<string | null>(null);
  const [libLoaded, setLibLoaded] = useState(false);
  const [libLoading, setLibLoading] = useState(false);
  const [libLoadingMore, setLibLoadingMore] = useState(false);
  const [libError, setLibError] = useState('');
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});
  const [busyChecks, setBusyChecks] = useState<Record<string, boolean>>({});
  const [sendingItemKey, setSendingItemKey] = useState<string | null>(null);
  const [openingItemKey, setOpeningItemKey] = useState<string | null>(null);
  const [armedDeleteKey, setArmedDeleteKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  // Inline new note form
  const [newNoteOpen, setNewNoteOpen] = useState(false);
  const [newNoteKind, setNewNoteKind] = useState<'note' | 'list'>('note');
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [newNoteBody, setNewNoteBody] = useState('');
  const [newNoteError, setNewNoteError] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Lightbox modal
  const [lightboxItem, setLightboxItem] = useState<IMessageLibraryItem | null>(null);
  const lightboxRef = useRef<HTMLDivElement | null>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);

  // Routines state
  const [routines, setRoutines] = useState<IMessageRoutinesResponse | null>(null);
  const [routinesLoaded, setRoutinesLoaded] = useState(false);
  const [routinesLoading, setRoutinesLoading] = useState(false);
  const [routinesError, setRoutinesError] = useState('');
  const [quietProactive, setQuietProactive] = useState(true);
  const [quietTimezone, setQuietTimezone] = useState('');
  const [quietStart, setQuietStart] = useState(22);
  const [quietEnd, setQuietEnd] = useState(8);
  const [quietError, setQuietError] = useState('');
  const [savingQuiet, setSavingQuiet] = useState(false);
  const [togglingDropId, setTogglingDropId] = useState<string | null>(null);
  const [sendingDropId, setSendingDropId] = useState<string | null>(null);
  const [armedDropDeleteId, setArmedDropDeleteId] = useState<string | null>(null);
  const [deletingDropId, setDeletingDropId] = useState<string | null>(null);
  const [editingDrop, setEditingDrop] = useState<DropDraft | null>(null);
  const [savingDrop, setSavingDrop] = useState(false);
  const [dropEditError, setDropEditError] = useState('');
  const [cancelingReminderId, setCancelingReminderId] = useState<string | null>(null);

  // Setup state
  const [savingBillingModel, setSavingBillingModel] = useState(false);
  const [chatProviderId, setChatProviderId] = useState('anthropic');
  const [chatModel, setChatModel] = useState('');
  const [chatCustomModel, setChatCustomModel] = useState('');
  const [chatApiKey, setChatApiKey] = useState('');
  const [chatWorkspaceId, setChatWorkspaceId] = useState('');
  const [chatError, setChatError] = useState('');
  const [savingChatKey, setSavingChatKey] = useState(false);
  const [startingOpenRouter, setStartingOpenRouter] = useState(false);
  const [armedChatDisconnect, setArmedChatDisconnect] = useState(false);
  const [disconnectingChat, setDisconnectingChat] = useState(false);

  const [mediaProviderId, setMediaProviderId] = useState('openai');
  const [mediaApiKey, setMediaApiKey] = useState('');
  const [mediaError, setMediaError] = useState('');
  const [savingMediaKey, setSavingMediaKey] = useState(false);
  const [armedMediaDisconnect, setArmedMediaDisconnect] = useState(false);
  const [disconnectingMedia, setDisconnectingMedia] = useState(false);

  const [mcpAddOpen, setMcpAddOpen] = useState(false);
  const [mcpName, setMcpName] = useState('');
  const [mcpUrl, setMcpUrl] = useState('');
  const [mcpAuthHeader, setMcpAuthHeader] = useState('');
  const [mcpAuthValue, setMcpAuthValue] = useState('');
  const [mcpError, setMcpError] = useState('');
  const [savingMcp, setSavingMcp] = useState(false);
  const [busyMcpId, setBusyMcpId] = useState<string | null>(null);
  const [armedMcpDeleteId, setArmedMcpDeleteId] = useState<string | null>(null);

  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [unlinking, setUnlinking] = useState(false);

  const bootSeqRef = useRef(0);
  const libSeqRef = useRef(0);
  const routinesSeqRef = useRef(0);
  const lastVisibilityRefreshRef = useRef(0);
  const tabButtonRefs = useRef<Partial<Record<IMessageWebTab, HTMLButtonElement | null>>>({});

  const selectTab = useCallback(
    (next: IMessageWebTab, focus = false) => {
      const params = new URLSearchParams(searchParams);
      if (next === 'overview') params.delete('tab');
      else params.set('tab', next);
      setSearchParams(params, { replace: true });
      if (focus) {
        window.requestAnimationFrame(() => tabButtonRefs.current[next]?.focus());
      }
    },
    [searchParams, setSearchParams],
  );

  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const idx = HUB_TABS.findIndex((t) => t.id === activeTab);
    let nextIdx = -1;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % HUB_TABS.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + HUB_TABS.length) % HUB_TABS.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = HUB_TABS.length - 1;
    if (nextIdx === -1) return;
    event.preventDefault();
    selectTab(HUB_TABS[nextIdx].id, true);
  };

  // Sync Setup form defaults when bootstrap arrives
  const chatProviders = useMemo(
    () => (Array.isArray(bootstrap?.providers) && bootstrap.providers.length > 0 ? bootstrap.providers : [...FALLBACK_CHAT_PROVIDERS]),
    [bootstrap?.providers],
  );
  const mediaProviders = useMemo(
    () => (Array.isArray(bootstrap?.mediaProviders) && bootstrap.mediaProviders.length > 0 ? bootstrap.mediaProviders : [...FALLBACK_MEDIA_PROVIDERS]),
    [bootstrap?.mediaProviders],
  );
  const activeChatConnection = useMemo(() => {
    const conn = bootstrap?.connection ?? bootstrap?.chatProvider ?? null;
    return conn && conn.status !== 'disconnected' ? conn : null;
  }, [bootstrap]);
  const activeMediaConnection = useMemo(() => {
    const media = bootstrap?.mediaProvider ?? null;
    return media && media.status !== 'disconnected' ? media : null;
  }, [bootstrap]);

  const syncChatSelection = useCallback(
    (providerId: string, preferredModel?: string | null) => {
      const meta = chatProviders.find((p) => p.id === providerId) ?? FALLBACK_CHAT_PROVIDERS[0];
      const modelIds = (meta.models ?? []).map((m) => (typeof m === 'string' ? m : m.id));
      const target = (preferredModel || meta.defaultModel || modelIds[0] || '').trim();
      setChatProviderId(providerId);
      if (target && modelIds.includes(target)) {
        setChatModel(target);
        setChatCustomModel('');
      } else {
        setChatModel(CUSTOM_MODEL_VALUE);
        setChatCustomModel(target);
      }
      setChatError('');
    },
    [chatProviders],
  );

  const hydratedSetupRef = useRef(false);
  useEffect(() => {
    if (phase !== 'linked' || !bootstrap) {
      hydratedSetupRef.current = false;
      return;
    }
    if (hydratedSetupRef.current) return;
    hydratedSetupRef.current = true;
    const initialProvider = activeChatConnection?.provider || 'anthropic';
    syncChatSelection(initialProvider, activeChatConnection?.model);
    setChatWorkspaceId(initialProvider === 'anthropic' ? activeChatConnection?.workspaceId || '' : '');
    setMediaProviderId(activeMediaConnection?.provider || mediaProviders[0]?.id || 'openai');
  }, [phase, bootstrap, activeChatConnection, activeMediaConnection, mediaProviders, syncChatSelection]);

  const loadRecent = useCallback(async (silent = false) => {
    if (!silent) setRecentLoading(true);
    try {
      const res = await fetchIMessageLibrary({ tab: 'all', limit: 4 });
      setRecentItems(res.items.slice(0, 4));
      setLibCounts((prev) => prev ?? res.counts);
    } catch {
      // Quiet strip on overview; dedicated Library tab displays full errors.
    } finally {
      if (!silent) setRecentLoading(false);
    }
  }, []);

  const loadLibrary = useCallback(
    async (opts: { tab?: IMessageLibraryTab; q?: string; cursor?: string | null; reset?: boolean; silent?: boolean } = {}) => {
      const tab = opts.tab ?? libTab;
      const q = opts.q ?? libQuery;
      const reset = opts.reset ?? true;
      const seq = ++libSeqRef.current;

      if (reset) {
        if (!opts.silent) setLibLoading(true);
        setLibError('');
      } else {
        setLibLoadingMore(true);
      }

      try {
        const res = await fetchIMessageLibrary({
          tab,
          q,
          cursor: reset ? null : (opts.cursor ?? libNextCursor),
          limit: 24,
        });
        if (seq !== libSeqRef.current) return;
        setLibItems((prev) => (reset ? res.items : [...prev, ...res.items]));
        setLibCounts(res.counts);
        setLibNextCursor(res.nextCursor);
        setLibLoaded(true);
        if (tab === 'all' && !q.trim() && reset) {
          setRecentItems(res.items.slice(0, 4));
        }
      } catch (err) {
        if (seq !== libSeqRef.current) return;
        if (err instanceof IMessageHubError && err.code === 'NOT_LINKED') {
          setPhase('unlinked');
          setBootstrap(null);
          return;
        }
        const message = err instanceof Error ? err.message : 'Could not load your library.';
        if (reset) setLibError(message);
        else toast({ title: 'Could not load more', description: message, variant: 'destructive' });
      } finally {
        if (seq === libSeqRef.current) {
          setLibLoading(false);
          setLibLoadingMore(false);
        }
      }
    },
    [libTab, libQuery, libNextCursor],
  );

  const loadRoutines = useCallback(async (silent = false) => {
    const seq = ++routinesSeqRef.current;
    if (!silent) {
      setRoutinesLoading(true);
      setRoutinesError('');
    }
    try {
      const data = await fetchIMessageRoutines();
      if (seq !== routinesSeqRef.current) return;
      setRoutines(data);
      setRoutinesLoaded(true);
      if (!silent) {
        setQuietProactive(data.proactiveOptIn);
        setQuietTimezone(data.timezone ?? '');
        setQuietStart(data.quietStartHour);
        setQuietEnd(data.quietEndHour);
        setQuietError('');
      }
    } catch (err) {
      if (seq !== routinesSeqRef.current) return;
      if (err instanceof IMessageHubError && err.code === 'NOT_LINKED') {
        setPhase('unlinked');
        setBootstrap(null);
        return;
      }
      setRoutinesError(err instanceof Error ? err.message : 'Could not load routines.');
    } finally {
      if (seq === routinesSeqRef.current) {
        setRoutinesLoading(false);
      }
    }
  }, []);

  const loadBootstrap = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    const seq = ++bootSeqRef.current;
    if (!silent) {
      setPhase('loading');
      setErrorMessage('');
    } else {
      setRefreshing(true);
    }

    try {
      const data = await fetchIMessageBootstrap();
      if (seq !== bootSeqRef.current) return false;
      setBootstrap(data);
      setPhase('linked');
      if (data.lineNumber || data.lineDisplay) {
        setUnlinkedLine({
          number: data.lineNumber || BILLING_MESSAGES_NUMBER,
          display: data.lineDisplay || DEFAULT_LINE_DISPLAY,
        });
      }
      if (!silent) {
        void loadRecent(false);
      }
      return true;
    } catch (err) {
      if (seq !== bootSeqRef.current) return false;
      if (err instanceof IMessageHubError && err.code === 'NOT_LINKED') {
        setBootstrap(null);
        setPhase('unlinked');
        setUnlinkedLine({
          number: err.lineNumber || BILLING_MESSAGES_NUMBER,
          display: err.lineDisplay || DEFAULT_LINE_DISPLAY,
        });
        return false;
      }
      const message = err instanceof Error ? err.message : 'Could not reach iMessage right now.';
      if (silent && phase === 'linked') {
        toast({ title: 'Could not refresh', description: message, variant: 'destructive' });
      } else {
        setErrorMessage(message);
        setPhase('error');
      }
      return false;
    } finally {
      if (seq === bootSeqRef.current) {
        setRefreshing(false);
      }
    }
  }, [loadRecent, phase]);

  // Initial load once authenticated user resolves
  const userId = isGuest ? null : user.id;
  useEffect(() => {
    if (authLoading || !userId) return;
    setLibLoaded(false);
    setRoutinesLoaded(false);
    setRecentItems([]);
    void loadBootstrap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, userId]);

  // Read OpenRouter return query parameters once on mount
  const handledReturnParamsRef = useRef(false);
  useEffect(() => {
    if (handledReturnParamsRef.current) return;
    const oauth = searchParams.get('oauth');
    const connected = searchParams.get('connected');
    const oauthError = searchParams.get('oauth_error');
    if (!oauth && !connected && !oauthError) return;
    handledReturnParamsRef.current = true;

    if (oauth === 'connected' || connected === 'openrouter') {
      toast({ title: 'OpenRouter connected', description: 'Your iMessage line is ready to use OpenRouter.' });
    } else if (oauthError === 'byok_requires_line_pass') {
      toast({
        title: 'Plan required for own keys',
        description: 'Using your own key unlocks with Line Pass or any paid Polyphonic plan.',
        variant: 'destructive',
      });
    } else if (oauthError) {
      toast({
        title: 'OpenRouter did not connect',
        description: 'Please try connecting again.',
        variant: 'destructive',
      });
    }

    const next = new URLSearchParams(searchParams);
    next.delete('oauth');
    next.delete('connected');
    next.delete('oauth_error');
    next.set('tab', 'setup');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  // Debounce library search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLibQuery(libQueryInput);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [libQueryInput]);

  // Load library when entering the tab or changing filter/query
  useEffect(() => {
    if (phase !== 'linked' || activeTab !== 'library') return;
    void loadLibrary({ tab: libTab, q: libQuery, reset: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, activeTab, libTab, libQuery]);

  // Lazy-load routines on first visit
  useEffect(() => {
    if (phase !== 'linked' || activeTab !== 'routines' || routinesLoaded || routinesLoading) return;
    void loadRoutines(false);
  }, [phase, activeTab, routinesLoaded, routinesLoading, loadRoutines]);

  // Silent throttled refresh on tab return
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'visible' || phase !== 'linked') return;
      const now = Date.now();
      if (now - lastVisibilityRefreshRef.current < VISIBILITY_REFRESH_COOLDOWN_MS) return;
      lastVisibilityRefreshRef.current = now;
      void loadBootstrap({ silent: true });
      if (activeTab === 'overview') void loadRecent(true);
      else if (activeTab === 'library' && libLoaded) void loadLibrary({ reset: true, silent: true });
      else if (activeTab === 'routines' && routinesLoaded) void loadRoutines(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [phase, activeTab, libLoaded, routinesLoaded, loadBootstrap, loadRecent, loadLibrary, loadRoutines]);

  // Lightbox keyboard dismissal, Tab focus trap & focus restoration
  const closeLightbox = useCallback(() => {
    setLightboxItem(null);
    window.requestAnimationFrame(() => lastTriggerRef.current?.focus({ preventScroll: true }));
  }, []);

  const openLightbox = useCallback((item: IMessageLibraryItem, trigger: HTMLElement | null) => {
    lastTriggerRef.current = trigger;
    setLightboxItem(item);
  }, []);

  useDialogFocus({
    active: Boolean(lightboxItem),
    containerRef: lightboxRef,
    onEscape: closeLightbox,
  });

  const handleManualRefresh = () => {
    if (refreshing) return;
    void loadBootstrap({ silent: true });
    if (activeTab === 'overview') void loadRecent(true);
    else if (activeTab === 'library') void loadLibrary({ reset: true, silent: false });
    else if (activeTab === 'routines') void loadRoutines(false);
  };

  /* ── Unlinked handlers ──────────────────────────────────────────────── */
  const handleCopyNumber = async () => {
    try {
      await navigator.clipboard.writeText(unlinkedLine.display || unlinkedLine.number);
      setCopiedNumber(true);
      toast({ title: 'Number copied' });
      window.setTimeout(() => setCopiedNumber(false), 2000);
    } catch {
      toast({ title: 'Copy failed', description: `Message ${unlinkedLine.display} in Messages.`, variant: 'destructive' });
    }
  };

  const handleSubmitLinkCode = async (event: FormEvent) => {
    event.preventDefault();
    if (linking) return;
    const formatted = formatIMessageLinkCode(linkCode);
    if (!IMESSAGE_LINK_CODE_PATTERN.test(formatted)) {
      setLinkError(imessageLinkErrorMessage('invalid_code'));
      return;
    }
    setLinkCode(formatted);
    setLinking(true);
    setLinkError('');
    try {
      const { data, error } = await supabase.functions.invoke<{ ok?: boolean; reason?: string }>('imessage-account-link', {
        body: { code: formatted },
      });
      if (error) {
        const reason = await extractInvokeReason(error);
        setLinkError(imessageLinkErrorMessage(reason));
        return;
      }
      if (!data?.ok) {
        setLinkError(imessageLinkErrorMessage(data?.reason));
        return;
      }
      setLinkCode('');
      toast({ title: 'iMessage connected', description: 'Your library, routines, and minds are ready here.' });
      await loadBootstrap();
    } catch {
      setLinkError(imessageLinkErrorMessage());
    } finally {
      setLinking(false);
    }
  };

  /* ── Overview handlers ──────────────────────────────────────────────── */
  const handleSetPrimaryMind = async (handle: string, displayName: string) => {
    if (primaryBusyHandle) return;
    setPrimaryBusyHandle(handle);
    try {
      await setIMessagePrimaryAgent(handle);
      toast({ title: `${displayName} is now your default mind` });
      await loadBootstrap({ silent: true });
    } catch (err) {
      toast({
        title: 'Could not update default mind',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setPrimaryBusyHandle(null);
    }
  };

  const handleSyncMinds = async () => {
    if (syncingMinds) return;
    setSyncingMinds(true);
    try {
      const res = await syncIMessageWebMinds();
      const added = Number(res.addedCount ?? 0);
      const total = Number(res.syncedCount ?? 0);
      toast({
        title: added > 0 ? `Synced ${total} minds` : 'Minds are up to date',
        description: added > 0 ? `${added} new ${added === 1 ? 'mind' : 'minds'} added.` : `${total} synced across web and Messages.`,
      });
      await loadBootstrap({ silent: true });
    } catch (err) {
      toast({
        title: 'Could not sync minds',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setSyncingMinds(false);
    }
  };

  /* ── Library handlers ───────────────────────────────────────────────── */
  const handleDiscussInChat = (item: IMessageLibraryItem) => {
    queueChatPrefill(buildDiscussInChatPrompt(item));
    setLightboxItem(null);
    navigate('/chat');
  };

  const handleSendToPhone = async (item: IMessageLibraryItem) => {
    const key = itemKey(item);
    if (sendingItemKey) return;
    setSendingItemKey(key);
    try {
      await sendIMessageLibraryItemToPhone(item.id, item.source);
      toast({ title: 'Sent to iMessage', description: item.title || 'Check your Messages thread.' });
    } catch (err) {
      toast({
        title: 'Could not send to iMessage',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setSendingItemKey(null);
    }
  };

  const handleOpenAuthMedia = async (item: IMessageLibraryItem, mediaPath: string) => {
    const key = itemKey(item);
    setOpeningItemKey(key);
    try {
      await openIMessageMediaFile(mediaPath, item.mediaFilename || 'attachment');
    } catch (err) {
      toast({
        title: 'Could not open file',
        description: err instanceof Error ? err.message : 'This file may still be in your Messages thread.',
        variant: 'destructive',
      });
    } finally {
      setOpeningItemKey(null);
    }
  };

  const handleToggleChecklist = async (item: IMessageLibraryItem, index: number) => {
    const checkKey = `${item.id}:${index}`;
    if (busyChecks[checkKey]) return;
    const currentList = normalizeChecklist(item.items ?? item.noteItems);
    const target = currentList[index];
    if (!target) return;

    const patchList = (nextDone: boolean) => (rows: IMessageLibraryItem[]) =>
      rows.map((row) => {
        if (row.id !== item.id) return row;
        const updated: IMessageChecklistItem[] = normalizeChecklist(row.items ?? row.noteItems).map((entry, idx) =>
          idx === index ? { ...entry, done: nextDone } : entry,
        );
        return { ...row, items: updated, noteItems: updated };
      });

    const nextDone = !target.done;
    setLibItems(patchList(nextDone));
    setRecentItems(patchList(nextDone));
    setBusyChecks((prev) => ({ ...prev, [checkKey]: true }));

    try {
      await updateIMessageNote(item.id, { toggleIndex: index });
    } catch (err) {
      setLibItems(patchList(target.done));
      setRecentItems(patchList(target.done));
      toast({
        title: 'Could not update checklist',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setBusyChecks((prev) => {
        const next = { ...prev };
        delete next[checkKey];
        return next;
      });
    }
  };

  const handleCreateNote = async (event: FormEvent) => {
    event.preventDefault();
    if (savingNote) return;
    const title = newNoteTitle.trim();
    if (!title) {
      setNewNoteError('Add a title before saving.');
      return;
    }
    const parsedItems = newNoteKind === 'list'
      ? newNoteBody
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .map((text) => ({ text, done: false }))
      : undefined;
    if (newNoteKind === 'list' && (!parsedItems || parsedItems.length === 0)) {
      setNewNoteError('Add at least one item, one per line.');
      return;
    }

    setSavingNote(true);
    setNewNoteError('');
    try {
      await createIMessageNote(
        newNoteKind === 'list'
          ? { title, kind: 'list', items: parsedItems }
          : { title, kind: 'note', body: newNoteBody.trim() },
      );
      setNewNoteTitle('');
      setNewNoteBody('');
      setNewNoteOpen(false);
      toast({ title: newNoteKind === 'list' ? 'Checklist saved' : 'Note saved' });
      await Promise.all([
        loadLibrary({ reset: true, silent: true }),
        loadBootstrap({ silent: true }),
      ]);
    } catch (err) {
      setNewNoteError(err instanceof Error ? err.message : 'Could not save note.');
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteLibraryItem = async (item: IMessageLibraryItem) => {
    const key = itemKey(item);
    if (deletingKey) return;
    setDeletingKey(key);
    try {
      if (item.source === 'note') {
        await deleteIMessageNote(item.id);
      } else {
        await deleteIMessageLibraryItem(item.id);
      }
      setArmedDeleteKey(null);
      setLibItems((prev) => prev.filter((row) => itemKey(row) !== key));
      setRecentItems((prev) => prev.filter((row) => itemKey(row) !== key));
      if (lightboxItem && itemKey(lightboxItem) === key) {
        closeLightbox();
      }
      toast({ title: item.source === 'note' ? 'Note removed' : 'Removed from library' });
      void Promise.all([
        loadBootstrap({ silent: true }),
        loadLibrary({ reset: true, silent: true }),
      ]);
    } catch (err) {
      toast({
        title: 'Could not remove item',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setDeletingKey(null);
    }
  };

  /* ── Routines handlers ──────────────────────────────────────────────── */
  const handleToggleDrop = async (drop: IMessageDropRoutine, enabled: boolean) => {
    if (togglingDropId === drop.id) return;
    setTogglingDropId(drop.id);
    setRoutines((prev) =>
      prev ? { ...prev, drops: prev.drops.map((d) => (d.id === drop.id ? { ...d, enabled } : d)) } : prev,
    );
    try {
      const { drop: updated } = await updateIMessageDrop(drop.id, { enabled });
      setRoutines((prev) =>
        prev ? { ...prev, drops: prev.drops.map((d) => (d.id === drop.id ? updated : d)) } : prev,
      );
      toast({ title: enabled ? 'Drop active' : 'Drop paused' });
    } catch (err) {
      setRoutines((prev) =>
        prev ? { ...prev, drops: prev.drops.map((d) => (d.id === drop.id ? { ...d, enabled: !enabled } : d)) } : prev,
      );
      toast({
        title: 'Could not update drop',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setTogglingDropId(null);
    }
  };

  const handleSaveDropEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingDrop || savingDrop) return;
    const title = editingDrop.title.trim();
    if (!title) {
      setDropEditError('Add a title for this drop.');
      return;
    }
    const themes = editingDrop.themesText
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);

    let parsedIntervalHours: number | undefined;
    if (editingDrop.cadence === 'custom_hours') {
      const trimmedHours = editingDrop.intervalHours.trim();
      const hoursNum = Number(trimmedHours);
      if (!/^\d+$/.test(trimmedHours) || !Number.isInteger(hoursNum) || hoursNum < 1 || hoursNum > 168) {
        setDropEditError('Enter a custom interval between 1 and 168 hours.');
        return;
      }
      parsedIntervalHours = hoursNum;
    }

    setSavingDrop(true);
    setDropEditError('');
    try {
      const patchPayload: Parameters<typeof updateIMessageDrop>[1] & { intervalHours?: number } = {
        title,
        cadence: editingDrop.cadence,
        preferredHour: editingDrop.preferredHour,
        preferredMinute: editingDrop.preferredMinute,
        mediaMix: editingDrop.mediaMix,
        themes,
        ...(parsedIntervalHours !== undefined ? { intervalHours: parsedIntervalHours } : {}),
      };
      const { drop: updated } = await updateIMessageDrop(editingDrop.id, patchPayload);
      setRoutines((prev) =>
        prev ? { ...prev, drops: prev.drops.map((d) => (d.id === updated.id ? updated : d)) } : prev,
      );
      setEditingDrop(null);
      toast({ title: 'Drop updated' });
    } catch (err) {
      setDropEditError(err instanceof Error ? err.message : 'Could not save drop.');
    } finally {
      setSavingDrop(false);
    }
  };

  const handleSendDropNow = async (drop: IMessageDropRoutine) => {
    if (sendingDropId) return;
    setSendingDropId(drop.id);
    try {
      await sendIMessageDropNow(drop.id);
      toast({ title: 'Drop sent to Messages', description: drop.title });
      void loadRoutines(true);
    } catch (err) {
      const isLimited = err instanceof IMessageHubError && err.status === 429;
      toast({
        title: isLimited ? 'Sent recently' : 'Could not send drop',
        description: isLimited
          ? 'Wait a few minutes before sending another drop.'
          : err instanceof Error
            ? err.message
            : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setSendingDropId(null);
    }
  };

  const handleDeleteDrop = async (id: string) => {
    if (deletingDropId) return;
    setDeletingDropId(id);
    try {
      await deleteIMessageDrop(id);
      setArmedDropDeleteId(null);
      if (editingDrop?.id === id) setEditingDrop(null);
      setRoutines((prev) => (prev ? { ...prev, drops: prev.drops.filter((d) => d.id !== id) } : prev));
      toast({ title: 'Drop deleted' });
      void loadBootstrap({ silent: true });
    } catch (err) {
      toast({
        title: 'Could not delete drop',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setDeletingDropId(null);
    }
  };

  const handleCancelReminder = async (id: string) => {
    if (cancelingReminderId) return;
    setCancelingReminderId(id);
    try {
      await cancelIMessageReminder(id);
      setRoutines((prev) => (prev ? { ...prev, reminders: prev.reminders.filter((r) => r.id !== id) } : prev));
      toast({ title: 'Reminder canceled' });
      void loadBootstrap({ silent: true });
    } catch (err) {
      toast({
        title: 'Could not cancel reminder',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setCancelingReminderId(null);
    }
  };

  const handleSaveQuietHours = async (event: FormEvent) => {
    event.preventDefault();
    if (savingQuiet) return;
    setSavingQuiet(true);
    setQuietError('');
    try {
      const saved = await updateIMessageQuietHours({
        proactiveOptIn: quietProactive,
        timezone: quietTimezone.trim() || null,
        quietStartHour: quietStart,
        quietEndHour: quietEnd,
      });
      setQuietProactive(saved.proactiveOptIn);
      setQuietTimezone(saved.timezone ?? '');
      setQuietStart(saved.quietStartHour);
      setQuietEnd(saved.quietEndHour);
      setRoutines((prev) => (prev ? { ...prev, ...saved } : prev));
      toast({ title: 'Quiet hours saved' });
    } catch (err) {
      setQuietError(err instanceof Error ? err.message : 'Could not save preferences.');
    } finally {
      setSavingQuiet(false);
    }
  };

  /* ── Setup handlers ─────────────────────────────────────────────────── */
  const handleSelectBillingModel = async (model: 'auto' | 'sonnet-5.5' | 'opus-5.5') => {
    if (savingBillingModel || (bootstrap?.billing?.modelPref || 'auto') === model) return;
    setSavingBillingModel(true);
    try {
      const res = await updateIMessageBillingModel(model);
      setBootstrap((prev) =>
        prev?.billing
          ? { ...prev, billing: { ...prev.billing, modelPref: res.modelPref ?? (model === 'auto' ? null : model) } }
          : prev,
      );
      toast({
        title:
          model === 'opus-5.5'
            ? 'Default model set to Opus'
            : model === 'sonnet-5.5'
              ? 'Default model set to Sonnet'
              : 'Using plan default model',
      });
    } catch (err) {
      toast({
        title: 'Could not update model',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setSavingBillingModel(false);
    }
  };

  const handleSaveChatKey = async (event: FormEvent) => {
    event.preventDefault();
    if (savingChatKey) return;
    const model = chatModel === CUSTOM_MODEL_VALUE ? chatCustomModel.trim() : chatModel;
    const apiKey = chatApiKey.trim();
    const workspaceId = chatProviderId === 'anthropic' ? chatWorkspaceId.trim() : '';
    const sameProvider = activeChatConnection?.provider === chatProviderId;
    if (!model) {
      setChatError('Choose or enter a model.');
      return;
    }
    if (!apiKey && !sameProvider) {
      setChatError('Paste an API key to connect this provider.');
      return;
    }

    setSavingChatKey(true);
    setChatError('');
    try {
      await saveIMessageChatProvider({ provider: chatProviderId, model, apiKey, workspaceId });
      setChatApiKey('');
      setArmedChatDisconnect(false);
      hydratedSetupRef.current = false;
      toast({ title: apiKey ? 'Chat key saved' : 'Model updated' });
      await loadBootstrap({ silent: true });
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Could not save chat key.');
    } finally {
      setSavingChatKey(false);
    }
  };

  const handleConnectOpenRouter = async () => {
    if (startingOpenRouter) return;
    setStartingOpenRouter(true);
    setChatError('');
    try {
      const orMeta = chatProviders.find((p) => p.id === 'openrouter');
      const model = activeChatConnection?.provider === 'openrouter'
        ? activeChatConnection.model || undefined
        : orMeta?.defaultModel;
      const { authorizeUrl } = await startIMessageOpenRouterConnect(model);
      window.location.assign(safeRedirectHttps(authorizeUrl, ['openrouter.ai']));
    } catch (err) {
      toast({
        title: 'Could not open OpenRouter',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
      setStartingOpenRouter(false);
    }
  };

  const handleDisconnectChatKey = async () => {
    if (disconnectingChat) return;
    setDisconnectingChat(true);
    try {
      await deleteIMessageChatProvider();
      setArmedChatDisconnect(false);
      hydratedSetupRef.current = false;
      toast({ title: 'Chat key disconnected' });
      await loadBootstrap({ silent: true });
    } catch (err) {
      toast({
        title: 'Could not disconnect key',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setDisconnectingChat(false);
    }
  };

  const handleSaveMediaKey = async (event: FormEvent) => {
    event.preventDefault();
    if (savingMediaKey) return;
    const apiKey = mediaApiKey.trim();
    if (!apiKey) {
      setMediaError('Paste an API key to connect this provider.');
      return;
    }
    setSavingMediaKey(true);
    setMediaError('');
    try {
      await saveIMessageMediaProvider({ provider: mediaProviderId, apiKey });
      setMediaApiKey('');
      setArmedMediaDisconnect(false);
      toast({ title: 'Image & video key saved' });
      await loadBootstrap({ silent: true });
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Could not save key.');
    } finally {
      setSavingMediaKey(false);
    }
  };

  const handleDisconnectMediaKey = async () => {
    if (disconnectingMedia) return;
    setDisconnectingMedia(true);
    try {
      await deleteIMessageMediaProvider();
      setArmedMediaDisconnect(false);
      toast({ title: 'Image & video key removed' });
      await loadBootstrap({ silent: true });
    } catch (err) {
      toast({
        title: 'Could not remove key',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setDisconnectingMedia(false);
    }
  };

  const handleAddMcpServer = async (event: FormEvent) => {
    event.preventDefault();
    if (savingMcp) return;
    const name = mcpName.trim();
    const serverUrl = mcpUrl.trim();
    if (!name || !serverUrl) {
      setMcpError('Enter both a name and a server address.');
      return;
    }
    setSavingMcp(true);
    setMcpError('');
    try {
      await createIMessageMcpServer({
        name,
        serverUrl,
        authHeaderName: mcpAuthHeader.trim() || undefined,
        authValue: mcpAuthValue.trim() || undefined,
      });
      setMcpName('');
      setMcpUrl('');
      setMcpAuthHeader('');
      setMcpAuthValue('');
      setMcpAddOpen(false);
      toast({ title: `Connected ${name}` });
      await loadBootstrap({ silent: true });
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Could not connect server.');
    } finally {
      setSavingMcp(false);
    }
  };

  const handleToggleMcpServer = async (id: string, enabled: boolean) => {
    if (busyMcpId) return;
    setBusyMcpId(id);
    try {
      await updateIMessageMcpServer(id, enabled);
      toast({ title: enabled ? 'Server enabled' : 'Server paused' });
      await loadBootstrap({ silent: true });
    } catch (err) {
      toast({
        title: 'Could not update server',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setBusyMcpId(null);
    }
  };

  const handleRefreshMcpServer = async (id: string) => {
    if (busyMcpId) return;
    setBusyMcpId(id);
    try {
      const res = await refreshIMessageMcpServer(id);
      const count = Number(res.discoveredCount ?? 0);
      toast({ title: `Refreshed · ${count} ${count === 1 ? 'tool' : 'tools'}` });
      await loadBootstrap({ silent: true });
    } catch (err) {
      toast({
        title: 'Could not refresh server',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setBusyMcpId(null);
    }
  };

  const handleDeleteMcpServer = async (id: string) => {
    if (busyMcpId) return;
    setBusyMcpId(id);
    try {
      await deleteIMessageMcpServer(id);
      setArmedMcpDeleteId(null);
      toast({ title: 'Server removed' });
      await loadBootstrap({ silent: true });
    } catch (err) {
      toast({
        title: 'Could not remove server',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setBusyMcpId(null);
    }
  };

  const handleDownloadBackup = async () => {
    if (downloadingBackup) return;
    setDownloadingBackup(true);
    try {
      await downloadIMessageMemoryBackup(bootstrap?.agentId || 'polyphonic-memory');
      toast({ title: 'Backup download started' });
    } catch (err) {
      toast({
        title: 'Could not download backup',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setDownloadingBackup(false);
    }
  };

  const handleConfirmUnlink = async () => {
    if (unlinking) return;
    setUnlinking(true);
    try {
      await unlinkIMessageAccount();
      setConfirmUnlink(false);
      setBootstrap(null);
      setRecentItems([]);
      setLibItems([]);
      setLibLoaded(false);
      setRoutines(null);
      setRoutinesLoaded(false);
      setPhase('unlinked');
      toast({ title: 'iMessage unlinked', description: 'Your phone thread stays intact and ready to reconnect anytime.' });
    } catch (err) {
      toast({
        title: 'Could not unlink iMessage',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setUnlinking(false);
    }
  };

  /* ── Derived display values ─────────────────────────────────────────── */
  const minds = useMemo(() => (bootstrap ? resolveBootstrapMinds(bootstrap) : []), [bootstrap]);
  const counts = {
    library: Number(bootstrap?.counts?.library ?? libCounts?.all ?? 0),
    drops: Number(bootstrap?.counts?.drops ?? routines?.drops.length ?? 0),
    reminders: Number(bootstrap?.counts?.reminders ?? routines?.reminders.length ?? 0),
  };
  const billing = bootstrap?.billing;
  const byokAllowed = !billing?.enabled || Boolean(billing.byokAllowed || billing.foundingByokFree);
  const selectedChatProvider = chatProviders.find((p) => p.id === chatProviderId) ?? FALLBACK_CHAT_PROVIDERS[0];
  const selectedChatModels = (selectedChatProvider.models ?? []).map((entry) =>
    typeof entry === 'string' ? { id: entry, label: entry } : { id: entry.id, label: entry.label || entry.id },
  );
  const selectedMediaProvider = mediaProviders.find((p) => p.id === mediaProviderId) ?? FALLBACK_MEDIA_PROVIDERS[0];
  const devices = bootstrap?.computer?.devices ?? [];
  const mcpServers = bootstrap?.mcpServers ?? bootstrap?.mcp?.servers ?? [];
  const mcpEnabled = Boolean(bootstrap?.capabilities?.mcpPlugins || bootstrap?.mcp?.enabled);
  const activeMemories = Number(bootstrap?.memoryCounts?.memories_active ?? 0);
  const backupAvailable = bootstrap?.mnemosEnabled !== false && bootstrap?.mnemosStoreExists !== false;
  const browserTimezone = useMemo(() => getBrowserTimezoneHint(), []);

  const subtitleParts: string[] = [];
  if (bootstrap?.account?.phoneMasked) subtitleParts.push(bootstrap.account.phoneMasked);
  if (bootstrap?.account?.foundingNumber != null) {
    subtitleParts.push(`Founding #${bootstrap.account.foundingNumber}`);
  }
  const linkedSubtitle = subtitleParts.length > 0 ? subtitleParts.join(' · ') : 'Connected via Messages';

  const folio = {
    left: (
      <>
        <span>
          <AgentDot /> luca
        </span>
        <span>
          <span className="v">iMessage</span>
        </span>
      </>
    ),
    right: <span>{time}</span>,
  };

  /* ── Render states: Guest / Loading / Unlinked / Error ──────────────── */
  if (authLoading || (!isGuest && phase === 'loading')) {
    return (
      <SettingsPage folio={folio}>
        <div className="poly-sec poly-imsg">
          <div className="poly-imsg__inner">
            <div className="poly-imsg__center">
              <BusyMark label="Loading iMessage…" delayMs={LOADING_REVEAL_DELAY_MS} />
            </div>
          </div>
        </div>
      </SettingsPage>
    );
  }

  if (isGuest) {
    return (
      <SettingsPage folio={folio}>
        <div className="poly-sec poly-imsg">
          <div className="poly-imsg__inner poly-imsg__inner--narrow">
            <header className="poly-imsg__head">
              <div className="poly-imsg__head-copy">
                <h1 className="poly-imsg__title">iMessage</h1>
                <p className="poly-imsg__sub">
                  Sign in to view your iMessage library, routines, minds, and keys right inside Polyphonic.
                </p>
              </div>
            </header>
            <div className="poly-imsg__empty">
              <h2 className="poly-imsg__empty-title">Sign in to connect your line</h2>
              <p>Use your Polyphonic account to link the thread on your phone. You’ll come right back here afterward.</p>
              <div className="poly-imsg__actions">
                <Link to="/auth/login?next=%2Fimessage" className="poly-imsg__btn poly-imsg__btn--primary">
                  Sign in <ArrowRight size={14} aria-hidden="true" />
                </Link>
                <a
                  href={IMESSAGE_HOME_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="poly-imsg__btn"
                >
                  Open mobile Home <ArrowUpRight size={14} aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </SettingsPage>
    );
  }

  if (phase === 'unlinked') {
    return (
      <SettingsPage folio={folio}>
        <div className="poly-sec poly-imsg">
          <div className="poly-imsg__inner poly-imsg__inner--narrow">
            <header className="poly-imsg__head">
              <div className="poly-imsg__head-copy">
                <h1 className="poly-imsg__title">iMessage</h1>
                <p className="poly-imsg__sub">
                  Bring your saved pages, sketches, photos, routines, minds, and keys right into Polyphonic.
                </p>
              </div>
            </header>

            <section className="poly-imsg__plate" aria-label="Connect iMessage">
              <div className="poly-imsg__step">
                <span className="poly-imsg__step-num" aria-hidden="true">1</span>
                <div className="poly-imsg__row-copy">
                  <h2 className="poly-imsg__row-title">Message {unlinkedLine.display}</h2>
                  <p className="poly-imsg__row-sub">
                    Send the word <strong>link</strong> in your Polyphonic thread to get a one-time code.
                  </p>
                  <div className="poly-imsg__actions" style={{ marginTop: 8 }}>
                    <a href={buildMessagesLinkHref(unlinkedLine.number)} className="poly-imsg__btn poly-imsg__btn--primary">
                      <MessageSquare size={14} aria-hidden="true" /> Open Messages
                    </a>
                    <button type="button" className="poly-imsg__btn" onClick={() => void handleCopyNumber()}>
                      {copiedNumber ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                      {copiedNumber ? 'Copied' : 'Copy number'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="poly-imsg__step" style={{ paddingTop: 14, borderTop: '1px solid var(--imsg-divider)' }}>
                <span className="poly-imsg__step-num" aria-hidden="true">2</span>
                <form className="poly-imsg__form" style={{ flex: 1, minWidth: 0 }} onSubmit={(e) => void handleSubmitLinkCode(e)} noValidate>
                  <div className="poly-imsg__field">
                    <label htmlFor="imsg-link-code" className="poly-imsg__row-title">Enter your link code</label>
                    <div className="poly-imsg__code-row">
                      <input
                        id="imsg-link-code"
                        type="text"
                        className="poly-imsg__input poly-imsg__input--code"
                        value={linkCode}
                        onChange={(e) => {
                          setLinkCode(e.target.value.toUpperCase());
                          if (linkError) setLinkError('');
                        }}
                        onBlur={() => setLinkCode((prev) => formatIMessageLinkCode(prev))}
                        placeholder="ABCD-2345"
                        autoComplete="one-time-code"
                        spellCheck={false}
                        maxLength={12}
                        aria-invalid={linkError ? 'true' : undefined}
                      />
                      <button
                        type="submit"
                        className="poly-imsg__btn poly-imsg__btn--primary"
                        disabled={linking || !linkCode.trim()}
                      >
                        {linking ? 'Linking…' : 'Connect'}
                      </button>
                    </div>
                  </div>
                  {linkError && (
                    <div className="poly-imsg__alert" role="alert">
                      {linkError}
                    </div>
                  )}
                </form>
              </div>
            </section>

            <p className="poly-imsg__hint">
              Prefer texting only? You can always manage your thread without a web account at{' '}
              <a
                href={IMESSAGE_HOME_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="poly-imsg__link-btn"
                style={{ display: 'inline-flex', padding: 0, textDecoration: 'underline' }}
              >
                msg.mnemos.chat/home <ArrowUpRight size={12} aria-hidden="true" />
              </a>
              .
            </p>
          </div>
        </div>
      </SettingsPage>
    );
  }

  if (phase === 'error' || !bootstrap) {
    return (
      <SettingsPage folio={folio}>
        <div className="poly-sec poly-imsg">
          <div className="poly-imsg__inner poly-imsg__inner--narrow">
            <header className="poly-imsg__head">
              <div className="poly-imsg__head-copy">
                <h1 className="poly-imsg__title">iMessage</h1>
              </div>
            </header>
            <div className="poly-imsg__empty" role="alert">
              <h2 className="poly-imsg__empty-title">iMessage is temporarily unavailable</h2>
              <p>{errorMessage || 'We could not load your iMessage hub right now. Try again in a moment.'}</p>
              <div className="poly-imsg__actions">
                <button type="button" className="poly-imsg__btn poly-imsg__btn--primary" onClick={() => void loadBootstrap()}>
                  Try again
                </button>
                <a
                  href={IMESSAGE_HOME_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="poly-imsg__btn"
                >
                  Open standalone Home <ArrowUpRight size={14} aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </SettingsPage>
    );
  }

  /* ── Linked Hub ─────────────────────────────────────────────────────── */
  const renderLibraryCard = (item: IMessageLibraryItem) => {
    const key = itemKey(item);
    const isNote = isNoteLibraryItem(item);
    const isChecklist = isChecklistLibraryItem(item);
    const checklist = isChecklist ? normalizeChecklist(item.items ?? item.noteItems) : [];
    const doneCount = checklist.filter((entry) => entry.done).length;
    const previewPath = resolveCardPreviewPath(item);
    const showVisual = shouldShowCardVisual(item);
    const isVideo = isVideoLibraryItem(item, previewPath);
    const openTarget = resolveCardOpenTarget(item);
    const deletable = item.source === 'library' || item.source === 'note';
    const isExpanded = Boolean(expandedNotes[key]);
    const noteText = String(item.body ?? item.noteBody ?? item.excerpt ?? '').trim();
    const docSnippet = String(item.visualNote ?? item.excerpt ?? item.summary ?? item.subtitle ?? '').trim();
    const title = String(item.title ?? '').trim() || formatKindLabel(item);
    const when = formatRelativeDate(isNote ? item.updatedAt || item.createdAt : item.createdAt || item.updatedAt);

    return (
      <article key={key} className="poly-imsg__card">
        {showVisual && (
          <button
            type="button"
            className="poly-imsg__card-trigger"
            aria-label={`Preview ${title}`}
            onClick={(event) => openLightbox(item, event.currentTarget)}
          >
            <IMessageMediaThumb
              src={previewPath}
              alt={title}
              isVideo={isVideo}
              available={item.available !== false}
            />
          </button>
        )}

        <div className="poly-imsg__card-body">
          <div className="poly-imsg__card-meta">
            <span className="poly-imsg__card-kind">{formatKindLabel(item)}</span>
            {item.agentHandle && <span>@{item.agentHandle}</span>}
            {isChecklist && checklist.length > 0 && (
              <span>{doneCount}/{checklist.length}</span>
            )}
            {when && <span>{when}</span>}
          </div>

          <h3 className="poly-imsg__card-title">{title}</h3>

          {isChecklist && checklist.length > 0 ? (
            <div className="poly-imsg__checklist">
              {checklist.map((entry, idx) => (
                <label
                  key={`${item.id}-${idx}`}
                  className={`poly-imsg__check-row${entry.done ? ' poly-imsg__check-row--done' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={entry.done}
                    disabled={Boolean(busyChecks[`${item.id}:${idx}`])}
                    onChange={() => void handleToggleChecklist(item, idx)}
                  />
                  <span>{entry.text}</span>
                </label>
              ))}
            </div>
          ) : isNote && noteText ? (
            <div>
              <p className={`poly-imsg__card-text${isExpanded ? '' : ' poly-imsg__card-text--clamped'}`}>
                {noteText}
              </p>
              {(noteText.length > 140 || noteText.split('\n').length > 4) && (
                <button
                  type="button"
                  className="poly-imsg__link-btn"
                  style={{ marginTop: 4, padding: 0 }}
                  onClick={() => setExpandedNotes((prev) => ({ ...prev, [key]: !prev[key] }))}
                >
                  {isExpanded ? 'Show less' : 'Show more'}
                </button>
              )}
            </div>
          ) : !showVisual && docSnippet ? (
            <p className="poly-imsg__card-text poly-imsg__card-text--clamped">{docSnippet}</p>
          ) : showVisual && item.subtitle ? (
            <p className="poly-imsg__card-text poly-imsg__card-text--clamped">{item.subtitle}</p>
          ) : null}
        </div>

        <div className="poly-imsg__card-foot">
          <button
            type="button"
            className="poly-imsg__btn poly-imsg__btn--sm poly-imsg__btn--quiet"
            aria-label={`Discuss ${title} in chat`}
            onClick={() => handleDiscussInChat(item)}
          >
            <MessageSquareText size={13} aria-hidden="true" /> Chat
          </button>

          <button
            type="button"
            className="poly-imsg__btn poly-imsg__btn--sm poly-imsg__btn--quiet"
            aria-label={`Send ${title} to iMessage`}
            disabled={sendingItemKey === key}
            onClick={() => void handleSendToPhone(item)}
          >
            <Send size={12} aria-hidden="true" /> {sendingItemKey === key ? 'Sending…' : 'Send'}
          </button>

          {openTarget?.kind === 'link' ? (
            <a
              href={openTarget.href}
              target="_blank"
              rel="noopener noreferrer"
              className="poly-imsg__btn poly-imsg__btn--sm poly-imsg__btn--quiet"
              aria-label={`Open ${title}`}
            >
              Open <ArrowUpRight size={12} aria-hidden="true" />
            </a>
          ) : openTarget?.kind === 'auth-media' ? (
            <button
              type="button"
              className="poly-imsg__btn poly-imsg__btn--sm poly-imsg__btn--quiet"
              aria-label={`Open ${title}`}
              disabled={openingItemKey === key}
              onClick={() => void handleOpenAuthMedia(item, openTarget.path)}
            >
              {openingItemKey === key ? 'Opening…' : 'Open'}
            </button>
          ) : null}

          {deletable && (
            <>
              <span className="poly-imsg__card-foot-spacer" />
              {armedDeleteKey === key ? (
                <>
                  <button
                    type="button"
                    className="poly-imsg__btn poly-imsg__btn--sm poly-imsg__btn--danger"
                    disabled={deletingKey === key}
                    onClick={() => void handleDeleteLibraryItem(item)}
                  >
                    {deletingKey === key ? 'Removing…' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    className="poly-imsg__btn poly-imsg__btn--sm poly-imsg__btn--quiet"
                    disabled={deletingKey === key}
                    onClick={() => setArmedDeleteKey(null)}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="poly-imsg__btn poly-imsg__btn--sm poly-imsg__btn--quiet"
                  aria-label={`Remove ${title}`}
                  title="Remove"
                  onClick={() => setArmedDeleteKey(key)}
                >
                  <Trash2 size={13} aria-hidden="true" />
                </button>
              )}
            </>
          )}
        </div>
      </article>
    );
  };

  const lightboxOpenTarget = lightboxItem ? resolveCardOpenTarget(lightboxItem) : null;
  const lightboxTitle = lightboxItem ? String(lightboxItem.title ?? '').trim() || formatKindLabel(lightboxItem) : '';
  const lightboxKey = lightboxItem ? itemKey(lightboxItem) : '';
  const lightboxPreviewPath = lightboxItem ? resolveCardPreviewPath(lightboxItem) : null;

  return (
    <SettingsPage folio={folio}>
      <div className="poly-sec poly-imsg">
        <div className="poly-imsg__inner">
          <header className="poly-imsg__head">
            <div className="poly-imsg__head-copy">
              <h1 className="poly-imsg__title">iMessage</h1>
              <p className="poly-imsg__sub">{linkedSubtitle}</p>
            </div>
            <div className="poly-imsg__head-actions">
              <a href={buildMessagesOpenHref(bootstrap?.lineNumber || unlinkedLine.number)} className="poly-imsg__btn poly-imsg__btn--primary">
                <MessageSquare size={14} aria-hidden="true" /> Open Messages
              </a>
              <button
                type="button"
                className="poly-imsg__icon-btn"
                aria-label="Refresh iMessage"
                disabled={refreshing}
                onClick={handleManualRefresh}
              >
                <RefreshCw size={15} className={refreshing ? 'poly-imsg__spin' : undefined} aria-hidden="true" />
              </button>
            </div>
          </header>

          <div
            className="poly-imsg__tabs"
            role="tablist"
            aria-label="iMessage sections"
            onKeyDown={handleTabKeyDown}
          >
            {HUB_TABS.map((tab) => {
              const selected = activeTab === tab.id;
              const badgeCount =
                tab.id === 'library'
                  ? counts.library
                  : tab.id === 'routines'
                    ? counts.drops + counts.reminders
                    : 0;
              return (
                <button
                  key={tab.id}
                  ref={(node) => {
                    tabButtonRefs.current[tab.id] = node;
                  }}
                  type="button"
                  role="tab"
                  id={`imsg-tab-${tab.id}`}
                  aria-selected={selected}
                  aria-controls={`imsg-panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  className="poly-imsg__tab"
                  onClick={() => selectTab(tab.id)}
                >
                  <span>{tab.label}</span>
                  {badgeCount > 0 && <span className="poly-imsg__tab-count">{badgeCount}</span>}
                </button>
              );
            })}
          </div>

          {/* ── Overview ─────────────────────────────────────────────── */}
          {activeTab === 'overview' && (
            <div className="poly-imsg__stack" role="tabpanel" id="imsg-panel-overview" aria-labelledby="imsg-tab-overview">
              <section className="poly-imsg__stats" aria-label="Account summary">
                <Link to="/credits" className="poly-imsg__stat">
                  <span className="poly-imsg__stat-val">
                    {billing?.enabled
                      ? Math.max(0, Number(billing.totalBalance ?? 0)).toLocaleString('en-US')
                      : Math.max(0, Number(bootstrap.funding?.freeRemaining ?? 0)).toLocaleString('en-US')}
                  </span>
                  <span className="poly-imsg__stat-label">
                    {billing?.enabled ? 'Shared credits' : 'Free replies left'}
                  </span>
                  <span className="poly-imsg__stat-meta">
                    {activeChatConnection?.status === 'active'
                      ? activeChatConnection.providerLabel || activeChatConnection.provider
                      : billing?.planLabel || 'Manage'}
                  </span>
                </Link>

                <button type="button" className="poly-imsg__stat" onClick={() => selectTab('library')}>
                  <span className="poly-imsg__stat-val">{counts.library.toLocaleString('en-US')}</span>
                  <span className="poly-imsg__stat-label">Saved library</span>
                  <span className="poly-imsg__stat-meta">Browse all</span>
                </button>

                <button type="button" className="poly-imsg__stat" onClick={() => selectTab('routines')}>
                  <span className="poly-imsg__stat-val">{counts.drops.toLocaleString('en-US')}</span>
                  <span className="poly-imsg__stat-label">Drop routines</span>
                  <span className="poly-imsg__stat-meta">Manage schedules</span>
                </button>

                <button type="button" className="poly-imsg__stat" onClick={() => selectTab('routines')}>
                  <span className="poly-imsg__stat-val">{counts.reminders.toLocaleString('en-US')}</span>
                  <span className="poly-imsg__stat-label">Reminders</span>
                  <span className="poly-imsg__stat-meta">Upcoming</span>
                </button>
              </section>

              <section className="poly-imsg__section" aria-label="Your minds">
                <div className="poly-imsg__section-head">
                  <h2 className="poly-imsg__section-title">
                    Your minds <span className="poly-imsg__count">{minds.length}</span>
                  </h2>
                  {bootstrap.webLink?.bridgeEnabled && (
                    <button
                      type="button"
                      className="poly-imsg__btn poly-imsg__btn--sm"
                      disabled={syncingMinds}
                      onClick={() => void handleSyncMinds()}
                    >
                      <RefreshCw size={12} className={syncingMinds ? 'poly-imsg__spin' : undefined} aria-hidden="true" />
                      {syncingMinds ? 'Syncing…' : 'Sync minds'}
                    </button>
                  )}
                </div>
                <div className="poly-imsg__plate poly-imsg__plate--rows">
                  {minds.map((mind) => (
                    <div key={mind.agentId || mind.handle} className="poly-imsg__mind-row">
                      <button
                        type="button"
                        className="poly-imsg__mind-main"
                        onClick={() => navigate(`/agents/${encodeURIComponent(mind.agentId || mind.handle)}`)}
                      >
                        <RailGlyphMark seed={mind.agentId || mind.handle} />
                        <span className="poly-imsg__mind-copy">
                          <span className="poly-imsg__mind-name-line">
                            <span className="poly-imsg__mind-name">{mind.displayName}</span>
                            <span className="poly-imsg__mind-handle">@{mind.handle}</span>
                          </span>
                          {mind.tagline && <span className="poly-imsg__mind-tag">{mind.tagline}</span>}
                        </span>
                      </button>
                      {mind.isDefault ? (
                        <span className="poly-imsg__badge">Default</span>
                      ) : (
                        <button
                          type="button"
                          className="poly-imsg__btn poly-imsg__btn--sm"
                          disabled={primaryBusyHandle !== null}
                          onClick={() => void handleSetPrimaryMind(mind.handle, mind.displayName)}
                        >
                          {primaryBusyHandle === mind.handle ? 'Updating…' : 'Set default'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              <section className="poly-imsg__section" aria-label="Recent from iMessage">
                <div className="poly-imsg__section-head">
                  <h2 className="poly-imsg__section-title">Recent from iMessage</h2>
                  <button type="button" className="poly-imsg__link-btn" onClick={() => selectTab('library')}>
                    See all <ArrowRight size={13} aria-hidden="true" />
                  </button>
                </div>

                {recentLoading && recentItems.length === 0 ? (
                  <div className="poly-imsg__recent-grid">
                    {[0, 1, 2, 3].map((slot) => (
                      <div key={slot} className="poly-imsg__skel-card" style={{ height: 184 }} />
                    ))}
                  </div>
                ) : recentItems.length === 0 ? (
                  <div className="poly-imsg__empty">
                    <p>Pages, sketches, photos, videos, and notes from your Messages thread gather here automatically.</p>
                  </div>
                ) : (
                  <div className="poly-imsg__recent-grid">
                    {recentItems.map((item) => {
                      const key = itemKey(item);
                      const title = String(item.title ?? '').trim() || formatKindLabel(item);
                      const previewPath = resolveCardPreviewPath(item);
                      const showVisual = shouldShowCardVisual(item);
                      const snippet = isChecklistLibraryItem(item)
                        ? normalizeChecklist(item.items ?? item.noteItems)
                            .slice(0, 3)
                            .map((entry) => `${entry.done ? '✓' : '○'} ${entry.text}`)
                            .join('\n')
                        : String(item.body ?? item.noteBody ?? item.visualNote ?? item.subtitle ?? '').trim();
                      const when = formatRelativeDate(item.createdAt || item.updatedAt);

                      return (
                        <button
                          key={key}
                          type="button"
                          className="poly-imsg__recent-card"
                          onClick={(event) => {
                            if (showVisual) openLightbox(item, event.currentTarget);
                            else selectTab('library');
                          }}
                        >
                          {showVisual ? (
                            <IMessageMediaThumb
                              src={previewPath}
                              alt={title}
                              isVideo={isVideoLibraryItem(item, previewPath)}
                              available={item.available !== false}
                            />
                          ) : (
                            <div className="poly-imsg__recent-snippet">
                              <span className="poly-imsg__card-meta">
                                <span className="poly-imsg__card-kind">{formatKindLabel(item)}</span>
                              </span>
                              <p>{snippet || 'Saved in your library.'}</p>
                            </div>
                          )}
                          <div className="poly-imsg__card-body" style={{ padding: '10px 12px 12px' }}>
                            <span className="poly-imsg__card-title" style={{ fontSize: '0.82rem' }}>{title}</span>
                            <span className="poly-imsg__card-meta">
                              {item.agentHandle && <span>@{item.agentHandle}</span>}
                              {when && <span>{when}</span>}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ── Library ──────────────────────────────────────────────── */}
          {activeTab === 'library' && (
            <div className="poly-imsg__stack" role="tabpanel" id="imsg-panel-library" aria-labelledby="imsg-tab-library">
              <div className="poly-imsg__toolbar">
                <div className="poly-imsg__search">
                  <Search size={15} className="poly-imsg__search-icon" aria-hidden="true" />
                  <input
                    type="search"
                    className="poly-imsg__search-input"
                    value={libQueryInput}
                    onChange={(e) => setLibQueryInput(e.target.value)}
                    placeholder="Search library…"
                    aria-label="Search iMessage library"
                  />
                  {libQueryInput && (
                    <button
                      type="button"
                      className="poly-imsg__search-clear"
                      aria-label="Clear search"
                      onClick={() => {
                        setLibQueryInput('');
                        setLibQuery('');
                      }}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="poly-imsg__btn poly-imsg__btn--primary"
                  onClick={() => {
                    setNewNoteOpen((prev) => !prev);
                    setNewNoteError('');
                  }}
                >
                  <Plus size={14} aria-hidden="true" /> {newNoteOpen ? 'Close' : 'New note'}
                </button>
              </div>

              {newNoteOpen && (
                <form className="poly-imsg__plate poly-imsg__form" onSubmit={(e) => void handleCreateNote(e)} noValidate>
                  <div className="poly-imsg__row-between">
                    <div className="poly-imsg__seg" role="group" aria-label="Note type">
                      <button
                        type="button"
                        className="poly-imsg__seg-btn"
                        aria-pressed={newNoteKind === 'note'}
                        onClick={() => {
                          setNewNoteKind('note');
                          setNewNoteError('');
                        }}
                      >
                        Note
                      </button>
                      <button
                        type="button"
                        className="poly-imsg__seg-btn"
                        aria-pressed={newNoteKind === 'list'}
                        onClick={() => {
                          setNewNoteKind('list');
                          setNewNoteError('');
                        }}
                      >
                        Checklist
                      </button>
                    </div>
                  </div>
                  <div className="poly-imsg__field">
                    <label htmlFor="imsg-note-title" className="poly-imsg__label">Title</label>
                    <input
                      id="imsg-note-title"
                      type="text"
                      className="poly-imsg__input"
                      maxLength={120}
                      value={newNoteTitle}
                      onChange={(e) => setNewNoteTitle(e.target.value)}
                      placeholder={newNoteKind === 'list' ? 'Packing list, weekend errands…' : 'Reading notes, ideas…'}
                    />
                  </div>
                  <div className="poly-imsg__field">
                    <label htmlFor="imsg-note-body" className="poly-imsg__label">
                      {newNoteKind === 'list' ? 'Items (one per line)' : 'Note'}
                    </label>
                    <textarea
                      id="imsg-note-body"
                      className="poly-imsg__textarea"
                      value={newNoteBody}
                      onChange={(e) => setNewNoteBody(e.target.value)}
                      placeholder={
                        newNoteKind === 'list'
                          ? 'Passport\nCharger\nNotebook'
                          : 'Write anything you want alongside your Messages thread…'
                      }
                    />
                  </div>
                  {newNoteError && <div className="poly-imsg__alert" role="alert">{newNoteError}</div>}
                  <div className="poly-imsg__actions">
                    <button type="submit" className="poly-imsg__btn poly-imsg__btn--primary" disabled={savingNote}>
                      {savingNote ? 'Saving…' : newNoteKind === 'list' ? 'Save checklist' : 'Save note'}
                    </button>
                    <button
                      type="button"
                      className="poly-imsg__btn"
                      disabled={savingNote}
                      onClick={() => {
                        setNewNoteOpen(false);
                        setNewNoteError('');
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              <div className="poly-imsg__chips" role="group" aria-label="Filter library">
                {LIBRARY_FILTERS.map((filter) => {
                  const pressed = libTab === filter.id;
                  const count = libCounts?.[filter.id];
                  return (
                    <button
                      key={filter.id}
                      type="button"
                      className="poly-imsg__chip"
                      aria-pressed={pressed}
                      onClick={() => {
                        setArmedDeleteKey(null);
                        setLibTab(filter.id);
                      }}
                    >
                      <span>{filter.label}</span>
                      {typeof count === 'number' && <span className="poly-imsg__tab-count">{count}</span>}
                    </button>
                  );
                })}
              </div>

              {libLoading ? (
                <div className="poly-imsg__grid">
                  {[0, 1, 2, 3, 4, 5].map((slot) => (
                    <div key={slot} className="poly-imsg__skel-card" />
                  ))}
                </div>
              ) : libError ? (
                <div className="poly-imsg__empty" role="alert">
                  <h2 className="poly-imsg__empty-title">Could not load your library</h2>
                  <p>{libError}</p>
                  <button type="button" className="poly-imsg__btn" onClick={() => void loadLibrary({ reset: true })}>
                    Try again
                  </button>
                </div>
              ) : libItems.length === 0 ? (
                <div className="poly-imsg__empty">
                  <h2 className="poly-imsg__empty-title">
                    {libQuery.trim() ? `No matches for “${libQuery.trim()}”` : 'Nothing here yet'}
                  </h2>
                  <p>
                    {libQuery.trim()
                      ? 'Try a different keyword or switch back to All.'
                      : 'Items you create or save with your minds in Messages show up here automatically.'}
                  </p>
                </div>
              ) : (
                <>
                  <div className="poly-imsg__grid">{libItems.map(renderLibraryCard)}</div>
                  {libNextCursor && (
                    <div className="poly-imsg__load-more">
                      <button
                        type="button"
                        className="poly-imsg__btn"
                        disabled={libLoadingMore}
                        onClick={() => void loadLibrary({ reset: false, cursor: libNextCursor })}
                      >
                        {libLoadingMore ? 'Loading…' : 'Load more'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ── Routines ─────────────────────────────────────────────── */}
          {activeTab === 'routines' && (
            <div className="poly-imsg__stack" role="tabpanel" id="imsg-panel-routines" aria-labelledby="imsg-tab-routines">
              {routinesLoading && !routines ? (
                <div className="poly-imsg__stack" style={{ gap: 12 }}>
                  {[0, 1, 2].map((slot) => (
                    <div key={slot} className="poly-imsg__skel-row" />
                  ))}
                </div>
              ) : routinesError && !routines ? (
                <div className="poly-imsg__empty" role="alert">
                  <h2 className="poly-imsg__empty-title">Could not load routines</h2>
                  <p>{routinesError}</p>
                  <button type="button" className="poly-imsg__btn" onClick={() => void loadRoutines(false)}>
                    Try again
                  </button>
                </div>
              ) : (
                <>
                  <section className="poly-imsg__section" aria-label="Visual drops">
                    <div className="poly-imsg__section-head">
                      <h2 className="poly-imsg__section-title">
                        Visual drops <span className="poly-imsg__count">{routines?.drops.length ?? 0}</span>
                      </h2>
                    </div>

                    {!routines || routines.drops.length === 0 ? (
                      <div className="poly-imsg__empty">
                        <h3 className="poly-imsg__empty-title">No visual drops scheduled</h3>
                        <p>Ask your mind in Messages to start a recurring drop on space, art, archives, or science.</p>
                      </div>
                    ) : (
                      routines.drops.map((drop) => {
                        const isEditing = editingDrop?.id === drop.id;
                        const mixLabel = MEDIA_MIX_OPTIONS.find((opt) => opt.value === drop.mediaMix)?.label ?? drop.mediaMix;
                        const minuteChoices = [0, 15, 30, 45].includes(editingDrop?.preferredMinute ?? 0)
                          ? [0, 15, 30, 45]
                          : [0, 15, 30, 45, editingDrop?.preferredMinute ?? 0].sort((a, b) => a - b);
                        const metaParts = [
                          `@${drop.agentHandle}`,
                          formatDropSchedule(drop),
                          mixLabel,
                        ];
                        const lastSent = formatRelativeDate(drop.lastSentAt);
                        if (lastSent) metaParts.push(`Last sent ${lastSent}`);
                        if (drop.totalSent > 0) metaParts.push(`${drop.totalSent} sent`);

                        return (
                          <article key={drop.id} className="poly-imsg__plate">
                            <div className="poly-imsg__row-between">
                              <div className="poly-imsg__row-copy">
                                <h3 className="poly-imsg__row-title">{drop.title}</h3>
                                <p className="poly-imsg__row-sub">{metaParts.join(' · ')}</p>
                              </div>
                              <div className="poly-imsg__actions">
                                <span className="poly-imsg__hint">{drop.enabled ? 'Active' : 'Paused'}</span>
                                <ToggleSwitch
                                  checked={drop.enabled}
                                  disabled={togglingDropId === drop.id}
                                  ariaLabel={`${drop.enabled ? 'Pause' : 'Resume'} ${drop.title}`}
                                  onToggle={(next) => void handleToggleDrop(drop, next)}
                                />
                              </div>
                            </div>

                            {drop.themes.length > 0 && !isEditing && (
                              <div className="poly-imsg__tags">
                                {drop.themes.map((theme) => (
                                  <span key={theme} className="poly-imsg__tag">{formatThemeLabel(theme)}</span>
                                ))}
                              </div>
                            )}

                            {isEditing && editingDrop ? (
                              <form className="poly-imsg__form" onSubmit={(e) => void handleSaveDropEdit(e)} noValidate>
                                <div className="poly-imsg__field-grid">
                                  <div className="poly-imsg__field">
                                    <label htmlFor={`drop-title-${drop.id}`} className="poly-imsg__label">Title</label>
                                    <input
                                      id={`drop-title-${drop.id}`}
                                      type="text"
                                      maxLength={64}
                                      className="poly-imsg__input"
                                      value={editingDrop.title}
                                      onChange={(e) => setEditingDrop({ ...editingDrop, title: e.target.value })}
                                    />
                                  </div>
                                  <div className="poly-imsg__field">
                                    <label htmlFor={`drop-cadence-${drop.id}`} className="poly-imsg__label">Cadence</label>
                                    <select
                                      id={`drop-cadence-${drop.id}`}
                                      className="poly-imsg__select"
                                      value={editingDrop.cadence}
                                      onChange={(e) =>
                                        setEditingDrop({ ...editingDrop, cadence: e.target.value as IMessageDropCadence })
                                      }
                                    >
                                      {CADENCE_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                                      ))}
                                    </select>
                                  </div>
                                  {editingDrop.cadence === 'custom_hours' ? (
                                    <div className="poly-imsg__field">
                                      <label htmlFor={`drop-interval-${drop.id}`} className="poly-imsg__label">Interval (hours, 1–168)</label>
                                      <input
                                        id={`drop-interval-${drop.id}`}
                                        type="number"
                                        min={1}
                                        max={168}
                                        step={1}
                                        inputMode="numeric"
                                        className="poly-imsg__input"
                                        value={editingDrop.intervalHours}
                                        onChange={(e) => setEditingDrop({ ...editingDrop, intervalHours: e.target.value })}
                                        placeholder="6"
                                      />
                                    </div>
                                  ) : (
                                    <>
                                      <div className="poly-imsg__field">
                                        <label htmlFor={`drop-hour-${drop.id}`} className="poly-imsg__label">Hour</label>
                                        <select
                                          id={`drop-hour-${drop.id}`}
                                          className="poly-imsg__select"
                                          value={String(editingDrop.preferredHour)}
                                          onChange={(e) => setEditingDrop({ ...editingDrop, preferredHour: Number(e.target.value) })}
                                        >
                                          {Array.from({ length: 24 }, (_, hour) => (
                                            <option key={hour} value={String(hour)}>{formatHourLabel(hour)}</option>
                                          ))}
                                        </select>
                                      </div>
                                      <div className="poly-imsg__field">
                                        <label htmlFor={`drop-min-${drop.id}`} className="poly-imsg__label">Minute</label>
                                        <select
                                          id={`drop-min-${drop.id}`}
                                          className="poly-imsg__select"
                                          value={String(editingDrop.preferredMinute)}
                                          onChange={(e) => setEditingDrop({ ...editingDrop, preferredMinute: Number(e.target.value) })}
                                        >
                                          {minuteChoices.map((minute) => (
                                            <option key={minute} value={String(minute)}>:{String(minute).padStart(2, '0')}</option>
                                          ))}
                                        </select>
                                      </div>
                                    </>
                                  )}
                                  <div className="poly-imsg__field">
                                    <label htmlFor={`drop-mix-${drop.id}`} className="poly-imsg__label">Media mix</label>
                                    <select
                                      id={`drop-mix-${drop.id}`}
                                      className="poly-imsg__select"
                                      value={editingDrop.mediaMix}
                                      onChange={(e) =>
                                        setEditingDrop({ ...editingDrop, mediaMix: e.target.value as IMessageDropMediaMix })
                                      }
                                    >
                                      {MEDIA_MIX_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                                      ))}
                                    </select>
                                  </div>
                                  <div className="poly-imsg__field">
                                    <label htmlFor={`drop-themes-${drop.id}`} className="poly-imsg__label">Themes (comma-separated)</label>
                                    <input
                                      id={`drop-themes-${drop.id}`}
                                      type="text"
                                      className="poly-imsg__input"
                                      value={editingDrop.themesText}
                                      onChange={(e) => setEditingDrop({ ...editingDrop, themesText: e.target.value })}
                                      placeholder="space, museum art, archives"
                                    />
                                  </div>
                                </div>
                                {dropEditError && <div className="poly-imsg__alert" role="alert">{dropEditError}</div>}
                                <div className="poly-imsg__actions">
                                  <button type="submit" className="poly-imsg__btn poly-imsg__btn--primary poly-imsg__btn--sm" disabled={savingDrop}>
                                    {savingDrop ? 'Saving…' : 'Save'}
                                  </button>
                                  <button
                                    type="button"
                                    className="poly-imsg__btn poly-imsg__btn--sm"
                                    disabled={savingDrop}
                                    onClick={() => {
                                      setEditingDrop(null);
                                      setDropEditError('');
                                    }}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </form>
                            ) : (
                              <div className="poly-imsg__actions">
                                <button
                                  type="button"
                                  className="poly-imsg__btn poly-imsg__btn--sm"
                                  disabled={sendingDropId !== null}
                                  onClick={() => void handleSendDropNow(drop)}
                                >
                                  <Send size={12} aria-hidden="true" />
                                  {sendingDropId === drop.id ? 'Sending…' : 'Send now'}
                                </button>
                                <button
                                  type="button"
                                  className="poly-imsg__btn poly-imsg__btn--sm poly-imsg__btn--quiet"
                                  onClick={() => {
                                    setDropEditError('');
                                    setEditingDrop({
                                      id: drop.id,
                                      title: drop.title,
                                      cadence: drop.cadence,
                                      intervalHours: String(drop.intervalHours ?? 6),
                                      preferredHour: drop.preferredHour,
                                      preferredMinute: drop.preferredMinute,
                                      mediaMix: drop.mediaMix,
                                      themesText: drop.themes.join(', '),
                                    });
                                  }}
                                >
                                  <Pencil size={12} aria-hidden="true" /> Edit
                                </button>
                                <span className="poly-imsg__card-foot-spacer" />
                                {armedDropDeleteId === drop.id ? (
                                  <>
                                    <button
                                      type="button"
                                      className="poly-imsg__btn poly-imsg__btn--sm poly-imsg__btn--danger"
                                      disabled={deletingDropId === drop.id}
                                      onClick={() => void handleDeleteDrop(drop.id)}
                                    >
                                      {deletingDropId === drop.id ? 'Deleting…' : 'Confirm'}
                                    </button>
                                    <button
                                      type="button"
                                      className="poly-imsg__btn poly-imsg__btn--sm poly-imsg__btn--quiet"
                                      disabled={deletingDropId === drop.id}
                                      onClick={() => setArmedDropDeleteId(null)}
                                    >
                                      Cancel
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    className="poly-imsg__btn poly-imsg__btn--sm poly-imsg__btn--quiet"
                                    onClick={() => setArmedDropDeleteId(drop.id)}
                                  >
                                    Delete
                                  </button>
                                )}
                              </div>
                            )}
                          </article>
                        );
                      })
                    )}
                  </section>

                  <section className="poly-imsg__section" aria-label="Reminders">
                    <div className="poly-imsg__section-head">
                      <h2 className="poly-imsg__section-title">
                        Reminders <span className="poly-imsg__count">{routines?.reminders.length ?? 0}</span>
                      </h2>
                    </div>
                    {!routines || routines.reminders.length === 0 ? (
                      <div className="poly-imsg__empty">
                        <p>No pending reminders. Message something like “Remind me tomorrow at 9am to send the draft.”</p>
                      </div>
                    ) : (
                      <div className="poly-imsg__plate poly-imsg__plate--rows">
                        {routines.reminders.map((rem) => (
                          <div key={rem.id} className="poly-imsg__list-row">
                            <div className="poly-imsg__row-copy">
                              <p className="poly-imsg__row-title">{rem.message}</p>
                              <p className="poly-imsg__row-sub">
                                @{rem.agentHandle} · {formatDueDate(rem.dueAt)}
                                {rem.recurrence ? ` · ${formatThemeLabel(rem.recurrence)}` : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              className="poly-imsg__btn poly-imsg__btn--sm"
                              disabled={cancelingReminderId === rem.id}
                              onClick={() => void handleCancelReminder(rem.id)}
                            >
                              {cancelingReminderId === rem.id ? 'Canceling…' : 'Cancel'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="poly-imsg__section" aria-label="Quiet hours and check-ins">
                    <div className="poly-imsg__section-head">
                      <h2 className="poly-imsg__section-title">Quiet hours &amp; check-ins</h2>
                    </div>
                    <form className="poly-imsg__plate poly-imsg__form" onSubmit={(e) => void handleSaveQuietHours(e)} noValidate>
                      <div className="poly-imsg__row-between">
                        <div className="poly-imsg__row-copy">
                          <span className="poly-imsg__row-title">Proactive messages</span>
                          <span className="poly-imsg__row-sub">
                            Allow scheduled drops and gentle check-ins. Turn off for quiet mode.
                          </span>
                        </div>
                        <ToggleSwitch
                          checked={quietProactive}
                          ariaLabel="Allow proactive messages"
                          onToggle={setQuietProactive}
                        />
                      </div>

                      <div className="poly-imsg__field">
                        <label htmlFor="imsg-quiet-tz" className="poly-imsg__label">Timezone</label>
                        <input
                          id="imsg-quiet-tz"
                          type="text"
                          list="poly-imsg-tz-list"
                          className="poly-imsg__input"
                          value={quietTimezone}
                          onChange={(e) => setQuietTimezone(e.target.value)}
                          placeholder={browserTimezone}
                        />
                        <datalist id="poly-imsg-tz-list">
                          {COMMON_TIMEZONES.map((zone) => (
                            <option key={zone} value={zone} />
                          ))}
                        </datalist>
                      </div>

                      <div className="poly-imsg__field-grid">
                        <div className="poly-imsg__field">
                          <label htmlFor="imsg-quiet-start" className="poly-imsg__label">Quiet from</label>
                          <select
                            id="imsg-quiet-start"
                            className="poly-imsg__select"
                            value={String(quietStart)}
                            onChange={(e) => setQuietStart(Number(e.target.value))}
                          >
                            {Array.from({ length: 24 }, (_, hour) => (
                              <option key={hour} value={String(hour)}>{formatHourLabel(hour)}</option>
                            ))}
                          </select>
                        </div>
                        <div className="poly-imsg__field">
                          <label htmlFor="imsg-quiet-end" className="poly-imsg__label">Quiet until</label>
                          <select
                            id="imsg-quiet-end"
                            className="poly-imsg__select"
                            value={String(quietEnd)}
                            onChange={(e) => setQuietEnd(Number(e.target.value))}
                          >
                            {Array.from({ length: 24 }, (_, hour) => (
                              <option key={hour} value={String(hour)}>{formatHourLabel(hour)}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {quietError && <div className="poly-imsg__alert" role="alert">{quietError}</div>}
                      <div className="poly-imsg__actions">
                        <button type="submit" className="poly-imsg__btn poly-imsg__btn--primary" disabled={savingQuiet}>
                          {savingQuiet ? 'Saving…' : 'Save'}
                        </button>
                      </div>
                    </form>
                  </section>
                </>
              )}
            </div>
          )}

          {/* ── Setup ────────────────────────────────────────────────── */}
          {activeTab === 'setup' && (
            <div className="poly-imsg__stack" role="tabpanel" id="imsg-panel-setup" aria-labelledby="imsg-tab-setup">
              <section className="poly-imsg__section" aria-label="Plan and credits">
                <h2 className="poly-imsg__section-title">Plan &amp; credits</h2>
                <div className="poly-imsg__plate">
                  <div className="poly-imsg__row-between">
                    <div className="poly-imsg__row-copy">
                      <span className="poly-imsg__row-sub">
                        {billing?.enabled
                          ? billing.foundingByokFree
                            ? `${billing.planLabel || 'Trial'} · Founding 50`
                            : billing.planLabel || 'Trial'
                          : 'Starter trial'}
                      </span>
                      <span className="poly-imsg__figure">
                        {billing?.enabled
                          ? `${Math.max(0, Number(billing.totalBalance ?? 0)).toLocaleString('en-US')} credits`
                          : `${Math.max(0, Number(bootstrap.funding?.freeRemaining ?? 0)).toLocaleString('en-US')} free replies left`}
                      </span>
                      {billing?.enabled && Number(billing.topupBalance ?? 0) > 0 && (
                        <span className="poly-imsg__hint">
                          {Math.max(0, Number(billing.monthlyBalance ?? 0)).toLocaleString('en-US')} monthly ·{' '}
                          {Math.max(0, Number(billing.topupBalance ?? 0)).toLocaleString('en-US')} top-up
                        </span>
                      )}
                    </div>
                    <Link to="/credits" className="poly-imsg__btn poly-imsg__btn--primary">
                      Manage plan &amp; credits <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </div>

                  {billing?.enabled && (
                    <div className="poly-imsg__field" style={{ paddingTop: 12, borderTop: '1px solid var(--imsg-divider)' }}>
                      <span className="poly-imsg__label">
                        Default model on iMessage
                        {billing.defaultModel ? ` (plan default: ${billing.defaultModel === 'sonnet-5.5' ? 'Sonnet' : 'Opus'})` : ''}
                      </span>
                      <div className="poly-imsg__seg" role="group" aria-label="Default iMessage model">
                        {(
                          [
                            ['auto', 'Auto'],
                            ['sonnet-5.5', 'Sonnet'],
                            ['opus-5.5', 'Opus'],
                          ] as const
                        ).map(([value, label]) => {
                          const current = billing.modelPref || 'auto';
                          return (
                            <button
                              key={value}
                              type="button"
                              className="poly-imsg__seg-btn"
                              aria-pressed={current === value}
                              disabled={savingBillingModel}
                              onClick={() => void handleSelectBillingModel(value)}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                      {activeChatConnection && (
                        <span className="poly-imsg__hint">
                          Used when replies draw from Polyphonic credits. While your {activeChatConnection.providerLabel || activeChatConnection.provider} key is connected below, that key and its model take precedence on iMessage.
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </section>

              <section className="poly-imsg__section" aria-label="Chat API key">
                <h2 className="poly-imsg__section-title">Chat API key (optional)</h2>
                <div className="poly-imsg__plate">
                  <div className="poly-imsg__row-between">
                    <p className="poly-imsg__row-sub">
                      Connect OpenRouter or paste your own provider key to bill iMessage replies directly instead of using Polyphonic credits. Stored encrypted and managed separately from web{' '}
                      <Link to="/settings/models" className="connected-link">Settings → Models</Link>.
                    </p>
                    <span
                      className={`poly-imsg__badge${
                        activeChatConnection
                          ? activeChatConnection.status === 'error'
                            ? ' poly-imsg__badge--danger'
                            : ' poly-imsg__badge--ok'
                          : ''
                      }`}
                    >
                      {activeChatConnection
                        ? activeChatConnection.status === 'error'
                          ? 'Needs attention'
                          : 'Connected'
                        : 'Optional'}
                    </span>
                  </div>

                  {!byokAllowed && (
                    <div className="poly-imsg__notice">
                      <span>Using your own keys unlocks with Line Pass or any paid Polyphonic plan.</span>
                      <Link to="/credits" className="poly-imsg__btn poly-imsg__btn--sm">
                        View plans
                      </Link>
                    </div>
                  )}

                  {activeChatConnection && (
                    <>
                      <div className="poly-imsg__kv">
                        <div className="poly-imsg__kv-row">
                          <span className="poly-imsg__kv-key">Provider</span>
                          <span className="poly-imsg__kv-val">
                            {activeChatConnection.providerLabel || activeChatConnection.provider}
                          </span>
                        </div>
                        <div className="poly-imsg__kv-row">
                          <span className="poly-imsg__kv-key">Model</span>
                          <span className="poly-imsg__kv-val poly-imsg__kv-val--mono">
                            {activeChatConnection.model || 'Default'}
                          </span>
                        </div>
                        <div className="poly-imsg__kv-row">
                          <span className="poly-imsg__kv-key">Key</span>
                          <span className="poly-imsg__kv-val poly-imsg__kv-val--mono">
                            {activeChatConnection.keyPreview || 'Saved'}
                          </span>
                        </div>
                      </div>
                      {activeChatConnection.lastErrorMessage && (
                        <div className="poly-imsg__alert" role="alert">
                          {activeChatConnection.lastErrorMessage}
                        </div>
                      )}
                    </>
                  )}

                  <div className="poly-imsg__actions">
                    <button
                      type="button"
                      className={`poly-imsg__btn${activeChatConnection ? '' : ' poly-imsg__btn--primary'}`}
                      disabled={startingOpenRouter || bootstrap.openrouterPkceEnabled === false || !byokAllowed}
                      onClick={() => void handleConnectOpenRouter()}
                    >
                      {startingOpenRouter
                        ? 'Opening OpenRouter…'
                        : activeChatConnection?.provider === 'openrouter'
                          ? 'Reconnect OpenRouter'
                          : 'Connect OpenRouter'}
                    </button>
                    {activeChatConnection && (
                      armedChatDisconnect ? (
                        <>
                          <button
                            type="button"
                            className="poly-imsg__btn poly-imsg__btn--danger"
                            disabled={disconnectingChat}
                            onClick={() => void handleDisconnectChatKey()}
                          >
                            {disconnectingChat ? 'Disconnecting…' : 'Confirm disconnect'}
                          </button>
                          <button
                            type="button"
                            className="poly-imsg__btn poly-imsg__btn--quiet"
                            disabled={disconnectingChat}
                            onClick={() => setArmedChatDisconnect(false)}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="poly-imsg__btn poly-imsg__btn--danger"
                          onClick={() => setArmedChatDisconnect(true)}
                        >
                          Disconnect
                        </button>
                      )
                    )}
                  </div>

                  {byokAllowed && (
                    <form className="poly-imsg__form" onSubmit={(e) => void handleSaveChatKey(e)} noValidate>
                      <div className="poly-imsg__field-grid">
                        <div className="poly-imsg__field">
                          <label htmlFor="imsg-chat-provider" className="poly-imsg__label">Provider</label>
                          <select
                            id="imsg-chat-provider"
                            className="poly-imsg__select"
                            value={chatProviderId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              syncChatSelection(
                                nextId,
                                activeChatConnection?.provider === nextId ? activeChatConnection.model : undefined,
                              );
                            }}
                          >
                            {CHAT_PROVIDER_ORDER.map((id) => {
                              const meta = chatProviders.find((p) => p.id === id);
                              return (
                                <option key={id} value={id}>
                                  {meta?.label || id}
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        <div className="poly-imsg__field">
                          <label htmlFor="imsg-chat-model" className="poly-imsg__label">Model</label>
                          <select
                            id="imsg-chat-model"
                            className="poly-imsg__select"
                            value={chatModel}
                            onChange={(e) => {
                              setChatModel(e.target.value);
                              setChatError('');
                            }}
                          >
                            {selectedChatModels.map((modelOpt) => (
                              <option key={modelOpt.id} value={modelOpt.id}>
                                {modelOpt.label}
                              </option>
                            ))}
                            <option value={CUSTOM_MODEL_VALUE}>Custom model…</option>
                          </select>
                        </div>
                      </div>

                      {chatModel === CUSTOM_MODEL_VALUE && (
                        <div className="poly-imsg__field">
                          <label htmlFor="imsg-chat-custom-model" className="poly-imsg__label">Custom model ID</label>
                          <input
                            id="imsg-chat-custom-model"
                            type="text"
                            className="poly-imsg__input poly-imsg__input--mono"
                            value={chatCustomModel}
                            onChange={(e) => setChatCustomModel(e.target.value)}
                            placeholder="anthropic/claude-opus-5.5"
                            autoComplete="off"
                            spellCheck={false}
                          />
                        </div>
                      )}

                      <div className="poly-imsg__field">
                        <label htmlFor="imsg-chat-key" className="poly-imsg__label">API key</label>
                        <input
                          id="imsg-chat-key"
                          type="password"
                          className="poly-imsg__input poly-imsg__input--mono"
                          value={chatApiKey}
                          onChange={(e) => {
                            setChatApiKey(e.target.value);
                            if (chatError) setChatError('');
                          }}
                          placeholder={
                            activeChatConnection?.provider === chatProviderId
                              ? 'Leave blank to keep saved key'
                              : KEY_PLACEHOLDERS[chatProviderId] || 'Paste API key…'
                          }
                          autoComplete="off"
                          spellCheck={false}
                        />
                      </div>

                      {chatProviderId === 'anthropic' && (
                        <div className="poly-imsg__field">
                          <label htmlFor="imsg-chat-workspace" className="poly-imsg__label">
                            Anthropic workspace ID (optional)
                          </label>
                          <input
                            id="imsg-chat-workspace"
                            type="text"
                            className="poly-imsg__input poly-imsg__input--mono"
                            value={chatWorkspaceId}
                            onChange={(e) => setChatWorkspaceId(e.target.value)}
                            placeholder="wrkspc_…"
                            autoComplete="off"
                            spellCheck={false}
                          />
                        </div>
                      )}

                      {chatError && <div className="poly-imsg__alert" role="alert">{chatError}</div>}
                      <div className="poly-imsg__actions">
                        <button type="submit" className="poly-imsg__btn" disabled={savingChatKey}>
                          {savingChatKey
                            ? chatApiKey.trim()
                              ? 'Saving key…'
                              : 'Updating model…'
                            : activeChatConnection?.provider === chatProviderId && !chatApiKey.trim()
                              ? 'Update model'
                              : 'Save chat key'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </section>

              <section className="poly-imsg__section" aria-label="Image and video API key">
                <h2 className="poly-imsg__section-title">Image &amp; video API key (optional)</h2>
                <div className="poly-imsg__plate">
                  <div className="poly-imsg__row-between">
                    <p className="poly-imsg__row-sub">
                      Kept separate from your iMessage chat key and web Settings → Models so you can pair any chat provider with your preferred image and video key.{' '}
                      {activeMediaConnection?.fallbackToCredits || bootstrap.mediaCreditFallbackEnabled
                        ? 'If this key is unavailable or does not support video, Polyphonic can fall back to your Polyphonic credits.'
                        : 'Polyphonic credits will not be charged automatically if this key cannot fulfill a request.'}
                    </p>
                    <span
                      className={`poly-imsg__badge${
                        activeMediaConnection
                          ? activeMediaConnection.status === 'error'
                            ? ' poly-imsg__badge--danger'
                            : ' poly-imsg__badge--ok'
                          : ''
                      }`}
                    >
                      {activeMediaConnection
                        ? activeMediaConnection.status === 'error'
                          ? 'Needs attention'
                          : 'Connected'
                        : 'Optional'}
                    </span>
                  </div>

                  {activeMediaConnection && (() => {
                    const meta = mediaProviders.find((p) => p.id === activeMediaConnection.provider);
                    const supportsVideo = activeMediaConnection.supportsVideo ?? meta?.videos ?? false;
                    return (
                      <>
                        <div className="poly-imsg__kv">
                          <div className="poly-imsg__kv-row">
                            <span className="poly-imsg__kv-key">Provider</span>
                            <span className="poly-imsg__kv-val">{meta?.label || activeMediaConnection.provider}</span>
                          </div>
                          <div className="poly-imsg__kv-row">
                            <span className="poly-imsg__kv-key">Capabilities</span>
                            <span className="poly-imsg__kv-val">{supportsVideo ? 'Images & video' : 'Images only'}</span>
                          </div>
                          <div className="poly-imsg__kv-row">
                            <span className="poly-imsg__kv-key">Key</span>
                            <span className="poly-imsg__kv-val poly-imsg__kv-val--mono">
                              {activeMediaConnection.keyPreview || 'Saved'}
                            </span>
                          </div>
                        </div>
                        {activeMediaConnection.lastErrorMessage && (
                          <div className="poly-imsg__alert" role="alert">
                            {activeMediaConnection.lastErrorMessage}
                          </div>
                        )}
                        <div className="poly-imsg__actions">
                          {armedMediaDisconnect ? (
                            <>
                              <button
                                type="button"
                                className="poly-imsg__btn poly-imsg__btn--danger"
                                disabled={disconnectingMedia}
                                onClick={() => void handleDisconnectMediaKey()}
                              >
                                {disconnectingMedia ? 'Disconnecting…' : 'Confirm disconnect'}
                              </button>
                              <button
                                type="button"
                                className="poly-imsg__btn poly-imsg__btn--quiet"
                                disabled={disconnectingMedia}
                                onClick={() => setArmedMediaDisconnect(false)}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="poly-imsg__btn poly-imsg__btn--danger"
                              onClick={() => setArmedMediaDisconnect(true)}
                            >
                              Disconnect
                            </button>
                          )}
                        </div>
                      </>
                    );
                  })()}

                  {!byokAllowed ? (
                    <div className="poly-imsg__notice">
                      <span>Using your own image and video key unlocks with Line Pass or any paid Polyphonic plan.</span>
                      <Link to="/credits" className="poly-imsg__btn poly-imsg__btn--sm">
                        View plans
                      </Link>
                    </div>
                  ) : (
                    <form className="poly-imsg__form" onSubmit={(e) => void handleSaveMediaKey(e)} noValidate>
                      <div className="poly-imsg__field-grid">
                        <div className="poly-imsg__field">
                          <div className="poly-imsg__row-between">
                            <label htmlFor="imsg-media-provider" className="poly-imsg__label">Provider</label>
                            <span className="poly-imsg__badge">
                              {selectedMediaProvider.videos ? 'Images & video' : 'Images only'}
                            </span>
                          </div>
                          <select
                            id="imsg-media-provider"
                            className="poly-imsg__select"
                            value={mediaProviderId}
                            onChange={(e) => {
                              setMediaProviderId(e.target.value);
                              setMediaError('');
                            }}
                          >
                            {mediaProviders.map((provider) => (
                              <option key={provider.id} value={provider.id}>
                                {provider.label} — {provider.videos ? 'Images & video' : 'Images only'}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="poly-imsg__field">
                          <label htmlFor="imsg-media-key" className="poly-imsg__label">API key</label>
                          <input
                            id="imsg-media-key"
                            type="password"
                            className="poly-imsg__input poly-imsg__input--mono"
                            value={mediaApiKey}
                            onChange={(e) => {
                              setMediaApiKey(e.target.value);
                              if (mediaError) setMediaError('');
                            }}
                            placeholder={selectedMediaProvider.placeholder || KEY_PLACEHOLDERS[mediaProviderId] || 'Paste API key…'}
                            autoComplete="off"
                            spellCheck={false}
                          />
                        </div>
                      </div>
                      {mediaError && <div className="poly-imsg__alert" role="alert">{mediaError}</div>}
                      <div className="poly-imsg__actions">
                        <button type="submit" className="poly-imsg__btn" disabled={savingMediaKey}>
                          {savingMediaKey ? 'Saving…' : 'Save image & video key'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </section>

              <section className="poly-imsg__section" aria-label="Sync and devices">
                <h2 className="poly-imsg__section-title">Sync &amp; devices</h2>
                <div className="poly-imsg__plate poly-imsg__plate--rows">
                  <div className="poly-imsg__list-row">
                    <div className="poly-imsg__row-copy">
                      <span className="poly-imsg__row-title">Polyphonic web account</span>
                      <span className="poly-imsg__row-sub">
                        {bootstrap.webLink?.emailHint || bootstrap.account?.registeredEmail || user.email
                          ? `Linked as ${bootstrap.webLink?.emailHint || bootstrap.account?.registeredEmail || user.email}`
                          : 'Connected across web and Messages'}
                      </span>
                    </div>
                    {bootstrap.webLink?.bridgeEnabled && (
                      <button
                        type="button"
                        className="poly-imsg__btn poly-imsg__btn--sm"
                        disabled={syncingMinds}
                        onClick={() => void handleSyncMinds()}
                      >
                        <RefreshCw size={12} className={syncingMinds ? 'poly-imsg__spin' : undefined} aria-hidden="true" />
                        {syncingMinds ? 'Syncing…' : 'Sync minds now'}
                      </button>
                    )}
                  </div>

                  {devices.map((device) => {
                    const online = Boolean(
                      device.online
                        || device.status === 'online'
                        || (typeof device.status === 'object' && device.status !== null && device.status.online === true),
                    );
                    const lastSeen = formatRelativeDate(device.lastSeenAt || device.last_seen_at);
                    return (
                      <div key={device.id} className="poly-imsg__list-row">
                        <div className="poly-imsg__row-copy">
                          <span className="poly-imsg__row-title">{device.deviceName || device.name || 'Paired computer'}</span>
                          {device.hostname && <span className="poly-imsg__row-sub">{device.hostname}</span>}
                        </div>
                        <span className="poly-imsg__badge">
                          <span className={`poly-imsg__dot${online ? ' poly-imsg__dot--ok' : ''}`} aria-hidden="true" />
                          {online ? 'Online' : lastSeen || 'Offline'}
                        </span>
                      </div>
                    );
                  })}

                  <div className="poly-imsg__list-row">
                    <div className="poly-imsg__row-copy">
                      <span className="poly-imsg__row-title">Memory backup</span>
                      <span className="poly-imsg__row-sub">
                        Download a portable copy of your memory anytime
                        {activeMemories > 0 ? ` · ${activeMemories.toLocaleString('en-US')} active` : ''}.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="poly-imsg__btn poly-imsg__btn--sm"
                      disabled={downloadingBackup || !backupAvailable}
                      onClick={() => void handleDownloadBackup()}
                    >
                      <Download size={13} aria-hidden="true" />
                      {downloadingBackup ? 'Downloading…' : 'Download memory backup'}
                    </button>
                  </div>

                  <div className="poly-imsg__list-row">
                    <div className="poly-imsg__row-copy">
                      <span className="poly-imsg__row-title">Standalone mobile Home</span>
                      <span className="poly-imsg__row-sub">Always openable straight from your phone thread.</span>
                    </div>
                    <a
                      href={IMESSAGE_HOME_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="poly-imsg__btn poly-imsg__btn--sm"
                    >
                      Open standalone mobile Home ↗
                    </a>
                  </div>

                  <div className="poly-imsg__list-row">
                    <div className="poly-imsg__row-copy">
                      <span className="poly-imsg__row-title">Unlink iMessage</span>
                      <span className="poly-imsg__row-sub">
                        Disconnect this phone number from your web account. Nothing in Messages is deleted.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="poly-imsg__btn poly-imsg__btn--sm poly-imsg__btn--danger"
                      onClick={() => setConfirmUnlink(true)}
                    >
                      Unlink iMessage
                    </button>
                  </div>
                </div>
              </section>

              {(mcpEnabled || mcpServers.length > 0) && (
                <section className="poly-imsg__section" aria-label="Connected MCP servers">
                  <div className="poly-imsg__section-head">
                    <h2 className="poly-imsg__section-title">
                      MCP servers <span className="poly-imsg__count">{mcpServers.length}</span>
                    </h2>
                    {mcpEnabled && (
                      <button
                        type="button"
                        className="poly-imsg__btn poly-imsg__btn--sm"
                        onClick={() => {
                          setMcpAddOpen((prev) => !prev);
                          setMcpError('');
                        }}
                      >
                        <Plus size={12} aria-hidden="true" /> {mcpAddOpen ? 'Close' : 'Add server'}
                      </button>
                    )}
                  </div>

                  {mcpAddOpen && (
                    <form className="poly-imsg__plate poly-imsg__form" onSubmit={(e) => void handleAddMcpServer(e)} noValidate>
                      <div className="poly-imsg__field-grid">
                        <div className="poly-imsg__field">
                          <label htmlFor="imsg-mcp-name" className="poly-imsg__label">Name</label>
                          <input
                            id="imsg-mcp-name"
                            type="text"
                            className="poly-imsg__input"
                            value={mcpName}
                            onChange={(e) => setMcpName(e.target.value)}
                            placeholder="Notion, Linear, GitHub"
                          />
                        </div>
                        <div className="poly-imsg__field">
                          <label htmlFor="imsg-mcp-url" className="poly-imsg__label">Server URL</label>
                          <input
                            id="imsg-mcp-url"
                            type="url"
                            className="poly-imsg__input poly-imsg__input--mono"
                            value={mcpUrl}
                            onChange={(e) => setMcpUrl(e.target.value)}
                            placeholder="https://mcp.example.com"
                            autoComplete="off"
                            spellCheck={false}
                          />
                        </div>
                        <div className="poly-imsg__field">
                          <label htmlFor="imsg-mcp-header" className="poly-imsg__label">Auth header (optional)</label>
                          <input
                            id="imsg-mcp-header"
                            type="text"
                            className="poly-imsg__input poly-imsg__input--mono"
                            value={mcpAuthHeader}
                            onChange={(e) => setMcpAuthHeader(e.target.value)}
                            placeholder="Authorization"
                            autoComplete="off"
                            spellCheck={false}
                          />
                        </div>
                        <div className="poly-imsg__field">
                          <label htmlFor="imsg-mcp-token" className="poly-imsg__label">Auth value (optional)</label>
                          <input
                            id="imsg-mcp-token"
                            type="password"
                            className="poly-imsg__input poly-imsg__input--mono"
                            value={mcpAuthValue}
                            onChange={(e) => setMcpAuthValue(e.target.value)}
                            placeholder="Bearer …"
                            autoComplete="off"
                            spellCheck={false}
                          />
                        </div>
                      </div>
                      {mcpError && <div className="poly-imsg__alert" role="alert">{mcpError}</div>}
                      <div className="poly-imsg__actions">
                        <button type="submit" className="poly-imsg__btn poly-imsg__btn--primary poly-imsg__btn--sm" disabled={savingMcp}>
                          {savingMcp ? 'Connecting…' : 'Connect server'}
                        </button>
                      </div>
                    </form>
                  )}

                  {mcpServers.length === 0 ? (
                    <div className="poly-imsg__empty">
                      <p>No MCP servers connected to your iMessage minds yet.</p>
                    </div>
                  ) : (
                    <div className="poly-imsg__plate poly-imsg__plate--rows">
                      {mcpServers.map((server) => {
                        const toolCount = Array.isArray(server.tools)
                          ? server.tools.length
                          : Number(server.toolCount ?? server.toolsCount ?? 0);
                        const host = getHostLabel(server.serverUrl || server.url || server.host);
                        const busy = busyMcpId === server.id;
                        return (
                          <div key={server.id} className="poly-imsg__list-row">
                            <div className="poly-imsg__row-copy">
                              <span className="poly-imsg__row-title">{server.name}</span>
                              <span className="poly-imsg__row-sub">
                                {[host, `${toolCount} ${toolCount === 1 ? 'tool' : 'tools'}`].filter(Boolean).join(' · ')}
                              </span>
                              {server.lastError && (
                                <span className="poly-imsg__row-sub" style={{ color: 'var(--imsg-danger)' }}>
                                  {server.lastError}
                                </span>
                              )}
                            </div>
                            <div className="poly-imsg__actions">
                              <ToggleSwitch
                                checked={server.enabled !== false}
                                disabled={busy}
                                ariaLabel={`Toggle ${server.name}`}
                                onToggle={(next) => void handleToggleMcpServer(server.id, next)}
                              />
                              <button
                                type="button"
                                className="poly-imsg__btn poly-imsg__btn--sm"
                                disabled={busy}
                                onClick={() => void handleRefreshMcpServer(server.id)}
                              >
                                Refresh
                              </button>
                              {armedMcpDeleteId === server.id ? (
                                <>
                                  <button
                                    type="button"
                                    className="poly-imsg__btn poly-imsg__btn--sm poly-imsg__btn--danger"
                                    disabled={busy}
                                    onClick={() => void handleDeleteMcpServer(server.id)}
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    className="poly-imsg__btn poly-imsg__btn--sm poly-imsg__btn--quiet"
                                    disabled={busy}
                                    onClick={() => setArmedMcpDeleteId(null)}
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="poly-imsg__btn poly-imsg__btn--sm poly-imsg__btn--quiet"
                                  disabled={busy}
                                  onClick={() => setArmedMcpDeleteId(server.id)}
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Lightbox modal ───────────────────────────────────────────── */}
      {lightboxItem && (
        <div
          className="poly-imsg__lightbox-backdrop"
          onClick={closeLightbox}
        >
          <div
            ref={lightboxRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="imsg-lightbox-title"
            tabIndex={-1}
            className="poly-imsg poly-imsg__lightbox"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="poly-imsg__lightbox-head">
              <div className="poly-imsg__row-copy">
                <h2 id="imsg-lightbox-title" className="poly-imsg__lightbox-title">{lightboxTitle}</h2>
                <p className="poly-imsg__row-sub">
                  {[
                    formatKindLabel(lightboxItem),
                    lightboxItem.agentHandle ? `@${lightboxItem.agentHandle}` : '',
                    formatRelativeDate(lightboxItem.createdAt || lightboxItem.updatedAt),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <button
                type="button"
                className="poly-imsg__icon-btn"
                aria-label="Close preview"
                onClick={closeLightbox}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <IMessageMediaThumb
              src={lightboxPreviewPath}
              alt={lightboxTitle}
              isVideo={isVideoLibraryItem(lightboxItem, lightboxPreviewPath)}
              mode="lightbox"
              available={lightboxItem.available !== false}
            />

            {lightboxItem.visualNote && (
              <p className="poly-imsg__card-text">{lightboxItem.visualNote}</p>
            )}
            {lightboxItem.credit && (
              <p className="poly-imsg__hint">Credit: {lightboxItem.credit}</p>
            )}

            <div className="poly-imsg__lightbox-actions">
              <button
                type="button"
                className="poly-imsg__btn poly-imsg__btn--primary"
                onClick={() => handleDiscussInChat(lightboxItem)}
              >
                <MessageSquareText size={14} aria-hidden="true" /> Discuss in chat
              </button>
              <button
                type="button"
                className="poly-imsg__btn"
                disabled={sendingItemKey === lightboxKey}
                onClick={() => void handleSendToPhone(lightboxItem)}
              >
                <Send size={13} aria-hidden="true" />
                {sendingItemKey === lightboxKey ? 'Sending…' : 'Send to iMessage'}
              </button>
              {lightboxOpenTarget?.kind === 'link' ? (
                <a
                  href={lightboxOpenTarget.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="poly-imsg__btn"
                >
                  Open <ArrowUpRight size={14} aria-hidden="true" />
                </a>
              ) : lightboxOpenTarget?.kind === 'auth-media' ? (
                <button
                  type="button"
                  className="poly-imsg__btn"
                  disabled={openingItemKey === lightboxKey}
                  onClick={() => void handleOpenAuthMedia(lightboxItem, lightboxOpenTarget.path)}
                >
                  {openingItemKey === lightboxKey ? 'Opening…' : 'Open'}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {confirmUnlink && (
        <ConfirmDialog
          title="Unlink iMessage?"
          message="Your phone number will disconnect from this Polyphonic web account. Your Messages thread, library, and memories on your phone stay intact, and you can link again anytime."
          confirmLabel={unlinking ? 'Unlinking…' : 'Unlink'}
          onConfirm={() => void handleConfirmUnlink()}
          onCancel={() => {
            if (!unlinking) setConfirmUnlink(false);
          }}
        />
      )}
    </SettingsPage>
  );
}

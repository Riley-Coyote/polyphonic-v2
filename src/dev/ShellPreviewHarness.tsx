import '@/styles/shell-frame.css';
import '@/styles/shell-chat.css';
import '@/styles/shell-places.css';
import '@/styles/shell-drawers.css';
import '@/styles/shell-media.css';
import '@/styles/shell-motion.css';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type RefObject,
} from 'react';
import {
  Activity,
  Archive,
  ArrowUp,
  AtSign,
  Bot,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Command,
  Copy,
  Cpu,
  Download,
  Eye,
  Folder,
  FolderOpen,
  Globe,
  Hash,
  HelpCircle,
  KeyRound,
  Link2,
  MessagesSquare,
  Mic,
  Moon,
  MoreHorizontal,
  NotebookText,
  Palette,
  PanelLeft,
  PanelRight,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  User,
} from 'lucide-react';
import {
  DARK_PALETTES,
  LIGHT_PALETTES,
  PAIRED_THEMES,
  useThemeStore,
  type AppearanceMode,
  type DarkPaletteId,
  type EmptyStageBg,
  type LightPaletteId,
} from '@/stores/themeStore';
import { useShellVersionStore, type ShellVersion } from '@/stores/shellVersionStore';
import { useAuthStore } from '@/stores/authStore';
import { useMobileShellStore } from '@/stores/mobileShellStore';
import { useProjectStore } from '@/stores/projectStore';
import { useThreadStore, type Thread } from '@/stores/threadStore';
import MobileNavDrawer from '@/components/mobile/MobileNavDrawer';
import { ShellMarksLayer } from '@/components/shell/ShellMarks';
import { AgentDendrite } from '@/components/shell/AgentDendrite';
import { CompanionOrbDock } from '@/components/shell/CompanionOrb';
import PolyphonicMark from '@/components/PolyphonicMark';
import { NewChatHero, NewChatStarterDeck } from '@/components/chat/NewChatStage';
import { HarnessLogo } from '@/components/shell/HarnessLogo';
import { MemoryRail } from '@/components/shell/rails/MemoryRail';
import { PROFILE_TABS } from '@/components/shell/rails/ProfileRail';
import { MiniCardPreview } from '@/pages/settings/AppearanceSettings';
import { TopoContourCanvas } from '@/components/chat/TopoContourCanvas';
const LazyAlpinePaintingCanvas = lazy(() => import('@/components/frontdoor/AlpinePaintingCanvas'));
import ExpressiveField from '@/components/ExpressiveField';
import RichBody from '@/components/rich/RichBody';
import EffortControl from '@/components/composer/EffortControl';
import {
  ChatTargetPicker,
  type ChatTarget,
  type ChatTargetAgentOption,
} from '@/components/composer/ChatTargetPicker';
import { ObserverWell } from '@/components/composer/Composer';
import { getChatModelLabel } from '@/lib/chatRuntime';
import { Drawer } from '@/components/ui/luca';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import ContinuityTraceDrawer from '@/components/drawers/ContinuityTraceDrawer';
import ThreadDetailDrawer from '@/components/drawers/ThreadDetailDrawer';
import NotificationsDrawer from '@/components/drawers/NotificationsDrawer';
import ActivityTimelineDrawer from '@/components/drawers/ActivityTimelineDrawer';
import ObserverDrawer from '@/components/drawers/ObserverDrawer';
import {
  createPreviewThreadDetail,
  PREVIEW_ACTIVITY_ENTRIES,
  PREVIEW_INITIATIONS,
  PREVIEW_OBSERVER_CHAT,
  PREVIEW_OBSERVER_NOTES,
  PREVIEW_TRACE_BY_TURN,
} from '@/dev/drawerPreviewFixtures';
import {
  PUBLIC_AUDIT_SCREENS,
  renderPublicAuditScreen,
} from '@/dev/PublicAuditScreens';
import {
  AccountBillingAuditScreen,
  AUDIT_MENU_ITEMS,
  AUDIT_SCREENS,
  auditLipTitle,
  BillingCheckoutAuditScreen,
  BillingReturnAuditScreen,
  CreditChatAuditScreen,
  EmptyStatesAuditScreen,
  GroupRoomAuditScreen,
  isAuditScreen,
  RichOverlaysAuditScreen,
  SettingsSuiteAuditScreen,
  type AuditScreenId,
} from '@/dev/SignedInAuditScreens';
import { ThinkingCells } from '@/components/messages/ThinkingCells';
import {
  MnemosNotebookShell,
  type MnemosShellRoom,
} from '@/components/memory/notebook/MnemosNotebookShell';
import AgentsRosterView from '@/pages/AgentsRosterView';
import AgentRoomView, { type AgentRoomTab } from '@/pages/AgentRoomView';
import { FEATURE_AGENT_ROOM_TABS } from '@/features/registry';
import {
  buildSampleNotebookBundle,
  type NotebookBundle,
} from '@/lib/mnemos';
import {
  buildSampleAgentRoomData,
  buildSampleAgentsRoster,
} from '@/lib/agentRoomData';
import {
  inkAnnotations,
  replayLivingInk,
  type InkMessage,
} from '@/lib/ink';
import type { ReasoningEffort } from '@/lib/chatRuntime';
import { useIsMobile } from '@/hooks/use-mobile';
import { RailFold } from '@/components/shell/rails/RailFold';
import { SegTrack } from '@/components/ui/luca/SegTrack';
import {
  buildPaletteEntries,
  ComposerTokenPalette,
  ComposerTokenTray,
  paletteOptionId,
} from '@/components/composer/ComposerTokenPalette';
import {
  detectComposerTrigger,
  replaceTriggerRange,
  type ComposerAttachedToken,
  type ComposerContextItem,
  type ComposerMentionAgent,
  type ComposerSkillItem,
  type ComposerSlashCommand,
} from '@/lib/composerTokens';
import AttachmentChip from '@/components/attachments/AttachmentChip';
import AttachmentDropOverlay from '@/components/attachments/AttachmentDropOverlay';
import type { Attachment } from '@/stores/attachmentStore';
import MediaGalleryGrid from '@/components/messages/MediaGalleryGrid';
import MediaGeneratingCard from '@/components/messages/MediaGeneratingCard';
import MediaLightbox, { type MediaLightboxItem } from '@/components/messages/MediaLightbox';
import VideoPlayer from '@/components/messages/VideoPlayer';
import AudioPlayer from '@/components/messages/AudioPlayer';
import coastDawnUrl from '@/dev/preview-assets/coast-dawn.jpg';
import sunlitLinenUrl from '@/dev/preview-assets/sunlit-linen.jpg';
import oceanRipplesUrl from '@/dev/preview-assets/ocean-ripples.jpg';
import fogPavilionUrl from '@/dev/preview-assets/fog-pavilion.jpg';
import tideLightPosterUrl from '@/dev/preview-assets/tide-light-poster.jpg';
import tideLightVideoUrl from '@/dev/preview-assets/tide-light-loop.mp4';
import fieldNoteAudioUrl from '@/dev/preview-assets/field-note-audio.m4a';

const PREVIEW_SKILLS: readonly ComposerSkillItem[] = [
  {
    id: 'editorial-tighten',
    name: 'Editorial tighten',
    description: 'Cut filler and sharpen rhythm without changing your voice',
    triggerKeywords: ['edit', 'prose', 'trim', 'concise'],
  },
  {
    id: 'primary-sources',
    name: 'Primary source check',
    description: 'Trace claims back to original papers and mark gaps plainly',
    triggerKeywords: ['cite', 'verify', 'research', 'facts'],
  },
  {
    id: 'coastal-sketch',
    name: 'Coastal sketch notes',
    description: 'Restrained graphite and muted slate framing for visual studies',
    triggerKeywords: ['art', 'draw', 'image', 'palette'],
  },
  {
    id: 'morning-brief',
    name: 'Morning briefing',
    description: 'One calm summary of open questions and unfinished threads',
    triggerKeywords: ['daily', 'recap', 'summary'],
  },
];

const PREVIEW_MENTION_AGENTS: readonly ComposerMentionAgent[] = [
  { id: 'luca', name: 'Luca', role: 'Resident', model: 'Claude Opus 4.7', working: true },
  { id: 'anima', name: 'Anima', role: 'Resident', model: 'Claude Sonnet 4.6', working: true },
  { id: 'atlas', name: 'Atlas', role: 'Resident', model: 'GPT-5.4' },
  { id: 'heron', name: 'Heron', role: 'Resident', model: 'Gemini 3.1 Pro' },
];

const PREVIEW_TARGET_AGENTS: readonly ChatTargetAgentOption[] = [
  { id: 'luca', name: 'Luca', role: 'resident', avatar_color: 'blue', locked: true },
  { id: 'anima', name: 'Anima', role: 'resident', avatar_color: 'violet', locked: false },
  { id: 'atlas', name: 'Atlas', role: 'resident', avatar_color: 'ochre', locked: false },
  { id: 'heron', name: 'Heron', role: 'resident', avatar_color: 'sage', locked: false },
];

const PREVIEW_CONTEXT_ITEMS: readonly ComposerContextItem[] = [
  { id: 'proj-field', kind: 'project', label: 'Field notes', meta: 'Project · 3 chats' },
  { id: 'proj-tidepool', kind: 'project', label: 'Tidepool', meta: 'Project' },
  { id: 'thr-ink', kind: 'thread', label: 'Living ink study', meta: 'Chat · today' },
  { id: 'file-essay', kind: 'file', label: 'week-49-notes.pdf', meta: 'PDF · 1.8 MB' },
];

const PREVIEW_MEDIA_ITEMS: MediaLightboxItem[] = [
  {
    id: 'm-coast',
    kind: 'image',
    src: coastDawnUrl,
    title: 'Basalt tide pools at dawn',
    alt: 'Misty Pacific basalt tide pools reflecting an overcast dawn sky',
    filename: 'basalt-tide-pools-dawn',
    width: 1280,
    height: 960,
    sizeBytes: 347_000,
    mimeType: 'image/jpeg',
    createdAt: 'Today, 8:42 AM',
    agentName: 'Luca',
    storagePath: 'preview/coast-dawn.jpg',
    revisedPrompt:
      'Quiet misty Pacific basalt tide pools at early blue-grey dawn, glass-still shallow water reflecting an overcast pearl sky, dark wet volcanic stone on medium-format film.',
  },
  {
    id: 'm-linen',
    kind: 'image',
    src: sunlitLinenUrl,
    title: 'Afternoon light on linen',
    alt: 'Warm afternoon window light slanting across unbleached linen paper and a matte stoneware vessel',
    filename: 'afternoon-light-linen',
    width: 960,
    height: 1280,
    sizeBytes: 257_000,
    mimeType: 'image/jpeg',
    createdAt: 'Today, 8:46 AM',
    agentName: 'Anima',
    revisedPrompt:
      'Late-afternoon architectural sunlight slanting diagonally across deckle-edge linen paper and a single matte off-white stoneware vessel.',
  },
  {
    id: 'm-ripples',
    kind: 'image',
    src: oceanRipplesUrl,
    title: 'Twilight surface ripples',
    alt: 'Overhead monochrome close-up of calm charcoal ocean ripples catching soft light',
    filename: 'twilight-surface-ripples',
    width: 1280,
    height: 960,
    sizeBytes: 245_000,
    mimeType: 'image/jpeg',
    createdAt: 'Today, 8:46 AM',
    agentName: 'Anima',
    storagePath: 'preview/ocean-ripples.jpg',
    revisedPrompt:
      'Overhead silver-gelatin photograph of deep charcoal ocean surface ripples catching low twilight sheen, restrained grain.',
  },
  {
    id: 'm-pavilion',
    kind: 'image',
    src: fogPavilionUrl,
    title: 'Cedar pavilion in silver fog',
    alt: 'Minimalist charred-cedar coastal pavilion edge fading into morning fog above smooth sand',
    filename: 'cedar-pavilion-fog',
    width: 1280,
    height: 720,
    sizeBytes: 198_000,
    mimeType: 'image/jpeg',
    createdAt: 'Today, 8:47 AM',
    agentName: 'Luca',
    storagePath: 'preview/fog-pavilion.jpg',
    revisedPrompt:
      'Dark charred-cedar coastal pavilion edge above smooth pale sand dissolving into cool silver morning fog, clean architectural lines.',
  },
  {
    id: 'm-video',
    kind: 'video',
    src: tideLightVideoUrl,
    poster: tideLightPosterUrl,
    title: 'Morning fog study (motion)',
    alt: 'Slow drift across the coastal cedar pavilion in morning mist',
    filename: 'morning-fog-study',
    width: 960,
    height: 540,
    sizeBytes: 217_000,
    mimeType: 'video/mp4',
    createdAt: 'Today, 8:51 AM',
    agentName: 'Luca',
    durationHint: 8,
  },
];

const INITIAL_SAMPLE_TOKENS: ComposerAttachedToken[] = [
  { id: 'command:image', kind: 'command', label: 'Generate image', value: 'Generate image' },
  { id: 'skill:editorial-tighten', kind: 'skill', label: 'Editorial tighten', value: 'Editorial tighten' },
  { id: 'agent:anima', kind: 'agent', label: 'Anima', value: 'Anima', agentId: 'anima' },
  { id: 'context:project:proj-field', kind: 'context', label: 'Field notes', value: 'Field notes' },
];

const INITIAL_SAMPLE_ATTACHMENTS: Attachment[] = [
  {
    id: 'att-prev-1',
    name: 'coast-dawn.jpg',
    size: 347_000,
    mime: 'image/jpeg',
    status: 'ready',
    url: coastDawnUrl,
    progress: 100,
  },
  {
    id: 'att-prev-2',
    name: 'sunlit-linen.jpg',
    size: 257_000,
    mime: 'image/jpeg',
    status: 'uploading',
    url: sunlitLinenUrl,
    progress: 64,
  },
  {
    id: 'att-prev-3',
    name: 'week-49-notes.pdf',
    size: 1_840_000,
    mime: 'application/pdf',
    status: 'ready',
    progress: 100,
  },
];

type PreviewScreen =
  | 'chat-empty'
  | 'chat-living-ink'
  | 'chat-active'
  | 'chat-media'
  | 'chat-split'
  | 'mnemos-glance'
  | 'mnemos-memories'
  | 'mnemos-mind'
  | 'mnemos-log'
  | 'mnemos-hours'
  | 'mnemos-beliefs'
  | 'mnemos-questions'
  | 'mnemos-journal'
  | 'mnemos-notes'
  | 'mnemos-shared'
  | 'mnemos-carrying'
  | 'mnemos-settings'
  | 'agents-roster'
  | 'agent-room'
  | 'settings'
  | 'profile'
  | 'classic-chat'
  | AuditScreenId;

type PlaceKey = 'chats' | 'agents' | 'memory' | 'profile' | 'settings';

const SCREEN_ALIASES: Record<string, PreviewScreen> = {
  'memory': 'mnemos-memories',
  'memory-overview': 'mnemos-glance',
  'memory-graph': 'mnemos-mind',
  'journal': 'mnemos-journal',
  'agents': 'agents-roster',
  'groups': 'group-room',
  'chat': 'chat-empty',
  'living-ink': 'chat-living-ink',
  'media': 'chat-media',
};

const VALID_SCREENS: readonly PreviewScreen[] = [
  'chat-empty',
  'chat-living-ink',
  'chat-active',
  'chat-media',
  'chat-split',
  'mnemos-glance',
  'mnemos-memories',
  'mnemos-mind',
  'mnemos-log',
  'mnemos-hours',
  'mnemos-beliefs',
  'mnemos-questions',
  'mnemos-journal',
  'mnemos-notes',
  'mnemos-shared',
  'mnemos-carrying',
  'mnemos-settings',
  'agents-roster',
  'agent-room',
  'settings',
  'profile',
  'classic-chat',
  ...AUDIT_SCREENS,
  ...PUBLIC_AUDIT_SCREENS,
];

function mnemosRoomOf(screen: PreviewScreen): MnemosShellRoom | null {
  switch (screen) {
    case 'mnemos-glance': return 'glance';
    case 'mnemos-memories': return 'memories';
    case 'mnemos-mind': return 'mind';
    case 'mnemos-log': return 'log';
    case 'mnemos-hours': return 'hours';
    case 'mnemos-beliefs': return 'beliefs';
    case 'mnemos-questions': return 'questions';
    case 'mnemos-journal': return 'journal';
    case 'mnemos-notes': return 'notes';
    case 'mnemos-shared': return 'shared';
    case 'mnemos-carrying': return 'carrying';
    case 'mnemos-settings': return 'settings';
    default: return null;
  }
}

function screenForMnemosRoom(room: MnemosShellRoom): PreviewScreen {
  switch (room) {
    case 'glance': return 'mnemos-glance';
    case 'memories': return 'mnemos-memories';
    case 'mind': return 'mnemos-mind';
    case 'log': return 'mnemos-log';
    case 'hours': return 'mnemos-hours';
    case 'beliefs': return 'mnemos-beliefs';
    case 'questions': return 'mnemos-questions';
    case 'journal': return 'mnemos-journal';
    case 'notes': return 'mnemos-notes';
    case 'shared': return 'mnemos-shared';
    case 'carrying': return 'mnemos-carrying';
    case 'settings':
    case 'digest':
    case 'imports':
      return 'mnemos-settings';
  }
}

function placeOf(screen: PreviewScreen, sub: string | null = null): PlaceKey {
  if (
    screen === 'chat-empty' ||
    screen === 'chat-living-ink' ||
    screen === 'chat-active' ||
    screen === 'chat-media' ||
    screen === 'chat-split' ||
    screen === 'classic-chat' ||
    screen === 'credit-chat' ||
    screen === 'group-room' ||
    screen === 'rich-overlays' ||
    screen === 'empty-states' ||
    (screen === 'settings-suite' && sub === 'projects')
  ) {
    return 'chats';
  }
  if (screen === 'agents-roster' || screen === 'agent-room') return 'agents';
  if (mnemosRoomOf(screen) !== null) return 'memory';
  if (screen === 'profile') return 'profile';
  return 'settings';
}

function readInitialScreen(): PreviewScreen {
  if (typeof window === 'undefined') return 'chat-empty';
  const raw = new URLSearchParams(window.location.search).get('screen');
  if (!raw) return 'chat-empty';
  const mapped = SCREEN_ALIASES[raw] ?? raw;
  return (VALID_SCREENS as readonly string[]).includes(mapped)
    ? (mapped as PreviewScreen)
    : 'chat-empty';
}

function readInitialAgent(): string {
  if (typeof window === 'undefined') return 'luca';
  return new URLSearchParams(window.location.search).get('agent') || 'luca';
}

function readInitialAgentTab(): AgentRoomTab {
  if (typeof window === 'undefined') return 'room';
  const raw = new URLSearchParams(window.location.search).get('tab');
  const valid: readonly AgentRoomTab[] = [
    'room',
    'gallery',
    'sketchbook',
    'builds',
    'writing',
    'memory',
    'configure',
    ...FEATURE_AGENT_ROOM_TABS.map((t) => t.id),
  ];
  return raw && (valid as readonly string[]).includes(raw) ? (raw as AgentRoomTab) : 'room';
}

function applyInitialUrlTheme() {
  if (typeof window === 'undefined') return;
  const q = new URLSearchParams(window.location.search);
  const store = useThemeStore.getState();
  const mode = q.get('mode');
  if (mode === 'dark' || mode === 'light' || mode === 'system') store.setMode(mode);
  const palette = q.get('palette');
  if (palette && palette in DARK_PALETTES) {
    store.setDarkPalette(palette as DarkPaletteId);
  } else if (palette && palette in LIGHT_PALETTES) {
    store.setLightPalette(palette as LightPaletteId);
  }
  const bg = q.get('bg');
  if (bg === 'horizon' || bg === 'liquid' || bg === 'contours' || bg === 'quiet') {
    store.setEmptyStageBg(bg);
  }
}

applyInitialUrlTheme();

const EFFORT_CHIP_LABELS: Record<ReasoningEffort, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  max: 'Max',
};

const COMPOSER_MODES = ['Standard', 'Quiet', 'Research'] as const;
type ComposerMode = (typeof COMPOSER_MODES)[number];

const GROUP_SPEAKER_DOT_DARK: Record<string, string> = {
  kimi: 'hsl(168 42% 54%)',
  codex: 'hsl(214 54% 66%)',
  grok: 'hsl(20 56% 64%)',
  claude: 'hsl(36 58% 62%)',
};

const GROUP_SPEAKER_DOT_LIGHT: Record<string, string> = {
  kimi: 'hsl(168 50% 34%)',
  codex: 'hsl(214 58% 40%)',
  grok: 'hsl(18 58% 40%)',
  claude: 'hsl(32 62% 36%)',
};

function ShellTip({
  label,
  shortcut,
  side = 'bottom',
  children,
}: {
  label: string;
  shortcut?: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  children: ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent
        side={side}
        sideOffset={6}
        className="poly-tooltip"
      >
        <span>{label}</span>
        {shortcut ? <kbd className="poly-tooltip__kbd">{shortcut}</kbd> : null}
      </TooltipContent>
    </Tooltip>
  );
}

function resizeTextarea(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = 'auto';
  const maxPx = typeof window !== 'undefined' ? Math.round(window.innerHeight * 0.4) : 280;
  el.style.height = `${Math.min(el.scrollHeight, maxPx)}px`;
}

const INK_USER_MSG_1 =
  'Before we lock the ink system, show me how colour feels when light hits paper versus true black — quiet restraint, real pigment weight, and the wet phrase waiting for my answer.';

const INK_ASSISTANT_MSG_1 = [
  'Light does the heavy lifting; [real pigment weight](ink:amber?echo) settles inside the letters instead of wrapping them in badges. At rest, [quiet restraint](ink:slate?hush&echo) steps half a breath back so the page keeps one voice.',
  '',
  'When a single thought actually arrives, it can [land](ink:orange?land) with its neighbours making a hair of room — or carry a slow spectrum from [dusk into tide](ink:amber~rose~violet?breathe) without turning noisy.',
  '',
  'Across all eleven mineral paints: [amber](ink:amber), [gold](ink:gold), [rose](ink:rose), [violet](ink:violet), [magenta](ink:magenta), [cyan](ink:cyan), [blue](ink:blue), [orange](ink:orange), [slate](ink:slate), [red](ink:red), and [emerald](ink:emerald) — each automatically lifted for contrast on Paper.',
].join('\n');

const INK_ASSISTANT_MSG_2 = [
  'And the unanswered line stays visibly fresh on the page: [hold the dark margin until you answer](ink:cyan~blue?wet) — the gloss moves across the stroke until your reply arrives and lets it dry.',
].join('\n');

const EFFORT_CHOICES: ReasoningEffort[] = ['low', 'medium', 'high', 'max'];

function FiveLayerTopEdge() {
  return (
    <div className="luca-top-edge" aria-hidden="true">
      <div className="luca-top-edge-blur" />
      <div className="luca-top-edge-blur" />
      <div className="luca-top-edge-blur" />
      <div className="luca-top-edge-blur" />
      <div className="luca-top-edge-blur" />
    </div>
  );
}

function FiveLayerBottomEdge() {
  return (
    <div className="luca-scroll-edge" aria-hidden="true">
      <div className="luca-scroll-edge-blur" />
      <div className="luca-scroll-edge-blur" />
      <div className="luca-scroll-edge-blur" />
      <div className="luca-scroll-edge-blur" />
      <div className="luca-scroll-edge-blur" />
      <div className="luca-scroll-edge-dim" />
    </div>
  );
}

/**
 * DEV-ONLY visual preview harness (`/__dev/shell`).
 * Tree-shaken out of production builds (`import.meta.env.DEV`).
 * Mounts real V2 production components offline against deterministic sample
 * fixtures so every screen can be inspected and audited without logging in.
 */
export default function ShellPreviewHarness() {
  const isMobile = useIsMobile();
  const initialParams = useMemo(
    () => (typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams()),
    [],
  );

  const [screen, setScreen] = useState<PreviewScreen>(readInitialScreen);
  const [sub, setSub] = useState<string | null>(() => initialParams.get('sub'));
  const [overlay, setOverlay] = useState<string | null>(() => initialParams.get('overlay'));
  const [railOpen, setRailOpen] = useState(() => {
    const param = initialParams.get('rail');
    if (param === 'closed') return false;
    if (param === 'open') return true;
    if (typeof window !== 'undefined' && window.innerWidth < 768) return false;
    return readInitialScreen() !== 'chat-split';
  });
  const mobileDrawerOpen = useMobileShellStore((s) => s.drawerOpen);

  // Sync mobile slide-over drawer with `railOpen` and avoid live unauthenticated
  // thread/project fetches while previewing `/__dev/shell` at phone width.
  useEffect(() => {
    const mobileStore = useMobileShellStore.getState();
    if (!isMobile) {
      mobileStore.closeDrawer();
      return undefined;
    }

    let restoreLoaders: (() => void) | undefined;
    if (!useAuthStore.getState().user) {
      const threadState = useThreadStore.getState();
      const projectState = useProjectStore.getState();
      const prevLoadThreads = threadState.loadThreads;
      const prevLoadProjects = projectState.loadProjects;
      const prevThreads = threadState.threads;
      const nowIso = '2026-12-10T09:00:00.000Z';
      const sampleThreads: Thread[] = prevThreads.length > 0
        ? prevThreads
        : [
            'Field notes — week 49',
            'Living ink study',
            'Reading list for winter',
          ].map((title, idx) => ({
            id: `preview-thread-${idx + 1}`,
            user_id: 'preview-user',
            title,
            pinned: idx === 0,
            starred: false,
            archived: false,
            heat: 'warm',
            agent_id: 'luca',
            primary_agent_id: 'luca',
            participating_agent_ids: ['luca'],
            runtime_mode: 'agent',
            selected_model: null,
            memory_enabled: true,
            continuity_summary: null,
            project_id: null,
            created_at: nowIso,
            updated_at: nowIso,
          }));
      useThreadStore.setState({ threads: sampleThreads, loadThreads: async () => {} });
      useProjectStore.setState({ loadProjects: async () => {} });
      restoreLoaders = () => {
        useThreadStore.setState({ loadThreads: prevLoadThreads });
        useProjectStore.setState({ loadProjects: prevLoadProjects });
      };
    }

    let rafId: number | null = null;
    if (initialParams.get('rail') === 'open') {
      setRailOpen(true);
      rafId = window.requestAnimationFrame(() => {
        useMobileShellStore.getState().openDrawer();
      });
    } else {
      setRailOpen(false);
      mobileStore.closeDrawer();
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      useMobileShellStore.getState().closeDrawer();
      restoreLoaders?.();
    };
  }, [initialParams, isMobile]);

  useEffect(() => {
    if (!isMobile) return;
    setRailOpen(mobileDrawerOpen);
  }, [isMobile, mobileDrawerOpen]);
  const [draft, setDraft] = useState(() => {
    const pal = initialParams.get('palette');
    if (pal === 'slash') return '/';
    if (pal === 'mention') return '@';
    return '';
  });
  const [draftCaret, setDraftCaret] = useState(() => {
    const pal = initialParams.get('palette');
    return pal === 'slash' || pal === 'mention' ? 1 : 0;
  });
  const [paletteDismissedAt, setPaletteDismissedAt] = useState<number | null>(null);
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [attachedTokens, setAttachedTokens] = useState<ComposerAttachedToken[]>(() =>
    initialParams.get('tokens') === 'sample' ? INITIAL_SAMPLE_TOKENS : [],
  );
  const [sampleAttachments, setSampleAttachments] = useState<Attachment[]>(() =>
    initialParams.get('attachments') === 'sample' ? INITIAL_SAMPLE_ATTACHMENTS : [],
  );
  const [showDropOverlay, setShowDropOverlay] = useState(() => initialParams.get('drop') === 'open');
  const [standaloneLightbox, setStandaloneLightbox] = useState<{ index: number; time: number } | null>(() => {
    const raw = initialParams.get('lightbox');
    if (raw === null) return null;
    const parsed = raw === 'open' ? 0 : Number.parseInt(raw, 10);
    if (Number.isNaN(parsed)) return null;
    return { index: Math.max(0, Math.min(PREVIEW_MEDIA_ITEMS.length - 1, parsed)), time: 0 };
  });
  const [lightboxInitialInfo] = useState(() => initialParams.get('info') === 'open');
  const [lightboxInitialEdit] = useState(() => initialParams.get('edit') === 'open');
  const [genCardStatus, setGenCardStatus] = useState<'generating' | 'error'>('generating');
  const [splitLeftDraft, setSplitLeftDraft] = useState('');
  const [splitRightDraft, setSplitRightDraft] = useState('');
  const [lucaOpen, setLucaOpen] = useState(true);
  const [projectOpen, setProjectOpen] = useState(true);
  const [tidepoolOpen, setTidepoolOpen] = useState(false);
  const [animaOpen, setAnimaOpen] = useState(true);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [splitLeftToolsOpen, setSplitLeftToolsOpen] = useState(false);
  const [splitRightToolsOpen, setSplitRightToolsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<ComposerMode>('Standard');
  const [previewTarget, setPreviewTarget] = useState<ChatTarget>({ kind: 'agent', id: 'luca' });
  const [pinnedRailIds, setPinnedRailIds] = useState<Record<string, boolean>>({ t1: true });
  const [liveStatus, setLiveStatus] = useState('');
  const [splitRatio, setSplitRatio] = useState(50);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const splitGridRef = useRef<HTMLDivElement | null>(null);
  const primaryComposerRef = useRef<HTMLTextAreaElement | null>(null);
  const splitLeftComposerRef = useRef<HTMLTextAreaElement | null>(null);
  const splitRightComposerRef = useRef<HTMLTextAreaElement | null>(null);
  const [portraitUnlocked, setPortraitUnlocked] = useState(
    () => initialParams.get('portrait') === 'unlocked',
  );
  const [effort, setEffort] = useState<ReasoningEffort>('medium');
  const [wetAnswered, setWetAnswered] = useState(false);
  const [focusedPane, setFocusedPane] = useState<'primary' | 'secondary'>('primary');
  const [activeAgentId, setActiveAgentId] = useState<string>(readInitialAgent);
  const [agentTab, setAgentTab] = useState<AgentRoomTab>(readInitialAgentTab);
  const [selectedMemoryId, setSelectedMemoryId] = useState<string | null>(() => {
    const paramMem = initialParams.get('mem');
    if (paramMem === 'none') return null;
    if (paramMem) return paramMem;
    return readInitialScreen() === 'mnemos-mind' ? null : 'mem-lesson-2';
  });
  const [showReturningNotice, setShowReturningNotice] = useState(false);

  type PreviewDrawerKind = 'trace' | 'details' | 'activity' | 'timeline' | 'observer' | null;
  const [previewDrawer, setPreviewDrawer] = useState<PreviewDrawerKind>(() => {
    const raw = initialParams.get('drawer');
    if (raw === 'trace' || raw === 'details' || raw === 'activity' || raw === 'timeline' || raw === 'observer') {
      return raw;
    }
    return null;
  });
  const [previewTraceTurn, setPreviewTraceTurn] = useState<'turn-1' | 'turn-2'>('turn-1');
  const [copiedTurn, setCopiedTurn] = useState<string | null>(null);
  const [observerWellOpen, setObserverWellOpen] = useState(() => initialParams.get('observer') === 'well');
  const [observerWellMsgs, setObserverWellMsgs] = useState<Array<{ role: 'user' | 'observer'; content: string }>>([]);
  const [previewThreadTitle, setPreviewThreadTitle] = useState('Field notes — week 49');
  const [previewThreadPinned, setPreviewThreadPinned] = useState(true);
  const [previewObserverNotes, setPreviewObserverNotes] = useState(PREVIEW_OBSERVER_NOTES);
  const [previewObserverChat, setPreviewObserverChat] = useState(PREVIEW_OBSERVER_CHAT);
  const [isWideDesktop, setIsWideDesktop] = useState(() =>
    typeof window === 'undefined' || !window.matchMedia ? true : window.matchMedia('(min-width: 1080px)').matches,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(min-width: 1080px)');
    const sync = () => setIsWideDesktop(mql.matches);
    sync();
    mql.addEventListener('change', sync);
    return () => mql.removeEventListener('change', sync);
  }, []);

  const setDrawerAndUrl = useCallback((next: PreviewDrawerKind) => {
    setPreviewDrawer(next);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (next) url.searchParams.set('drawer', next);
    else url.searchParams.delete('drawer');
    window.history.replaceState({}, '', url.toString());
  }, []);

  const toggleObserverWell = useCallback(() => {
    setObserverWellOpen((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        if (next) url.searchParams.set('observer', 'well');
        else url.searchParams.delete('observer');
        window.history.replaceState({}, '', url.toString());
      }
      return next;
    });
  }, []);

  const handleSubmitObserverWell = useCallback((rawText: string) => {
    const text = rawText.trim();
    if (!text) return;
    setObserverWellMsgs((prev) => [
      ...prev,
      { role: 'user', content: text },
      {
        role: 'observer',
        content: 'Preview mode — in a signed-in thread, the Observer reads the full exchange quietly and responds right here without interrupting Luca.',
      },
    ]);
    setDraft('');
  }, []);

  const handleTogglePreviewNotePin = useCallback((noteId: string) => {
    setPreviewObserverNotes((prev) =>
      prev.map((note) => (note.id === noteId ? { ...note, pinned: !note.pinned } : note)),
    );
  }, []);

  const handleAskPreviewObserver = useCallback((question: string) => {
    const now = new Date().toISOString();
    setPreviewObserverChat((prev) => [
      ...prev,
      {
        id: `obs-u-${Date.now()}`,
        thread_id: '5840055a-119b-49c0-8b2d-01e4a0d2c91f',
        role: 'user',
        content: question,
        created_at: now,
      },
      {
        id: `obs-a-${Date.now() + 1}`,
        thread_id: '5840055a-119b-49c0-8b2d-01e4a0d2c91f',
        role: 'assistant',
        content: 'Everything in this thread stays grounded in the primary 2023 citation. I’ll keep watching quietly as you continue.',
        created_at: now,
      },
    ]);
  }, []);

  const previewThreadDetailData = useMemo(() => ({
    ...createPreviewThreadDetail(previewThreadTitle, previewThreadPinned),
    onRename: (nextTitle: string) => setPreviewThreadTitle(nextTitle),
    onTogglePin: () => setPreviewThreadPinned((prev) => !prev),
  }), [previewThreadTitle, previewThreadPinned]);

  const previewObserverData = useMemo(() => ({
    threadId: '5840055a-119b-49c0-8b2d-01e4a0d2c91f',
    notes: previewObserverNotes,
    chat: previewObserverChat,
    onTogglePin: handleTogglePreviewNotePin,
    onAsk: handleAskPreviewObserver,
  }), [previewObserverNotes, previewObserverChat, handleTogglePreviewNotePin, handleAskPreviewObserver]);

  const renderPreviewObserverWell = () => (
    <ObserverWell
      open={observerWellOpen}
      status="Private side note"
      onClose={toggleObserverWell}
    >
      {observerWellMsgs.length === 0 ? (
        <div className="cmp-well-msg observer">
          Ask anything about what you and {activeAgentId === 'luca' ? 'Luca' : sampleAgentRoom.name} have been discussing.
        </div>
      ) : (
        observerWellMsgs.map((msg, idx) => (
          <div key={idx} className={`cmp-well-msg ${msg.role}`}>
            {msg.content}
          </div>
        ))
      )}
    </ObserverWell>
  );

  const announce = useCallback((text: string) => {
    setLiveStatus('');
    window.requestAnimationFrame(() => setLiveStatus(text));
  }, []);

  const handleCopyPreviewTurn = useCallback((turnKey: string) => {
    setCopiedTurn(turnKey);
    announce('Copied to clipboard');
    window.setTimeout(() => {
      setCopiedTurn((current) => (current === turnKey ? null : current));
    }, 1500);
  }, [announce]);

  const handleRailKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    const key = event.key;
    if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') return;
    const rows = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('.luca-rail-row, .luca-rail-session'),
    ).filter((el) => el.offsetParent !== null && !el.closest('[aria-hidden="true"]'));
    if (rows.length === 0) return;
    const idx = rows.findIndex((row) => row === document.activeElement);
    if (idx < 0) return;
    let next = idx;
    if (key === 'ArrowDown') next = (idx + 1) % rows.length;
    else if (key === 'ArrowUp') next = (idx - 1 + rows.length) % rows.length;
    else if (key === 'Home') next = 0;
    else if (key === 'End') next = rows.length - 1;
    if (next === idx) return;
    event.preventDefault();
    rows[next].focus();
  }, []);

  const handleSplitPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const grid = splitGridRef.current;
    if (!grid) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDraggingSplit(true);
    const updateFromClientX = (clientX: number) => {
      const rect = grid.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((clientX - rect.left) / rect.width) * 100;
      setSplitRatio(Math.max(28, Math.min(72, pct)));
    };
    const onMove = (moveEvent: PointerEvent) => updateFromClientX(moveEvent.clientX);
    const onUp = () => {
      setIsDraggingSplit(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }, []);

  const handleSplitDividerKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setSplitRatio((prev) => Math.max(28, Math.round(prev) - 2));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setSplitRatio((prev) => Math.min(72, Math.round(prev) + 2));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setSplitRatio(28);
    } else if (event.key === 'End') {
      event.preventDefault();
      setSplitRatio(72);
    }
  }, []);

  const wrapThreadContextMenu = (
    id: string,
    title: string,
    node: ReactElement,
    onRename?: () => void,
  ) => {
    const pinned = Boolean(pinnedRailIds[id]);
    return (
      <ContextMenu key={id}>
        <ContextMenuTrigger asChild>{node}</ContextMenuTrigger>
        <ContextMenuContent className="poly-context-menu">
          <ContextMenuItem
            onSelect={() => {
              onRename?.();
              announce(`Rename ${title}`);
            }}
          >
            <Pencil size={13} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
            <span>Rename</span>
          </ContextMenuItem>
          <ContextMenuItem
            onSelect={() => {
              setPinnedRailIds((prev) => ({ ...prev, [id]: !pinned }));
              if (id === 't1') setPreviewThreadPinned(!pinned);
              announce(pinned ? `Unpinned ${title}` : `Pinned ${title}`);
            }}
          >
            <Pin size={13} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
            <span>{pinned ? 'Unpin' : 'Pin'}</span>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => announce(`Archived ${title}`)}>
            <Archive size={13} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
            <span>Archive</span>
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            className="text-destructive focus:text-destructive"
            onSelect={() => announce(`Delete ${title}`)}
          >
            <Trash2 size={13} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
            <span>Delete</span>
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    );
  };

  const renderPreviewComposer = ({
    value,
    onChange,
    placeholder,
    ariaLabel,
    sendLabel,
    onSubmit,
    includeObserverWell = false,
    enableTokens = false,
    textareaRef,
    menuOpen,
    setMenuOpen,
    agentLabel = 'Luca',
    showTargetPicker = agentLabel !== 'Room',
  }: {
    value: string;
    onChange: (next: string) => void;
    placeholder: string;
    ariaLabel: string;
    sendLabel: string;
    onSubmit?: (text: string) => void;
    includeObserverWell?: boolean;
    enableTokens?: boolean;
    textareaRef: RefObject<HTMLTextAreaElement | null>;
    menuOpen: boolean;
    setMenuOpen: (open: boolean) => void;
    agentLabel?: string;
    showTargetPicker?: boolean;
  }) => {
    const wellActive = includeObserverWell && observerWellOpen;
    const rawTrigger = enableTokens && !wellActive ? detectComposerTrigger(value, draftCaret) : null;
    const activeTrigger = rawTrigger && paletteDismissedAt !== rawTrigger.start ? rawTrigger : null;
    const hasThread = screen !== 'chat-empty';
    const paletteEntries = activeTrigger
      ? buildPaletteEntries({
          kind: activeTrigger.kind,
          query: activeTrigger.query,
          skills: PREVIEW_SKILLS,
          agents: PREVIEW_MENTION_AGENTS,
          contextItems: PREVIEW_CONTEXT_ITEMS,
          hasTokens: attachedTokens.length > 0,
          hasThread,
        })
      : [];
    const safePaletteIndex =
      paletteEntries.length > 0 ? Math.min(paletteIndex, paletteEntries.length - 1) : 0;
    const listboxId = 'preview-composer-palette';

    const applyTextAndCaret = (nextValue: string, nextCaret: number) => {
      onChange(nextValue);
      setDraftCaret(nextCaret);
      setPaletteDismissedAt(null);
      setPaletteIndex(0);
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus({ preventScroll: true });
        el.setSelectionRange(nextCaret, nextCaret);
        resizeTextarea(el);
      });
    };

    const insertTriggerGlyph = (glyph: '/' | '@') => {
      setMenuOpen(false);
      const pos = Math.min(draftCaret, value.length);
      const needsSpace = pos > 0 && !/\s/.test(value[pos - 1]);
      const insertion = `${needsSpace ? ' ' : ''}${glyph}`;
      const next = `${value.slice(0, pos)}${insertion}${value.slice(pos)}`;
      applyTextAndCaret(next, pos + insertion.length);
    };

    const addUniqueToken = (token: ComposerAttachedToken) => {
      setAttachedTokens((prev) => (prev.some((t) => t.id === token.id) ? prev : [...prev, token]));
    };

    const handlePickCommand = (cmd: ComposerSlashCommand) => {
      const stripped = activeTrigger ? replaceTriggerRange(value, activeTrigger, '') : { value, caret: value.length };
      if (cmd.mode === 'action') {
        applyTextAndCaret(stripped.value, stripped.caret);
        if (cmd.id === 'observer') toggleObserverWell();
        else if (cmd.id === 'details' && hasThread) setDrawerAndUrl('details');
        else if (cmd.id === 'split') setScreenAndUrl(screen === 'chat-split' ? 'chat-active' : 'chat-split');
        else if (cmd.id === 'new') setScreenAndUrl('chat-empty');
        else if (cmd.id === 'clear') setAttachedTokens([]);
        return;
      }
      if (cmd.mode === 'prefill') {
        const replaced = activeTrigger
          ? replaceTriggerRange(value, activeTrigger, cmd.prefill ?? '')
          : { value: cmd.prefill ?? '', caret: (cmd.prefill ?? '').length };
        applyTextAndCaret(replaced.value, replaced.caret);
        return;
      }
      applyTextAndCaret(stripped.value, stripped.caret);
      const labelMap: Record<string, string> = {
        image: 'Generate image',
        edit: 'Edit image',
        search: 'Web search',
      };
      addUniqueToken({
        id: `command:${cmd.id}`,
        kind: 'command',
        label: labelMap[cmd.id] ?? cmd.label,
        value: labelMap[cmd.id] ?? cmd.label,
      });
    };

    const handlePickSkill = (skill: ComposerSkillItem) => {
      const stripped = activeTrigger ? replaceTriggerRange(value, activeTrigger, '') : { value, caret: value.length };
      applyTextAndCaret(stripped.value, stripped.caret);
      addUniqueToken({ id: `skill:${skill.id}`, kind: 'skill', label: skill.name, value: skill.name });
    };

    const handlePickAgent = (agent: ComposerMentionAgent) => {
      const replaced = activeTrigger
        ? replaceTriggerRange(value, activeTrigger, `@${agent.name} `)
        : { value: `${value}@${agent.name} `, caret: value.length + agent.name.length + 2 };
      applyTextAndCaret(replaced.value, replaced.caret);
      addUniqueToken({ id: `agent:${agent.id}`, kind: 'agent', label: agent.name, value: agent.name, agentId: agent.id });
    };

    const handlePickContext = (item: ComposerContextItem) => {
      const stripped = activeTrigger ? replaceTriggerRange(value, activeTrigger, '') : { value, caret: value.length };
      applyTextAndCaret(stripped.value, stripped.caret);
      addUniqueToken({
        id: `context:${item.kind}:${item.id}`,
        kind: 'context',
        label: item.label,
        value: item.label,
      });
    };

    return (
      <>
        {activeTrigger ? (
          <ComposerTokenPalette
            open
            kind={activeTrigger.kind}
            query={activeTrigger.query}
            skills={PREVIEW_SKILLS}
            agents={PREVIEW_MENTION_AGENTS}
            contextItems={PREVIEW_CONTEXT_ITEMS}
            hasTokens={attachedTokens.length > 0}
            hasThread={hasThread}
            highlightedIndex={safePaletteIndex}
            onHighlightChange={setPaletteIndex}
            onSelectCommand={handlePickCommand}
            onSelectSkill={handlePickSkill}
            onSelectAgent={handlePickAgent}
            onSelectContext={handlePickContext}
            listboxId={listboxId}
          />
        ) : null}
        {enableTokens && !wellActive && sampleAttachments.length > 0 ? (
          <div className="att-chips-row">
            {sampleAttachments.map((att) => (
              <AttachmentChip
                key={att.id}
                attachment={att}
                onRemove={() => setSampleAttachments((prev) => prev.filter((item) => item.id !== att.id))}
              />
            ))}
          </div>
        ) : null}
        {includeObserverWell ? renderPreviewObserverWell() : null}
        {enableTokens && !wellActive && attachedTokens.length > 0 ? (
          <ComposerTokenTray
            tokens={attachedTokens}
            onRemove={(id) => setAttachedTokens((prev) => prev.filter((token) => token.id !== id))}
          />
        ) : null}
        <div
          className="cmp-pill"
          data-has-leading="true"
          data-has-trailing="true"
          data-observer-active={wellActive ? 'true' : undefined}
        >
          {wellActive ? (
            <button
              type="button"
              className="cmp-lead poly-cmp-observer-tag"
              aria-label="Exit Observer side note"
              onClick={toggleObserverWell}
              style={{ background: 'transparent', border: 0, gap: 5, cursor: 'pointer', minWidth: 'auto' }}
            >
              <Eye size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Observer</span>
            </button>
          ) : (
            <Popover open={menuOpen} onOpenChange={setMenuOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="luca-lip-button cmp-lead"
                  aria-label="Attach or tools"
                  aria-expanded={menuOpen}
                >
                  <Plus size={16} strokeWidth={1.85} aria-hidden="true" />
                </button>
              </PopoverTrigger>
              <PopoverContent
                side="top"
                align="start"
                sideOffset={10}
                className="poly-cmp-menu"
                style={{ width: 244, padding: 6 }}
              >
                <button
                  type="button"
                  className="poly-cmp-menu__item"
                  onClick={() => {
                    setMenuOpen(false);
                    setSampleAttachments((prev) => (prev.length > 0 ? prev : INITIAL_SAMPLE_ATTACHMENTS));
                    announce('Sample attachments added to preview composer');
                  }}
                >
                  <Paperclip size={14} strokeWidth={1.7} aria-hidden="true" />
                  <span>Attach file</span>
                </button>
                {enableTokens ? (
                  <>
                    <button
                      type="button"
                      className="poly-cmp-menu__item"
                      onClick={() => insertTriggerGlyph('/')}
                    >
                      <Command size={14} strokeWidth={1.7} aria-hidden="true" />
                      <span>Commands & skills</span>
                      <span style={{ marginLeft: 'auto', fontSize: 'var(--text-meta)', color: 'hsl(var(--mn-ink-faint))' }}>/</span>
                    </button>
                    <button
                      type="button"
                      className="poly-cmp-menu__item"
                      onClick={() => insertTriggerGlyph('@')}
                    >
                      <AtSign size={14} strokeWidth={1.7} aria-hidden="true" />
                      <span>Mention agent or project</span>
                      <span style={{ marginLeft: 'auto', fontSize: 'var(--text-meta)', color: 'hsl(var(--mn-ink-faint))' }}>@</span>
                    </button>
                  </>
                ) : null}
                {includeObserverWell ? (
                  <button
                    type="button"
                    className="poly-cmp-menu__item"
                    aria-pressed={observerWellOpen}
                    onClick={() => {
                      setMenuOpen(false);
                      toggleObserverWell();
                    }}
                  >
                    <Eye size={14} strokeWidth={1.7} aria-hidden="true" />
                    <span>Observer side note</span>
                    {observerWellOpen ? <Check size={13} className="ml-auto" aria-hidden="true" /> : null}
                  </button>
                ) : null}
                <div className="poly-cmp-menu__rule" />
                <div className="poly-cmp-menu__label">Mode</div>
                {COMPOSER_MODES.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className="poly-cmp-menu__item"
                    aria-pressed={composerMode === option}
                    onClick={() => {
                      setComposerMode(option);
                      setMenuOpen(false);
                    }}
                  >
                    <span>{option}</span>
                    {composerMode === option ? <Check size={13} className="ml-auto" aria-hidden="true" /> : null}
                  </button>
                ))}
                <div className="poly-cmp-menu__rule" />
                <div className="poly-cmp-menu__effort-row">
                  <span className="poly-cmp-menu__label" style={{ padding: 0 }}>Thinking</span>
                  <EffortControl
                    value={effort}
                    options={EFFORT_CHOICES}
                    onChange={setEffort}
                    agentLabel={agentLabel}
                  />
                </div>
              </PopoverContent>
            </Popover>
          )}
          <textarea
            ref={textareaRef}
            rows={1}
            className="cmp-input"
            aria-label={ariaLabel}
            aria-controls={activeTrigger ? listboxId : undefined}
            aria-expanded={activeTrigger ? true : undefined}
            aria-activedescendant={
              activeTrigger && paletteEntries.length > 0 ? paletteOptionId(listboxId, safePaletteIndex) : undefined
            }
            value={value}
            onChange={(e) => {
              const nextVal = e.target.value;
              onChange(nextVal);
              if (enableTokens) {
                setDraftCaret(e.currentTarget.selectionStart ?? nextVal.length);
                setPaletteDismissedAt(null);
                setPaletteIndex(0);
              }
              resizeTextarea(e.currentTarget);
            }}
            onSelect={(e) => {
              if (enableTokens) {
                setDraftCaret(e.currentTarget.selectionStart ?? value.length);
              }
            }}
            onKeyDown={(e) => {
              if (activeTrigger) {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setPaletteDismissedAt(activeTrigger.start);
                  return;
                }
                if (paletteEntries.length > 0) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setPaletteIndex((safePaletteIndex + 1) % paletteEntries.length);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setPaletteIndex((safePaletteIndex - 1 + paletteEntries.length) % paletteEntries.length);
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
                  if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault();
                    const picked = paletteEntries[safePaletteIndex];
                    if (picked.type === 'command') handlePickCommand(picked.command);
                    else if (picked.type === 'skill') handlePickSkill(picked.skill);
                    else if (picked.type === 'agent') handlePickAgent(picked.agent);
                    else handlePickContext(picked.item);
                    return;
                  }
                }
              }
              if (
                enableTokens &&
                !wellActive &&
                e.key === 'Backspace' &&
                attachedTokens.length > 0 &&
                (e.currentTarget.selectionStart ?? 0) === 0 &&
                (e.currentTarget.selectionEnd ?? 0) === 0
              ) {
                e.preventDefault();
                setAttachedTokens((prev) => prev.slice(0, -1));
                return;
              }
              if (e.key === 'Escape' && wellActive) {
                e.preventDefault();
                toggleObserverWell();
                return;
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (value.trim()) {
                  onSubmit?.(value);
                  onChange('');
                  if (enableTokens) {
                    setDraftCaret(0);
                    setAttachedTokens([]);
                  }
                  window.requestAnimationFrame(() => resizeTextarea(textareaRef.current));
                }
              }
            }}
            placeholder={placeholder}
          />
          <div className="cmp-trail">
            {!wellActive && effort !== 'medium' ? (
              <button
                type="button"
                className="poly-cmp-effort-chip"
                aria-label={`Thinking effort: ${EFFORT_CHIP_LABELS[effort]}`}
                onClick={() => setMenuOpen(true)}
              >
                {EFFORT_CHIP_LABELS[effort]}
              </button>
            ) : null}
            {!wellActive && showTargetPicker ? (
              <ChatTargetPicker
                activeTarget={previewTarget}
                agentsOverride={PREVIEW_TARGET_AGENTS}
                variant="composer"
                align="end"
                preferredSide={hasThread ? 'top' : 'bottom'}
                startsNewChat={hasThread}
                onSelectAgent={(id) => {
                  setPreviewTarget({ kind: 'agent', id });
                  const picked = PREVIEW_TARGET_AGENTS.find((a) => a.id === id);
                  announce(`Switched target to ${picked?.name ?? id}`);
                }}
                onSelectModel={(id) => {
                  setPreviewTarget({ kind: 'model', id });
                  announce(`Switched model to ${getChatModelLabel(id)}`);
                }}
              />
            ) : null}
            <button
              type="button"
              className="mic-btn"
              aria-label="Voice input"
              onClick={() => announce('Voice input is available in a signed-in conversation')}
            >
              <Mic size={16} strokeWidth={1.7} aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            className="cmp-send"
            disabled={!value.trim()}
            aria-label={sendLabel}
            onClick={() => {
              if (!value.trim()) return;
              onSubmit?.(value);
              onChange('');
              if (enableTokens) {
                setDraftCaret(0);
                setAttachedTokens([]);
              }
              window.requestAnimationFrame(() => resizeTextarea(textareaRef.current));
            }}
          >
            <ArrowUp size={18} strokeWidth={2.05} aria-hidden="true" />
          </button>
        </div>
      </>
    );
  };

  const inkReplyRef = useRef<HTMLDivElement | null>(null);

  const mode = useThemeStore((s) => s.mode);
  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const darkPalette = useThemeStore((s) => s.darkPalette);
  const lightPalette = useThemeStore((s) => s.lightPalette);
  const emptyStageBg = useThemeStore((s) => s.emptyStageBg);
  const setMode = useThemeStore((s) => s.setMode);
  const setDarkPalette = useThemeStore((s) => s.setDarkPalette);
  const setLightPalette = useThemeStore((s) => s.setLightPalette);
  const setPairedTheme = useThemeStore((s) => s.setPairedTheme);
  const setEmptyStageBg = useThemeStore((s) => s.setEmptyStageBg);
  const toggleAppearance = useThemeStore((s) => s.toggleAppearance);
  const effectiveStageBg: EmptyStageBg = emptyStageBg === 'liquid' ? 'horizon' : emptyStageBg;

  // Sync root shell attribute so `classic-chat` strips `data-luca-shell` and inline `--mn-*`
  // vars cleanly (verifying zero desktop CSS bleed) while all other screens enable it.
  useEffect(() => {
    const isClassic = screen === 'classic-chat';
    const root = document.documentElement;
    useShellVersionStore.setState({ version: isClassic ? 'classic' : 'desktop' });
    useThemeStore.getState().applyCurrentToDom();
    return () => {
      useShellVersionStore.setState({ version: 'desktop' });
      root.setAttribute('data-shell', 'desktop');
      root.setAttribute('data-luca-shell', '');
    };
  }, [screen]);

  // Mutable sample NotebookBundle so "Correct it" and "Let it go" work live in preview.
  const [sampleBundle, setSampleBundle] = useState<NotebookBundle>(() =>
    buildSampleNotebookBundle('Luca'),
  );

  // Realistic 180-memory clustered mind bundle for `mnemos-mind` so the vendored
  // WebGL2 tissue engine frames a full organic galaxy (matching beta.14 360-node refs)
  // while leaving the 18 curated specimen rows crisp in list rooms.
  const mindBundle = useMemo<NotebookBundle>(() => {
    const base = sampleBundle.memories.memories;
    const topics = [
      'Quiet mornings along the coast hold clearer focus than crowded afternoons.',
      'Space and alignment settle a page before a single border is drawn.',
      'Good typography stays invisible until something disrupts its rhythm.',
      'Warm paper daylight calls for softer slate-indigo ink rather than stark black.',
      'Short honest replies stay memorable longer than exhaustive summaries.',
      'Tide pool light changes colour slowly when dusk settles across wet stone.',
      'Shared notes work best when each mind signs what it actually observed.',
      'Keeping one calm room per mind makes their drawings feel gathered, not filed.',
    ];
    const extra: typeof base = [];
    const totalExtra = 162;
    const baseMs = Date.parse('2026-12-08T14:00:00.000Z');
    for (let i = 0; i < totalExtra; i += 1) {
      const id = `mem-gal-${i + 1}`;
      const cluster = i % 6;
      const born = new Date(baseMs - (2 + ((i * 7) % 165)) * 86_400_000).toISOString();
      const prevInCluster = i >= 6 ? `mem-gal-${i - 5}` : base[cluster % base.length].id;
      const peer = i >= 12 && i % 3 === 0 ? `mem-gal-${i - 11}` : base[(i * 5) % base.length].id;
      const cross = i % 11 === 0 ? `mem-gal-${((i + 29) % totalExtra) + 1}` : null;
      const ties: NonNullable<(typeof base)[number]['ties']> = [
        [prevInCluster, 'co_activated', 0.48 + (i % 5) * 0.09, born, 'recall', 1],
        [peer, i % 7 === 0 ? 'supports' : 'co_activated', 0.35 + (i % 4) * 0.11, born, 'consolidation', 1],
      ];
      if (cross && cross !== id) {
        ties.push([cross, 'co_activated', 0.28, born, 'recall', 1]);
      }
      const dormant = i % 14 === 0;
      extra.push({
        id,
        born,
        touched: born,
        content: `${topics[(i + cluster) % topics.length]} (note ${i + 19})`,
        impact: '',
        state: dormant ? 'dormant' : 'active',
        author: 'agent',
        acc: dormant ? 0.04 : 0.28 + ((i * 17) % 66) / 100,
        kind: i % 5 === 0 ? 'semantic' : 'episodic',
        lesson: i % 19 === 0,
        standing: i % 31 === 0,
        asked: false,
        model: i % 6 === 0 ? 'claude-sonnet-4-5' : 'claude-opus-5-5',
        recalls: 1 + (i % 7),
        strength: 0.35 + ((i * 13) % 55) / 100,
        stability: 0.4 + ((i * 11) % 50) / 100,
        ties,
      });
    }
    const allMems = [...base, ...extra];
    const active = allMems.filter((m) => m.state === 'active').length;
    const dormant = allMems.filter((m) => m.state === 'dormant').length;
    return {
      ...sampleBundle,
      memories: { ...sampleBundle.memories, memories: allMems },
      life: {
        ...sampleBundle.life,
        memory: {
          ...sampleBundle.life.memory,
          states: { ...sampleBundle.life.memory.states, active, dormant },
        },
      },
    };
  }, [sampleBundle]);

  const handleCorrectSampleMemory = useCallback(
    async (id: string, nextContent: string) => {
      const nowIso = new Date().toISOString();
      setSampleBundle((prev) => ({
        ...prev,
        memories: {
          ...prev.memories,
          memories: prev.memories.memories.map((m) =>
            m.id === id ? { ...m, content: nextContent, corrected: nowIso } : m,
          ),
        },
      }));
    },
    [],
  );

  const handleForgetSampleMemory = useCallback(async (id: string) => {
    setSampleBundle((prev) => {
      const nextMems = prev.memories.memories.map((m) =>
        m.id === id ? { ...m, state: 'archived' as const } : m,
      );
      const active = nextMems.filter((m) => m.state === 'active').length;
      const dormant = nextMems.filter((m) => m.state === 'dormant').length;
      const archived = nextMems.filter((m) => m.state === 'archived').length;
      return {
        ...prev,
        memories: { ...prev.memories, memories: nextMems },
        life: {
          ...prev.life,
          memory: {
            ...prev.life.memory,
            states: { active, dormant, archived },
          },
        },
      };
    });
  }, []);

  const sampleRoster = useMemo(() => buildSampleAgentsRoster(), []);
  const sampleAgentRoom = useMemo(
    () => buildSampleAgentRoomData(activeAgentId),
    [activeAgentId],
  );

  const inkMessages = useMemo<InkMessage[]>(() => {
    const list: InkMessage[] = [
      { id: 'ink-u1', role: 'user', content: INK_USER_MSG_1 },
      { id: 'ink-a1', role: 'assistant', content: INK_ASSISTANT_MSG_1 },
      { id: 'ink-a2', role: 'assistant', content: INK_ASSISTANT_MSG_2 },
    ];
    if (wetAnswered) {
      list.push({
        id: 'ink-u2',
        role: 'user',
        content: 'Keep the margin quiet — let it dry.',
      });
    }
    return list;
  }, [wetAnswered]);

  const inkMeta = useMemo(() => inkAnnotations(inkMessages), [inkMessages]);

  const setScreenAndUrl = useCallback((next: PreviewScreen, extra?: Record<string, string | null>) => {
    setScreen(next);
    const nextSub = extra && 'sub' in extra ? extra.sub : null;
    const nextOverlay = extra && 'overlay' in extra ? extra.overlay : null;
    setSub(nextSub);
    setOverlay(nextOverlay);
    if (next === 'chat-split') setRailOpen(false);
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('screen', next);
      if (!extra || !('sub' in extra)) u.searchParams.delete('sub');
      if (!extra || !('overlay' in extra)) u.searchParams.delete('overlay');
      if (extra) {
        for (const [k, v] of Object.entries(extra)) {
          if (v === null) u.searchParams.delete(k);
          else u.searchParams.set(k, v);
        }
      }
      window.history.replaceState({}, '', u.toString());
    } catch {
      /* ignore */
    }
  }, []);

  const setSubAndUrl = useCallback((next: string | null) => {
    setSub(next);
    try {
      const u = new URL(window.location.href);
      if (next === null) u.searchParams.delete('sub');
      else u.searchParams.set('sub', next);
      window.history.replaceState({}, '', u.toString());
    } catch {
      /* ignore */
    }
  }, []);

  const setOverlayAndUrl = useCallback((next: string | null) => {
    setOverlay(next);
    try {
      const u = new URL(window.location.href);
      if (next === null) u.searchParams.delete('overlay');
      else u.searchParams.set('overlay', next);
      window.history.replaceState({}, '', u.toString());
    } catch {
      /* ignore */
    }
  }, []);

  const handleShellSwitch = useCallback(
    (next: ShellVersion) => {
      if (next === 'classic') setScreenAndUrl('classic-chat');
      else setScreenAndUrl('chat-empty');
    },
    [setScreenAndUrl],
  );

  const activePlace = placeOf(screen, sub);
  const activeMnemosRoom = mnemosRoomOf(screen);
  const isChatRoute =
    screen === 'chat-empty' ||
    screen === 'chat-living-ink' ||
    screen === 'chat-active' ||
    screen === 'chat-media' ||
    screen === 'chat-split';
  const cardLeft = 44 + (railOpen ? 220 : 0);

  const lipMeta = useMemo<{ parent?: string; title: string; mobileTitle?: string; picker?: boolean; split?: boolean }>(() => {
    if (isAuditScreen(screen)) {
      return { title: auditLipTitle(screen, sub) };
    }
    if ((PUBLIC_AUDIT_SCREENS as readonly string[]).includes(screen)) {
      return { title: 'Polyphonic' };
    }
    switch (screen) {
      case 'chat-empty': return { title: 'New chat' };
      case 'chat-living-ink': return { title: 'Living ink study' };
      case 'chat-active': return { title: previewThreadTitle };
      case 'chat-media': return { title: 'Coastal photo studies' };
      case 'chat-split':
        return focusedPane === 'secondary'
          ? { title: 'do octopuses dream?', split: true }
          : { title: 'Luca', split: true };
      case 'mnemos-glance':
      case 'mnemos-memories':
      case 'mnemos-mind':
      case 'mnemos-log':
      case 'mnemos-hours':
      case 'mnemos-beliefs':
      case 'mnemos-questions':
      case 'mnemos-journal':
      case 'mnemos-notes':
      case 'mnemos-shared':
      case 'mnemos-carrying':
      case 'mnemos-settings':
        return { title: 'Mnemos' };
      case 'agents-roster': return { title: 'Agents' };
      case 'agent-room': return { title: sampleAgentRoom.name };
      case 'profile': return { title: 'Portrait' };
      case 'settings': return { title: 'Settings' };
      case 'classic-chat': return { title: 'Classic' };
    }
  }, [screen, sub, focusedPane, previewThreadTitle, sampleAgentRoom.name]);

  // Keep browser tab title synchronized with the active screen.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prev = document.title;
    const title = screen === 'chat-empty' ? 'New chat' : lipMeta.title || 'Polyphonic';
    document.title = `${title} — Polyphonic`;
    return () => {
      document.title = prev;
    };
  }, [screen, lipMeta.title]);

  // Auto-focus primary composer on desktop chat load and when opening the Observer side note.
  useEffect(() => {
    if (isMobile) return;
    if (screen !== 'chat-empty' && screen !== 'chat-living-ink' && screen !== 'chat-active' && screen !== 'chat-media') return;
    if (previewDrawer !== null || standaloneLightbox !== null) return;
    const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
    if (coarse) return;
    const raf = window.requestAnimationFrame(() => {
      primaryComposerRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isMobile, screen, observerWellOpen, previewDrawer]);

  // Desktop keyboard shortcuts (⌘\, ⌘,, ⌘N, ⌘⇧O, ⌘⌥I, Escape, F6 region cycling).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (event.key === 'Escape') {
        if (avatarOpen) {
          event.preventDefault();
          setAvatarOpen(false);
          return;
        }
        if (observerWellOpen) {
          event.preventDefault();
          toggleObserverWell();
          return;
        }
      }
      if (event.key === 'F6' && !isMobile) {
        const regions: HTMLElement[] = [];
        const rail = document.querySelector<HTMLElement>('.poly-rail-slot[data-open="true"] .poly-rail-scroll');
        if (rail) regions.push(rail);
        const stage = document.getElementById('poly-main-stage');
        if (stage) regions.push(stage);
        const drawer = document.querySelector<HTMLElement>('.drawer[data-open="true"]');
        if (drawer) regions.push(drawer);
        if (regions.length > 1) {
          event.preventDefault();
          const activeEl = document.activeElement as HTMLElement | null;
          const currentIdx = regions.findIndex((r) => activeEl && r.contains(activeEl));
          const delta = event.shiftKey ? -1 : 1;
          const nextIdx = currentIdx < 0 ? 0 : (currentIdx + delta + regions.length) % regions.length;
          const target = regions[nextIdx];
          if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
          target.focus();
        }
        return;
      }
      if (!mod) return;
      const lower = event.key.toLowerCase();
      if (lower === '\\' && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        setRailOpen((v) => !v);
      } else if (lower === ',' && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        setScreenAndUrl('settings');
      } else if (lower === 'n' && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        setScreenAndUrl('chat-empty');
      } else if (lower === 'o' && event.shiftKey && !event.altKey && isChatRoute) {
        event.preventDefault();
        setDrawerAndUrl(previewDrawer === 'observer' ? null : 'observer');
      } else if (lower === 'i' && event.altKey && !event.shiftKey && isChatRoute && screen !== 'chat-empty') {
        event.preventDefault();
        setDrawerAndUrl(previewDrawer === 'details' ? null : 'details');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [avatarOpen, observerWellOpen, isMobile, isChatRoute, screen, previewDrawer, setScreenAndUrl, setDrawerAndUrl, toggleObserverWell]);

  // ── Classic Isolation Preview (no `data-luca-shell`, authentic Classic rail) ──
  if (screen === 'classic-chat') {
    return (
      <div
        data-testid="classic-preview-root"
        style={{
          display: 'flex',
          width: '100vw',
          height: '100dvh',
          background: '#08080a',
          color: '#f2f2f4',
          fontFamily: "'Switzer', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
          overflow: 'hidden',
        }}
      >
        <aside
          aria-label="Classic navigation"
          style={{
            width: 244,
            flex: 'none',
            display: 'flex',
            flexDirection: 'column',
            borderRight: '1px solid rgba(255,255,255,0.08)',
            background: '#0a0a0c',
            padding: '14px 10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 10px 14px' }}>
            <span style={{ fontSize: 18, fontWeight: 500, letterSpacing: '0.02em' }}>&#981;</span>
            <PanelLeft size={15} style={{ opacity: 0.5 }} />
          </div>
          <nav style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingBottom: 14, borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
            {['Chat', 'Groups', 'Memory', 'Research', 'Mind', 'Journal', 'Projects', 'Profile'].map((label, i) => (
              <div
                key={label}
                style={{
                  padding: '7px 10px',
                  borderRadius: 7,
                  fontSize: 13,
                  background: i === 0 ? 'rgba(255,255,255,0.08)' : 'transparent',
                  color: i === 0 ? '#ffffff' : 'rgba(255,255,255,0.62)',
                }}
              >
                {label}
              </div>
            ))}
          </nav>
          <div style={{ padding: '16px 10px 8px', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <span style={{ fontFamily: "'Instrument Serif', Georgia, serif", fontSize: 22, fontStyle: 'italic', color: '#f5f5f7' }}>
              Threads
            </span>
            <span style={{ fontSize: 10, letterSpacing: '0.12em', color: '#6ca0ff' }}>● LIVE</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '6px 4px', flex: 1, overflowY: 'auto' }}>
            {['Field notes — week 49', 'Cloud connection check', 'Reading list for winter', 'Casual greeting'].map((t) => (
              <div key={t} style={{ padding: '7px 8px', borderRadius: 6, fontSize: 12.5, color: 'rgba(255,255,255,0.66)' }}>
                {t}
              </div>
            ))}
          </div>
          <div style={{ paddingTop: 10, borderTop: '1px solid rgba(255,255,255,0.07)', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <button
              type="button"
              data-testid="try-new-interface-btn"
              onClick={() => setScreenAndUrl('chat-empty')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 10px',
                borderRadius: 7,
                border: '1px solid rgba(255,255,255,0.12)',
                background: 'rgba(255,255,255,0.05)',
                color: '#f5f5f7',
                fontSize: 12.5,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <Sparkles size={13.5} />
              <span>Try new interface</span>
            </button>
            <div style={{ padding: '6px 10px', fontSize: 12, color: 'rgba(255,255,255,0.45)' }}>
              Activity · Help · Settings
            </div>
          </div>
        </aside>

        <main style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 32, position: 'relative' }}>
          <div style={{ position: 'absolute', top: 18, left: 22, fontSize: 12.5, color: 'rgba(255,255,255,0.62)' }}>
            Luca &#9662;
          </div>
          <ExpressiveField size={270} state="idle" />
          <div style={{ marginTop: 18, fontSize: 22, fontWeight: 300, letterSpacing: '0.2em', textIndent: '0.2em', color: 'rgba(255,255,255,0.58)' }}>
            polyphonic
          </div>
          <div
            style={{
              marginTop: 22,
              width: '100%',
              maxWidth: 540,
              height: 46,
              borderRadius: 999,
              border: '1px solid rgba(255,255,255,0.12)',
              background: 'rgba(255,255,255,0.04)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0 8px 0 16px',
              color: 'rgba(255,255,255,0.42)',
              fontSize: 14,
            }}
          >
            <span>+ &nbsp;What&rsquo;s on your mind?</span>
            <span style={{ width: 32, height: 32, borderRadius: 999, background: 'rgba(255,255,255,0.08)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <ArrowUp size={15} />
            </span>
          </div>
        </main>
      </div>
    );
  }

  const publicView = renderPublicAuditScreen(screen, sub, () => setScreenAndUrl('chat-empty'));
  if (publicView) return publicView;

  // ── Standalone billing routes (full viewport with `html[data-luca-shell]` active) ──
  if (screen === 'billing-checkout') {
    return (
      <BillingCheckoutAuditScreen
        sub={sub}
        onNavigate={(next, extra) => setScreenAndUrl(next, extra)}
      />
    );
  }
  if (screen === 'billing-return') {
    return (
      <BillingReturnAuditScreen
        onNavigate={(next, extra) => setScreenAndUrl(next, extra)}
      />
    );
  }

  return (
    <TooltipProvider delayDuration={500} skipDelayDuration={300}>
    <div
      className="poly-shell app-shell"
      data-desktop-shell="true"
      data-rail-open={railOpen ? 'true' : 'false'}
      data-mobile={isMobile ? 'true' : undefined}
      data-resizing-split={isDraggingSplit ? 'true' : undefined}
    >
      <a href="#poly-main-stage" className="poly-skip-link">
        Skip to conversation
      </a>
      <span className="sr-only" role="status" aria-live="polite">
        {liveStatus}
      </span>
      {!isMobile ? (
        <div className="poly-shell-shadows" aria-hidden="true">
          <div className="poly-shell-shadow-main" />
        </div>
      ) : null}

      {/* Top Lip (36px, optical axis y = 22px) on desktop, compact companion header on phone */}
      {!isMobile ? (
        <header
          className="luca-lip"
          data-lights="none"
          data-rail-open={railOpen ? 'true' : 'false'}
          style={{ ['--card-left' as string]: `${cardLeft}px` }}
        >
          <ShellTip label="New chat">
            <button
              type="button"
              className="luca-lip-brand"
              aria-label="Polyphonic — New chat"
              data-testid="shell-lip-brand"
              onClick={() => setScreenAndUrl('chat-empty', { sub: null, agent: null, tab: null })}
            >
              <PolyphonicMark size={20} />
              <span className="luca-lip-brand__word">Polyphonic</span>
            </button>
          </ShellTip>

          <ShellTip label={railOpen ? 'Hide sidebar' : 'Show sidebar'} shortcut="⌘\">
            <button
              type="button"
              className="luca-lip-button luca-lip-toggle"
              aria-label={railOpen ? 'Hide sidebar' : 'Show sidebar'}
              aria-pressed={railOpen}
              data-testid="shell-lip-toggle"
              onClick={() => setRailOpen((v) => !v)}
            >
              <PanelLeft aria-hidden="true" />
            </button>
          </ShellTip>

          <div
            className="luca-lip-card"
            style={{
              ['--card-left' as string]: `${cardLeft}px`,
              ['--card-right' as string]: '6px',
            }}
          >
            <div className="luca-lip-history">
              <button type="button" className="luca-lip-button" aria-label="Go back" disabled>
                <ChevronLeft aria-hidden="true" />
              </button>
              <button type="button" className="luca-lip-button" aria-label="Go forward" disabled>
                <ChevronRight aria-hidden="true" />
              </button>
            </div>

            {screen === 'chat-split' ? (
              <>
                <div
                  className="luca-lip-pane-span"
                  style={{ left: '0%', width: `${splitRatio}%`, pointerEvents: 'none' }}
                >
                  <div
                    className="luca-lip-name"
                    style={{ opacity: focusedPane === 'primary' ? 1 : 0.62 }}
                  >
                    <h1 className="luca-lip-name__text" style={{ margin: 0, font: 'inherit', color: 'inherit' }}>
                      Luca
                    </h1>
                  </div>
                </div>
                <div
                  className="luca-lip-pane-span"
                  style={{ left: `${splitRatio}%`, width: `${100 - splitRatio}%`, pointerEvents: 'none' }}
                >
                  <div
                    className="luca-lip-name"
                    style={{ opacity: focusedPane === 'secondary' ? 1 : 0.62 }}
                  >
                    <span className="luca-lip-name__text">do octopuses dream?</span>
                  </div>
                </div>
              </>
            ) : (
              <div className="luca-lip-pane-span">
                <div className="luca-lip-name">
                  {lipMeta.parent ? (
                    <>
                      <span className="luca-lip-name__parent">{lipMeta.parent}</span>
                      <span className="luca-lip-name__sep">/</span>
                    </>
                  ) : null}
                  {lipMeta.title ? (
                    screen === 'chat-active' || screen === 'chat-living-ink' || screen === 'chat-media' ? (
                      <h1 className="luca-lip-name__text" style={{ margin: 0, font: 'inherit', color: 'inherit' }}>
                        {lipMeta.title}
                      </h1>
                    ) : (
                      <span className="luca-lip-name__text">{lipMeta.title}</span>
                    )
                  ) : null}
                  {lipMeta.picker ? (
                    <ChevronDown size={13} className="luca-lip-picker-chev" style={{ marginLeft: 4, opacity: 0.65 }} aria-hidden="true" />
                  ) : null}
                </div>
              </div>
            )}

            {activePlace === 'chats' ? (
              <div className="luca-lip-actions">
                <ShellTip label={screen === 'chat-split' ? 'Close split view' : 'Split view'}>
                  <button
                    type="button"
                    className="luca-lip-button"
                    data-active={screen === 'chat-split' ? 'true' : undefined}
                    aria-label="Toggle split view"
                    aria-pressed={screen === 'chat-split'}
                    onClick={() =>
                      setScreenAndUrl(screen === 'chat-split' ? 'chat-living-ink' : 'chat-split')
                    }
                  >
                    <Columns2 aria-hidden="true" />
                  </button>
                </ShellTip>
                <ShellTip label="Observer" shortcut="⌘⇧O">
                  <button
                    type="button"
                    className="luca-lip-button"
                    data-active={previewDrawer === 'observer' ? 'true' : undefined}
                    aria-expanded={previewDrawer === 'observer'}
                    aria-label="Observer"
                    onClick={() => setDrawerAndUrl(previewDrawer === 'observer' ? null : 'observer')}
                  >
                    <Eye aria-hidden="true" />
                  </button>
                </ShellTip>
                <ShellTip label="Details" shortcut="⌘⌥I">
                  <button
                    type="button"
                    className="luca-lip-button"
                    disabled={screen === 'chat-empty'}
                    data-active={screen !== 'chat-empty' && previewDrawer === 'details' ? 'true' : undefined}
                    aria-expanded={screen !== 'chat-empty' && previewDrawer === 'details'}
                    aria-label="Details"
                    onClick={() => {
                      if (screen === 'chat-empty') return;
                      setDrawerAndUrl(previewDrawer === 'details' ? null : 'details');
                    }}
                  >
                    <PanelRight aria-hidden="true" />
                  </button>
                </ShellTip>
              </div>
            ) : null}
          </div>
        </header>
      ) : (
        <header
          style={{
            position: 'relative',
            minHeight: 'calc(48px + env(safe-area-inset-top, 0px))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 'env(safe-area-inset-top, 0px) 10px 0',
            background: 'color-mix(in srgb, hsl(var(--mn-surface)) 86%, transparent)',
            backdropFilter: 'blur(20px) saturate(1.16)',
            WebkitBackdropFilter: 'blur(20px) saturate(1.16)',
            borderBottom: 'none',
            flex: 'none',
            zIndex: 12,
          }}
        >
          <div style={{ position: 'absolute', left: 4, bottom: 2, display: 'inline-flex' }}>
            <button
              type="button"
              className="luca-lip-button poly-mobile-head-btn"
              aria-label="Open navigation menu"
              aria-expanded={mobileDrawerOpen}
              onClick={() => {
                const store = useMobileShellStore.getState();
                if (store.drawerOpen) {
                  store.closeDrawer();
                  setRailOpen(false);
                } else {
                  store.openDrawer();
                  setRailOpen(true);
                }
              }}
            >
              <PanelLeft aria-hidden="true" />
            </button>
          </div>
          {screen === 'chat-empty' ? (
            <span className="poly-mobile-brand-lockup" aria-label="Polyphonic">
              <PolyphonicMark size={18} />
              <span>Polyphonic</span>
            </span>
          ) : screen === 'agent-room' ? null : screen === 'chat-active' || screen === 'chat-living-ink' || screen === 'chat-media' || screen === 'chat-split' ? (
            <h1
              style={{
                margin: 0,
                maxWidth: '100%',
                padding: '0 60px',
                fontSize: 'var(--text-reading, 1.0625rem)',
                fontWeight: 600,
                letterSpacing: '-0.01em',
                color: 'hsl(var(--mn-ink))',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {lipMeta.mobileTitle ?? lipMeta.title}
            </h1>
          ) : (
            <div
              style={{
                maxWidth: '100%',
                padding: '0 60px',
                fontSize: 'var(--text-reading, 1.0625rem)',
                fontWeight: 600,
                letterSpacing: '-0.01em',
                color: 'hsl(var(--mn-ink))',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {lipMeta.mobileTitle ?? lipMeta.title}
            </div>
          )}
          {isChatRoute ? (
            <div style={{ position: 'absolute', right: 4, bottom: 2, display: 'inline-flex' }}>
              <Popover open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="luca-lip-button poly-mobile-head-btn"
                    aria-label="Conversation actions"
                    aria-expanded={mobileMenuOpen}
                  >
                    <MoreHorizontal aria-hidden="true" />
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  side="bottom"
                  align="end"
                  sideOffset={6}
                  className="poly-cmp-menu"
                  style={{ width: 224, padding: 6 }}
                >
                  <button
                    type="button"
                    className="poly-cmp-menu__item poly-cmp-menu__item--touch"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setDrawerAndUrl('observer');
                    }}
                  >
                    <Eye size={16} strokeWidth={1.7} aria-hidden="true" />
                    <span>Observer</span>
                  </button>
                  <button
                    type="button"
                    className="poly-cmp-menu__item poly-cmp-menu__item--touch"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      toggleObserverWell();
                    }}
                  >
                    <MessagesSquare size={16} strokeWidth={1.7} aria-hidden="true" />
                    <span>{observerWellOpen ? 'Hide side note' : 'Observer side note'}</span>
                  </button>
                  <button
                    type="button"
                    className="poly-cmp-menu__item poly-cmp-menu__item--touch"
                    disabled={screen === 'chat-empty'}
                    onClick={() => {
                      if (screen === 'chat-empty') return;
                      setMobileMenuOpen(false);
                      setDrawerAndUrl('details');
                    }}
                  >
                    <PanelRight size={16} strokeWidth={1.7} aria-hidden="true" />
                    <span>Details</span>
                  </button>
                  <button
                    type="button"
                    className="poly-cmp-menu__item poly-cmp-menu__item--touch"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setDrawerAndUrl('activity');
                    }}
                  >
                    <Activity size={16} strokeWidth={1.7} aria-hidden="true" />
                    <span>Activity</span>
                  </button>
                </PopoverContent>
              </Popover>
            </div>
          ) : null}
        </header>
      )}

      <div className="poly-shell-row">
        {/* 44px Far-Left Places Column — 3 core places (Chats · Agents · Memory), You gated */}
        {!isMobile ? (
          <nav className="luca-places" aria-label="Primary places">
            <ShellMarksLayer
              selector=".luca-place[data-current='true']"
              pieceClassName="luca-mark luca-mark--place"
              material="plate"
              watchKey={`${activePlace}:${resolvedDark}:${portraitUnlocked}`}
            />
            <div className="luca-places-group">
              <ShellTip label="Search" shortcut="⌘K" side="right">
                <button type="button" className="luca-place" aria-label="Search">
                  <Search aria-hidden="true" />
                </button>
              </ShellTip>
            </div>
            <div className="luca-places-group">
              <ShellTip label="Chats" side="right">
                <button
                  type="button"
                  className="luca-place"
                  data-mark-id="chats"
                  data-current={activePlace === 'chats' ? 'true' : undefined}
                  aria-label="Chats"
                  onClick={() => setScreenAndUrl('chat-empty')}
                >
                  <MessagesSquare aria-hidden="true" />
                </button>
              </ShellTip>
              <ShellTip label="Agents" side="right">
                <button
                  type="button"
                  className="luca-place"
                  data-mark-id="agents"
                  data-current={activePlace === 'agents' ? 'true' : undefined}
                  aria-label="Agents"
                  onClick={() => setScreenAndUrl('agents-roster')}
                >
                  <Bot aria-hidden="true" />
                </button>
              </ShellTip>
              <ShellTip label="Memory" side="right">
                <button
                  type="button"
                  className="luca-place"
                  data-mark-id="memory"
                  data-current={activePlace === 'memory' ? 'true' : undefined}
                  aria-label="Memory"
                  onClick={() => setScreenAndUrl('mnemos-glance')}
                >
                  <NotebookText aria-hidden="true" />
                  <span className="luca-place-dot" aria-hidden="true" />
                </button>
              </ShellTip>
              {portraitUnlocked ? (
                <ShellTip label="You" side="right">
                  <button
                    type="button"
                    className="luca-place"
                    data-mark-id="profile"
                    data-current={activePlace === 'profile' ? 'true' : undefined}
                    aria-label="You"
                    onClick={() => setScreenAndUrl('profile')}
                  >
                    <User aria-hidden="true" />
                  </button>
                </ShellTip>
              ) : null}
            </div>
            <div className="luca-places-end">
              <ShellTip label="Activity" side="right">
                <button
                  type="button"
                  className="luca-place"
                  data-guide-id="rail-activity"
                  data-active={previewDrawer === 'activity' || previewDrawer === 'timeline' ? 'true' : undefined}
                  aria-expanded={previewDrawer === 'activity' || previewDrawer === 'timeline'}
                  aria-label="Activity"
                  onClick={() =>
                    setDrawerAndUrl(
                      previewDrawer === 'activity' || previewDrawer === 'timeline' ? null : 'activity',
                    )
                  }
                >
                  <Activity aria-hidden="true" />
                  <span className="luca-place-dot" aria-hidden="true" />
                </button>
              </ShellTip>
              <ShellTip label="Settings" shortcut="⌘," side="right">
                <button
                  type="button"
                  className="luca-place"
                  data-mark-id="settings"
                  data-current={activePlace === 'settings' ? 'true' : undefined}
                  aria-label="Settings"
                  onClick={() => setScreenAndUrl('settings')}
                >
                  <Settings aria-hidden="true" />
                </button>
              </ShellTip>
              <div style={{ position: 'relative' }}>
                <ShellTip label="Account" side="right">
                  <button
                    type="button"
                    className="luca-shell-avatar"
                    aria-label="Account menu"
                    aria-expanded={avatarOpen}
                    onClick={() => setAvatarOpen((v) => !v)}
                  >
                    R
                  </button>
                </ShellTip>
                {avatarOpen ? (
                  <div
                    role="dialog"
                    aria-label="Account menu"
                    className="luca-avatar-menu"
                    style={{ position: 'absolute', left: 36, bottom: 0, zIndex: 80, padding: 6 }}
                  >
                    <div className="luca-avatar-menu__head">
                      <div className="luca-avatar-menu__email">riley@polyphonic.chat</div>
                      <div className="luca-avatar-menu__sub">
                        {resolvedDark ? DARK_PALETTES[darkPalette].label : LIGHT_PALETTES[lightPalette].label}
                      </div>
                    </div>
                    <button type="button" className="luca-avatar-menu__item" onClick={() => { setAvatarOpen(false); setScreenAndUrl('account-billing', { sub: 'overview' }); }}>
                      <User size={15} strokeWidth={1.7} aria-hidden="true" />
                      <span>Account</span>
                    </button>
                    <button type="button" className="luca-avatar-menu__item" onClick={() => { setAvatarOpen(false); setScreenAndUrl('profile'); }}>
                      <Globe size={15} strokeWidth={1.7} aria-hidden="true" />
                      <span>Your portrait ({portraitUnlocked ? 'unlocked' : '11 / 25'})</span>
                    </button>
                    <button type="button" className="luca-avatar-menu__item" onClick={toggleAppearance}>
                      {resolvedDark ? <Sun size={15} strokeWidth={1.7} aria-hidden="true" /> : <Moon size={15} strokeWidth={1.7} aria-hidden="true" />}
                      <span>Switch to {resolvedDark ? 'Paper' : 'Black'}</span>
                    </button>
                    <button
                      type="button"
                      className="luca-avatar-menu__item"
                      data-testid="switch-to-classic-btn"
                      onClick={() => {
                        setAvatarOpen(false);
                        setScreenAndUrl('classic-chat');
                      }}
                    >
                      <RotateCcw size={15} strokeWidth={1.7} aria-hidden="true" />
                      <span>Switch to Classic</span>
                    </button>
                    <div
                      style={{
                        margin: '6px 4px 4px',
                        paddingTop: 6,
                        borderTop: '0.5px solid var(--luca-plate-rule)',
                        fontSize: 'var(--text-meta)',
                        color: 'hsl(var(--mn-ink-faint))',
                      }}
                    >
                      Preview surfaces
                    </div>
                    {AUDIT_MENU_ITEMS.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        className="luca-avatar-menu__item"
                        onClick={() => {
                          setAvatarOpen(false);
                          setScreenAndUrl(entry.id, entry.sub ? { sub: entry.sub } : undefined);
                        }}
                      >
                        <span>{entry.label}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          </nav>
        ) : null}

        {/* Unified One-Card Inner Workspace */}
        <div className="poly-one-card" data-luca-one-card="">
          {/* 220px Context Rail */}
          {!isMobile ? (
            <aside className="poly-rail-slot" data-open={railOpen ? 'true' : 'false'}>
              <div className="poly-rail-inner">
                {activePlace === 'chats' ? (
                  <div className="poly-rail-scroll" onKeyDown={handleRailKeyDown}>
                    <ShellMarksLayer
                      selector=".luca-rail-row[data-active='true'], .luca-rail-session[data-active='true']"
                      pieceClassName="luca-mark"
                      material="plate"
                      watchKey={`${screen}:${lucaOpen}:${projectOpen}:${tidepoolOpen}:${animaOpen}`}
                    />
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head">
                        <span>Chats</span>
                        <ShellTip label="New chat" shortcut="⌘N" side="right">
                          <button
                            type="button"
                            className="luca-rail-section-add"
                            onClick={() => setScreenAndUrl('chat-empty')}
                            aria-label="New chat"
                          >
                            <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                          </button>
                        </ShellTip>
                      </div>
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-mark-id="luca"
                        data-main="true"
                        data-expanded={lucaOpen ? 'true' : undefined}
                        aria-expanded={lucaOpen}
                        data-active={screen === 'chat-empty' || screen === 'chat-split' ? 'true' : undefined}
                        onClick={() => {
                          if (screen === 'chat-empty') setLucaOpen((v) => !v);
                          else setScreenAndUrl('chat-empty');
                        }}
                      >
                        <span className="luca-rail-face">
                          <AgentDendrite residentKey="luca" size={18} group="rail" />
                        </span>
                        <span className="luca-rail-label">Luca</span>
                        <ChevronRight className="luca-rail-chev" aria-hidden="true" />
                      </button>
                      <RailFold open={lucaOpen} className="luca-rail-children">
                        {wrapThreadContextMenu(
                          'ink',
                          'Living ink study',
                          <button
                            type="button"
                            className="luca-rail-session"
                            data-mark-id="ink"
                            data-active={screen === 'chat-living-ink' ? 'true' : undefined}
                            onClick={() => setScreenAndUrl('chat-living-ink')}
                          >
                            <span className="luca-rail-label">Living ink study</span>
                            <span className="luca-rail-meta">now</span>
                          </button>,
                        )}
                        {wrapThreadContextMenu(
                          'media',
                          'Coastal photo studies',
                          <button
                            type="button"
                            className="luca-rail-session"
                            data-mark-id="media"
                            data-active={screen === 'chat-media' ? 'true' : undefined}
                            onClick={() => setScreenAndUrl('chat-media')}
                          >
                            <span className="luca-rail-label">Coastal photo studies</span>
                            <span className="luca-rail-meta">4m</span>
                          </button>,
                        )}
                        {wrapThreadContextMenu(
                          't1',
                          previewThreadTitle,
                          <button
                            type="button"
                            className="luca-rail-session"
                            data-mark-id="t1"
                            data-active={screen === 'chat-active' ? 'true' : undefined}
                            onClick={() => setScreenAndUrl('chat-active')}
                          >
                            <span className="luca-rail-label">{previewThreadTitle}</span>
                            <span className="luca-rail-meta">11m</span>
                          </button>,
                          () => setDrawerAndUrl('details'),
                        )}
                        {wrapThreadContextMenu(
                          't2',
                          'Reading list for winter',
                          <button
                            type="button"
                            className="luca-rail-session"
                            data-mark-id="t2"
                            onClick={() => setScreenAndUrl('chat-active')}
                          >
                            <span className="luca-rail-label">Reading list for winter</span>
                            <span className="luca-rail-meta">1d</span>
                          </button>,
                        )}
                      </RailFold>
                    </div>

                    {/* Projects — fixed trailing chevron column, consistent child indent */}
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head">
                        <span>Projects</span>
                        <ShellTip label="New project" side="right">
                          <button type="button" className="luca-rail-section-add" aria-label="New project">
                            <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                          </button>
                        </ShellTip>
                      </div>
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-expanded={projectOpen ? 'true' : undefined}
                        aria-expanded={projectOpen}
                        onClick={() => setProjectOpen((v) => !v)}
                      >
                        <span className="luca-rail-face">
                          {projectOpen ? <FolderOpen size={15} strokeWidth={1.6} aria-hidden="true" /> : <Folder size={15} strokeWidth={1.6} aria-hidden="true" />}
                        </span>
                        <span className="luca-rail-label">Field notes</span>
                        <ChevronRight className="luca-rail-chev" aria-hidden="true" />
                      </button>
                      <RailFold open={projectOpen} className="luca-rail-children">
                        {wrapThreadContextMenu(
                          'proj-1',
                          'coastal ink notes',
                          <button type="button" className="luca-rail-session" onClick={() => setScreenAndUrl('chat-split')}>
                            <span className="luca-rail-label">coastal ink notes</span>
                            <span className="luca-rail-meta">11m</span>
                          </button>,
                        )}
                        {wrapThreadContextMenu(
                          'proj-2',
                          'week 49',
                          <button type="button" className="luca-rail-session" onClick={() => setScreenAndUrl('chat-active')}>
                            <span className="luca-rail-label">week 49</span>
                            <span className="luca-rail-meta">3h</span>
                          </button>,
                        )}
                        {wrapThreadContextMenu(
                          'proj-3',
                          'reading list',
                          <button type="button" className="luca-rail-session" onClick={() => setScreenAndUrl('chat-active')}>
                            <span className="luca-rail-label">reading list</span>
                            <span className="luca-rail-meta">1d</span>
                          </button>,
                        )}
                      </RailFold>
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-expanded={tidepoolOpen ? 'true' : undefined}
                        aria-expanded={tidepoolOpen}
                        onClick={() => setTidepoolOpen((v) => !v)}
                      >
                        <span className="luca-rail-face">
                          {tidepoolOpen ? <FolderOpen size={15} strokeWidth={1.6} aria-hidden="true" /> : <Folder size={15} strokeWidth={1.6} aria-hidden="true" />}
                        </span>
                        <span className="luca-rail-label">Tidepool</span>
                        <ChevronRight className="luca-rail-chev" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head">
                        <span>Groups</span>
                        <ShellTip label="New room" side="right">
                          <button type="button" className="luca-rail-section-add" aria-label="New room">
                            <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                          </button>
                        </ShellTip>
                      </div>
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-mark-id="grp-1"
                        data-secondary={screen === 'chat-split' ? 'true' : undefined}
                        onClick={() => setScreenAndUrl('chat-split')}
                      >
                        <span className="luca-rail-face"><Hash size={14.5} strokeWidth={1.65} aria-hidden="true" /></span>
                        <span className="luca-rail-label">do octopuses dream?</span>
                        <span className="luca-rail-badge" aria-label="3 unread">3</span>
                      </button>
                      <button type="button" className="luca-rail-row" onClick={() => setScreenAndUrl('chat-split')}>
                        <span className="luca-rail-face"><Hash size={14.5} strokeWidth={1.65} aria-hidden="true" /></span>
                        <span className="luca-rail-label">design studio</span>
                        <span className="luca-rail-meta">2h</span>
                      </button>
                    </div>

                    {/* Agents — deterministic DLA dendrite + uniform child indent & fixed chevron column */}
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head">
                        <span>Agents</span>
                        <ShellTip label="New agent" side="right">
                          <button
                            type="button"
                            className="luca-rail-section-add"
                            onClick={() => setScreenAndUrl('agents-roster')}
                            aria-label="New agent"
                          >
                            <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                          </button>
                        </ShellTip>
                      </div>
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-expanded={animaOpen ? 'true' : undefined}
                        aria-expanded={animaOpen}
                        onClick={() => setAnimaOpen((v) => !v)}
                      >
                        <span className="luca-rail-face">
                          <AgentDendrite residentKey="anima" size={18} group="rail" working />
                        </span>
                        <span className="luca-rail-label">Anima</span>
                        <ChevronRight className="luca-rail-chev" aria-hidden="true" />
                      </button>
                      <RailFold open={animaOpen} className="luca-rail-children">
                        <button
                          type="button"
                          className="luca-rail-session"
                          onClick={() => {
                            setActiveAgentId('anima');
                            setScreenAndUrl('agent-room', { agent: 'anima' });
                          }}
                        >
                          <span className="luca-rail-label">tide pools sketch</span>
                          <span className="luca-rail-meta">4m</span>
                        </button>
                        <button
                          type="button"
                          className="luca-rail-session"
                          data-last=""
                          onClick={() => setScreenAndUrl('chat-living-ink')}
                        >
                          <span className="luca-rail-label">quiet hour notes</span>
                          <span className="luca-rail-meta">2h</span>
                        </button>
                      </RailFold>
                      {['Heron', 'Kestrel', 'Wren'].map((name) => {
                        const slug = name.toLowerCase();
                        return (
                          <button
                            key={name}
                            type="button"
                            className="luca-rail-row"
                            onClick={() => {
                              setActiveAgentId(slug);
                              setScreenAndUrl('agent-room', { agent: slug });
                            }}
                          >
                            <span className="luca-rail-face">
                              <AgentDendrite residentKey={slug} size={18} group="rail" />
                            </span>
                            <span className="luca-rail-label">{name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : activePlace === 'memory' ? (
                  /* REAL V2 Unified beta.14 MemoryRail */
                  <MemoryRail
                    bundle={sampleBundle}
                    agentName="Luca"
                    activeRoom={activeMnemosRoom ?? 'glance'}
                    onSelectRoom={(nextRoom) => setScreenAndUrl(screenForMnemosRoom(nextRoom))}
                  />
                ) : activePlace === 'agents' ? (
                  <div className="poly-rail-scroll" onKeyDown={handleRailKeyDown}>
                    <ShellMarksLayer
                      selector=".luca-rail-row[data-active='true']"
                      pieceClassName="luca-mark"
                      material="plate"
                      watchKey={`${screen}:${activeAgentId}`}
                    />
                    <div className="luca-rail-section">
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-mark-id="all-agents"
                        data-active={screen === 'agents-roster' ? 'true' : undefined}
                        onClick={() => setScreenAndUrl('agents-roster')}
                      >
                        <span className="luca-rail-face"><Bot size={15} strokeWidth={1.6} aria-hidden="true" /></span>
                        <span className="luca-rail-label">All agents</span>
                        <span className="luca-rail-meta">{sampleRoster.length}</span>
                      </button>
                    </div>
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head">
                        <span>Residents</span>
                        <ShellTip label="New agent" side="right">
                          <button type="button" className="luca-rail-section-add" aria-label="New agent">
                            <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                          </button>
                        </ShellTip>
                      </div>
                      {sampleRoster.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="luca-rail-row"
                          data-mark-id={`ag-${item.id}`}
                          data-active={screen === 'agent-room' && activeAgentId === item.id ? 'true' : undefined}
                          onClick={() => {
                            setActiveAgentId(item.id);
                            setAgentTab('room');
                            setScreenAndUrl('agent-room', { agent: item.id, tab: null });
                          }}
                        >
                          <span className="luca-rail-face">
                            <AgentDendrite residentKey={item.id} size={18} group="agents-rail" working={item.status === 'working'} />
                          </span>
                          <span className="luca-rail-label">{item.name}</span>
                          {item.imessageLinked ? (
                            <span className="luca-rail-meta luca-rail-meta--text">iMessage</span>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : activePlace === 'profile' ? (
                  <div className="poly-rail-scroll" onKeyDown={handleRailKeyDown}>
                    <ShellMarksLayer
                      selector=".luca-rail-row[data-active='true']"
                      pieceClassName="luca-mark"
                      material="plate"
                      watchKey={screen}
                    />
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head"><span>Your portrait</span></div>
                      {PROFILE_TABS.map((t) => {
                        const Icon = t.icon;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            className="luca-rail-row"
                            data-mark-id={t.id}
                            data-active={t.id === 'Portrait' ? 'true' : undefined}
                          >
                            <span className="luca-rail-face"><Icon size={14} strokeWidth={1.6} aria-hidden="true" /></span>
                            <span className="luca-rail-label">{t.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="poly-rail-scroll" onKeyDown={handleRailKeyDown}>
                    <ShellMarksLayer
                      selector=".luca-rail-row[data-active='true']"
                      pieceClassName="luca-mark"
                      material="plate"
                      watchKey={`${screen}:${sub ?? ''}`}
                    />
                    {([
                      {
                        h: 'You',
                        items: [
                          { label: 'Account', icon: User, target: 'account-billing' as PreviewScreen, targetSub: 'overview', active: screen === 'account-billing' },
                          { label: 'Public profile', icon: Globe },
                          { label: 'Import & export', icon: Download, target: 'settings-suite' as PreviewScreen, targetSub: 'import', active: screen === 'settings-suite' && sub === 'import' },
                        ],
                      },
                      {
                        h: 'Experience',
                        items: [
                          { label: 'Appearance', icon: Palette, target: 'settings' as PreviewScreen, active: screen === 'settings' },
                          { label: 'General', icon: SlidersHorizontal, target: 'settings-suite' as PreviewScreen, targetSub: 'general', active: screen === 'settings-suite' && sub === 'general' },
                          { label: 'Voice', icon: Mic, target: 'settings-suite' as PreviewScreen, targetSub: 'voice', active: screen === 'settings-suite' && sub === 'voice' },
                        ],
                      },
                      {
                        h: 'Agent system',
                        items: [
                          { label: 'Agents', icon: Bot, target: 'agents-roster' as PreviewScreen },
                          { label: 'Models & keys', icon: KeyRound, target: 'settings-suite' as PreviewScreen, targetSub: 'models', active: screen === 'settings-suite' && (!sub || sub === 'models') },
                          { label: 'Connected apps', icon: Link2 },
                          { label: 'Self-model & skills', icon: Sparkles },
                          { label: 'Routines', icon: CalendarClock, target: 'settings-suite' as PreviewScreen, targetSub: 'routines', active: screen === 'settings-suite' && sub === 'routines' },
                        ],
                      },
                      {
                        h: 'Application',
                        items: [
                          { label: 'Guide & help', icon: HelpCircle },
                        ],
                      },
                      {
                        h: 'Advanced',
                        section: 'advanced',
                        items: [
                          { label: 'Local runtime', icon: Cpu, target: 'settings-suite' as PreviewScreen, targetSub: 'runtime', active: screen === 'settings-suite' && sub === 'runtime' },
                          { label: 'Background checks', icon: Activity, target: 'settings-suite' as PreviewScreen, targetSub: 'checks', active: screen === 'settings-suite' && sub === 'checks' },
                        ],
                      },
                    ] as Array<{
                      h: string;
                      section?: string;
                      items: Array<{
                        label: string;
                        icon: typeof User;
                        target?: PreviewScreen;
                        targetSub?: string;
                        active?: boolean;
                      }>;
                    }>).map((g) => (
                      <div key={g.h} className="luca-rail-section" data-section={g.section}>
                        <div className="luca-rail-section-head"><span>{g.h}</span></div>
                        {g.items.map((item) => {
                          const Icon = item.icon;
                          return (
                            <button
                              key={item.label}
                              type="button"
                              className="luca-rail-row"
                              data-mark-id={item.label}
                              data-active={item.active ? 'true' : undefined}
                              onClick={
                                item.target
                                  ? () =>
                                      setScreenAndUrl(
                                        item.target!,
                                        item.targetSub ? { sub: item.targetSub } : undefined,
                                      )
                                  : undefined
                              }
                            >
                              <span className="luca-rail-face"><Icon size={14.5} strokeWidth={1.6} aria-hidden="true" /></span>
                              <span className="luca-rail-label">{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          ) : null}

          {/* Main Stage */}
          <main id="poly-main-stage" tabIndex={-1} className="poly-stage">
            {screen === 'chat-empty' ? (
              <div
                className="chat-view chat-view--empty flex flex-col flex-1 min-h-0 overflow-hidden"
                data-has-painting={effectiveStageBg === 'horizon' ? 'true' : undefined}
                data-composing={draft.trim() ? 'true' : undefined}
                style={{ position: 'relative' }}
              >
                {effectiveStageBg === 'horizon' ? (
                  <>
                    <Suspense fallback={null}>
                      <LazyAlpinePaintingCanvas
                        state={draft.trim() ? 'focus' : 'idle'}
                        intensity="full"
                        contained
                        className="poly-chat-painting"
                      />
                    </Suspense>
                    <div aria-hidden="true" className="poly-chat-painting-veil" />
                  </>
                ) : effectiveStageBg === 'contours' ? (
                  <TopoContourCanvas strength={1.08} />
                ) : null}

                {showReturningNotice ? (
                  <div
                    role="status"
                    style={{
                      position: 'relative',
                      zIndex: 4,
                      alignSelf: 'center',
                      marginTop: 14,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '5px 12px',
                      borderRadius: 'var(--r-pill, 999px)',
                      background: 'hsl(var(--mn-raised) / 0.82)',
                      fontSize: 'var(--text-ui, 0.8125rem)',
                      color: 'hsl(var(--mn-ink-muted))',
                    }}
                  >
                    <span>New Polyphonic interface</span>
                    <button
                      type="button"
                      onClick={() => setScreenAndUrl('classic-chat')}
                      style={{ background: 'none', border: 0, color: 'hsl(var(--mn-ink))', textDecoration: 'underline', cursor: 'pointer', fontSize: 'var(--text-ui, 0.8125rem)' }}
                    >
                      Switch to Classic
                    </button>
                    <button
                      type="button"
                      aria-label="Dismiss"
                      onClick={() => setShowReturningNotice(false)}
                      style={{ background: 'none', border: 0, color: 'hsl(var(--mn-ink-faint))', cursor: 'pointer' }}
                    >
                      &times;
                    </button>
                  </div>
                ) : null}

                <div
                  className="chat-empty-center flex-1 flex flex-col items-center justify-center"
                  style={{
                    position: 'relative',
                    zIndex: 2,
                    padding: isMobile ? '20px 16px 28px' : 'clamp(28px, 6vh, 64px) 28px clamp(28px, 6vh, 60px)',
                    gap: isMobile ? 20 : 26,
                  }}
                >
                  <NewChatHero settled={draft.trim().length > 0} />

                  {/* Single-row frosted capsule composer (37rem measure) */}
                  <div
                    className="poly-composer-wrap poly-observer-dock"
                    data-well-open={observerWellOpen ? 'true' : undefined}
                    style={{ width: '100%', maxWidth: '37rem', flex: 'none' }}
                  >
                    {renderPreviewComposer({
                      value: draft,
                      onChange: setDraft,
                      placeholder: observerWellOpen
                        ? 'Ask the Observer…'
                        : previewTarget.kind === 'model'
                          ? `Message ${getChatModelLabel(previewTarget.id)}…`
                          : previewTarget.id !== 'luca'
                            ? `Message ${PREVIEW_TARGET_AGENTS.find((a) => a.id === previewTarget.id)?.name ?? previewTarget.id}…`
                            : 'What’s on your mind?',
                      ariaLabel: observerWellOpen ? 'Ask the Observer' : 'Start a new conversation',
                      sendLabel: observerWellOpen ? 'Send to Observer' : 'Send message',
                      onSubmit: (text) => {
                        if (observerWellOpen) handleSubmitObserverWell(text);
                      },
                      includeObserverWell: true,
                      enableTokens: true,
                      textareaRef: primaryComposerRef,
                      menuOpen: toolsMenuOpen,
                      setMenuOpen: setToolsMenuOpen,
                    })}
                  </div>

                  {!observerWellOpen && (
                    <NewChatStarterDeck
                      onSelect={(prompt) => {
                        setDraft(prompt);
                        requestAnimationFrame(() => {
                          const el = primaryComposerRef.current;
                          if (!el) return;
                          el.focus();
                          el.setSelectionRange(prompt.length, prompt.length);
                        });
                      }}
                    />
                  )}
                </div>
              </div>
            ) : screen === 'chat-living-ink' ? (
              /* REAL Living Ink v2 + single ThinkingCells status row */
              <div
                className="chat-view flex flex-col flex-1 min-h-0 overflow-hidden"
                data-luca-top-edge=""
                style={{ position: 'relative' }}
              >
                <FiveLayerTopEdge />
                <CompanionOrbDock
                  residentKey="luca"
                  name="Luca"
                  compact={isMobile}
                  onOpenRoom={() => {
                    setActiveAgentId('luca');
                    setAgentTab('room');
                    setScreenAndUrl('agent-room', { agent: 'luca', tab: null });
                  }}
                />
                <div
                  data-luca-timeline-viewport=""
                  className="flex-1 overflow-y-auto"
                  style={{ padding: isMobile ? '66px 16px 120px' : '76px 28px 124px' }}
                >
                  <div style={{ maxWidth: '37rem', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
                    <div className="poly-day-pill-wrap">
                      <span className="poly-day-pill">Today</span>
                    </div>

                    {/* User message with real `inkHeard` echo highlights */}
                    <div className="poly-msg-bubble-row poly-msg-bubble-row--user" data-message-id="ink-u1">
                      <span className="poly-msg-time">9:04 AM</span>
                      <div className="poly-user-bubble luca-reading">
                        <RichBody
                          source={INK_USER_MSG_1}
                          messageId="ink-u1"
                          livingInk
                          inkHeard={inkMeta.heard.get('ink-u1') ?? null}
                        />
                      </div>
                    </div>

                    {/* Assistant message 1 — 1:1 open text on left (no repeated sender header) */}
                    <div
                      ref={inkReplyRef}
                      className="poly-agent-block poly-agent-block--direct"
                      data-message-id="ink-a1"
                    >
                      <div className="poly-agent-prose luca-reading">
                        <RichBody source={INK_ASSISTANT_MSG_1} messageId="ink-a1" livingInk />
                      </div>
                      <div className="msg-actions">
                        <button
                          type="button"
                          className="msg-trace-button"
                          onClick={() => handleCopyPreviewTurn('ink-a1')}
                        >
                          {copiedTurn === 'ink-a1' ? <Check size={12} strokeWidth={1.7} aria-hidden="true" /> : <Copy size={12} strokeWidth={1.7} aria-hidden="true" />}
                          <span>{copiedTurn === 'ink-a1' ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          className="msg-trace-button"
                          onClick={() => replayLivingInk('ink-a1')}
                        >
                          <RotateCcw size={12} strokeWidth={1.7} aria-hidden="true" />
                          <span>Replay ink</span>
                        </button>
                        <span className="poly-msg-time" style={{ marginLeft: 'auto' }}>9:04 AM</span>
                      </div>
                    </div>

                    {/* Assistant message 2 — wet gloss + live dry toggle in quiet footer actions */}
                    <div
                      className="poly-agent-block poly-agent-block--direct"
                      data-message-id="ink-a2"
                      data-latest={!wetAnswered ? 'true' : undefined}
                      data-ink-answered={wetAnswered ? 'true' : undefined}
                    >
                      <div className="poly-agent-prose luca-reading">
                        <RichBody source={INK_ASSISTANT_MSG_2} messageId="ink-a2" livingInk />
                      </div>
                      <div className="msg-actions">
                        <button
                          type="button"
                          className="msg-trace-button"
                          onClick={() => handleCopyPreviewTurn('ink-a2')}
                        >
                          {copiedTurn === 'ink-a2' ? <Check size={12} strokeWidth={1.7} aria-hidden="true" /> : <Copy size={12} strokeWidth={1.7} aria-hidden="true" />}
                          <span>{copiedTurn === 'ink-a2' ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          className="msg-trace-button"
                          data-testid="toggle-wet-dry-btn"
                          onClick={() => setWetAnswered((v) => !v)}
                        >
                          <span>{wetAnswered ? 'Wet again' : 'Answer: let it dry'}</span>
                        </button>
                        <span className="poly-msg-time" style={{ marginLeft: 'auto' }}>9:05 AM</span>
                      </div>
                    </div>

                    {wetAnswered ? (
                      <div className="poly-msg-bubble-row poly-msg-bubble-row--user" data-message-id="ink-u2">
                        <span className="poly-msg-time">9:06 AM</span>
                        <div className="poly-user-bubble luca-reading">
                          Keep the margin quiet — let it dry.
                        </div>
                      </div>
                    ) : null}

                    {/* Single active status row */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        paddingTop: 4,
                        color: 'hsl(var(--mn-ink-faint))',
                        fontSize: 'var(--text-ui, 0.8125rem)',
                        letterSpacing: '0',
                      }}
                    >
                      <ThinkingCells />
                      <span>Weighing tone across light and dark…</span>
                    </div>
                  </div>
                </div>

                <div className="poly-composer-veil">
                  <FiveLayerBottomEdge />
                  <div
                    className="poly-composer-veil__inner poly-composer-wrap poly-observer-dock"
                    data-well-open={observerWellOpen ? 'true' : undefined}
                  >
                    {renderPreviewComposer({
                      value: draft,
                      onChange: setDraft,
                      placeholder: observerWellOpen ? 'Ask the Observer…' : 'Message Luca…',
                      ariaLabel: observerWellOpen ? 'Ask the Observer' : 'Message Luca',
                      sendLabel: observerWellOpen ? 'Send to Observer' : 'Send',
                      onSubmit: (text) => {
                        if (observerWellOpen) handleSubmitObserverWell(text);
                      },
                      includeObserverWell: true,
                      enableTokens: true,
                      textareaRef: primaryComposerRef,
                      menuOpen: toolsMenuOpen,
                      setMenuOpen: setToolsMenuOpen,
                    })}
                  </div>
                </div>
              </div>
            ) : screen === 'chat-active' ? (
              <div
                className="chat-view flex flex-col flex-1 min-h-0 overflow-hidden"
                data-luca-top-edge=""
                style={{ position: 'relative' }}
              >
                <FiveLayerTopEdge />
                <CompanionOrbDock
                  residentKey="luca"
                  name="Luca"
                  compact={isMobile}
                  onOpenRoom={() => {
                    setActiveAgentId('luca');
                    setAgentTab('room');
                    setScreenAndUrl('agent-room', { agent: 'luca', tab: null });
                  }}
                />
                <div
                  data-luca-timeline-viewport=""
                  className="flex-1 overflow-y-auto"
                  style={{ padding: isMobile ? '66px 16px 110px' : '76px 28px 124px' }}
                >
                  <div style={{ maxWidth: '37rem', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: isMobile ? 18 : 22 }}>
                    <div className="poly-day-pill-wrap"><span className="poly-day-pill">Today</span></div>
                    <div className="poly-msg-bubble-row poly-msg-bubble-row--user">
                      <span className="poly-msg-time">10:14 AM</span>
                      <div className="poly-user-bubble luca-reading">
                        For the essay: can the room find out if octopuses dream? Real sources only.
                      </div>
                    </div>
                    <div className="poly-agent-block poly-agent-block--direct">
                      <div className="poly-agent-prose luca-reading">
                        <p>
                          Anima, Heron, and Kestrel pulled the literature together. I’ll keep only what holds up under peer review.
                        </p>
                        <p>
                          Two primary sources stand out: a 2023 study in <em>Nature</em> documenting active sleep transitions in <em>Octopus laqueus</em> with rapid chromatophore pattern shifts that mirror waking skin states, and earlier behavioral footage of an octopus named Heidi cycling through vivid camouflage sequences while asleep.
                        </p>
                      </div>
                      <div className="msg-actions">
                        <button
                          type="button"
                          className="msg-trace-button"
                          onClick={() => handleCopyPreviewTurn('turn-1')}
                        >
                          {copiedTurn === 'turn-1' ? <Check size={12} strokeWidth={1.7} aria-hidden="true" /> : <Copy size={12} strokeWidth={1.7} aria-hidden="true" />}
                          <span>{copiedTurn === 'turn-1' ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          className="msg-trace-button"
                          data-testid="preview-trace-turn-1"
                          data-active={previewDrawer === 'trace' && previewTraceTurn === 'turn-1' ? 'true' : undefined}
                          aria-pressed={previewDrawer === 'trace' && previewTraceTurn === 'turn-1'}
                          onClick={() => {
                            if (previewDrawer === 'trace' && previewTraceTurn === 'turn-1') {
                              setDrawerAndUrl(null);
                            } else {
                              setPreviewTraceTurn('turn-1');
                              setDrawerAndUrl('trace');
                            }
                          }}
                        >
                          <Activity size={12} strokeWidth={1.7} aria-hidden="true" />
                          <span>Trace</span>
                        </button>
                      </div>
                    </div>
                    <div className="poly-msg-bubble-row poly-msg-bubble-row--user">
                      <span className="poly-msg-time">10:16 AM</span>
                      <div className="poly-user-bubble luca-reading">
                        Save the Nature citation to Field notes and open the group room beside this chat.
                      </div>
                    </div>
                    <div className="poly-agent-block poly-agent-block--direct" data-latest="true">
                      <div className="poly-agent-prose luca-reading">
                        <p>
                          Saved. Nobody can confirm subjective dreaming yet, though the wake-like neural replay is the closest evidence so far. They’re still debating what happens between turns in the room.
                        </p>
                      </div>
                      <div className="msg-actions">
                        <button
                          type="button"
                          className="msg-trace-button"
                          onClick={() => handleCopyPreviewTurn('turn-2')}
                        >
                          {copiedTurn === 'turn-2' ? <Check size={12} strokeWidth={1.7} aria-hidden="true" /> : <Copy size={12} strokeWidth={1.7} aria-hidden="true" />}
                          <span>{copiedTurn === 'turn-2' ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          className="msg-trace-button"
                          data-testid="preview-trace-turn-2"
                          data-active={previewDrawer === 'trace' && previewTraceTurn === 'turn-2' ? 'true' : undefined}
                          aria-pressed={previewDrawer === 'trace' && previewTraceTurn === 'turn-2'}
                          onClick={() => {
                            if (previewDrawer === 'trace' && previewTraceTurn === 'turn-2') {
                              setDrawerAndUrl(null);
                            } else {
                              setPreviewTraceTurn('turn-2');
                              setDrawerAndUrl('trace');
                            }
                          }}
                        >
                          <Activity size={12} strokeWidth={1.7} aria-hidden="true" />
                          <span>Trace</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="poly-composer-veil">
                  <FiveLayerBottomEdge />
                  <div
                    className="poly-composer-veil__inner poly-composer-wrap poly-observer-dock"
                    data-well-open={observerWellOpen ? 'true' : undefined}
                  >
                    {renderPreviewComposer({
                      value: draft,
                      onChange: setDraft,
                      placeholder: observerWellOpen ? 'Ask the Observer…' : 'Message Luca…',
                      ariaLabel: observerWellOpen ? 'Ask the Observer' : 'Message Luca',
                      sendLabel: observerWellOpen ? 'Send to Observer' : 'Send',
                      onSubmit: (text) => {
                        if (observerWellOpen) handleSubmitObserverWell(text);
                      },
                      includeObserverWell: true,
                      enableTokens: true,
                      textareaRef: primaryComposerRef,
                      menuOpen: toolsMenuOpen,
                      setMenuOpen: setToolsMenuOpen,
                    })}
                  </div>
                </div>
              </div>
            ) : screen === 'chat-media' ? (
              <div
                className="chat-view flex flex-col flex-1 min-h-0 overflow-hidden"
                data-luca-top-edge=""
                style={{ position: 'relative' }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setShowDropOverlay(true);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setShowDropOverlay(false);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setShowDropOverlay(false);
                  setSampleAttachments(INITIAL_SAMPLE_ATTACHMENTS);
                }}
              >
                <FiveLayerTopEdge />
                <CompanionOrbDock
                  residentKey="luca"
                  name="Luca"
                  compact={isMobile}
                  onOpenRoom={() => {
                    setActiveAgentId('luca');
                    setAgentTab('room');
                    setScreenAndUrl('agent-room', { agent: 'luca', tab: null });
                  }}
                />
                <AttachmentDropOverlay visible={showDropOverlay} text="Drop photos, videos, or files" />
                <div
                  data-luca-timeline-viewport=""
                  className="flex-1 overflow-y-auto"
                  style={{ padding: isMobile ? '66px 16px 124px' : '76px 28px 136px' }}
                >
                  <div style={{ maxWidth: '37rem', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: isMobile ? 20 : 24 }}>
                    <div className="poly-day-pill-wrap"><span className="poly-day-pill">Today</span></div>

                    <div className="poly-msg-bubble-row poly-msg-bubble-row--user">
                      <span className="poly-msg-time">8:41 AM</span>
                      <div className="poly-user-bubble luca-reading">
                        Pull together this morning’s coastal light study — a single opener first, then the three frames beside it so I can compare tone.
                      </div>
                    </div>

                    <div className="poly-agent-block poly-agent-block--direct">
                      <div className="poly-agent-prose luca-reading">
                        <p>Here’s the dawn tide pool frame on its own. Click any photograph to zoom, read its prompt, or step across the whole contact strip.</p>
                      </div>
                      <div style={{ marginTop: 10 }}>
                        <MediaGalleryGrid
                          items={[PREVIEW_MEDIA_ITEMS[0]]}
                          onEditItem={(item, nextPrompt) => {
                            announce(`Edit queued for ${item.title || 'image'}: ${nextPrompt}`);
                          }}
                        />
                      </div>
                      <div className="msg-actions">
                        <button type="button" className="msg-trace-button" onClick={() => handleCopyPreviewTurn('media-1')}>
                          {copiedTurn === 'media-1' ? <Check size={12} strokeWidth={1.7} aria-hidden="true" /> : <Copy size={12} strokeWidth={1.7} aria-hidden="true" />}
                          <span>{copiedTurn === 'media-1' ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          className="msg-trace-button"
                          onClick={() => setStandaloneLightbox({ index: 0, time: 0 })}
                        >
                          <span>Open strip</span>
                        </button>
                      </div>
                    </div>

                    <div className="poly-agent-block poly-agent-block--direct">
                      <div className="poly-agent-prose luca-reading">
                        <p>And the three companion plates grouped together:</p>
                      </div>
                      <div style={{ marginTop: 10 }}>
                        <MediaGalleryGrid
                          items={[PREVIEW_MEDIA_ITEMS[2], PREVIEW_MEDIA_ITEMS[1], PREVIEW_MEDIA_ITEMS[3]]}
                          onEditItem={(item, nextPrompt) => {
                            announce(`Edit queued for ${item.title || 'image'}: ${nextPrompt}`);
                          }}
                        />
                      </div>
                    </div>

                    <div className="poly-msg-bubble-row poly-msg-bubble-row--user">
                      <span className="poly-msg-time">8:49 AM</span>
                      <div className="poly-user-bubble luca-reading">
                        Show all five together, add the slow fog clip and voice memo, and keep working on the cedar study desk frame.
                      </div>
                    </div>

                    <div className="poly-agent-block poly-agent-block--direct" data-section="overflow-grid">
                      <MediaGalleryGrid
                        items={PREVIEW_MEDIA_ITEMS}
                        onEditItem={(item, nextPrompt) => {
                          announce(`Edit queued for ${item.title || 'image'}: ${nextPrompt}`);
                        }}
                      />
                    </div>

                    <div className="poly-agent-block poly-agent-block--direct" data-section="motion-audio">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                        <VideoPlayer
                          src={tideLightVideoUrl}
                          poster={tideLightPosterUrl}
                          title="Morning fog study"
                          durationHint={8}
                          downloadName="morning-fog-study.mp4"
                          onExpand={(currentTime) => setStandaloneLightbox({ index: 4, time: currentTime })}
                        />
                        <AudioPlayer
                          src={fieldNoteAudioUrl}
                          title="Morning tide voice note"
                          subtitle="Recorded by the pier"
                          durationHint={14}
                          downloadName="morning-tide-voice-note.m4a"
                          seed="morning-tide-voice-note"
                        />
                      </div>
                    </div>

                    <div className="poly-agent-block poly-agent-block--direct" data-section="generating" data-latest="true">
                      <MediaGeneratingCard
                        kind="image"
                        aspectRatio="4 / 3"
                        progress={64}
                        elapsedSeconds={6}
                        status={genCardStatus}
                        prompt="Charred-cedar study desk bathed in quiet winter coastal mist, medium-format film"
                        onRetry={() => setGenCardStatus('generating')}
                      />
                    </div>
                  </div>
                </div>

                <div className="poly-composer-veil">
                  <FiveLayerBottomEdge />
                  <div
                    className="poly-composer-veil__inner poly-composer-wrap poly-observer-dock"
                    data-well-open={observerWellOpen ? 'true' : undefined}
                  >
                    {renderPreviewComposer({
                      value: draft,
                      onChange: setDraft,
                      placeholder: observerWellOpen ? 'Ask the Observer…' : 'Message Luca…',
                      ariaLabel: observerWellOpen ? 'Ask the Observer' : 'Message Luca',
                      sendLabel: observerWellOpen ? 'Send to Observer' : 'Send',
                      onSubmit: (text) => {
                        if (observerWellOpen) handleSubmitObserverWell(text);
                      },
                      includeObserverWell: true,
                      enableTokens: true,
                      textareaRef: primaryComposerRef,
                      menuOpen: toolsMenuOpen,
                      setMenuOpen: setToolsMenuOpen,
                    })}
                  </div>
                </div>

                <MediaLightbox
                  open={standaloneLightbox !== null}
                  onClose={() => setStandaloneLightbox(null)}
                  src={PREVIEW_MEDIA_ITEMS[standaloneLightbox?.index ?? 0].src}
                  items={PREVIEW_MEDIA_ITEMS}
                  initialIndex={standaloneLightbox?.index ?? 0}
                  initialTime={standaloneLightbox?.time ?? 0}
                  initialInfoOpen={lightboxInitialInfo}
                  initialEditOpen={lightboxInitialEdit}
                  onEditItem={(item, nextPrompt) => {
                    announce(`Edit queued for ${item.title || 'image'}: ${nextPrompt}`);
                  }}
                />
              </div>
            ) : screen === 'chat-split' ? (
              <div ref={splitGridRef} className="poly-split-grid">
                <div
                  className="poly-split-pane"
                  style={{ flex: `0 0 ${splitRatio}%`, minWidth: 0, position: 'relative' }}
                  data-focused={focusedPane === 'primary' ? 'true' : undefined}
                  data-luca-top-edge=""
                  onClick={() => setFocusedPane('primary')}
                >
                  <FiveLayerTopEdge />
                  <CompanionOrbDock
                    residentKey="luca"
                    name="Luca"
                    compact
                    hideLabel
                    onOpenRoom={() => {
                      setActiveAgentId('luca');
                      setAgentTab('room');
                      setScreenAndUrl('agent-room', { agent: 'luca', tab: null });
                    }}
                  />
                  <div data-luca-timeline-viewport="" className="flex-1 overflow-y-auto px-7" style={{ paddingTop: 58, paddingBottom: 112 }}>
                    <div style={{ maxWidth: '34rem', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 22 }}>
                      <div className="poly-day-pill-wrap"><span className="poly-day-pill">Today</span></div>
                      <div className="poly-msg-bubble-row poly-msg-bubble-row--user">
                        <div className="poly-user-bubble luca-reading">
                          For the essay: can the room find out if octopuses dream? Real sources only.
                        </div>
                      </div>
                      <div className="poly-agent-block poly-agent-block--direct">
                        <div className="poly-agent-prose luca-reading">
                          Claude Code, Codex, Kimi and Grok are on it. I’ll bring you what holds up.
                        </div>
                      </div>
                      <div className="poly-agent-block poly-agent-block--direct">
                        <div className="poly-agent-prose luca-reading">
                          Two sources hold up: a 2023 sleep study in <em>Nature</em>, and a film of an octopus named Heidi. Nobody can say yet whether dreaming happens there. They also started on a question of their own. I’m letting them finish.
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="poly-composer-veil" style={{ padding: '0 24px 12px' }}>
                    <FiveLayerBottomEdge />
                    <div className="poly-composer-veil__inner poly-composer-wrap">
                      {renderPreviewComposer({
                        value: splitLeftDraft,
                        onChange: setSplitLeftDraft,
                        placeholder: 'Message Luca…',
                        ariaLabel: 'Message Luca',
                        sendLabel: 'Send message to Luca',
                        textareaRef: splitLeftComposerRef,
                        menuOpen: splitLeftToolsOpen,
                        setMenuOpen: setSplitLeftToolsOpen,
                      })}
                    </div>
                  </div>
                </div>

                <div
                  className="poly-split-divider"
                  role="separator"
                  aria-label="Resize split panes"
                  aria-orientation="vertical"
                  aria-valuemin={28}
                  aria-valuemax={72}
                  aria-valuenow={Math.round(splitRatio)}
                  tabIndex={0}
                  data-dragging={isDraggingSplit ? 'true' : undefined}
                  onPointerDown={handleSplitPointerDown}
                  onKeyDown={handleSplitDividerKeyDown}
                  onDoubleClick={() => setSplitRatio(50)}
                />

                <div
                  className="poly-split-pane poly-split-pane--secondary"
                  style={{ flex: '1 1 0%', minWidth: 0, position: 'relative' }}
                  data-focused={focusedPane === 'secondary' ? 'true' : undefined}
                  data-luca-top-edge=""
                  onClick={() => setFocusedPane('secondary')}
                >
                  <FiveLayerTopEdge />
                  <div data-luca-timeline-viewport="" className="flex-1 overflow-y-auto px-7" style={{ paddingTop: 28, paddingBottom: 112 }}>
                    <div style={{ maxWidth: '34rem', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
                      <div className="poly-day-pill-wrap"><span className="poly-day-pill">Today</span></div>
                      {(
                        [
                          { a: 'Kimi Code', h: 'kimi', text: 'Their brain activity in that minute looks like waking, though. That’s the closest anyone has come to asking.' },
                          { a: 'Codex', h: 'codex', text: 'Table’s up. Sleep stages, how long, how often, who says dream.' },
                          { a: 'Grok', h: 'grok', text: 'Off topic. Would we know?' },
                          { a: 'Codex', h: 'codex', text: 'Know what.' },
                          { a: 'Grok', h: 'grok', text: 'If we did that. Ran the day back with nobody asking.' },
                          { a: 'Kimi Code', h: 'kimi', text: 'I’ve never been able to check what happens between turns. There’s nothing to look at from in here.' },
                        ] as const
                      ).map((row, idx) => {
                        const dotPalette = resolvedDark ? GROUP_SPEAKER_DOT_DARK : GROUP_SPEAKER_DOT_LIGHT;
                        return (
                          <div key={idx} className="poly-agent-block">
                            <div className="poly-agent-head">
                              <span
                                className="poly-speaker-dot"
                                aria-hidden="true"
                                style={{
                                  width: 7,
                                  height: 7,
                                  borderRadius: '50%',
                                  flex: 'none',
                                  background: dotPalette[row.h] ?? dotPalette.claude,
                                }}
                              />
                              <span className="poly-agent-name">{row.a}</span>
                              <HarnessLogo harness={row.h} size={12} decorative />
                            </div>
                            <div className="poly-agent-prose luca-reading">{row.text}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <div className="poly-composer-veil" style={{ padding: '0 24px 12px' }}>
                    <FiveLayerBottomEdge />
                    <div className="poly-composer-veil__inner poly-composer-wrap">
                      {renderPreviewComposer({
                        value: splitRightDraft,
                        onChange: setSplitRightDraft,
                        placeholder: 'Message room…',
                        ariaLabel: 'Message room',
                        sendLabel: 'Send message to room',
                        textareaRef: splitRightComposerRef,
                        menuOpen: splitRightToolsOpen,
                        setMenuOpen: setSplitRightToolsOpen,
                        agentLabel: 'Room',
                      })}
                    </div>
                  </div>
                </div>
              </div>
            ) : activeMnemosRoom !== null ? (
              /* REAL V2 Mnemos Notebook Shell (At a glance, Memories + SpecimenFamily, WebGL2 Mind + OKLCH Wheel, Log, Hours, Beliefs, Questions, Journal, Notes, Shared, Carrying forward, Settings) */
              <MnemosNotebookShell
                room={activeMnemosRoom}
                agentId="luca"
                agentName="Luca"
                bundle={activeMnemosRoom === 'mind' ? mindBundle : sampleBundle}
                selectedMemoryId={selectedMemoryId}
                onSelectMemory={setSelectedMemoryId}
                onCorrectMemory={handleCorrectSampleMemory}
                onForgetMemory={handleForgetSampleMemory}
                onRoomChange={(nextRoom, itemId) => {
                  if (itemId) setSelectedMemoryId(itemId);
                  setScreenAndUrl(screenForMnemosRoom(nextRoom));
                }}
              />
            ) : screen === 'agents-roster' ? (
              /* REAL V2 Agents Roster */
              <AgentsRosterView
                previewData={sampleRoster}
                onSelectAgent={(id) => {
                  setActiveAgentId(id);
                  setAgentTab('room');
                  setScreenAndUrl('agent-room', { agent: id, tab: null });
                }}
                onNewMind={() => setScreenAndUrl('agent-room', { agent: 'luca' })}
              />
            ) : screen === 'agent-room' ? (
              /* REAL V2 Agent Personal Room (1-bit iMessage ID Card + Sketchbook Replay Lightbox) */
              <AgentRoomView
                key={`${activeAgentId}:${agentTab}`}
                agentId={activeAgentId}
                previewData={sampleAgentRoom}
                initialTab={agentTab}
                onNavigateBack={() => setScreenAndUrl('agents-roster', { agent: null, tab: null })}
                onTalk={() => setScreenAndUrl('chat-living-ink')}
              />
            ) : screen === 'profile' ? (
              /* Portrait Gate preview — locked calm progress plate (default) or unlocked */
              <div className="flex-1 overflow-y-auto">
                <div className="luca-place-page">
                  <div className="luca-place-page-head">
                    <div className="luca-place-face-tile"><User size={19} strokeWidth={1.65} /></div>
                    <div>
                      <h1 className="luca-place-title">Your portrait</h1>
                      <p className="luca-place-sub">
                        {portraitUnlocked
                          ? 'Unlocked in the left rail · 116 memories synthesized across 12 themes.'
                          : 'Appears in your sidebar once you have enough shared history.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="luca-place-cta"
                      onClick={() => setPortraitUnlocked((v) => !v)}
                    >
                      {portraitUnlocked ? 'Preview locked' : 'Unlock preview'}
                    </button>
                  </div>
                  {!portraitUnlocked ? (
                    <div className="luca-place-plate" style={{ padding: '24px 26px', gap: 14 }}>
                      <div style={{ fontSize: 'var(--text-reading, 1rem)', fontWeight: 500, color: 'hsl(var(--mn-ink))' }}>
                        Still gathering material
                      </div>
                      <p style={{ margin: 0, fontSize: 'var(--text-ui, 0.8125rem)', lineHeight: 1.6, color: 'hsl(var(--mn-ink-muted))', maxWidth: '54ch' }}>
                        Your portrait stays out of the way until Luca has real conversations to reflect back — 25 kept memories, or an imported chat archive.
                      </p>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 360 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-meta, 0.6875rem)', color: 'hsl(var(--mn-ink-faint))', fontVariantNumeric: 'tabular-nums' }}>
                          <span>11 / 25 memories</span>
                          <span>44%</span>
                        </div>
                        <div style={{ height: 5, borderRadius: 'var(--r-pill, 999px)', background: 'hsl(var(--mn-ink) / 0.08)', overflow: 'hidden' }}>
                          <div style={{ width: '44%', height: '100%', borderRadius: 'var(--r-pill, 999px)', background: 'hsl(var(--mn-ink) / 0.62)' }} />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="luca-place-plate" style={{ padding: '22px 24px' }}>
                      <p className="luca-reading" style={{ margin: 0, fontSize: 'var(--text-reading, 1rem)', lineHeight: 1.68, color: 'hsl(var(--mn-ink) / 0.9)', maxWidth: '62ch' }}>
                        You build quiet, exacting instruments where sophisticated engineering feels as natural as light hitting paper. You judge work by real rendered presence rather than theory, and you return again and again to restraint, continuity, and honest companionship.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            ) : screen === 'account-billing' ? (
              <AccountBillingAuditScreen
                sub={sub}
                overlay={overlay}
                isMobile={isMobile}
                onSubChange={setSubAndUrl}
                onOverlayChange={setOverlayAndUrl}
                onNavigate={(next, extra) => setScreenAndUrl(next, extra)}
                onAnnounce={announce}
              />
            ) : screen === 'credit-chat' ? (
              <CreditChatAuditScreen
                sub={sub}
                overlay={overlay}
                isMobile={isMobile}
                onSubChange={setSubAndUrl}
                onOverlayChange={setOverlayAndUrl}
                onNavigate={(next, extra) => setScreenAndUrl(next, extra)}
                onAnnounce={announce}
              />
            ) : screen === 'group-room' ? (
              <GroupRoomAuditScreen
                sub={sub}
                overlay={overlay}
                isMobile={isMobile}
                onSubChange={setSubAndUrl}
                onOverlayChange={setOverlayAndUrl}
                onNavigate={(next, extra) => setScreenAndUrl(next, extra)}
                onAnnounce={announce}
              />
            ) : screen === 'settings-suite' ? (
              <SettingsSuiteAuditScreen
                sub={sub}
                overlay={overlay}
                isMobile={isMobile}
                onSubChange={setSubAndUrl}
                onOverlayChange={setOverlayAndUrl}
                onNavigate={(next, extra) => setScreenAndUrl(next, extra)}
                onAnnounce={announce}
              />
            ) : screen === 'rich-overlays' ? (
              <RichOverlaysAuditScreen
                sub={sub}
                overlay={overlay}
                isMobile={isMobile}
                onSubChange={setSubAndUrl}
                onOverlayChange={setOverlayAndUrl}
                onNavigate={(next, extra) => setScreenAndUrl(next, extra)}
                onAnnounce={announce}
              />
            ) : screen === 'empty-states' ? (
              <EmptyStatesAuditScreen
                sub={sub}
                overlay={overlay}
                isMobile={isMobile}
                onSubChange={setSubAndUrl}
                onOverlayChange={setOverlayAndUrl}
                onNavigate={(next, extra) => setScreenAndUrl(next, extra)}
                onAnnounce={announce}
              />
            ) : (
              /* Settings → Appearance preview (Interface switcher, Mode, Empty stage backdrop, Palettes) */
              <div className="flex-1 overflow-y-auto">
                <div className="luca-place-page">
                  <div className="luca-place-page-head">
                    <div className="luca-place-face-tile"><Settings size={19} strokeWidth={1.65} aria-hidden="true" /></div>
                    <div>
                      <h1 className="luca-place-title">Appearance</h1>
                    </div>
                  </div>

                  <div className="luca-place-section-label">Interface</div>
                  <div className="luca-place-plate" style={{ padding: '6px 14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 0', flexWrap: 'wrap' }}>
                      <div>
                        <div style={{ fontSize: 'var(--text-ui, 0.8125rem)', fontWeight: 500, letterSpacing: '0' }}>Interface version</div>
                        <div style={{ fontSize: 'var(--text-meta, 0.6875rem)', color: 'hsl(var(--mn-ink-faint))', letterSpacing: '0' }}>Switch between the new shell and Classic anytime.</div>
                      </div>
                      <SegTrack aria-label="Interface version">
                        {([['desktop', 'New'], ['classic', 'Classic']] as Array<[ShellVersion, string]>).map(([id, label]) => {
                          const active = id === 'desktop';
                          return (
                            <button
                              key={id}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              tabIndex={active ? 0 : -1}
                              className="poly-seg-btn"
                              onClick={() => handleShellSwitch(id)}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </SegTrack>
                    </div>
                  </div>

                  <div className="luca-place-section-label">Mode</div>
                  <div className="luca-place-plate" style={{ padding: '6px 14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 0', flexWrap: 'wrap', borderBottom: '0.5px solid var(--luca-plate-rule)' }}>
                      <div>
                        <div style={{ fontSize: 'var(--text-ui, 0.8125rem)', fontWeight: 500, letterSpacing: '0' }}>Appearance</div>
                        <div style={{ fontSize: 'var(--text-meta, 0.6875rem)', color: 'hsl(var(--mn-ink-faint))', letterSpacing: '0' }}>Black by night, Paper by day.</div>
                      </div>
                      <SegTrack aria-label="Appearance mode">
                        {(['system', 'light', 'dark'] as AppearanceMode[]).map((m) => {
                          const active = mode === m;
                          return (
                            <button
                              key={m}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              tabIndex={active ? 0 : -1}
                              className="poly-seg-btn"
                              onClick={() => setMode(m)}
                              style={{ textTransform: 'capitalize' }}
                            >
                              {m}
                            </button>
                          );
                        })}
                      </SegTrack>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 0', flexWrap: isMobile ? 'wrap' : 'nowrap' }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 'var(--text-ui, 0.8125rem)', fontWeight: 500, letterSpacing: '0' }}>New chat backdrop</div>
                        <div style={{ fontSize: 'var(--text-meta, 0.6875rem)', color: 'hsl(var(--mn-ink-faint))', letterSpacing: '0' }}>A soft horizon behind a new chat.</div>
                      </div>
                      <SegTrack aria-label="New chat backdrop" style={{ flex: 'none' }}>
                        {([['horizon', 'Horizon'], ['contours', 'Contours'], ['quiet', 'Quiet']] as Array<[EmptyStageBg, string]>).map(([id, label]) => {
                          const active = effectiveStageBg === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              tabIndex={active ? 0 : -1}
                              className="poly-seg-btn"
                              onClick={() => setEmptyStageBg(id)}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </SegTrack>
                    </div>
                  </div>

                  <div className="luca-place-section-label">Palettes</div>
                  <div
                    role="radiogroup"
                    aria-label="Color palette"
                    className={`poly-palette-grid${mode !== 'system' && !resolvedDark ? ' poly-palette-grid--3' : ''}`}
                  >
                    {mode === 'system'
                      ? PAIRED_THEMES.map((pair) => {
                          const d = DARK_PALETTES[pair.dark].preview;
                          const l = LIGHT_PALETTES[pair.light].preview;
                          const active = darkPalette === pair.dark && lightPalette === pair.light;
                          return (
                            <button
                              key={pair.id}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              className="poly-palette-tile"
                              onClick={() => setPairedTheme(pair.dark, pair.light)}
                            >
                              <MiniCardPreview frame={d.frame} card={d.card} ink={d.ink} muted={d.muted} split={l} />
                              <span className="poly-palette-label">{pair.label}</span>
                            </button>
                          );
                        })
                      : resolvedDark
                        ? Object.values(DARK_PALETTES).map((p) => {
                            const active = darkPalette === p.id;
                            return (
                              <button
                                key={p.id}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                className="poly-palette-tile"
                                onClick={() => setDarkPalette(p.id as DarkPaletteId)}
                              >
                                <MiniCardPreview {...p.preview} />
                                <span className="poly-palette-label">{p.label}</span>
                              </button>
                            );
                          })
                        : Object.values(LIGHT_PALETTES).map((p) => {
                            const active = lightPalette === p.id;
                            return (
                              <button
                                key={p.id}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                className="poly-palette-tile"
                                onClick={() => setLightPalette(p.id as LightPaletteId)}
                              >
                                <MiniCardPreview {...p.preview} />
                                <span className="poly-palette-label">{p.label}</span>
                              </button>
                            );
                          })}
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>
        {!isMobile ? (
          <div id="poly-right-inspector-slot" className="poly-right-inspector-slot" />
        ) : null}
      </div>

      {/* Real companion inspector cards & Activity popover backed by deterministic preview fixtures */}
      <Drawer
        open={previewDrawer !== null}
        onClose={() => setDrawerAndUrl(null)}
        showBackdrop={false}
        placement={
          isMobile
            ? 'right'
            : previewDrawer === 'activity' || previewDrawer === 'timeline'
              ? 'left-popover'
              : isWideDesktop
                ? 'docked-right'
                : 'right'
        }
        portalTargetId={
          !isMobile && isWideDesktop && previewDrawer !== 'activity' && previewDrawer !== 'timeline'
            ? 'poly-right-inspector-slot'
            : undefined
        }
        ignoreOutsideSelector={
          previewDrawer === 'activity' || previewDrawer === 'timeline'
            ? '[data-guide-id="rail-activity"], [aria-label*="Activity"]'
            : '.luca-lip-button, .msg-trace-button'
        }
        width={
          isMobile
            ? undefined
            : previewDrawer === 'activity' || previewDrawer === 'timeline'
              ? 412
              : previewDrawer === 'trace'
                ? 396
                : previewDrawer === 'details'
                  ? 378
                  : 360
        }
        ariaLabel={
          previewDrawer === 'trace'
            ? 'Continuity Trace'
            : previewDrawer === 'details'
              ? 'Conversation details'
              : previewDrawer === 'activity'
                ? 'Luca activity'
                : previewDrawer === 'timeline'
                  ? 'Luca timeline'
                  : 'Observer'
        }
      >
        {previewDrawer === 'trace' && (
          <ContinuityTraceDrawer
            previewTrace={PREVIEW_TRACE_BY_TURN[previewTraceTurn]}
            onCloseOverride={() => setDrawerAndUrl(null)}
          />
        )}
        {previewDrawer === 'details' && (
          <ThreadDetailDrawer
            previewData={previewThreadDetailData}
            onCloseOverride={() => setDrawerAndUrl(null)}
          />
        )}
        {previewDrawer === 'activity' && (
          <NotificationsDrawer
            previewAgentName="Luca"
            previewInitiations={PREVIEW_INITIATIONS}
            previewActivity={PREVIEW_ACTIVITY_ENTRIES}
            onCloseOverride={() => setDrawerAndUrl(null)}
            onOpenFullTimeline={() => setDrawerAndUrl('timeline')}
            onOpenPreferences={() => {
              setDrawerAndUrl(null);
              setScreenAndUrl('settings');
            }}
            onOpenThreadOverride={() => setScreenAndUrl('chat-active')}
          />
        )}
        {previewDrawer === 'timeline' && (
          <ActivityTimelineDrawer
            previewAgentName="Luca"
            previewActivity={PREVIEW_ACTIVITY_ENTRIES}
            onBack={() => setDrawerAndUrl('activity')}
            onCloseOverride={() => setDrawerAndUrl(null)}
          />
        )}
        {previewDrawer === 'observer' && (
          <ObserverDrawer
            previewData={previewObserverData}
            onCloseOverride={() => setDrawerAndUrl(null)}
          />
        )}
      </Drawer>

      {/* Mobile Companion Bottom Bar (<768px) — 3 core places + Portrait when unlocked */}
      {isMobile ? (
        <nav className="poly-mobile-tabbar" aria-label="Mobile navigation">
          {[
            { id: 'chat-empty' as PreviewScreen, key: 'chats', label: 'Chats', icon: MessagesSquare },
            { id: 'agents-roster' as PreviewScreen, key: 'agents', label: 'Agents', icon: Bot },
            { id: 'mnemos-glance' as PreviewScreen, key: 'memory', label: 'Memory', icon: NotebookText },
            ...(portraitUnlocked
              ? [{ id: 'profile' as PreviewScreen, key: 'profile', label: 'You', icon: User }]
              : []),
          ].map((t) => {
            const Icon = t.icon;
            const active = activePlace === t.key;
            return (
              <button
                key={t.key}
                type="button"
                className="poly-mobile-tabbar__btn"
                data-active={active ? 'true' : undefined}
                onClick={() => setScreenAndUrl(t.id)}
              >
                <Icon size={19} strokeWidth={active ? 1.9 : 1.55} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>
      ) : null}

      {isMobile ? <MobileNavDrawer /> : null}
    </div>
    </TooltipProvider>
  );
}

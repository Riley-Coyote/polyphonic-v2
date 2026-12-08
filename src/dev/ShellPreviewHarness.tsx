import '@/styles/shell-frame.css';
import '@/styles/shell-chat.css';
import '@/styles/shell-places.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  ArrowUp,
  Bot,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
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
  NotebookText,
  Palette,
  PanelLeft,
  PanelRight,
  Plus,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
  User,
  Volume2,
} from 'lucide-react';
import {
  DARK_PALETTES,
  GLASS_BACKDROPS,
  LIGHT_PALETTES,
  PAIRED_THEMES,
  useThemeStore,
  type AppearanceMode,
  type DarkPaletteId,
  type EmptyCenterpiece,
  type EmptyStageBg,
  type FrameMaterial,
  type LightPaletteId,
} from '@/stores/themeStore';
import { useShellVersionStore, type ShellVersion } from '@/stores/shellVersionStore';
import { ShellBackdrop } from '@/components/shell/ShellBackdrop';
import { ShellMarksLayer } from '@/components/shell/ShellMarks';
import { AgentFace } from '@/components/shell/AgentFace';
import { AgentDendrite } from '@/components/shell/AgentDendrite';
import { HarnessLogo } from '@/components/shell/HarnessLogo';
import { MemoryRail } from '@/components/shell/rails/MemoryRail';
import { PROFILE_TABS } from '@/components/shell/rails/ProfileRail';
import { MiniCardPreview } from '@/pages/settings/AppearanceSettings';
import { TuringStageCanvas } from '@/components/chat/TuringStageCanvas';
import { TopoContourCanvas } from '@/components/chat/TopoContourCanvas';
import ExpressiveField from '@/components/ExpressiveField';
import RichBody from '@/components/rich/RichBody';
import EffortControl from '@/components/composer/EffortControl';
import { ThinkingCells } from '@/components/messages/ThinkingCells';
import { SandpileActivityIndicator } from '@/components/ui/SandpileActivityIndicator';
import {
  MnemosNotebookShell,
  type MnemosShellRoom,
} from '@/components/memory/notebook/MnemosNotebookShell';
import AgentsRosterView from '@/pages/AgentsRosterView';
import AgentRoomView, { type AgentRoomTab } from '@/pages/AgentRoomView';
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

type PreviewScreen =
  | 'chat-empty'
  | 'chat-living-ink'
  | 'chat-active'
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
  | 'classic-chat';

type PlaceKey = 'chats' | 'agents' | 'memory' | 'profile' | 'settings';

const SCREEN_ALIASES: Record<string, PreviewScreen> = {
  'memory-overview': 'mnemos-glance',
  'memory-graph': 'mnemos-mind',
  'journal': 'mnemos-journal',
  'agents': 'agents-roster',
  'chat': 'chat-empty',
  'living-ink': 'chat-living-ink',
};

const VALID_SCREENS: readonly PreviewScreen[] = [
  'chat-empty',
  'chat-living-ink',
  'chat-active',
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

function placeOf(screen: PreviewScreen): PlaceKey {
  if (
    screen === 'chat-empty' ||
    screen === 'chat-living-ink' ||
    screen === 'chat-active' ||
    screen === 'chat-split' ||
    screen === 'classic-chat'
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
  const valid: readonly AgentRoomTab[] = ['room', 'sketchbook', 'builds', 'writing', 'memory', 'configure'];
  return raw && (valid as readonly string[]).includes(raw) ? (raw as AgentRoomTab) : 'room';
}

function applyInitialUrlTheme() {
  if (typeof window === 'undefined') return;
  const q = new URLSearchParams(window.location.search);
  const store = useThemeStore.getState();
  const mode = q.get('mode');
  if (mode === 'dark' || mode === 'light' || mode === 'system') store.setMode(mode);
  const frame = q.get('frame');
  if (frame === 'solid' || frame === 'glass') store.setFrame(frame);
  const backdrop = q.get('backdrop');
  if (backdrop === 'dusk' || backdrop === 'ocean' || backdrop === 'orbital' || backdrop === 'mist') {
    store.setBackdrop(backdrop);
  }
  const center = q.get('center');
  if (center === 'orb' || center === 'eyes') store.setEmptyCenterpiece(center);
  const bg = q.get('bg');
  if (bg === 'liquid' || bg === 'contours' || bg === 'quiet') store.setEmptyStageBg(bg);
}

applyInitialUrlTheme();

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
  const [railOpen, setRailOpen] = useState(() => initialParams.get('rail') !== 'closed');
  const [draft, setDraft] = useState('');
  const [projectOpen, setProjectOpen] = useState(true);
  const [animaOpen, setAnimaOpen] = useState(true);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [portraitUnlocked, setPortraitUnlocked] = useState(
    () => initialParams.get('portrait') === 'unlocked',
  );
  const [effort, setEffort] = useState<ReasoningEffort>('high');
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

  const inkReplyRef = useRef<HTMLDivElement | null>(null);

  const mode = useThemeStore((s) => s.mode);
  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const frame = useThemeStore((s) => s.frame);
  const backdrop = useThemeStore((s) => s.backdrop);
  const darkPalette = useThemeStore((s) => s.darkPalette);
  const lightPalette = useThemeStore((s) => s.lightPalette);
  const emptyCenterpiece = useThemeStore((s) => s.emptyCenterpiece);
  const emptyStageBg = useThemeStore((s) => s.emptyStageBg);
  const setMode = useThemeStore((s) => s.setMode);
  const setFrame = useThemeStore((s) => s.setFrame);
  const setBackdrop = useThemeStore((s) => s.setBackdrop);
  const setDarkPalette = useThemeStore((s) => s.setDarkPalette);
  const setLightPalette = useThemeStore((s) => s.setLightPalette);
  const setPairedTheme = useThemeStore((s) => s.setPairedTheme);
  const setEmptyCenterpiece = useThemeStore((s) => s.setEmptyCenterpiece);
  const setEmptyStageBg = useThemeStore((s) => s.setEmptyStageBg);
  const toggleAppearance = useThemeStore((s) => s.toggleAppearance);

  // Sync root shell attribute so `classic-chat` strips `data-luca-shell` cleanly
  // (verifying zero desktop CSS bleed) while all other screens enable it.
  useEffect(() => {
    const isClassic = screen === 'classic-chat';
    const root = document.documentElement;
    useShellVersionStore.setState({ version: isClassic ? 'classic' : 'desktop' });
    if (isClassic) {
      root.setAttribute('data-shell', 'classic');
      root.removeAttribute('data-luca-shell');
      root.removeAttribute('data-luca-theme');
      root.removeAttribute('data-luca-frame-glass');
      root.removeAttribute('data-luca-backdrop');
      root.classList.add('dark');
    } else {
      root.setAttribute('data-shell', 'desktop');
      root.setAttribute('data-luca-shell', '');
      useThemeStore.getState().applyCurrentToDom();
    }
    return () => {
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
      'Keeping one calm room per mind makes its drawings feel gathered, not filed.',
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
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('screen', next);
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

  const handleShellSwitch = useCallback(
    (next: ShellVersion) => {
      if (next === 'classic') setScreenAndUrl('classic-chat');
      else setScreenAndUrl('chat-empty');
    },
    [setScreenAndUrl],
  );

  const activePlace = placeOf(screen);
  const activeMnemosRoom = mnemosRoomOf(screen);
  const markMaterial = frame === 'glass' ? 'card' : 'plate';
  const cardLeft = 44 + (railOpen ? 220 : 0);

  const lipMeta = useMemo<{ parent?: string; title: string; picker?: boolean; split?: boolean }>(() => {
    switch (screen) {
      case 'chat-empty': return { title: 'Luca', picker: true };
      case 'chat-living-ink': return { parent: 'Luca', title: 'Living ink study' };
      case 'chat-active': return { parent: 'Luca', title: 'Field notes — week 49' };
      case 'chat-split':
        return focusedPane === 'secondary'
          ? { title: 'do octopuses dream?', split: true }
          : { title: 'Luca', split: true };
      case 'mnemos-glance': return { parent: 'Luca', title: 'At a glance' };
      case 'mnemos-memories': return { parent: 'Luca', title: 'Memories' };
      case 'mnemos-mind': return { parent: 'Luca', title: 'The mind' };
      case 'mnemos-log': return { parent: 'Luca', title: 'Log' };
      case 'mnemos-hours': return { parent: 'Luca', title: 'Hours' };
      case 'mnemos-beliefs': return { parent: 'Luca', title: 'Beliefs' };
      case 'mnemos-questions': return { parent: 'Luca', title: 'Questions' };
      case 'mnemos-journal': return { parent: 'Luca', title: 'Journal' };
      case 'mnemos-notes': return { parent: 'Luca', title: 'Notes' };
      case 'mnemos-shared': return { parent: 'Luca', title: 'Shared' };
      case 'mnemos-carrying': return { parent: 'Luca', title: 'Carrying forward' };
      case 'mnemos-settings': return { parent: 'Luca', title: 'Settings' };
      case 'agents-roster': return { title: 'Agents' };
      case 'agent-room': return { parent: 'Agents', title: sampleAgentRoom.name };
      case 'profile': return { parent: 'You', title: 'Portrait' };
      case 'settings': return { parent: 'Settings', title: 'Appearance' };
      case 'classic-chat': return { title: 'Classic' };
    }
  }, [screen, focusedPane, sampleAgentRoom.name]);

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

  return (
    <div
      className="poly-shell app-shell"
      data-desktop-shell="true"
      data-rail-open={railOpen ? 'true' : 'false'}
      data-mobile={isMobile ? 'true' : undefined}
    >
      {!isMobile ? <ShellBackdrop /> : null}
      {!isMobile ? (
        <div className="poly-shell-shadows" aria-hidden="true">
          <div className="poly-shell-shadow-main" />
        </div>
      ) : null}

      {/* Top Lip (36px, optical axis y = 22px) on desktop, compact companion header on phone */}
      {!isMobile ? (
        <header className="luca-lip" data-lights="none" data-rail-open={railOpen ? 'true' : 'false'}>
          <button
            type="button"
            className="luca-lip-button luca-lip-toggle"
            aria-label={railOpen ? 'Hide sidebar' : 'Show sidebar'}
            aria-pressed={railOpen}
            onClick={() => setRailOpen((v) => !v)}
          >
            <PanelLeft />
          </button>

          <div
            className="luca-lip-card"
            style={{
              ['--card-left' as string]: `${cardLeft}px`,
              ['--card-right' as string]: '6px',
            }}
          >
            <div className="luca-lip-history">
              <button type="button" className="luca-lip-button" aria-label="Go back" disabled>
                <ChevronLeft />
              </button>
              <button type="button" className="luca-lip-button" aria-label="Go forward" disabled>
                <ChevronRight />
              </button>
            </div>

            <div
              className="luca-lip-pane-span"
              style={
                screen === 'chat-split'
                  ? focusedPane === 'secondary'
                    ? { left: '50%', width: '50%' }
                    : { left: '0%', width: '50%' }
                  : undefined
              }
            >
              <div className="luca-lip-name">
                {lipMeta.parent ? (
                  <>
                    <span className="luca-lip-name__parent">{lipMeta.parent}</span>
                    <span className="luca-lip-name__sep">/</span>
                  </>
                ) : null}
                <span className="luca-lip-name__text">{lipMeta.title}</span>
                {lipMeta.picker ? (
                  <ChevronDown size={13} style={{ marginLeft: 4, opacity: 0.65 }} />
                ) : null}
              </div>

              <div className="luca-lip-actions">
                {activePlace === 'chats' ? (
                  <>
                    <button
                      type="button"
                      className="luca-lip-button"
                      data-active={screen === 'chat-split' ? 'true' : undefined}
                      aria-label="Toggle split view"
                      title="Split view"
                      onClick={() =>
                        setScreenAndUrl(screen === 'chat-split' ? 'chat-living-ink' : 'chat-split')
                      }
                    >
                      <Columns2 />
                    </button>
                    {screen === 'chat-split' ? (
                      <button
                        type="button"
                        className="luca-lip-button"
                        aria-label="Swap split focus"
                        title="Focus other pane"
                        onClick={() =>
                          setFocusedPane((p) => (p === 'primary' ? 'secondary' : 'primary'))
                        }
                      >
                        <ArrowLeftRight />
                      </button>
                    ) : null}
                    <button type="button" className="luca-lip-button" aria-label="Observer" title="Observer">
                      <Eye />
                    </button>
                    <button type="button" className="luca-lip-button" aria-label="Details" title="Details">
                      <PanelRight />
                    </button>
                  </>
                ) : null}
                {screen !== 'chat-split' ? (
                  <>
                    <button
                      type="button"
                      className="luca-lip-button"
                      aria-label={resolvedDark ? 'Switch to Paper' : 'Switch to Black'}
                      title={resolvedDark ? 'Switch to Paper' : 'Switch to Black'}
                      onClick={toggleAppearance}
                    >
                      {resolvedDark ? <Sun /> : <Moon />}
                    </button>
                    <button
                      type="button"
                      className="luca-lip-button"
                      data-active={frame === 'glass' ? 'true' : undefined}
                      aria-label="Toggle Glass frame"
                      title="Toggle Glass frame"
                      onClick={() => setFrame(frame === 'glass' ? 'solid' : 'glass')}
                    >
                      <Sparkles />
                    </button>
                  </>
                ) : null}
              </div>
            </div>

            {screen === 'chat-split' ? (
              <div className="luca-lip-actions">
                <button
                  type="button"
                  className="luca-lip-button"
                  aria-label={resolvedDark ? 'Switch to Paper' : 'Switch to Black'}
                  title={resolvedDark ? 'Switch to Paper' : 'Switch to Black'}
                  onClick={toggleAppearance}
                >
                  {resolvedDark ? <Sun /> : <Moon />}
                </button>
                <button
                  type="button"
                  className="luca-lip-button"
                  data-active={frame === 'glass' ? 'true' : undefined}
                  aria-label="Toggle Glass frame"
                  title="Toggle Glass frame"
                  onClick={() => setFrame(frame === 'glass' ? 'solid' : 'glass')}
                >
                  <Sparkles />
                </button>
              </div>
            ) : null}
          </div>
        </header>
      ) : (
        <header
          style={{
            position: 'relative',
            height: 54,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0 14px',
            background: 'hsl(var(--mn-surface))',
            flex: 'none',
            zIndex: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, maxWidth: '100%', padding: '0 76px' }}>
            <AgentDendrite residentKey={activePlace === 'agents' ? activeAgentId : 'luca'} size={22} group="mobile-head" />
            <div style={{ lineHeight: 1.15, textAlign: 'left', minWidth: 0 }}>
              <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'hsl(var(--mn-ink))', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {lipMeta.title}
              </div>
              <div style={{ fontSize: '0.6875rem', color: 'hsl(var(--mn-ink-faint))' }}>
                {screen === 'chat-empty' ? 'Here with you' : activePlace === 'memory' ? 'Mnemos' : 'Polyphonic'}
              </div>
            </div>
          </div>
          <div style={{ position: 'absolute', right: 12, display: 'inline-flex', gap: 2 }}>
            <button type="button" className="luca-lip-button" aria-label="Toggle theme" onClick={toggleAppearance}>
              {resolvedDark ? <Sun /> : <Moon />}
            </button>
            <button type="button" className="luca-lip-button" aria-label="Settings" onClick={() => setScreenAndUrl('settings')}>
              <Settings />
            </button>
          </div>
        </header>
      )}

      <div className="poly-shell-row">
        {/* 44px Far-Left Places Column — 3 core places (Chats · Agents · Memory), You gated */}
        {!isMobile ? (
          <nav className="luca-places" aria-label="Primary places">
            <ShellMarksLayer
              selector=".luca-place[data-current='true']"
              pieceClassName="luca-mark luca-mark--place"
              material={markMaterial}
              watchKey={`${activePlace}:${frame}:${resolvedDark}:${portraitUnlocked}`}
            />
            <div className="luca-places-group">
              <button type="button" className="luca-place" aria-label="Search">
                <Search />
              </button>
            </div>
            <div className="luca-places-group">
              <button
                type="button"
                className="luca-place"
                data-mark-id="chats"
                data-current={activePlace === 'chats' ? 'true' : undefined}
                aria-label="Chats"
                title="Chats"
                onClick={() => setScreenAndUrl('chat-empty')}
              >
                <MessagesSquare />
              </button>
              <button
                type="button"
                className="luca-place"
                data-mark-id="agents"
                data-current={activePlace === 'agents' ? 'true' : undefined}
                aria-label="Agents"
                title="Agents"
                onClick={() => setScreenAndUrl('agents-roster')}
              >
                <Bot />
              </button>
              <button
                type="button"
                className="luca-place"
                data-mark-id="memory"
                data-current={activePlace === 'memory' ? 'true' : undefined}
                aria-label="Memory"
                title="Memory"
                onClick={() => setScreenAndUrl('mnemos-glance')}
              >
                <NotebookText />
                <span className="luca-place-dot" aria-hidden="true" />
              </button>
              {portraitUnlocked ? (
                <button
                  type="button"
                  className="luca-place"
                  data-mark-id="profile"
                  data-current={activePlace === 'profile' ? 'true' : undefined}
                  aria-label="You"
                  title="You"
                  onClick={() => setScreenAndUrl('profile')}
                >
                  <User />
                </button>
              ) : null}
            </div>
            <div className="luca-places-end">
              <button
                type="button"
                className="luca-place"
                aria-label="Living Ink showcase"
                title="Living Ink showcase"
                onClick={() => setScreenAndUrl('chat-living-ink')}
              >
                <Activity />
                <span className="luca-place-dot" />
              </button>
              <button
                type="button"
                className="luca-place"
                data-mark-id="settings"
                data-current={activePlace === 'settings' ? 'true' : undefined}
                aria-label="Settings"
                title="Settings"
                onClick={() => setScreenAndUrl('settings')}
              >
                <Settings />
              </button>
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  className="luca-shell-avatar"
                  aria-label="Account menu"
                  aria-expanded={avatarOpen}
                  onClick={() => setAvatarOpen((v) => !v)}
                  title="Account & appearance"
                >
                  R
                </button>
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
                        {resolvedDark ? 'Black' : 'Paper'} · {frame === 'glass' ? 'Glass frame' : 'Solid frame'}
                      </div>
                    </div>
                    <button type="button" className="luca-avatar-menu__item" onClick={() => { setAvatarOpen(false); setScreenAndUrl('settings'); }}>
                      <User size={15} strokeWidth={1.7} />
                      <span>Account</span>
                    </button>
                    <button type="button" className="luca-avatar-menu__item" onClick={() => { setAvatarOpen(false); setScreenAndUrl('profile'); }}>
                      <Globe size={15} strokeWidth={1.7} />
                      <span>Your portrait ({portraitUnlocked ? 'unlocked' : '11 / 25'})</span>
                    </button>
                    <button type="button" className="luca-avatar-menu__item" onClick={toggleAppearance}>
                      {resolvedDark ? <Sun size={15} strokeWidth={1.7} /> : <Moon size={15} strokeWidth={1.7} />}
                      <span>Switch to {resolvedDark ? 'Paper' : 'Black'}</span>
                    </button>
                    <button type="button" className="luca-avatar-menu__item" onClick={() => setFrame(frame === 'glass' ? 'solid' : 'glass')}>
                      <Sparkles size={15} strokeWidth={1.7} />
                      <span>{frame === 'glass' ? 'Use solid frame' : 'Use glass backdrop'}</span>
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
                      <RotateCcw size={15} strokeWidth={1.7} />
                      <span>Switch to Classic</span>
                    </button>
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
                  <div className="poly-rail-scroll">
                    <ShellMarksLayer
                      selector=".luca-rail-row[data-active='true'], .luca-rail-session[data-active='true']"
                      pieceClassName="luca-mark"
                      material="plate"
                      watchKey={`${screen}:${projectOpen}:${animaOpen}`}
                    />
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head">
                        <span>Chats</span>
                        <button
                          type="button"
                          className="luca-rail-section-add"
                          onClick={() => setScreenAndUrl('chat-empty')}
                          aria-label="New chat"
                        >
                          <Plus size={14} strokeWidth={1.75} />
                        </button>
                      </div>
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-mark-id="luca"
                        data-main="true"
                        data-active={screen === 'chat-empty' || screen === 'chat-split' ? 'true' : undefined}
                        onClick={() => setScreenAndUrl('chat-empty')}
                      >
                        <span className="luca-rail-face">
                          <AgentDendrite residentKey="luca" size={18} group="rail" />
                        </span>
                        <span className="luca-rail-label">Luca</span>
                      </button>
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-mark-id="ink"
                        data-active={screen === 'chat-living-ink' ? 'true' : undefined}
                        onClick={() => setScreenAndUrl('chat-living-ink')}
                      >
                        <span className="luca-rail-label" style={{ fontSize: '0.8125rem' }}>
                          Living ink study
                        </span>
                        <span className="luca-rail-meta">now</span>
                      </button>
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-mark-id="t1"
                        data-active={screen === 'chat-active' ? 'true' : undefined}
                        onClick={() => setScreenAndUrl('chat-active')}
                      >
                        <span className="luca-rail-label" style={{ fontSize: '0.8125rem' }}>
                          Field notes — week 49
                        </span>
                        <span className="luca-rail-meta">11m</span>
                      </button>
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-mark-id="t2"
                        onClick={() => setScreenAndUrl('chat-active')}
                      >
                        <span className="luca-rail-label" style={{ fontSize: '0.8125rem' }}>
                          Reading list for winter
                        </span>
                        <span className="luca-rail-meta">1d</span>
                      </button>
                    </div>

                    {/* Projects — UNTHREADED per beta.14 rail grammar, chevron right after name */}
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head">
                        <span>Projects</span>
                        <button type="button" className="luca-rail-section-add" aria-label="New project">
                          <Plus size={14} strokeWidth={1.75} />
                        </button>
                      </div>
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-expanded={projectOpen ? 'true' : undefined}
                        onClick={() => setProjectOpen((v) => !v)}
                      >
                        <span className="luca-rail-face">
                          {projectOpen ? <FolderOpen size={15} strokeWidth={1.6} /> : <Folder size={15} strokeWidth={1.6} />}
                        </span>
                        <span className="luca-rail-label" style={{ flex: '0 1 auto' }}>Field notes</span>
                        <ChevronRight className="luca-rail-chev" />
                      </button>
                      {projectOpen ? (
                        <div className="luca-rail-children">
                          <button type="button" className="luca-rail-session" onClick={() => setScreenAndUrl('chat-split')}>
                            <span className="luca-rail-label">do octopuses dream?</span>
                            <span className="luca-rail-meta">11m</span>
                          </button>
                          <button type="button" className="luca-rail-session" onClick={() => setScreenAndUrl('chat-active')}>
                            <span className="luca-rail-label">week 49</span>
                            <span className="luca-rail-meta">3h</span>
                          </button>
                          <button type="button" className="luca-rail-session" onClick={() => setScreenAndUrl('chat-active')}>
                            <span className="luca-rail-label">reading list</span>
                            <span className="luca-rail-meta">1d</span>
                          </button>
                        </div>
                      ) : null}
                      <button type="button" className="luca-rail-row">
                        <span className="luca-rail-face"><Folder size={15} strokeWidth={1.6} /></span>
                        <span className="luca-rail-label" style={{ flex: '0 1 auto' }}>Tidepool</span>
                        <ChevronRight className="luca-rail-chev" />
                      </button>
                    </div>

                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head">
                        <span>Groups</span>
                        <button type="button" className="luca-rail-section-add" aria-label="New room">
                          <Plus size={14} strokeWidth={1.75} />
                        </button>
                      </div>
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-mark-id="grp-1"
                        data-secondary={screen === 'chat-split' ? 'true' : undefined}
                        onClick={() => setScreenAndUrl('chat-split')}
                      >
                        <span className="luca-rail-face"><Hash size={14.5} strokeWidth={1.65} /></span>
                        <span className="luca-rail-label">do octopuses dream?</span>
                        <span className="luca-rail-meta" style={{ fontVariantNumeric: 'tabular-nums' }}>3</span>
                      </button>
                      <button type="button" className="luca-rail-row" onClick={() => setScreenAndUrl('chat-split')}>
                        <span className="luca-rail-face"><Hash size={14.5} strokeWidth={1.65} /></span>
                        <span className="luca-rail-label">design studio</span>
                        <span className="luca-rail-meta">2h</span>
                      </button>
                    </div>

                    {/* Agents — deterministic DLA dendrite + curved 7px elbow on nested sessions */}
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head">
                        <span>Agents</span>
                        <button
                          type="button"
                          className="luca-rail-section-add"
                          onClick={() => setScreenAndUrl('agents-roster')}
                          aria-label="New agent"
                        >
                          <Plus size={14} strokeWidth={1.75} />
                        </button>
                      </div>
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-expanded={animaOpen ? 'true' : undefined}
                        onClick={() => setAnimaOpen((v) => !v)}
                      >
                        <span className="luca-rail-face">
                          <AgentDendrite residentKey="anima" size={18} group="rail" working />
                        </span>
                        <span className="luca-rail-label" style={{ flex: '0 1 auto' }}>Anima</span>
                        <ChevronRight className="luca-rail-chev" />
                      </button>
                      {animaOpen ? (
                        <div className="luca-rail-sessions" data-threaded="true">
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
                        </div>
                      ) : null}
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
                  <div className="poly-rail-scroll">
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
                        <span className="luca-rail-face"><Bot size={15} strokeWidth={1.6} /></span>
                        <span className="luca-rail-label">All minds</span>
                        <span className="luca-rail-meta">{sampleRoster.length}</span>
                      </button>
                    </div>
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head">
                        <span>Minds</span>
                        <button type="button" className="luca-rail-section-add" aria-label="New mind">
                          <Plus size={14} strokeWidth={1.75} />
                        </button>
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
                            <span className="luca-rail-meta">iMessage</span>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : activePlace === 'profile' ? (
                  <div className="poly-rail-scroll">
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
                            <span className="luca-rail-face"><Icon size={14} strokeWidth={1.6} /></span>
                            <span className="luca-rail-label">{t.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="poly-rail-scroll">
                    <ShellMarksLayer
                      selector=".luca-rail-row[data-active='true']"
                      pieceClassName="luca-mark"
                      material="plate"
                      watchKey={screen}
                    />
                    {[
                      {
                        h: 'Account',
                        items: [
                          { label: 'Account', icon: User },
                          { label: 'Public profile', icon: Globe },
                          { label: 'Import & export', icon: Download },
                        ],
                      },
                      {
                        h: 'Experience',
                        items: [
                          { label: 'Appearance', icon: Palette },
                          { label: 'General', icon: SlidersHorizontal },
                          { label: 'Voice', icon: Mic },
                        ],
                      },
                      {
                        h: 'Agent system',
                        items: [
                          { label: 'Agents', icon: Bot },
                          { label: 'Models & keys', icon: KeyRound },
                          { label: 'Connected apps', icon: Link2 },
                          { label: 'Self-model & skills', icon: Sparkles },
                          { label: 'Routines', icon: CalendarClock },
                          { label: 'Local runtime', icon: Cpu },
                        ],
                      },
                      {
                        h: 'Application',
                        items: [
                          { label: 'Cron health', icon: Activity },
                          { label: 'Guide & help', icon: HelpCircle },
                        ],
                      },
                    ].map((g) => (
                      <div key={g.h} className="luca-rail-section">
                        <div className="luca-rail-section-head"><span>{g.h}</span></div>
                        {g.items.map((item) => {
                          const Icon = item.icon;
                          return (
                            <button
                              key={item.label}
                              type="button"
                              className="luca-rail-row"
                              data-mark-id={item.label}
                              data-active={item.label === 'Appearance' ? 'true' : undefined}
                            >
                              <span className="luca-rail-face"><Icon size={14.5} strokeWidth={1.6} /></span>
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
          <main className="poly-stage">
            {screen === 'chat-empty' ? (
              <div
                className="chat-view chat-view--empty flex flex-col flex-1 min-h-0 overflow-hidden"
                data-composing={draft.trim() ? 'true' : undefined}
                style={{ position: 'relative' }}
              >
                {emptyStageBg === 'liquid' ? (
                  <TuringStageCanvas />
                ) : emptyStageBg === 'contours' ? (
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
                      borderRadius: 999,
                      background: 'hsl(var(--mn-raised) / 0.82)',
                      fontSize: '0.75rem',
                      color: 'hsl(var(--mn-ink-muted))',
                    }}
                  >
                    <span>New Polyphonic interface</span>
                    <button
                      type="button"
                      onClick={() => setScreenAndUrl('classic-chat')}
                      style={{ background: 'none', border: 0, color: 'hsl(var(--mn-ink))', textDecoration: 'underline', cursor: 'pointer', fontSize: '0.75rem' }}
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
                    padding: isMobile ? '0 16px 14px' : '0 28px 22px',
                    gap: isMobile ? 0 : emptyCenterpiece === 'eyes' ? 20 : 18,
                  }}
                >
                  {emptyCenterpiece === 'eyes' ? (
                    <div
                      className="chat-empty-hero"
                      style={{
                        flex: isMobile ? 1 : undefined,
                        textAlign: 'center',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 13,
                        paddingBottom: isMobile ? '6vh' : 0,
                      }}
                    >
                      <AgentFace id="luca" size={62} variant="hero" />
                      <div>
                        <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: 600, letterSpacing: '-0.015em', color: 'hsl(var(--mn-ink))' }}>
                          Luca
                        </h1>
                        <p style={{ margin: '4px 0 0', fontSize: '0.84375rem', color: 'hsl(var(--mn-ink-muted))' }}>
                          Resident companion
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div
                      className="chat-empty-hero"
                      style={{
                        flex: isMobile ? 1 : undefined,
                        textAlign: 'center',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 16,
                        paddingBottom: isMobile ? '6vh' : 0,
                      }}
                    >
                      <ExpressiveField size={isMobile ? 228 : 288} state="idle" />
                      <h1 style={{ margin: 0, fontSize: isMobile ? '1.375rem' : '1.625rem', fontWeight: 300, letterSpacing: '0.18em', textIndent: '0.18em', color: 'hsl(var(--mn-ink-faint))', opacity: 0.82, textTransform: 'lowercase' }}>
                        polyphonic
                      </h1>
                    </div>
                  )}

                  {/* Borderless frosted 46px capsule composer (beta.14 37rem measure) */}
                  <div style={{ width: '100%', maxWidth: '37rem', flex: 'none' }}>
                    <div className="cmp-pill" data-has-leading="true">
                      <button type="button" className="luca-lip-button cmp-lead" style={{ width: 32, height: 32, borderRadius: 999 }} aria-label="Attach or tools">
                        <Plus size={16} />
                      </button>
                      <input
                        type="text"
                        className="cmp-input"
                        aria-label="Message Luca"
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder="Message Luca…"
                        style={{ border: 'none', background: 'transparent', outline: 'none', width: '100%' }}
                      />
                      <button type="button" className="cmp-send" disabled={!draft.trim()} aria-label="Send message" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                        <ArrowUp size={18} strokeWidth={2.05} />
                      </button>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px 0', fontSize: '0.75rem', color: 'hsl(var(--mn-ink-faint))' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 14 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Eye size={13} strokeWidth={1.6} /> observer</span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>Modes <ChevronDown size={12} strokeWidth={1.6} /></span>
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
                        <EffortControl
                          value={effort}
                          options={EFFORT_CHOICES}
                          onChange={setEffort}
                          agentLabel="Luca"
                        />
                        <Mic size={13} strokeWidth={1.6} />
                        <Volume2 size={13} strokeWidth={1.6} />
                      </span>
                    </div>
                  </div>

                  {!isMobile ? (
                    <div style={{ marginTop: 14, textAlign: 'center', color: 'hsl(var(--mn-ink-ghost))', fontSize: '0.75rem', lineHeight: 1.7 }}>
                      <div>the universe is change; our life is what our thoughts make it — marcus aurelius</div>
                      <div style={{ fontFamily: 'var(--font-mono-shell)', fontSize: '0.65625rem', letterSpacing: '0.06em' }}>
                        December 8, 2026 · 9:10 AM · overcast, 42°F · CLEBURNE
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : screen === 'chat-living-ink' ? (
              /* REAL Living Ink v2 + ThinkingCells + Sandpile + Phosphor Effort Control */
              <div
                className="chat-view flex flex-col flex-1 min-h-0 overflow-hidden"
                data-luca-top-edge=""
                style={{ position: 'relative' }}
              >
                <FiveLayerTopEdge />
                  <div
                    data-luca-timeline-viewport=""
                    className="flex-1 overflow-y-auto"
                    style={{ padding: isMobile ? '14px 16px 118px' : '16px 28px 118px' }}
                  >
                    <div style={{ maxWidth: '37rem', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 15 }}>
                      {/* 1:1 Companion centered 44px DLA Dendrite + name pill */}
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '2px 0 0' }}>
                      <AgentDendrite residentKey="luca" size={44} group="companion-head" />
                      <span
                        style={{
                          padding: '3px 11px',
                          borderRadius: 999,
                          background: 'hsl(var(--mn-ink) / 0.055)',
                          fontSize: '0.78125rem',
                          fontWeight: 560,
                          color: 'hsl(var(--mn-ink))',
                        }}
                      >
                        Luca
                      </span>
                    </div>

                    <div className="poly-day-pill-wrap">
                      <span className="poly-day-pill">Today</span>
                    </div>

                    {/* User message with real `inkHeard` echo highlights */}
                    <div className="poly-msg-bubble-row poly-msg-bubble-row--user" data-message-id="ink-u1">
                      <span className="poly-msg-time">09:04</span>
                      <div className="poly-user-bubble luca-reading">
                        <RichBody
                          source={INK_USER_MSG_1}
                          messageId="ink-u1"
                          livingInk
                          inkHeard={inkMeta.heard.get('ink-u1') ?? null}
                        />
                      </div>
                    </div>

                    {/* Assistant message 1 — all 11 paints, ~ blend, hush, land, breathe */}
                    <div
                      ref={inkReplyRef}
                      className="poly-agent-block"
                      data-message-id="ink-a1"
                    >
                      <div className="poly-agent-head" style={{ justifyContent: 'space-between' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <span className="poly-agent-name">Luca</span>
                          <HarnessLogo harness="claude" size={12} decorative />
                          <span className="poly-msg-time" style={{ marginLeft: 4 }}>09:04</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => replayLivingInk('ink-a1')}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            background: 'transparent',
                            border: 0,
                            padding: '2px 6px',
                            borderRadius: 6,
                            fontSize: '0.6875rem',
                            color: 'hsl(var(--mn-ink-faint))',
                            cursor: 'pointer',
                          }}
                        >
                          <RotateCcw size={11} />
                          <span>Replay ink</span>
                        </button>
                      </div>
                      <div className="poly-agent-prose luca-reading">
                        <RichBody source={INK_ASSISTANT_MSG_1} messageId="ink-a1" livingInk />
                      </div>
                    </div>

                    {/* Assistant message 2 — wet gloss + live dry toggle */}
                    <div
                      className="poly-agent-block"
                      data-message-id="ink-a2"
                      data-ink-answered={wetAnswered ? 'true' : undefined}
                    >
                      <div className="poly-agent-head" style={{ justifyContent: 'space-between' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <span className="poly-agent-name">Luca</span>
                          <HarnessLogo harness="claude" size={12} decorative />
                          <span className="poly-msg-time" style={{ marginLeft: 4 }}>09:05</span>
                        </span>
                        <button
                          type="button"
                          data-testid="toggle-wet-dry-btn"
                          onClick={() => setWetAnswered((v) => !v)}
                          style={{
                            background: 'hsl(var(--mn-ink) / 0.06)',
                            border: 0,
                            padding: '3px 9px',
                            borderRadius: 999,
                            fontSize: '0.6875rem',
                            color: 'hsl(var(--mn-ink-muted))',
                            cursor: 'pointer',
                          }}
                        >
                          {wetAnswered ? 'Wet again' : 'Answer: let it dry'}
                        </button>
                      </div>
                      <div className="poly-agent-prose luca-reading">
                        <RichBody source={INK_ASSISTANT_MSG_2} messageId="ink-a2" livingInk />
                      </div>
                    </div>

                    {wetAnswered ? (
                      <div className="poly-msg-bubble-row poly-msg-bubble-row--user" data-message-id="ink-u2">
                        <span className="poly-msg-time">09:06</span>
                        <div className="poly-user-bubble luca-reading">
                          Keep the margin quiet — let it dry.
                        </div>
                      </div>
                    ) : null}

                    {/* Live ThinkingCells metaball liquid + Sandpile activity medallion */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        paddingTop: 4,
                        color: 'hsl(var(--mn-ink-faint))',
                        fontSize: '0.8125rem',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <ThinkingCells />
                        <span>Weighing tone across light and dark…</span>
                      </span>
                      <span
                        title="Sandpile background activity"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: '0.75rem' }}
                      >
                        <span
                          style={{
                            display: 'inline-flex',
                            borderRadius: 999,
                            padding: 1,
                            boxShadow: '0 0 0 1px hsl(var(--mn-ink) / 0.16)',
                            background: resolvedDark ? '#0b0b10' : 'transparent',
                          }}
                        >
                          <SandpileActivityIndicator seed="luca-ink-study" size={20} palette="auto" active />
                        </span>
                        <span>Quiet upkeep</span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="poly-composer-veil">
                  <FiveLayerBottomEdge />
                  <div className="poly-composer-veil__inner">
                    <div className="cmp-pill" data-has-leading="true">
                      <button type="button" className="luca-lip-button cmp-lead" style={{ width: 32, height: 32, borderRadius: 999 }} aria-label="Attach or tools">
                        <Plus size={16} />
                      </button>
                      <input
                        type="text"
                        className="cmp-input"
                        aria-label="Message Luca"
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder="Message Luca…"
                        style={{ border: 'none', background: 'transparent', outline: 'none', width: '100%' }}
                      />
                      <button type="button" className="cmp-send" disabled={!draft.trim()} aria-label="Send" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                        <ArrowUp size={18} strokeWidth={2.05} />
                      </button>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 12px 0', fontSize: '0.75rem', color: 'hsl(var(--mn-ink-faint))' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 14 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Eye size={13} strokeWidth={1.6} /> observer</span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>Modes <ChevronDown size={12} strokeWidth={1.6} /></span>
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
                        <EffortControl
                          value={effort}
                          options={EFFORT_CHOICES}
                          onChange={setEffort}
                          agentLabel="Luca"
                        />
                        <Mic size={13} strokeWidth={1.6} />
                        <Volume2 size={13} strokeWidth={1.6} />
                      </span>
                    </div>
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
                <div
                  data-luca-timeline-viewport=""
                  className="flex-1 overflow-y-auto"
                  style={{ padding: isMobile ? '14px 16px 110px' : '24px 28px 120px' }}
                >
                  <div style={{ maxWidth: '37rem', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: isMobile ? 18 : 22 }}>
                    <div className="poly-day-pill-wrap"><span className="poly-day-pill">Today</span></div>
                    <div className="poly-msg-bubble-row poly-msg-bubble-row--user">
                      <span className="poly-msg-time">10:14</span>
                      <div className="poly-user-bubble luca-reading">
                        For the essay: can the room find out if octopuses dream? Real sources only.
                      </div>
                    </div>
                    <div className="poly-agent-block">
                      <div className="poly-agent-head">
                        <span className="poly-agent-name">Luca</span>
                        <HarnessLogo harness="claude" size={12} decorative />
                      </div>
                      <div className="poly-agent-prose luca-reading">
                        <p>
                          Anima, Heron, and Kestrel pulled the literature together. I’ll keep only what holds up under peer review.
                        </p>
                        <p>
                          Two primary sources stand out: a 2023 study in <em>Nature</em> documenting active sleep transitions in <em>Octopus laqueus</em> with rapid chromatophore pattern shifts that mirror waking skin states, and earlier behavioral footage of an octopus named Heidi cycling through vivid camouflage sequences while asleep.
                        </p>
                      </div>
                    </div>
                    <div className="poly-msg-bubble-row poly-msg-bubble-row--user">
                      <span className="poly-msg-time">10:16</span>
                      <div className="poly-user-bubble luca-reading">
                        Save the Nature citation to Field notes and open the group room beside this chat.
                      </div>
                    </div>
                    <div className="poly-agent-block">
                      <div className="poly-agent-head">
                        <span className="poly-agent-name">Luca</span>
                        <HarnessLogo harness="claude" size={12} decorative />
                      </div>
                      <div className="poly-agent-prose luca-reading">
                        <p>
                          Saved. Nobody can confirm subjective dreaming yet, though the wake-like neural replay is the closest evidence so far. They’re still debating what happens between turns in the room.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="poly-composer-veil">
                  <FiveLayerBottomEdge />
                  <div className="poly-composer-veil__inner">
                    <div className="cmp-pill" data-has-leading="true">
                      <button type="button" className="luca-lip-button cmp-lead" style={{ width: 32, height: 32, borderRadius: 999 }} aria-label="Attach or tools"><Plus size={16} /></button>
                      <input type="text" className="cmp-input" aria-label="Message Luca" value="Let them keep going" readOnly style={{ border: 'none', background: 'transparent', outline: 'none', width: '100%' }} />
                      <button type="button" className="cmp-send" aria-label="Send" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><ArrowUp size={18} strokeWidth={2.05} /></button>
                    </div>
                  </div>
                </div>
              </div>
            ) : screen === 'chat-split' ? (
              <div className="poly-split-grid">
                <div
                  className="poly-split-pane"
                  style={{ flex: '0 0 50%', position: 'relative' }}
                  data-focused={focusedPane === 'primary' ? 'true' : undefined}
                  data-luca-top-edge=""
                  onClick={() => setFocusedPane('primary')}
                >
                  <FiveLayerTopEdge />
                  {focusedPane !== 'primary' ? (
                    <div className="poly-split-pane-label">Luca</div>
                  ) : null}
                  <div data-luca-timeline-viewport="" className="flex-1 overflow-y-auto px-7" style={{ paddingTop: 28, paddingBottom: 118 }}>
                    <div style={{ maxWidth: '34rem', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 22 }}>
                      <div className="poly-day-pill-wrap"><span className="poly-day-pill">Today</span></div>
                      <div className="poly-msg-bubble-row poly-msg-bubble-row--user">
                        <div className="poly-user-bubble luca-reading">
                          For the essay: can the room find out if octopuses dream? Real sources only.
                        </div>
                      </div>
                      <div className="poly-agent-block">
                        <div className="poly-agent-head">
                          <span className="poly-agent-name">Luca</span>
                          <HarnessLogo harness="claude" size={12} decorative />
                        </div>
                        <div className="poly-agent-prose luca-reading">
                          Claude Code, Codex, Kimi and Grok are on it. I’ll bring you what holds up.
                        </div>
                      </div>
                      <div className="poly-agent-block">
                        <div className="poly-agent-head">
                          <span className="poly-agent-name">Luca</span>
                          <HarnessLogo harness="claude" size={12} decorative />
                        </div>
                        <div className="poly-agent-prose luca-reading">
                          Two sources hold up: a 2023 sleep study in <em>Nature</em>, and a film of an octopus named Heidi. Nobody can say yet whether it’s dreaming. They also started on a question of their own. I’m letting them finish.
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="poly-composer-veil" style={{ padding: '0 24px 12px' }}>
                    <FiveLayerBottomEdge />
                    <div className="poly-composer-veil__inner">
                      <div className="cmp-pill" data-has-leading="true">
                        <button type="button" className="luca-lip-button cmp-lead" style={{ width: 32, height: 32, borderRadius: 999 }} aria-label="Attach"><Plus size={16} /></button>
                        <input type="text" className="cmp-input" aria-label="Message Luca" placeholder="Message Luca…" style={{ border: 'none', background: 'transparent', outline: 'none' }} />
                        <button type="button" className="cmp-send" disabled aria-label="Send" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><ArrowUp size={18} strokeWidth={2.05} /></button>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 12px 2px', fontSize: '0.71875rem', color: 'hsl(var(--mn-ink-faint))' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 11 }}>
                          <Mic size={12.5} strokeWidth={1.6} />
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>Modes <ChevronDown size={11.5} strokeWidth={1.6} /></span>
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>Thinking <ChevronDown size={11.5} strokeWidth={1.6} /></span>
                      </div>
                    </div>
                  </div>
                </div>

                <div
                  className="poly-split-divider"
                  style={{ width: 1, flex: 'none', background: 'hsl(var(--mn-ink) / 0.1)' }}
                />

                <div
                  className="poly-split-pane poly-split-pane--secondary"
                  style={{ flex: '1 1 50%', position: 'relative' }}
                  data-focused={focusedPane === 'secondary' ? 'true' : undefined}
                  data-luca-top-edge=""
                  onClick={() => setFocusedPane('secondary')}
                >
                  <FiveLayerTopEdge />
                  {focusedPane !== 'secondary' ? (
                    <div className="poly-split-pane-label">do octopuses dream?</div>
                  ) : null}
                  <div data-luca-timeline-viewport="" className="flex-1 overflow-y-auto px-7" style={{ paddingTop: 28, paddingBottom: 118 }}>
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
                      ).map((row, idx) => (
                        <div key={idx} className="poly-agent-block">
                          <div className="poly-agent-head">
                            <span className="poly-agent-name">{row.a}</span>
                            <HarnessLogo harness={row.h} size={12} decorative />
                          </div>
                          <div className="poly-agent-prose luca-reading">{row.text}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="poly-composer-veil" style={{ padding: '0 24px 12px' }}>
                    <FiveLayerBottomEdge />
                    <div className="poly-composer-veil__inner">
                      <div className="cmp-pill" data-has-leading="true">
                        <button type="button" className="luca-lip-button cmp-lead" style={{ width: 32, height: 32, borderRadius: 999 }} aria-label="Attach"><Plus size={16} /></button>
                        <input type="text" className="cmp-input" aria-label="Message room" placeholder="Message room…" style={{ border: 'none', background: 'transparent', outline: 'none' }} />
                        <button type="button" className="cmp-send" disabled aria-label="Send" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                          <ArrowUp size={18} strokeWidth={2.05} />
                        </button>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 12px 2px', fontSize: '0.71875rem', color: 'hsl(var(--mn-ink-faint))' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 11 }}>
                          <Mic size={12.5} strokeWidth={1.6} />
                          <span>3 minds listening</span>
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>Thinking <ChevronDown size={11.5} strokeWidth={1.6} /></span>
                      </div>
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
                      <div style={{ fontSize: '0.9375rem', fontWeight: 560, color: 'hsl(var(--mn-ink))' }}>
                        Still gathering material
                      </div>
                      <p style={{ margin: 0, fontSize: '0.875rem', lineHeight: 1.6, color: 'hsl(var(--mn-ink-muted))', maxWidth: '54ch' }}>
                        Your portrait stays out of the way until Luca has real conversations to reflect back — 25 kept memories, or an imported chat archive.
                      </p>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 360 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78125rem', color: 'hsl(var(--mn-ink-faint))', fontVariantNumeric: 'tabular-nums' }}>
                          <span>11 / 25 memories</span>
                          <span>44%</span>
                        </div>
                        <div style={{ height: 5, borderRadius: 999, background: 'hsl(var(--mn-ink) / 0.08)', overflow: 'hidden' }}>
                          <div style={{ width: '44%', height: '100%', borderRadius: 999, background: 'hsl(var(--mn-ink) / 0.62)' }} />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="luca-place-plate" style={{ padding: '22px 24px' }}>
                      <p className="luca-reading" style={{ margin: 0, fontSize: '0.96875rem', lineHeight: 1.68, color: 'hsl(var(--mn-ink) / 0.9)', maxWidth: '62ch' }}>
                        You build quiet, exacting instruments where sophisticated engineering feels as natural as light hitting paper or glass. You judge work by real rendered presence rather than theory, and you return again and again to restraint, continuity, and honest companionship.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* Settings → Appearance preview (with Interface switcher + Empty stage backdrop picker) */
              <div className="flex-1 overflow-y-auto">
                <div className="luca-place-page">
                  <div className="luca-place-page-head">
                    <div className="luca-place-face-tile"><Settings size={19} strokeWidth={1.65} /></div>
                    <div>
                      <h1 className="luca-place-title">Appearance</h1>
                      <p className="luca-place-sub">Interface version, mode, outer frame material, empty stage backdrop, and palettes.</p>
                    </div>
                  </div>

                  <div className="luca-place-section-label">Interface</div>
                  <div className="luca-place-plate" style={{ padding: '6px 14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 0', flexWrap: 'wrap' }}>
                      <div>
                        <div style={{ fontSize: '0.875rem', fontWeight: 520 }}>Interface version</div>
                        <div style={{ fontSize: '0.78125rem', color: 'hsl(var(--mn-ink-faint))' }}>Switch between the new desktop shell and Classic anytime</div>
                      </div>
                      <div className="poly-seg-track">
                        {([['desktop', 'New'], ['classic', 'Classic']] as Array<[ShellVersion, string]>).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            className="poly-seg-btn"
                            aria-pressed={id === 'desktop'}
                            onClick={() => handleShellSwitch(id)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="luca-place-section-label">Mode & frame</div>
                  <div className="luca-place-plate" style={{ padding: '6px 14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 0', flexWrap: 'wrap', borderBottom: '0.5px solid var(--luca-plate-rule)' }}>
                      <div>
                        <div style={{ fontSize: '0.875rem', fontWeight: 520 }}>Mode</div>
                        <div style={{ fontSize: '0.78125rem', color: 'hsl(var(--mn-ink-faint))' }}>Black by night, Paper by day</div>
                      </div>
                      <div className="poly-seg-track">
                        {(['system', 'light', 'dark'] as AppearanceMode[]).map((m) => (
                          <button key={m} type="button" className="poly-seg-btn" aria-pressed={mode === m} onClick={() => setMode(m)} style={{ textTransform: 'capitalize' }}>
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 0', flexWrap: 'wrap', borderBottom: '0.5px solid var(--luca-plate-rule)' }}>
                      <div>
                        <div style={{ fontSize: '0.875rem', fontWeight: 520 }}>Frame</div>
                        <div style={{ fontSize: '0.78125rem', color: 'hsl(var(--mn-ink-faint))' }}>
                          {frame === 'glass' ? 'Translucent glass L-frame over a drifting horizon' : resolvedDark ? 'Solid black frame' : 'Solid paper frame'}
                        </div>
                      </div>
                      <div className="poly-seg-track">
                        {([['solid', resolvedDark ? 'Black' : 'Paper'], ['glass', 'Glass']] as Array<[FrameMaterial, string]>).map(([id, label]) => (
                          <button key={id} type="button" className="poly-seg-btn" aria-pressed={frame === id} onClick={() => setFrame(id)}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 0', flexWrap: isMobile ? 'wrap' : 'nowrap', borderBottom: '0.5px solid var(--luca-plate-rule)' }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.875rem', fontWeight: 520 }}>Empty stage backdrop</div>
                        <div style={{ fontSize: '0.78125rem', color: 'hsl(var(--mn-ink-faint))' }}>Subtle reactive liquid field behind empty chat</div>
                      </div>
                      <div className="poly-seg-track" style={{ flex: 'none' }}>
                        {([['liquid', 'Black liquid'], ['contours', 'Contours'], ['quiet', 'Quiet']] as Array<[EmptyStageBg, string]>).map(([id, label]) => (
                          <button key={id} type="button" className="poly-seg-btn" aria-pressed={emptyStageBg === id} onClick={() => setEmptyStageBg(id)}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 0', flexWrap: 'wrap' }}>
                      <div>
                        <div style={{ fontSize: '0.875rem', fontWeight: 520 }}>Empty chat centerpiece</div>
                        <div style={{ fontSize: '0.78125rem', color: 'hsl(var(--mn-ink-faint))' }}>Particle field or minimal companion eyes</div>
                      </div>
                      <div className="poly-seg-track">
                        {([['orb', 'Particle orb'], ['eyes', 'Minimal eyes']] as Array<[EmptyCenterpiece, string]>).map(([id, label]) => (
                          <button key={id} type="button" className="poly-seg-btn" aria-pressed={emptyCenterpiece === id} onClick={() => setEmptyCenterpiece(id)}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {frame === 'glass' ? (
                    <>
                      <div className="luca-place-section-label">Glass backdrop</div>
                      <div className="poly-backdrop-grid">
                        {GLASS_BACKDROPS.map((b) => (
                          <button key={b.id} type="button" className="poly-backdrop-chip" aria-pressed={backdrop === b.id} onClick={() => setBackdrop(b.id)}>
                            <div className="poly-backdrop-swatch" style={{ background: b.swatch }} />
                            <span className="poly-palette-label">{b.label}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  ) : null}

                  <div className="luca-place-section-label">Palettes</div>
                  <div className={`poly-palette-grid${mode !== 'system' && !resolvedDark ? ' poly-palette-grid--3' : ''}`}>
                    {mode === 'system'
                      ? PAIRED_THEMES.map((pair) => {
                          const d = DARK_PALETTES[pair.dark].preview;
                          const l = LIGHT_PALETTES[pair.light].preview;
                          const active = darkPalette === pair.dark && lightPalette === pair.light;
                          return (
                            <button key={pair.id} type="button" className="poly-palette-tile" aria-pressed={active} onClick={() => setPairedTheme(pair.dark, pair.light)}>
                              <MiniCardPreview frame={d.frame} card={d.card} ink={d.ink} muted={d.muted} split={l} />
                              <span className="poly-palette-label">{pair.label}</span>
                            </button>
                          );
                        })
                      : resolvedDark
                        ? Object.values(DARK_PALETTES).map((p) => (
                            <button key={p.id} type="button" className="poly-palette-tile" aria-pressed={darkPalette === p.id} onClick={() => setDarkPalette(p.id as DarkPaletteId)}>
                              <MiniCardPreview {...p.preview} />
                              <span className="poly-palette-label">{p.label}</span>
                            </button>
                          ))
                        : Object.values(LIGHT_PALETTES).map((p) => (
                            <button key={p.id} type="button" className="poly-palette-tile" aria-pressed={lightPalette === p.id} onClick={() => setLightPalette(p.id as LightPaletteId)}>
                              <MiniCardPreview {...p.preview} />
                              <span className="poly-palette-label">{p.label}</span>
                            </button>
                          ))}
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>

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
    </div>
  );
}

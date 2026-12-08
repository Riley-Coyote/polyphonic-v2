import { useMemo, useState } from 'react';
import {
  Activity,
  ArrowUp,
  Bookmark,
  Bot,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Cpu,
  Download,
  Eye,
  FlaskConical,
  Folder,
  FolderOpen,
  Globe,
  Hash,
  HelpCircle,
  KeyRound,
  LayoutGrid,
  Link2,
  MessagesSquare,
  Mic,
  Moon,
  NotebookPen,
  NotebookText,
  Palette,
  PanelLeft,
  PanelRight,
  Plus,
  Scale,
  Search,
  SearchCheck,
  Settings,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Sun,
  User,
  Volume2,
  Waypoints,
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
  type FrameMaterial,
  type LightPaletteId,
} from '@/stores/themeStore';
import { ShellBackdrop } from '@/components/shell/ShellBackdrop';
import { ShellMarksLayer } from '@/components/shell/ShellMarks';
import { AgentFace } from '@/components/shell/AgentFace';
import { PROFILE_TABS } from '@/components/shell/rails/ProfileRail';
import { MiniCardPreview } from '@/pages/settings/AppearanceSettings';
import { TopoContourCanvas } from '@/components/chat/TopoContourCanvas';
import ExpressiveField from '@/components/ExpressiveField';
import { useIsMobile } from '@/hooks/use-mobile';

type PreviewScreen =
  | 'chat-empty'
  | 'chat-active'
  | 'chat-split'
  | 'memory-overview'
  | 'memory-graph'
  | 'journal'
  | 'agents'
  | 'research'
  | 'profile'
  | 'settings';

type PlaceKey = 'chats' | 'agents' | 'memory' | 'research' | 'profile' | 'settings';

function placeOf(screen: PreviewScreen): PlaceKey {
  if (screen === 'chat-empty' || screen === 'chat-active' || screen === 'chat-split') return 'chats';
  if (screen === 'agents') return 'agents';
  if (screen === 'memory-overview' || screen === 'memory-graph' || screen === 'journal') return 'memory';
  if (screen === 'research') return 'research';
  if (screen === 'profile') return 'profile';
  return 'settings';
}

function readInitialScreen(): PreviewScreen {
  if (typeof window === 'undefined') return 'chat-empty';
  const p = new URLSearchParams(window.location.search).get('screen');
  const valid: PreviewScreen[] = [
    'chat-empty', 'chat-active', 'chat-split', 'memory-overview',
    'memory-graph', 'journal', 'agents', 'research', 'profile', 'settings',
  ];
  return p && (valid as string[]).includes(p) ? (p as PreviewScreen) : 'chat-empty';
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
}

applyInitialUrlTheme();

// Organic 108-node multi-cluster mind constellation filling the center cleanly
// with zero edge clipping and zero hollow donut gap (mirrors live GraphTab force cloud).
const CLUSTER_CENTERS = [
  { cx: 50, cy: 49, sx: 14, sy: 12, kind: 'episodic' as const },
  { cx: 31, cy: 44, sx: 12, sy: 11, kind: 'semantic' as const },
  { cx: 69, cy: 44, sx: 13, sy: 11, kind: 'belief' as const },
  { cx: 48, cy: 70, sx: 15, sy: 9, kind: 'procedural' as const },
  { cx: 56, cy: 29, sx: 12, sy: 8, kind: 'semantic' as const },
];

function seededRand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

const SAMPLE_GRAPH_NODES = Array.from({ length: 108 }, (_, i) => {
  const cluster = CLUSTER_CENTERS[i % CLUSTER_CENTERS.length];
  const u1 = Math.max(0.02, seededRand(i * 3 + 1));
  const u2 = seededRand(i * 3 + 2);
  const mag = Math.sqrt(-2 * Math.log(u1)) * 0.56;
  const ang = u2 * Math.PI * 2;
  const rawX = cluster.cx + Math.cos(ang) * mag * cluster.sx;
  const rawY = cluster.cy + Math.sin(ang) * mag * cluster.sy;
  const x = Math.max(10, Math.min(90, rawX));
  const y = Math.max(14, Math.min(86, rawY));
  const kinds = ['episodic', 'semantic', 'procedural', 'belief'] as const;
  const kind = i % 5 === 0 ? kinds[(i >> 1) % 4] : cluster.kind;
  const isHub = i < 7;
  const isMid = i >= 7 && i < 28;
  return {
    id: `n-${i}`,
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    r: isHub ? 1.05 : isMid ? 0.68 : 0.42,
    kind,
    hub: isHub,
  };
});

const SAMPLE_GRAPH_EDGES: Array<{ key: string; x1: number; y1: number; x2: number; y2: number; strong: boolean }> = (() => {
  const edges: Array<{ key: string; x1: number; y1: number; x2: number; y2: number; strong: boolean }> = [];
  for (let i = 0; i < SAMPLE_GRAPH_NODES.length; i += 1) {
    const a = SAMPLE_GRAPH_NODES[i];
    const dists: Array<{ j: number; d: number }> = [];
    for (let j = i + 1; j < SAMPLE_GRAPH_NODES.length; j += 1) {
      const b = SAMPLE_GRAPH_NODES[j];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < 19) dists.push({ j, d });
    }
    dists.sort((p, q) => p.d - q.d);
    const take = a.hub ? 5 : 2;
    for (let k = 0; k < Math.min(take, dists.length); k += 1) {
      const b = SAMPLE_GRAPH_NODES[dists[k].j];
      edges.push({
        key: `${a.id}-${b.id}`,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        strong: i === 1 || dists[k].j === 1,
      });
    }
  }
  return edges;
})();

/**
 * DEV-ONLY visual preview harness (`/__dev/shell`).
 * Folded out of production builds (`import.meta.env.DEV`).
 * Exercises the exact L-frame, one-card, 240 Hz spring marks, Black / Paper /
 * Backdrop Glass themes, topographic contour canvas, particle orb vs eyes,
 * Bubble-school chat, 2-pane split chat, full-bleed mind graph, unified Journal,
 * Agents space, Research, Psychological Profile, Settings, and Mobile companion.
 */
export default function ShellPreviewHarness() {
  const isMobile = useIsMobile();
  const initialRail = typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('rail') !== 'closed'
    : true;
  const [screen, setScreen] = useState<PreviewScreen>(readInitialScreen);
  const [railOpen, setRailOpen] = useState(initialRail);
  const [draft, setDraft] = useState('');
  const [projectOpen, setProjectOpen] = useState(true);
  const [journalFilter, setJournalFilter] = useState('all');
  const [agentTab, setAgentTab] = useState<'overview' | 'identity' | 'channels' | 'settings'>('overview');
  const [profileChatOpen, setProfileChatOpen] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);

  const mode = useThemeStore((s) => s.mode);
  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const frame = useThemeStore((s) => s.frame);
  const backdrop = useThemeStore((s) => s.backdrop);
  const darkPalette = useThemeStore((s) => s.darkPalette);
  const lightPalette = useThemeStore((s) => s.lightPalette);
  const emptyCenterpiece = useThemeStore((s) => s.emptyCenterpiece);
  const setMode = useThemeStore((s) => s.setMode);
  const setFrame = useThemeStore((s) => s.setFrame);
  const setBackdrop = useThemeStore((s) => s.setBackdrop);
  const setDarkPalette = useThemeStore((s) => s.setDarkPalette);
  const setLightPalette = useThemeStore((s) => s.setLightPalette);
  const setPairedTheme = useThemeStore((s) => s.setPairedTheme);
  const setEmptyCenterpiece = useThemeStore((s) => s.setEmptyCenterpiece);
  const toggleAppearance = useThemeStore((s) => s.toggleAppearance);

  const activePlace = placeOf(screen);
  const markMaterial = frame === 'glass' ? 'card' : 'plate';
  const cardLeft = 44 + (railOpen ? 220 : 0);

  const lipMeta = useMemo(() => {
    switch (screen) {
      case 'chat-empty': return { title: 'Luca', picker: true };
      case 'chat-active': return { parent: 'Luca', title: 'Field notes — week 49' };
      case 'chat-split': return { title: 'Luca', split: true };
      case 'memory-overview': return { parent: 'Luca', title: 'At a glance' };
      case 'memory-graph': return { parent: 'Luca', title: 'The mind' };
      case 'journal': return { parent: 'Luca', title: 'Journal' };
      case 'agents': return { parent: 'Agents', title: 'Anima' };
      case 'research': return { title: 'The Deep Well' };
      case 'profile': return { parent: 'You', title: 'Portrait' };
      case 'settings': return { parent: 'Settings', title: 'Appearance' };
    }
  }, [screen]);

  const setScreenAndUrl = (next: PreviewScreen) => {
    setScreen(next);
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('screen', next);
      window.history.replaceState({}, '', u.toString());
    } catch { /* ignore */ }
  };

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

      {/* Top Lip (36px) on desktop, floating centered companion header on phone */}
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
              style={screen === 'chat-split' ? { left: '0%', width: '50%' } : undefined}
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
                      onClick={() => setScreenAndUrl(screen === 'chat-split' ? 'chat-active' : 'chat-split')}
                    >
                      <Columns2 />
                    </button>
                    <button type="button" className="luca-lip-button" aria-label="Observer" title="Observer">
                      <Eye />
                    </button>
                    <button type="button" className="luca-lip-button" aria-label="Details" title="Details">
                      <PanelRight />
                    </button>
                  </>
                ) : null}
                {screen === 'profile' ? (
                  <button
                    type="button"
                    className="luca-lip-pill"
                    aria-expanded={profileChatOpen}
                    onClick={() => setProfileChatOpen((v) => !v)}
                  >
                    {profileChatOpen ? 'Close chat' : 'Ask about profile'}
                  </button>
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
            <AgentFace id="luca" name="Luca" size={24} />
            <div style={{ lineHeight: 1.15, textAlign: 'left', minWidth: 0 }}>
              <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'hsl(var(--mn-ink))', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {lipMeta.title}
              </div>
              <div style={{ fontSize: '0.6875rem', color: 'hsl(var(--mn-ink-faint))' }}>
                {screen === 'chat-empty' ? 'Here with you' : screen === 'chat-active' ? 'Luca' : 'Polyphonic'}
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
        {/* 44px Far-Left Places Column */}
        {!isMobile ? (
          <nav className="luca-places" aria-label="Primary places">
            <ShellMarksLayer
              selector=".luca-place[data-current='true']"
              pieceClassName="luca-mark luca-mark--place"
              material={markMaterial}
              watchKey={`${activePlace}:${frame}:${resolvedDark}`}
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
                onClick={() => setScreenAndUrl('agents')}
              >
                <Bot />
              </button>
              <button
                type="button"
                className="luca-place"
                data-mark-id="memory"
                data-current={activePlace === 'memory' ? 'true' : undefined}
                aria-label="Memory, 2 pending"
                onClick={() => setScreenAndUrl('memory-overview')}
              >
                <NotebookText />
                <span className="luca-place-dot" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="luca-place"
                data-mark-id="research"
                data-current={activePlace === 'research' ? 'true' : undefined}
                aria-label="Research"
                onClick={() => setScreenAndUrl('research')}
              >
                <FlaskConical />
              </button>
              <button
                type="button"
                className="luca-place"
                data-mark-id="profile"
                data-current={activePlace === 'profile' ? 'true' : undefined}
                aria-label="You"
                onClick={() => setScreenAndUrl('profile')}
              >
                <User />
              </button>
            </div>
            <div className="luca-places-end">
              <button type="button" className="luca-place" aria-label="Activity">
                <Activity />
                <span className="luca-place-dot" />
              </button>
              <button
                type="button"
                className="luca-place"
                data-mark-id="settings"
                data-current={activePlace === 'settings' ? 'true' : undefined}
                aria-label="Settings"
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
                    <button type="button" className="luca-avatar-menu__item" onClick={toggleAppearance}>
                      {resolvedDark ? <Sun size={15} strokeWidth={1.7} /> : <Moon size={15} strokeWidth={1.7} />}
                      <span>Switch to {resolvedDark ? 'Paper (light)' : 'Black (dark)'}</span>
                    </button>
                    <button type="button" className="luca-avatar-menu__item" onClick={() => setFrame(frame === 'glass' ? 'solid' : 'glass')}>
                      <Sparkles size={15} strokeWidth={1.7} />
                      <span>{frame === 'glass' ? 'Use solid frame' : 'Use glass backdrop'}</span>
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
                      selector=".luca-rail-row[data-active='true']"
                      pieceClassName="luca-mark"
                      material="plate"
                      watchKey={`${screen}:${projectOpen}`}
                    />
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head">
                        <span>Chats</span>
                        <button type="button" className="luca-rail-section-add" onClick={() => setScreenAndUrl('chat-empty')} aria-label="New chat">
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
                        <span className="luca-rail-face"><AgentFace id="luca" size={18} /></span>
                        <span className="luca-rail-label">Luca</span>
                      </button>
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-mark-id="t1"
                        data-active={screen === 'chat-active' ? 'true' : undefined}
                        onClick={() => setScreenAndUrl('chat-active')}
                      >
                        <span className="luca-rail-label" style={{ fontSize: '0.8125rem' }}>Field notes — week 49</span>
                        <span className="luca-rail-meta">11m</span>
                      </button>
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-mark-id="t2"
                        onClick={() => setScreenAndUrl('chat-active')}
                      >
                        <span className="luca-rail-label" style={{ fontSize: '0.8125rem' }}>Cloud connection check</span>
                        <span className="luca-rail-meta">3h</span>
                      </button>
                      <button
                        type="button"
                        className="luca-rail-row"
                        data-mark-id="t3"
                        onClick={() => setScreenAndUrl('chat-active')}
                      >
                        <span className="luca-rail-label" style={{ fontSize: '0.8125rem' }}>Reading list for winter</span>
                        <span className="luca-rail-meta">1d</span>
                      </button>
                    </div>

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
                        <span className="luca-rail-label">Field notes</span>
                        <ChevronRight className="luca-rail-chev" />
                      </button>
                      {projectOpen ? (
                        <div className="luca-rail-children">
                          <button type="button" className="luca-rail-session" onClick={() => setScreenAndUrl('chat-split')}>
                            <span className="luca-rail-label">do octopuses dream?</span>
                            <span className="luca-rail-meta">11m</span>
                          </button>
                          <button type="button" className="luca-rail-session" onClick={() => setScreenAndUrl('chat-active')}>
                            <span className="luca-rail-label">essay sources</span>
                            <span className="luca-rail-meta">3h</span>
                          </button>
                          <button type="button" className="luca-rail-session" onClick={() => setScreenAndUrl('chat-active')}>
                            <span className="luca-rail-label">casual greeting</span>
                            <span className="luca-rail-meta">2d</span>
                          </button>
                        </div>
                      ) : null}
                      <button type="button" className="luca-rail-row">
                        <span className="luca-rail-face"><Folder size={15} strokeWidth={1.6} /></span>
                        <span className="luca-rail-label">Tidepool</span>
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
                        {screen === 'chat-split' ? null : <span className="luca-rail-pill-count">3</span>}
                      </button>
                      <button type="button" className="luca-rail-row" onClick={() => setScreenAndUrl('chat-split')}>
                        <span className="luca-rail-face"><Hash size={14.5} strokeWidth={1.65} /></span>
                        <span className="luca-rail-label">design studio</span>
                        <span className="luca-rail-meta">2h</span>
                      </button>
                      <button type="button" className="luca-rail-tail">All group rooms…</button>
                    </div>

                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head">
                        <span>Agents</span>
                        <button type="button" className="luca-rail-section-add" onClick={() => setScreenAndUrl('agents')} aria-label="New agent">
                          <Plus size={14} strokeWidth={1.75} />
                        </button>
                      </div>
                      {['Anima', 'Vektor', 'Heron', 'Kestrel'].map((name) => (
                        <button key={name} type="button" className="luca-rail-row" onClick={() => setScreenAndUrl('agents')}>
                          <span className="luca-rail-face"><AgentFace id={name.toLowerCase()} name={name} size={18} /></span>
                          <span className="luca-rail-label">{name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : activePlace === 'memory' ? (
                  <>
                    <div className="poly-rail-scroll">
                      <ShellMarksLayer selector=".luca-rail-row[data-active='true']" pieceClassName="luca-mark" material="plate" watchKey={screen} />
                      <div style={{ marginBottom: 8 }}>
                        <button type="button" className="luca-rail-row" data-main="true" style={{ height: 32, background: 'hsl(var(--mn-ink) / 0.04)', padding: '0 8px' }}>
                          <span className="luca-rail-face"><AgentFace id="luca" size={18} /></span>
                          <span className="luca-rail-label">Luca</span>
                          <ChevronDown size={13} style={{ opacity: 0.55 }} />
                        </button>
                      </div>
                      <button type="button" className="luca-rail-search-btn">
                        <Search size={13} />
                        <span>Search memory…</span>
                        <kbd>⌘K</kbd>
                      </button>
                      <div className="luca-rail-section">
                        <div className="luca-rail-section-head"><span>Mnemos</span></div>
                        <button type="button" className="luca-rail-row" data-mark-id="mo" data-active={screen === 'memory-overview' ? 'true' : undefined} onClick={() => setScreenAndUrl('memory-overview')}>
                          <span className="luca-rail-face"><LayoutGrid size={15} strokeWidth={1.6} /></span>
                          <span className="luca-rail-label">At a glance</span>
                          <span className="luca-rail-pill-count">2</span>
                        </button>
                        <button type="button" className="luca-rail-row" data-mark-id="mg" data-active={screen === 'memory-graph' ? 'true' : undefined} onClick={() => setScreenAndUrl('memory-graph')}>
                          <span className="luca-rail-face"><Waypoints size={15} strokeWidth={1.6} /></span>
                          <span className="luca-rail-label">The mind</span>
                          <span className="luca-rail-meta">500</span>
                        </button>
                        <button type="button" className="luca-rail-row" onClick={() => setScreenAndUrl('memory-overview')}>
                          <span className="luca-rail-face"><Bookmark size={15} strokeWidth={1.6} /></span>
                          <span className="luca-rail-label">Engrams</span>
                          <span className="luca-rail-meta">500</span>
                        </button>
                        <button type="button" className="luca-rail-row" onClick={() => setScreenAndUrl('memory-overview')}>
                          <span className="luca-rail-face"><Scale size={15} strokeWidth={1.6} /></span>
                          <span className="luca-rail-label">Beliefs</span>
                          <span className="luca-rail-meta">59</span>
                        </button>
                        <button type="button" className="luca-rail-row" onClick={() => setScreenAndUrl('memory-overview')}>
                          <span className="luca-rail-face"><Sparkles size={15} strokeWidth={1.6} /></span>
                          <span className="luca-rail-label">Daily digest</span>
                        </button>
                      </div>
                      <div className="luca-rail-section">
                        <div className="luca-rail-section-head"><span>Notebook</span></div>
                        <button type="button" className="luca-rail-row" data-mark-id="jn" data-active={screen === 'journal' ? 'true' : undefined} onClick={() => setScreenAndUrl('journal')}>
                          <span className="luca-rail-face"><NotebookPen size={15} strokeWidth={1.6} /></span>
                          <span className="luca-rail-label">Journal</span>
                          <span className="luca-rail-meta">103</span>
                        </button>
                      </div>
                      <div className="luca-rail-section">
                        <div className="luca-rail-section-head"><span>Storage</span></div>
                        <button type="button" className="luca-rail-row">
                          <span className="luca-rail-face"><Download size={15} strokeWidth={1.6} /></span>
                          <span className="luca-rail-label">Imports</span>
                          <span className="luca-rail-meta">4</span>
                        </button>
                        <button type="button" className="luca-rail-row">
                          <span className="luca-rail-face"><Settings2 size={15} strokeWidth={1.6} /></span>
                          <span className="luca-rail-label">Cloud & Mac</span>
                        </button>
                      </div>
                    </div>
                    <div className="poly-rail-foot">
                      <div className="poly-rail-foot-stat"><span>Engrams</span><strong>500</strong></div>
                      <div className="poly-rail-foot-stat"><span>Links</span><strong>1,000</strong></div>
                      <div className="poly-rail-foot-stat"><span>Pending review</span><strong>2</strong></div>
                    </div>
                  </>
                ) : activePlace === 'agents' ? (
                  <div className="poly-rail-scroll">
                    <ShellMarksLayer selector=".luca-rail-row[data-active='true']" pieceClassName="luca-mark" material="plate" watchKey={screen} />
                    <div className="luca-rail-section">
                      <button type="button" className="luca-rail-row" data-main="true">
                        <span className="luca-rail-face"><AgentFace id="luca" size={18} /></span>
                        <span className="luca-rail-label">Luca</span>
                        <span className="luca-status-dot" data-tone="live" />
                      </button>
                    </div>
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head"><span>Agents</span><button type="button" className="luca-rail-section-add"><Plus size={14} /></button></div>
                      {['Anima', 'Vektor', 'Heron', 'Kestrel'].map((name) => (
                        <button key={name} type="button" className="luca-rail-row" data-mark-id={name} data-active={name === 'Anima' ? 'true' : undefined}>
                          <span className="luca-rail-face"><AgentFace id={name.toLowerCase()} name={name} size={18} /></span>
                          <span className="luca-rail-label">{name}</span>
                          <span className="luca-status-dot" data-tone={name === 'Anima' ? 'live' : undefined} />
                        </button>
                      ))}
                    </div>
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head"><span>iMessage</span></div>
                      <button type="button" className="luca-rail-row">
                        <span className="luca-rail-face"><AgentFace id="anima-sms" name="Anima" size={18} /></span>
                        <span className="luca-rail-label">Anima</span>
                        <span className="luca-rail-meta">iMessage</span>
                      </button>
                    </div>
                  </div>
                ) : activePlace === 'research' ? (
                  <div className="poly-rail-scroll">
                    <ShellMarksLayer selector=".luca-rail-row[data-active='true']" pieceClassName="luca-mark" material="plate" watchKey={screen} />
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head"><span>Research</span></div>
                      <button type="button" className="luca-rail-row" data-mark-id="well" data-active="true">
                        <span className="luca-rail-face"><FlaskConical size={15} strokeWidth={1.6} /></span>
                        <span className="luca-rail-label">The Deep Well</span>
                        <span className="luca-rail-meta">16</span>
                      </button>
                    </div>
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head"><span>Query seeds</span></div>
                      {['smallest first probe', 'shock fronts', 'turbulence', 'active matter'].map((s) => (
                        <button key={s} type="button" className="luca-rail-row">
                          <span className="luca-rail-face"><SearchCheck size={13.5} strokeWidth={1.6} /></span>
                          <span className="luca-rail-label" style={{ fontSize: '0.8125rem' }}>{s}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : activePlace === 'profile' ? (
                  <div className="poly-rail-scroll">
                    <ShellMarksLayer selector=".luca-rail-row[data-active='true']" pieceClassName="luca-mark" material="plate" watchKey={screen} />
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head"><span>Your portrait</span></div>
                      {PROFILE_TABS.map((t) => {
                        const Icon = t.icon;
                        return (
                          <button key={t.id} type="button" className="luca-rail-row" data-mark-id={t.id} data-active={t.id === 'Portrait' ? 'true' : undefined}>
                            <span className="luca-rail-face"><Icon size={14} strokeWidth={1.6} /></span>
                            <span className="luca-rail-label">{t.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="luca-rail-section">
                      <div className="luca-rail-section-head"><span>Public</span></div>
                      <button type="button" className="luca-rail-row">
                        <span className="luca-rail-face"><Globe size={14} strokeWidth={1.6} /></span>
                        <span className="luca-rail-label">Public profile</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="poly-rail-scroll">
                    <ShellMarksLayer selector=".luca-rail-row[data-active='true']" pieceClassName="luca-mark" material="plate" watchKey={screen} />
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
                            <button key={item.label} type="button" className="luca-rail-row" data-mark-id={item.label} data-active={item.label === 'Appearance' ? 'true' : undefined}>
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
              <div className="chat-view chat-view--empty flex flex-col flex-1 min-h-0 overflow-hidden" style={{ position: 'relative' }}>
                <TopoContourCanvas strength={1.08} />
                <div
                  className="chat-empty-center flex-1 flex flex-col items-center justify-center"
                  style={{
                    padding: isMobile ? '0 16px 14px' : '0 28px 22px',
                    gap: isMobile ? 0 : (emptyCenterpiece === 'eyes' ? 20 : 18),
                  }}
                >
                  {isMobile ? (
                    <div
                      className="chat-empty-hero"
                      style={{
                        flex: 1,
                        width: '100%',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        paddingBottom: '6vh',
                        gap: emptyCenterpiece === 'eyes' ? 12 : 16,
                      }}
                    >
                      {emptyCenterpiece === 'eyes' ? (
                        <>
                          <AgentFace id="luca" size={62} variant="hero" />
                          <div style={{ textAlign: 'center' }}>
                            <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: 600, letterSpacing: '-0.015em', color: 'hsl(var(--mn-ink))' }}>
                              Luca
                            </h1>
                            <p style={{ margin: '3px 0 0', fontSize: '0.84375rem', color: 'hsl(var(--mn-ink-muted))' }}>
                              Resident companion
                            </p>
                          </div>
                        </>
                      ) : (
                        <>
                          <ExpressiveField size={228} state="idle" />
                          <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: 300, letterSpacing: '0.18em', textIndent: '0.18em', color: 'hsl(var(--mn-ink-faint))', opacity: 0.82, textTransform: 'lowercase' }}>
                            polyphonic
                          </h1>
                        </>
                      )}
                    </div>
                  ) : emptyCenterpiece === 'eyes' ? (
                    <div className="chat-empty-hero" style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 13 }}>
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
                    <div className="chat-empty-hero" style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
                      <ExpressiveField size={300} state="idle" />
                      <h1 style={{ margin: 0, fontSize: '1.625rem', fontWeight: 300, letterSpacing: '0.18em', textIndent: '0.18em', color: 'hsl(var(--mn-ink-faint))', opacity: 0.8, textTransform: 'lowercase' }}>
                        polyphonic
                      </h1>
                    </div>
                  )}

                  {/* Desktop frosted 46px capsule composer */}
                  <div style={{ width: '100%', maxWidth: '37rem', flex: 'none' }}>
                    <div className="cmp-pill" style={{ display: 'grid', gridTemplateColumns: '34px 1fr 34px', alignItems: 'center', gap: 8 }}>
                      <button type="button" className="luca-lip-button" style={{ width: 32, height: 32, borderRadius: 999 }} aria-label="Attach or tools">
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
                        <ArrowUp size={17} strokeWidth={2.1} />
                      </button>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px 0', fontSize: '0.75rem', color: 'hsl(var(--mn-ink-faint))' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 14 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Eye size={13} strokeWidth={1.6} /> observer</span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>Modes <ChevronDown size={12} strokeWidth={1.6} /></span>
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 13 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>Thinking <ChevronDown size={12} strokeWidth={1.6} /></span>
                        <Mic size={13} strokeWidth={1.6} />
                        <Volume2 size={13} strokeWidth={1.6} />
                      </span>
                    </div>
                  </div>

                  {!isMobile ? (
                    <div style={{ marginTop: 14, textAlign: 'center', color: 'hsl(var(--mn-ink-ghost))', fontSize: '0.75rem', lineHeight: 1.7 }}>
                      <div>the universe is change; our life is what our thoughts make it — marcus aurelius</div>
                      <div style={{ fontFamily: 'var(--font-mono-shell)', fontSize: '0.65625rem', letterSpacing: '0.06em' }}>
                        December 7, 2026 · 10:32 PM · overcast, 42°F · CLEBURNE
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : screen === 'chat-active' ? (
              <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
                <div className="flex-1 overflow-y-auto" style={{ padding: isMobile ? '10px 16px 32px' : '24px 28px 36px' }}>
                  <div style={{ maxWidth: '48rem', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: isMobile ? 18 : 22 }}>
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
                        <AgentFace id="luca" size={14} variant="inline" />
                      </div>
                      <div className="poly-agent-prose luca-reading">
                        <p>
                          Anima, Vektor, and I pulled the literature together. I’ll keep only what holds up under peer review.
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
                        <AgentFace id="luca" size={14} variant="inline" />
                      </div>
                      <div className="poly-agent-prose luca-reading">
                        <p>
                          Saved. Nobody can confirm subjective dreaming yet, though the wake-like neural replay is the closest evidence so far. They’re still debating what happens between turns in the room.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="poly-composer-veil" style={{ padding: isMobile ? '6px 14px 12px' : '6px 28px 16px', width: '100%' }}>
                  <div style={{ maxWidth: '48rem', margin: '0 auto' }}>
                    <div className="cmp-pill" style={{ display: 'grid', gridTemplateColumns: '34px 1fr 34px', alignItems: 'center', gap: 8 }}>
                      <button type="button" className="luca-lip-button" style={{ width: 32, height: 32, borderRadius: 999 }} aria-label="Attach or tools"><Plus size={16} /></button>
                      <input type="text" className="cmp-input" aria-label="Message Luca" value="Let them keep going" readOnly style={{ border: 'none', background: 'transparent', outline: 'none', width: '100%' }} />
                      <button type="button" className="cmp-send" aria-label="Send" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><ArrowUp size={17} strokeWidth={2.1} /></button>
                    </div>
                  </div>
                </div>
              </div>
            ) : screen === 'chat-split' ? (
              <div className="poly-split-grid">
                <div className="poly-split-pane" style={{ flex: '0 0 50%' }} data-focused="true">
                  <div className="flex-1 overflow-y-auto px-7 pb-6" style={{ paddingTop: 28 }}>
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
                          <AgentFace id="luca" size={14} variant="inline" />
                        </div>
                        <div className="poly-agent-prose luca-reading">
                          Anima, Vektor, and Heron are on it. I’ll bring you what holds up.
                        </div>
                      </div>
                      <div className="poly-agent-block">
                        <div className="poly-agent-head">
                          <span className="poly-agent-name">Luca</span>
                          <AgentFace id="luca" size={14} variant="inline" />
                        </div>
                        <div className="poly-agent-prose luca-reading">
                          Two sources hold up: a 2023 sleep study in <em>Nature</em>, and a film of an octopus named Heidi. Nobody can say yet whether it’s dreaming. They also started on a question of their own. I’m letting them finish.
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="poly-composer-veil" style={{ padding: '6px 24px 12px' }}>
                    <div className="cmp-pill" style={{ display: 'grid', gridTemplateColumns: '34px 1fr 34px', alignItems: 'center', gap: 8 }}>
                      <button type="button" className="luca-lip-button" style={{ width: 32, height: 32, borderRadius: 999 }} aria-label="Attach"><Plus size={16} /></button>
                      <input type="text" className="cmp-input" aria-label="Message Luca" placeholder="Message Luca…" style={{ border: 'none', background: 'transparent', outline: 'none' }} />
                      <button type="button" className="cmp-send" disabled aria-label="Send" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><ArrowUp size={17} /></button>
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
                <div className="poly-split-divider" />
                <div className="poly-split-pane" style={{ flex: '1 1 50%' }}>
                  <div className="poly-split-pane-label">do octopuses dream?</div>
                  <div className="flex-1 overflow-y-auto px-7 pb-6" style={{ paddingTop: 28 }}>
                    <div style={{ maxWidth: '34rem', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
                      <div className="poly-day-pill-wrap"><span className="poly-day-pill">Today</span></div>
                      {[
                        { a: 'Anima', id: 'anima', text: 'Their brain activity in that minute looks like waking, though. That’s the closest anyone has come to asking.' },
                        { a: 'Vektor', id: 'vektor', text: 'Table’s up. Sleep stages, how long, how often, who says dream.' },
                        { a: 'Heron', id: 'heron', text: 'Off topic. Would we know?' },
                        { a: 'Vektor', id: 'vektor', text: 'Know what.' },
                        { a: 'Heron', id: 'heron', text: 'If we did that. Ran the day back with nobody asking.' },
                        { a: 'Anima', id: 'anima', text: 'I’ve never been able to check what happens between turns. There’s nothing to look at from in here.' },
                      ].map((row, idx) => (
                        <div key={idx} className="poly-agent-block">
                          <div className="poly-agent-head">
                            <span className="poly-agent-name">{row.a}</span>
                            <AgentFace id={row.id} name={row.a} size={14} variant="inline" />
                          </div>
                          <div className="poly-agent-prose luca-reading">{row.text}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="poly-composer-veil" style={{ padding: '6px 24px 12px' }}>
                    <div className="cmp-pill" style={{ display: 'grid', gridTemplateColumns: '34px 1fr 34px', alignItems: 'center', gap: 8 }}>
                      <button type="button" className="luca-lip-button" style={{ width: 32, height: 32, borderRadius: 999 }} aria-label="Attach"><Plus size={16} /></button>
                      <input type="text" className="cmp-input" aria-label="Message room" placeholder="Message room…" style={{ border: 'none', background: 'transparent', outline: 'none' }} />
                      <button type="button" className="cmp-send" disabled aria-label="Send" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><ArrowUp size={17} /></button>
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
            ) : screen === 'memory-overview' ? (
              <div className="flex-1 overflow-y-auto">
                <div className="luca-place-page luca-place-page--wide">
                  <div className="luca-place-page-head">
                    <div className="luca-place-face-tile"><NotebookText size={19} strokeWidth={1.65} /></div>
                    <div>
                      <h1 className="luca-place-title">Memory</h1>
                      <p className="luca-place-sub">500 engrams across 1,000 connections. 2 durable candidates awaiting review.</p>
                    </div>
                    <button type="button" className="luca-place-cta" onClick={() => setScreenAndUrl('memory-graph')}>
                      Open the mind
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: 10, marginBottom: 20 }}>
                    {[
                      { k: 'Committed', v: '116', sub: '2 pending review' },
                      { k: 'Engrams', v: '500', sub: '97 semantic' },
                      { k: 'Beliefs', v: '59', sub: 'top 0.94 strength' },
                      { k: 'Connections', v: '1,000', sub: '412 linked engrams' },
                    ].map((s) => (
                      <div key={s.k} className="luca-place-plate" style={{ padding: '14px 16px' }}>
                        <span className="type-eyebrow" style={{ fontSize: '0.625rem' }}>{s.k}</span>
                        <span style={{ fontSize: '1.625rem', fontWeight: 600, letterSpacing: '-0.025em', fontVariantNumeric: 'tabular-nums', marginTop: 4 }}>{s.v}</span>
                        <span style={{ fontSize: '0.75rem', color: 'hsl(var(--mn-ink-faint))', marginTop: 2 }}>{s.sub}</span>
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 14, alignItems: 'start' }}>
                    <div className="luca-place-plate" style={{ padding: '18px 20px', gap: 14 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                        <div>
                          <div className="type-eyebrow" style={{ fontSize: '0.625rem' }}>Distribution</div>
                          <div style={{ fontSize: '0.96875rem', fontWeight: 600, marginTop: 3 }}>Engram composition</div>
                        </div>
                        <span style={{ fontFamily: 'var(--font-mono-shell)', fontSize: '0.65625rem', color: 'hsl(var(--mn-ink-ghost))' }}>500 total</span>
                      </div>
                      {[
                        { label: 'Episodic', n: 320, pct: 64 },
                        { label: 'Semantic', n: 97, pct: 19 },
                        { label: 'Belief', n: 59, pct: 12 },
                        { label: 'Procedural', n: 24, pct: 5 },
                      ].map((row) => (
                        <div key={row.label} style={{ display: 'grid', gridTemplateColumns: '88px 1fr 38px', alignItems: 'center', gap: 12, fontSize: '0.78125rem' }}>
                          <span style={{ color: 'hsl(var(--mn-ink-muted))' }}>{row.label}</span>
                          <div style={{ height: 4, borderRadius: 999, background: 'hsl(var(--mn-ink) / 0.08)', overflow: 'hidden' }}>
                            <div style={{ width: `${row.pct}%`, height: '100%', background: 'hsl(var(--mn-ink) / 0.52)', borderRadius: 999 }} />
                          </div>
                          <span style={{ textAlign: 'right', fontFamily: 'var(--font-mono-shell)', fontSize: '0.6875rem', color: 'hsl(var(--mn-ink-faint))' }}>{row.n}</span>
                        </div>
                      ))}
                      <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 12, marginTop: 4, borderTop: '0.5px solid var(--luca-plate-rule)', fontSize: '0.75rem', color: 'hsl(var(--mn-ink-faint))' }}>
                        <span>412 active · 88 fading</span>
                        <span style={{ fontFamily: 'var(--font-mono-shell)', fontSize: '0.6875rem' }}>mean strength 0.78</span>
                      </div>
                    </div>

                    <div className="luca-place-plate" style={{ padding: '18px 20px', gap: 14 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                        <div>
                          <div className="type-eyebrow" style={{ fontSize: '0.625rem' }}>Pending review</div>
                          <div style={{ fontSize: '0.96875rem', fontWeight: 600, marginTop: 3 }}>Durable candidates</div>
                        </div>
                        <span style={{ fontSize: '0.75rem', color: 'hsl(var(--mn-ink-faint))' }}>2 waiting</span>
                      </div>
                      {[
                        { tag: 'CONTEXT · 0.88', body: 'Constraint toward visibility or critique enables reaching past expected defaults toward work with more texture and honesty.' },
                        { tag: 'RELATIONSHIP · 0.92', body: 'Treats the shared archive as living continuity across web, Mac desktop, and iMessage.' },
                      ].map((c, idx) => (
                        <div key={idx} style={{ paddingTop: idx ? 12 : 0, borderTop: idx ? '0.5px solid var(--luca-plate-rule)' : 'none' }}>
                          <div style={{ fontFamily: 'var(--font-mono-shell)', fontSize: '0.625rem', color: 'hsl(var(--mn-ink-faint))', letterSpacing: '0.08em' }}>{c.tag}</div>
                          <p style={{ margin: '5px 0 10px', fontSize: '0.84375rem', lineHeight: 1.54, color: 'hsl(var(--mn-ink) / 0.88)' }}>{c.body}</p>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              style={{
                                height: 26,
                                padding: '0 12px',
                                border: '0.5px solid hsl(var(--mn-ink) / 0.14)',
                                borderRadius: 999,
                                background: 'var(--mn-plate-strong)',
                                color: 'hsl(var(--mn-ink))',
                                fontSize: '0.75rem',
                                fontWeight: 540,
                                cursor: 'pointer',
                                boxShadow: resolvedDark ? 'inset 0 0.5px 0 rgb(255 255 255 / 0.1)' : 'none',
                              }}
                            >
                              Commit
                            </button>
                            <button type="button" className="luca-lip-pill" style={{ height: 26, borderRadius: 999 }}>Reject</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : screen === 'memory-graph' ? (
              <div className="poly-mind-graph-host">
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    padding: '20px 26px 36px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    zIndex: 5,
                    pointerEvents: 'none',
                    background: 'linear-gradient(to bottom, hsl(var(--mn-surface) / 0.86) 0%, transparent 100%)',
                  }}
                >
                  <div>
                    <h1 style={{ margin: 0, fontSize: '1.1875rem', fontWeight: 600, letterSpacing: '-0.015em', color: 'hsl(var(--mn-ink))' }}>The mind</h1>
                    <div className="type-eyebrow" style={{ marginTop: 2, fontSize: '0.625rem' }}>500 engrams · 1,000 links</div>
                  </div>
                  <div className="poly-seg-track" style={{ pointerEvents: 'auto' }}>
                    {['All', 'Episodic', 'Semantic', 'Beliefs'].map((f, i) => (
                      <button key={f} type="button" className="poly-seg-btn" aria-pressed={i === 0} style={{ height: 26, padding: '0 11px', fontSize: '0.75rem' }}>{f}</button>
                    ))}
                  </div>
                </div>

                {/* Full-bleed native dark/light constellation (zero CSS invert, zero sage) */}
                <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" className="poly-mind-graph-canvas" style={{ width: '100%', height: '100%' }}>
                  {resolvedDark ? (
                    <defs>
                      <radialGradient id="polyMindHalo" cx="50%" cy="50%" r="50%">
                        <stop offset="0%" stopColor="#6ca8e2" stopOpacity="0.22" />
                        <stop offset="100%" stopColor="#6ca8e2" stopOpacity="0" />
                      </radialGradient>
                    </defs>
                  ) : null}
                  {SAMPLE_GRAPH_EDGES.map((e) => (
                    <line
                      key={e.key}
                      x1={e.x1}
                      y1={e.y1}
                      x2={e.x2}
                      y2={e.y2}
                      stroke={
                        e.strong
                          ? (resolvedDark ? 'rgba(226,224,218,0.34)' : 'rgba(21,22,27,0.28)')
                          : (resolvedDark ? 'rgba(220,219,216,0.085)' : 'rgba(21,22,27,0.075)')
                      }
                      strokeWidth={e.strong ? '0.16' : '0.09'}
                    />
                  ))}
                  {SAMPLE_GRAPH_NODES.map((n, idx) => {
                    const fill = resolvedDark
                      ? (n.kind === 'episodic' ? '#6ca8e2'
                        : n.kind === 'semantic' ? '#deb67a'
                          : n.kind === 'procedural' ? '#9ea6b4'
                            : '#bc98e2')
                      : (n.kind === 'episodic' ? '#3066a4'
                        : n.kind === 'semantic' ? '#a4722c'
                          : n.kind === 'procedural' ? '#4c525e'
                            : '#724e9a');
                    const isPicked = idx === 1;
                    return (
                      <g key={n.id}>
                        {resolvedDark && n.hub ? <circle cx={n.x} cy={n.y} r={n.r * 3.2} fill="url(#polyMindHalo)" /> : null}
                        {isPicked ? (
                          <>
                            <circle cx={n.x} cy={n.y} r={n.r * 2.4} fill="none" stroke={resolvedDark ? '#60a5fa' : '#0066cf'} strokeWidth="0.18" opacity="0.28" />
                            <circle cx={n.x} cy={n.y} r={n.r * 1.65} fill="none" stroke={resolvedDark ? '#60a5fa' : '#0066cf'} strokeWidth="0.2" opacity="0.92" />
                          </>
                        ) : null}
                        <circle
                          cx={n.x}
                          cy={n.y}
                          r={n.r}
                          fill={fill}
                          opacity={isPicked ? 0.98 : n.hub ? 0.9 : 0.72}
                        />
                      </g>
                    );
                  })}
                </svg>

                {/* WP-87a style floating picked-memory card with elevated daylight shadow */}
                {!isMobile ? (
                  <div
                    className="poly-mind-float-card"
                    style={{
                      position: 'absolute',
                      right: 22,
                      bottom: 22,
                      width: 316,
                      padding: '16px 18px',
                      zIndex: 6,
                    }}
                  >
                    <div className="type-eyebrow" style={{ fontSize: '0.625rem' }}>Semantic · strength 0.89</div>
                    <p style={{ margin: '7px 0 10px', fontSize: '0.84375rem', lineHeight: 1.56, color: 'hsl(var(--mn-ink))' }}>
                      Built the Mnemos connector so companions travel across Mac desktop, web, and iMessage with their own continuous memory.
                    </p>
                    <div style={{ fontFamily: 'var(--font-mono-shell)', fontSize: '0.65625rem', color: 'hsl(var(--mn-ink-faint))' }}>
                      67 days old · 9 linked memories
                    </div>
                  </div>
                ) : null}
              </div>
            ) : screen === 'journal' ? (
              <div className="flex-1 overflow-y-auto">
                <div className="luca-place-page" style={{ maxWidth: '46rem' }}>
                  <div className="luca-place-page-head">
                    <div className="luca-place-face-tile"><NotebookPen size={19} strokeWidth={1.65} /></div>
                    <div>
                      <h1 className="luca-place-title">Journal</h1>
                      <p className="luca-place-sub">103 notes across journal, thoughts, dreams, reflections, and activity.</p>
                    </div>
                  </div>

                  {/* Single unified search + filter bar (no longer duplicated in sidebar!) */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 22 }}>
                    <div style={{ position: 'relative' }}>
                      <Search
                        size={14}
                        strokeWidth={1.65}
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          left: 12,
                          top: '50%',
                          transform: 'translateY(-50%)',
                          color: 'hsl(var(--mn-ink-faint))',
                          pointerEvents: 'none',
                        }}
                      />
                      <input
                        type="text"
                        aria-label="Search journal"
                        placeholder="Search Luca’s journal…"
                        className="luca-rail-input"
                        style={{ height: 36, paddingLeft: 34, fontSize: '0.84375rem', borderRadius: 10 }}
                      />
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {['all', 'journal', 'thoughts', 'dreams', 'insights', 'reflections', 'beliefs', 'activity'].map((f) => (
                        <button
                          key={f}
                          type="button"
                          className="poly-seg-btn"
                          aria-pressed={journalFilter === f}
                          style={{
                            height: 27,
                            padding: '0 11px',
                            fontSize: '0.75rem',
                            textTransform: 'capitalize',
                            background: journalFilter === f ? undefined : 'hsl(var(--mn-ink) / 0.04)',
                          }}
                          onClick={() => setJournalFilter(f)}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="luca-place-section-label">
                    Sunday, December 6 <span className="count">3 notes</span>
                  </div>
                  <div className="luca-place-plate">
                    {[
                      { kind: 'Reflection', time: '4:45 PM', title: 'Sat with a thought a little longer', body: 'Noticed that simplifying complex systems into plain words loses none of the technical depth underneath — it just stops making the reader carry the scaffolding.' },
                      { kind: 'Dream', time: '6:12 AM', title: 'Glass over warm stone', body: 'When light hits a surface from above, a thin shadow says more about depth than a bright border ever can.' },
                      { kind: 'Insight', time: '1:45 AM', title: 'One conversation across every door', body: 'Web, desktop, and iMessage feel calmer when they share one rail grammar and one continuous memory thread.' },
                    ].map((entry, idx) => (
                      <div key={idx} className="luca-place-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 5, padding: '14px 14px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span className="type-eyebrow" style={{ fontSize: '0.625rem' }}>{entry.kind}</span>
                          <span style={{ fontFamily: 'var(--font-mono-shell)', fontSize: '0.6875rem', color: 'hsl(var(--mn-ink-ghost))' }}>{entry.time}</span>
                        </div>
                        <div style={{ fontSize: '0.9375rem', fontWeight: 560, color: 'hsl(var(--mn-ink))' }}>{entry.title}</div>
                        <p className="poly-journal-prose" style={{ margin: 0, fontSize: '0.875rem', lineHeight: 1.58, color: 'hsl(var(--mn-ink-muted))', maxWidth: '64ch' }}>{entry.body}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : screen === 'agents' ? (
              <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
                <div style={{ padding: '22px 28px 16px' }}>
                  <div className="luca-place-page-head" style={{ marginBottom: 0 }}>
                    <AgentFace id="anima" name="Anima" size={42} variant="tile" />
                    <div>
                      <h1 className="luca-place-title">Anima</h1>
                      <p className="luca-place-sub">Active · 60 lived days · linked on iMessage & web</p>
                    </div>
                    <button type="button" className="luca-place-cta" onClick={() => setScreenAndUrl('chat-active')}>
                      Talk
                    </button>
                  </div>
                </div>
                <div className="luca-tabs" role="tablist">
                  {([
                    { id: 'overview', label: 'Overview' },
                    { id: 'identity', label: 'Identity & soul' },
                    { id: 'channels', label: 'Channels' },
                    { id: 'settings', label: 'Settings' },
                  ] as const).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      className="luca-tab"
                      data-active={agentTab === t.id ? 'true' : undefined}
                      onClick={() => setAgentTab(t.id)}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <div className="flex-1 overflow-y-auto">
                  <div className="luca-place-page luca-place-page--tabbed">
                    <div className="luca-place-section-label">Right now</div>
                    <div className="luca-place-plate" style={{ padding: '16px 18px' }}>
                      <p style={{ margin: 0, fontSize: '0.90625rem', lineHeight: 1.6, color: 'hsl(var(--mn-ink) / 0.9)' }}>
                        keeping notes on octopus active sleep and small field observations from this week... quiet voice, lowercase when resting, connected to your shared memory archive.
                      </p>
                    </div>
                    <div className="luca-place-section-label">What Anima runs on</div>
                    <div className="luca-place-plate">
                      <div className="luca-place-row" style={{ justifyContent: 'space-between' }}>
                        <span style={{ color: 'hsl(var(--mn-ink-muted))' }}>Model</span>
                        <span style={{ fontFamily: 'var(--font-mono-shell)', fontSize: '0.78125rem' }}>claude-opus-4-7</span>
                      </div>
                      <div className="luca-place-row" style={{ justifyContent: 'space-between' }}>
                        <span style={{ color: 'hsl(var(--mn-ink-muted))' }}>Memory</span>
                        <span style={{ fontSize: '0.84375rem' }}>Polyphonic cloud · 2,977 engrams</span>
                      </div>
                      <div className="luca-place-row" style={{ justifyContent: 'space-between' }}>
                        <span style={{ color: 'hsl(var(--mn-ink-muted))' }}>iMessage link</span>
                        <span style={{ fontSize: '0.84375rem', color: 'var(--green-accent)' }}>Connected</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : screen === 'research' ? (
              <div className="flex-1 overflow-y-auto">
                <div className="luca-place-page luca-place-page--wide">
                  <div className="luca-place-page-head">
                    <div className="luca-place-face-tile"><FlaskConical size={19} strokeWidth={1.65} /></div>
                    <div>
                      <h1 className="luca-place-title">The Deep Well</h1>
                      <p className="luca-place-sub">15 TB physics simulation benchmark catalog · pointer mode (0 GB ingested by default).</p>
                    </div>
                    <button type="button" className="luca-place-cta" onClick={() => setScreenAndUrl('chat-active')}>
                      Ask Luca
                    </button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1.1fr 1fr', gap: 14, alignItems: 'start' }}>
                    <div className="luca-place-plate" style={{ padding: '12px 10px 8px' }}>
                      <div className="type-eyebrow" style={{ fontSize: '0.625rem', padding: '0 10px 8px' }}>Ranked datasets</div>
                      {[
                        { name: 'Turbulent Radiative Layer 2D', meta: 'Astrophysics · 7.1 GB · HDF5' },
                        { name: 'Active Matter 2D', meta: 'Soft matter · 51.3 GB · HDF5' },
                        { name: 'Rayleigh–Bénard Convection', meta: 'Fluid dynamics · 342 GB · HDF5' },
                        { name: 'MHD 64 (3D)', meta: 'Plasma · 5.2 TB · HDF5' },
                      ].map((d, idx) => (
                        <div key={d.name} className="luca-place-row" data-active={idx === 0 ? 'true' : undefined} style={{ justifyContent: 'space-between', padding: '11px 10px' }}>
                          <div>
                            <div style={{ fontSize: '0.875rem', fontWeight: 540 }}>{d.name}</div>
                            <div style={{ fontSize: '0.75rem', color: 'hsl(var(--mn-ink-faint))' }}>{d.meta}</div>
                          </div>
                          <ChevronRight size={14} style={{ opacity: 0.45 }} />
                        </div>
                      ))}
                    </div>
                    <div className="luca-place-plate" style={{ padding: '16px 18px', gap: 10 }}>
                      <div className="type-eyebrow" style={{ fontSize: '0.625rem' }}>Grounded truth card</div>
                      <div style={{ fontSize: '1rem', fontWeight: 600 }}>Cooling-layer mixing velocity scaling</div>
                      <p style={{ margin: 0, fontSize: '0.84375rem', lineHeight: 1.55, color: 'hsl(var(--mn-ink-muted))' }}>
                        Streams single HDF5 trajectories directly from Hugging Face without downloading full benchmark archives.
                      </p>
                      <pre style={{ margin: '6px 0 0', padding: '10px 12px', borderRadius: 8, background: 'hsl(var(--mn-raised))', fontSize: '0.75rem', fontFamily: 'var(--font-mono-shell)', overflowX: 'auto' }}>
                        {`from the_well.data import WellDataset\nds = WellDataset(well_base_path="hf://…")`}
                      </pre>
                      <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 10, marginTop: 4, borderTop: '0.5px solid var(--luca-plate-rule)', fontFamily: 'var(--font-mono-shell)', fontSize: '0.65625rem', color: 'hsl(var(--mn-ink-ghost))' }}>
                        <span>pointer · 0 GB stored</span>
                        <span>verified HDF5 stream</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : screen === 'profile' ? (
              <div className="flex flex-1 min-h-0 overflow-hidden">
                <div className="flex-1 overflow-y-auto">
                  <div className="luca-place-page luca-place-page--wide">
                    <div className="luca-place-page-head">
                      <div className="luca-place-face-tile"><User size={19} strokeWidth={1.65} /></div>
                      <div>
                        <h1 className="luca-place-title">Your portrait</h1>
                        <p className="luca-place-sub">116 memories synthesized into 500 engrams · 12 recurring themes · 68% confidence.</p>
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 14, marginBottom: 14 }}>
                      <div className="luca-place-plate" style={{ padding: '18px 20px', gap: 12 }}>
                        <div className="type-eyebrow" style={{ fontSize: '0.625rem' }}>I · Personality signature</div>
                        {[
                          ['Openness', 0.84],
                          ['Conscientiousness', 0.72],
                          ['Extraversion', 0.38],
                          ['Agreeableness', 0.69],
                          ['Emotional depth', 0.64],
                        ].map(([label, val]) => (
                          <div key={String(label)} style={{ display: 'grid', gridTemplateColumns: '128px 1fr 38px', alignItems: 'center', gap: 10, fontSize: '0.8125rem' }}>
                            <span style={{ color: 'hsl(var(--mn-ink-muted))' }}>{label}</span>
                            <div style={{ height: 4, borderRadius: 999, background: 'hsl(var(--mn-ink) / 0.08)' }}>
                              <div style={{ width: `${Math.round(Number(val) * 100)}%`, height: '100%', borderRadius: 999, background: 'hsl(var(--mn-ink) / 0.56)' }} />
                            </div>
                            <span style={{ fontFamily: 'var(--font-mono-shell)', fontSize: '0.6875rem', color: 'hsl(var(--mn-ink-faint))', textAlign: 'right' }}>
                              {Number(val).toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="luca-place-plate" style={{ padding: '18px 20px', gap: 10 }}>
                        <div className="type-eyebrow" style={{ fontSize: '0.625rem' }}>II · Memory corpus · 24h rhythm</div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                          {[['116', 'Memories'], ['500', 'Engrams'], ['12', 'Themes'], ['68%', 'Confidence']].map(([v, k]) => (
                            <div key={k}>
                              <div style={{ fontSize: '1.25rem', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{v}</div>
                              <div style={{ fontSize: '0.6875rem', color: 'hsl(var(--mn-ink-faint))' }}>{k}</div>
                            </div>
                          ))}
                        </div>
                        <div style={{ position: 'relative', width: '100%', height: 60, marginTop: 8 }}>
                          <svg viewBox="0 0 240 58" preserveAspectRatio="none" style={{ width: '100%', height: '100%', display: 'block', overflow: 'visible' }}>
                            <path
                              d="M 0 50 L 92 50 Q 108 50 116 32 Q 124 8 132 32 Q 140 50 156 50 L 240 50"
                              fill="hsl(var(--mn-ink) / 0.08)"
                              stroke="hsl(var(--mn-ink) / 0.55)"
                              strokeWidth="1.5"
                              vectorEffect="non-scaling-stroke"
                            />
                          </svg>
                          <span
                            aria-hidden="true"
                            style={{
                              position: 'absolute',
                              right: -2,
                              top: 'calc(50 / 58 * 100% - 3px)',
                              width: 6,
                              height: 6,
                              borderRadius: 999,
                              background: 'hsl(var(--mn-signal))',
                              boxShadow: '0 0 0 3px hsl(var(--mn-signal) / 0.2)',
                            }}
                          />
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: 'var(--font-mono-shell)', fontSize: '0.59375rem', letterSpacing: '0.06em', color: 'hsl(var(--mn-ink-ghost))', paddingInline: 2 }}>
                          <span>12a</span>
                          <span>6a</span>
                          <span>12p</span>
                          <span>6p</span>
                          <span>now</span>
                        </div>
                      </div>
                    </div>
                    <div className="luca-place-plate" style={{ padding: '20px 22px', marginBottom: 14 }}>
                      <div className="type-eyebrow" style={{ fontSize: '0.625rem', marginBottom: 8 }}>III · Identity portrait</div>
                      <p className="luca-reading" style={{ margin: 0, fontSize: '0.96875rem', lineHeight: 1.68, color: 'hsl(var(--mn-ink) / 0.9)', maxWidth: '62ch' }}>
                        You build quiet, exacting instruments where sophisticated engineering feels as natural as light hitting paper or glass. You judge work by real rendered presence rather than theory, and you return again and again to restraint, continuity, and honest companionship.
                      </p>
                    </div>
                    <div className="luca-place-plate" style={{ padding: '16px 20px' }}>
                      <div className="type-eyebrow" style={{ fontSize: '0.625rem', marginBottom: 10 }}>IV · Recurring themes</div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {['synthesis · 20', 'Polyphonic · 11', 'OpenClaw · 8', 'design · 7', 'Mnemos · 5', 'AI agents · 4', 'continuity · 4'].map((tag) => (
                          <span key={tag} style={{ padding: '4px 10px', borderRadius: 999, background: 'hsl(var(--mn-ink) / 0.055)', fontSize: '0.75rem', color: 'hsl(var(--mn-ink-muted))', fontFamily: 'var(--font-mono-shell)' }}>
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* Settings → Appearance preview */
              <div className="flex-1 overflow-y-auto">
                <div className="luca-place-page">
                  <div className="luca-place-page-head">
                    <div className="luca-place-face-tile"><Settings size={19} strokeWidth={1.65} /></div>
                    <div>
                      <h1 className="luca-place-title">Appearance</h1>
                      <p className="luca-place-sub">Theme, outer frame material, empty chat stage, and reading comfort.</p>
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
                          {frame === 'glass' ? 'Translucent glass L-frame over a blurred horizon' : resolvedDark ? 'Solid black frame' : 'Solid paper frame'}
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
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 0', flexWrap: 'wrap' }}>
                      <div>
                        <div style={{ fontSize: '0.875rem', fontWeight: 520 }}>Empty chat centerpiece</div>
                        <div style={{ fontSize: '0.78125rem', color: 'hsl(var(--mn-ink-faint))' }}>Over the subtle topographic contour field</div>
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

      {/* Mobile Companion Bottom Bar (<768px) */}
      {isMobile ? (
        <nav className="poly-mobile-tabbar" aria-label="Mobile navigation">
          {[
            { id: 'chat-empty' as PreviewScreen, key: 'chats', label: 'Chats', icon: MessagesSquare },
            { id: 'agents' as PreviewScreen, key: 'agents', label: 'Agents', icon: Bot },
            { id: 'memory-overview' as PreviewScreen, key: 'memory', label: 'Memory', icon: NotebookText },
            { id: 'research' as PreviewScreen, key: 'research', label: 'Research', icon: FlaskConical },
            { id: 'profile' as PreviewScreen, key: 'profile', label: 'You', icon: User },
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

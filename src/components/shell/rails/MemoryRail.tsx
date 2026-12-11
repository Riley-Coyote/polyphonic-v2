import '@/styles/mnemos-notebook.css';
import { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Bookmark,
  ChevronDown,
  Download,
  FileText,
  HelpCircle,
  LayoutGrid,
  ListEnd,
  MoonStar,
  NotebookPen,
  Scale,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Users,
  Waypoints,
  type LucideIcon,
} from 'lucide-react';
import {
  formatRoomCount,
  isMnemosRoom,
  isUnreadNote,
  railStateLine,
  type NotebookBundle,
} from '@/lib/mnemos';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useViewTabStore } from '@/stores/viewTabStore';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useNotebookData } from '@/components/memory/notebook/useNotebookData';
import type { MnemosShellRoom } from '@/components/memory/notebook/MnemosNotebookShell';
import { AgentFace } from '../AgentFace';
import { ShellMarksLayer } from '../ShellMarks';

interface RailRoomDef {
  id: MnemosShellRoom;
  label: string;
  icon: LucideIcon;
}

const PRIMARY_ROOMS: readonly RailRoomDef[] = [
  { id: 'glance', label: 'At a glance', icon: LayoutGrid },
  { id: 'mind', label: 'The mind', icon: Waypoints },
  { id: 'log', label: 'Log', icon: ScrollText },
  { id: 'memories', label: 'Memories', icon: Bookmark },
  { id: 'shared', label: 'Shared', icon: Users },
  { id: 'beliefs', label: 'Beliefs', icon: Scale },
  { id: 'questions', label: 'Questions', icon: HelpCircle },
  { id: 'journal', label: 'Journal', icon: NotebookPen },
  { id: 'notes', label: 'Notes', icon: FileText },
  { id: 'carrying', label: 'Carrying forward', icon: ListEnd },
  { id: 'hours', label: 'Hours', icon: MoonStar },
];

const EXTRA_ROOMS: readonly RailRoomDef[] = [
  { id: 'digest', label: 'Daily digest', icon: Sparkles },
  { id: 'imports', label: 'Imports', icon: Download },
];

export interface MemoryRailProps {
  /** Optional pre-built bundle for offline preview harnesses. */
  bundle?: NotebookBundle;
  /** Optional controlled active room for preview harnesses. */
  activeRoom?: MnemosShellRoom;
  /** Optional controlled room callback for preview harnesses. */
  onSelectRoom?: (room: MnemosShellRoom) => void;
  /** Optional display name override for preview harnesses. */
  agentName?: string;
}

export function resolveMnemosRoomFromLocation(
  pathname: string,
  search: string,
): MnemosShellRoom {
  if (pathname.startsWith('/import')) return 'imports';
  if (pathname.startsWith('/journal') || pathname.startsWith('/notebook')) {
    return 'journal';
  }
  const params = new URLSearchParams(search);
  const rawRoom = params.get('room');
  if (rawRoom === 'digest' || rawRoom === 'imports') return rawRoom;
  if (isMnemosRoom(rawRoom)) return rawRoom;

  if (pathname.startsWith('/mind')) {
    const tab = (params.get('tab') ?? '').toLowerCase();
    if (tab === 'beliefs') return 'beliefs';
    if (tab === 'activity') return 'log';
    if (tab === 'dreams') return 'hours';
    return 'mind';
  }

  if (params.get('mode') === 'digest') return 'digest';
  const legacyTab = (params.get('tab') ?? '').toLowerCase();
  if (legacyTab === 'graph') return 'mind';
  if (legacyTab === 'engrams') return 'memories';
  if (legacyTab === 'beliefs') return 'beliefs';
  if (legacyTab === 'imports') return 'imports';
  if (legacyTab === 'settings') return 'settings';
  return 'glance';
}

/**
 * Unified beta.14 Mnemos rail — single calm sidebar matching `01-board-dark.png`
 * and `02-board-light.png`.
 *
 * Zero-count rule (WP-87a D7): prints NO count when count is 0 or unknown.
 * Plain third-person vocabulary only.
 */
export function MemoryRail({
  bundle: overrideBundle,
  activeRoom: controlledRoom,
  onSelectRoom,
  agentName: overrideName,
}: MemoryRailProps = {}) {
  const navigate = useNavigate();
  const location = useLocation();

  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const availableAgents = useAgentScopeStore((s) => s.availableAgents);
  const setActiveAgent = useAgentScopeStore((s) => s.setActiveAgent);

  const setMemoryTab = useViewTabStore((s) => s.setMemoryTab);
  const setMnemosMode = useViewTabStore((s) => s.setMnemosMode);

  const [scopeOpen, setScopeOpen] = useState(false);

  const activeAgent =
    availableAgents.find((a) => a.id === activeAgentId) ??
    availableAgents[0] ?? { id: 'luca', name: 'Luca' };

  const resolvedName = overrideName ?? activeAgent.name;

  const { bundle, importCount } = useNotebookData({
    agentId: activeAgent.id,
    agentName: resolvedName,
    overrideBundle,
  });

  const activeRoom =
    controlledRoom ??
    resolveMnemosRoomFromLocation(location.pathname, location.search);

  const { life, pendingCandidatesCount, digestCount } = bundle;
  const reach = life.memory.states.active + life.memory.states.dormant;

  const stateLine = useMemo(() => railStateLine(life), [life]);
  const compactStateLine = useMemo(
    () =>
      stateLine
        .replace(/\ba dream ended\b/i, 'dreamt')
        .replace(/\ban hour to (?:themselves|itself) ended\b/i, 'quiet hour')
        .replace(/\ban hour of theirs ended\b/i, 'quiet hour')
        .replace(/\ban hour together ended\b/i, 'shared hour')
        .replace(/(\d+(?:\.\d+)?)\s*(min|h|d)\s+ago\b/g, '$1$2\u00A0ago')
        .replace(/\b(\d+)\s+(days?)\s+ago\b/g, '$1\u00A0$2\u00A0ago')
        .replace(/\ba\s+day\s+ago\b/g, 'a\u00A0day\u00A0ago'),
    [stateLine],
  );
  const stateTitle = /^cold\b/i.test(stateLine)
    ? 'Quiet since their last reflection hour'
    : stateLine || undefined;

  const hasUnreadNotes = useMemo(
    () => life.notes.some((n) => isUnreadNote(n)),
    [life.notes],
  );

  const countsByRoom: Partial<Record<MnemosShellRoom, string | undefined>> = {
    memories: formatRoomCount(reach),
    shared: formatRoomCount(life.shared.rows.length),
    beliefs: formatRoomCount(life.beliefs.length),
    questions: formatRoomCount(life.questions.open + pendingCandidatesCount),
    journal: formatRoomCount(life.journal.length),
    notes: formatRoomCount(life.notes.length),
    carrying: formatRoomCount(life.handoffs.length),
    hours: formatRoomCount(life.hours.length),
    digest: formatRoomCount(digestCount),
    imports: formatRoomCount(importCount),
  };

  const goRoom = (room: MnemosShellRoom) => {
    if (onSelectRoom) {
      onSelectRoom(room);
      return;
    }
    if (room === 'digest') {
      setMnemosMode('digest');
      navigate('/memory?room=digest');
      return;
    }
    setMnemosMode('browse');
    if (room === 'mind') setMemoryTab('Graph');
    else if (room === 'memories') setMemoryTab('Engrams');
    else if (room === 'beliefs') setMemoryTab('Beliefs');
    else if (room === 'imports') setMemoryTab('Imports');
    else if (room === 'settings') setMemoryTab('Settings');
    else setMemoryTab('Memories');

    if (room === 'glance') {
      navigate('/memory?room=glance');
    } else {
      navigate(`/memory?room=${room}`);
    }
  };

  const displayName = life.identity.agentName || life.identity.name || resolvedName;

  const renderRow = (item: RailRoomDef) => {
    const Icon = item.icon;
    const isActive = activeRoom === item.id;
    const count = countsByRoom[item.id];
    const showUnread = item.id === 'notes' && hasUnreadNotes && !count;
    return (
      <button
        key={item.id}
        type="button"
        className="luca-rail-row"
        data-mark-id={`mnemos-${item.id}`}
        data-active={isActive ? 'true' : undefined}
        onClick={() => goRoom(item.id)}
        data-testid={`memory-rail-${item.id}`}
      >
        <span className="luca-rail-face" data-face="icon">
          <Icon size={15} strokeWidth={1.6} aria-hidden="true" />
        </span>
        <span className="luca-rail-label">{item.label}</span>
        {showUnread ? (
          <span
            className="poly-mnemos-rail-dot"
            aria-label="Unread notes"
          />
        ) : null}
        {count ? (
          <span className="poly-mnemos-rail-count" data-luca-count="">
            {count}
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <div className="poly-mnemos-rail" data-testid="memory-rail">
      <div className="poly-mnemos-rail-scroll">
        <ShellMarksLayer
          selector=".luca-rail-row[data-active='true']"
          pieceClassName="luca-mark"
          material="plate"
          watchKey={`${activeRoom}:${activeAgent.id}`}
        />

        {/* Mind switcher + warmth status line */}
        <div className="poly-mnemos-rail-head">
          <Popover open={scopeOpen} onOpenChange={setScopeOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="poly-mnemos-rail-mind"
                aria-expanded={scopeOpen}
                data-testid="memory-rail-mind-switcher"
              >
                <span className="poly-mnemos-rail-mind-name">{displayName}</span>
                <span className="poly-mnemos-rail-mind-state" title={stateTitle}>
                  {compactStateLine}
                </span>
                <ChevronDown
                  size={14}
                  className="poly-mnemos-rail-mind-chev"
                  aria-hidden="true"
                />
              </button>
            </PopoverTrigger>
            {availableAgents.length > 0 ? (
              <PopoverContent
                side="bottom"
                align="start"
                sideOffset={4}
                className="luca-avatar-menu p-1.5 border-0"
                style={{ width: 204 }}
              >
                {availableAgents.map((agent) => (
                  <button
                    key={agent.id}
                    type="button"
                    className="luca-avatar-menu__item"
                    style={
                      agent.id === activeAgent.id
                        ? {
                            background: 'hsl(var(--mn-ink) / 0.08)',
                            color: 'hsl(var(--mn-ink))',
                          }
                        : undefined
                    }
                    onClick={() => {
                      setActiveAgent(agent.id);
                      setScopeOpen(false);
                    }}
                  >
                    <AgentFace id={agent.id} name={agent.name} size={16} />
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {agent.name}
                    </span>
                  </button>
                ))}
              </PopoverContent>
            ) : null}
          </Popover>
        </div>

        {/* Primary Mnemos notebook rooms */}
        <nav className="poly-mnemos-rail-nav" aria-label="Mnemos rooms">
          {PRIMARY_ROOMS.map(renderRow)}
          <div className="poly-mnemos-rail-gap" aria-hidden="true" />
          {EXTRA_ROOMS.map(renderRow)}
        </nav>

        {/* Pinned footer: Settings */}
        <div className="poly-mnemos-rail-foot">
          {renderRow({
            id: 'settings',
            label: 'Settings',
            icon: SlidersHorizontal,
          })}
        </div>
      </div>
    </div>
  );
}

export default MemoryRail;

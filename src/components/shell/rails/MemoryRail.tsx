import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bookmark,
  Brain,
  ChevronDown,
  Download,
  LayoutGrid,
  MoonStar,
  NotebookPen,
  Scale,
  Search,
  Settings2,
  Sparkles,
  Sun,
  Waypoints,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useMemoryStore } from '@/stores/memoryStore';
import { useMemoryCandidatesStore } from '@/stores/memoryCandidatesStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { usePaletteStore } from '@/stores/paletteStore';
import { useViewTabStore, type MemoryTab, type MindTab } from '@/stores/viewTabStore';
import { formatShortcut } from '@/stores/shellStore';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { AgentFace } from '../AgentFace';
import { ShellMarksLayer } from '../ShellMarks';

const MIND_STREAMS: Array<{ id: MindTab; label: string; icon: React.ComponentType<{ size?: number; strokeWidth?: number }> }> = [
  { id: 'Overview', label: 'Overview', icon: Brain },
  { id: 'Thoughts', label: 'Thoughts', icon: Sparkles },
  { id: 'Dreams', label: 'Dreams', icon: MoonStar },
  { id: 'Reflections', label: 'Reflections', icon: Sun },
  { id: 'Activity', label: 'Activity log', icon: Activity },
];

export function MemoryRail() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);

  const memories = useMemoryStore((s) => s.memories);
  const engrams = useMemoryStore((s) => s.engrams);
  const beliefs = useMemoryStore((s) => s.beliefs);
  const connections = useMemoryStore((s) => s.connections);
  const loadAll = useMemoryStore((s) => s.loadAll);

  const candidates = useMemoryCandidatesStore((s) => s.items);
  const loadCandidates = useMemoryCandidatesStore((s) => s.load);

  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const availableAgents = useAgentScopeStore((s) => s.availableAgents);
  const setActiveAgent = useAgentScopeStore((s) => s.setActiveAgent);

  const memoryTab = useViewTabStore((s) => s.memoryTab);
  const setMemoryTab = useViewTabStore((s) => s.setMemoryTab);
  const mnemosMode = useViewTabStore((s) => s.mnemosMode);
  const setMnemosMode = useViewTabStore((s) => s.setMnemosMode);
  const mindTab = useViewTabStore((s) => s.mindTab);
  const setMindTab = useViewTabStore((s) => s.setMindTab);

  const setPaletteOpen = usePaletteStore((s) => s.setOpen);
  const setPaletteScope = usePaletteStore((s) => s.setScope);

  const [scopeOpen, setScopeOpen] = useState(false);
  const [importCount, setImportCount] = useState<number | null>(null);

  useEffect(() => {
    if (!user?.id) return;
    void loadAll(user.id, activeAgentId);
    void loadCandidates(user.id, activeAgentId);
    let cancelled = false;
    void (async () => {
      try {
        const { count } = await supabase
          .from('chat_imports')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', user.id);
        if (!cancelled && typeof count === 'number') setImportCount(count);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, activeAgentId, loadAll, loadCandidates]);

  const counts = useMemo(() => {
    const activeEngrams = engrams.filter(
      (e) => e.state === 'active' || e.state === 'consolidating',
    ).length;
    return {
      memories: memories.length,
      engrams: activeEngrams,
      beliefs: beliefs.length,
      connections: connections.length,
      candidates: candidates.length,
    };
  }, [memories, engrams, beliefs, connections, candidates]);

  const activeAgent = availableAgents.find((a) => a.id === activeAgentId) ?? availableAgents[0] ?? { id: 'luca', name: 'Luca' };
  const path = location.pathname;
  const onMemory = path.startsWith('/memory');
  const onJournal = path.startsWith('/journal') || path.startsWith('/notebook');
  const onMind = path.startsWith('/mind');
  const onImport = path.startsWith('/import');

  const goMemoryTab = (tab: MemoryTab, mode: 'browse' | 'digest' = 'browse') => {
    setMnemosMode(mode);
    setMemoryTab(tab);
    const params = new URLSearchParams();
    if (mode === 'digest') params.set('mode', 'digest');
    else params.set('tab', tab.toLowerCase());
    navigate(`/memory?${params.toString()}`);
  };

  const goMindTab = (tab: MindTab) => {
    setMindTab(tab);
    navigate(`/mind?tab=${tab.toLowerCase()}`);
  };

  const openMemorySearch = () => {
    setPaletteScope('memory');
    setPaletteOpen(true);
  };

  const shortcut = formatShortcut('⌘K', 'Ctrl+K');

  return (
    <>
      <div className="poly-rail-scroll" data-testid="memory-rail">
        <ShellMarksLayer
          selector=".luca-rail-row[data-active='true']"
          pieceClassName="luca-mark"
          material="plate"
          watchKey={`${path}:${memoryTab}:${mnemosMode}:${mindTab}:${activeAgentId}`}
        />

        {/* Mind switcher (desktop MnemosRailMind grammar) */}
        <div style={{ marginBottom: 8 }}>
          <Popover open={scopeOpen} onOpenChange={setScopeOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="luca-rail-row"
                data-main="true"
                style={{
                  height: 32,
                  background: 'hsl(var(--mn-ink) / 0.04)',
                  padding: '0 8px',
                }}
              >
                <span className="luca-rail-face">
                  <AgentFace id={activeAgent.id} name={activeAgent.name} size={18} />
                </span>
                <span className="luca-rail-label">{activeAgent.name}</span>
                <ChevronDown size={13} style={{ color: 'hsl(var(--mn-ink-faint))' }} />
              </button>
            </PopoverTrigger>
            <PopoverContent
              side="bottom"
              align="start"
              sideOffset={6}
              className="luca-avatar-menu p-1.5 border-0"
              style={{ width: 204 }}
            >
              {availableAgents.map((agent) => (
                <button
                  key={agent.id}
                  type="button"
                  className="luca-avatar-menu__item"
                  style={
                    agent.id === activeAgentId
                      ? { background: 'hsl(var(--mn-ink) / 0.08)', color: 'hsl(var(--mn-ink))' }
                      : undefined
                  }
                  onClick={() => {
                    setActiveAgent(agent.id);
                    setScopeOpen(false);
                  }}
                >
                  <AgentFace id={agent.id} name={agent.name} size={16} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {agent.name}
                  </span>
                </button>
              ))}
            </PopoverContent>
          </Popover>
        </div>

        {/* Real interactive Search button (replaces old dummy div!) */}
        <button
          type="button"
          className="luca-rail-search-btn"
          onClick={openMemorySearch}
          data-testid="memory-rail-search"
        >
          <Search size={13} strokeWidth={1.7} />
          <span>Search memory…</span>
          <kbd>{shortcut}</kbd>
        </button>

        {/* SUBSTRATE (Mnemos) */}
        <div className="luca-rail-section">
          <div className="luca-rail-section-head">
            <span>Mnemos</span>
          </div>

          <button
            type="button"
            className="luca-rail-row"
            data-mark-id="mem-overview"
            data-active={onMemory && mnemosMode === 'browse' && memoryTab === 'Memories' ? 'true' : undefined}
            onClick={() => goMemoryTab('Memories')}
          >
            <span className="luca-rail-face"><LayoutGrid size={15} strokeWidth={1.6} /></span>
            <span className="luca-rail-label">At a glance</span>
            {counts.candidates > 0 ? (
              <span className="luca-rail-pill-count">{counts.candidates}</span>
            ) : (
              <span className="luca-rail-meta">{counts.memories}</span>
            )}
          </button>

          <button
            type="button"
            className="luca-rail-row"
            data-mark-id="mem-graph"
            data-active={onMemory && mnemosMode === 'browse' && memoryTab === 'Graph' ? 'true' : undefined}
            onClick={() => goMemoryTab('Graph')}
          >
            <span className="luca-rail-face"><Waypoints size={15} strokeWidth={1.6} /></span>
            <span className="luca-rail-label">The mind</span>
            <span className="luca-rail-meta">{counts.engrams}</span>
          </button>

          <button
            type="button"
            className="luca-rail-row"
            data-mark-id="mem-engrams"
            data-active={onMemory && mnemosMode === 'browse' && memoryTab === 'Engrams' ? 'true' : undefined}
            onClick={() => goMemoryTab('Engrams')}
          >
            <span className="luca-rail-face"><Bookmark size={15} strokeWidth={1.6} /></span>
            <span className="luca-rail-label">Engrams</span>
            <span className="luca-rail-meta">{counts.engrams}</span>
          </button>

          <button
            type="button"
            className="luca-rail-row"
            data-mark-id="mem-beliefs"
            data-active={onMemory && mnemosMode === 'browse' && memoryTab === 'Beliefs' ? 'true' : undefined}
            onClick={() => goMemoryTab('Beliefs')}
          >
            <span className="luca-rail-face"><Scale size={15} strokeWidth={1.6} /></span>
            <span className="luca-rail-label">Beliefs</span>
            <span className="luca-rail-meta">{counts.beliefs}</span>
          </button>

          <button
            type="button"
            className="luca-rail-row"
            data-mark-id="mem-digest"
            data-active={onMemory && mnemosMode === 'digest' ? 'true' : undefined}
            onClick={() => goMemoryTab('Memories', 'digest')}
          >
            <span className="luca-rail-face"><Sparkles size={15} strokeWidth={1.6} /></span>
            <span className="luca-rail-label">Daily digest</span>
          </button>
        </div>

        {/* NOTEBOOK (Journal — single unified filter row inside the page!) */}
        <div className="luca-rail-section">
          <div className="luca-rail-section-head">
            <span>Notebook</span>
          </div>

          <button
            type="button"
            className="luca-rail-row"
            data-mark-id="journal-all"
            data-active={onJournal ? 'true' : undefined}
            onClick={() => navigate('/journal')}
          >
            <span className="luca-rail-face"><NotebookPen size={15} strokeWidth={1.6} /></span>
            <span className="luca-rail-label">Journal</span>
          </button>
        </div>

        {/* INNER LIFE (Mind streams) */}
        <div className="luca-rail-section">
          <div className="luca-rail-section-head">
            <span>Inner life</span>
          </div>

          {MIND_STREAMS.map((stream) => {
            const Icon = stream.icon;
            const active = onMind && mindTab === stream.id;
            return (
              <button
                key={stream.id}
                type="button"
                className="luca-rail-row"
                data-mark-id={`mind-${stream.id}`}
                data-active={active ? 'true' : undefined}
                onClick={() => goMindTab(stream.id)}
              >
                <span className="luca-rail-face"><Icon size={15} strokeWidth={1.6} /></span>
                <span className="luca-rail-label">{stream.label}</span>
              </button>
            );
          })}
        </div>

        {/* STORAGE & IMPORTS (always reachable in every mode — Cloud vs My Mac switch!) */}
        <div className="luca-rail-section">
          <div className="luca-rail-section-head">
            <span>Storage</span>
          </div>

          <button
            type="button"
            className="luca-rail-row"
            data-mark-id="mem-imports"
            data-active={(onMemory && mnemosMode === 'browse' && memoryTab === 'Imports') || onImport ? 'true' : undefined}
            onClick={() => goMemoryTab('Imports')}
          >
            <span className="luca-rail-face"><Download size={15} strokeWidth={1.6} /></span>
            <span className="luca-rail-label">Imports</span>
            {importCount !== null ? (
              <span className="luca-rail-meta">{importCount}</span>
            ) : null}
          </button>

          <button
            type="button"
            className="luca-rail-row"
            data-mark-id="mem-settings"
            data-active={onMemory && mnemosMode === 'browse' && memoryTab === 'Settings' ? 'true' : undefined}
            onClick={() => goMemoryTab('Settings')}
          >
            <span className="luca-rail-face"><Settings2 size={15} strokeWidth={1.6} /></span>
            <span className="luca-rail-label">Cloud & Mac</span>
          </button>
        </div>
      </div>

      <div className="poly-rail-foot">
        <div className="poly-rail-foot-stat">
          <span>Engrams</span>
          <strong>{counts.engrams}</strong>
        </div>
        <div className="poly-rail-foot-stat">
          <span>Links</span>
          <strong>{counts.connections}</strong>
        </div>
        {counts.candidates > 0 ? (
          <div className="poly-rail-foot-stat">
            <span>Pending review</span>
            <strong>{counts.candidates}</strong>
          </div>
        ) : null}
      </div>
    </>
  );
}

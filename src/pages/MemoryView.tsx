/**
 * MemoryView — renders the beta.14 + MCP Notebook `MnemosNotebookShell` in
 * `'desktop'` shell mode (`?room=` & `?id=`), and preserves the original
 * classic Round-2 Memory router untouched when `shellVersion === 'classic'`.
 */
import { useCallback, useEffect } from 'react';
import '@/styles/workspace-features.css';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import { useMemoryStore } from '@/stores/memoryStore';
import { useViewTabStore, type MemoryTab } from '@/stores/viewTabStore';
import { useShellStore } from '@/stores/shellStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { MobileSubTabs } from '@/components/shell/MobileSubTabs';
import { resolveMnemosRoomFromLocation } from '@/components/shell/rails/MemoryRail';
import {
  MnemosNotebookShell,
  type MnemosShellRoom,
} from '@/components/memory/notebook/MnemosNotebookShell';
import GraphTab from '@/components/memory/GraphTab';
import EngramsTab from '@/components/memory/EngramsTab';
import BeliefsTab from '@/components/memory/BeliefsTab';
import ImportsTab from '@/components/memory/ImportsTab';
import MemorySettingsPanel from '@/components/memory/MemorySettingsPanel';
import MnemosOverview from '@/components/memory/MnemosOverview';
import MnemosModeToggle from '@/components/memory/MnemosModeToggle';
import DailyDigest from '@/components/memory/DailyDigest';

const MOBILE_MEMORY_TABS: Array<{ id: string; label: string }> = [
  { id: 'Memories', label: 'At a glance' },
  { id: 'Graph', label: 'The mind' },
  { id: 'Engrams', label: 'Engrams' },
  { id: 'Beliefs', label: 'Beliefs' },
  { id: 'digest', label: 'Digest' },
  { id: 'journal', label: 'Journal' },
  { id: 'Imports', label: 'Imports' },
  { id: 'Settings', label: 'Cloud & Mac' },
];

function DesktopMemoryView() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const setLip = useShellStore((s) => s.setLip);
  const clearLip = useShellStore((s) => s.clearLip);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const activeAgentName = useAgentScopeStore(
    (s) => s.availableAgents.find((a) => a.id === s.activeAgentId)?.name ?? 'Luca',
  );

  const room = resolveMnemosRoomFromLocation(location.pathname, location.search);
  const selectedItemId = searchParams.get('id');

  useEffect(() => {
    const ownerPath = location.pathname;
    setLip({
      title: 'Mnemos',
      ownerPath,
    });
    return () => {
      if (useShellStore.getState().lip.ownerPath === ownerPath) {
        clearLip();
      }
    };
  }, [location.pathname, setLip, clearLip]);

  const handleRoomChange = useCallback(
    (nextRoom: MnemosShellRoom, itemId?: string | null) => {
      const next = new URLSearchParams();
      next.set('room', nextRoom);
      if (itemId) next.set('id', itemId);
      navigate(`/memory?${next.toString()}`, {
        replace: nextRoom === room,
      });
    },
    [navigate, room],
  );

  return (
    <MnemosNotebookShell
      room={room}
      onRoomChange={handleRoomChange}
      agentId={activeAgentId}
      agentName={activeAgentName}
      selectedItemId={selectedItemId}
    />
  );
}

const CLASSIC_TAB_BY_PARAM: Record<string, MemoryTab> = {
  memories: 'Memories',
  overview: 'Memories',
  engrams: 'Engrams',
  beliefs: 'Beliefs',
  graph: 'Graph',
  imports: 'Imports',
  settings: 'Settings',
};

function ClassicMemoryView() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const activeTab = useViewTabStore((s) => s.memoryTab);
  const setMemoryTab = useViewTabStore((s) => s.setMemoryTab);
  const mode = useViewTabStore((s) => s.mnemosMode);
  const setMnemosMode = useViewTabStore((s) => s.setMnemosMode);
  const setLip = useShellStore((s) => s.setLip);
  const clearLip = useShellStore((s) => s.clearLip);
  const user = useAuthStore((s) => s.user);
  const loadAll = useMemoryStore((s) => s.loadAll);
  const loadErrors = useMemoryStore((s) => s.loadErrors);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const activeAgentName = useAgentScopeStore(
    (s) => s.availableAgents.find((a) => a.id === s.activeAgentId)?.name ?? 'Luca',
  );
  const loadErrorEntries = Object.entries(loadErrors);
  const isFullBleedGraph = mode === 'browse' && activeTab === 'Graph';

  const urlMode = searchParams.get('mode')?.toLowerCase() ?? null;
  const urlTab = searchParams.get('tab')?.toLowerCase() ?? null;

  useEffect(() => {
    if (urlMode === 'digest') {
      setMnemosMode('digest');
      return;
    }
    if (urlMode === 'browse') {
      setMnemosMode('browse');
    }
    if (urlTab && CLASSIC_TAB_BY_PARAM[urlTab]) {
      setMnemosMode('browse');
      setMemoryTab(CLASSIC_TAB_BY_PARAM[urlTab]);
    }
  }, [urlMode, urlTab, setMemoryTab, setMnemosMode]);

  useEffect(() => {
    if (user) loadAll(user.id, activeAgentId);
  }, [user, activeAgentId, loadAll]);

  useEffect(() => {
    const label =
      mode === 'digest'
        ? 'Daily digest'
        : activeTab === 'Graph'
          ? 'The mind'
          : activeTab === 'Memories'
            ? 'At a glance'
            : activeTab === 'Settings'
              ? 'Cloud & Mac'
              : activeTab;
    const ownerPath = location.pathname;
    setLip({
      parent: activeAgentName,
      title: label,
      ownerPath,
    });
    return () => {
      if (useShellStore.getState().lip.ownerPath === ownerPath) {
        clearLip();
      }
    };
  }, [activeAgentName, activeTab, mode, location.pathname, setLip, clearLip]);

  return (
    <div
      className="flex flex-col flex-1 min-h-0 overflow-hidden"
      style={{ animation: 'viewFadeIn var(--dur-normal) var(--ease-out) both' }}
    >
      <MobileSubTabs
        ariaLabel="Memory sections"
        items={MOBILE_MEMORY_TABS}
        activeId={mode === 'digest' ? 'digest' : activeTab}
        onSelect={(id) => {
          if (id === 'journal') {
            navigate('/journal');
            return;
          }
          if (id === 'digest') {
            setMnemosMode('digest');
            navigate('/memory?mode=digest');
            return;
          }
          setMnemosMode('browse');
          setMemoryTab(id as MemoryTab);
          navigate(`/memory?tab=${id.toLowerCase()}`);
        }}
      />

      <div className="mn-mode-bar">
        <MnemosModeToggle />
      </div>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <div
          className={
            isFullBleedGraph
              ? 'flex-1 min-h-0 overflow-hidden flex flex-col'
              : 'flex-1 overflow-y-auto'
          }
          style={{ padding: isFullBleedGraph ? 0 : undefined }}
        >
          {loadErrorEntries.length > 0 && (
            <div
              role="status"
              style={{
                margin: '16px 24px 0',
                padding: '12px 14px',
                border: '1px solid var(--border-faint)',
                borderRadius: 8,
                background: 'var(--surface-raised)',
                color: 'var(--text-soft)',
                fontSize: 12,
                lineHeight: 1.5,
              }}
            >
              Memory layer load issue:{' '}
              {loadErrorEntries.map(([layer]) => layer).join(', ')}.
            </div>
          )}
          <div
            key={`${mode}:${activeTab}`}
            className={
              isFullBleedGraph
                ? 'tab-transition-panel flex-1 min-h-0 flex flex-col'
                : 'tab-transition-panel'
            }
          >
            {mode === 'digest' ? (
              <DailyDigest />
            ) : (
              <>
                {activeTab === 'Memories' && <MnemosOverview />}
                {activeTab === 'Engrams' && <EngramsTab />}
                {activeTab === 'Beliefs' && <BeliefsTab />}
                {activeTab === 'Graph' && <GraphTab />}
                {activeTab === 'Imports' && <ImportsTab />}
                {activeTab === 'Settings' && <MemorySettingsPanel />}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function MemoryView() {
  const shellVersion = useShellVersionStore((s) => s.version);
  if (shellVersion === 'classic') return <ClassicMemoryView />;
  return <DesktopMemoryView />;
}

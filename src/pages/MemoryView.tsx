/**
 * MemoryView — Round 2 Mnemos router with Browse / Digest mode.
 *
 * Browse → existing tabs (Memories / Engrams / Beliefs / Graph / Imports / Settings).
 * Digest → DailyDigest, the user-facing daily review of today's engram formations.
 */
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import { useMemoryStore } from '@/stores/memoryStore';
import { useViewTabStore, type MemoryTab } from '@/stores/viewTabStore';
import { useShellStore } from '@/stores/shellStore';
import { MobileSubTabs } from '@/components/shell/MobileSubTabs';
import GraphTab from '@/components/memory/GraphTab';
import EngramsTab from '@/components/memory/EngramsTab';
import BeliefsTab from '@/components/memory/BeliefsTab';
import ImportsTab from '@/components/memory/ImportsTab';
import MemorySettingsPanel from '@/components/memory/MemorySettingsPanel';
import MnemosOverview from '@/components/memory/MnemosOverview';
import MnemosModeToggle from '@/components/memory/MnemosModeToggle';
import DailyDigest from '@/components/memory/DailyDigest';
import { useAgentScopeStore } from '@/stores/agentScopeStore';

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

export default function MemoryView() {
  const navigate = useNavigate();
  const activeTab = useViewTabStore((s) => s.memoryTab);
  const setMemoryTab = useViewTabStore((s) => s.setMemoryTab);
  const mode = useViewTabStore((s) => s.mnemosMode);
  const setMnemosMode = useViewTabStore((s) => s.setMnemosMode);
  const setLip = useShellStore((s) => s.setLip);
  const user = useAuthStore((s) => s.user);
  const loadAll = useMemoryStore((s) => s.loadAll);
  const loadErrors = useMemoryStore((s) => s.loadErrors);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const activeAgentName = useAgentScopeStore(
    (s) => s.availableAgents.find((a) => a.id === s.activeAgentId)?.name ?? 'Luca',
  );
  const loadErrorEntries = Object.entries(loadErrors);
  const isFullBleedGraph = mode === 'browse' && activeTab === 'Graph';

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
    setLip({
      parent: activeAgentName,
      title: label,
      actionsNode: (
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
          <button
            type="button"
            className="luca-lip-pill"
            data-active={mode === 'browse' ? 'true' : undefined}
            onClick={() => {
              setMnemosMode('browse');
              navigate(`/memory?tab=${activeTab.toLowerCase()}`, { replace: true });
            }}
          >
            Browse
          </button>
          <button
            type="button"
            className="luca-lip-pill"
            data-active={mode === 'digest' ? 'true' : undefined}
            onClick={() => {
              setMnemosMode('digest');
              navigate('/memory?mode=digest', { replace: true });
            }}
          >
            Digest
          </button>
        </div>
      ),
    });
  }, [activeAgentName, activeTab, mode, navigate, setLip, setMnemosMode]);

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

      {/* Legacy mode bar hidden on desktop (now carried inside ShellLip) */}
      <div className="mn-mode-bar">
        <MnemosModeToggle />
      </div>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <div
          className={isFullBleedGraph ? 'flex-1 min-h-0 overflow-hidden flex flex-col' : 'flex-1 overflow-y-auto'}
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
              Memory layer load issue: {loadErrorEntries.map(([layer]) => layer).join(', ')}.
            </div>
          )}
          <div
            key={`${mode}:${activeTab}`}
            className={isFullBleedGraph ? 'tab-transition-panel flex-1 min-h-0 flex flex-col' : 'tab-transition-panel'}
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

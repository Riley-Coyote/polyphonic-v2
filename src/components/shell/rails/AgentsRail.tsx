import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Cpu,
  FileText,
  GitCommitHorizontal,
  KeyRound,
  LayoutGrid,
  Link2,
  MessageSquareText,
  Plus,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useThreadStore } from '@/stores/threadStore';
import { loadAgentsRoster, type AgentsRosterItem } from '@/lib/agentRoomData';
import { isModelMindConfig, isModelMindId } from '@/lib/modelMinds';
import { glyphToSvgPath, identityGlyph } from '@/lib/identity';
import { AgentDendrite } from '../AgentDendrite';
import { ShellMarksLayer } from '../ShellMarks';

export function RailGlyphMark({ seed }: { seed: string }) {
  const path = useMemo(() => glyphToSvgPath(identityGlyph(seed || 'mind'), 0.28), [seed]);
  return (
    <span
      aria-hidden="true"
      style={{
        width: 18,
        height: 18,
        borderRadius: '999px',
        background: 'hsl(var(--mn-ink) / 0.08)',
        color: 'hsl(var(--mn-ink))',
        border: 'none',
        display: 'grid',
        placeItems: 'center',
        padding: 4,
        boxSizing: 'border-box',
        flexShrink: 0,
      }}
    >
      <svg viewBox="0 0 7 7" fill="currentColor" style={{ width: '100%', height: '100%', display: 'block' }}>
        <path d={path} />
      </svg>
    </span>
  );
}

interface RailAgentEntry {
  id: string;
  name: string;
  isModelMind: boolean;
  imessageLinked: boolean;
  hasWebConfig: boolean;
  glyphSeed: string;
  status: 'working' | 'resting' | 'off' | 'errored';
  memoryCount: number;
}

export function AgentsRail() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const storeAgents = useAgentSettingsStore((s) => s.agents);
  const loadAgents = useAgentSettingsStore((s) => s.load);
  const isStreaming = useThreadStore((s) => s.isStreaming);
  const activeScopeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const [rosterItems, setRosterItems] = useState<AgentsRosterItem[] | null>(null);

  useEffect(() => {
    if (!user?.id) return;
    void loadAgents(user.id);
    let cancelled = false;
    void loadAgentsRoster(user.id).then((items) => {
      if (!cancelled) setRosterItems(items);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id, loadAgents]);

  const path = location.pathname;
  const activeAgentId =
    path.startsWith('/agents/')
      ? decodeURIComponent(path.slice('/agents/'.length).split('/')[0])
      : path.startsWith('/settings/agents/')
        ? decodeURIComponent(path.slice('/settings/agents/'.length).split('/')[0])
        : null;

  const isRoster = path === '/agents' || path === '/settings/agents';

  const entries = useMemo<RailAgentEntry[]>(() => {
    const base: RailAgentEntry[] =
      rosterItems && rosterItems.length > 0
        ? rosterItems.map((item) => ({
            id: item.id,
            name: item.name || item.id,
            isModelMind: item.roleBadge === 'MODEL MIND' || isModelMindId(item.id),
            imessageLinked: item.imessageLinked,
            hasWebConfig: item.hasWebConfig,
            glyphSeed: item.glyphSeed,
            status: item.status,
            memoryCount: item.memoryCount,
          }))
        : storeAgents
            .filter((a) => a.id !== 'observer' && a.id !== 'guardian')
            .map((a) => ({
              id: a.id,
              name: a.name || a.id,
              isModelMind: isModelMindConfig(a),
              imessageLinked: false,
              hasWebConfig: true,
              glyphSeed: `${user?.id || 'local'}:${a.id}`,
              status: a.status === 'errored' ? 'errored' : a.status === 'off' ? 'off' : 'resting',
              memoryCount: 0,
            }));

    return base.map((entry) => ({
      ...entry,
      status:
        isStreaming && activeScopeAgentId === entry.id
          ? 'working'
          : entry.status,
    }));
  }, [rosterItems, storeAgents, user?.id, isStreaming, activeScopeAgentId]);

  const companions = useMemo(() => {
    const list = entries.filter((e) => !e.isModelMind);
    list.sort((a, b) => {
      if (a.id === 'luca') return -1;
      if (b.id === 'luca') return 1;
      return a.name.localeCompare(b.name);
    });
    return list;
  }, [entries]);

  const modelMinds = useMemo(() => {
    const list = entries.filter((e) => e.isModelMind);
    list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [entries]);

  const totalCount = entries.length || 1;

  const renderAgentRow = (entry: RailAgentEntry) => {
    const working = entry.status === 'working';
    const signalLabel = working
      ? 'working'
      : entry.status === 'errored'
        ? 'issue'
        : entry.status === 'off'
          ? 'off'
          : entry.imessageLinked
            ? 'iMessage'
            : null;
    const isActive = activeAgentId === entry.id;
    return (
      <button
        key={entry.id}
        type="button"
        className="luca-rail-row"
        data-mark-id={`agent-${entry.id}`}
        data-main={entry.id === 'luca' ? 'true' : undefined}
        data-active={isActive ? 'true' : undefined}
        aria-current={isActive ? 'page' : undefined}
        onClick={() => navigate(`/agents/${encodeURIComponent(entry.id)}`)}
        title={
          entry.memoryCount > 0
            ? `${entry.name} · ${entry.memoryCount.toLocaleString('en-US')} ${entry.memoryCount === 1 ? 'memory' : 'memories'}`
            : entry.name
        }
      >
        <span
          className="luca-rail-face"
          data-face={entry.isModelMind ? 'model' : 'agent'}
        >
          {entry.hasWebConfig ? (
            <AgentDendrite
              residentKey={entry.id}
              size={18}
              group="rail"
              working={working}
            />
          ) : (
            <RailGlyphMark seed={entry.glyphSeed || entry.id} />
          )}
        </span>
        <span className="luca-rail-label">{entry.name}</span>
        {signalLabel ? (
          <span
            className="luca-rail-meta"
            style={
              working
                ? { color: 'hsl(var(--mn-ink-muted))' }
                : entry.status === 'errored'
                  ? { color: 'hsl(var(--destructive))' }
                  : undefined
            }
          >
            {signalLabel}
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <div className="poly-rail-scroll" data-testid="agents-rail">
      <ShellMarksLayer
        selector=".luca-rail-row[data-active='true']"
        pieceClassName="luca-mark"
        material="plate"
        watchKey={`${path}:${entries.length}`}
      />

      <div className="luca-rail-section">
        <button
          type="button"
          className="luca-rail-row"
          data-mark-id="roster"
          data-active={isRoster ? 'true' : undefined}
          aria-current={isRoster ? 'page' : undefined}
          onClick={() => navigate('/agents')}
        >
          <span className="luca-rail-face" data-face="icon">
            <LayoutGrid size={15} strokeWidth={1.6} aria-hidden="true" />
          </span>
          <span className="luca-rail-label">All agents</span>
          <span className="luca-rail-meta" data-luca-count="">{totalCount}</span>
        </button>
      </div>

      <div className="luca-rail-section">
        <div className="luca-rail-section-head">
          <span>Companions</span>
          <button
            type="button"
            className="luca-rail-section-add"
            aria-label="Create agent"
            title="Create agent"
            onClick={() => navigate('/agents?new=1')}
          >
            <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {companions.length === 0 ? (
          <button
            type="button"
            className="luca-rail-tail"
            onClick={() => navigate('/agents?new=1')}
          >
            Forge a new mind…
          </button>
        ) : (
          companions.map(renderAgentRow)
        )}
      </div>

      {modelMinds.length > 0 ? (
        <div className="luca-rail-section">
          <div className="luca-rail-section-head">
            <span>Model minds</span>
          </div>
          {modelMinds.map(renderAgentRow)}
        </div>
      ) : null}

      <div className="luca-rail-section">
        <div className="luca-rail-section-head">
          <span>Self documents</span>
        </div>
        <button
          type="button"
          className="luca-rail-row"
          data-mark-id="identity"
          data-active={path.startsWith('/profile/identity') ? 'true' : undefined}
          onClick={() => navigate('/profile/identity')}
        >
          <span className="luca-rail-face" data-face="icon">
            <FileText size={15} strokeWidth={1.6} aria-hidden="true" />
          </span>
          <span className="luca-rail-label">Identity & soul</span>
        </button>
        <button
          type="button"
          className="luca-rail-row"
          data-mark-id="revisions"
          data-active={path.startsWith('/profile/revisions') ? 'true' : undefined}
          onClick={() => navigate('/profile/revisions')}
        >
          <span className="luca-rail-face" data-face="icon">
            <GitCommitHorizontal size={15} strokeWidth={1.6} aria-hidden="true" />
          </span>
          <span className="luca-rail-label">Revisions</span>
        </button>
      </div>

      <div className="luca-rail-section">
        <div className="luca-rail-section-head">
          <span>Connected</span>
        </div>
        <button
          type="button"
          className="luca-rail-row"
          onClick={() => navigate('/settings/connected-apps')}
        >
          <span className="luca-rail-face" data-face="icon">
            <Link2 size={15} strokeWidth={1.6} aria-hidden="true" />
          </span>
          <span className="luca-rail-label">MCP apps</span>
        </button>
        <button
          type="button"
          className="luca-rail-row"
          onClick={() => navigate('/settings/models')}
        >
          <span className="luca-rail-face" data-face="icon">
            <KeyRound size={15} strokeWidth={1.6} aria-hidden="true" />
          </span>
          <span className="luca-rail-label">Models & keys</span>
        </button>
        <button
          type="button"
          className="luca-rail-row"
          data-mark-id="imessage"
          data-active={path.startsWith('/imessage') ? 'true' : undefined}
          onClick={() => navigate('/imessage')}
        >
          <span className="luca-rail-face" data-face="icon">
            <MessageSquareText size={15} strokeWidth={1.6} aria-hidden="true" />
          </span>
          <span className="luca-rail-label">iMessage</span>
        </button>
        <button
          type="button"
          className="luca-rail-row"
          onClick={() => navigate('/settings/local-runtime')}
        >
          <span className="luca-rail-face" data-face="icon">
            <Cpu size={15} strokeWidth={1.6} aria-hidden="true" />
          </span>
          <span className="luca-rail-label">Local runtime</span>
        </button>
      </div>
    </div>
  );
}

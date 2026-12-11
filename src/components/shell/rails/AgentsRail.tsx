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
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useThreadStore } from '@/stores/threadStore';
import { glyphToSvgPath, identityGlyph } from '@/lib/identity';
import { AgentDendrite } from '../AgentDendrite';
import { ShellMarksLayer } from '../ShellMarks';

interface LinkedIMessageMind {
  agent_id: string;
  display_name: string;
  glyph_seed: string;
  memory_count: number | null;
  mnemos_version: string | null;
  last_backup_at: string | null;
  created_at: string;
}

export function RailGlyphMark({ seed }: { seed: string }) {
  const path = useMemo(() => glyphToSvgPath(identityGlyph(seed || 'mind'), 0.28), [seed]);
  return (
    <span
      aria-hidden="true"
      style={{
        width: 18,
        height: 18,
        borderRadius: 4,
        background: '#080808',
        color: '#f0f0f0',
        border: 'none',
        display: 'grid',
        placeItems: 'center',
        padding: 3,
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

export function AgentsRail() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const agents = useAgentSettingsStore((s) => s.agents);
  const loadAgents = useAgentSettingsStore((s) => s.load);
  const isStreaming = useThreadStore((s) => s.isStreaming);
  const activeScopeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const [imessageMinds, setImessageMinds] = useState<LinkedIMessageMind[]>([]);

  useEffect(() => {
    if (!user?.id) return;
    void loadAgents(user.id);
    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('imessage_minds')
          .select('agent_id, display_name, glyph_seed, memory_count, mnemos_version, last_backup_at, created_at')
          .eq('supabase_user_id', user.id)
          .order('created_at', { ascending: true })
          .limit(20);
        if (!cancelled && !error && Array.isArray(data)) {
          setImessageMinds(data as LinkedIMessageMind[]);
        }
      } catch {
        // Optional table — fail silently if unavailable.
      }
    })();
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
  const luca = agents.find((a) => a.id === 'luca');
  const others = agents.filter((a) => a.id !== 'luca');
  const lucaWorking = isStreaming && activeScopeAgentId === 'luca';
  const totalCount = useMemo(() => {
    const ids = new Set<string>(agents.map((a) => a.id.toLowerCase()));
    if (ids.size === 0) ids.add('luca');
    for (const m of imessageMinds) ids.add(m.agent_id.toLowerCase());
    return ids.size;
  }, [agents, imessageMinds]);

  return (
    <div className="poly-rail-scroll" data-testid="agents-rail">
      <ShellMarksLayer
        selector=".luca-rail-row[data-active='true']"
        pieceClassName="luca-mark"
        material="plate"
        watchKey={`${path}:${agents.length}:${imessageMinds.length}`}
      />

      <div className="luca-rail-section">
        <button
          type="button"
          className="luca-rail-row"
          data-mark-id="roster"
          data-active={isRoster ? 'true' : undefined}
          onClick={() => navigate('/agents')}
        >
          <span className="luca-rail-face" data-face="icon">
            <LayoutGrid size={15} strokeWidth={1.6} aria-hidden="true" />
          </span>
          <span className="luca-rail-label">All agents</span>
          <span className="luca-rail-meta" data-luca-count="">{totalCount}</span>
        </button>

        <button
          type="button"
          className="luca-rail-row"
          data-mark-id="agent-luca"
          data-main="true"
          data-active={activeAgentId === 'luca' ? 'true' : undefined}
          onClick={() => navigate('/agents/luca')}
        >
          <span className="luca-rail-face" data-face="agent">
            <AgentDendrite residentKey="luca" size={18} group="rail" working={lucaWorking} />
          </span>
          <span className="luca-rail-label">{luca?.name || 'Luca'}</span>
          <span
            className="luca-rail-meta"
            style={lucaWorking ? { color: 'hsl(var(--mn-ink-muted))' } : undefined}
          >
            {lucaWorking ? 'working' : 'resting'}
          </span>
        </button>
      </div>

      <div className="luca-rail-section">
        <div className="luca-rail-section-head">
          <span>Agents</span>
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

        {others.length === 0 ? (
          <button
            type="button"
            className="luca-rail-tail"
            onClick={() => navigate('/agents?new=1')}
          >
            Forge a new mind…
          </button>
        ) : (
          others.map((agent) => {
            const working = isStreaming && activeScopeAgentId === agent.id;
            const stateLabel = working
              ? 'working'
              : agent.status === 'errored'
                ? 'issue'
                : agent.status === 'off'
                  ? 'off'
                  : 'resting';
            return (
              <button
                key={agent.id}
                type="button"
                className="luca-rail-row"
                data-mark-id={`agent-${agent.id}`}
                data-active={activeAgentId === agent.id ? 'true' : undefined}
                onClick={() => navigate(`/agents/${encodeURIComponent(agent.id)}`)}
              >
                <span className="luca-rail-face" data-face="agent">
                  <AgentDendrite
                    residentKey={agent.id}
                    size={18}
                    group="rail"
                    working={working}
                  />
                </span>
                <span className="luca-rail-label">{agent.name}</span>
                <span
                  className="luca-rail-meta"
                  style={
                    working
                      ? { color: 'hsl(var(--mn-ink-muted))' }
                      : agent.status === 'errored'
                        ? { color: 'hsl(var(--destructive))' }
                        : undefined
                  }
                >
                  {stateLabel}
                </span>
              </button>
            );
          })
        )}
      </div>

      {imessageMinds.length > 0 ? (
        <div className="luca-rail-section">
          <div className="luca-rail-section-head">
            <span>iMessage</span>
            <button
              type="button"
              className="luca-rail-section-add"
              aria-label="Open iMessage hub"
              onClick={() => navigate('/imessage')}
            >
              <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
          {imessageMinds.map((m) => (
            <button
              key={m.agent_id}
              type="button"
              className="luca-rail-row"
              data-mark-id={`imsg-${m.agent_id}`}
              data-active={activeAgentId === m.agent_id ? 'true' : undefined}
              onClick={() => navigate(`/agents/${encodeURIComponent(m.agent_id)}`)}
              title={
                typeof m.memory_count === 'number'
                  ? `${m.display_name} · ${m.memory_count.toLocaleString('en-US')} ${m.memory_count === 1 ? 'memory' : 'memories'}`
                  : m.display_name
              }
            >
              <span className="luca-rail-face" data-face="agent">
                <RailGlyphMark seed={m.glyph_seed || m.agent_id} />
              </span>
              <span className="luca-rail-label">{m.display_name || m.agent_id}</span>
              <span
                className="luca-rail-meta"
                style={{
                  fontFamily: 'var(--font-ui)',
                  fontSize: 'var(--text-meta)',
                  color: 'hsl(var(--mn-ink-faint))',
                }}
              >
                iMessage
              </span>
            </button>
          ))}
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
          <span className="luca-rail-face">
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
          <span className="luca-rail-face">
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
          <span className="luca-rail-face">
            <Link2 size={15} strokeWidth={1.6} aria-hidden="true" />
          </span>
          <span className="luca-rail-label">MCP apps</span>
        </button>
        <button
          type="button"
          className="luca-rail-row"
          onClick={() => navigate('/settings/models')}
        >
          <span className="luca-rail-face">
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
          <span className="luca-rail-face">
            <MessageSquareText size={15} strokeWidth={1.6} aria-hidden="true" />
          </span>
          <span className="luca-rail-label">iMessage</span>
        </button>
        <button
          type="button"
          className="luca-rail-row"
          onClick={() => navigate('/settings/local-runtime')}
        >
          <span className="luca-rail-face">
            <Cpu size={15} strokeWidth={1.6} aria-hidden="true" />
          </span>
          <span className="luca-rail-label">Local runtime</span>
        </button>
      </div>
    </div>
  );
}

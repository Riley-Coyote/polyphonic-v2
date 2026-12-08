import { useEffect, useState } from 'react';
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
import { AgentFace } from '../AgentFace';
import { ShellMarksLayer } from '../ShellMarks';

interface LinkedIMessageMind {
  id: string;
  agent_name: string;
  agent_slug?: string | null;
}

export function AgentsRail() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const agents = useAgentSettingsStore((s) => s.agents);
  const loadAgents = useAgentSettingsStore((s) => s.load);
  const [imessageMinds, setImessageMinds] = useState<LinkedIMessageMind[]>([]);

  useEffect(() => {
    if (!user?.id) return;
    void loadAgents(user.id);
    let cancelled = false;
    void (async () => {
      try {
        const db = supabase as typeof supabase & Record<string, any>;
        const { data } = await db
          .from('imessage_minds')
          .select('id, agent_name, agent_slug')
          .eq('supabase_user_id', user.id)
          .limit(20);
        if (!cancelled && Array.isArray(data)) {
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
      ? path.slice('/agents/'.length).split('/')[0]
      : path.startsWith('/settings/agents/')
        ? path.slice('/settings/agents/'.length).split('/')[0]
        : null;

  const isRoster = path === '/agents' || path === '/settings/agents';
  const luca = agents.find((a) => a.id === 'luca');
  const others = agents.filter((a) => a.id !== 'luca');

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
          <span className="luca-rail-face">
            <LayoutGrid size={15} strokeWidth={1.6} />
          </span>
          <span className="luca-rail-label">All minds</span>
          <span className="luca-rail-meta">{agents.length || 1}</span>
        </button>

        <button
          type="button"
          className="luca-rail-row"
          data-mark-id="agent-luca"
          data-main="true"
          data-active={activeAgentId === 'luca' ? 'true' : undefined}
          onClick={() => navigate('/agents/luca')}
        >
          <span className="luca-rail-face">
            <AgentFace id="luca" name="Luca" size={18} />
          </span>
          <span className="luca-rail-label">{luca?.name || 'Luca'}</span>
          <span className="luca-status-dot" data-tone="live" title="Active" />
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
            <Plus size={14} strokeWidth={1.75} />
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
          others.map((agent) => (
            <button
              key={agent.id}
              type="button"
              className="luca-rail-row"
              data-mark-id={`agent-${agent.id}`}
              data-active={activeAgentId === agent.id ? 'true' : undefined}
              onClick={() => navigate(`/agents/${agent.id}`)}
            >
              <span className="luca-rail-face">
                <AgentFace id={agent.id} name={agent.name} size={18} />
              </span>
              <span className="luca-rail-label">{agent.name}</span>
              <span
                className="luca-status-dot"
                data-tone={
                  agent.status === 'errored'
                    ? 'error'
                    : agent.status === 'on'
                      ? 'live'
                      : undefined
                }
              />
            </button>
          ))
        )}
      </div>

      {imessageMinds.length > 0 ? (
        <div className="luca-rail-section">
          <div className="luca-rail-section-head">
            <span>iMessage</span>
            <button
              type="button"
              className="luca-rail-section-add"
              aria-label="Link another iMessage mind"
              onClick={() => navigate('/link-imessage')}
            >
              <Plus size={14} strokeWidth={1.75} />
            </button>
          </div>
          {imessageMinds.map((m) => (
            <button
              key={m.id}
              type="button"
              className="luca-rail-row"
              onClick={() => navigate('/link-imessage')}
            >
              <span className="luca-rail-face">
                <AgentFace id={m.agent_slug || m.id} name={m.agent_name} size={18} />
              </span>
              <span className="luca-rail-label">{m.agent_name}</span>
              <span className="luca-rail-meta">sms</span>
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
            <FileText size={15} strokeWidth={1.6} />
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
            <GitCommitHorizontal size={15} strokeWidth={1.6} />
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
            <Link2 size={15} strokeWidth={1.6} />
          </span>
          <span className="luca-rail-label">MCP apps</span>
        </button>
        <button
          type="button"
          className="luca-rail-row"
          onClick={() => navigate('/settings/models')}
        >
          <span className="luca-rail-face">
            <KeyRound size={15} strokeWidth={1.6} />
          </span>
          <span className="luca-rail-label">Models & keys</span>
        </button>
        <button
          type="button"
          className="luca-rail-row"
          onClick={() => navigate('/link-imessage')}
        >
          <span className="luca-rail-face">
            <MessageSquareText size={15} strokeWidth={1.6} />
          </span>
          <span className="luca-rail-label">Link iMessage</span>
        </button>
        <button
          type="button"
          className="luca-rail-row"
          onClick={() => navigate('/settings/local-runtime')}
        >
          <span className="luca-rail-face">
            <Cpu size={15} strokeWidth={1.6} />
          </span>
          <span className="luca-rail-label">Local runtime</span>
        </button>
      </div>
    </div>
  );
}

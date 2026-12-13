import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { useTokenGateStore } from '@/stores/tokenGateStore';
import { useToast } from '@/hooks/use-toast';
import { ConfirmDialog } from '@/components/settings/FormControls';
import { Section } from '@/components/settings/Section';
import CreateAgentModal from '@/components/settings/CreateAgentModal';
import { Pill } from '@/components/ui/luca';
import {
  SettingsPage,
  AgentDot,
} from '@/components/settings/SettingsPage';
import { useClock } from '@/components/settings/useClock';
import { resolveAgentColor } from '@/lib/agentColors';
import { isModelMindConfig } from '@/lib/modelMinds';

export default function AgentsList() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const { toast } = useToast();
  const agents = useAgentSettingsStore((s) => s.agents);
  const load = useAgentSettingsStore((s) => s.load);
  const deleteAgent = useAgentSettingsStore((s) => s.deleteAgent);
  const tokenGateStatus = useTokenGateStore((s) => s.status);
  const hydrateTokenGate = useTokenGateStore((s) => s.hydrate);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const time = useClock();

  useEffect(() => {
    if (!user) return;
    load(user.id);
  }, [user, load]);

  useEffect(() => {
    if (!user || tokenGateStatus !== 'unknown') return;
    void hydrateTokenGate();
  }, [user, tokenGateStatus, hydrateTokenGate]);

  const target = confirmDeleteId
    ? agents.find((a) => a.id === confirmDeleteId)
    : null;
  const customAgentCount = agents.filter(
    (a) => !a.locked && !a.is_system && !isModelMindConfig(a),
  ).length;
  const hasAdditionalAgentAccess = tokenGateStatus === 'verified' || tokenGateStatus === 'bypass';
  const checkingAdditionalAgentAccess =
    customAgentCount >= 1 && (tokenGateStatus === 'unknown' || tokenGateStatus === 'checking');
  const canCreateAgent = customAgentCount < 1 || hasAdditionalAgentAccess;
  const newAgentLabel = customAgentCount >= 1 && !hasAdditionalAgentAccess ? 'Unlock more' : 'New agent';

  const handleNewAgent = () => {
    if (canCreateAgent) {
      setCreateOpen(true);
      return;
    }
    navigate('/access', { state: { from: '/settings/agents', reason: 'agent_limit' } });
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteId) return;
    const id = confirmDeleteId;
    setConfirmDeleteId(null);
    const res = await deleteAgent(id);
    if (res.ok) {
      toast({ title: 'Agent deleted' });
    } else {
      toast({
        title: 'Could not delete',
        description: res.error,
        variant: 'destructive',
      });
    }
  };

  return (
    <SettingsPage
      folio={{
        left: (
          <>
            <span>
              <AgentDot /> luca
            </span>
            <span>
              settings · <span className="v">agents</span>
            </span>
            <span>
              {agents.length} agent{agents.length === 1 ? '' : 's'}
            </span>
          </>
        ),
        right: (
          <>
            <span>opus 4.7</span>
            <span>{time}</span>
          </>
        ),
      }}
    >
      <div className="set-head">
        <div className="set-head-eye">
          <span className="num">§ 09 / 01</span>
          <span>·</span>
          <span className="v">Resident & custom agents</span>
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            marginBottom: 12,
          }}
        >
          <h1 className="set-head-title" style={{ marginBottom: 0 }}>
            Agents
          </h1>
          <Pill
            variant="primary"
            size="sm"
            icon={<Plus size={13} strokeWidth={1.8} />}
            onClick={handleNewAgent}
            disabled={checkingAdditionalAgentAccess}
          >
            {checkingAdditionalAgentAccess ? 'Checking…' : newAgentLabel}
          </Pill>
        </div>
        <p className="set-head-sub">
          The resident agent Luca and any custom agents you've created. Every
          user can create one custom agent; additional agents currently require
          $MNEMOS access until subscriptions arrive. Custom-agent chat still
          requires your own model key.
        </p>
      </div>

      <div className="set-body">
        <Section
          number="01"
          name={`All agents · ${agents.length}`}
          title="Roster"
          desc="Resident agents are part of the core ensemble and cannot be deleted. Custom agents can be edited or removed at any time."
        >
          <div>
            {agents.map((a) => (
              <div
                key={a.id}
                className="agent-row"
                role="button"
                tabIndex={0}
                onClick={() => navigate(`/settings/agents/${a.id}`)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate(`/settings/agents/${a.id}`);
                  }
                }}
              >
                <div className="agent-identity">
                  <span
                    className="agent-identity-dot"
                    style={{ background: resolveAgentColor(a.avatar_color) }}
                    aria-hidden="true"
                  />
                  <div>
                    <div className="agent-identity-name">{a.name}</div>
                    <span className="agent-identity-role">{a.role}</span>
                  </div>
                </div>
                <span className="agent-model">
                  {a.model.split('/').pop() ?? a.model}
                </span>
                <span className="agent-status">
                  <span
                    className={`agent-status-dot agent-status-dot--${a.status}`}
                    aria-hidden="true"
                  />
                  <span className="agent-status-label">
                    {a.locked
                      ? 'resident'
                      : a.is_system
                      ? 'system'
                      : isModelMindConfig(a)
                      ? 'model mind'
                      : a.created_by === 'luca'
                      ? 'by luca'
                      : 'custom'}
                  </span>
                </span>
                <span className="agent-uptime">{a.env.toUpperCase()}</span>
                {a.locked || a.is_system ? (
                  <span className="agent-chev" aria-hidden="true">
                    ›
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmDeleteId(a.id);
                    }}
                    aria-label={`Delete ${a.name}`}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--text-tertiary)',
                      cursor: 'pointer',
                      fontSize: 14,
                      padding: '4px 8px',
                      borderRadius: 4,
                      transition: 'color var(--dur-fast) var(--ease-out)',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.color = 'var(--red-accent)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.color = 'var(--text-tertiary)';
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}

            {agents.length === 0 && (
              <div
                style={{
                  padding: 48,
                  textAlign: 'center',
                  color: 'var(--text-tertiary)',
                  fontSize: 13,
                  fontFamily: 'var(--font-sans)',
                }}
              >
                Loading agents…
              </div>
            )}
          </div>

          <div
            style={{
              marginTop: 18,
              fontSize: 12,
              color: 'var(--text-tertiary)',
              fontFamily: 'var(--font-sans)',
              lineHeight: 1.5,
            }}
          >
            Your first custom agent is included. After that, verify $MNEMOS
            access to create more; existing agents can still be edited here or
            by asking Luca in chat.
          </div>
        </Section>
      </div>



      <CreateAgentModal open={createOpen} onClose={() => setCreateOpen(false)} />

      {target && (
        <ConfirmDialog
          title={`Delete ${target.name}?`}
          message="This permanently removes the agent and their configuration. Conversations bound to this agent will fall back to Luca."
          confirmLabel="Delete agent"
          onConfirm={handleConfirmDelete}
          onCancel={() => setConfirmDeleteId(null)}
        />
      )}
    </SettingsPage>
  );
}

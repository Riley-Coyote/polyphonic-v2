import { useEffect, useState } from 'react';
import '@/styles/settings-depth.css';
import '@/styles/shell-secondary.css';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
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
import { formatModelDisplay } from '@/lib/agentRoomData';

export default function AgentsList() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const { toast } = useToast();
  const agents = useAgentSettingsStore((s) => s.agents);
  const loading = useAgentSettingsStore((s) => s.loading);
  const load = useAgentSettingsStore((s) => s.load);
  const deleteAgent = useAgentSettingsStore((s) => s.deleteAgent);
  const defaultModel = useSettingsStore((s) => s.default_model);
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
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
            <span>{formatModelDisplay(defaultModel)}</span>
            <span>{time}</span>
          </>
        ),
      }}
    >
      <div className={isDesktopShell ? 'poly-sec' : undefined}>
      <div className="set-head">
        {!isDesktopShell && (
          <div className="set-head-eye">
            <span className="num">§ 09 / 01</span>
            <span>·</span>
            <span className="v">Resident & custom agents</span>
          </div>
        )}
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
            className="max-md:!min-h-[44px] max-md:!min-w-[44px] max-md:!px-4 [@media(pointer:coarse)]:!min-h-[44px] [@media(pointer:coarse)]:!min-w-[44px] [@media(pointer:coarse)]:!px-4"
          >
            {checkingAdditionalAgentAccess ? 'Checking…' : newAgentLabel}
          </Pill>
        </div>
        <p className="set-head-sub">
          The resident agent Luca and any custom agents you&rsquo;ve created. Every
          user can create one custom agent; create more with a Polyphonic plan or
          $MNEMOS access. Chat runs on Polyphonic credits or your own connected
          model key.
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
                onClick={() => navigate(`/settings/agents/${a.id}`)}
              >
                <div className="agent-identity">
                  <span
                    className="agent-identity-dot"
                    style={{ background: resolveAgentColor(a.avatar_color) }}
                    aria-hidden="true"
                  />
                  <div>
                    <button
                      type="button"
                      className="agent-identity-name p-0 inline-flex items-center max-md:min-h-[44px] max-md:min-w-[44px] [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:min-w-[44px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--mn-act,210_100%_52%))] rounded-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/settings/agents/${a.id}`);
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                    >
                      {a.name}
                    </button>
                    <span className="agent-identity-role">{a.role}</span>
                  </div>
                </div>
                <span className="agent-model">
                  {formatModelDisplay(a.model)}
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
                    className="inline-flex items-center justify-center px-2 py-1 max-md:min-w-[44px] max-md:min-h-[44px] max-md:p-0 [@media(pointer:coarse)]:min-w-[44px] [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:p-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--mn-act,210_100%_52%))]"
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
                role={loading ? 'status' : undefined}
                style={{
                  padding: 48,
                  textAlign: 'center',
                  color: 'var(--text-tertiary)',
                  fontSize: 13,
                  fontFamily: 'var(--font-sans)',
                }}
              >
                {loading ? 'Loading agents…' : 'No agents found yet.'}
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
            Your first custom agent is included. Upgrade in Account or verify
            $MNEMOS access to create additional agents; existing agents can
            always be edited here or by asking Luca in chat.
          </div>
        </Section>
      </div>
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

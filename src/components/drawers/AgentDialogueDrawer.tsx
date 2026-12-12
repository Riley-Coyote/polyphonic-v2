// Side drawer showing the back-and-forth between Luca and the agent they're
// consulting (currently Anima; later Vektor + others). Each consultation
// renders as a question from Luca paired with the response from
// the consulted agent. Live as the consultation streams in via realtime.

import { useMemo } from 'react';
import {
  DrawerHeader,
  DrawerCrumb,
  DrawerTitle,
  DrawerEscChip,
  DrawerCloseBtn,
  DrawerBody,
  DrawerSection,
  DrawerSectionLabel,
} from '@/components/ui/luca';
import { AgentFace } from '@/components/shell/AgentFace';
import { formatClockTime, formatMonthDayTime } from '@/lib/formatTime';
import { useDrawerStore } from '@/stores/drawerStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useThreadStore } from '@/stores/threadStore';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { getChatModelLabel } from '@/lib/chatRuntime';
import {
  useAgentConsultStore,
  selectByThread,
  type AgentConsultation,
} from '@/stores/agentConsultStore';
import RichBody from '@/components/rich/RichBody';

const AGENT_LABEL: Record<string, string> = {
  luca: 'Luca',
  anima: 'Anima',
  vektor: 'Vektor',
};

// Monochrome treatment matches the council panel and the wider chat
// aesthetic. Per-character chrome color is reserved for higher-order
// surfaces (sub-agent visualization, agent profile cards) where identity
// is the topic, not an observability detail.
const NEUTRAL_TINT = 'var(--text-tertiary)';

function agentLabel(agent: string, customNameById?: Map<string, string>): string {
  const clean = agent.trim();
  if (!clean) return 'Luca';
  const lower = clean.toLowerCase();
  if (AGENT_LABEL[lower]) return AGENT_LABEL[lower];
  if (lower.startsWith('model:')) return getChatModelLabel(clean.slice('model:'.length));
  if (clean.includes('/')) return getChatModelLabel(clean);
  const custom = customNameById?.get(clean) ?? customNameById?.get(lower);
  if (custom) return custom;
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

function StatusPill({ status }: { status: AgentConsultation['status'] }) {
  const text =
    status === 'pending' ? 'asking…' :
    status === 'completed' ? 'replied' :
    status === 'failed' ? 'failed' :
    status;
  const colour =
    status === 'pending' ? 'var(--text-ghost)' :
    status === 'failed' ? 'var(--danger)' :
    'var(--text-tertiary)';
  return (
    <span
      style={{
        fontFamily: 'var(--font-mono)',
        fontSize: 9,
        letterSpacing: 'var(--track-mono)',
        textTransform: 'uppercase',
        color: colour,
      }}
    >
      {text}
    </span>
  );
}

function ConsultationItem({
  consult,
  desktop,
  customNameById,
}: {
  consult: AgentConsultation;
  desktop: boolean;
  customNameById: Map<string, string>;
}) {
  if (desktop) {
    const labelText =
      consult.status === 'pending' ? 'Asking…' : consult.status === 'completed' ? 'Replied' : 'Failed';
    const fromName = agentLabel(consult.from_agent, customNameById);
    const toName = agentLabel(consult.to_agent, customNameById);
    return (
      <article className="poly-consult-item">
        <div className="poly-drawer-card__meta">
          <span className="poly-consult-pair">
            <AgentFace id={consult.from_agent} name={fromName} size={18} variant="rail" />
            <strong className="poly-consult-name">{fromName}</strong>
            <span aria-hidden="true">→</span>
            <AgentFace id={consult.to_agent} name={toName} size={18} variant="rail" />
            <strong className="poly-consult-name">{toName}</strong>
            <span aria-hidden="true">·</span>
            <time dateTime={consult.created_at} title={formatMonthDayTime(consult.created_at)}>
              {formatClockTime(consult.created_at)}
            </time>
          </span>
          <span className="poly-trace-item-status">
            {consult.status === 'failed' && (
              <span className="poly-status-dot poly-status-dot--failed" aria-hidden="true" />
            )}
            <span>{labelText}</span>
          </span>
        </div>
        <div className="poly-consult-turn">
          <div className="poly-obs-msg__meta">{fromName} asked</div>
          <p className="poly-consult-body">{consult.question}</p>
        </div>
        <div className="poly-consult-turn poly-consult-turn--reply">
          <div className="poly-obs-msg__meta">
            {toName} {consult.status === 'pending' ? 'is thinking' : 'replied'}
          </div>
          {consult.response ? (
            <RichBody source={consult.response} className="rich-body--compact" />
          ) : consult.status === 'failed' ? (
            <p className="poly-inspector-empty-line" style={{ margin: 0 }}>
              {consult.error || 'No response captured.'}
            </p>
          ) : (
            <p className="poly-inspector-empty-line" style={{ margin: 0 }}>
              Waiting for {toName}…
            </p>
          )}
        </div>
      </article>
    );
  }
  return (
    <article
      style={{
        borderTop: '1px solid var(--border-faint)',
        padding: '20px 0 22px',
      }}
    >
      <div
        className="flex items-baseline justify-between"
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: 9,
          letterSpacing: 'var(--track-mono)',
          color: 'var(--text-ghost)',
          textTransform: 'uppercase',
          marginBottom: 14,
          gap: 10,
        }}
      >
        <span>
          <span style={{ color: NEUTRAL_TINT }}>{agentLabel(consult.from_agent, customNameById)}</span>
          {' → '}
          <span style={{ color: NEUTRAL_TINT }}>{agentLabel(consult.to_agent, customNameById)}</span>
          {' · '}
          {formatTime(consult.created_at)}
        </span>
        <StatusPill status={consult.status} />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div
          style={{
            borderLeft: '2px solid var(--border-subtle)',
            paddingLeft: 12,
          }}
        >
          <div
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 9,
              letterSpacing: 'var(--track-mono)',
              color: 'var(--text-ghost)',
              textTransform: 'uppercase',
              marginBottom: 6,
            }}
          >
            {agentLabel(consult.from_agent, customNameById)} asked
          </div>
          <p style={{ margin: 0, color: 'var(--text-body)', fontSize: 13.5, lineHeight: 1.6 }}>
            {consult.question}
          </p>
        </div>

        <div
          style={{
            borderLeft: '2px solid var(--border-subtle)',
            paddingLeft: 12,
          }}
        >
          <div
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 9,
              letterSpacing: 'var(--track-mono)',
              color: 'var(--text-ghost)',
              textTransform: 'uppercase',
              marginBottom: 6,
            }}
          >
            {agentLabel(consult.to_agent, customNameById)} {consult.status === 'pending' ? 'is thinking' : 'said'}
          </div>
          {consult.response ? (
            <RichBody source={consult.response} className="rich-body--compact" />
          ) : consult.status === 'failed' ? (
            <p style={{ margin: 0, color: 'var(--text-ghost)', fontSize: 13.5, lineHeight: 1.6 }}>
              {consult.error || 'No response captured.'}
            </p>
          ) : (
            <p style={{ margin: 0, color: 'var(--text-ghost)', fontSize: 13.5, lineHeight: 1.6, fontStyle: 'italic' }}>
              waiting for {agentLabel(consult.to_agent, customNameById)}…
            </p>
          )}
        </div>
      </div>
    </article>
  );
}

export default function AgentDialogueDrawer() {
  const close = useDrawerStore((s) => s.close);
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const payload = useDrawerStore((s) => s.payload) as { threadId?: string } | null;
  const currentThreadId = useThreadStore((s) => s.currentThreadId);
  const threadId = payload?.threadId || currentThreadId;
  const consultations = useAgentConsultStore(selectByThread(threadId));
  const customAgents = useAgentSettingsStore((s) => s.agents);
  const customNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of customAgents) {
      map.set(a.id, a.name);
      map.set(a.id.toLowerCase(), a.name);
    }
    return map;
  }, [customAgents]);

  const counts = useMemo(() => {
    const total = consultations.length;
    const pending = consultations.filter((c) => c.status === 'pending').length;
    return { total, pending };
  }, [consultations]);

  return (
    <>
      <DrawerHeader>
        <div className="drawer-header-col">
          {isDesktopShell ? (
            <div className="poly-drawer-title-row">
              <DrawerTitle>Agent dialogue</DrawerTitle>
              {counts.total > 0 && (
                <span className="poly-drawer-title-count">{counts.total}</span>
              )}
            </div>
          ) : (
            <>
              <DrawerCrumb num={counts.pending || counts.total || '—'} label={counts.pending ? 'asking now' : counts.total ? 'consultations' : 'no consultations yet'} />
              <DrawerTitle>Agent dialogue</DrawerTitle>
            </>
          )}
        </div>
        <DrawerEscChip />
        <DrawerCloseBtn onClick={close} ariaLabel="Close agent dialogue" />
      </DrawerHeader>
      <DrawerBody>
        {consultations.length === 0 ? (
          <DrawerSection>
            <p
              className={isDesktopShell ? 'poly-inspector-empty-line' : undefined}
              style={isDesktopShell ? { margin: 0 } : { color: 'var(--text-ghost)', fontSize: 13, lineHeight: 1.7 }}
            >
              When any model or companion reaches out to another model or companion for a perspective during this conversation, the back-and-forth shows up here.
            </p>
          </DrawerSection>
        ) : (
          <DrawerSection>
            <DrawerSectionLabel>This thread</DrawerSectionLabel>
            <div className={isDesktopShell ? 'poly-consult-list' : undefined}>
              {consultations.map((c) => (
                <ConsultationItem key={c.id} consult={c} desktop={isDesktopShell} customNameById={customNameById} />
              ))}
            </div>
          </DrawerSection>
        )}
      </DrawerBody>
    </>
  );
}

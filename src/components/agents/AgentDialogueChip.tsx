// Compact chip that surfaces above the chat composer when an agent is mid-
// consultation with another agent (or has any consultations in this
// thread's history). Click opens the agent-dialogue drawer to see the
// full back-and-forth.

import { useMemo } from 'react';
import { useDrawerStore } from '@/stores/drawerStore';
import { selectByThread, useAgentConsultStore } from '@/stores/agentConsultStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useThreadStore } from '@/stores/threadStore';

function formatAgentLabel(id: string | null | undefined, nameById: Map<string, string>): string {
  const clean = String(id || '').trim();
  if (!clean) return 'Agent';
  const known = nameById.get(clean);
  if (known) return known;
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export default function AgentDialogueChip() {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const open = useDrawerStore((s) => s.open);
  const currentThreadId = useThreadStore((s) => s.currentThreadId);
  const availableAgents = useAgentScopeStore((s) => s.availableAgents);
  const consults = useAgentConsultStore(selectByThread(currentThreadId));
  const pending = useMemo(
    () => consults.filter((c) => c.status === 'pending').length,
    [consults],
  );
  const nameById = useMemo(
    () => new Map(availableAgents.map((a) => [a.id, a.name])),
    [availableAgents],
  );

  if (consults.length === 0) return null;

  // Most recent first — these are descending by created_at in the store.
  const headline = consults[0];
  const isAsking = pending > 0;
  const fromLabel = formatAgentLabel(headline.from_agent || 'luca', nameById);
  const targetLabel = formatAgentLabel(headline.to_agent, nameById);

  return (
    <button
      type="button"
      onClick={() => open('agent-dialogue', currentThreadId ? { threadId: currentThreadId } : undefined)}
      title="Open agent dialogue"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        padding: '6px 12px',
        borderRadius: 999,
        border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--surface-raised)',
        color: 'var(--text-tertiary)',
        fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
        fontSize: isDesktopShell ? 12 : 10,
        letterSpacing: isDesktopShell ? '-0.004em' : 'var(--track-mono)',
        textTransform: isDesktopShell ? 'none' : 'uppercase',
        cursor: 'pointer',
      }}
      aria-label={isAsking ? `${fromLabel} is asking ${targetLabel}` : `Open agent dialogue (${consults.length} consultation${consults.length === 1 ? '' : 's'})`}
    >
      <span
        // Monochrome dot — pulses when a consultation is in flight.
        // The signal is the pulse + the "asking" label, not chrome color.
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: isAsking ? 'var(--text-secondary)' : 'var(--text-ghost)',
          animation: isAsking ? 'm-pulse 1.6s ease-in-out infinite' : undefined,
        }}
        aria-hidden="true"
      />
      <span>
        {isAsking
          ? `${fromLabel} → ${targetLabel} · asking`
          : `${fromLabel} ↔ ${targetLabel} · ${consults.length} ${consults.length === 1 ? 'reply' : 'replies'}`}
      </span>
    </button>
  );
}

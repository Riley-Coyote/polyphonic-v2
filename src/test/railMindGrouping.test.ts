import { describe, expect, it } from 'vitest';
import { buildMindBranches, resolveThreadMindId } from '@/lib/railMindGrouping';
import type { Thread } from '@/stores/threadStore';
import type { AgentScope } from '@/stores/agentScopeStore';

function makeThread(overrides: Partial<Thread>): Thread {
  return {
    id: overrides.id ?? 'thread-1',
    user_id: 'user-1',
    title: overrides.title ?? 'Sample chat',
    pinned: overrides.pinned ?? false,
    starred: overrides.starred ?? false,
    archived: overrides.archived ?? false,
    heat: 'warm',
    agent_id: overrides.agent_id ?? 'luca',
    primary_agent_id: overrides.primary_agent_id ?? overrides.agent_id ?? 'luca',
    participating_agent_ids: overrides.participating_agent_ids ?? [],
    runtime_mode: overrides.runtime_mode ?? 'agent',
    selected_model: overrides.selected_model ?? null,
    project_id: overrides.project_id ?? null,
    created_at: overrides.created_at ?? '2026-12-01T10:00:00Z',
    updated_at: overrides.updated_at ?? '2026-12-01T10:00:00Z',
  };
}

const AGENTS: AgentScope[] = [
  { id: 'luca', name: 'Luca' },
  { id: 'lyra', name: 'Lyra' },
  { id: 'model-gpt-astra', name: 'GPT-6.3 Astra' },
  { id: 'clarity', name: 'Clarity' },
];

describe('railMindGrouping', () => {
  it('assigns classic model threads to their Model-Mind even if agent_id was legacy luca', () => {
    const legacyAstra = makeThread({
      id: 't-astra',
      agent_id: 'luca',
      primary_agent_id: 'luca',
      runtime_mode: 'classic',
      selected_model: 'openai/gpt-6.3-astra',
    });
    expect(resolveThreadMindId(legacyAstra)).toBe('model-gpt-astra');
  });

  it('places every non-project thread under exactly one mind with zero duplication', () => {
    const threads: Thread[] = [
      makeThread({ id: 't-luca-old', title: 'Luca old', agent_id: 'luca', updated_at: '2026-12-01T10:00:00Z' }),
      makeThread({ id: 't-luca-pin', title: 'Luca pinned', agent_id: 'luca', pinned: true, updated_at: '2026-11-01T10:00:00Z' }),
      makeThread({
        id: 't-astra',
        title: 'Astra check',
        agent_id: 'model-gpt-astra',
        primary_agent_id: 'model-gpt-astra',
        runtime_mode: 'classic',
        selected_model: 'openai/gpt-6.3-astra',
        updated_at: '2026-12-12T10:00:00Z',
      }),
      makeThread({ id: 't-lyra', title: 'Lyra note', agent_id: 'lyra', updated_at: '2026-12-10T10:00:00Z' }),
      makeThread({ id: 't-proj', title: 'Project chat', agent_id: 'luca', project_id: 'proj-1', updated_at: '2026-12-13T10:00:00Z' }),
    ];

    const { activeBranches, idleMinds } = buildMindBranches({
      threads,
      agents: AGENTS,
      activeMindId: 'model-gpt-astra',
    });

    // Luca anchored first, then GPT-6.3 Astra (newer), then Lyra
    expect(activeBranches.map((b) => b.id)).toEqual(['luca', 'model-gpt-astra', 'lyra']);

    // Project thread excluded; each loose thread appears exactly once
    const allIds = activeBranches.flatMap((b) => b.threads.map((t) => t.id));
    expect(allIds).toHaveLength(4);
    expect(new Set(allIds).size).toBe(4);
    expect(allIds).not.toContain('t-proj');

    // Pinned thread sorts first inside Luca's branch
    expect(activeBranches[0].threads.map((t) => t.id)).toEqual(['t-luca-pin', 't-luca-old']);

    // Idle companion without threads sits cleanly in idleMinds
    expect(idleMinds.map((m) => m.id)).toEqual(['clarity']);
  });

  it('surfaces an active unsaved draft model mind even before its first message is sent', () => {
    const threads: Thread[] = [
      makeThread({ id: 't-luca', title: 'Hello', agent_id: 'luca', updated_at: '2026-12-10T10:00:00Z' }),
    ];

    const { activeBranches } = buildMindBranches({
      threads,
      agents: AGENTS,
      activeMindId: 'model-claude-opus',
      activeMindName: 'Claude Opus 5.5',
    });

    expect(activeBranches.map((b) => b.id)).toEqual(['luca', 'model-claude-opus']);
    expect(activeBranches[1].name).toBe('Claude Opus 5.5');
    expect(activeBranches[1].isModelMind).toBe(true);
    expect(activeBranches[1].threads).toEqual([]);
  });

  it('filters across both thread titles and mind names cleanly', () => {
    const threads: Thread[] = [
      makeThread({ id: 't-luca', title: 'Morning walk', agent_id: 'luca' }),
      makeThread({
        id: 't-astra',
        title: 'Architecture notes',
        agent_id: 'model-gpt-astra',
        runtime_mode: 'classic',
        selected_model: 'openai/gpt-6.3-astra',
      }),
    ];

    const byMind = buildMindBranches({ threads, agents: AGENTS, query: 'astra' });
    expect(byMind.activeBranches.map((b) => b.id)).toEqual(['model-gpt-astra']);
    expect(byMind.activeBranches[0].threads.map((t) => t.id)).toEqual(['t-astra']);

    const byTitle = buildMindBranches({ threads, agents: AGENTS, query: 'morning' });
    expect(byTitle.activeBranches.map((b) => b.id)).toEqual(['luca']);
    expect(byTitle.activeBranches[0].threads.map((t) => t.id)).toEqual(['t-luca']);
  });
});

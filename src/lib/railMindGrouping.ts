import type { Thread } from '@/stores/threadStore';
import type { AgentScope } from '@/stores/agentScopeStore';
import {
  isModelMindId,
  resolveModelMindDescriptor,
  resolveModelMindId,
} from '@/lib/modelMinds';
import { plainExpressionTail, plainExpressionText } from '@/lib/ink';

export interface MindBranch {
  id: string;
  name: string;
  isModelMind: boolean;
  threads: Thread[];
  latestUpdatedAt: number;
}

export interface GroupedMindBranches {
  activeBranches: MindBranch[];
  idleMinds: AgentScope[];
  mindNameById: Map<string, string>;
}

function cleanLabel(raw: string | null | undefined, fallback: string): string {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  const cleaned = plainExpressionTail(plainExpressionText(trimmed)).trim();
  return cleaned || fallback;
}

function parseMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Resolves the single truthful mind owner for a conversation thread.
 * Classic model threads map to their canonical Model-Mind ID (e.g.
 * `model-gpt-astra`) even on older records whose `agent_id` still says `luca`,
 * so frontier-model chats never leak under Luca's branch.
 */
export function resolveThreadMindId(thread: Pick<
  Thread,
  'agent_id' | 'primary_agent_id' | 'runtime_mode' | 'selected_model'
>): string {
  const primary = thread.primary_agent_id?.trim() || '';
  const agent = thread.agent_id?.trim() || '';

  if (thread.runtime_mode === 'classic' && thread.selected_model) {
    if (primary && isModelMindId(primary)) return primary;
    if (agent && isModelMindId(agent)) return agent;
    return resolveModelMindId(thread.selected_model);
  }

  return primary || agent || 'luca';
}

function fallbackNameForMindId(
  id: string,
  sampleThread?: Thread,
): string {
  if (id === 'luca') return 'Luca';
  if (sampleThread?.selected_model) {
    return resolveModelMindDescriptor(sampleThread.selected_model).defaultName;
  }
  const stripped = id.startsWith('model-') ? id.slice('model-'.length) : id;
  return stripped
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => (part.toLowerCase() === 'gpt' ? 'GPT' : part[0].toUpperCase() + part.slice(1)))
    .join(' ');
}

function sortBranchThreads(threads: Thread[]): Thread[] {
  return [...threads].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    if (Boolean(a.starred) !== Boolean(b.starred)) return a.starred ? -1 : 1;
    return parseMs(b.updated_at) - parseMs(a.updated_at);
  });
}

/**
 * Partitions non-project threads into truthful, non-overlapping mind branches.
 * Every thread appears under exactly one mind; idle minds with zero loose
 * conversations are returned separately so they can sit neatly tucked away.
 */
export function buildMindBranches(params: {
  threads: Thread[];
  agents: AgentScope[];
  activeMindId?: string | null;
  activeMindName?: string | null;
  query?: string;
}): GroupedMindBranches {
  const { threads, agents, activeMindId, activeMindName, query } = params;
  const q = (query ?? '').trim().toLowerCase();

  const mindNameById = new Map<string, string>();
  mindNameById.set('luca', 'Luca');
  for (const agent of agents) {
    const id = agent.id.trim();
    if (!id) continue;
    mindNameById.set(id, cleanLabel(agent.name, id));
  }
  if (activeMindId && activeMindName?.trim()) {
    const cleanActive = activeMindName.trim();
    if (!mindNameById.has(activeMindId)) {
      mindNameById.set(activeMindId, cleanActive);
    }
  }

  const threadsByMind = new Map<string, Thread[]>();
  const sampleByMind = new Map<string, Thread>();

  for (const t of threads) {
    if (t.project_id) continue;
    const ownerId = resolveThreadMindId(t);
    if (!sampleByMind.has(ownerId)) sampleByMind.set(ownerId, t);
    if (q) {
      const titleMatches = cleanLabel(t.title, 'New conversation').toLowerCase().includes(q);
      const mindLabel = (mindNameById.get(ownerId) || fallbackNameForMindId(ownerId, t)).toLowerCase();
      const mindMatches = mindLabel.includes(q);
      if (!titleMatches && !mindMatches) continue;
    }
    const list = threadsByMind.get(ownerId);
    if (list) list.push(t);
    else threadsByMind.set(ownerId, [t]);
  }

  // Ensure every thread owner has a clean display name
  for (const [ownerId, sample] of sampleByMind.entries()) {
    if (!mindNameById.has(ownerId)) {
      mindNameById.set(ownerId, fallbackNameForMindId(ownerId, sample));
    }
  }

  const normalizedActiveId = activeMindId?.trim() || null;

  // Candidate IDs for active branches: minds with matching threads, plus Luca
  // and the currently active mind (when not filtered out by a search query).
  const activeIds = new Set<string>(threadsByMind.keys());
  if (!q) {
    activeIds.add('luca');
    if (normalizedActiveId) activeIds.add(normalizedActiveId);
  } else {
    // Also surface any mind whose name directly matches the filter query.
    for (const [id, name] of mindNameById.entries()) {
      if (name.toLowerCase().includes(q)) activeIds.add(id);
    }
  }

  const activeBranches: MindBranch[] = [];
  for (const id of activeIds) {
    const rawList = threadsByMind.get(id) ?? [];
    const sorted = sortBranchThreads(rawList);
    const latestUpdatedAt = sorted.length > 0 ? parseMs(sorted[0].updated_at) : 0;
    const name = mindNameById.get(id) || fallbackNameForMindId(id, sampleByMind.get(id));
    mindNameById.set(id, name);
    activeBranches.push({
      id,
      name,
      isModelMind: isModelMindId(id),
      threads: sorted,
      latestUpdatedAt,
    });
  }

  // Stable, predictable ordering:
  // - Luca stays anchored at the top as the primary resident.
  // - Other active minds follow by most recent conversation activity, with
  //   the currently focused draft mind surfaced right after Luca if it has no
  //   saved threads yet.
  activeBranches.sort((a, b) => {
    if (a.id === 'luca') return -1;
    if (b.id === 'luca') return 1;
    const aActiveNoThreads = a.id === normalizedActiveId && a.threads.length === 0;
    const bActiveNoThreads = b.id === normalizedActiveId && b.threads.length === 0;
    if (aActiveNoThreads !== bActiveNoThreads) return aActiveNoThreads ? -1 : 1;
    if (b.latestUpdatedAt !== a.latestUpdatedAt) return b.latestUpdatedAt - a.latestUpdatedAt;
    return a.name.localeCompare(b.name);
  });

  const idleMinds: AgentScope[] = [];
  if (!q) {
    for (const agent of agents) {
      const id = agent.id.trim();
      if (!id || activeIds.has(id)) continue;
      idleMinds.push({ id, name: mindNameById.get(id) || agent.name || id });
    }
    idleMinds.sort((a, b) => a.name.localeCompare(b.name));
  }

  return { activeBranches, idleMinds, mindNameById };
}

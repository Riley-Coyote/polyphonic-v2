import { create } from 'zustand';
import { supabase } from '@/integrations/supabase/client';

export interface AgentScope {
  id: string;
  name: string;
}

interface State {
  activeAgentId: string;
  availableAgents: AgentScope[];
  loading: boolean;
  load: (userId: string, preferredId?: string | null) => Promise<void>;
  setActiveAgent: (id: string) => void;
  upsertAvailableAgent: (agent: AgentScope) => void;
}

export const useAgentScopeStore = create<State>((set, get) => ({
  activeAgentId: 'luca',
  availableAgents: [{ id: 'luca', name: 'Luca' }],
  loading: false,
  load: async (userId, preferredId) => {
    set({ loading: true });
    const { data, error } = await supabase
      .from('agent_configs')
      .select('id, name, pending')
      .eq('user_id', userId)
      .eq('pending', false)
      .neq('id', 'observer')
      .order('name', { ascending: true });
    if (error) {
      console.warn('[agentScopeStore] load failed', error);
      set({ loading: false });
      return;
    }
    const seen = new Set<string>();
    const agents: AgentScope[] = [];
    for (const row of data ?? []) {
      const id = String(row.id || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      agents.push({ id, name: String(row.name || id) });
    }
    if (!seen.has('luca')) agents.unshift({ id: 'luca', name: 'Luca' });
    agents.sort((a, b) => (a.id === 'luca' ? -1 : b.id === 'luca' ? 1 : a.name.localeCompare(b.name)));
    const current = get().activeAgentId;
    let activeAgentId = agents.some((agent) => agent.id === current) ? current : 'luca';
    // Seed from the adopted landing agent so secondary surfaces (memory / mind /
    // journal) default to the same agent the chat hero shows — only when the
    // user hasn't already moved off the default Luca scope.
    if (
      activeAgentId === 'luca' &&
      preferredId &&
      preferredId !== 'luca' &&
      agents.some((agent) => agent.id === preferredId)
    ) {
      activeAgentId = preferredId;
    }
    set({ availableAgents: agents, activeAgentId, loading: false });
  },
  setActiveAgent: (id) => set({ activeAgentId: id }),
  upsertAvailableAgent: (agent) =>
    set((state) => {
      const id = String(agent.id || '').trim();
      if (!id) return state;
      const name = String(agent.name || id).trim() || id;
      const next = state.availableAgents.some((a) => a.id === id)
        ? state.availableAgents.map((a) => (a.id === id ? { id, name } : a))
        : [...state.availableAgents, { id, name }];
      next.sort((a, b) => (a.id === 'luca' ? -1 : b.id === 'luca' ? 1 : a.name.localeCompare(b.name)));
      return { availableAgents: next };
    }),
}));

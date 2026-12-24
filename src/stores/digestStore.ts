/**
 * digestStore — Daily Mnemos digest of engrams formed today.
 *
 * The digest is built server-side by `mnemos-digest-build` (cron + on-demand).
 * The user reviews each engram (confirm / reject / edit) via
 * `mnemos-digest-action`. We subscribe to engrams scoped to the current
 * digest_id so review actions stream live.
 */
import { create } from 'zustand';
import { supabase } from '@/integrations/supabase/client';
import { ENGRAM_UI_SELECT } from '@/stores/memoryStore';

// Explicit UI projection reusing ENGRAM_UI_SELECT + digest review metadata (never fetches 1536-dim `embedding`).
const DIGEST_ENGRAM_SELECT = [
  ENGRAM_UI_SELECT,
  'digest_id',
  'reviewed_at',
  'reviewed_by',
  'review_decision',
  'digest_suggestion_action',
  'digest_suggestion_reason',
  'digest_suggestion_confidence',
  'digest_suggested_by',
  'digest_suggestion_model',
  'digest_suggestion_generated_at',
].join(',');

const DIGEST_ROW_SELECT = [
  'id',
  'user_id',
  'agent_id',
  'digest_date',
  'generated_at',
  'finalized_at',
  'engram_count',
  'reviewed_count',
  'status',
  'summary',
].join(',');

export interface DigestRow {
  id: string;
  user_id: string;
  agent_id: string;
  digest_date: string;
  generated_at: string;
  finalized_at: string | null;
  engram_count: number;
  reviewed_count: number;
  status: 'open' | 'finalized' | 'auto_finalized' | 'expired';
  summary: string | null;
}

export interface DigestEngram {
  id: string;
  user_id: string;
  agent_id: string;
  content: string;
  engram_type: string;
  strength: number;
  stability: number;
  surprise_score: number;
  emotional_valence: number;
  emotional_arousal: number;
  tags: string[];
  source_context: Record<string, unknown> | null;
  state: string;
  digest_id: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  review_decision: string | null;
  digest_suggestion_action: 'keep' | 'release' | 'distill' | null;
  digest_suggestion_reason: string | null;
  digest_suggestion_confidence: number | null;
  digest_suggested_by: string | null;
  digest_suggestion_model: string | null;
  digest_suggestion_generated_at: string | null;
  created_at: string;
  content_integrity_status?: 'valid' | 'suspect' | 'rejected';
  content_integrity_reason?: string | null;
  content_hidden_at?: string | null;
}

interface DigestState {
  digest: DigestRow | null;
  engrams: DigestEngram[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  load: (userId: string, agentId?: string) => Promise<void>;
  refresh: (userId?: string, agentId?: string) => Promise<void>;
  subscribe: (userId: string, agentId?: string) => () => void;
  confirm: (engramId: string) => Promise<void>;
  reject: (engramId: string) => Promise<void>;
  edit: (engramId: string, patch: { content?: string; tags?: string[] }) => Promise<void>;
  confirmAll: () => Promise<void>;
}

async function callAction(
  engramId: string,
  action: 'confirm' | 'reject' | 'edit',
  patch?: { content?: string; tags?: string[] },
) {
  const { data, error } = await supabase.functions.invoke('mnemos-digest-action', {
    body: { engram_id: engramId, action, patch },
  });
  if (error) throw error;
  return (data as { engram?: DigestEngram })?.engram ?? null;
}

export const useDigestStore = create<DigestState>((set, get) => ({
  digest: null,
  engrams: [],
  loading: false,
  refreshing: false,
  error: null,

  load: async (userId, agentId = 'luca') => {
    set({ loading: true, error: null });
    const today = new Date().toISOString().slice(0, 10);
    const initialRes = await supabase
      .from('mnemos_digests')
      .select(DIGEST_ROW_SELECT)
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .eq('digest_date', today)
      .maybeSingle();

    if (initialRes.error) {
      set({ digest: null, engrams: [], loading: false, error: initialRes.error.message });
      return;
    }

    let digest = initialRes.data as unknown as DigestRow | null;

    // Build on-demand if no digest yet for today
    if (!digest) {
      try {
        const buildRes = await supabase.functions.invoke('mnemos-digest-build', { body: { agent_id: agentId } });
        if (buildRes.error) {
          set({
            digest: null,
            engrams: [],
            loading: false,
            error: buildRes.error.message || 'Could not build today’s digest.',
          });
          return;
        }
        const rebuiltRes = await supabase
          .from('mnemos_digests')
          .select(DIGEST_ROW_SELECT)
          .eq('user_id', userId)
          .eq('agent_id', agentId)
          .eq('digest_date', today)
          .maybeSingle();
        if (rebuiltRes.error) {
          set({ digest: null, engrams: [], loading: false, error: rebuiltRes.error.message });
          return;
        }
        digest = rebuiltRes.data as unknown as DigestRow | null;
      } catch (e) {
        console.error('[digestStore] build failed', e);
        set({
          digest: null,
          engrams: [],
          loading: false,
          error: e instanceof Error ? e.message : 'Could not build today’s digest.',
        });
        return;
      }
    }

    if (!digest) {
      set({ digest: null, engrams: [], loading: false, error: null });
      return;
    }

    const { data: engrams, error } = await supabase
      .from('engrams')
      .select(DIGEST_ENGRAM_SELECT)
      .eq('digest_id', digest.id)
      .eq('agent_id', agentId)
      .order('surprise_score', { ascending: false });

    if (error) {
      set({ loading: false, error: error.message });
      return;
    }
    set({
      digest,
      engrams: ((engrams ?? []) as unknown as DigestEngram[]).filter(
        (engram) => !engram.content_hidden_at && engram.content_integrity_status !== 'rejected',
      ),
      loading: false,
      error: null,
    });
  },

  refresh: async (userId, agentId) => {
    set({ refreshing: true, error: null });
    try {
      const activeAgentId = agentId || get().digest?.agent_id || 'luca';
      const buildRes = await supabase.functions.invoke('mnemos-digest-build', { body: { agent_id: activeAgentId } });
      if (buildRes.error) {
        set({ error: buildRes.error.message || 'Could not refresh today’s digest.' });
        return;
      }
      let targetUserId = userId || get().digest?.user_id;
      if (!targetUserId) {
        const { data: authData } = await supabase.auth.getUser();
        targetUserId = authData.user?.id;
      }
      if (targetUserId) {
        await get().load(targetUserId, activeAgentId);
      }
    } catch (e) {
      console.error('[digestStore] refresh failed', e);
      set({ error: e instanceof Error ? e.message : 'Could not refresh today’s digest.' });
    } finally {
      set({ refreshing: false });
    }
  },

  subscribe: (userId, agentId = 'luca') => {
    const channel = supabase
      .channel(`digest:${userId}:${agentId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'engrams', filter: `user_id=eq.${userId}` },
        (payload) => {
          const digestId = get().digest?.id;
          if (!digestId) return;
          const row = (payload.new ?? payload.old) as DigestEngram;
          if (!row || row.digest_id !== digestId) return;
          if ((row.agent_id || 'luca') !== agentId) return;
          if (row.content_hidden_at || row.content_integrity_status === 'rejected') {
            set((s) => ({ engrams: s.engrams.filter((engram) => engram.id !== row.id) }));
            return;
          }
          if (payload.eventType === 'UPDATE') {
            set((s) => ({
              engrams: s.engrams.map((e) => (e.id === row.id ? (payload.new as DigestEngram) : e)),
            }));
          } else if (payload.eventType === 'INSERT') {
            set((s) => ({ engrams: [payload.new as DigestEngram, ...s.engrams] }));
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'mnemos_digests', filter: `user_id=eq.${userId}` },
        (payload) => {
          const next = payload.new as DigestRow;
          if ((next.agent_id || 'luca') !== agentId) return;
          if (get().digest?.id === next.id) set({ digest: next });
        },
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  },

  confirm: async (id) => {
    const prev = get().engrams;
    set({ engrams: prev.map((e) => e.id === id ? { ...e, review_decision: 'confirmed', reviewed_by: 'user', reviewed_at: new Date().toISOString() } : e) });
    try { await callAction(id, 'confirm'); }
    catch { set({ engrams: prev }); }
  },

  reject: async (id) => {
    const prev = get().engrams;
    set({ engrams: prev.map((e) => e.id === id ? { ...e, review_decision: 'rejected', reviewed_by: 'user', reviewed_at: new Date().toISOString() } : e) });
    try { await callAction(id, 'reject'); }
    catch { set({ engrams: prev }); }
  },

  edit: async (id, patch) => {
    try {
      const updated = await callAction(id, 'edit', patch);
      if (updated) set((s) => ({ engrams: s.engrams.map((e) => e.id === id ? updated : e) }));
    } catch (e) { console.error('edit failed', e); }
  },

  confirmAll: async () => {
    const pending = get().engrams.filter((e) => !e.reviewed_at);
    for (const e of pending) await get().confirm(e.id);
  },
}));

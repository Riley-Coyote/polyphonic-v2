import { useCallback, useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import {
  burstFromTraceRow,
  useLiveMindStore,
  type RawContinuityTraceRow,
} from '@/stores/liveMindStore';
import { useMemoryStore, type Engram } from '@/stores/memoryStore';
import { useThreadStore } from '@/stores/threadStore';

/**
 * Passively syncs real live Mnemos recall & newly kept memory bursts into
 * `useLiveMindStore` while chatting — powering both the ambient top-of-chat
 * glistening Mind dust field and the docked Live Mind inspector.
 */
export function useLiveMindSync(agentId: string, threadId: string | null, enabled = true) {
  const user = useAuthStore((s) => s.user);
  const isStreaming = useThreadStore((s) => s.isStreaming);
  const messagesCount = useThreadStore((s) => s.messages.length);
  const pushBurst = useLiveMindStore((s) => s.pushBurst);
  const wasStreamingRef = useRef(false);
  const threadIdRef = useRef<string | null>(threadId);
  threadIdRef.current = threadId;

  const pollTrace = useCallback(
    async (animate: boolean) => {
      if (!user?.id || !threadId || !enabled) return;
      try {
        const { data, error } = await supabase
          .from('continuity_turn_traces')
          .select(
            'id,agent_id,thread_id,assistant_message_id,context_summary,write_summary,created_at,updated_at',
          )
          .eq('user_id', user.id)
          .eq('thread_id', threadId)
          .eq('agent_id', agentId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (error || !data) return;
        const burst = burstFromTraceRow(data as RawContinuityTraceRow, {
          kind: 'recall',
          animate,
        });
        if (burst) pushBurst(burst);
      } catch {
        // Silent background observer.
      }
    },
    [user?.id, threadId, agentId, enabled, pushBurst],
  );

  // Sync the finalized trace cleanly right after a live turn finishes (SSE
  // already delivers recall live during streaming; no aggressive 1.5s poll loop).
  useEffect(() => {
    if (!user?.id || !threadId || !enabled) {
      wasStreamingRef.current = isStreaming;
      return;
    }
    const justFinished = wasStreamingRef.current && !isStreaming;
    wasStreamingRef.current = isStreaming;
    if (isStreaming || !justFinished) return;

    const afterDone = window.setTimeout(() => {
      void pollTrace(true);
    }, 650);
    const afterWrites = window.setTimeout(() => {
      void pollTrace(false);
    }, 3800);
    return () => {
      window.clearTimeout(afterDone);
      window.clearTimeout(afterWrites);
    };
  }, [user?.id, threadId, enabled, isStreaming, messagesCount, pollTrace]);

  // Listen for newly written engrams in real time so fresh grains crystallize live
  // AND nascent minds (0 -> 1 memory) immediately awaken inside the Mind stage.
  useEffect(() => {
    if (!user?.id || !enabled) return;
    const channel = supabase
      .channel(`ambient-mind-dust-${user.id}-${agentId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'engrams',
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          const row = payload.new as Partial<Engram> & {
            id?: string;
            agent_id?: string | null;
            content?: string | null;
            created_at?: string | null;
          };
          if (!row?.id || (row.agent_id || 'luca') !== agentId) return;

          // If memoryStore is currently scoped to this agent, upsert the fresh
          // engram right away so a brand-new mind lights up on screen immediately.
          const memState = useMemoryStore.getState();
          if (memState.loadedKey === `${user.id}:${agentId}` && typeof row.content === 'string') {
            const nowIso = row.created_at || new Date().toISOString();
            memState.upsertEngram({
              id: row.id,
              user_id: user.id,
              agent_id: agentId,
              content: row.content,
              engram_type: row.engram_type ?? 'episodic',
              strength: typeof row.strength === 'number' ? row.strength : 0.75,
              stability: typeof row.stability === 'number' ? row.stability : 1,
              accessibility: typeof row.accessibility === 'number' ? row.accessibility : 0.9,
              emotional_valence: typeof row.emotional_valence === 'number' ? row.emotional_valence : 0,
              emotional_arousal: typeof row.emotional_arousal === 'number' ? row.emotional_arousal : 0.3,
              surprise_score: typeof row.surprise_score === 'number' ? row.surprise_score : 0.4,
              source_context: (row.source_context && typeof row.source_context === 'object' ? row.source_context : {}) as Record<string, unknown>,
              tags: Array.isArray(row.tags) ? row.tags : [],
              state: row.state ?? 'active',
              last_accessed_at: row.last_accessed_at || nowIso,
              access_count: typeof row.access_count === 'number' ? row.access_count : 1,
              created_at: nowIso,
              updated_at: row.updated_at || nowIso,
              content_integrity_status: row.content_integrity_status ?? 'valid',
              content_integrity_reason: row.content_integrity_reason ?? null,
              content_hidden_at: row.content_hidden_at ?? null,
            });
          }

          pushBurst({
            key: `kept:${row.id}`,
            kind: 'kept',
            agentId,
            threadId: threadIdRef.current ?? null,
            messageId: null,
            at: row.created_at || new Date().toISOString(),
            items: [
              {
                id: row.id,
                excerpt: typeof row.content === 'string' ? row.content.slice(0, 180) : '',
                activation: 1,
                score: 1,
                tags: [],
                timestamp: row.created_at ?? null,
              },
            ],
            writes: [{ name: 'mnemos_encode', status: 'written_after_turn' }],
            animate: true,
          });
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id, agentId, enabled, pushBurst]);
}

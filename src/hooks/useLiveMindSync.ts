import { useCallback, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import {
  burstFromTraceRow,
  useLiveMindStore,
  type RawContinuityTraceRow,
} from '@/stores/liveMindStore';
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
    [user?.id, threadId, enabled, pushBurst],
  );

  // When a turn is actively streaming or finishes, pick up the real trace promptly.
  useEffect(() => {
    if (!user?.id || !threadId || !enabled) return;
    if (isStreaming) {
      const id = window.setInterval(() => {
        void pollTrace(true);
      }, 1500);
      return () => window.clearInterval(id);
    }
    const afterDone = window.setTimeout(() => {
      void pollTrace(true);
    }, 650);
    return () => window.clearTimeout(afterDone);
  }, [user?.id, threadId, enabled, isStreaming, messagesCount, pollTrace]);

  // Listen for newly written engrams in real time so fresh grains crystallize live.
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
          const row = payload.new as {
            id?: string;
            agent_id?: string | null;
            content?: string | null;
            created_at?: string | null;
          };
          if (!row?.id || (row.agent_id || 'luca') !== agentId) return;
          pushBurst({
            key: `kept:${row.id}`,
            kind: 'kept',
            agentId,
            threadId: threadId ?? null,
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
            writes: [],
            animate: true,
          });
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id, agentId, threadId, enabled, pushBurst]);
}

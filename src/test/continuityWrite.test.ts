import { describe, expect, it } from 'vitest';
import {
  buildHypomnemaGatePayload,
  deriveMnemosExchangeEncodingContext,
  queueContinuityTurnWrites,
  stripCurrentTurnFromRecentTurns,
  type ContinuityWriteDeps,
} from '../../supabase/functions/_shared/continuity/write';

type SupabaseStub = Parameters<typeof buildHypomnemaGatePayload>[0]['supabase'];
type FetchCall = { url: string; body: Record<string, unknown>; auth: string };

const supabaseStub = {} as SupabaseStub;

function parseBody(value: unknown): Record<string, unknown> {
  return JSON.parse(String(value || '{}')) as Record<string, unknown>;
}

describe('Continuity Kernel write path', () => {
  it('builds one hypomnema gate payload with primary and observer provenance', () => {
    const payload = buildHypomnemaGatePayload({
      supabase: supabaseStub,
      userId: 'u1',
      threadId: 't1',
      agentId: 'luca',
      userMessage: 'this mattered',
      agentResponse: 'i am carrying it.',
      sourceMessageId: 'assistant-1',
      recentTurns: [
        { role: 'system', content: 'hidden' },
        { role: 'user', content: 'a' },
        { role: 'assistant', content: 'b' },
      ],
      observers: [
        { agentId: 'anima', contribution: 'anima saw the identity angle.' },
        { agentId: 'luca', contribution: 'same agent is ignored.' },
      ],
    });

    expect(payload.recent_turns).toEqual([
      { role: 'user', content: 'a' },
      { role: 'assistant', content: 'b' },
    ]);
    expect(payload.chain_write).toEqual([
      expect.objectContaining({
        agent_id: 'luca',
        source_message_id: 'assistant-1',
        density: 'primary',
      }),
      expect.objectContaining({
        agent_id: 'anima',
        source_message_id: 'assistant-1',
        density: 'observer',
        primary_agent_name: 'luca',
        your_contribution: 'anima saw the identity angle.',
      }),
    ]);
  });

  it('removes only the live turn from hypomnema recent turns', () => {
    expect(stripCurrentTurnFromRecentTurns([
      { role: 'user', content: 'yes' },
      { role: 'assistant', content: 'previous reply' },
      { role: 'user', content: 'hello again' },
      { role: 'assistant', content: 'Hello. The records are open.' },
    ], 'hello again', 'Hello. The records are open.')).toEqual([
      { role: 'user', content: 'yes' },
      { role: 'assistant', content: 'previous reply' },
    ]);

    expect(stripCurrentTurnFromRecentTurns([
      { role: 'user', content: 'hello again' },
      { role: 'assistant', content: 'older matching response' },
      { role: 'user', content: 'hello again' },
    ], 'hello again', 'different current answer')).toEqual([
      { role: 'user', content: 'hello again' },
      { role: 'assistant', content: 'older matching response' },
    ]);
  });

  it('marks explicit continuity-carry turns for Mnemos without forcing ordinary chat', () => {
    const ordinary = deriveMnemosExchangeEncodingContext(
      'what should we make for dinner?',
      'something simple and warm.',
    );
    expect(ordinary.tags).toEqual(['conversation']);
    expect(ordinary.source_context).toEqual({ type: 'chat_exchange' });

    const continuity = deriveMnemosExchangeEncodingContext(
      'fresh thread. what are you carrying from the last session?',
      'i am carrying the ember bridge distinction without turning it into a retrieval report.',
      [{ role: 'assistant', content: 'we named the difference between integration and access.' }],
    );
    expect(continuity.tags).toEqual(expect.arrayContaining([
      'conversation',
      'continuity',
      'felt-continuity',
      'continuity-carry',
    ]));
    expect(continuity.source_context).toMatchObject({
      type: 'chat_exchange',
      continuity_carry_reason: expect.stringContaining('continuity'),
    });
  });

  it('appends queued and resolved Mnemos write outcomes to a continuity trace', async () => {
    const rpcCalls: Array<{ fn: string; operation: Record<string, unknown> }> = [];
    const supabase = {
      from: () => ({}),
      rpc: (fn: string, params: Record<string, unknown>) => {
        rpcCalls.push({
          fn,
          operation: params.p_operation as Record<string, unknown>,
        });
        return { error: null };
      },
    } as never;

    const deps: ContinuityWriteDeps = {
      encodeMnemosExchange: async () => ({
        decision: 'encoded',
        agent_id: 'luca',
        salience: 0.82,
        engram_id: 'engram-1',
        source_message_id: 'assistant-1',
      }),
      log: () => {},
      warn: () => {},
    };

    queueContinuityTurnWrites({
      supabase,
      userId: 'user-1',
      threadId: 'thread-1',
      agentId: 'luca',
      userMessage: 'Please remember the blue lantern codename.',
      agentResponse: 'I will carry blue lantern 47.',
      sourceMessageId: 'assistant-1',
      runtimeProfile: 'classic',
      traceId: 'trace-1',
    }, deps);

    await Promise.resolve();
    await Promise.resolve();

    const mnemosTraceOps = rpcCalls
      .filter((call) => call.fn === 'append_continuity_trace_write')
      .map((call) => call.operation)
      .filter((operation) => operation.name === 'mnemos_encode');

    expect(mnemosTraceOps).toContainEqual(expect.objectContaining({
      status: 'queued',
      detail: expect.objectContaining({
        source_message_id: 'assistant-1',
      }),
    }));
    expect(mnemosTraceOps).toContainEqual(expect.objectContaining({
      status: 'written_after_turn',
      detail: expect.objectContaining({
        salience: 0.82,
        engram_ids: ['engram-1'],
      }),
    }));
  });

  it('queues all post-turn memory operations through the same reportable path', () => {
    const fetchCalls: FetchCall[] = [];
    const finalized: string[] = [];
    const encoded: string[] = [];
    const encodedSourceIds: Array<string | null | undefined> = [];
    const metadata: string[][] = [];

    const deps: ContinuityWriteDeps = {
      env: (name) => {
        if (name === 'DIALECTIC_ENABLED') return 'true';
        if (name === 'SUPABASE_URL') return 'https://example.supabase.co';
        if (name === 'SUPABASE_SERVICE_ROLE_KEY') return 'service-role';
        return undefined;
      },
      fetch: async (url, init) => {
        fetchCalls.push({
          url: String(url),
          body: parseBody(init?.body),
          auth: String((init?.headers as Record<string, string>)?.Authorization || ''),
        });
        return new Response('{}', { status: 200 });
      },
      finalizePendingRevisions: async (_supabase, _apiKey, revisions) => {
        finalized.push(...revisions.map((r) => r.id));
      },
	      encodeMnemosExchange: async (_supabase, _userId, agentId, userMessage, _agentResponse, _apiKey, _recentTurns, sourceMessageId) => {
	        encoded.push(`${agentId}:${userMessage}`);
        encodedSourceIds.push(sourceMessageId);
      },
      updateThreadAgentMetadata: async (_supabase, _threadId, primary, participants) => {
        metadata.push([primary, ...participants]);
      },
      log: () => {},
      warn: () => {},
    };

    const report = queueContinuityTurnWrites({
      supabase: supabaseStub,
      userId: 'u1',
      threadId: 't1',
      agentId: 'luca',
      userMessage: 'remember this',
      agentResponse: 'i will.',
      sourceMessageId: 'a1',
      apiKey: 'openrouter-key',
      authHeader: 'Bearer user-jwt',
      pendingRevisions: [{
        id: 'rev1',
        revision_type: 'correction',
        what_was_said: 'x',
        what_to_say_now: 'y',
        rationale: null,
        created_at: '2026-05-05T00:00:00.000Z',
      }],
      recentTurns: [{ role: 'user', content: 'remember this' }],
      observers: [{ agentId: 'anima', contribution: 'anima contribution' }],
    }, deps);

    expect(report.operations.every((op) => op.status === 'queued')).toBe(true);
    expect(finalized).toEqual(['rev1']);
	    expect(encoded).toEqual(['luca:remember this']);
    expect(encodedSourceIds).toEqual(['a1']);
    expect(metadata[0]).toEqual(['luca', 'luca', 'anima']);
    expect(fetchCalls.map((c) => c.url)).toEqual([
      'https://example.supabase.co/functions/v1/observer-watch',
      'https://example.supabase.co/functions/v1/mnemos-dialectic',
      'https://example.supabase.co/functions/v1/skills-distill',
      'https://example.supabase.co/functions/v1/hypomnema-gate',
    ]);
    expect(fetchCalls[0].body.source_message_id).toBe('a1');
    expect(fetchCalls[1].body.source_message_id).toBe('a1');
    expect(fetchCalls[2].body.source_message_id).toBe('a1');
    expect(fetchCalls.at(-1)?.auth).toBe('Bearer service-role');
    expect(fetchCalls.at(-1)?.body.chain_write).toHaveLength(2);
    expect(report.operations).toContainEqual(expect.objectContaining({
      name: 'mnemos_encode',
      status: 'queued',
      detail: expect.objectContaining({
        decision: 'queued',
        agent_ids: ['luca'],
        source_message_id: 'a1',
      }),
    }));
	  });

	  it('keeps Classic Chat writes quiet except shared and model-family Mnemos encoding', () => {
	    const fetchCalls: FetchCall[] = [];
	    const encoded: string[] = [];
	    const metadata: string[][] = [];

	    const deps: ContinuityWriteDeps = {
	      env: (name) => {
	        if (name === 'DIALECTIC_ENABLED') return 'true';
	        if (name === 'SUPABASE_URL') return 'https://example.supabase.co';
	        if (name === 'SUPABASE_SERVICE_ROLE_KEY') return 'service-role';
	        return undefined;
	      },
	      fetch: async (url, init) => {
	        fetchCalls.push({
	          url: String(url),
	          body: parseBody(init?.body),
	          auth: String((init?.headers as Record<string, string>)?.Authorization || ''),
	        });
	        return new Response('{}', { status: 200 });
	      },
	      finalizePendingRevisions: async () => {},
	      encodeMnemosExchange: async (_supabase, _userId, agentId, userMessage) => {
	        encoded.push(`${agentId}:${userMessage}`);
	      },
	      updateThreadAgentMetadata: async (_supabase, _threadId, primary, participants) => {
	        metadata.push([primary, ...participants]);
	      },
	      log: () => {},
	      warn: () => {},
	    };

	    const report = queueContinuityTurnWrites({
	      supabase: supabaseStub,
	      userId: 'u1',
	      threadId: 't1',
	      agentId: 'luca',
	      runtimeProfile: 'classic',
	      memoryAgentIds: ['classic:shared', 'classic:family:openai'],
	      userMessage: 'remember this quietly',
	      agentResponse: 'i will.',
	      sourceMessageId: 'a1',
	      apiKey: 'openrouter-key',
	      authHeader: 'Bearer user-jwt',
	      pendingRevisions: [{
	        id: 'rev1',
	        revision_type: 'correction',
	        what_was_said: 'x',
	        what_to_say_now: 'y',
	        rationale: null,
	        created_at: '2026-05-05T00:00:00.000Z',
	      }],
	    }, deps);

	    expect(encoded).toEqual([
	      'classic:shared:remember this quietly',
	      'classic:family:openai:remember this quietly',
	    ]);
	    expect(fetchCalls).toEqual([]);
	    expect(metadata).toEqual([]);
	    expect(report.operations).toContainEqual(expect.objectContaining({
	      name: 'mnemos_encode',
	      status: 'queued',
	    }));
	    for (const name of ['pending_revisions', 'observer_watch', 'mnemos_dialectic', 'skills_distill', 'hypomnema_gate', 'thread_agent_metadata']) {
	      expect(report.operations).toContainEqual(expect.objectContaining({
	        name,
	        status: 'skipped',
	        reason: 'classic quiet runtime',
	      }));
	    }
	  });

	  it('runs dialectic and identity work for custom agents, not just Luca', () => {
    const fetchCalls: Array<Omit<FetchCall, 'auth'>> = [];
    const deps: ContinuityWriteDeps = {
      env: (name) => {
        if (name === 'DIALECTIC_ENABLED') return 'true';
        if (name === 'SUPABASE_URL') return 'https://example.supabase.co';
        if (name === 'SUPABASE_SERVICE_ROLE_KEY') return 'service-role';
        return undefined;
      },
      fetch: async (url, init) => {
        fetchCalls.push({
          url: String(url),
          body: parseBody(init?.body),
        });
        return new Response('{}', { status: 200 });
      },
      finalizePendingRevisions: async () => {},
      encodeMnemosExchange: async () => {},
      updateThreadAgentMetadata: async () => {},
      log: () => {},
      warn: () => {},
    };

    const report = queueContinuityTurnWrites({
      supabase: supabaseStub,
      userId: 'u1',
      threadId: 't1',
      agentId: 'quill',
      userMessage: 'remember this for quill',
      agentResponse: 'i will keep it as myself.',
      sourceMessageId: 'a2',
      apiKey: 'openrouter-key',
      authHeader: 'Bearer user-jwt',
      pendingRevisions: [],
    }, deps);

    expect(report.operations).toContainEqual(expect.objectContaining({
      name: 'mnemos_dialectic',
      status: 'queued',
    }));
    expect(fetchCalls).toEqual(expect.arrayContaining([
      expect.objectContaining({
        url: 'https://example.supabase.co/functions/v1/mnemos-dialectic',
        body: expect.objectContaining({ thread_id: 't1', agent_id: 'quill' }),
      }),
      expect.objectContaining({
        url: 'https://example.supabase.co/functions/v1/skills-distill',
        body: expect.objectContaining({ thread_id: 't1', agent_id: 'quill' }),
      }),
    ]));
  });

  it('makes skipped write work explicit when auth or service env is unavailable', () => {
    const report = queueContinuityTurnWrites({
      supabase: supabaseStub,
      userId: 'u1',
      threadId: 't1',
      agentId: 'luca',
      userMessage: 'remember this',
      agentResponse: 'i will.',
      pendingRevisions: [],
    }, {
      env: () => undefined,
      encodeMnemosExchange: async () => {},
      updateThreadAgentMetadata: async () => {},
      log: () => {},
      warn: () => {},
    });

    expect(report.operations).toContainEqual(expect.objectContaining({
      name: 'pending_revisions',
      status: 'skipped',
      reason: 'dialectic disabled',
    }));
    expect(report.operations).toContainEqual(expect.objectContaining({
      name: 'mnemos_dialectic',
      status: 'skipped',
      reason: 'dialectic disabled',
    }));
    expect(report.operations).toContainEqual(expect.objectContaining({
      name: 'observer_watch',
      status: 'skipped',
      reason: 'no auth header',
    }));
    expect(report.operations).toContainEqual(expect.objectContaining({
      name: 'hypomnema_gate',
      status: 'skipped',
      reason: 'no service role',
    }));
  });

  it('does not silently attribute missing agent context to Luca', () => {
    const encoded: string[] = [];
    const report = queueContinuityTurnWrites({
      supabase: supabaseStub,
      userId: 'u1',
      threadId: 't1',
      userMessage: 'this has no agent context',
      agentResponse: 'that should not become Luca memory.',
      pendingRevisions: [],
    }, {
      env: () => undefined,
      encodeMnemosExchange: async (_supabase, _userId, agentId) => {
        encoded.push(agentId);
      },
      updateThreadAgentMetadata: async () => {},
      log: () => {},
      warn: () => {},
    });

    expect(encoded).toEqual([]);
    expect(report.agentId).toBe('');
    expect(report.operations).toContainEqual(expect.objectContaining({
      name: 'mnemos_encode',
      status: 'skipped',
      reason: 'no agent id',
    }));
    expect(report.operations).toContainEqual(expect.objectContaining({
      name: 'thread_agent_metadata',
      status: 'skipped',
      reason: 'no agent id',
    }));
  });

  it('uses lightweight model_mind profile for Model-Minds and preserves primary_agent_id on guest turns', async () => {
    const fetchCalls: FetchCall[] = [];
    const encoded: string[] = [];
    const threadUpdates: Array<Record<string, unknown>> = [];
    const threadAwareSupabase = {
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: table === 'threads'
                ? { primary_agent_id: 'luca', participating_agent_ids: ['luca'] }
                : null,
              error: null,
            }),
          }),
        }),
        update: (payload: Record<string, unknown>) => {
          if (table === 'threads') threadUpdates.push(payload);
          return { eq: async () => ({ error: null }) };
        },
        insert: async () => ({ error: null }),
      }),
    };

    const report = queueContinuityTurnWrites({
      supabase: threadAwareSupabase,
      userId: 'u1',
      threadId: 't-luca',
      agentId: 'model-gpt-astra',
      runtimeProfile: 'model_mind',
      authorModel: 'openai/gpt-6.3-astra',
      preservePrimaryAgent: true,
      userMessage: '@gpt what is your take?',
      agentResponse: 'here is my independent take.',
      sourceMessageId: 'm-gpt',
      apiKey: 'openrouter-key',
      authHeader: 'Bearer user-jwt',
      pendingRevisions: [],
    }, {
      env: (name) => {
        if (name === 'DIALECTIC_ENABLED') return 'true';
        if (name === 'SUPABASE_URL') return 'https://example.supabase.co';
        if (name === 'SUPABASE_SERVICE_ROLE_KEY') return 'service-role';
        return undefined;
      },
      fetch: async (url, init) => {
        fetchCalls.push({
          url: String(url),
          body: parseBody(init?.body),
          auth: String((init?.headers as Record<string, string>)?.Authorization || ''),
        });
        return new Response('{}', { status: 200 });
      },
      encodeMnemosExchange: async (_supabase, _userId, agentId, _msg, _resp, _key, _turns, _src, _tid, authorModel) => {
        encoded.push(`${agentId}:${authorModel}`);
      },
      log: () => {},
      warn: () => {},
    });

    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(encoded).toEqual(['model-gpt-astra:openai/gpt-6.3-astra']);
    expect(fetchCalls.map((c) => c.url)).toEqual(['https://example.supabase.co/functions/v1/hypomnema-gate']);
    expect(fetchCalls[0].body.chain_write).toEqual([
      expect.objectContaining({
        agent_id: 'model-gpt-astra',
        author_model: 'openai/gpt-6.3-astra',
      }),
    ]);
    for (const skipped of ['pending_revisions', 'observer_watch', 'mnemos_dialectic', 'skills_distill']) {
      expect(report.operations).toContainEqual(expect.objectContaining({
        name: skipped,
        status: 'skipped',
        reason: 'model-mind lightweight runtime',
      }));
    }
    expect(threadUpdates).toEqual([
      { participating_agent_ids: ['luca', 'model-gpt-astra'] },
    ]);
  });
});

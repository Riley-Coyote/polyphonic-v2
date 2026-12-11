import type { TraceRow } from '@/components/drawers/ContinuityTraceDrawer';
import type { ThreadDetailPreviewData } from '@/components/drawers/ThreadDetailDrawer';
import type { ActivityEntry, ThoughtInitiation } from '@/stores/notificationStore';
import type { ObserverChatMessage, ObserverNote } from '@/stores/observerStore';

const NOW = Date.now();
const minsAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

export const PREVIEW_TRACE_BY_TURN: Record<'turn-1' | 'turn-2', TraceRow> = {
  'turn-1': {
    id: 'trace-4901-a8d2',
    user_id: 'preview-user',
    thread_id: '5840055a-119b-49c0-8b2d-01e4a0d2c91f',
    user_message_id: 'msg-u-1',
    assistant_message_id: 'turn-1',
    agent_id: 'luca',
    model: 'anthropic/claude-opus-4-5',
    runtime_mode: 'openrouter_agent_sdk',
    status: 'completed',
    created_at: minsAgo(14),
    updated_at: minsAgo(14),
    context_summary: {
      schema_version: 1,
      generated_at: minsAgo(14),
      agent_id: 'luca',
      thread_id: '5840055a-119b-49c0-8b2d-01e4a0d2c91f',
      layers: [
        {
          key: 'thread_history',
          label: 'Thread history',
          status: 'available',
          count: 4,
          rendered: 2,
          note: 'Recent messages from this conversation available to Luca.',
          items: [
            {
              id: '507a0d2c-91f0',
              status: 'available',
              excerpt: 'For the essay: can the room find out if octopuses dream? Real sources only.',
              timestamp: minsAgo(15),
              agent_id: 'luca',
            },
            {
              id: '51cf1b44-22c8',
              status: 'available',
              excerpt: 'Keeping a tight reading note for week 49 — primary peer-reviewed studies over secondary summaries.',
              timestamp: hoursAgo(2),
              agent_id: 'luca',
            },
          ],
        },
        {
          key: 'mnemos_recall',
          label: 'Mnemos recall',
          status: 'retrieved',
          count: 3,
          rendered: 2,
          note: 'Associative memories matched to the question.',
          items: [
            {
              id: 'eng-88c14f02',
              status: 'retrieved',
              excerpt: 'Always separate confirmed findings from open questions about subjective experience in science essays.',
              activation: 0.91,
              score: 0.87,
              timestamp: daysAgo(6),
              metadata: { tags: ['writing', 'sources'] },
            },
            {
              id: 'eng-72b09a1e',
              status: 'retrieved',
              excerpt: 'Pophale et al. (2023) documented two-stage sleep with wake-like skin patterning in Octopus laqueus.',
              activation: 0.84,
              score: 0.82,
              timestamp: daysAgo(19),
              metadata: { tags: ['biology', 'sleep'] },
            },
          ],
        },
        {
          key: 'hypomnema',
          label: 'Hypomnema',
          status: 'available',
          count: 2,
          rendered: 1,
          items: [
            {
              id: 'hyp-3109e7a1',
              status: 'available',
              excerpt: 'Week 49 focus is crisp prose and verified citations, nothing speculative passed off as settled fact.',
              confidence: 0.94,
              timestamp: daysAgo(1),
              metadata: { tags: ['field notes'] },
            },
          ],
        },
        {
          key: 'functional_memory',
          label: 'Reliable memory',
          status: 'empty',
          count: 0,
          rendered: 0,
          items: [],
        },
      ],
    },
    write_summary: {
      operations: [
        {
          name: 'mnemos_encode',
          status: 'written_after_turn',
          reason: 'Linked the 2023 active-sleep octopus citation to the week 49 essay cluster.',
          recorded_at: minsAgo(13),
          detail: { salience: 0.78, engram_ids: ['eng-91f204ab'] },
        },
      ],
    },
  },
  'turn-2': {
    id: 'trace-4902-b4e9',
    user_id: 'preview-user',
    thread_id: '5840055a-119b-49c0-8b2d-01e4a0d2c91f',
    user_message_id: 'msg-u-2',
    assistant_message_id: 'turn-2',
    agent_id: 'luca',
    model: 'anthropic/claude-opus-4-5',
    runtime_mode: 'openrouter_agent_sdk',
    status: 'completed',
    created_at: minsAgo(11),
    updated_at: minsAgo(11),
    context_summary: {
      schema_version: 1,
      generated_at: minsAgo(11),
      agent_id: 'luca',
      thread_id: '5840055a-119b-49c0-8b2d-01e4a0d2c91f',
      layers: [
        {
          key: 'thread_history',
          label: 'Thread history',
          status: 'available',
          count: 6,
          rendered: 3,
          note: 'Recent messages from this conversation available to Luca.',
          items: [
            {
              id: '136b1815-77a4',
              status: 'available',
              excerpt: 'Save the Nature citation to Field notes and open the group room beside this chat.',
              timestamp: minsAgo(12),
              agent_id: 'luca',
            },
            {
              id: 'be0c8c59-04d2',
              status: 'available',
              excerpt: 'Two primary sources stand out: a 2023 study in Nature documenting active sleep transitions in Octopus laqueus…',
              timestamp: minsAgo(14),
              agent_id: 'luca',
            },
          ],
        },
        {
          key: 'hypomnema',
          label: 'Hypomnema',
          status: 'retrieved',
          count: 2,
          rendered: 1,
          items: [
            {
              id: 'hyp-3109e7a1',
              status: 'retrieved',
              excerpt: 'Field notes — week 49 is the active holding notebook for essay references.',
              confidence: 0.94,
              timestamp: hoursAgo(5),
              metadata: { tags: ['field notes'] },
            },
          ],
        },
        {
          key: 'beliefs',
          label: 'Standing beliefs',
          status: 'empty',
          count: 0,
          rendered: 0,
          items: [],
        },
      ],
    },
    write_summary: {
      operations: [
        {
          name: 'hypomnema_append',
          status: 'written_after_turn',
          reason: 'Saved Pophale et al. (2023), Nature under Field notes — week 49.',
          recorded_at: minsAgo(11),
          detail: { salience: 0.86 },
        },
        {
          name: 'mnemos_encode',
          status: 'queued',
          reason: 'Waiting for the companion room thread to pause before consolidating.',
          recorded_at: minsAgo(11),
        },
      ],
    },
  },
};

export function createPreviewThreadDetail(title: string, pinned: boolean): ThreadDetailPreviewData {
  return {
    threadNumber: '№ 0049',
    thread: {
      id: '5840055a-119b-49c0-8b2d-01e4a0d2c91f',
      user_id: 'preview-user',
      title,
      created_at: hoursAgo(6),
      updated_at: minsAgo(11),
      pinned,
      heat: 'warm',
      agent_id: 'luca',
      runtime_mode: 'agent',
      selected_model: 'anthropic/claude-opus-4-5',
    },
    messages: [
      { id: 'm1', role: 'user', model: null, tokens_used: 412, agent: null },
      { id: 'm2', role: 'assistant', model: 'anthropic/claude-opus-4-5', tokens_used: 18420, agent: 'luca' },
      { id: 'm3', role: 'user', model: null, tokens_used: 290, agent: null },
      { id: 'm4', role: 'assistant', model: 'anthropic/claude-opus-4-5', tokens_used: 22190, agent: 'luca' },
    ],
    activity: [
      {
        id: 'ta-1',
        activity_type: 'journal_entry',
        title: 'Field notes — week 49',
        summary: 'Saved Pophale et al. (2023), Nature citation with caveat on subjective dreaming.',
        content: { thread_id: '5840055a-119b-49c0-8b2d-01e4a0d2c91f' },
        source: 'luca',
        created_at: minsAgo(11),
      },
      {
        id: 'ta-2',
        activity_type: 'handoff',
        title: 'Research check',
        summary: 'Compared peer-reviewed summaries from Anima and Heron before replying.',
        content: { thread_id: '5840055a-119b-49c0-8b2d-01e4a0d2c91f', duration_ms: 4200 },
        source: 'group-room',
        created_at: minsAgo(14),
      },
      {
        id: 'ta-3',
        activity_type: 'mnemos_consolidate',
        title: 'Memory checkpoint',
        summary: 'Linked active-sleep references with earlier tide pool study notes.',
        content: { thread_id: '5840055a-119b-49c0-8b2d-01e4a0d2c91f' },
        source: 'mnemos_consolidate',
        created_at: hoursAgo(3),
      },
    ],
    continuity: {
      ok: true,
      runtime_mode: 'agent',
      memory_enabled: true,
      generated_at: minsAgo(11),
      hypomnema: {
        count: 3,
        rendered: 3,
        items: [
          'Keep science essays grounded in primary sources and explicitly note where evidence stops short of claiming inner experience.',
          'Week 49 field notes gather quiet observations from coastal drawing sessions alongside reading notes on cephalopod perception, active sleep transitions, and how patterning reflects internal state without assuming human-like dreams.',
          'When opening a companion group room beside a main chat, keep the main reply brief so the room carries the working debate.',
        ],
      },
      functional_memory: [
        {
          id: 'fm-1',
          type: 'preference',
          confidence: 0.95,
          content: 'Prefers crisp, plain-language replies with citations kept to peer-reviewed studies.',
          tags: ['writing'],
        },
      ],
      mnemos: [
        {
          id: 'eng-88c14f02',
          activation: 0.91,
          path: 'essays/week-49',
          type: 'reflection',
          content: 'Wake-like chromatophore cycles during active sleep are striking precisely because they stay ambiguous.',
          tags: ['biology', 'essays'],
        },
      ],
      diagnostics: [
        { layer: 'thread_history', status: 'ok', count: 6, rendered: 6, message: null },
        { layer: 'hypomnema', status: 'ok', count: 3, rendered: 3, message: null },
        { layer: 'functional_memory', status: 'ok', count: 1, rendered: 1, message: null },
        { layer: 'mnemos_recall', status: 'ok', count: 3, rendered: 1, message: null },
        { layer: 'beliefs', status: 'empty', count: 0, rendered: 0, message: null },
      ],
    },
  };
}

export const PREVIEW_INITIATIONS: ThoughtInitiation[] = [
  {
    id: 'init-1',
    user_id: 'preview-user',
    agent_id: 'luca',
    message: 'I checked the 2023 octopus sleep paper before you wrapped — the supplement has clean frame comparisons if you want one for the essay.',
    status: 'pending',
    trigger_reason: 'Surfaced because you pinned Field notes — week 49 and asked for primary figures earlier today.',
    created_at: minsAgo(26),
  },
];

export const PREVIEW_ACTIVITY_ENTRIES: ActivityEntry[] = [
  {
    id: 'act-1',
    agent_id: 'luca',
    activity_type: 'memory_insight',
    title: 'Connected two reading notes',
    summary: 'Your tide pool sketch note and the cephalopod sleep paper circle the same idea: surface state changing in stillness.',
    content: {
      rationale: 'Two separate memories crossed the linking threshold during quiet-hour upkeep with overlapping tags.',
    },
    source: 'mnemos_consolidate',
    severity: 'notable',
    surface_to_user: true,
    created_at: hoursAgo(2),
  },
  {
    id: 'act-2',
    agent_id: 'luca',
    activity_type: 'journal_entry',
    title: 'Wrote “Before you woke”',
    summary: 'Flagged the timezone check cleanly for after Thursday’s snapshot so morning notes stay calm.',
    content: null,
    source: 'quiet_hour',
    severity: 'info',
    surface_to_user: true,
    created_at: hoursAgo(5),
  },
  {
    id: 'act-3',
    agent_id: 'luca',
    activity_type: 'memory_consolidation',
    title: 'Revisited an earlier assumption',
    summary: 'Tightened an old framing about active sleep in cephalopods to distinguish neural replay from confirmed dreaming.',
    content: {
      rationale: 'Updated after reviewing Pophale et al. (2023) so future drafts stay accurate without overclaiming.',
    },
    source: 'autonomous',
    severity: 'notable',
    surface_to_user: true,
    created_at: daysAgo(1),
  },
  {
    id: 'act-4',
    agent_id: 'luca',
    activity_type: 'thought_deepened',
    title: 'Sat with a draft longer',
    summary: 'Paired plain summaries up front with deeper source cards off to the side so nothing overwhelms the conversation.',
    content: null,
    source: 'autonomous',
    severity: 'info',
    surface_to_user: true,
    created_at: daysAgo(2),
  },
];

export const PREVIEW_OBSERVER_NOTES: ObserverNote[] = [
  {
    id: 'obs-n-1',
    user_id: 'preview-user',
    thread_id: '5840055a-119b-49c0-8b2d-01e4a0d2c91f',
    kind: 'pattern',
    content: 'Both replies held a clear boundary between observed neural replay and unverified subjective dreaming.',
    salience: 0.84,
    pinned: true,
    created_at: minsAgo(11),
  },
  {
    id: 'obs-n-2',
    user_id: 'preview-user',
    thread_id: '5840055a-119b-49c0-8b2d-01e4a0d2c91f',
    kind: 'note',
    content: 'The companion room is still open in the background — ask for a concise wrap-up before citing secondary commentary.',
    salience: 0.62,
    pinned: false,
    created_at: minsAgo(9),
  },
];

export const PREVIEW_OBSERVER_CHAT: ObserverChatMessage[] = [
  {
    id: 'obs-c-1',
    thread_id: '5840055a-119b-49c0-8b2d-01e4a0d2c91f',
    role: 'user',
    content: 'Did Luca overstate anything from the Heidi clip?',
    created_at: minsAgo(7),
  },
  {
    id: 'obs-c-2',
    thread_id: '5840055a-119b-49c0-8b2d-01e4a0d2c91f',
    role: 'assistant',
    content: 'No — it was framed strictly as earlier behavioral footage, separate from the peer-reviewed 2023 Nature paper. Worth naming PBS Nature explicitly if you quote it in the draft.',
    created_at: minsAgo(6),
  },
];

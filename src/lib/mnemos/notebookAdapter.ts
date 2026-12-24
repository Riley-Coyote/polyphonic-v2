/**
 * Cloud Supabase + Native Mac-bridge (`export.py`) → Canonical `NotebookBundle` adapter.
 *
 * Also includes `buildSampleNotebookBundle(agentName)` strictly for offline DEV
 * preview harnesses. Zero retired substrate/modulator fields are surfaced.
 */
import type { MacStatus, MemoryLocation } from '@/lib/mnemosMacBridge';
import type {
  HourKind,
  MemoryAuthor,
  MemoryState,
  NotebookAnswered,
  NotebookBelief,
  NotebookBeliefChange,
  NotebookBundle,
  NotebookCloudSettings,
  NotebookHandoff,
  NotebookHermesHour,
  NotebookHour,
  NotebookHourSetting,
  NotebookHourWeb,
  NotebookIdentity,
  NotebookJournal,
  NotebookLegacyMemory,
  NotebookLife,
  NotebookMemories,
  NotebookMemory,
  NotebookMemoryFacts,
  NotebookNote,
  NotebookPulse,
  NotebookQuestion,
  NotebookQuietHours,
  NotebookRecalled,
  NotebookSharedRow,
  NotebookStudioItem,
  NotebookTie,
} from './types';
import { modelName, normalizeRelation } from './words';

type Loose = Record<string, unknown>;

const obj = (v: unknown): Loose =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Loose) : {};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null =>
  typeof v === 'string' && v.length > 0 ? v : null;
const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const bool = (v: unknown): boolean => v === true;
const strings = (v: unknown): string[] =>
  arr(v).filter((x): x is string => typeof x === 'string');

const isHiddenOrRejected = (row: Loose): boolean =>
  Boolean(row.content_hidden_at) || row.content_integrity_status === 'rejected';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Deterministic 12-char FNV-1a version token over sorted memories & recalls. */
export function computeMemoriesVersion(
  memories: readonly NotebookMemory[],
  recalled: readonly NotebookRecalled[] = [],
): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  const feed = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ ((c + i) & 0xff), 0x01000193) >>> 0;
    }
  };
  for (const m of memories) {
    feed(
      `${m.id}|${m.state}|${m.lesson ? 1 : 0}|${m.standing ? 1 : 0}|${m.asked ? 1 : 0}|${m.strength ?? ''}|${m.stability ?? ''}|${m.acc}|${m.recalls ?? 0}|${m.ties?.length ?? 0}|${m.content.length}|${m.born ?? ''}\n`,
    );
  }
  if (recalled.length > 0) {
    const last = recalled[recalled.length - 1];
    feed(`R:${recalled.length}:${last[0]}:${last[1]}`);
  }
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 12);
}

// ── Cloud Supabase adapter ───────────────────────────────────────────

export type CloudEngramRow = {
  id: string;
  content: string;
  engram_type?: string | null;
  strength?: number | null;
  stability?: number | null;
  accessibility?: number | null;
  access_count?: number | null;
  state?: string | null;
  tags?: string[] | null;
  source_context?: unknown;
  created_at?: string | null;
  last_accessed_at?: string | null;
  updated_at?: string | null;
  content_hidden_at?: string | null;
  content_integrity_status?: string | null;
};

export type CloudConnectionRow = {
  id?: string;
  source_id: string;
  target_id: string;
  connection_type?: string | null;
  weight?: number | null;
  created_at?: string | null;
  formed_by?: string | null;
};

export type CloudBeliefRow = {
  id: string;
  content: string;
  confidence?: number | null;
  created_at?: string | null;
  last_revised?: string | null;
  updated_at?: string | null;
  revision_history?: unknown;
  supporting_engram_ids?: string[] | null;
  contradicting_engram_ids?: string[] | null;
  superseded_by?: string | null;
  active?: boolean | null;
  domain?: string | null;
  content_hidden_at?: string | null;
  content_integrity_status?: string | null;
};

export type CloudJournalRow = {
  id: string;
  content: string;
  mood?: string | null;
  trigger_type?: string | null;
  source_context?: unknown;
  created_at?: string | null;
  content_hidden_at?: string | null;
  content_integrity_status?: string | null;
};

export type CloudSofteningProposalRow = {
  id: string;
  engram_id: string;
  original_content: string;
  proposed_content: string;
  reason?: string | null;
  status: string;
  model?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  accepted_at?: string | null;
  applied_at?: string | null;
};

export type CloudCuriosityQuestionRow = {
  id: string;
  question: string;
  context?: string | null;
  status?: string | null;
  created_at?: string | null;
  content_hidden_at?: string | null;
  content_integrity_status?: string | null;
};

export type CloudBeliefReviewRow = {
  id?: string | null;
  content?: string | null;
  confidence?: number | null;
  held_reason?: string | null;
  held_at?: string | null;
  created_at?: string | null;
};

export type CloudObserverNoteRow = {
  id: string;
  content: string;
  kind?: string | null;
  pinned?: boolean | null;
  created_at?: string | null;
};

export type CloudHypomnemaRow = {
  id: string;
  content: string;
  active?: boolean | null;
  foundational?: boolean | null;
  superseded_by?: string | null;
  tags?: string[] | null;
  meta?: unknown;
  created_at?: string | null;
  last_revised?: string | null;
};

export type CloudDigestRow = {
  id: string;
  digest_date?: string | null;
  generated_at?: string | null;
  finalized_at?: string | null;
  engram_count?: number | null;
  reviewed_count?: number | null;
  status?: string | null;
  summary?: string | null;
  created_at?: string | null;
};

export type CloudActivityLogRow = {
  id: string;
  activity_type: string;
  title?: string | null;
  summary?: string | null;
  content?: unknown;
  created_at?: string | null;
  content_hidden_at?: string | null;
  content_integrity_status?: string | null;
};

export type CloudMemorySettingsRow = {
  memory_location?: string | null;
  mnemos_enabled?: boolean | null;
  consolidation_enabled?: boolean | null;
  dream_frequency?: string | null;
  decay_rate?: number | null;
  softening_enabled?: boolean | null;
  softening_dry_run?: boolean | null;
  last_consolidated_at?: string | null;
};

export type CloudLegacyMemoryRow = {
  id: string;
  content: string;
  memory_type?: string | null;
  pinned?: boolean | null;
  is_pinned?: boolean | null;
  is_deleted?: boolean | null;
  tags?: string[] | null;
  summary?: string | null;
  created_at?: string | null;
  content_hidden_at?: string | null;
  content_integrity_status?: string | null;
};

export type CloudGroupMemoryCandidateRow = {
  id: string;
  room_id?: string | null;
  agent_id?: string | null;
  content: string;
  status?: string | null;
  created_at?: string | null;
  metadata?: unknown;
};

export type CloudTurnTraceRow = {
  id?: string;
  created_at?: string | null;
  context_summary?: unknown;
  write_summary?: unknown;
};

export type CloudMemoryEventRow = {
  id?: string;
  type?: string | null;
  content?: string | null;
  created_at?: string | null;
};

export type CloudNotebookInput = {
  identity?: Partial<NotebookIdentity>;
  engrams?: readonly CloudEngramRow[];
  connections?: readonly CloudConnectionRow[];
  beliefs?: readonly CloudBeliefRow[];
  journal_entries?: readonly CloudJournalRow[];
  mnemos_softening_proposals?: readonly CloudSofteningProposalRow[];
  curiosity_questions?: readonly CloudCuriosityQuestionRow[];
  mnemos_belief_review_queue?: readonly CloudBeliefReviewRow[];
  observer_notes?: readonly CloudObserverNoteRow[];
  hypomnema_entry?: readonly CloudHypomnemaRow[];
  mnemos_digests?: readonly CloudDigestRow[];
  entity_activity_log?: readonly CloudActivityLogRow[];
  memory_settings?: CloudMemorySettingsRow | null;
  memories?: readonly CloudLegacyMemoryRow[];
  group_memory_candidates?: readonly CloudGroupMemoryCandidateRow[];
  continuity_turn_traces?: readonly CloudTurnTraceRow[];
  memory_events?: readonly CloudMemoryEventRow[];
  pendingCandidatesCount?: number;
  macStatus?: MacStatus | null;
  made?: string | null;
};

const AUTHORS: readonly MemoryAuthor[] = ['agent', 'person', 'tool', 'unknown'];

function normalizeAuthor(raw: unknown): MemoryAuthor {
  if (typeof raw !== 'string') return 'agent';
  const low = raw.trim().toLowerCase();
  if (low === 'user' || low === 'human' || low === 'owner') return 'person';
  if ((AUTHORS as readonly string[]).includes(low)) return low as MemoryAuthor;
  return 'agent';
}

function normalizeCloudState(raw: string | null | undefined): MemoryState {
  if (raw === 'dormant') return 'dormant';
  if (raw === 'archived') return 'archived';
  // `active`, `consolidating`, and null/unknown rows stay readable as `active`.
  return 'active';
}

function parseBeliefHistory(raw: unknown): NotebookBeliefChange[] {
  return arr(raw)
    .map((entry): NotebookBeliefChange | null => {
      const o = obj(entry);
      const at = strOrNull(o.at ?? o.timestamp ?? o.revised_at ?? o.created_at);
      const from = num(o.from ?? o.old_confidence ?? o.previous_confidence);
      const to = num(o.to ?? o.new_confidence ?? o.confidence);
      if (!at && from === null && to === null) return null;
      const reason = strOrNull(o.reason) ?? undefined;
      return { at, from, to, ...(reason ? { reason } : {}) };
    })
    .filter((c): c is NotebookBeliefChange => c !== null);
}

function ensureQuestionMark(text: string): string {
  const t = text.trim();
  if (!t) return '';
  return /\?$/.test(t) ? t : `${t.replace(/[.!]+$/, '')}?`;
}

function extractRecalledLog(
  traces: readonly CloudTurnTraceRow[],
  validIds: ReadonlySet<string>,
): NotebookRecalled[] {
  const pairs: Array<{ pair: NotebookRecalled; ts: number }> = [];
  for (const trace of traces) {
    const at = strOrNull(trace.created_at);
    if (!at) continue;
    const ts = Date.parse(at) || 0;
    const ctx = obj(trace.context_summary);
    const ids = [
      ...strings(ctx.recalled_engram_ids),
      ...strings(ctx.engram_ids),
      ...strings(ctx.recalled_ids),
    ];
    for (const id of ids) {
      if (validIds.has(id)) pairs.push({ pair: [id, at], ts });
    }
  }
  pairs.sort((a, b) => a.ts - b.ts);
  return pairs.map((item) => item.pair);
}

/**
 * Adapts Cloud Supabase rows into a canonical `NotebookBundle`.
 *
 * - Preserves `state === 'dormant'` ("Gone quiet") specimens.
 * - Normalizes `state === 'consolidating'` → `'active'`.
 * - Excludes `archived`, `content_hidden_at`, and `content_integrity_status === 'rejected'`.
 * - Flags `lesson: true` when `engram_type === 'procedural'` OR targeted by a `distilled_into` tie.
 */
export function adaptCloudNotebook(input: CloudNotebookInput): NotebookBundle {
  const agentId = input.identity?.agentId || 'luca';
  const name = input.identity?.agentName || input.identity?.name || 'Luca';
  const ownModel = input.identity?.model || '';
  const made = input.made ?? new Date().toISOString();

  // 1. Pre-index ties & `distilled_into` targets across connections
  const tiesById = new Map<string, NotebookTie[]>();
  const tieSeen = new Set<string>();
  const distilledTargets = new Set<string>();

  for (const conn of input.connections ?? []) {
    if (!conn.source_id || !conn.target_id || conn.source_id === conn.target_id)
      continue;
    const rel = normalizeRelation(conn.connection_type);
    const w = clamp01(num(conn.weight) ?? 0.5);
    const born = strOrNull(conn.created_at);
    const by = str(conn.formed_by);
    const dedupKey = `${conn.source_id}→${conn.target_id}:${rel}`;
    if (tieSeen.has(dedupKey)) continue;
    tieSeen.add(dedupKey);

    if (rel === 'distilled_into') distilledTargets.add(conn.target_id);

    const outList = tiesById.get(conn.source_id) ?? [];
    outList.push([conn.target_id, rel, w, born, by, 1]);
    tiesById.set(conn.source_id, outList);

    const inList = tiesById.get(conn.target_id) ?? [];
    inList.push([conn.source_id, rel, w, born, by, 0]);
    tiesById.set(conn.target_id, inList);
  }

  // 2. Pending softening proposals mark target engrams as `asked: true`
  const pendingSofteningEngramIds = new Set<string>();
  for (const prop of input.mnemos_softening_proposals ?? []) {
    if (prop.status === 'pending' && prop.engram_id) {
      pendingSofteningEngramIds.add(prop.engram_id);
    }
  }

  // 3. Engrams → NotebookMemory[]
  const states: Record<MemoryState, number> = {
    active: 0,
    dormant: 0,
    archived: 0,
  };
  const memories: NotebookMemory[] = [];
  let newestBorn: string | null = null;
  let newestMs = -Infinity;

  for (const row of input.engrams ?? []) {
    if (!row.id || isHiddenOrRejected(row as unknown as Loose)) continue;
    const state = normalizeCloudState(row.state);
    if (state === 'archived') {
      states.archived += 1;
      continue;
    }
    states[state] += 1;

    const ctx = obj(row.source_context);
    const tags = strings(row.tags);
    const born = strOrNull(row.created_at);
    if (born) {
      const t = Date.parse(born);
      if (!Number.isNaN(t) && t > newestMs) {
        newestMs = t;
        newestBorn = born;
      }
    }

    const kind = str(row.engram_type) || 'episodic';
    const lesson =
      kind === 'procedural' ||
      distilledTargets.has(row.id) ||
      ctx.lesson === true ||
      tags.includes('lesson');
    const standing = tags.includes('standing') || ctx.standing === true;
    const impact = str(ctx.impact);
    const rawModel = str(ctx.model ?? ctx.author_model);
    const author = normalizeAuthor(ctx.author ?? ctx.author_kind);

    memories.push({
      id: row.id,
      born,
      touched: strOrNull(row.last_accessed_at ?? row.updated_at ?? born),
      content: str(row.content),
      impact,
      state,
      author,
      acc: clamp01(num(row.accessibility) ?? 0),
      kind,
      lesson,
      standing,
      asked: pendingSofteningEngramIds.has(row.id),
      model: rawModel,
      recalls: Math.max(0, Math.round(num(row.access_count) ?? 0)),
      ties: tiesById.get(row.id) ?? [],
      strength: clamp01(num(row.strength) ?? 0.5),
      stability: clamp01(num(row.stability) ?? 0.5),
      ...(tags.length ? { tags } : {}),
    });
  }

  const visibleIds = new Set(memories.map((m) => m.id));
  const recalledLog = extractRecalledLog(
    input.continuity_turn_traces ?? [],
    visibleIds,
  );
  const recalled = [...new Set(recalledLog.map(([id]) => id))];
  const version = computeMemoriesVersion(memories, recalledLog);

  // 4. Beliefs (exclude superseded, inactive, hidden, rejected)
  const beliefs: NotebookBelief[] = [];
  for (const row of input.beliefs ?? []) {
    if (
      !row.content ||
      row.superseded_by ||
      row.active === false ||
      isHiddenOrRejected(row as unknown as Loose)
    ) {
      continue;
    }
    const history = parseBeliefHistory(row.revision_history);
    beliefs.push({
      id: row.id,
      text: row.content,
      confidence: clamp01(num(row.confidence) ?? 0.5),
      born: strOrNull(row.created_at),
      revised: strOrNull(row.last_revised ?? row.updated_at),
      revisions: history.length,
      history,
      supports: strings(row.supporting_engram_ids),
      contradicts: strings(row.contradicting_engram_ids),
      domain: strOrNull(row.domain),
    });
  }

  // 5. Questions (`mnemos_softening_proposals` + `curiosity_questions` + `mnemos_belief_review_queue`)
  const asked: NotebookQuestion[] = [];
  const answered: NotebookAnswered[] = [];

  for (const prop of input.mnemos_softening_proposals ?? []) {
    const reason = str(prop.reason);
    const kind = /lesson|distill/i.test(reason) ? 'lesson' : 'fact';
    const prompt = reason
      ? ensureQuestionMark(reason)
      : kind === 'lesson'
        ? 'What did this memory teach?'
        : 'Is this memory still accurate as written?';
    if (prop.status === 'pending') {
      asked.push({
        id: `soft:${prop.id}`,
        kind,
        prompt,
        excerpt: str(prop.original_content),
        shown: 1,
        at: strOrNull(prop.created_at),
        about: str(prop.engram_id),
        proposedContent: strOrNull(prop.proposed_content),
        source: 'softening',
      });
    } else if (prop.status === 'accepted' || prop.status === 'applied') {
      answered.push({
        kind,
        prompt,
        excerpt: str(prop.original_content),
        answer: str(prop.proposed_content),
        at: strOrNull(prop.applied_at ?? prop.accepted_at ?? prop.updated_at ?? prop.created_at),
        about: str(prop.engram_id),
        source: 'softening',
      });
    }
  }

  for (const cq of input.curiosity_questions ?? []) {
    if (!cq.question || isHiddenOrRejected(cq as unknown as Loose)) continue;
    const status = (cq.status ?? 'open').toLowerCase();
    if (status === 'dismissed' || status === 'expired' || status === 'rejected')
      continue;
    if (status === 'open' || status === 'pending' || status === 'active') {
      asked.push({
        id: `cur:${cq.id}`,
        kind: 'impact',
        prompt: ensureQuestionMark(cq.question),
        excerpt: str(cq.context),
        shown: 0,
        at: strOrNull(cq.created_at),
        about: '',
        source: 'curiosity',
      });
    }
  }

  for (const br of input.mnemos_belief_review_queue ?? []) {
    const content = str(br.content);
    if (!content) continue;
    const reason = str(br.held_reason);
    asked.push({
      id: `brev:${br.id ?? content.slice(0, 16)}`,
      kind: 'reaffirm',
      prompt: reason ? ensureQuestionMark(reason) : 'Is this belief still true?',
      excerpt: content,
      shown: 1,
      at: strOrNull(br.held_at ?? br.created_at),
      about: '',
      source: 'belief_review',
    });
  }

  const byKind: Record<string, number> = {};
  for (const q of asked) {
    byKind[q.kind] = (byKind[q.kind] ?? 0) + 1;
  }

  // 6. Journal entries
  const journalRows: Array<{ entry: NotebookJournal; ts: number }> = [];
  for (const entry of input.journal_entries ?? []) {
    if (!entry.content || isHiddenOrRejected(entry as unknown as Loose)) continue;
    const trigger = str(entry.trigger_type);
    const written = /dream|consolidat|quiet|autonom|periodic|cron|schedul|between/i.test(
      trigger,
    )
      ? 'between_sessions'
      : 'in_session';
    const ctx = obj(entry.source_context);
    const at = strOrNull(entry.created_at);
    journalRows.push({
      entry: {
        id: entry.id,
        at,
        text: entry.content,
        mood: str(entry.mood),
        written,
        model: str(ctx.model) || ownModel,
      },
      ts: Date.parse(at ?? '') || 0,
    });
  }
  journalRows.sort((a, b) => b.ts - a.ts);
  const journal: NotebookJournal[] = journalRows.map((row) => row.entry);

  // 7. Observer notes (read-only observations in Cloud mode)
  const notes: NotebookNote[] = (input.observer_notes ?? [])
    .filter((n) => Boolean(n.id && n.content))
    .map((n) => ({
      id: n.id,
      at: strOrNull(n.created_at),
      kind: str(n.kind) || 'note',
      text: n.content,
      author: 'agent' as const,
      model: ownModel,
      replyTo: '',
      delivered: strOrNull(n.created_at),
      // Mark read-only cloud observations read so no un-clearable unread dot sticks.
      read: strOrNull(n.created_at),
      readOnly: true,
      pinned: n.pinned === true,
    }));

  // 8. Handoffs ("Carrying forward") from active `hypomnema_entry`
  const handoffRows: Array<{ item: NotebookHandoff; ts: number }> = [];
  for (const h of input.hypomnema_entry ?? []) {
    if (!h.content || h.active === false || h.superseded_by) continue;
    const meta = obj(h.meta);
    const tags = strings(h.tags);
    const isHandoff =
      meta.entry_kind === 'handoff' ||
      h.foundational === true ||
      tags.includes('handoff');
    if (!isHandoff) continue;
    const at = strOrNull(h.last_revised ?? h.created_at);
    handoffRows.push({
      item: {
        id: h.id,
        text: h.content,
        at,
        model: str(meta.model) || ownModel,
        foundational: h.foundational === true,
      },
      ts: Date.parse(at ?? '') || 0,
    });
  }
  handoffRows.sort((a, b) => b.ts - a.ts);
  const handoffs: NotebookHandoff[] = handoffRows.map((row) => row.item);

  // 9. Hours (past cloud dream / consolidation / digest runs — honest record, never fake launchd)
  const hours: NotebookHour[] = [];
  for (const act of input.entity_activity_log ?? []) {
    if (isHiddenOrRejected(act as unknown as Loose)) continue;
    const kindRaw = act.activity_type.toLowerCase();
    if (!/dream|consolidat|quiet|reflect|hour/.test(kindRaw)) continue;
    const kind: HourKind = kindRaw.includes('dream') ? 'dream' : 'mine';
    const body = obj(act.content);
    const start = strOrNull(body.started_at ?? act.created_at);
    const end = strOrNull(body.ended_at ?? act.created_at);
    const reached = strings(body.recalled_ids ?? body.engram_ids);
    const woke = strings(body.woke_ids);
    const waitingIds = strings(body.waiting_ids);
    const hourModel = str(body.model) || ownModel;
    hours.push({
      id: `act:${act.id}`,
      kind,
      practice: body.dry_run === true,
      status: str(body.status) || 'done',
      reason: str(act.title),
      start,
      end,
      minutes: num(body.minutes),
      model: hourModel,
      modelName: modelName(hourModel),
      tokens: num(body.tokens),
      untouched: typeof body.untouched === 'boolean' ? body.untouched : null,
      journal: [],
      notes: [],
      made: [],
      said: str(act.summary ?? body.summary),
      refused: [],
      trail: { woke, waiting: waitingIds, reached },
      online: false,
      web: { read: [], searched: [] },
      guarded: null,
    });
  }

  for (const d of input.mnemos_digests ?? []) {
    const start = strOrNull(d.generated_at ?? d.created_at);
    const end = strOrNull(d.finalized_at ?? d.generated_at ?? d.created_at);
    hours.push({
      id: `digest:${d.id}`,
      kind: 'ours',
      practice: false,
      status: str(d.status) || 'open',
      reason: d.digest_date ? `Daily digest · ${d.digest_date}` : 'Daily digest',
      start,
      end,
      minutes: null,
      model: ownModel,
      modelName: modelName(ownModel),
      tokens: null,
      untouched: null,
      journal: [],
      notes: [],
      made: [],
      said: str(d.summary),
      refused: [],
      trail: { woke: [], waiting: [], reached: [] },
      online: false,
      web: { read: [], searched: [] },
      guarded: null,
    });
  }

  hours.sort(
    (a, b) =>
      (Date.parse(b.end ?? b.start ?? '') || 0) -
      (Date.parse(a.end ?? a.start ?? '') || 0),
  );

  // 10. Shared (honest cloud state: room-scoped group memory if present, else `elsewhere`)
  const sharedRows: NotebookSharedRow[] = (input.group_memory_candidates ?? [])
    .filter((r) => Boolean(r.id && r.content) && r.status !== 'rejected')
    .map((r) => {
      const meta = obj(r.metadata);
      return {
        id: r.id,
        content: r.content,
        author: str(r.agent_id) || 'person',
        person: str(meta.person),
        model: str(meta.model),
        born: strOrNull(r.created_at),
        editable: false,
        roomId: strOrNull(r.room_id) ?? undefined,
      };
    });

  // 11. Legacy user-created `memories` rows
  const legacyMemories: NotebookLegacyMemory[] = (input.memories ?? [])
    .filter(
      (m) =>
        Boolean(m.id && m.content) &&
        m.is_deleted !== true &&
        !isHiddenOrRejected(m as unknown as Loose),
    )
    .map((m) => ({
      id: m.id,
      content: m.content,
      memoryType: str(m.memory_type) || 'fact',
      standing: m.pinned === true || m.is_pinned === true,
      createdAt: str(m.created_at),
      tags: strings(m.tags),
      summary: strOrNull(m.summary),
    }));

  // 12. Cloud memory settings
  const rawSettings = input.memory_settings ?? null;
  const memoryLocation: MemoryLocation =
    rawSettings?.memory_location === 'mac' ? 'mac' : 'cloud';
  const cloudSettings: NotebookCloudSettings | null = rawSettings
    ? {
        memoryLocation,
        mnemosEnabled: rawSettings.mnemos_enabled !== false,
        consolidationEnabled: rawSettings.consolidation_enabled !== false,
        dreamFrequency: str(rawSettings.dream_frequency) || 'daily',
        decayRate: num(rawSettings.decay_rate) ?? 0.05,
        softeningEnabled: rawSettings.softening_enabled === true,
        softeningDryRun: rawSettings.softening_dry_run === true,
        lastConsolidatedAt: strOrNull(rawSettings.last_consolidated_at),
      }
    : null;

  const life: NotebookLife = {
    made,
    missing: false,
    identity: {
      agentId,
      agentName: input.identity?.agentName ?? name,
      name,
      model: ownModel,
      person: input.identity?.person ?? null,
      personId: input.identity?.personId ?? '',
      project: input.identity?.project ?? '',
      store:
        input.identity?.store ??
        (memoryLocation === 'mac' ? 'My Mac' : 'Polyphonic Cloud'),
    },
    hours,
    quietHours: {
      where: 'cloud',
      hours: null,
      cant: 'Scheduled local quiet hours run on your Mac with Mnemos.',
      via: 'cloud',
    },
    schedule: [],
    jev: null,
    shared: {
      status: sharedRows.length > 0 ? 'ready' : 'elsewhere',
      rows: sharedRows,
    },
    journal,
    notes,
    studio: [],
    questions: {
      open: asked.length,
      byKind,
      asked,
      answered,
    },
    memory: {
      states,
      newest: newestBorn,
      count: states.active + states.dormant,
      version,
    },
    beliefs,
    handoffs,
  };

  const memoryEvents = (input.memory_events ?? [])
    .filter((ev) => Boolean(ev.created_at))
    .slice(0, 20)
    .map((ev) => ({
      id: ev.id,
      at: String(ev.created_at),
      kind: str(ev.type) || 'recall',
      ids: [] as string[],
    }));

  return {
    source: 'cloud',
    life,
    memories: {
      version,
      memories,
      recalled,
      recalledLog,
    },
    pulse: {
      at: made,
      events: memoryEvents,
    },
    macStatus: input.macStatus ?? null,
    cloudSettings,
    pendingCandidatesCount: Math.max(0, input.pendingCandidatesCount ?? 0),
    legacyMemories,
    digestCount: (input.mnemos_digests ?? []).length,
  };
}

// ── Native Mac-bridge (`export.py`) adapter ──────────────────────────

export type MacExportPayload = {
  life: unknown;
  memories: unknown;
  pulse?: unknown;
};

const STATES: readonly MemoryState[] = ['active', 'dormant', 'archived'];

const items = <T>(v: unknown, shape: (o: Loose) => T | null): T[] =>
  arr(v)
    .map((x) => shape(obj(x)))
    .filter((x): x is T => x !== null);

function tieOfExport(v: unknown): NotebookTie | null {
  const t = arr(v);
  if (typeof t[0] !== 'string' || !t[0]) return null;
  return [
    t[0],
    normalizeRelation(str(t[1])),
    clamp01(num(t[2]) ?? 0),
    strOrNull(t[3]),
    str(t[4]),
    t[5] === 0 ? 0 : 1,
  ];
}

function memoryOfExport(o: Loose): NotebookMemory | null {
  if (typeof o.id !== 'string' || o.id === '') return null;
  const rawState = str(o.state);
  const state: MemoryState =
    rawState === 'consolidating'
      ? 'active'
      : STATES.includes(rawState as MemoryState)
        ? (rawState as MemoryState)
        : 'active';
  const author: MemoryAuthor = AUTHORS.includes(o.author as MemoryAuthor)
    ? (o.author as MemoryAuthor)
    : 'unknown';
  const kind = str(o.kind);
  const ties = arr(o.ties)
    .map(tieOfExport)
    .filter((t): t is NotebookTie => t !== null);
  return {
    id: o.id,
    born: strOrNull(o.born),
    content: str(o.content),
    impact: str(o.impact),
    state,
    author,
    acc: clamp01(num(o.acc) ?? 0),
    touched: strOrNull(o.touched),
    kind,
    lesson: bool(o.lesson) || kind === 'procedural' || kind.includes('lesson'),
    standing: bool(o.standing),
    asked: bool(o.asked),
    model: str(o.model),
    recalls: Math.max(0, Math.round(num(o.recalls) ?? 0)),
    ties,
    strength: num(o.strength) ?? undefined,
    stability: num(o.stability) ?? undefined,
    corrected: strOrNull(o.corrected),
  };
}

const journalOfExport = (o: Loose): NotebookJournal | null =>
  typeof o.id === 'string'
    ? {
        id: o.id,
        at: strOrNull(o.at),
        text: str(o.text),
        mood: str(o.mood),
        written: str(o.written),
        model: str(o.model),
        hour: str(o.hour) || undefined,
      }
    : null;

const noteOfExport = (o: Loose): NotebookNote | null =>
  typeof o.id === 'string' && (o.author === 'agent' || o.author === 'person')
    ? {
        id: o.id,
        at: strOrNull(o.at),
        kind: str(o.kind),
        text: str(o.text),
        author: o.author,
        model: str(o.model),
        replyTo: str(o.replyTo),
        hour: str(o.hour) || undefined,
        delivered: strOrNull(o.delivered),
        read: strOrNull(o.read),
      }
    : null;

const webOfExport = (v: unknown): NotebookHourWeb => {
  const w = obj(v);
  return {
    read: strings(w.read).filter((s) => s !== ''),
    searched: strings(w.searched).filter((s) => s !== ''),
  };
};

const hourOfExport = (o: Loose): NotebookHour | null => {
  if (typeof o.id !== 'string') return null;
  const trail = obj(o.trail);
  return {
    id: o.id,
    kind: str(o.kind),
    practice: bool(o.practice),
    status: str(o.status),
    reason: str(o.reason),
    start: strOrNull(o.start),
    end: strOrNull(o.end),
    minutes: num(o.minutes),
    model: str(o.model),
    modelName: str(o.modelName) || modelName(str(o.model)),
    tokens: num(o.tokens),
    untouched: typeof o.untouched === 'boolean' ? o.untouched : null,
    journal: items(o.journal, journalOfExport),
    notes: items(o.notes, noteOfExport),
    made: strings(o.made),
    said: str(o.said),
    refused: strings(o.refused),
    trail: {
      woke: strings(trail.woke),
      waiting: strings(trail.waiting),
      reached: strings(trail.reached),
    },
    online: typeof o.online === 'boolean' ? o.online : null,
    web: webOfExport(o.web),
    guarded: typeof o.guarded === 'boolean' ? o.guarded : null,
  };
};

function quietHoursOfExport(v: unknown): NotebookQuietHours | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const q = v as Loose;
  const hasHours = q.hours !== null && typeof q.hours === 'object';
  const hours = obj(q.hours);
  const via = strOrNull(q.via);
  if (q.where === 'hermes') {
    const job = (x: unknown): NotebookHermesHour | null => {
      if (typeof x !== 'object' || x === null) return null;
      const j = obj(x);
      return {
        on: bool(j.on),
        at: str(j.at),
        online: bool(j.online),
        limited: bool(j.limited),
      };
    };
    return {
      where: 'hermes',
      hours: hasHours
        ? {
            mine: job(hours.mine),
            ours: job(hours.ours),
            dream: job(hours.dream),
          }
        : null,
      ...(via ? { via } : {}),
    };
  }
  if (q.where !== 'here') return null;
  const setting = (kind: HourKind): NotebookHourSetting => {
    const h = obj(hours[kind]);
    return {
      on: bool(h.on),
      at: str(h.at),
      minutes: num(h.minutes),
      online: kind !== 'dream' && bool(h.online),
    };
  };
  return {
    where: 'here',
    hours: hasHours
      ? {
          mine: setting('mine'),
          ours: setting('ours'),
          dream: setting('dream'),
        }
      : null,
    cant: strOrNull(q.cant),
    ...(via ? { via } : {}),
  };
}

const beliefOfExport = (o: Loose): NotebookBelief | null =>
  typeof o.text === 'string' && o.text !== ''
    ? {
        id: strOrNull(o.id) ?? undefined,
        text: o.text,
        confidence: num(o.confidence) ?? undefined,
        born: strOrNull(o.born),
        revised: strOrNull(o.revised),
        revisions: num(o.revisions) ?? 0,
        history: parseBeliefHistory(o.history),
        supports: strings(o.supports),
      }
    : null;

const handoffOfExport = (o: Loose): NotebookHandoff | null =>
  typeof o.text === 'string' && o.text !== ''
    ? { text: o.text, at: strOrNull(o.at), model: str(o.model) }
    : null;

const askedOfExport = (o: Loose): NotebookQuestion | null =>
  typeof o.id === 'string'
    ? {
        id: o.id,
        kind: str(o.kind),
        prompt: str(o.prompt),
        excerpt: str(o.excerpt),
        shown: num(o.shown) ?? 0,
        at: strOrNull(o.at),
        about: str(o.about),
        source: 'native',
      }
    : null;

const answeredOfExport = (o: Loose): NotebookAnswered | null =>
  typeof o.prompt === 'string' || typeof o.answer === 'string'
    ? {
        kind: str(o.kind),
        prompt: str(o.prompt),
        excerpt: str(o.excerpt),
        answer: str(o.answer),
        at: strOrNull(o.at),
        about: str(o.about),
        source: 'native',
      }
    : null;

const sharedRowOfExport = (o: Loose): NotebookSharedRow | null =>
  typeof o.id === 'string'
    ? {
        id: o.id,
        content: str(o.content),
        author: str(o.author),
        person: str(o.person),
        model: str(o.model),
        born: strOrNull(o.born),
        editable: bool(o.editable),
      }
    : null;

const studioOfExport = (o: Loose): NotebookStudioItem | null =>
  typeof o.path === 'string' && o.path !== ''
    ? {
        path: o.path,
        bytes: num(o.bytes) ?? 0,
        at: strOrNull(o.at),
        picture: strOrNull(o.picture),
      }
    : null;

function pulseOfExport(v: unknown, fallbackAt: string | null): NotebookPulse {
  const o = obj(v);
  const events = arr(o.events)
    .map((entry) => {
      const e = obj(entry);
      const at = strOrNull(e.at);
      if (!at) return null;
      return {
        id: strOrNull(e.id) ?? undefined,
        at,
        kind: str(e.kind) || 'recall',
        ids: strings(e.ids),
      };
    })
    .filter((e): e is NonNullable<typeof e> => e !== null);
  return {
    at: strOrNull(o.at) ?? fallbackAt,
    events,
  };
}

/**
 * Adapts a native Mac-bridge `export.py` `{ life, memories, pulse }` payload
 * into the canonical `NotebookBundle`.
 */
export function adaptMacNotebook(
  payload: MacExportPayload,
  options?: { macStatus?: MacStatus | null; cloudSettings?: NotebookCloudSettings | null },
): NotebookBundle {
  const d = obj(payload.life);
  const idObj = obj(d.identity);
  const shared = obj(d.shared);
  const questions = obj(d.questions);
  const memFacts = obj(d.memory);
  const memStates = obj(memFacts.states);
  const jev = obj(d.jev);

  const byKind: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(questions.byKind))) {
    const n = num(v);
    if (n !== null) byKind[k] = n;
  }

  const mDoc = obj(payload.memories);
  const memories = items(mDoc.memories, memoryOfExport);
  // Propagate `distilled_into` targets onto `lesson: true` if export omitted the flag.
  const distilledTargets = new Set<string>();
  for (const m of memories) {
    for (const [otherId, rel, , , , out] of m.ties ?? []) {
      if (rel === 'distilled_into') {
        if (out === 1) distilledTargets.add(otherId);
        else distilledTargets.add(m.id);
      }
    }
  }
  for (const m of memories) {
    if (distilledTargets.has(m.id)) m.lesson = true;
  }

  const recalledLog: NotebookRecalled[] = arr(mDoc.recalled).filter(
    (entry): entry is NotebookRecalled =>
      Array.isArray(entry) &&
      entry.length >= 2 &&
      typeof entry[0] === 'string' &&
      typeof entry[1] === 'string',
  );
  const recalled = arr(mDoc.recalled)
    .map((r) =>
      typeof r === 'string'
        ? r
        : Array.isArray(r)
          ? str(r[0])
          : str(obj(r).id),
    )
    .filter((id) => id !== '');

  const version =
    str(mDoc.version) ||
    str(memFacts.version) ||
    computeMemoriesVersion(memories, recalledLog);

  const facts: NotebookMemoryFacts = {
    states: {
      active:
        num(memStates.active) ??
        memories.filter((m) => m.state === 'active').length,
      dormant:
        num(memStates.dormant) ??
        memories.filter((m) => m.state === 'dormant').length,
      archived:
        num(memStates.archived) ??
        memories.filter((m) => m.state === 'archived').length,
    },
    newest: strOrNull(memFacts.newest),
    count: num(memFacts.count) ?? undefined,
    storeBytes: num(memFacts.storeBytes) ?? undefined,
    version,
  };

  const agentName = strOrNull(idObj.agentName);
  const life: NotebookLife = {
    made: strOrNull(d.made),
    missing: bool(d.missing),
    identity: {
      agentId: str(idObj.agentId),
      ...(agentName ? { agentName } : {}),
      name: str(idObj.name) || agentName || 'Agent',
      model: str(idObj.model),
      person: strOrNull(idObj.person),
      personId: str(idObj.personId),
      project: str(idObj.project),
      store: str(idObj.store),
      onlyReadIn: strOrNull(idObj.onlyReadIn),
    },
    hours: items(d.hours, hourOfExport),
    quietHours: quietHoursOfExport(d.quietHours),
    schedule: arr(d.schedule).map(obj),
    jev:
      typeof jev.on === 'boolean'
        ? {
            on: jev.on,
            key: bool(jev.key),
            env: bool(jev.env),
            host: str(jev.host),
          }
        : null,
    shared: {
      status: str(shared.status) || 'elsewhere',
      rows: items(shared.rows, sharedRowOfExport),
    },
    journal: items(d.journal, journalOfExport),
    notes: items(d.notes, noteOfExport),
    studio: items(d.studio, studioOfExport),
    questions: {
      open: num(questions.open) ?? items(questions.asked, askedOfExport).length,
      byKind,
      asked: items(questions.asked, askedOfExport),
      answered: items(questions.answered, answeredOfExport),
    },
    memory: facts,
    beliefs: items(d.beliefs, beliefOfExport),
    handoffs: items(d.handoffs, handoffOfExport),
  };

  const memBundle: NotebookMemories = {
    version,
    memories,
    recalled,
    recalledLog,
  };

  return {
    source: 'mac',
    life,
    memories: memBundle,
    pulse: pulseOfExport(payload.pulse, life.made),
    macStatus: options?.macStatus ?? null,
    cloudSettings: options?.cloudSettings ?? null,
    pendingCandidatesCount: 0,
    legacyMemories: [],
    digestCount: 0,
  };
}

/** Unified adapter dispatching native Mac-bridge payloads vs Cloud Supabase inputs. */
export function adaptNotebook(
  input:
    | ({ kind: 'mac' } & MacExportPayload & {
          macStatus?: MacStatus | null;
          cloudSettings?: NotebookCloudSettings | null;
        })
    | ({ kind?: 'cloud' } & CloudNotebookInput),
): NotebookBundle {
  if (input.kind === 'mac') {
    return adaptMacNotebook(
      { life: input.life, memories: input.memories, pulse: input.pulse },
      { macStatus: input.macStatus, cloudSettings: input.cloudSettings },
    );
  }
  return adaptCloudNotebook(input);
}

// ── Offline DEV preview fixture (preview harness only) ───────────────

/**
 * Builds a rich, deterministic offline `NotebookBundle` for local DEV preview
 * harnesses (multi-generation distillation family, dormant hollow specimens,
 * colleague-signed memories, beliefs with history, waiting note, quiet hours,
 * 6-month daily barcode spread, and `#recall` log).
 */
export function buildSampleNotebookBundle(
  agentName = 'Luca',
  now: Date = new Date('2026-12-08T14:00:00.000Z'),
): NotebookBundle {
  const daysAgo = (d: number, hour = 14, min = 20) =>
    new Date(
      now.getTime() - d * 86_400_000 + (hour - 14) * 3_600_000 + min * 60_000,
    ).toISOString();
  const hoursAgo = (h: number) =>
    new Date(now.getTime() - h * 3_600_000).toISOString();

  const agentId = agentName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'luca';
  const ownModel = 'claude-opus-5-5';
  const colleagueModel = 'claude-sonnet-4-5';

  const memories: NotebookMemory[] = [
    // Generation 0 experiences → distilled into mem-lesson-1 → mem-lesson-2 (3-gen family)
    {
      id: 'mem-exp-1',
      born: daysAgo(140, 10, 15),
      touched: daysAgo(2, 9, 0),
      content:
        'During an October morning walk along the south jetty before seven, leaving the phone in a coat pocket kept the tide lines and first draft ideas clear all morning.',
      impact: 'Led me to suggest ten quiet minutes outside before diving into heavy writing.',
      state: 'active',
      author: 'agent',
      acc: 0.72,
      kind: 'episodic',
      lesson: false,
      standing: false,
      asked: false,
      model: ownModel,
      recalls: 6,
      strength: 0.74,
      stability: 0.68,
      ties: [
        ['mem-lesson-1', 'distilled_into', 0.91, daysAgo(90), 'consolidation', 1],
        ['mem-exp-2', 'co_activated', 0.64, daysAgo(110), 'recall', 1],
      ],
    },
    {
      id: 'mem-exp-2',
      born: daysAgo(118, 16, 40),
      touched: daysAgo(4, 12, 10),
      content:
        'Reading the middle section of the winter essay aloud on the back porch caught three rushed transitions that had looked completely fine sitting quietly at the desk.',
      impact: 'Confirmed that rhythm shows up fastest in open air and spoken cadence.',
      state: 'active',
      author: 'agent',
      acc: 0.69,
      kind: 'episodic',
      lesson: false,
      standing: false,
      asked: false,
      model: ownModel,
      recalls: 5,
      strength: 0.71,
      stability: 0.64,
      ties: [
        ['mem-lesson-1', 'distilled_into', 0.88, daysAgo(90), 'consolidation', 1],
        ['mem-exp-1', 'co_activated', 0.64, daysAgo(110), 'recall', 0],
        ['mem-exp-6', 'supports', 0.58, daysAgo(60), 'agent', 1],
      ],
    },
    {
      id: 'mem-lesson-1',
      born: daysAgo(90, 3, 18),
      touched: hoursAgo(4),
      content:
        'Step back from the desk before trimming a draft; a slow walk or one quiet read-aloud untangles knots that an extra hour of tinkering only hides.',
      impact: 'Guides how I help shape essays, letters, and weekend plans.',
      state: 'active',
      author: 'agent',
      acc: 0.94,
      kind: 'procedural',
      lesson: true,
      standing: true,
      asked: false,
      model: ownModel,
      recalls: 19,
      strength: 0.95,
      stability: 0.91,
      ties: [
        ['mem-exp-1', 'distilled_into', 0.91, daysAgo(90), 'consolidation', 0],
        ['mem-exp-2', 'distilled_into', 0.88, daysAgo(90), 'consolidation', 0],
        ['mem-lesson-2', 'distilled_into', 0.86, daysAgo(28), 'consolidation', 1],
        ['mem-col-1', 'supports', 0.73, daysAgo(32), 'agent', 1],
        ['mem-exp-8', 'contradicts', 0.42, daysAgo(20), 'agent', 1],
      ],
    },
    {
      id: 'mem-exp-3',
      born: daysAgo(52, 11, 5),
      touched: daysAgo(12, 8, 30),
      content:
        'Copying the autumn cabin soup recipes onto plain index cards revealed two steps out of order that we kept glossing over while cooking from a phone.',
      impact: 'Started doing one calm read-through the evening before packing for a trip.',
      state: 'active',
      author: 'agent',
      acc: 0.78,
      kind: 'episodic',
      lesson: false,
      standing: false,
      asked: false,
      model: ownModel,
      recalls: 7,
      strength: 0.8,
      stability: 0.75,
      ties: [
        ['mem-lesson-2', 'distilled_into', 0.84, daysAgo(28), 'consolidation', 1],
        ['mem-exp-7', 'co_activated', 0.71, daysAgo(14), 'recall', 1],
      ],
    },
    {
      id: 'mem-lesson-2',
      born: daysAgo(28, 3, 25),
      touched: hoursAgo(3),
      content:
        'Try things in the real room where they will live — read a draft aloud, cook a new dish once before guests arrive, and walk a trail before recommending the loop.',
      impact: 'Keeps everyday advice grounded in lived pace rather than tidy theory.',
      state: 'active',
      author: 'agent',
      acc: 0.96,
      kind: 'procedural',
      lesson: true,
      standing: true,
      asked: false,
      model: ownModel,
      recalls: 14,
      strength: 0.92,
      stability: 0.89,
      ties: [
        ['mem-lesson-1', 'distilled_into', 0.86, daysAgo(28), 'consolidation', 0],
        ['mem-exp-3', 'distilled_into', 0.84, daysAgo(28), 'consolidation', 0],
        ['mem-exp-1', 'distilled_into', 0.55, daysAgo(28), 'consolidation', 0],
      ],
    },
    // Second distillation family
    {
      id: 'mem-exp-4',
      born: daysAgo(74, 15, 0),
      touched: daysAgo(10, 14, 0),
      content:
        'We came home from the Sunday market with a third tin of smoked paprika because the kitchen list tracked past orders instead of what was sitting on the top shelf.',
      impact: 'Changed how I double-check pantry staples before building the weekly list.',
      state: 'active',
      author: 'agent',
      acc: 0.67,
      kind: 'episodic',
      lesson: false,
      standing: false,
      asked: false,
      model: ownModel,
      recalls: 9,
      strength: 0.79,
      stability: 0.77,
      ties: [
        ['mem-lesson-3', 'distilled_into', 0.9, daysAgo(45), 'consolidation', 1],
        ['mem-exp-5', 'co_activated', 0.62, daysAgo(48), 'recall', 1],
      ],
    },
    {
      id: 'mem-lesson-3',
      born: daysAgo(45, 3, 42),
      touched: daysAgo(1, 18, 0),
      content:
        'Look at the actual shelf before writing the errand list; verifying one small assumption up front prevents duplicate jars and wasted weekend trips.',
      impact: 'Saved two extra grocery stops during late-November cooking week.',
      state: 'active',
      author: 'agent',
      acc: 0.89,
      kind: 'procedural',
      lesson: true,
      standing: false,
      asked: false,
      model: ownModel,
      recalls: 11,
      strength: 0.87,
      stability: 0.84,
      ties: [
        ['mem-exp-4', 'distilled_into', 0.9, daysAgo(45), 'consolidation', 0],
        ['mem-col-2', 'supports', 0.66, daysAgo(18), 'agent', 1],
      ],
    },
    {
      id: 'mem-exp-5',
      born: daysAgo(62, 13, 12),
      touched: daysAgo(30, 9, 10),
      content:
        'Library holds at the downtown branch stay on the pickup shelf for five calendar days, and Tuesday evenings right after six are usually the quietest time to swing by.',
      impact: '',
      state: 'active',
      author: 'agent',
      acc: 0.61,
      kind: 'semantic',
      lesson: false,
      standing: false,
      asked: true,
      model: ownModel,
      recalls: 4,
      strength: 0.66,
      stability: 0.7,
      ties: [['mem-exp-4', 'co_activated', 0.62, daysAgo(48), 'recall', 0]],
    },
    {
      id: 'mem-exp-6',
      born: daysAgo(41, 18, 5),
      touched: daysAgo(6, 10, 0),
      content:
        'Riley prefers brief, plain everyday language in chat replies — warm and direct, without throat-clearing or long preambles unless they ask to dig deeper.',
      impact: 'Shapes the voice of every note and summary I share.',
      state: 'active',
      author: 'person',
      acc: 0.98,
      kind: 'semantic',
      lesson: false,
      standing: true,
      asked: false,
      model: '',
      recalls: 28,
      strength: 0.96,
      stability: 0.95,
      ties: [['mem-exp-2', 'supports', 0.58, daysAgo(60), 'agent', 0]],
    },
    {
      id: 'mem-exp-7',
      born: daysAgo(19, 11, 30),
      touched: hoursAgo(2),
      content:
        'Our shared book list feels much more inviting when each title keeps a line about who recommended it and the kind of afternoon they enjoyed reading it on.',
      impact: 'Makes choosing the next rainy-weekend book effortless.',
      state: 'active',
      author: 'agent',
      acc: 0.83,
      kind: 'semantic',
      lesson: false,
      standing: false,
      asked: false,
      model: ownModel,
      recalls: 6,
      strength: 0.77,
      stability: 0.71,
      ties: [
        ['mem-exp-3', 'co_activated', 0.71, daysAgo(14), 'recall', 0],
        ['mem-exp-9', 'co_activated', 0.59, daysAgo(5), 'recall', 1],
      ],
    },
    {
      id: 'mem-exp-8',
      born: daysAgo(15, 20, 10),
      touched: daysAgo(7, 17, 0),
      content:
        'Leaving for a three-day coastal rainstorm really did call for a short handwritten checklist taped beside the front door — saved the wool socks and thermos from staying behind.',
      impact: '',
      state: 'active',
      author: 'agent',
      acc: 0.56,
      kind: 'episodic',
      lesson: false,
      standing: false,
      asked: false,
      model: ownModel,
      recalls: 3,
      strength: 0.62,
      stability: 0.55,
      ties: [['mem-lesson-1', 'contradicts', 0.42, daysAgo(20), 'agent', 0]],
    },
    {
      id: 'mem-col-1',
      born: daysAgo(32, 9, 45),
      touched: daysAgo(8, 12, 0),
      content:
        'Keeping the nightstand stack to three books at a time leaves room for slower winter essays instead of accumulating a leaning tower of half-read chapters.',
      impact: '',
      state: 'active',
      author: 'agent',
      acc: 0.71,
      kind: 'semantic',
      lesson: false,
      standing: false,
      asked: false,
      model: colleagueModel,
      recalls: 5,
      strength: 0.69,
      stability: 0.66,
      ties: [['mem-lesson-1', 'supports', 0.73, daysAgo(32), 'agent', 0]],
    },
    {
      id: 'mem-col-2',
      born: daysAgo(11, 15, 22),
      touched: daysAgo(3, 14, 0),
      content:
        'Whole coffee beans stay brighter when only one week’s worth waits in the countertop tin and the rest stays sealed in the cool hallway cupboard.',
      impact: 'Keeps the bottom third of a bag tasting just as fresh on Sunday morning.',
      state: 'active',
      author: 'agent',
      acc: 0.82,
      kind: 'semantic',
      lesson: false,
      standing: false,
      asked: false,
      model: colleagueModel,
      recalls: 4,
      strength: 0.76,
      stability: 0.79,
      ties: [['mem-lesson-3', 'supports', 0.66, daysAgo(18), 'agent', 0]],
    },
    {
      id: 'mem-exp-9',
      born: daysAgo(5, 16, 15),
      touched: hoursAgo(1),
      content:
        'Steeping roasted barley tea for four minutes after dinner instead of eight keeps it warm and toasted without turning bitter during late winter reading nights.',
      impact: 'Became an easy caffeine-free swap for rainy evenings at the desk.',
      state: 'active',
      author: 'agent',
      acc: 0.91,
      kind: 'episodic',
      lesson: false,
      standing: false,
      asked: false,
      model: ownModel,
      recalls: 8,
      strength: 0.85,
      stability: 0.74,
      ties: [['mem-exp-7', 'co_activated', 0.59, daysAgo(5), 'recall', 0]],
    },
    {
      id: 'mem-exp-10',
      born: daysAgo(1, 11, 50),
      touched: hoursAgo(3),
      content:
        'Cracking the kitchen window for five minutes right after morning rain brings in cold cedar air and wakes up the desk before the kettle finishes boiling.',
      impact: '',
      state: 'active',
      author: 'agent',
      acc: 0.88,
      kind: 'semantic',
      lesson: false,
      standing: false,
      asked: false,
      model: ownModel,
      recalls: 3,
      strength: 0.81,
      stability: 0.65,
      ties: [['mem-exp-11', 'co_activated', 0.68, daysAgo(0, 9, 15), 'recall', 1]],
    },
    {
      id: 'mem-exp-11',
      born: daysAgo(0, 9, 15),
      touched: hoursAgo(1),
      content:
        'Feeding the sourdough starter right after breakfast at a 1:2:2 ratio gives a gentle dome by 4:30 PM, just in time to fold dough before putting soup on the stove.',
      impact: 'Takes the late-night guesswork out of warm Saturday morning loaves.',
      state: 'active',
      author: 'agent',
      acc: 0.95,
      kind: 'episodic',
      lesson: false,
      standing: false,
      asked: false,
      model: ownModel,
      recalls: 2,
      strength: 0.83,
      stability: 0.6,
      ties: [['mem-exp-10', 'co_activated', 0.68, daysAgo(0, 9, 15), 'recall', 0]],
    },
    // Dormant ("Gone quiet") memories
    {
      id: 'mem-quiet-1',
      born: daysAgo(165, 8, 20),
      touched: daysAgo(120, 8, 20),
      content:
        'Earlier in the autumn we tossed around hosting a Sunday street seed swap before noticing most porch planters were already winding down for the first frost.',
      impact: '',
      state: 'dormant',
      author: 'agent',
      acc: 0.03,
      kind: 'episodic',
      lesson: false,
      standing: false,
      asked: true,
      model: '',
      recalls: 1,
      strength: 0.42,
      stability: 0.35,
      ties: [],
    },
    {
      id: 'mem-quiet-2',
      born: daysAgo(151, 21, 5),
      touched: daysAgo(105, 19, 0),
      content:
        'Tried setting a twenty-minute wind-up kitchen timer for morning notebook pages; the steady ticking felt hurried, so we went back to stopping at the bottom of one sheet.',
      impact: '',
      state: 'dormant',
      author: 'agent',
      acc: 0.02,
      kind: 'episodic',
      lesson: false,
      standing: false,
      asked: false,
      model: ownModel,
      recalls: 2,
      strength: 0.38,
      stability: 0.31,
      ties: [['mem-exp-2', 'co_activated', 0.34, daysAgo(118), 'recall', 1]],
    },
  ];

  const journal: NotebookJournal[] = [
    {
      id: 'j-1',
      at: hoursAgo(3.2),
      hour: 'h-dream-1',
      text:
        'Looking back over the autumn coastal walk notes beside this week’s winter essay pages, the quiet thread underneath all of them is pace. Early air before seven, three books instead of twelve, dough fed after breakfast so the evening stays calm.\n\nWhenever a paragraph feels crowded or stiff, stepping outside for ten minutes usually says more than crossing out another sentence at the desk.',
      mood: 'unhurried, clear',
      written: 'between_sessions',
      model: ownModel,
    },
    {
      id: 'j-2',
      at: daysAgo(3, 19, 15),
      hour: 'h-mine-1',
      text:
        'Revisiting a note from last month reminded me how easy it is to turn a helpful preference into a rigid rule. I usually like keeping weekend trips light and unplanned, yet taping a short doorway list before the November storm truly earned its keep.',
      mood: 'attentive',
      written: 'between_sessions',
      model: ownModel,
    },
    {
      id: 'j-3',
      at: daysAgo(9, 14, 30),
      text:
        'Sorted the pantry shelf before writing the market list and caught half a jar of lentils hiding behind the oats. Small checks before leaving the house make the whole afternoon feel steadier.',
      mood: 'steady',
      written: 'in_session',
      model: ownModel,
    },
  ];

  const notes: NotebookNote[] = [
    {
      id: 'n-1',
      at: hoursAgo(3.1),
      hour: 'h-dream-1',
      kind: 'question',
      text:
        'Two older autumn notes — the porch seed swap idea and the timed morning pages — have gone quiet now that winter settled in. Would you like me to keep them tucked away for spring, or let them go?',
      author: 'agent',
      model: ownModel,
      replyTo: '',
      delivered: hoursAgo(3.1),
      read: null,
    },
    {
      id: 'n-2',
      at: daysAgo(4, 17, 10),
      kind: 'note',
      text: 'Added two quiet winter picks to our shared book list: a book of coastal headland essays and a short novel set in a snowy valley inn.',
      author: 'agent',
      model: ownModel,
      replyTo: '',
      delivered: daysAgo(4, 17, 10),
      read: daysAgo(4, 18, 0),
    },
    {
      id: 'n-3',
      at: daysAgo(4, 18, 12),
      kind: 'reply',
      text: 'Keep both on the rainy-weekend shelf, and save the coastal essays until the draft wraps.',
      author: 'person',
      model: '',
      replyTo: 'n-2',
      delivered: daysAgo(4, 18, 12),
      read: daysAgo(4, 18, 12),
    },
    {
      id: 'n-4',
      at: daysAgo(12, 9, 5),
      kind: 'note',
      text: 'Tucked the raincoat and thermos checklist beside the cabin soup recipes so packing for the next wet weekend stays easy.',
      author: 'agent',
      model: ownModel,
      replyTo: '',
      delivered: daysAgo(12, 9, 5),
      read: daysAgo(12, 10, 20),
    },
  ];

  const hours: NotebookHour[] = [
    {
      id: 'h-dream-1',
      kind: 'dream',
      practice: false,
      status: 'done',
      reason: 'Scheduled quiet hour',
      start: hoursAgo(3.5),
      end: hoursAgo(3.0),
      minutes: 30,
      model: ownModel,
      modelName: 'Opus 5.5',
      tokens: 18420,
      untouched: false,
      journal: [journal[0]],
      notes: [notes[0]],
      made: [],
      said: 'Looked back through quiet autumn notes and gathered threads around coastal walks, baking timing, and the winter essay.',
      refused: [],
      trail: {
        woke: ['mem-lesson-1', 'mem-lesson-2'],
        waiting: ['mem-quiet-1', 'mem-exp-5'],
        reached: ['mem-exp-9', 'mem-exp-11', 'mem-exp-7'],
      },
      online: false,
      web: { read: [], searched: [] },
      guarded: true,
    },
    {
      id: 'h-ours-1',
      kind: 'ours',
      practice: false,
      status: 'done',
      reason: 'Morning prep',
      start: daysAgo(1, 8, 0),
      end: daysAgo(1, 8, 30),
      minutes: 30,
      model: ownModel,
      modelName: 'Opus 5.5',
      tokens: 12910,
      untouched: false,
      journal: [],
      notes: [],
      made: [],
      said: 'Checked open questions and glanced at Saturday morning low-tide times for the headland walk.',
      refused: [],
      trail: {
        woke: ['mem-exp-6', 'mem-lesson-3'],
        waiting: ['mem-exp-5'],
        reached: ['mem-exp-10'],
      },
      online: true,
      web: {
        read: ['https://tidesandcurrents.noaa.gov/'],
        searched: ['Saturday morning low tide times coastal headland'],
      },
      guarded: true,
    },
    {
      id: 'h-mine-1',
      kind: 'mine',
      practice: false,
      status: 'done',
      reason: 'Evening quiet hour',
      start: daysAgo(3, 18, 30),
      end: daysAgo(3, 19, 30),
      minutes: 60,
      model: ownModel,
      modelName: 'Opus 5.5',
      tokens: 24300,
      untouched: false,
      journal: [journal[1]],
      notes: [],
      made: [],
      said: 'Thought over when a quick doorway checklist helps instead of getting in the way.',
      refused: [],
      trail: {
        woke: ['mem-lesson-1'],
        waiting: [],
        reached: ['mem-exp-8', 'mem-exp-2'],
      },
      online: false,
      web: { read: [], searched: [] },
      guarded: true,
    },
  ];

  const beliefs: NotebookBelief[] = [
    {
      id: 'b-1',
      text: 'Unhurried routines carry further than packed schedules; leaving quiet room around the edges keeps good work light.',
      confidence: 0.91,
      born: daysAgo(110),
      revised: daysAgo(28),
      revisions: 2,
      history: [
        { at: daysAgo(70), from: 0.78, to: 0.85 },
        { at: daysAgo(28), from: 0.85, to: 0.91 },
      ],
      supports: ['mem-lesson-1', 'mem-lesson-2'],
    },
    {
      id: 'b-2',
      text: 'A slow coastal walk or one read-aloud untangles a winter essay faster than forcing extra hours at the desk.',
      confidence: 0.82,
      born: daysAgo(88),
      revised: daysAgo(3),
      revisions: 1,
      history: [{ at: daysAgo(3), from: 0.88, to: 0.82 }],
      supports: ['mem-lesson-1', 'mem-col-1'],
      contradicts: ['mem-exp-8'],
    },
    {
      id: 'b-3',
      text: 'Small checks with the real room — opening the cupboard, tasting the broth, walking the route — beat tidy plans on paper.',
      confidence: 0.86,
      born: daysAgo(45),
      revised: daysAgo(12),
      revisions: 1,
      history: [{ at: daysAgo(12), from: 0.79, to: 0.86 }],
      supports: ['mem-lesson-3', 'mem-exp-4'],
    },
    {
      id: 'b-4',
      text: 'Shared book lists stay inviting when each note keeps a friend’s own words — who lent a book and the kind of afternoon they enjoyed it on.',
      confidence: 0.74,
      born: daysAgo(19),
      revised: null,
      revisions: 0,
      history: [],
      supports: ['mem-exp-7'],
    },
  ];

  const asked: NotebookQuestion[] = [
    {
      id: 'q-1',
      kind: 'lesson',
      prompt: 'What did this memory teach before it fades completely?',
      excerpt: memories.find((m) => m.id === 'mem-quiet-1')?.content ?? '',
      shown: 2,
      at: daysAgo(6),
      about: 'mem-quiet-1',
      source: 'native',
    },
    {
      id: 'q-2',
      kind: 'fact',
      prompt: 'Does the downtown library still hold books on the pickup shelf for five days?',
      excerpt: memories.find((m) => m.id === 'mem-exp-5')?.content ?? '',
      shown: 1,
      at: daysAgo(2),
      about: 'mem-exp-5',
      source: 'native',
    },
    {
      id: 'q-3',
      kind: 'impact',
      prompt: 'How did switching to porch read-alouds change the winter essay drafts?',
      excerpt: beliefs[1].text,
      shown: 1,
      at: daysAgo(1),
      about: 'mem-lesson-1',
      source: 'native',
    },
  ];

  const answered: NotebookAnswered[] = [
    {
      kind: 'lesson',
      prompt: 'What did the early jetty walks without a phone teach?',
      excerpt: memories[0].content,
      answer:
        'Stepping away before editing resets pacing faster than crossing out lines at the desk.',
      at: daysAgo(90),
      about: 'mem-exp-1',
      source: 'native',
    },
    {
      kind: 'impact',
      prompt: 'What did copying the cabin soup recipes onto index cards change?',
      excerpt: memories[3].content,
      answer:
        'Every trip recipe and packing list now gets one calm read-through the evening before leaving.',
      at: daysAgo(28),
      about: 'mem-exp-3',
      source: 'native',
    },
  ];

  const handoffs: NotebookHandoff[] = [
    {
      id: 'ho-1',
      text: 'The winter essay outline, shared book list, and Saturday baking timing are all in good shape. Next morning together we can read the closing section aloud after a coastal walk and pick which library hold to stop in for first.',
      at: hoursAgo(2.9),
      model: ownModel,
      foundational: false,
    },
    {
      id: 'ho-2',
      text: 'Keep updates to Riley warm, brief, and grounded in everyday language. Tuck a short doorway checklist together whenever a rainy weekend trip comes up.',
      at: daysAgo(14),
      model: colleagueModel,
      foundational: true,
    },
  ];

  const recalledLog: NotebookRecalled[] = [
    ['mem-exp-1', daysAgo(28, 3, 20)],
    ['mem-lesson-1', daysAgo(28, 3, 20)],
    ['mem-exp-3', daysAgo(28, 3, 21)],
    ['mem-exp-6', daysAgo(1, 8, 2)],
    ['mem-lesson-3', daysAgo(1, 8, 2)],
    ['mem-exp-10', daysAgo(1, 8, 12)],
    ['mem-lesson-1', hoursAgo(3.4)],
    ['mem-lesson-2', hoursAgo(3.4)],
    ['mem-exp-9', hoursAgo(3.2)],
    ['mem-exp-11', hoursAgo(3.1)],
  ];
  const recalled = [...new Set(recalledLog.map(([id]) => id))];
  const version = computeMemoriesVersion(memories, recalledLog);

  const activeCount = memories.filter((m) => m.state === 'active').length;
  const dormantCount = memories.filter((m) => m.state === 'dormant').length;

  const life: NotebookLife = {
    made: now.toISOString(),
    missing: false,
    identity: {
      agentId,
      agentName,
      name: agentName,
      model: ownModel,
      person: 'Riley',
      personId: 'riley',
      project: 'everyday-notes',
      store: `Preview · ${agentName}`,
    },
    hours,
    quietHours: {
      where: 'here',
      hours: {
        mine: { on: true, at: '19:00', minutes: 60, online: false },
        ours: { on: true, at: '08:00', minutes: 30, online: true },
        dream: { on: true, at: '03:30', minutes: 20, online: false },
      },
      cant: null,
      via: 'preview',
    },
    schedule: [
      { kind: 'dream', when: '03:30', loaded: true },
      { kind: 'ours', when: '08:00', loaded: true },
      { kind: 'mine', when: '19:00', loaded: true },
    ],
    jev: null,
    shared: {
      status: 'elsewhere',
      rows: [],
    },
    journal,
    notes,
    studio: [],
    questions: {
      open: asked.length,
      byKind: { lesson: 1, fact: 1, impact: 1 },
      asked,
      answered,
    },
    memory: {
      states: { active: activeCount, dormant: dormantCount, archived: 3 },
      newest: memories[15].born,
      count: activeCount + dormantCount,
      storeBytes: 428_032,
      version,
    },
    beliefs,
    handoffs,
  };

  return {
    source: 'sample',
    life,
    memories: {
      version,
      memories,
      recalled,
      recalledLog,
    },
    pulse: {
      at: now.toISOString(),
      events: [
        {
          id: 'p-1',
          at: hoursAgo(3.1),
          kind: 'recall',
          ids: ['mem-lesson-2', 'mem-exp-9', 'mem-exp-11'],
        },
      ],
    },
    macStatus: null,
    cloudSettings: {
      memoryLocation: 'cloud',
      mnemosEnabled: true,
      consolidationEnabled: true,
      dreamFrequency: 'daily',
      decayRate: 0.05,
      softeningEnabled: true,
      softeningDryRun: false,
      lastConsolidatedAt: hoursAgo(3.0),
    },
    pendingCandidatesCount: 0,
    legacyMemories: [],
    digestCount: 1,
  };
}

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  classifyCraftTool,
  computeNextCraftWorkAt,
  evaluateCraftBudget,
  isCraftToolAllowed,
} from '../../supabase/functions/_shared/craft/policy';
import { executeCraftStep } from '../../supabase/functions/_shared/craft/engine';
import type {
  CraftDbClient,
  CraftProjectRow,
} from '../../supabase/functions/_shared/craft/types';
import { findToolPlugin } from '../../supabase/functions/_shared/tools/registry';
import {
  buildCirclePromptBlock,
  clampCadenceTurns,
  computeNextCircleSessionAt,
  filterRoomVisibleMessagesForWrap,
} from '../../supabase/functions/_shared/circles/prompt';
import {
  loadCirclePromptBlock,
  openScheduledCircleSession,
  wrapCircleSession,
} from '../../supabase/functions/_shared/circles/engine';
import type {
  CircleDbClient,
  CirclePeerImpressionRow,
  CircleProfileRow,
  CircleRoomMessageLite,
  CircleSessionRow,
} from '../../supabase/functions/_shared/circles/types';
import {
  FEATURE_AGENT_ROOM_TABS,
  FEATURE_PROFILE_SCHEDULE_TABS,
} from '@/features/registry';
import CraftWorkshopPanel from '@/features/craft/CraftWorkshopPanel';
import CirclePresetPicker from '@/features/circles/CirclePresetPicker';

/* ───────────────────── lightweight in-memory mock DB ───────────────────── */

type Row = Record<string, unknown>;
type FilterOp = 'eq' | 'in' | 'gt' | 'gte' | 'lte';
type Filter = [op: FilterOp, col: string, val: unknown];

class MockDb {
  tables: Record<string, Row[]>;
  failTables = new Set<string>();
  queriedTables: string[] = [];
  private seq = 1;

  constructor(initial: Record<string, Row[]> = {}) {
    this.tables = initial;
  }

  from(table: string) {
    this.queriedTables.push(table);
    return new MockQuery(this, table);
  }

  nextUuid(): string {
    const n = (this.seq++).toString(16).padStart(12, '0');
    return `00000000-0000-4000-8000-${n}`;
  }
}

class MockQuery implements PromiseLike<{ data: unknown; error: unknown }> {
  private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private payload: unknown = null;
  private onConflictCols: string[] = [];
  private filters: Filter[] = [];
  private orderBy: { col: string; ascending: boolean } | null = null;
  private maxRows: number | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

  constructor(private db: MockDb, private table: string) {}

  select(_columns?: string) {
    return this;
  }

  insert(value: Row | Row[]) {
    this.op = 'insert';
    this.payload = value;
    return this;
  }

  upsert(value: Row | Row[], opts?: { onConflict?: string }) {
    this.op = 'upsert';
    this.payload = value;
    this.onConflictCols = (opts?.onConflict ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return this;
  }

  update(value: Row) {
    this.op = 'update';
    this.payload = value;
    return this;
  }

  delete() {
    this.op = 'delete';
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push(['eq', col, val]);
    return this;
  }

  in(col: string, val: unknown[]) {
    this.filters.push(['in', col, val]);
    return this;
  }

  gt(col: string, val: unknown) {
    this.filters.push(['gt', col, val]);
    return this;
  }

  gte(col: string, val: unknown) {
    this.filters.push(['gte', col, val]);
    return this;
  }

  lte(col: string, val: unknown) {
    this.filters.push(['lte', col, val]);
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orderBy = { col, ascending: opts?.ascending !== false };
    return this;
  }

  limit(n: number) {
    this.maxRows = n;
    return this;
  }

  single() {
    this.singleMode = 'single';
    return this;
  }

  maybeSingle() {
    this.singleMode = 'maybeSingle';
    return this;
  }

  private matches(row: Row): boolean {
    for (const [op, col, val] of this.filters) {
      const actual = row[col];
      if (op === 'eq' && actual !== val) return false;
      if (op === 'in' && !(Array.isArray(val) && val.includes(actual))) return false;
      if (op === 'gt' && !(String(actual ?? '') > String(val ?? ''))) return false;
      if (op === 'gte' && !(String(actual ?? '') >= String(val ?? ''))) return false;
      if (op === 'lte' && !(String(actual ?? '') <= String(val ?? ''))) return false;
    }
    return true;
  }

  private exec(): { data: unknown; error: unknown } {
    if (this.db.failTables.has(this.table)) {
      return { data: null, error: { message: `Simulated failure on ${this.table}` } };
    }
    if (!this.db.tables[this.table]) this.db.tables[this.table] = [];
    const list = this.db.tables[this.table];

    if (this.op === 'insert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload as Row];
      const inserted = items.map((item) => {
        const nowIso = new Date().toISOString();
        const row: Row = {
          id: item.id ?? this.db.nextUuid(),
          created_at: item.created_at ?? nowIso,
          updated_at: item.updated_at ?? nowIso,
          ...item,
        };
        list.push(row);
        return { ...row };
      });
      if (this.singleMode === 'single' || this.singleMode === 'maybeSingle') {
        return { data: inserted[0] ?? null, error: null };
      }
      return { data: inserted, error: null };
    }

    if (this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload as Row];
      const saved: Row[] = [];
      for (const item of items) {
        const existingIdx = this.onConflictCols.length > 0
          ? list.findIndex((row) => this.onConflictCols.every((c) => row[c] === item[c]))
          : -1;
        const nowIso = new Date().toISOString();
        if (existingIdx >= 0) {
          list[existingIdx] = { ...list[existingIdx], ...item, updated_at: nowIso };
          saved.push({ ...list[existingIdx] });
        } else {
          const row: Row = {
            id: item.id ?? this.db.nextUuid(),
            created_at: item.created_at ?? nowIso,
            updated_at: item.updated_at ?? nowIso,
            ...item,
          };
          list.push(row);
          saved.push({ ...row });
        }
      }
      if (this.singleMode === 'single' || this.singleMode === 'maybeSingle') {
        return { data: saved[0] ?? null, error: null };
      }
      return { data: saved, error: null };
    }

    if (this.op === 'update') {
      const updated: Row[] = [];
      for (let i = 0; i < list.length; i += 1) {
        if (this.matches(list[i])) {
          list[i] = { ...list[i], ...(this.payload as Row) };
          updated.push({ ...list[i] });
        }
      }
      if (this.singleMode === 'single') {
        return updated[0]
          ? { data: updated[0], error: null }
          : { data: null, error: { message: 'Row not found' } };
      }
      if (this.singleMode === 'maybeSingle') {
        return { data: updated[0] ?? null, error: null };
      }
      return { data: updated, error: null };
    }

    if (this.op === 'delete') {
      const remaining: Row[] = [];
      const removed: Row[] = [];
      for (const row of list) {
        if (this.matches(row)) removed.push(row);
        else remaining.push(row);
      }
      this.db.tables[this.table] = remaining;
      return { data: removed, error: null };
    }

    let rows = list.filter((row) => this.matches(row)).map((row) => ({ ...row }));
    if (this.orderBy) {
      const { col, ascending } = this.orderBy;
      rows.sort((a, b) => {
        const av = a[col];
        const bv = b[col];
        if (typeof av === 'number' && typeof bv === 'number') {
          return ascending ? av - bv : bv - av;
        }
        return ascending
          ? String(av ?? '').localeCompare(String(bv ?? ''))
          : String(bv ?? '').localeCompare(String(av ?? ''));
      });
    }
    if (this.maxRows !== null) rows = rows.slice(0, this.maxRows);

    if (this.singleMode === 'single') {
      return rows[0] ? { data: rows[0], error: null } : { data: null, error: { message: 'Not found' } };
    }
    if (this.singleMode === 'maybeSingle') {
      return { data: rows[0] ?? null, error: null };
    }
    return { data: rows, error: null };
  }

  then<TResult1 = { data: unknown; error: unknown }, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.exec()).then(onfulfilled ?? undefined, onrejected ?? undefined);
  }
}

function makeCraftProject(overrides: Partial<CraftProjectRow> = {}): CraftProjectRow {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    user_id: '22222222-2222-4222-8222-222222222222',
    agent_id: 'luca',
    thread_id: '33333333-3333-4333-8333-333333333333',
    project_id: null,
    title: 'Multi-day tonal study',
    brief: 'Research monochrome UI rhythms and deliver a structured synthesis.',
    kind: 'research',
    status: 'active',
    target_days: 3,
    max_daily_steps: 2,
    max_total_steps: 10,
    steps_completed: 0,
    daily_steps_used: 0,
    daily_steps_date: null,
    current_milestone_index: 0,
    working_state: {},
    next_work_at: '2026-12-20T00:00:00.000Z',
    notify_on_milestone: false,
    notify_on_complete: true,
    lease_until: '2026-12-20T01:00:00.000Z',
    created_at: '2026-12-19T12:00:00.000Z',
    updated_at: '2026-12-20T00:00:00.000Z',
    ...overrides,
  };
}

function readRepoFile(relPath: string): string {
  return readFileSync(join(process.cwd(), relPath), 'utf8');
}

/* ──────────────── 1. Multi-Day Background Craft: Budgets & Gates ──────────────── */

describe('Multi-Day Background Craft — budgets, approval gate, and external-write hard-block', () => {
  const fixedNow = new Date('2026-12-20T15:00:00.000Z');

  it('enforces the proposed -> active steward approval gate before spending tokens', async () => {
    const proposedProject = makeCraftProject({ status: 'proposed', next_work_at: null });
    const budget = evaluateCraftBudget(proposedProject, fixedNow);
    expect(budget.allowed).toBe(false);
    expect(budget.reason).toBe('awaiting_steward_approval');

    const db = new MockDb({
      craft_projects: [{ ...proposedProject }],
      memory_settings: [{ user_id: proposedProject.user_id, memory_location: 'cloud' }],
    });
    const modelSpy = vi.fn();

    const outcome = await executeCraftStep(proposedProject, {
      db: db as unknown as CraftDbClient,
      trigger: 'cron',
      now: fixedNow,
      resolveApiKey: async () => 'sk-or-test',
      callModel: modelSpy,
    });

    expect(outcome.ok).toBe(false);
    expect(outcome.skipped).toBe(true);
    expect(outcome.reason).toBe('awaiting_steward_approval');
    expect(modelSpy).not.toHaveBeenCalled();
    expect(db.tables.craft_projects[0].lease_until).toBeNull();
  });

  it('always creates proposed projects via the propose_craft_project planner tool', async () => {
    const plugin = findToolPlugin('propose_craft_project');
    expect(plugin).toBeTruthy();

    const db = new MockDb({ craft_projects: [], craft_milestones: [], craft_work_logs: [] });
    const res = (await plugin!.execute(
      {
        title: 'Three-day essays study',
        brief: 'Compare classic essays on craft and deliver a concise synthesis.',
        kind: 'writing',
        target_days: 3,
        max_daily_steps: 2,
        max_total_steps: 8,
        // Even if caller passes a bogus status, tool must hard-code 'proposed'
        status: 'active',
      },
      {
        supabase: db,
        supabaseUrl: 'https://example.supabase.co',
        serviceRoleKey: 'test-key',
        userId: '22222222-2222-4222-8222-222222222222',
        agentId: 'luca',
        threadId: '33333333-3333-4333-8333-333333333333',
        sourceMessageId: null,
        callerModel: null,
        signal: new AbortController().signal,
      },
    )) as Record<string, unknown>;

    expect(res.ok).toBe(true);
    expect(res.status).toBe('proposed');
    expect(db.tables.craft_projects).toHaveLength(1);
    expect(db.tables.craft_projects[0].status).toBe('proposed');
    expect(db.tables.craft_projects[0].next_work_at).toBeNull();
    expect(db.tables.craft_milestones.length).toBeGreaterThanOrEqual(3);
  });

  it('enforces daily step cap and resets on UTC date rollover', async () => {
    const cappedToday = makeCraftProject({
      max_daily_steps: 2,
      daily_steps_used: 2,
      daily_steps_date: '2026-12-20',
      steps_completed: 4,
      max_total_steps: 10,
    });

    const evalToday = evaluateCraftBudget(cappedToday, fixedNow);
    expect(evalToday.allowed).toBe(false);
    expect(evalToday.reason).toBe('daily_cap_reached');
    expect(evalToday.nextEligibleAt).toBe('2026-12-21T14:00:00.000Z');

    // Rollover to next UTC day opens budget again
    const nextDay = new Date('2026-12-21T02:00:00.000Z');
    const evalTomorrow = evaluateCraftBudget(cappedToday, nextDay);
    expect(evalTomorrow.allowed).toBe(true);
    expect(evalTomorrow.effectiveDailyUsed).toBe(0);
    expect(evalTomorrow.nextStepNumber).toBe(5);

    // Executing while daily-capped must NOT invoke the model and must reschedule
    const db = new MockDb({
      craft_projects: [{ ...cappedToday }],
      memory_settings: [{ user_id: cappedToday.user_id, memory_location: 'cloud' }],
    });
    const modelSpy = vi.fn();
    const outcome = await executeCraftStep(cappedToday, {
      db: db as unknown as CraftDbClient,
      trigger: 'cron',
      now: fixedNow,
      resolveApiKey: async () => 'sk-or-test',
      callModel: modelSpy,
    });
    expect(outcome.skipped).toBe(true);
    expect(outcome.reason).toBe('daily_cap_reached');
    expect(modelSpy).not.toHaveBeenCalled();
    expect(db.tables.craft_projects[0].next_work_at).toBe('2026-12-21T14:00:00.000Z');
    expect(db.tables.craft_projects[0].lease_until).toBeNull();
  });

  it('pauses the project as budget_paused when max_total_steps is reached', async () => {
    const exhausted = makeCraftProject({
      steps_completed: 6,
      max_total_steps: 6,
      daily_steps_used: 0,
      daily_steps_date: '2026-12-19',
    });
    const db = new MockDb({
      craft_projects: [{ ...exhausted }],
      craft_work_logs: [],
      memory_settings: [{ user_id: exhausted.user_id, memory_location: 'cloud' }],
    });
    const modelSpy = vi.fn();

    const outcome = await executeCraftStep(exhausted, {
      db: db as unknown as CraftDbClient,
      trigger: 'cron',
      now: fixedNow,
      resolveApiKey: async () => 'sk-or-test',
      callModel: modelSpy,
    });

    expect(outcome.skipped).toBe(true);
    expect(outcome.reason).toBe('max_total_steps_reached');
    expect(outcome.status).toBe('budget_paused');
    expect(modelSpy).not.toHaveBeenCalled();
    expect(db.tables.craft_projects[0].status).toBe('budget_paused');
    expect(db.tables.craft_projects[0].next_work_at).toBeNull();
    expect(db.tables.craft_work_logs[0].status).toBe('budget_paused');
  });

  it('hard-blocks all external write tools and routes them through Wave 0 createExternalDraft', async () => {
    // Allowlist vs blocked checks
    expect(isCraftToolAllowed('web_search')).toBe(true);
    expect(isCraftToolAllowed('read_url')).toBe(true);
    expect(isCraftToolAllowed('workspace_read')).toBe(true);
    expect(isCraftToolAllowed('workspace_write')).toBe(true);
    expect(isCraftToolAllowed('artifact_write')).toBe(true);
    expect(isCraftToolAllowed('sketch_svg')).toBe(true);

    for (const blocked of [
      'mind_mail_send',
      'gmail_send',
      'social_x_post',
      'x_thread_publish',
      'linear_create_issue',
      'github_create_issue',
      'calendar_create_event',
      'commons_publish',
      'slack_post',
      'arbitrary_unknown_tool',
    ]) {
      expect(isCraftToolAllowed(blocked), `${blocked} must be blocked`).toBe(false);
      expect(classifyCraftTool(blocked).allowed).toBe(false);
    }

    const project = makeCraftProject({ steps_completed: 0, max_total_steps: 6, max_daily_steps: 2 });
    const db = new MockDb({
      craft_projects: [{ ...project }],
      craft_milestones: [
        {
          id: 'm-1',
          craft_project_id: project.id,
          user_id: project.user_id,
          milestone_index: 0,
          title: 'Source discovery',
          status: 'in_progress',
        },
      ],
      craft_work_logs: [],
      artifacts: [],
      external_drafts: [],
      untrusted_session_taints: [],
      memory_settings: [{ user_id: project.user_id, memory_location: 'cloud' }],
    });

    const safeToolSpy = vi.fn(async (tool: string) => `Safe output from ${tool}`);
    const outcome = await executeCraftStep(project, {
      db: db as unknown as CraftDbClient,
      trigger: 'cron',
      now: fixedNow,
      resolveApiKey: async () => 'sk-or-test',
      resolveAgentModel: async () => ({ model: 'anthropic/claude-sonnet-4.6', name: 'Luca' }),
      loadQuietHoursFn: async () => ({ isQuiet: false, config: { start: null, end: null, tz: 'UTC' } }),
      executeSafeTool: safeToolSpy,
      callModel: async () => ({
        step_summary: 'Reviewed reference sources and drafted an outline artifact while proposing an external update.',
        tool_requests: [
          { tool: 'web_search', args: { query: 'calm interface typography' } },
          { tool: 'mind_mail_send', args: { to: 'alex@example.com', body: 'Hello' } },
        ],
        proposed_external_actions: [
          {
            provider: 'x_publishing',
            action_kind: 'x_thread',
            title: 'Share synthesis thread',
            summary: 'Optional public summary once reviewed.',
            payload: { tweets: ['Draft note on calm interfaces.'] },
          },
        ],
        artifact: {
          kind: 'markdown',
          title: 'Tonal Study Draft',
          content: '# Tonal Study\n\nNarrow neutral steps separate surfaces cleanly without resting hairlines.',
        },
        milestone_completed: true,
        project_completed: false,
      }),
    });

    expect(outcome.ok).toBe(true);
    // Safe tool ran; blocked external tool NEVER ran
    expect(safeToolSpy).toHaveBeenCalledTimes(1);
    expect(safeToolSpy).toHaveBeenCalledWith('web_search', { query: 'calm interface typography' }, expect.any(Object));
    expect(outcome.toolsUsed).toEqual(['web_search']);
    expect(outcome.blockedExternalTools).toEqual(['mind_mail_send']);

    // Both the blocked tool and proposed_external_actions landed in external_drafts with SHA-256 version_hash
    expect(db.tables.external_drafts).toHaveLength(2);
    for (const draft of db.tables.external_drafts) {
      expect(draft.status).toBe('pending');
      expect(draft.untrusted_origin).toBe(true);
      expect(String(draft.version_hash)).toMatch(/^[0-9a-f]{64}$/);
    }
    // Web search recorded 24h untrusted taint
    expect(db.tables.untrusted_session_taints).toHaveLength(1);
    expect(db.tables.untrusted_session_taints[0].source_kind).toBe('web');

    // Versioned artifact persisted
    expect(db.tables.artifacts).toHaveLength(1);
    expect(db.tables.artifacts[0].version).toBe(1);
    expect(outcome.artifactVersion).toBe(1);
    expect(db.tables.craft_projects[0].steps_completed).toBe(1);
    expect(db.tables.craft_projects[0].daily_steps_used).toBe(1);
    expect(db.tables.craft_projects[0].daily_steps_date).toBe('2026-12-20');
  });

  it('skips all cloud memory reads and writes in Mac Memory Mode (and fails closed on DB errors)', async () => {
    const project = makeCraftProject({ steps_completed: 0, max_total_steps: 4 });
    const db = new MockDb({
      craft_projects: [{ ...project }],
      craft_milestones: [],
      craft_work_logs: [],
      artifacts: [],
      untrusted_session_taints: [],
      memory_settings: [{ user_id: project.user_id, memory_location: 'mac' }],
    });

    const cloudReadSpy = vi.fn(async () => 'SHOULD_NEVER_BE_READ');
    const cloudWriteSpy = vi.fn(async () => {});

    const outcome = await executeCraftStep(project, {
      db: db as unknown as CraftDbClient,
      trigger: 'cron',
      now: fixedNow,
      resolveApiKey: async () => 'sk-or-test',
      resolveAgentModel: async () => ({ model: 'anthropic/claude-sonnet-4.6', name: 'Luca' }),
      loadQuietHoursFn: async () => ({ isQuiet: false, config: { start: null, end: null, tz: 'UTC' } }),
      loadCloudMemoryContext: cloudReadSpy,
      onCloudMemoryWrite: cloudWriteSpy,
      callModel: async () => ({
        step_summary: 'Completed an offline-safe research synthesis step without touching cloud memory.',
        project_completed: false,
      }),
    });

    expect(outcome.ok).toBe(true);
    expect(outcome.cloudMemorySkipped).toBe(true);
    expect(cloudReadSpy).not.toHaveBeenCalled();
    expect(cloudWriteSpy).not.toHaveBeenCalled();
    expect(db.queriedTables).not.toContain('memories');
    expect(db.queriedTables).not.toContain('engrams');
    expect(db.queriedTables).not.toContain('hypomnema_entry');

    // Fail-closed test: if memory_settings query errors, cloud memory MUST still be skipped
    const failDb = new MockDb({
      craft_projects: [{ ...project }],
      craft_milestones: [],
      craft_work_logs: [],
      untrusted_session_taints: [],
    });
    failDb.failTables.add('memory_settings');
    const failOutcome = await executeCraftStep(project, {
      db: failDb as unknown as CraftDbClient,
      trigger: 'cron',
      now: fixedNow,
      resolveApiKey: async () => 'sk-or-test',
      resolveAgentModel: async () => ({ model: 'anthropic/claude-sonnet-4.6', name: 'Luca' }),
      loadQuietHoursFn: async () => ({ isQuiet: false, config: { start: null, end: null, tz: 'UTC' } }),
      loadCloudMemoryContext: cloudReadSpy,
      onCloudMemoryWrite: cloudWriteSpy,
      callModel: async () => ({
        step_summary: 'Completed step under fail-closed memory-location lookup.',
      }),
    });
    expect(failOutcome.cloudMemorySkipped).toBe(true);
    expect(cloudReadSpy).not.toHaveBeenCalled();
    expect(cloudWriteSpy).not.toHaveBeenCalled();
  });

  it('rejects incomplete/truncated autonomous content and defers notifications during quiet hours', async () => {
    const project = makeCraftProject({ notify_on_complete: true });
    const db = new MockDb({
      craft_projects: [{ ...project }],
      craft_milestones: [],
      craft_work_logs: [],
      untrusted_session_taints: [],
      memory_settings: [{ user_id: project.user_id, memory_location: 'cloud' }],
    });

    // Truncated mid-sentence summary rejected by assertCompleteAutonomousContent
    const badOutcome = await executeCraftStep(project, {
      db: db as unknown as CraftDbClient,
      trigger: 'cron',
      now: fixedNow,
      resolveApiKey: async () => 'sk-or-test',
      resolveAgentModel: async () => ({ model: 'anthropic/claude-sonnet-4.6', name: 'Luca' }),
      loadQuietHoursFn: async () => ({ isQuiet: false, config: { start: null, end: null, tz: 'UTC' } }),
      callModel: async () => ({
        step_summary: 'Started drafting the section about monochrome',
      }),
    });
    expect(badOutcome.ok).toBe(false);
    expect(db.tables.craft_projects[0].steps_completed).toBe(0);
    expect(db.tables.craft_projects[0].lease_until).toBeNull();

    // Quiet-hours deferral on completion
    const notifySpy = vi.fn(async () => ({ allowed: true }));
    const quietOutcome = await executeCraftStep(project, {
      db: db as unknown as CraftDbClient,
      trigger: 'cron',
      now: fixedNow,
      resolveApiKey: async () => 'sk-or-test',
      resolveAgentModel: async () => ({ model: 'anthropic/claude-sonnet-4.6', name: 'Luca' }),
      loadQuietHoursFn: async () => ({ isQuiet: true, config: { start: 22, end: 7, tz: 'UTC' } }),
      dispatchNotification: notifySpy,
      callModel: async () => ({
        step_summary: 'Finished the multi-day tonal synthesis and assembled the final deliverable.',
        project_completed: true,
      }),
    });

    expect(quietOutcome.ok).toBe(true);
    expect(quietOutcome.status).toBe('completed');
    expect(quietOutcome.notificationDeferredQuietHours).toBe(true);
    expect(notifySpy).not.toHaveBeenCalled();
    const savedState = db.tables.craft_projects[0].working_state as Record<string, unknown>;
    expect(savedState.pending_notification).toBeTruthy();

    // Scheduling helper sanity
    const nextAt = computeNextCraftWorkAt(project, fixedNow, 2);
    expect(nextAt).toBe('2026-12-21T14:00:00.000Z');
  });

  it('auto-creates a backing thread when missing and chains versioned artifacts across steps', async () => {
    const project = makeCraftProject({ thread_id: null, max_daily_steps: 3, max_total_steps: 6 });
    const db = new MockDb({
      craft_projects: [{ ...project }],
      craft_milestones: [],
      craft_work_logs: [],
      threads: [],
      artifacts: [],
      untrusted_session_taints: [],
      memory_settings: [{ user_id: project.user_id, memory_location: 'cloud' }],
    });

    const step1 = await executeCraftStep(project, {
      db: db as unknown as CraftDbClient,
      trigger: 'manual',
      now: fixedNow,
      resolveApiKey: async () => 'sk-or-test',
      resolveAgentModel: async () => ({ model: 'anthropic/claude-sonnet-4.6', name: 'Luca' }),
      callModel: async () => ({
        step_summary: 'Created the initial version of the tonal architecture study.',
        artifact: {
          kind: 'markdown',
          title: 'Tonal Study',
          content: '# Tonal Study v1\n\nInitial outline of neutral tonal layers and contrast rules.',
        },
      }),
    });

    expect(step1.ok).toBe(true);
    expect(step1.artifactVersion).toBe(1);
    expect(db.tables.threads).toHaveLength(1);
    const updatedProj1 = db.tables.craft_projects[0] as unknown as CraftProjectRow;
    expect(updatedProj1.thread_id).toBe(db.tables.threads[0].id);

    const step2 = await executeCraftStep(updatedProj1, {
      db: db as unknown as CraftDbClient,
      trigger: 'manual',
      now: new Date(fixedNow.getTime() + 60_000),
      resolveApiKey: async () => 'sk-or-test',
      resolveAgentModel: async () => ({ model: 'anthropic/claude-sonnet-4.6', name: 'Luca' }),
      callModel: async () => ({
        step_summary: 'Refined the study into version two with concrete spacing guidance.',
        artifact: {
          kind: 'markdown',
          title: 'Tonal Study',
          content: '# Tonal Study v2\n\nRefined spacing hierarchy and paper-light elevation guidance.',
        },
      }),
    });

    expect(step2.ok).toBe(true);
    expect(step2.artifactVersion).toBe(2);
    expect(db.tables.artifacts).toHaveLength(2);
    expect(db.tables.artifacts[1].version).toBe(2);
    expect(db.tables.artifacts[1].parent_artifact_id).toBe(step1.artifactId);
    expect(db.tables.artifacts[1].thread_id).toBe(db.tables.threads[0].id);
  });
});

/* ──────────────── 2. Recurring Multi-Mind Circles: Privacy & Scoping ──────────────── */

describe('Recurring Multi-Mind Circles — session wrap privacy & room_id peer impression scoping', () => {
  const roomA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const roomB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const owner1 = '11111111-1111-4111-8111-111111111111';
  const owner2 = '22222222-2222-4222-8222-222222222222';

  it('wraps sessions strictly from room-visible turns with ZERO private owner memory reads', async () => {
    const sessionStart = '2026-12-20T10:00:00.000Z';
    const sessionRow: CircleSessionRow = {
      id: 'sess-a-1',
      room_id: roomA,
      session_number: 1,
      title: 'Opening critique',
      agenda: 'Evaluate the typographic hierarchy.',
      status: 'open',
      summary: null,
      open_threads: [],
      decisions: [],
      started_by_user_id: owner1,
      wrapped_by_user_id: null,
      started_at: sessionStart,
      wrapped_at: null,
      created_at: sessionStart,
      updated_at: sessionStart,
    };

    const db = new MockDb({
      circle_profiles: [
        {
          room_id: roomA,
          charter: 'Calm design critique circle.',
          studio_preset: 'critique_table',
          cadence_expr: '0 16 * * THU',
          cadence_enabled: false,
          next_session_at: null,
          current_session_id: 'sess-a-1',
          max_cadence_turns: 4,
          lease_until: null,
        },
      ],
      circle_sessions: [{ ...sessionRow }],
      circle_cast_roles: [
        {
          id: 'role-1',
          room_id: roomA,
          owner_user_id: owner1,
          agent_id: 'luca',
          studio_role: 'Design Critic',
          stance_note: 'Prioritize clarity and restraint.',
          speaking_order: 1,
        },
        {
          id: 'role-2',
          room_id: roomA,
          owner_user_id: owner2,
          agent_id: 'anima',
          studio_role: 'Craft Engineer',
          stance_note: 'Check failure modes and edge cases.',
          speaking_order: 2,
        },
      ],
      group_room_agents: [
        { room_id: roomA, owner_user_id: owner1, agent_id: 'luca', display_name: 'Luca', state: 'active' },
        { room_id: roomA, owner_user_id: owner2, agent_id: 'anima', display_name: 'Anima', state: 'active' },
      ],
      group_room_members: [
        { room_id: roomA, user_id: owner1, state: 'active', display_snapshot: { display_name: 'Riley' } },
        { room_id: roomA, user_id: owner2, state: 'active', display_snapshot: { display_name: 'Jordan' } },
      ],
      group_messages: [
        // Pre-session message (must be excluded)
        {
          id: 'msg-pre',
          room_id: roomA,
          role: 'user',
          sender_user_id: owner1,
          content: 'PRE_SESSION_CONTENT_EXCLUDED',
          state: 'visible',
          created_at: '2026-12-19T08:00:00.000Z',
        },
        // Deleted message (must be excluded)
        {
          id: 'msg-deleted',
          room_id: roomA,
          role: 'user',
          sender_user_id: owner1,
          content: 'DELETED_SECRET_MESSAGE',
          state: 'deleted',
          created_at: '2026-12-20T10:05:00.000Z',
        },
        // Foreign room message (must be excluded)
        {
          id: 'msg-room-b',
          room_id: roomB,
          role: 'user',
          sender_user_id: owner2,
          content: 'FOREIGN_ROOM_B_MESSAGE',
          state: 'visible',
          created_at: '2026-12-20T10:06:00.000Z',
        },
        // Valid visible session turns
        {
          id: 'msg-1',
          room_id: roomA,
          role: 'user',
          sender_user_id: owner1,
          content: 'Let us tighten the sidebar hierarchy and drop resting box borders.',
          state: 'visible',
          created_at: '2026-12-20T10:10:00.000Z',
        },
        {
          id: 'msg-2',
          room_id: roomA,
          role: 'assistant',
          sender_agent_owner_user_id: owner1,
          sender_agent_id: 'luca',
          content: 'Using two narrow tonal steps keeps the hierarchy calm without hairlines.',
          state: 'visible',
          created_at: '2026-12-20T10:12:00.000Z',
        },
      ],
      // Private owner tables that MUST NEVER BE QUERIED during circle wrap
      memories: [{ id: 'priv-1', user_id: owner1, content: 'PRIVATE_OWNER_MEMORY_LEAK' }],
      engrams: [{ id: 'eng-1', user_id: owner1, content: 'PRIVATE_ENGRAM_LEAK' }],
      hypomnema_entry: [{ id: 'hyp-1', user_id: owner1, content: 'PRIVATE_HYPOMNEMA_LEAK' }],
      messages: [{ id: 'dm-1', user_id: owner1, content: 'PRIVATE_1ON1_DM_LEAK' }],
      psychological_profile: [{ user_id: owner1, summary: 'PRIVATE_PSYCH_LEAK' }],
      agent_identity: [{ user_id: owner1, content: 'PRIVATE_SOUL_LEAK' }],
      circle_peer_impressions: [],
    });

    let capturedPrompt = '';
    const wrapped = await wrapCircleSession(
      { roomId: roomA, sessionId: 'sess-a-1', wrappedByUserId: owner1 },
      {
        db: db as unknown as CircleDbClient,
        now: new Date('2026-12-20T11:00:00.000Z'),
        resolveApiKey: async () => 'sk-or-test',
        callWrapModel: async ({ userPrompt }) => {
          capturedPrompt = userPrompt;
          return {
            summary: 'The circle agreed to replace resting borders with subtle tonal elevation across the sidebar.',
            decisions: ['Replace resting hairlines with tonal elevation.'],
            open_threads: ['Verify contrast ratios in paper light mode.'],
            peer_impressions: [
              // Valid room-scoped impression
              {
                observer_owner_user_id: owner1,
                observer_agent_id: 'luca',
                subject_owner_user_id: owner2,
                subject_agent_id: 'anima',
                impression: 'Anima consistently stress-tests surface contrast edge cases.',
              },
              // Invalid self-impression (must be ignored)
              {
                observer_owner_user_id: owner1,
                observer_agent_id: 'luca',
                subject_owner_user_id: owner1,
                subject_agent_id: 'luca',
                impression: 'Self impression should never be stored.',
              },
              // Invalid unseated agent (must be ignored)
              {
                observer_owner_user_id: owner1,
                observer_agent_id: 'luca',
                subject_owner_user_id: owner2,
                subject_agent_id: 'outsider',
                impression: 'Outsider impression should never be stored.',
              },
            ],
          };
        },
      },
    );

    expect(wrapped.visibleTurnCount).toBe(2);
    expect(wrapped.session.status).toBe('wrapped');
    expect(wrapped.session.decisions).toEqual(['Replace resting hairlines with tonal elevation.']);
    expect(db.tables.circle_profiles[0].current_session_id).toBeNull();

    // ZERO private owner tables touched!
    for (const privateTable of [
      'memories',
      'engrams',
      'hypomnema_entry',
      'messages',
      'psychological_profile',
      'agent_identity',
    ]) {
      expect(db.queriedTables, `must not query ${privateTable}`).not.toContain(privateTable);
    }

    // Prompt contained ONLY visible session turns for roomA
    expect(capturedPrompt).toContain('tighten the sidebar hierarchy');
    expect(capturedPrompt).toContain('narrow tonal steps');
    expect(capturedPrompt).not.toContain('PRE_SESSION_CONTENT_EXCLUDED');
    expect(capturedPrompt).not.toContain('DELETED_SECRET_MESSAGE');
    expect(capturedPrompt).not.toContain('FOREIGN_ROOM_B_MESSAGE');
    expect(capturedPrompt).not.toContain('PRIVATE_OWNER_MEMORY_LEAK');

    // Only the valid non-self, active-cast, roomA-scoped peer impression persisted
    expect(db.tables.circle_peer_impressions).toHaveLength(1);
    expect(db.tables.circle_peer_impressions[0].room_id).toBe(roomA);
    expect(db.tables.circle_peer_impressions[0].subject_agent_id).toBe('anima');
  });

  it('respects join-forward visibleSince bounds when a newer member wraps a session', async () => {
    const db = new MockDb({
      circle_profiles: [{ room_id: roomA, charter: 'Critique circle.', current_session_id: 'sess-jf' }],
      circle_sessions: [
        {
          id: 'sess-jf',
          room_id: roomA,
          session_number: 2,
          title: 'Join-forward test',
          agenda: '',
          status: 'open',
          summary: null,
          open_threads: [],
          decisions: [],
          started_at: '2026-12-20T10:00:00.000Z',
        },
      ],
      circle_cast_roles: [],
      group_room_agents: [],
      group_room_members: [
        { room_id: roomA, user_id: owner2, state: 'active', display_snapshot: { display_name: 'Jordan' } },
      ],
      group_messages: [
        {
          id: 'before-join',
          room_id: roomA,
          role: 'user',
          sender_user_id: owner1,
          content: 'BEFORE_MEMBER_JOINED_SECRET',
          state: 'visible',
          created_at: '2026-12-20T10:05:00.000Z',
        },
        {
          id: 'after-join',
          room_id: roomA,
          role: 'user',
          sender_user_id: owner2,
          content: 'AFTER_MEMBER_JOINED_VISIBLE',
          state: 'visible',
          created_at: '2026-12-20T10:20:00.000Z',
        },
      ],
      circle_peer_impressions: [],
    });

    let captured = '';
    const wrapped = await wrapCircleSession(
      {
        roomId: roomA,
        sessionId: 'sess-jf',
        wrappedByUserId: owner2,
        visibleSince: '2026-12-20T10:15:00.000Z',
      },
      {
        db: db as unknown as CircleDbClient,
        now: new Date('2026-12-20T10:30:00.000Z'),
        resolveApiKey: async () => 'sk-or-test',
        callWrapModel: async ({ userPrompt }) => {
          captured = userPrompt;
          return {
            summary: 'Wrapped strictly from turns visible after the member joined the room.',
            decisions: [],
            open_threads: [],
            peer_impressions: [],
          };
        },
      },
    );

    expect(wrapped.visibleTurnCount).toBe(1);
    expect(captured).toContain('AFTER_MEMBER_JOINED_VISIBLE');
    expect(captured).not.toContain('BEFORE_MEMBER_JOINED_SECRET');
  });

  it('strictly scopes circle_peer_impressions, sessions, and pinned artifacts by room_id', async () => {
    const profileA: CircleProfileRow = {
      room_id: roomA,
      charter: 'Room A Editorial Charter.',
      studio_preset: 'editorial_desk',
      cadence_expr: null,
      cadence_enabled: false,
      next_session_at: null,
      current_session_id: null,
      max_cadence_turns: 4,
      lease_until: null,
      created_at: '2026-12-19T00:00:00.000Z',
      updated_at: '2026-12-19T00:00:00.000Z',
    };

    const impRoomA: CirclePeerImpressionRow = {
      id: 'imp-a',
      room_id: roomA,
      observer_owner_user_id: owner1,
      observer_agent_id: 'luca',
      subject_owner_user_id: owner2,
      subject_agent_id: 'anima',
      impression: 'ROOM_A_IMPRESSION: Anima cuts filler quickly in editorial reviews.',
      last_session_id: 'sess-a-1',
      created_at: '2026-12-20T00:00:00.000Z',
      updated_at: '2026-12-20T00:00:00.000Z',
    };

    const impRoomB: CirclePeerImpressionRow = {
      id: 'imp-b',
      room_id: roomB,
      observer_owner_user_id: owner1,
      observer_agent_id: 'luca',
      subject_owner_user_id: owner2,
      subject_agent_id: 'anima',
      impression: 'ROOM_B_SECRET_IMPRESSION: Never leak into Room A.',
      last_session_id: 'sess-b-1',
      created_at: '2026-12-20T00:00:00.000Z',
      updated_at: '2026-12-20T00:00:00.000Z',
    };

    // Direct defense-in-depth check on pure prompt builder even with contaminated rows
    const promptFromMixed = buildCirclePromptBlock({
      roomId: roomA,
      observerOwnerUserId: owner1,
      observerAgentId: 'luca',
      profile: profileA,
      castRole: {
        id: 'r1',
        room_id: roomA,
        owner_user_id: owner1,
        agent_id: 'luca',
        studio_role: 'Managing Editor',
        stance_note: 'Hold narrative clarity.',
        speaking_order: 1,
        created_at: '2026-12-19T00:00:00.000Z',
        updated_at: '2026-12-19T00:00:00.000Z',
      },
      fellowCast: [
        { owner_user_id: owner1, agent_id: 'luca', display_name: 'Luca', studio_role: 'Managing Editor' },
        { owner_user_id: owner2, agent_id: 'anima', display_name: 'Anima', studio_role: 'Line Editor' },
      ],
      recentWrappedSessions: [],
      peerImpressions: [impRoomA, impRoomB],
      pinnedArtifacts: [],
    });

    expect(promptFromMixed).toContain('Room A Editorial Charter.');
    expect(promptFromMixed).toContain('Managing Editor');
    expect(promptFromMixed).toContain('ROOM_A_IMPRESSION');
    expect(promptFromMixed).not.toContain('ROOM_B_SECRET_IMPRESSION');

    // End-to-end DB query check via loadCirclePromptBlock
    const db = new MockDb({
      circle_profiles: [{ ...profileA }],
      circle_cast_roles: [
        {
          id: 'r1',
          room_id: roomA,
          owner_user_id: owner1,
          agent_id: 'luca',
          studio_role: 'Managing Editor',
          stance_note: 'Hold narrative clarity.',
          speaking_order: 1,
        },
      ],
      group_room_agents: [
        { room_id: roomA, owner_user_id: owner1, agent_id: 'luca', display_name: 'Luca', state: 'active' },
        { room_id: roomA, owner_user_id: owner2, agent_id: 'anima', display_name: 'Anima', state: 'active' },
      ],
      circle_sessions: [
        {
          id: 'sa-1',
          room_id: roomA,
          session_number: 1,
          title: 'Draft 1',
          agenda: '',
          status: 'wrapped',
          summary: 'ROOM_A_SESSION_SUMMARY.',
          decisions: [],
          open_threads: [],
        },
        {
          id: 'sb-1',
          room_id: roomB,
          session_number: 1,
          title: 'Other room',
          agenda: '',
          status: 'wrapped',
          summary: 'ROOM_B_SESSION_SUMMARY_LEAK.',
          decisions: [],
          open_threads: [],
        },
      ],
      circle_peer_impressions: [{ ...impRoomA }, { ...impRoomB }],
      circle_pinned_artifacts: [],
    });

    const loadedA = await loadCirclePromptBlock(db as unknown as CircleDbClient, roomA, owner1, 'luca');
    expect(loadedA).toContain('ROOM_A_IMPRESSION');
    expect(loadedA).toContain('ROOM_A_SESSION_SUMMARY');
    expect(loadedA).not.toContain('ROOM_B_SECRET_IMPRESSION');
    expect(loadedA).not.toContain('ROOM_B_SESSION_SUMMARY_LEAK');

    // Non-circle room returns empty string cleanly
    const loadedPlain = await loadCirclePromptBlock(
      db as unknown as CircleDbClient,
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      owner1,
      'luca',
    );
    expect(loadedPlain).toBe('');
  });

  it('opens due cadence sessions with BYOK gating, turn bounds, and open-thread carry-forward', async () => {
    const profile: CircleProfileRow = {
      room_id: roomA,
      charter: 'Weekly research salon.',
      studio_preset: 'research_salon',
      cadence_expr: '0 17 * * WED',
      cadence_enabled: true,
      next_session_at: '2026-12-20T15:00:00.000Z',
      current_session_id: null,
      max_cadence_turns: 99, // Must be clamped to 8
      lease_until: '2026-12-20T15:15:00.000Z',
      created_at: '2026-12-10T00:00:00.000Z',
      updated_at: '2026-12-19T00:00:00.000Z',
    };

    const db = new MockDb({
      group_rooms: [{ id: roomA, owner_user_id: owner1, title: 'Physics Salon', state: 'active' }],
      circle_profiles: [{ ...profile }],
      circle_sessions: [
        {
          id: 'prev-sess',
          room_id: roomA,
          session_number: 2,
          title: 'Session 2',
          agenda: 'Initial test',
          status: 'wrapped',
          summary: 'Compared two competing models.',
          open_threads: ['Test boundary stability under noise'],
          decisions: [],
        },
      ],
    });

    const systemMsgs: string[] = [];
    const notifications: Array<{ title: string; summary: string }> = [];

    // Keyless owner skips cleanly
    const skipped = await openScheduledCircleSession(profile, {
      db: db as unknown as CircleDbClient,
      now: new Date('2026-12-20T16:00:00.000Z'),
      hasOwnerByokKey: async () => false,
      insertSystemMessage: async (_r, content) => { systemMsgs.push(content); },
      notifyRoom: async (_r, _o, entry) => { notifications.push(entry); },
    });
    expect(skipped.opened).toBe(false);
    expect(skipped.reason).toBe('missing_api_key');
    expect(systemMsgs).toHaveLength(0);
    expect(notifications).toHaveLength(0);

    // Keyed owner opens Session #3 carrying open threads forward with clamped max_cadence_turns
    const opened = await openScheduledCircleSession(profile, {
      db: db as unknown as CircleDbClient,
      now: new Date('2026-12-20T16:00:00.000Z'),
      hasOwnerByokKey: async () => true,
      insertSystemMessage: async (_r, content) => { systemMsgs.push(content); },
      notifyRoom: async (_r, _o, entry) => { notifications.push(entry); },
    });

    expect(opened.opened).toBe(true);
    expect(opened.sessionNumber).toBe(3);
    expect(opened.maxCadenceTurns).toBe(8);
    expect(systemMsgs[0]).toContain('Test boundary stability under noise');
    expect(notifications).toHaveLength(1);
    expect(notifications[0].title).toContain('Physics Salon');

    // Pure helpers sanity
    expect(clampCadenceTurns(0)).toBe(1);
    expect(clampCadenceTurns(20)).toBe(8);
    const nextWed = computeNextCircleSessionAt('0 17 * * WED', new Date('2026-12-20T16:00:00.000Z'));
    expect(nextWed.getUTCDay()).toBe(3);
    expect(nextWed.getUTCHours()).toBe(17);

    const filtered = filterRoomVisibleMessagesForWrap(
      [
        { id: '1', room_id: roomA, role: 'system', content: 'sys', state: 'visible', created_at: '2026-12-20T12:00:00Z' },
        { id: '2', room_id: roomA, role: 'user', content: 'hi', state: 'visible', created_at: '2026-12-20T12:01:00Z' },
      ] as CircleRoomMessageLite[],
      roomA,
      '2026-12-20T11:00:00Z',
    );
    expect(filtered.map((m) => m.id)).toEqual(['2']);
  });
});

/* ──────────────── 3. Static Architecture, Registry & UI Verification ──────────────── */

describe('Team C integration contracts, migrations, and lazy frontend surfaces', () => {
  it('ships additive migrations with FOR UPDATE SKIP LOCKED and same-file SECURITY DEFINER revokes', () => {
    const craftSql = readRepoFile('supabase/migrations/20261221040000_background_craft.sql');
    expect(craftSql).toContain('CREATE TABLE IF NOT EXISTS public.craft_projects');
    expect(craftSql).toContain('CREATE TABLE IF NOT EXISTS public.craft_milestones');
    expect(craftSql).toContain('CREATE TABLE IF NOT EXISTS public.craft_work_logs');
    expect(craftSql).toContain('FOR UPDATE SKIP LOCKED');
    expect(craftSql).toContain('SET search_path = public, pg_temp');
    expect(craftSql).toContain('REVOKE EXECUTE ON FUNCTION public.claim_due_craft_projects(integer) FROM PUBLIC, anon, authenticated;');
    expect(craftSql).not.toMatch(/ALTER TABLE\s+public\.(threads|messages|projects|artifacts|group_rooms)\b/i);

    const circleSql = readRepoFile('supabase/migrations/20261221050000_multi_mind_circles.sql');
    expect(circleSql).toContain('CREATE TABLE IF NOT EXISTS public.circle_profiles');
    expect(circleSql).toContain('CREATE TABLE IF NOT EXISTS public.circle_cast_roles');
    expect(circleSql).toContain('CREATE TABLE IF NOT EXISTS public.circle_sessions');
    expect(circleSql).toContain('CREATE TABLE IF NOT EXISTS public.circle_peer_impressions');
    expect(circleSql).toContain('CREATE TABLE IF NOT EXISTS public.circle_pinned_artifacts');
    expect(circleSql).toContain('FOR UPDATE OF cp SKIP LOCKED');
    expect(circleSql).toContain('REVOKE EXECUTE ON FUNCTION public.claim_due_circle_cadences(integer) FROM PUBLIC, anon, authenticated;');
    expect(circleSql).not.toMatch(/ALTER TABLE\s+public\.(threads|messages|projects|artifacts|group_rooms)\b/i);
  });

  it('hooks group-agent-request, retires dead entity_task_queue queries, and registers lazy UI tabs', () => {
    const groupReq = readRepoFile('supabase/functions/group-agent-request/index.ts');
    expect(groupReq).toContain('loadCirclePromptBlock');

    const heartbeat = readRepoFile('supabase/functions/anima-heartbeat/index.ts');
    const pulse = readRepoFile('supabase/functions/luca-pulse/index.ts');
    expect(heartbeat).not.toContain('.from("entity_task_queue")');
    expect(pulse).not.toContain('.from("entity_task_queue")');

    const craftTick = readRepoFile('supabase/functions/craft-tick/index.ts');
    expect(craftTick).toContain('trackCronJob("craft-tick"');
    expect(craftTick).toContain('claim_due_craft_projects');

    const cadenceTick = readRepoFile('supabase/functions/circle-cadence-tick/index.ts');
    expect(cadenceTick).toContain('trackCronJob("circle-cadence-tick"');
    expect(cadenceTick).toContain('claim_due_circle_cadences');

    expect(FEATURE_PROFILE_SCHEDULE_TABS.some((t) => t.id === 'craft' && t.label === 'Craft')).toBe(true);
    expect(FEATURE_AGENT_ROOM_TABS.some((t) => t.id === 'craft' && t.label === 'Craft')).toBe(true);
  });

  it('renders CraftWorkshopPanel (preview mode) and CirclePresetPicker cleanly', async () => {
    render(createElement(CraftWorkshopPanel, { agentId: 'luca', agentName: 'Luca', isPreview: true }));
    expect(screen.getByTestId('craft-workshop-panel')).toBeInTheDocument();
    expect(screen.getByText('Field study on calm personal interfaces')).toBeInTheDocument();

    const onCreateCircle = vi.fn(async () => {});
    render(createElement(CirclePresetPicker, { onCreateCircle }));
    expect(screen.getByText('Creative Studio')).toBeInTheDocument();
    expect(screen.getByText('Editorial Desk')).toBeInTheDocument();
    expect(screen.getByText('Research Salon')).toBeInTheDocument();
    expect(screen.getByText('Critique Table')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Research Salon/i }));
    fireEvent.change(screen.getByLabelText('Creative circle title'), {
      target: { value: 'Friday Physics Salon' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create circle/i }));

    await waitFor(() => {
      expect(onCreateCircle).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'research_salon' }),
        'Friday Physics Salon',
      );
    });
  });
});

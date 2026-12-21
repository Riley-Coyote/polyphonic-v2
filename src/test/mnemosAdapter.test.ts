import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: mocks.from,
  },
}));
import {
  ASK_ORDER,
  DAY_BLOOM,
  DAY_EXPOSURE,
  DAY_GRADE,
  DAY_TRIM,
  HALF_LIFE_H,
  LET_GO_AFTER_MS,
  MEMORY_PAGE_SIZE,
  RELATION,
  STRIP_DAYS,
  adaptCloudNotebook,
  adaptMacNotebook,
  angleOf,
  answerFeed,
  arcPath,
  arcsOf,
  arrange,
  asksByKind,
  beliefSticks,
  beliefsRange,
  buildSampleNotebookBundle,
  cellOfMemory,
  dayFilterCss,
  dayKey,
  dialSentence,
  drawingWords,
  filtersFor,
  formatRoomCount,
  heatOf,
  herbariumOf,
  keepSame,
  latestHandoff,
  lifeOf,
  lifeWords,
  lightOf,
  logDays,
  madeLately,
  memoryNumbers,
  monthMarks,
  nameRegions,
  normalizeRelation,
  nothingToDraw,
  paginateMemories,
  paperOf,
  placeClock,
  relationLabel,
  sameReading,
  scheduleOf,
  serializeMindPayload,
  signedBy,
  soonest,
  ticks,
  titleOf,
  visibleFiltersFor,
  waitingNotes,
  warmthOf,
} from '@/lib/mnemos';
import {
  CONNECTION_PAGE_SIZE,
  ENGRAM_MAX_ROWS,
  ENGRAM_PAGE_SIZE,
  isReadableEngram,
  useMemoryStore,
} from '@/stores/memoryStore';
import { searchMindMemories } from '@/lib/mnemos/mindSearch';
import { burstFromTraceRow, useLiveMindStore } from '@/stores/liveMindStore';
import { buildDustGeometry } from '@/components/shell/mindDustEngine';
import { computeLensGrainCount } from '@/components/shell/mindLensEngine';
import { extractThreadCreations } from '@/lib/threadCreations';
import { useCompanionShelfStore } from '@/stores/companionShelfStore';

describe('mnemosAdapter & pure engines (Wave 3A)', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.from.mockReset();
    useMemoryStore.setState({
      engrams: [],
      connections: [],
      beliefs: [],
      memories: [],
      loadErrors: {},
      loadedKey: null,
      loadedAt: 0,
    });
  });

  describe('dormant engram retention & state filtering', () => {
    it('retains dormant engrams, normalizes consolidating to active, and excludes archived/hidden/rejected', () => {
      const bundle = adaptCloudNotebook({
        identity: { agentId: 'luca', name: 'Luca', model: 'claude-opus-5-5', person: 'Riley' },
        engrams: [
          {
            id: 'e-active',
            content: 'Active memory',
            engram_type: 'episodic',
            strength: 0.8,
            stability: 0.7,
            accessibility: 0.9,
            access_count: 4,
            state: 'active',
            created_at: '2026-12-01T10:00:00.000Z',
          },
          {
            id: 'e-consolidating',
            content: 'Consolidating memory stays readable',
            engram_type: 'semantic',
            strength: 0.6,
            stability: 0.5,
            accessibility: 0.5,
            state: 'consolidating',
            created_at: '2026-12-02T10:00:00.000Z',
          },
          {
            id: 'e-dormant',
            content: 'Gone quiet hollow shell specimen',
            engram_type: 'episodic',
            strength: 0.4,
            stability: 0.3,
            accessibility: 0.02,
            state: 'dormant',
            created_at: '2026-09-15T10:00:00.000Z',
          },
          {
            id: 'e-archived',
            content: 'Let go memory',
            state: 'archived',
            created_at: '2026-08-01T10:00:00.000Z',
          },
          {
            id: 'e-hidden',
            content: 'Hidden row',
            state: 'active',
            content_hidden_at: '2026-12-03T00:00:00.000Z',
            created_at: '2026-12-02T12:00:00.000Z',
          },
          {
            id: 'e-rejected',
            content: 'Rejected row',
            state: 'active',
            content_integrity_status: 'rejected',
            created_at: '2026-12-02T13:00:00.000Z',
          },
        ],
      });

      const byId = new Map(bundle.memories.memories.map((m) => [m.id, m]));
      expect([...byId.keys()]).toEqual(['e-active', 'e-consolidating', 'e-dormant']);
      expect(byId.get('e-dormant')?.state).toBe('dormant');
      expect(byId.get('e-consolidating')?.state).toBe('active');
      expect(bundle.life.memory.states).toEqual({ active: 2, dormant: 1, archived: 1 });
      expect(bundle.life.memory.count).toBe(3);
    });

    it('memoryStore.loadEngrams paginates past 500 rows with .range(), keeps dormant, and drops archived/hidden/rejected', async () => {
      const makeRow = (i: number, state = 'active', extra: Record<string, unknown> = {}) => ({
        id: `row-${i}`,
        user_id: 'u1',
        agent_id: 'luca',
        content: `Memory #${i}`,
        engram_type: 'episodic',
        strength: 0.7,
        stability: 0.6,
        accessibility: state === 'dormant' ? 0.02 : 0.8,
        state,
        created_at: '2026-12-01T00:00:00.000Z',
        ...extra,
      });

      const page1 = Array.from({ length: ENGRAM_PAGE_SIZE }, (_, i) =>
        makeRow(i, i === 5 ? 'dormant' : i === 6 ? 'consolidating' : i === 7 ? 'archived' : 'active'),
      );
      const page2 = [
        makeRow(500, 'dormant'),
        makeRow(501, 'active', { content_hidden_at: '2026-12-02T00:00:00.000Z' }),
        makeRow(502, 'active', { content_integrity_status: 'rejected' }),
        makeRow(503, 'active'),
      ];

      const rangeCalls: Array<[number, number]> = [];
      mocks.from.mockImplementation(() => {
        const builder = {
          select: () => builder,
          eq: () => builder,
          order: () => builder,
          range: async (from: number, to: number) => {
            rangeCalls.push([from, to]);
            if (from === 0) return { data: page1, error: null };
            if (from === ENGRAM_PAGE_SIZE) return { data: page2, error: null };
            return { data: [], error: null };
          },
        };
        return builder;
      });

      await useMemoryStore.getState().loadEngrams('u1', 'luca');

      expect(mocks.from).toHaveBeenCalledWith('engrams');
      expect(rangeCalls).toEqual([
        [0, 499],
        [500, 999],
      ]);
      const loaded = useMemoryStore.getState().engrams;
      // 500 + 4 raw rows minus 1 archived, 1 hidden, 1 rejected = 501
      expect(loaded).toHaveLength(501);
      expect(loaded.find((e) => e.id === 'row-5')?.state).toBe('dormant');
      expect(loaded.find((e) => e.id === 'row-6')?.state).toBe('consolidating');
      expect(loaded.find((e) => e.id === 'row-500')?.state).toBe('dormant');
      expect(loaded.find((e) => e.id === 'row-7')).toBeUndefined();
      expect(loaded.find((e) => e.id === 'row-501')).toBeUndefined();
      expect(loaded.find((e) => e.id === 'row-502')).toBeUndefined();
      expect(ENGRAM_MAX_ROWS).toBe(5000);
      expect(isReadableEngram({ state: 'dormant', content_hidden_at: null, content_integrity_status: 'valid' })).toBe(true);
      expect(isReadableEngram({ state: 'archived', content_hidden_at: null, content_integrity_status: 'valid' })).toBe(false);
    });
  });

  describe('lesson flag detection & tie relation normalization', () => {
    it('flags procedural engrams and targets of distilled_into connections as lessons', () => {
      const bundle = adaptCloudNotebook({
        engrams: [
          { id: 'exp-1', content: 'Raw session note', engram_type: 'episodic', state: 'active' },
          { id: 'les-proc', content: 'Run tests on default scope', engram_type: 'procedural', state: 'active' },
          { id: 'les-distilled', content: 'Space beats hairlines', engram_type: 'semantic', state: 'active' },
        ],
        connections: [
          {
            source_id: 'exp-1',
            target_id: 'les-distilled',
            connection_type: 'distilled',
            weight: 0.9,
            created_at: '2026-11-10T00:00:00.000Z',
            formed_by: 'consolidation',
          },
        ],
      });

      const byId = new Map(bundle.memories.memories.map((m) => [m.id, m]));
      expect(byId.get('exp-1')?.lesson).toBe(false);
      expect(byId.get('les-proc')?.lesson).toBe(true);
      expect(byId.get('les-distilled')?.lesson).toBe(true);
      expect(byId.get('exp-1')?.ties?.[0]).toEqual([
        'les-distilled',
        'distilled_into',
        0.9,
        '2026-11-10T00:00:00.000Z',
        'consolidation',
        1,
      ]);
      expect(byId.get('les-distilled')?.ties?.[0]?.[5]).toBe(0);
    });

    it('normalizes connection types to the 4 canonical relations and humanizes unknown labels', () => {
      expect(normalizeRelation('co_activated')).toBe('co_activated');
      expect(normalizeRelation('associated')).toBe('co_activated');
      expect(normalizeRelation('distilled_into')).toBe('distilled_into');
      expect(normalizeRelation('generalizes')).toBe('distilled_into');
      expect(normalizeRelation('reinforces')).toBe('supports');
      expect(normalizeRelation('conflicts_with')).toBe('contradicts');
      expect(normalizeRelation('unexpected_custom_edge')).toBe('co_activated');

      expect(relationLabel('supports')).toBe(RELATION.supports);
      expect(relationLabel('reinforces')).toBe(RELATION.supports);
      expect(relationLabel('conflicts_with')).toBe(RELATION.contradicts);
      expect(relationLabel('distilled')).toBe(RELATION.distilled_into);
      expect(relationLabel('custom_bridge_type')).toBe('custom bridge type');
    });

    it('marks standing tags, asked softening proposals, beliefs, questions, journal, handoffs, and hours', () => {
      const bundle = adaptCloudNotebook({
        identity: { name: 'Luca', model: 'claude-opus-5-5', person: 'Riley' },
        engrams: [
          {
            id: 'm1',
            content: 'Always verify writes.',
            tags: ['standing'],
            state: 'active',
            source_context: { author: 'person', impact: 'Kept continuity honest.' },
          },
          { id: 'm2', content: 'Old endpoint URL.', state: 'active' },
        ],
        mnemos_softening_proposals: [
          {
            id: 'sp1',
            engram_id: 'm2',
            original_content: 'Old endpoint URL.',
            proposed_content: 'Updated endpoint URL.',
            reason: 'Is this still accurate',
            status: 'pending',
            created_at: '2026-12-07T00:00:00.000Z',
          },
          {
            id: 'sp2',
            engram_id: 'm1',
            original_content: 'Verify writes.',
            proposed_content: 'Always verify writes.',
            reason: 'What lesson stayed',
            status: 'applied',
            applied_at: '2026-12-06T00:00:00.000Z',
          },
        ],
        beliefs: [
          {
            id: 'b1',
            content: 'Active belief',
            confidence: 0.85,
            supporting_engram_ids: ['m1'],
            revision_history: [{ timestamp: '2026-12-01T00:00:00.000Z', old_confidence: 0.7, new_confidence: 0.85 }],
          },
          {
            id: 'b2',
            content: 'Superseded belief',
            confidence: 0.4,
            superseded_by: 'b1',
          },
        ],
        curiosity_questions: [
          { id: 'cq1', question: 'What changed after shipping', status: 'open', created_at: '2026-12-07T02:00:00.000Z' },
        ],
        mnemos_belief_review_queue: [
          { id: 'br1', content: 'Active belief', held_reason: 'Monthly check', created_at: '2026-12-07T03:00:00.000Z' },
        ],
        hypomnema_entry: [
          { id: 'h1', content: 'Pick up visual verification next.', active: true, foundational: false, tags: ['handoff'], created_at: '2026-12-07T05:00:00.000Z' },
        ],
        journal_entries: [
          { id: 'j1', content: 'Quiet morning reflection.', trigger_type: 'dream', mood: 'calm', created_at: '2026-12-07T03:30:00.000Z' },
        ],
        entity_activity_log: [
          { id: 'a1', activity_type: 'dream_cycle', title: 'Overnight dream', summary: 'Reviewed 2 notes', created_at: '2026-12-07T03:30:00.000Z' },
        ],
        memories: [
          { id: 'leg1', content: 'Pinned user fact', memory_type: 'fact', is_pinned: true, created_at: '2026-11-01T00:00:00.000Z' },
        ],
      });

      expect(bundle.memories.memories.find((m) => m.id === 'm1')?.standing).toBe(true);
      expect(bundle.memories.memories.find((m) => m.id === 'm1')?.author).toBe('person');
      expect(bundle.memories.memories.find((m) => m.id === 'm2')?.asked).toBe(true);
      expect(bundle.life.beliefs).toHaveLength(1);
      expect(bundle.life.beliefs[0].revisions).toBe(1);
      expect(bundle.life.questions.open).toBe(3);
      expect(bundle.life.questions.answered).toHaveLength(1);
      expect(bundle.life.journal[0].written).toBe('between_sessions');
      expect(bundle.life.handoffs).toHaveLength(1);
      expect(bundle.life.hours[0].kind).toBe('dream');
      expect(bundle.life.shared.status).toBe('elsewhere');
      expect(bundle.legacyMemories[0].standing).toBe(true);
    });

    it('adapts native Mac export.py payloads including additive agentName, guarded, and quietHours.via', () => {
      const mac = adaptMacNotebook({
        life: {
          made: '2026-12-08T12:00:00.000Z',
          missing: false,
          identity: {
            agentId: 'antigravity',
            agentName: 'Antigravity',
            name: 'Opus 5.5',
            model: 'claude-opus-5-5',
            person: 'Riley',
            personId: 'riley',
            project: 'mnemos',
            store: '~/.mnemos/antigravity.db',
          },
          hours: [
            {
              id: 'h1',
              kind: 'dream',
              start: '2026-12-08T03:00:00.000Z',
              end: '2026-12-08T03:20:00.000Z',
              guarded: true,
              trail: { woke: ['a'], waiting: [], reached: ['b'] },
            },
          ],
          quietHours: {
            where: 'here',
            via: 'launchd',
            cant: null,
            hours: {
              mine: { on: false, at: '19:00', minutes: 60, online: false },
              ours: { on: true, at: '08:00', minutes: 30, online: true },
              dream: { on: true, at: '03:00', minutes: 20, online: true },
            },
          },
          memory: { states: { active: 1, dormant: 1, archived: 0 }, version: 'abc123def456' },
        },
        memories: {
          version: 'abc123def456',
          memories: [
            { id: 'a', born: '2026-12-01T00:00:00.000Z', content: 'Exp', state: 'dormant', author: 'agent', acc: 0.02, ties: [['b', 'distilled_into', 0.9, null, 'hour', 1]] },
            { id: 'b', born: '2026-12-02T00:00:00.000Z', content: 'Lesson', state: 'active', author: 'agent', acc: 0.9, ties: [['a', 'distilled_into', 0.9, null, 'hour', 0]] },
          ],
          recalled: [['b', '2026-12-08T03:10:00.000Z']],
        },
      });

      expect(mac.source).toBe('mac');
      expect(mac.life.identity.agentName).toBe('Antigravity');
      expect(mac.life.hours[0].guarded).toBe(true);
      expect(mac.life.quietHours?.via).toBe('launchd');
      // Dream quiet hours can never go online.
      if (mac.life.quietHours?.where === 'here') {
        expect(mac.life.quietHours.hours?.dream.online).toBe(false);
      }
      expect(mac.memories.memories.find((m) => m.id === 'b')?.lesson).toBe(true);
      expect(mac.memories.recalledLog).toEqual([['b', '2026-12-08T03:10:00.000Z']]);
    });
  });

  describe('warmthOf half-life labels, signedBy, titleOf, and zero-count hiding', () => {
    it('computes 6-hour half-life warmth labels accurately', () => {
      expect(HALF_LIFE_H).toBe(6);
      const now = Date.parse('2026-12-08T12:00:00.000Z');
      const minsAgo = (m: number) => ({ end: new Date(now - m * 60_000).toISOString() });
      const hrsAgo = (h: number) => ({ end: new Date(now - h * 3_600_000).toISOString() });

      expect(warmthOf(null, now)).toEqual({ k: 0, label: 'Cold', word: 'Cold' });
      expect(warmthOf(minsAgo(10), now).label).toBe('White-hot'); // k ≈ 0.981
      expect(warmthOf(hrsAgo(6), now).k).toBeCloseTo(0.5, 6);
      expect(warmthOf(hrsAgo(6), now).label).toBe('Still warm');
      expect(warmthOf(hrsAgo(12), now).k).toBeCloseTo(0.25, 6);
      expect(warmthOf(hrsAgo(12), now).label).toBe('Embers');
      expect(warmthOf(hrsAgo(24), now).label).toBe('Cold'); // k = 0.0625 < 0.1
    });

    it('splits mind-authored text cleanly for Newsreader .t-own titles', () => {
      const s1 = titleOf('First sentence ends here. Body carries on smoothly.');
      expect(s1).toEqual({
        title: 'First sentence ends here.',
        body: 'Body carries on smoothly.',
      });

      const shortLine = titleOf('Short opening line without punctuation\nSecond paragraph starts here.');
      expect(shortLine).toEqual({
        title: 'Short opening line without punctuation',
        body: 'Second paragraph starts here.',
      });

      const clauseText =
        'When we checked the rendered daylight plate across dense clusters, we caught a warm tint that none of the numeric thresholds had flagged at all';
      const sClause = titleOf(clauseText);
      expect(sClause.title).toBe('When we checked the rendered daylight plate across dense clusters,');
      expect(sClause.body.startsWith('we caught a warm tint')).toBe(true);

      // Single giant token > 120 chars must stay intact instead of slicing off the last character.
      const giantWord = 'a'.repeat(135);
      expect(titleOf(giantWord)).toEqual({ title: giantWord, body: '' });
    });

    it('formats third-person authorship signatures accurately', () => {
      const who = { name: 'Luca', model: 'claude-opus-5-5', person: 'Riley' };
      expect(signedBy({ author: 'person', model: '' }, who)).toBe('in Riley’s words');
      expect(signedBy({ author: 'person', model: '' }, { name: 'Luca' })).toBe('in your words');
      expect(signedBy({ author: 'agent', model: 'anthropic/claude-opus-5-5-20261001' }, who)).toBe('signed Luca');
      expect(signedBy({ author: 'agent', model: 'claude-sonnet-4-5' }, who)).toBe('written by Sonnet 4.5, a colleague');
      expect(signedBy({ author: 'agent', model: '' }, who)).toBe('written by Luca before memories were signed');
      expect(signedBy({ author: 'agent', model: undefined }, who)).toBe('written by Luca');
    });

    it('hides zero, negative, NaN, and unknown room counts (WP-87a D7)', () => {
      expect(formatRoomCount(0)).toBeUndefined();
      expect(formatRoomCount(-3)).toBeUndefined();
      expect(formatRoomCount(null)).toBeUndefined();
      expect(formatRoomCount(undefined)).toBeUndefined();
      expect(formatRoomCount(Number.NaN)).toBeUndefined();
      expect(formatRoomCount(1)).toBe('1');
      expect(formatRoomCount(2804)).toBe('2,804');
    });
  });

  describe('boardFacts 6-month daily barcode bins & glance projections', () => {
    it('builds exactly 182 daily bins ending on now and orders asks/beliefs/notes/handoffs', () => {
      const now = new Date(2026, 11, 8, 12, 0, 0);
      const sample = buildSampleNotebookBundle('Luca', now);
      const nums = memoryNumbers(sample.life, sample.memories.memories, now);

      expect(nums.strip).toHaveLength(STRIP_DAYS);
      expect(STRIP_DAYS).toBe(182);
      expect(nums.strip[nums.strip.length - 1].key).toBe(dayKey(now));
      expect(nums.strip[0].date.getTime()).toBeLessThan(nums.strip[181].date.getTime());
      const totalInStrip = nums.strip.reduce((sum, d) => sum + d.count, 0);
      expect(totalInStrip).toBe(sample.memories.memories.length);
      expect(monthMarks(nums.strip).length).toBeGreaterThanOrEqual(5);

      const sticks = beliefSticks(sample.life.beliefs);
      expect(sticks[0].confidence).toBeGreaterThanOrEqual(sticks[1].confidence);
      expect(beliefsRange(sample.life.beliefs)).toContain('4, held at');

      const asks = asksByKind(sample.life.questions);
      expect(asks.map((a) => a.kind)).toEqual(
        [...asks.map((a) => a.kind)].sort((a, b) => (ASK_ORDER[a] ?? 9) - (ASK_ORDER[b] ?? 9)),
      );
      expect(waitingNotes(sample.life.notes)).toHaveLength(1);
      expect(latestHandoff(sample.life.handoffs)?.id).toBe('ho-1');
      expect(madeLately(sample.life)).toEqual([]);
      expect(logDays(sample.life, sample.memories.memories).length).toBeGreaterThan(0);
    });
  });

  describe('placeClock & sameReading / keepSame referential identity (WP-85)', () => {
    it('preserves memory item and array identity across unchanged reads and flags recall changes', () => {
      const sample = buildSampleNotebookBundle('Luca');
      const before = sample.memories;
      const cloned = {
        ...before,
        memories: before.memories.map((m) => ({
          ...m,
          ties: m.ties?.map((t) => [...t] as typeof t),
        })),
        recalledLog: before.recalledLog.map((r) => [...r] as typeof r),
      };

      const stabilized = keepSame(before, cloned);
      expect(stabilized.memories).toBe(before.memories);
      expect(sameReading(before, stabilized)).toBe(true);

      // Mutating one recall entry changes sameReading even when memories array is identical.
      const withNewRecall = {
        ...stabilized,
        recalledLog: [...stabilized.recalledLog, ['mem-exp-1', '2026-12-08T14:05:00.000Z'] as [string, string]],
      };
      expect(sameReading(before, withNewRecall)).toBe(false);

      // Mutating one memory swaps only that memory object and preserves siblings.
      const edited = {
        ...cloned,
        memories: cloned.memories.map((m, i) => (i === 0 ? { ...m, recalls: (m.recalls ?? 0) + 1 } : m)),
      };
      const partial = keepSame(before, edited);
      expect(partial.memories).not.toBe(before.memories);
      expect(partial.memories[0]).not.toBe(before.memories[0]);
      expect(partial.memories[1]).toBe(before.memories[1]);
      expect(sameReading(before, partial)).toBe(false);
    });

    it('keeps holding alive inside the 2-min hidden window and releases after 120s', () => {
      let visible = true;
      let now = 1_000;
      let queued: (() => void) | null = null;
      const clock = placeClock({
        visible: () => visible,
        now: () => now,
        later: (fn) => {
          queued = fn;
          return 1;
        },
        cancel: () => {
          queued = null;
        },
      });

      const initialHold = clock.snapshot().hold;
      expect(initialHold).toBe(1);

      // Hide and return after 60s (< 120s): same holding kept.
      visible = false;
      clock.look();
      now += 60_000;
      visible = true;
      clock.look();
      expect(clock.snapshot()).toEqual({ visible: true, hold: initialHold });

      // Hide and stay hidden past 120s (even if timer fired): holding released, next show gets hold=2.
      visible = false;
      clock.look();
      now += LET_GO_AFTER_MS;
      queued?.();
      expect(clock.snapshot()).toEqual({ visible: false, hold: null });

      visible = true;
      clock.look();
      expect(clock.snapshot()).toEqual({ visible: true, hold: 2 });
      clock.stop();
    });
  });

  describe('mindInk (WP-87a daylight print) & memoryStore caching/pagination', () => {
    it('exports canonical DAY_GRADE, DAY_EXPOSURE, DAY_BLOOM, DAY_TRIM and pure lightOf lighting', () => {
      expect(DAY_GRADE).toEqual([1.131, 1.015, 0.792]);
      expect(DAY_EXPOSURE).toBe(6);
      expect(DAY_BLOOM).toBe(0.35);
      expect(DAY_TRIM).toBe(0.4);
      expect(dayFilterCss()).toBe('invert(1) hue-rotate(180deg) saturate(0.4)');

      const day = lightOf({
        card: [0.96, 0.96, 0.96],
        text: [0.04, 0.04, 0.04],
        blue: [0.16, 0.38, 0.77],
        second: [0.35, 0.35, 0.35],
      });
      expect(day.invert).toBe(true);
      expect(day.grade).toEqual(DAY_GRADE);
      expect(day.exposure).toBe(6);
      expect(day.bloom).toBe(0.35);
      expect(day.trim).toBe(0.4);

      const night = lightOf({
        card: [0.02, 0.02, 0.03],
        text: [0.93, 0.93, 0.93],
        blue: [0.43, 0.58, 0.79],
        second: [0.64, 0.64, 0.64],
      });
      expect(night.invert).toBe(false);
      expect(night.grade).toEqual([1, 1, 1]);
      expect(night.exposure).toBe(1);
      expect(night.bloom).toBe(1);
      expect(night.trim).toBe(1);
    });

    it('paginates connections past CONNECTION_PAGE_SIZE and caches loadAll per user+agent', async () => {
      let connectionRanges: Array<[number, number]> = [];
      let engramCalls = 0;

      mocks.from.mockImplementation((table: string) => {
        const builder = {
          select: () => builder,
          eq: () => builder,
          order: () => builder,
          limit: async () => ({ data: [], error: null }),
          range: async (from: number, to: number) => {
            if (table === 'engrams') {
              engramCalls += 1;
              return {
                data: [
                  {
                    id: 'e-1',
                    user_id: 'u1',
                    agent_id: 'luca',
                    content: 'First memory',
                    engram_type: 'episodic',
                    strength: 0.7,
                    stability: 0.6,
                    accessibility: 0.5,
                    state: 'active',
                    created_at: '2026-12-01T10:00:00.000Z',
                  },
                ],
                error: null,
              };
            }
            if (table === 'connections') {
              connectionRanges.push([from, to]);
              if (from === 0) {
                return {
                  data: Array.from({ length: CONNECTION_PAGE_SIZE }, (_, i) => ({
                    id: `c-${i}`,
                    user_id: 'u1',
                    agent_id: 'luca',
                    source_id: 'e-1',
                    target_id: `e-${i + 2}`,
                    connection_type: 'related_to',
                    weight: 0.6,
                    created_at: '2026-12-01T10:00:00.000Z',
                  })),
                  error: null,
                };
              }
              return {
                data: [
                  {
                    id: 'c-last',
                    user_id: 'u1',
                    agent_id: 'luca',
                    source_id: 'e-1',
                    target_id: 'e-last',
                    connection_type: 'related_to',
                    weight: 0.8,
                    created_at: '2026-12-01T10:00:00.000Z',
                  },
                ],
                error: null,
              };
            }
            return { data: [], error: null };
          },
        };
        return builder;
      });

      await useMemoryStore.getState().loadAll('u1', 'luca');
      expect(connectionRanges).toEqual([
        [0, CONNECTION_PAGE_SIZE - 1],
        [CONNECTION_PAGE_SIZE, CONNECTION_PAGE_SIZE * 2 - 1],
      ]);
      expect(useMemoryStore.getState().connections).toHaveLength(CONNECTION_PAGE_SIZE + 1);
      expect(engramCalls).toBe(1);

      // Immediate second call uses 60s cache with zero duplicate network traffic
      connectionRanges = [];
      await useMemoryStore.getState().loadAll('u1', 'luca');
      expect(connectionRanges).toEqual([]);
      expect(engramCalls).toBe(1);

      // Force refresh bypasses cache
      await useMemoryStore.getState().loadAll('u1', 'luca', true);
      expect(engramCalls).toBe(2);
    });

    it('keeps the newest mind selected when an older memory load finishes later', async () => {
      type PendingQuery = {
        table: string;
        resolve: (value: { data: unknown[]; error: null }) => void;
      };
      const pending: Record<string, PendingQuery[]> = { luca: [], astra: [] };

      mocks.from.mockImplementation((table: string) => {
        let agentId = '';
        const respond = () => new Promise<{ data: unknown[]; error: null }>((resolve) => {
          pending[agentId].push({ table, resolve });
        });
        const builder = {
          select: () => builder,
          eq: (field: string, value: string) => {
            if (field === 'agent_id') agentId = value;
            return builder;
          },
          order: () => builder,
          limit: respond,
          range: respond,
        };
        return builder;
      });

      const finish = (agentId: 'luca' | 'astra') => {
        for (const query of pending[agentId].splice(0)) {
          query.resolve({
            data: query.table === 'engrams'
              ? [{
                  id: `memory-${agentId}`,
                  user_id: 'race-user',
                  agent_id: agentId,
                  content: `${agentId} memory`,
                  state: 'active',
                  created_at: '2026-12-14T00:00:00.000Z',
                }]
              : [],
            error: null,
          });
        }
      };

      const lucaLoad = useMemoryStore.getState().loadAll('race-user', 'luca');
      const astraLoad = useMemoryStore.getState().loadAll('race-user', 'astra');

      finish('astra');
      await astraLoad;
      expect(useMemoryStore.getState().loadedKey).toBe('race-user:astra');
      expect(useMemoryStore.getState().engrams.map((e) => e.content)).toEqual(['astra memory']);

      finish('luca');
      await lucaLoad;
      expect(useMemoryStore.getState().loadedKey).toBe('race-user:astra');
      expect(useMemoryStore.getState().engrams.map((e) => e.content)).toEqual(['astra memory']);

      // Switching back to a loaded mind while another is still loading must
      // bring its memories back and never leave the view loading forever.
      useMemoryStore.setState({ loadedAt: Date.now() });
      const lucaAgain = useMemoryStore.getState().loadAll('race-user', 'luca');
      await useMemoryStore.getState().loadAll('race-user', 'astra');
      expect(useMemoryStore.getState().engrams.map((e) => e.content)).toEqual(['astra memory']);
      expect(useMemoryStore.getState().loading).toBe(false);
      finish('luca');
      await lucaAgain;
      expect(useMemoryStore.getState().loadedKey).toBe('race-user:astra');
      expect(useMemoryStore.getState().engrams.map((e) => e.content)).toEqual(['astra memory']);
      expect(useMemoryStore.getState().loading).toBe(false);
    });

    it('rolls back an originating mind without inserting its memory into the active mind', async () => {
      const original = {
        id: 'scope-memory',
        user_id: 'scope-user',
        agent_id: 'luca',
        content: 'Original wording',
        state: 'active',
        created_at: '2026-12-14T00:00:00.000Z',
      };
      useMemoryStore.setState({
        loadedKey: 'scope-user:luca',
        loadedAt: Date.now(),
        engrams: [original as never],
        connections: [],
        beliefs: [],
        memories: [],
      });
      useMemoryStore.getState().upsertEngram(original as never);
      useMemoryStore.setState({
        loadedKey: 'scope-user:astra',
        loadedAt: Date.now(),
        engrams: [{ ...original, id: 'astra-memory', agent_id: 'astra', content: 'Astra only' } as never],
      });

      useMemoryStore.getState().upsertEngramInScope('scope-user:luca', original as never);
      expect(useMemoryStore.getState().engrams.map((e) => e.content)).toEqual(['Astra only']);

      await useMemoryStore.getState().loadAll('scope-user', 'luca');
      expect(useMemoryStore.getState().loadedKey).toBe('scope-user:luca');
      expect(useMemoryStore.getState().engrams.map((e) => e.content)).toEqual(['Original wording']);
    });
  });

  describe('herbarium, regions, dial, memoryArrange, mindFeed & vendored manifest', () => {
    it('walks distillation family, computes opaque paperOf over translucent ancestors, and builds single-cell shape', () => {
      const sample = buildSampleNotebookBundle('Luca');
      const model = herbariumOf(sample.memories.memories);
      const lessonIdx = model.index.get('mem-lesson-1')!;
      const family = lifeOf(model, lessonIdx);
      expect(family.depth).toBe(3);
      expect(family.nodes.length).toBeGreaterThanOrEqual(4);
      expect(lifeWords(model, lessonIdx, family)).toContain('A lesson');

      const cell = cellOfMemory(sample.memories.memories[0]);
      expect(cell.lesson).toBe(false);
      expect(drawingWords(sample.memories.memories[16])).toContain('gone quiet');

      const outer = document.createElement('div');
      outer.style.backgroundColor = 'rgb(20, 20, 20)';
      const glass = document.createElement('div');
      glass.style.backgroundColor = 'rgba(255, 255, 255, 0.5)';
      const inner = document.createElement('canvas');
      outer.appendChild(glass);
      glass.appendChild(inner);
      document.body.appendChild(outer);
      expect(paperOf(inner)).toBe('rgb(138, 138, 138)');
      outer.remove();
    });

    it('arranges, searches, filters, and pages memories cleanly; computes dial & TF-IDF regions', () => {
      const now = new Date('2026-12-08T14:00:00.000Z');
      const sample = buildSampleNotebookBundle('Luca', now);
      const heat = heatOf(sample.life.hours, now.getTime());
      const ctx = { since: 0, heat, model: sample.life.identity.model };

      expect(arrange(sample.memories.memories, 'quiet', 'newest', ctx)).toHaveLength(2);
      expect(arrange(sample.memories.memories, 'lessons', 'reach', ctx)).toHaveLength(3);
      expect(arrange(sample.memories.memories, 'colleagues', 'connected', ctx)).toHaveLength(2);
      expect(arrange(sample.memories.memories, 'all', 'newest', ctx, 'sourdough')).toHaveLength(1);
      expect(filtersFor(sample.memories.memories, ctx).length).toBeGreaterThanOrEqual(7);
      expect(visibleFiltersFor(sample.memories.memories, ctx).every((c) => !c.conditional || c.n > 0)).toBe(true);
      expect(paginateMemories(sample.memories.memories, MEMORY_PAGE_SIZE).hasMore).toBe(false);
      expect(paginateMemories(sample.memories.memories, 5).nextCount).toBe(sample.memories.memories.length);

      expect(angleOf(12)).toBe(0);
      expect(arcPath(19, 1)).toContain('M ');
      expect(ticks()).toHaveLength(8);
      const plan = scheduleOf(sample.life.schedule);
      const arcs = arcsOf(plan, 'dream');
      expect(arcs).toHaveLength(3);
      expect(dialSentence({ arcs, life: sample.life, next: soonest(plan, now), now })).toContain('hours fall at');

      const regs = nameRegions(
        [
          { content: 'Working on TrueMark verification pipeline in Austin.' },
          { content: 'Checked TrueMark signatures across PDF exports.' },
          { content: 'Added Polyphonic Desktop keyboard focus rings.' },
          { content: 'Tuned Polyphonic Desktop rail spacing on Paper.' },
        ],
        [0, 0, 1, 1],
        ['Riley', 'Luca'],
      );
      expect(regs[0].name).toBe('TrueMark');
      expect(regs[1].name).toBe('Polyphonic Desktop');
    });

    it('serves life/memories/pulse from memory in answerFeed and refuses writes & search', async () => {
      const sample = buildSampleNotebookBundle('Luca');
      const root = new URL('https://polyphonic.chat/mnemos-mind/');
      const holdings = {
        life: sample.life,
        memories: sample.memories,
        pulse: async () => sample.pulse,
      };
      const actRes = await answerFeed(new URL('https://polyphonic.chat/mnemos-mind/act'), 'POST', root, holdings);
      expect(actRes.status).toBe(403);
      expect(actRes.answered).toBe('refused');

      const searchRes = await answerFeed(new URL('https://polyphonic.chat/mnemos-mind/data/search.json?q=ink'), 'GET', root, holdings);
      expect(searchRes.status).toBe(403);

      const lifeRes = await answerFeed(new URL('https://polyphonic.chat/mnemos-mind/data/life.json'), 'GET', root, holdings);
      expect(lifeRes.status).toBe(200);
      expect(lifeRes.answered).toBe('memory');

      const memRes = await answerFeed(new URL('https://polyphonic.chat/mnemos-mind/data/memories.json'), 'GET', root, holdings);
      expect(memRes.status).toBe(200);
      expect(serializeMindPayload(sample).memories.version).toBe(sample.memories.version);
      expect(nothingToDraw(sample)).toBeNull();
    });

    it('verifies every SHA-256 hash in public/mnemos-mind/MANIFEST.json matches disk', () => {
      const root = path.resolve(process.cwd(), 'public/mnemos-mind');
      const manifest = JSON.parse(fs.readFileSync(path.join(root, 'MANIFEST.json'), 'utf8')) as {
        files: Array<{ path: string; bytes: number; sha256: string }>;
        totalBytes: number;
      };
      expect(manifest.files.length).toBeGreaterThanOrEqual(24);
      let sum = 0;
      for (const entry of manifest.files) {
        const buf = fs.readFileSync(path.join(root, entry.path));
        expect(buf.length).toBe(entry.bytes);
        const hash = crypto.createHash('sha256').update(buf).digest('hex');
        expect(hash).toBe(entry.sha256);
        sum += buf.length;
      }
      expect(sum).toBe(manifest.totalBytes);
    });

    it('ranks live Mind search hits cleanly and parses real continuity trace bursts into LiveMindStore', () => {
      const sample = buildSampleNotebookBundle('Luca');
      const hits = searchMindMemories(sample.memories.memories, 'sourdough');
      expect(hits.length).toBeGreaterThanOrEqual(1);
      expect(hits[0].score).toBe(1);
      expect(searchMindMemories(sample.memories.memories, '   ')).toEqual([]);

      const burst = burstFromTraceRow({
        id: 'trace-1',
        agent_id: 'luca',
        thread_id: 'thread-1',
        assistant_message_id: 'msg-1',
        created_at: '2026-12-11T19:00:00.000Z',
        context_summary: {
          layers: [
            {
              key: 'mnemos_recall',
              items: [
                { id: 'mem-a', excerpt: 'Lower score', activation: 0.42 },
                { id: 'mem-b', excerpt: 'Higher score', activation: 0.91, metadata: { tags: ['sanctuary'] } },
                { id: 'mem-b', excerpt: 'Duplicate id ignored', activation: 0.91 },
              ],
            },
          ],
        },
        write_summary: {
          operations: [
            { name: 'mnemos_encode', status: 'written_after_turn', reason: 'Stored new insight' },
            { name: 'belief_check', status: 'skipped' },
          ],
        },
      });
      expect(burst).not.toBeNull();
      expect(burst?.items.map((i) => i.id)).toEqual(['mem-b', 'mem-a']);
      expect(burst?.writes).toHaveLength(1);

      useLiveMindStore.getState().clear();
      useLiveMindStore.getState().pushBurst(burst!);
      expect(useLiveMindStore.getState().latestBurst?.key).toBe(burst?.key);
      expect(useLiveMindStore.getState().waveSeq).toBe(1);
      useLiveMindStore.getState().replayCurrent();
      expect(useLiveMindStore.getState().waveSeq).toBe(2);
      expect(useLiveMindStore.getState().latestBurst?.kind).toBe('replay');

      // Companion mark mode toggle & expansion lifecycle
      useLiveMindStore.getState().setCompanionMarkMode('dust');
      expect(useLiveMindStore.getState().companionMarkMode).toBe('dust');
      useLiveMindStore.getState().toggleCompanionMarkMode();
      expect(useLiveMindStore.getState().companionMarkMode).toBe('orb');
      useLiveMindStore.getState().toggleCompanionMarkMode();
      expect(useLiveMindStore.getState().companionMarkMode).toBe('dust');

      // Deterministic 1:1 engram grain geometry (both uncached and cached v5 coordinates)
      const engrams = [
        { id: 'e1', strength: 0.9, state: 'active', engram_type: 'semantic', tags: ['sanctuary'] },
        { id: 'e2', strength: 0.4, state: 'dormant', engram_type: 'episodic', tags: ['fable'] },
        { id: 'e3', strength: 0.7, state: 'archived', engram_type: 'episodic', tags: [] },
      ];
      const geom = buildDustGeometry(engrams, [{ source_id: 'e1', target_id: 'e2', weight: 0.8 }], null, 'luca');
      expect(geom.count).toBe(2);
      expect(geom.ids).toEqual(['e1', 'e2']);
      expect(geom.neighbors.get(0)?.[0]?.j).toBe(1);

      // Mind Lens maturation curve grows smoothly from airy young mind to deep seasoned chamber
      expect(computeLensGrainCount(0)).toBe(110);
      expect(computeLensGrainCount(25)).toBeGreaterThan(computeLensGrainCount(0));
      expect(computeLensGrainCount(3000)).toBeGreaterThan(computeLensGrainCount(250));
      expect(computeLensGrainCount(3000)).toBeLessThanOrEqual(400);

      // Unified companion shelf store & thread creations extractor
      const creations = extractThreadCreations(
        [
          {
            id: 'm-1',
            thread_id: 't-1',
            role: 'assistant',
            content: 'Look at ![Sketch](https://example.com/a.png) and [Apple HIG](https://developer.apple.com/design/).',
            created_at: '2026-12-11T00:00:00Z',
          } as never,
        ],
        [],
      );
      expect(creations.visuals).toHaveLength(1);
      expect(creations.visuals[0].url).toBe('https://example.com/a.png');
      expect(creations.sources).toHaveLength(1);
      expect(creations.sources[0].host).toBe('developer.apple.com');

      const shelf = useCompanionShelfStore.getState();
      shelf.setTopStage('collapsed');
      expect(useCompanionShelfStore.getState().topStage).toBe('collapsed');
      shelf.toggleTopStage();
      expect(useCompanionShelfStore.getState().topStage).toBe('mind');
      shelf.addSavedPrompt('Review', 'Critique this cleanly.');
      expect(useCompanionShelfStore.getState().savedPrompts[0]?.title).toBe('Review');
      shelf.removeSavedPrompt(useCompanionShelfStore.getState().savedPrompts[0].id);
    });
  });
});

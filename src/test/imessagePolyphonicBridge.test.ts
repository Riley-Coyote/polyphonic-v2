import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { bridgeSchema } from "../../supabase/functions/imessage-polyphonic-bridge/schema";
import { AGENT_ID_PATTERN, captureRows, correctionPatch, rankItems, timingSafeEqual, type Row } from "../../supabase/functions/imessage-polyphonic-bridge/logic";
import { runAction, type Client, type LoadPacket } from "../../supabase/functions/imessage-polyphonic-bridge/server";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const schema = bridgeSchema(z);

function database(initial: Record<string, Row[]> = {}, errors: string[] = []) {
  const tables = structuredClone(initial);
  let sequence = 0;
  const operations: { table: string; mode: string; filters: [string, unknown][] }[] = [];
  const admin: Client = { from(table) {
    let mode = "read", patch: Row = {}, selected = false, maximum = Infinity, start = 0;
    let countOptions: Row = {};
    const filters: [string, unknown][] = [];
    const predicates: ((r: Row) => boolean)[] = [];
    const orders: [string, boolean][] = [];
    const q: any = {
      select(_columns: string, options?: Row) { selected = true; countOptions = options ?? {}; return q; },
      eq(key: string, value: unknown) { filters.push([key, value]); predicates.push(r => r[key] === value); return q; },
      is(key: string, value: unknown) { predicates.push(r => (r[key] ?? null) === value); return q; },
      neq(key: string, value: unknown) { predicates.push(r => r[key] !== value); return q; },
      in(key: string, values: unknown[]) { predicates.push(r => values.includes(r[key])); return q; },
      not(key: string, _operator: string, values: string) { predicates.push(r => !values.slice(1, -1).split(",").includes(r[key])); return q; },
      or(expression: string) {
        if (expression.startsWith("is_deleted")) predicates.push(r => r.is_deleted !== true);
        if (expression.startsWith("active")) predicates.push(r => r.active !== false);
        return q;
      },
      order(key: string, options?: Row) { orders.push([key, options?.ascending !== false]); return q; },
      limit(n: number) { maximum = n; return q; },
      range(from: number, to: number) { start = from; maximum = to - from + 1; return q; },
      insert(row: Row) { mode = "insert"; patch = row; return q; },
      update(row: Row) { mode = "update"; patch = row; return q; },
      then(resolve: (result: Row) => unknown, reject: (error: unknown) => unknown) {
        return Promise.resolve().then(() => {
          operations.push({ table, mode, filters });
          if (errors.includes(table)) return { data: null, error: { message: "optional layer unavailable" } };
          tables[table] ??= [];
          if (mode === "insert") {
            const row = { ...patch, id: `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`, created_at: new Date().toISOString() };
            tables[table].push(row);
            return { data: selected ? [row] : null, error: null };
          }
          let rows = tables[table].filter(r => predicates.every(p => p(r)));
          for (const [key, ascending] of [...orders].reverse()) rows.sort((a, b) => (a[key] > b[key] ? 1 : a[key] < b[key] ? -1 : 0) * (ascending ? 1 : -1));
          const count = rows.length;
          rows = rows.slice(start, start + maximum);
          if (mode === "update") rows.forEach(r => Object.assign(r, patch));
          return { data: countOptions.head ? null : rows, error: null, count };
        }).then(resolve, reject);
      },
    };
    return q;
  } };
  return { admin, tables, operations };
}
const failPacket: LoadPacket = async () => { throw new Error("shared formatter unavailable"); };
const visible = (content: string, extra: Row = {}) => ({ user_id: USER, agent_id: "luca", content, content_hidden_at: null, content_integrity_status: "valid", ...extra });

describe("iMessage bridge input and secret rules", () => {
  it("compares the entire secret including byte lengths", () => {
    expect(timingSafeEqual("shared-secret", "shared-secret")).toBe(true);
    expect(timingSafeEqual("shared-secret", "shared-secret-longer")).toBe(false);
    expect(timingSafeEqual("é", "e")).toBe(false);
  });
  it("allows the requested 128-character agent shape", () => {
    expect(AGENT_ID_PATTERN.test("A.agent:1_test-2")).toBe(true);
    expect(AGENT_ID_PATTERN.test("a".repeat(128))).toBe(true);
    expect(AGENT_ID_PATTERN.test("a".repeat(129))).toBe(false);
    expect(AGENT_ID_PATTERN.test("-agent")).toBe(false);
  });
  it.each(["observer", "guardian", "Guardian"])("rejects sidecar %s", agent_id => {
    expect(schema.safeParse({ action: "load_context", supabase_user_id: USER, agent_id }).success).toBe(false);
  });
  it("requires a valid account UUID", () => {
    expect(schema.safeParse({ action: "list_agents", supabase_user_id: "not-a-uuid" }).success).toBe(false);
  });
  it("caps capture content at 2000 characters", () => {
    expect(schema.safeParse({ action: "capture", supabase_user_id: USER, agent_id: "luca", content: "a".repeat(2000) }).success).toBe(true);
    expect(schema.safeParse({ action: "capture", supabase_user_id: USER, agent_id: "luca", content: "a".repeat(2001) }).success).toBe(false);
  });
  it("defaults recall to 10 and restricts its limit to 1..20", () => {
    const body = { action: "recall", supabase_user_id: USER, agent_id: "luca", query: "everything" };
    expect(schema.parse(body)).toMatchObject({ limit: 10, include_archived: false });
    expect(schema.safeParse({ ...body, limit: 0 }).success).toBe(false);
    expect(schema.safeParse({ ...body, limit: 21 }).success).toBe(false);
  });
  it("requires a correction for update and an actual target for forgetting", () => {
    const body = { action: "correct", supabase_user_id: USER, agent_id: "luca" };
    expect(schema.safeParse(body).success).toBe(false);
    expect(schema.safeParse({ ...body, query: "coffee" }).success).toBe(false);
    expect(schema.safeParse({ ...body, correction: "tea", action_type: "forget" }).success).toBe(false);
    expect(schema.safeParse({ ...body, correction: "tea" }).success).toBe(true);
  });
});

describe("iMessage bridge memory rules", () => {
  it("uses high/standing confidence and standing stability exactly", () => {
    const high = captureRows(USER, "luca", { content: "A fact", importance: "high" });
    expect(high.memory).toMatchObject({ confidence: 0.9, relevance_score: 0.9, pinned: false });
    expect(high.engram).toMatchObject({ strength: 1, stability: 0.3, engram_type: "episodic" });
    expect(high.hypomnema).toMatchObject({ confidence: 0.85, density: "primary", foundational: false });
    const standing = captureRows(USER, "luca", { content: "A standing fact", standing: true });
    expect(standing.memory).toMatchObject({ confidence: 0.9, pinned: true, relevance_score: 0.7 });
    expect(standing.engram).toMatchObject({ strength: 1, stability: 1, engram_type: "semantic" });
    expect(standing.hypomnema).toMatchObject({ foundational: true });
  });
  it("uses ordinary capture defaults and omits hypomnema", () => {
    const rows = captureRows(USER, "luca", { content: " A fact " });
    expect(rows.memory).toMatchObject({ confidence: 0.75, relevance_score: 0.7, content: "A fact", tags: ["imessage"] });
    expect(rows.engram).toMatchObject({ strength: 0.75, stability: 0.3, affect_source: "heuristic" });
    expect(rows.hypomnema).toBeNull();
  });
  it("ranks broad recall by strength and deduplicates near-identical content", () => {
    const candidate = (id: string, content: string, strength: number) => ({ row: { content, strength }, item: { id, source: "engram" as const, kind: "semantic", content, createdAt: null, tags: [], archived: false } });
    const rows = [candidate("weak", "We visited the old lighthouse", 0.2), candidate("strong", "I prefer green tea every morning", 1), candidate("duplicate", "I prefer green tea every morning.", 0.9)];
    expect(rankItems(rows, "what do you remember", 10).map(r => r.id)).toEqual(["strong", "weak"]);
    expect(rankItems(rows, "lighthouse", 10).map(r => r.id)).toEqual(["weak"]);
    expect(rankItems(rows, "unrelatedword", 10)).toEqual([]);
  });
  it.each(["forget", "archive"])("%s soft-deletes each supported layer", action => {
    expect(correctionPatch("memories", action)).toEqual({ is_deleted: true });
    expect(correctionPatch("engrams", action)).toEqual({ state: "archived" });
    expect(correctionPatch("hypomnema_entry", action)).toEqual({ active: false });
  });
  it("returns only owned, visible memories even when an optional layer fails", async () => {
    const db = database({ engrams: [visible("Coffee preference", { id: "owned", state: "active", strength: 1 }),
      visible("Coffee hidden", { id: "hidden", state: "active", content_hidden_at: "2026-12-08" }),
      visible("Coffee rejected", { id: "rejected", state: "active", content_integrity_status: "rejected" }),
      visible("Coffee other", { id: "other", state: "active", user_id: OTHER }),
      visible("Coffee guardian", { id: "sidecar", state: "active", agent_id: "guardian" })] }, ["memories"]);
    const result = await runAction(db.admin, schema.parse({ action: "recall", supabase_user_id: USER, agent_id: "luca", query: "coffee" }), failPacket);
    expect(result).toMatchObject({ ok: true, items: [{ id: "owned" }] });
    expect((result as any).items).toHaveLength(1);
    for (const operation of db.operations.filter(o => o.table !== "agent_configs")) {
      expect(operation.filters).toContainEqual(["user_id", USER]);
      expect(operation.filters).toContainEqual(["agent_id", "luca"]);
    }
  });
  it("includes cold archive only on explicit opt-in", async () => {
    const db = database({ engram_archive: [visible("Old lighthouse", { id: "cold", original_strength: 1 })] });
    const body = { action: "recall", supabase_user_id: USER, agent_id: "luca", query: "lighthouse" };
    expect(await runAction(db.admin, schema.parse(body), failPacket)).toMatchObject({ items: [] });
    expect(await runAction(db.admin, schema.parse({ ...body, include_archived: true }), failPacket)).toMatchObject({ items: [{ id: "cold", archived: true }] });
  });
  it("round-trips capture, recall, correction, and forgetting without touching other accounts", async () => {
    const db = database({ memories: [visible("Other account coffee", { id: "other", user_id: OTHER })] });
    const run = (body: Row) => runAction(db.admin, schema.parse({ supabase_user_id: USER, agent_id: "luca", ...body }), failPacket);
    const saved = await run({ action: "capture", content: "I prefer coffee", standing: true });
    expect(saved).toMatchObject({ ok: true, deduplicated: false });
    expect(db.tables.memories).toHaveLength(2);
    expect(db.tables.engrams).toHaveLength(1);
    expect(db.tables.hypomnema_entry).toHaveLength(1);
    expect(await run({ action: "capture", content: "  I PREFER COFFEE  " })).toMatchObject({ deduplicated: true });
    expect(db.tables.memories).toHaveLength(2);
    expect(await run({ action: "correct", query: "coffee", correction: "I prefer tea" })).toEqual({ ok: true, updated: 3 });
    expect(await run({ action: "recall", query: "tea" })).toMatchObject({ items: [{ content: "I prefer tea" }] });
    expect(await run({ action: "correct", query: "tea", action_type: "forget" })).toEqual({ ok: true, updated: 3 });
    expect(await run({ action: "recall", query: "tea" })).toMatchObject({ items: [] });
    expect(db.tables.memories.find(r => r.id === "other")?.content).toBe("Other account coffee");
  });
  it("limits query corrections to one best match per table", async () => {
    const db = database({ memories: [visible("Tea is good", { id: "one", confidence: 1 }), visible("Tea is warm", { id: "two", confidence: 0.5 })] });
    const result = await runAction(db.admin, schema.parse({ action: "correct", supabase_user_id: USER, agent_id: "luca", query: "tea", correction: "Coffee is good" }), failPacket);
    expect(result).toEqual({ ok: true, updated: 1 });
    expect(db.tables.memories.find(r => r.id === "two")?.content).toBe("Tea is warm");
  });
  it("inserts a correction as capture when no existing content matches", async () => {
    const db = database();
    expect(await runAction(db.admin, schema.parse({ action: "correct", supabase_user_id: USER, agent_id: "luca", correction: "I prefer tea" }), failPacket)).toEqual({ ok: true, updated: 2 });
  });
  it("merges built-in Luca first and excludes pending and sidecar agents", async () => {
    const db = database({ profiles: [{ user_id: USER, display_name: "Test" }], agent_configs: [
      { id: "luca", user_id: USER, name: "My Luca", role: "companion", pending: false },
      { id: "guardian", user_id: USER, pending: false }, { id: "draft", user_id: USER, pending: true },
      { id: "other", user_id: OTHER, pending: false },
    ] });
    const result = await runAction(db.admin, schema.parse({ action: "list_agents", supabase_user_id: USER }), failPacket);
    expect(result).toMatchObject({ profile: { displayName: "Test" }, agents: [{ id: "luca", name: "My Luca", isSystem: true }] });
    expect((result as any).agents).toHaveLength(1);
  });
  it("rejects unowned custom agents but allows built-in Anima", async () => {
    const db = database({ agent_configs: [{ user_id: OTHER, id: "custom", pending: false }] });
    await expect(runAction(db.admin, schema.parse({ action: "load_context", supabase_user_id: USER, agent_id: "custom" }), failPacket)).rejects.toMatchObject({ reason: "agent_not_found", status: 404 });
    expect(await runAction(db.admin, schema.parse({ action: "load_context", supabase_user_id: USER, agent_id: "anima" }), failPacket)).toMatchObject({ ok: true, agent: { id: "anima" } });
  });
  it("loads identity and journal/strong-memory fallbacks without any write or shared-loader side effects", async () => {
    const db = database({ agent_identity: [visible("My soul", { doc_type: "soul" })],
      engrams: [visible("Green tea matters", { id: "strong", state: "active", strength: 1 })],
      journal_entries: [visible("A journal thought", { created_at: "2026-12-08" })] }, ["beliefs"]);
    const loader = vi.fn(failPacket);
    const result = await runAction(db.admin, schema.parse({ action: "load_context", supabase_user_id: USER, agent_id: "luca", query: "hello" }), loader);
    expect(result).toMatchObject({ ok: true, continuity: { soulMd: "My soul", mnemosBlock: "", counts: { journals: 1, beliefs: 0, engrams: 1 } } });
    expect((result as any).continuity.recentHighlightsBlock).toContain("Green tea matters");
    expect((result as any).continuity.recentHighlightsBlock).toContain("A journal thought");
    expect(db.operations.every(o => o.mode === "read")).toBe(true);
    expect(loader.mock.calls[0]?.[1]).toMatchObject({ includeHistory: false, includePendingRevisions: false, memoryAgentIds: ["luca"] });
    expect(Object.keys(loader.mock.calls[0]?.[2] ?? {})).toEqual(expect.arrayContaining(["identity", "hypomnema", "functionalMemories", "mnemos", "beliefs", "skills", "emotionalState"]));
  });
});
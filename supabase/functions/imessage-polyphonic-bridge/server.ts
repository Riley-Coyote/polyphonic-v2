import type { ContinuityLoaders, ContinuityLoadOptions, ContinuityPacket } from "../_shared/continuity/index.ts";
import { captureRows, correctionPatch, isSidecar, normalizeContent, rankItems, scoreRow, type Item, type Row } from "./logic.ts";

export type Client = { from: (table: string) => any };
export type LoadPacket = (admin: Client, options: ContinuityLoadOptions, loaders: ContinuityLoaders) => Promise<ContinuityPacket>;
export class BridgeError extends Error {
  constructor(public reason: string, public status = 500) { super(reason); }
}
// Only these tables actually have integrity columns. Do not query nonexistent fields on the others.
const INTEGRITY_TABLES = new Set(["memories", "engrams", "beliefs", "journal_entries"]);
export function scoped(admin: Client, table: string, userId: string, agentId: string, columns = "*", options?: Row) {
  let query = admin.from(table).select(columns, options).eq("user_id", userId).eq("agent_id", agentId);
  if (INTEGRITY_TABLES.has(table)) query = query.is("content_hidden_at", null).neq("content_integrity_status", "rejected");
  return query;
}
async function optionalRows(query: any): Promise<Row[]> {
  try {
    const { data, error } = await query;
    return error || !Array.isArray(data) ? [] : data;
  } catch { return []; }
}
async function requiredRows(query: any): Promise<Row[]> {
  const { data, error } = await query;
  if (error) throw new BridgeError("database_operation_failed");
  return Array.isArray(data) ? data : data ? [data] : [];
}
function activeQuery(admin: Client, table: string, userId: string, agentId: string, archived = false, options?: Row) {
  let query = scoped(admin, table, userId, agentId, "*", options);
  if (table === "memories") query = query.or("is_deleted.is.null,is_deleted.eq.false");
  if (table === "hypomnema_entry" && !archived) query = query.eq("active", true);
  if (table === "engrams") query = query.in("state", ["active", "consolidating", "dormant"]);
  if (table === "beliefs") query = query.or("active.is.null,active.eq.true").is("superseded_by", null);
  return query;
}
function agentShape(row: Row | undefined, id: string) {
  return { id, name: row?.name || (id === "luca" ? "Luca" : id === "anima" ? "Anima" : id),
    role: row?.role ?? "", prompt: row?.prompt ?? "", model: row?.model ?? null,
    isSystem: id === "luca" || Boolean(row?.is_system), updatedAt: row?.updated_at ?? null };
}
async function profile(admin: Client, userId: string) {
  const rows = await optionalRows(admin.from("profiles").select("display_name").eq("user_id", userId).limit(1));
  return { displayName: rows[0]?.display_name ?? null };
}
async function findAgent(admin: Client, userId: string, agentId: string) {
  const rows = await requiredRows(admin.from("agent_configs").select("id, name, role, prompt, model, is_system, updated_at")
    .eq("user_id", userId).eq("id", agentId).eq("pending", false).limit(1));
  if (!rows[0] && !["luca", "anima"].includes(agentId)) throw new BridgeError("agent_not_found", 404);
  return agentShape(rows[0], agentId);
}
async function memoryCount(admin: Client, table: string, userId: string, agentId: string) {
  try {
    let query = activeQuery(admin, table, userId, agentId, false, { count: "estimated", head: true });
    if (table === "engrams") query = query.eq("state", "active");
    const { count, error } = await query;
    return error ? 0 : count ?? 0;
  } catch { return 0; }
}
const bullets = (rows: Row[], limit = 8) => rows.slice(0, limit).map(r => `- ${String(r.content).trim().slice(0, 600)}`).join("\n");

async function loadContext(admin: Client, userId: string, agentId: string, query: string, loadPacket: LoadPacket) {
  const [person, agent, identity, hypomnema, functional, engrams, beliefs, journals, skills, emotional] = await Promise.all([
    profile(admin, userId), findAgent(admin, userId, agentId),
    optionalRows(scoped(admin, "agent_identity", userId, agentId)),
    optionalRows(activeQuery(admin, "hypomnema_entry", userId, agentId).order("last_revised", { ascending: false }).limit(40)),
    optionalRows(activeQuery(admin, "memories", userId, agentId).order("relevance_score", { ascending: false }).limit(100)),
    optionalRows(scoped(admin, "engrams", userId, agentId).eq("state", "active").order("strength", { ascending: false }).order("updated_at", { ascending: false }).limit(100)),
    optionalRows(activeQuery(admin, "beliefs", userId, agentId).order("confidence", { ascending: false }).limit(20)),
    optionalRows(scoped(admin, "journal_entries", userId, agentId, "content, mood, created_at").order("created_at", { ascending: false }).limit(3)),
    agentId === "luca" ? optionalRows(scoped(admin, "agent_skills", userId, agentId).order("updated_at", { ascending: false }).limit(3)) : Promise.resolve([]),
    optionalRows(scoped(admin, "emotional_state", userId, agentId).limit(1)),
  ]);
  const docs = {
    soulMd: identity.find(r => r.doc_type === "soul")?.content ?? "",
    selfModel: identity.find(r => r.doc_type === "self_model")?.content ?? "",
    userModel: identity.find(r => r.doc_type === "user_model")?.content ?? "",
    convictions: identity.find(r => r.doc_type === "convictions")?.content ?? "",
  };
  const matched = functional.filter(r => scoreRow(r, query) > 0).sort((a, b) => scoreRow(b, query) - scoreRow(a, query)).slice(0, 8);
  const matches = engrams.filter(r => scoreRow(r, query) > 0).slice(0, 8);
  // Override every enabled loader: the default identity loader seeds rows and some defaults expand agent scope.
  const loaders: ContinuityLoaders = {
    identity: async () => docs,
    hypomnema: async () => ({ block: bullets(hypomnema), count: hypomnema.length, rendered: Math.min(8, hypomnema.length), items: [] }),
    functionalMemories: async () => matched as any,
    mnemos: async () => matches.map(r => ({ engram: r, activation: scoreRow(r, query), path: [], depth: 0 })) as any,
    beliefs: async () => beliefs as any,
    skills: async () => skills.map(r => ({ ...r, score: 1 })) as any,
    emotionalState: async () => emotional[0] ? {
      curiosity: Number(emotional[0].curiosity ?? 0.5), restlessness: Number(emotional[0].restlessness ?? 0.5),
      warmth: Number(emotional[0].warmth ?? 0.5), clarity: Number(emotional[0].clarity ?? 0.5),
      creative_flow: Number(emotional[0].creative_flow ?? 0.5), isolation: Number(emotional[0].isolation ?? 0.5),
      mood_summary: emotional[0].mood_summary ?? "",
    } : null,
  };
  let packet: ContinuityPacket | null = null;
  try {
    packet = await loadPacket(admin, { userId, agentId, userMessage: query || "general check-in", memoryAgentIds: [agentId],
      includeHistory: false, includeIdentity: true, includePendingRevisions: false, includeHypomnema: true,
      includeFunctionalMemory: true, includeMnemos: true, includeSkills: agentId === "luca", includeEmotionalState: true, includeBeliefs: true }, loaders);
  } catch { /* The already-scoped direct reads remain usable if shared formatting fails. */ }
  const mnemosBlock = packet?.mnemosBlock || bullets(matches);
  return { ok: true, profile: person, agent, continuity: {
    ...docs, hypomnemaBlock: packet?.hypomnema.block || bullets(hypomnema),
    functionalMemoryBlock: packet?.functionalMemoryBlock || bullets(matched), mnemosBlock,
    beliefsBlock: packet?.beliefsBlock || bullets(beliefs), emotionalBlock: packet?.emotionalBlock || emotional[0]?.mood_summary || "",
    skillsBlock: packet?.skillsBlock || bullets(skills),
    recentHighlightsBlock: [!mnemosBlock ? bullets(engrams, 6) : "", bullets(journals, 3)].filter(Boolean).join("\n"),
    counts: { hypomnema: hypomnema.length, functional: functional.length, engrams: engrams.length, beliefs: beliefs.length, journals: journals.length },
  } };
}

async function collectCandidates(admin: Client, userId: string, agentId: string, archived: boolean) {
  const tables = ["hypomnema_entry", "memories", "engrams", "beliefs", ...(archived ? ["engram_archive"] : [])];
  const layers = await Promise.all(tables.map(async table => {
    const rows = await optionalRows(activeQuery(admin, table, userId, agentId, archived)
      .order(table === "engram_archive" ? "original_strength" : table === "engrams" ? "strength" : table === "hypomnema_entry" ? "last_revised" : "confidence", { ascending: false }).limit(500));
    const source: Item["source"] = table === "hypomnema_entry" ? "hypomnema" : table === "memories" ? "memory" : table === "beliefs" ? "belief" : "engram";
    return rows.map(row => ({ row, item: { id: row.id, source, kind: row.engram_type ?? row.memory_type ?? row.density ?? row.domain ?? "belief",
      content: row.content, createdAt: row.created_at ?? row.original_created_at ?? null, tags: row.tags ?? [],
      archived: table === "engram_archive" || row.active === false } }));
  }));
  return layers.flat();
}

async function capture(admin: Client, userId: string, agentId: string, body: Row) {
  // Scan in bounded pages so older exact matches are not missed and no user content becomes a filter expression.
  for (let offset = 0; ; offset += 500) {
    const rows = await requiredRows(scoped(admin, "engrams", userId, agentId, "id, content").eq("state", "active").order("id").range(offset, offset + 499));
    const duplicate = rows.find(r => normalizeContent(r.content) === normalizeContent(body.content));
    if (duplicate) return { ok: true, deduplicated: true, ids: { engramId: duplicate.id } };
    if (rows.length < 500) break;
  }
  const rows = captureRows(userId, agentId, body);
  const insert = async (table: string, row: Row) => {
    const result = await requiredRows(admin.from(table).insert(row).select("id"));
    if (!result[0]?.id) throw new BridgeError("capture_failed");
    return result[0].id;
  };
  const memoryId = await insert("memories", rows.memory);
  const engramId = await insert("engrams", rows.engram);
  const hypomnemaId = rows.hypomnema ? await insert("hypomnema_entry", rows.hypomnema) : null;
  return { ok: true, deduplicated: false, ids: { memoryId, engramId, hypomnemaId } };
}

async function correct(admin: Client, userId: string, agentId: string, body: Row) {
  let updated = 0;
  for (const table of ["memories", "engrams", "hypomnema_entry"]) {
    let read = scoped(admin, table, userId, agentId);
    if (body.target_id) read = read.eq("id", body.target_id);
    const rows = await requiredRows(read.order("created_at", { ascending: false }).limit(body.target_id ? 1 : 1000));
    const match = body.target_id ? rows[0] : rows.filter(r => scoreRow(r, body.query ?? body.correction) > 0)
      .sort((a, b) => scoreRow(b, body.query ?? body.correction) - scoreRow(a, body.query ?? body.correction))[0];
    if (!match) continue;
    const changed = await requiredRows(admin.from(table).update(correctionPatch(table, body.action_type, body.correction))
      .eq("user_id", userId).eq("agent_id", agentId).eq("id", match.id).select("id"));
    updated += changed.length;
  }
  if (!updated && body.action_type === "update" && body.correction) {
    const result = await capture(admin, userId, agentId, { content: body.correction });
    updated = result.deduplicated ? 0 : Object.values(result.ids).filter(Boolean).length;
  }
  return { ok: true, updated };
}

export async function runAction(admin: Client, body: Row, loadPacket: LoadPacket) {
  const userId = body.supabase_user_id;
  const agentId = body.agent_id;
  if (body.action === "list_agents") {
    const [person, rows] = await Promise.all([profile(admin, userId), requiredRows(admin.from("agent_configs")
      .select("id, name, role, prompt, model, is_system, updated_at").eq("user_id", userId).eq("pending", false)
      .not("id", "in", "(observer,guardian)").order("is_system", { ascending: false }).order("updated_at", { ascending: false }).limit(25))]);
    const agents = [agentShape(rows.find(r => r.id === "luca"), "luca"), ...rows.filter(r => r.id !== "luca" && !isSidecar(r.id)).map(r => agentShape(r, r.id))].slice(0, 25);
    return { ok: true, profile: person, agents: await Promise.all(agents.map(async agent => ({ ...agent, tagline: agent.role,
      memoryCount: (await Promise.all(["memories", "engrams", "hypomnema_entry"].map(table => memoryCount(admin, table, userId, agent.id)))).reduce((a, b) => a + b, 0) }))) };
  }
  if (body.action === "load_context") return loadContext(admin, userId, agentId, body.query ?? "general check-in", loadPacket);
  // Apply the same ownership check to all memory actions, not just context loading.
  await findAgent(admin, userId, agentId);
  if (body.action === "recall") return { ok: true, items: rankItems(await collectCandidates(admin, userId, agentId, body.include_archived), body.query, body.limit) };
  if (body.action === "capture") return capture(admin, userId, agentId, body);
  if (body.action === "correct") return correct(admin, userId, agentId, body);
  throw new BridgeError("invalid_action", 400);
}
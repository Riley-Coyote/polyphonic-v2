export const AGENT_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
export const isSidecar = (id: string) => ["observer", "guardian"].includes(id.toLowerCase());
export const normalizeContent = (content: string) => content.trim().toLowerCase();

export function timingSafeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) difference |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return difference === 0;
}

export type Row = Record<string, any>;
export type Item = {
  id: string; source: "engram" | "hypomnema" | "memory" | "belief";
  kind: string; content: string; createdAt: string | null; tags: string[]; archived: boolean;
};
const STOP = new Set("a an the and or to of in on is are i me my you your do does what remember memories memory everything all about please tell know".split(" "));
export const tokens = (text: string) => [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(t => t.length > 1 && !STOP.has(t)))];

export function scoreRow(row: Row, query: string, now = Date.now()): number {
  const terms = tokens(query);
  const content = new Set(tokens(String(row.content ?? "")));
  const overlap = terms.filter(t => content.has(t)).length;
  if (terms.length && !overlap) return 0;
  const timestamp = Date.parse(row.updated_at ?? row.created_at ?? row.original_created_at ?? "");
  const age = Number.isFinite(timestamp) ? Math.max(0, now - timestamp) / 86400000 : 365;
  const salience = Number(row.strength ?? row.original_strength ?? row.confidence ?? row.relevance_score ?? 0.5);
  return (terms.length ? 4 * overlap / terms.length : 0) + salience + Math.pow(0.5, age / 30) * 0.5;
}

export function rankItems(candidates: { item: Item; row: Row }[], query: string, limit: number): Item[] {
  const ranked = candidates.map(c => ({ ...c, score: scoreRow(c.row, query) })).filter(c => c.score > 0)
    .sort((a, b) => b.score - a.score);
  const result: Item[] = [];
  for (const { item } of ranked) {
    const words = new Set(tokens(item.content));
    const duplicate = result.some(other => {
      if (normalizeContent(other.content) === normalizeContent(item.content)) return true;
      const previous = new Set(tokens(other.content));
      const intersection = [...words].filter(w => previous.has(w)).length;
      const union = new Set([...words, ...previous]).size;
      return union >= 5 && intersection / union >= 0.9;
    });
    if (!duplicate) result.push(item);
    if (result.length >= limit) break;
  }
  return result;
}

export function captureRows(userId: string, agentId: string, body: Row) {
  const content = String(body.content).trim();
  const standing = Boolean(body.standing);
  const high = body.importance === "high";
  const provenance = { channel: "imessage", context: body.context ?? null, model: body.model ?? null };
  const common = { user_id: userId, agent_id: agentId, content, tags: ["imessage"] };
  return {
    memory: { ...common, memory_type: "fact", confidence: high || standing ? 0.9 : 0.75,
      pinned: standing, relevance_score: high ? 0.9 : 0.7, sharpness: 1, decay_factor: 1,
      is_deleted: false, is_watchlist: false, content_integrity_status: "valid", provenance },
    engram: { ...common, engram_type: standing ? "semantic" : "episodic", strength: high || standing ? 1 : 0.75,
      stability: standing ? 1 : 0.3, accessibility: 1, affect_source: "heuristic", state: "active",
      content_integrity_status: "valid", source_context: provenance },
    hypomnema: high || standing ? { ...common, density: "primary", primary_in_thread: true,
      confidence: 0.85, active: true, foundational: standing, active_attention: true,
      source: "reflection", meta: provenance } : null,
  };
}

export function correctionPatch(table: string, action: string, correction?: string) {
  if (action === "forget" || action === "archive") {
    return table === "memories" ? { is_deleted: true } : table === "engrams" ? { state: "archived" } : { active: false };
  }
  return table === "hypomnema_entry" ? { content: correction, last_revised: new Date().toISOString() } : { content: correction };
}
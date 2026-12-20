/**
 * Calm Periodic Taste Synthesis Pipeline (Team G).
 *
 * Privacy & Memory Discipline:
 * - Individual songs, videos, and podcast episodes stay in `public.taste_items`
 *   and NEVER flood `public.engrams`.
 * - Periodic synthesis produces at most ONE calm atmosphere summary per weekly
 *   period (`source_context->>'kind' = 'taste_digest'`).
 * - Strictly honors `isMacMemoryMode()`: skips ALL cloud `engrams` writes when
 *   memory lives on the user's Mac (`skipped_cloud_memory: true`).
 * - Wraps all external media titles, creators, and feed descriptions inside
 *   `<untrusted_external>` boundaries before passing to any LLM or tool output.
 */

import { isMacMemoryMode, type MemoryLocationClient } from "../memory-location.ts";
import { wrapUntrustedExternal } from "../untrusted-input.ts";
import type { TasteItemRow } from "./taste-types.ts";

export interface TasteDigestDbQuery extends PromiseLike<{ data: unknown; error: unknown }> {
  select(columns?: string): TasteDigestDbQuery;
  insert(value: Record<string, unknown>): TasteDigestDbQuery;
  update(value: Record<string, unknown>): TasteDigestDbQuery;
  eq(column: string, value: unknown): TasteDigestDbQuery;
  in(column: string, values: unknown[]): TasteDigestDbQuery;
  order(column: string, options?: { ascending?: boolean }): TasteDigestDbQuery;
  limit(count: number): TasteDigestDbQuery;
  maybeSingle(): TasteDigestDbQuery;
  single(): TasteDigestDbQuery;
}

export interface TasteDigestDbClient {
  from(table: string): TasteDigestDbQuery;
}

export interface TasteAtmosphereDigest {
  period_key: string;
  item_count: number;
  providers: Record<string, number>;
  media_types: Record<string, number>;
  recurring_creators: Array<{ name: string; count: number }>;
  top_tags: Array<{ tag: string; count: number }>;
  personal_notes: Array<{ title: string; note: string }>;
  summary_text: string;
  untrusted_context_block: string;
  mac_memory_mode: boolean;
  skipped_cloud_memory: boolean;
  skip_reason: "mac_memory_mode" | "no_items" | "cooldown_active" | "persist_disabled" | null;
  engram_id: string | null;
}

export function isoWeekPeriodKey(date: Date = new Date()): string {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utc.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

/**
 * Formats recent taste items into an untrusted-boundary data block suitable
 * for LLM prompts or agent tool outputs without ever interpolating raw titles
 * or feed descriptions into instructions.
 */
export function formatTasteItemsForUntrustedContext(items: readonly TasteItemRow[]): string {
  if (items.length === 0) return "";
  const lines = items.slice(0, 40).map((item) => {
    const metaDesc = typeof item.metadata?.description === "string"
      ? item.metadata.description.slice(0, 180)
      : "";
    const parts = [
      `[${item.provider}/${item.media_type}] ${item.title}`,
      item.creator ? `by ${item.creator}` : "",
      item.taste_tags.length > 0 ? `(tags: ${item.taste_tags.slice(0, 5).join(", ")})` : "",
      metaDesc ? `— ${metaDesc}` : "",
    ].filter(Boolean);
    return `- ${parts.join(" ")}`;
  });

  return wrapUntrustedExternal("rss", lines.join("\n"), {
    kind: "taste_items",
    count: lines.length,
  });
}

export function buildDeterministicTasteSummary(items: readonly TasteItemRow[]): {
  providers: Record<string, number>;
  media_types: Record<string, number>;
  recurring_creators: Array<{ name: string; count: number }>;
  top_tags: Array<{ tag: string; count: number }>;
  personal_notes: Array<{ title: string; note: string }>;
  summary_text: string;
} {
  const providers: Record<string, number> = {};
  const mediaTypes: Record<string, number> = {};
  const creatorCounts = new Map<string, number>();
  const tagCounts = new Map<string, number>();
  const notes: Array<{ title: string; note: string }> = [];

  const genericTags = new Set([
    "spotify",
    "recently-played",
    "top-track",
    "playlist",
    "youtube",
    "liked",
    "subscription",
    "apple-music",
    "podcast",
    "blog",
    "substack",
    "video",
    "channel",
  ]);

  for (const item of items) {
    providers[item.provider] = (providers[item.provider] ?? 0) + 1;
    mediaTypes[item.media_type] = (mediaTypes[item.media_type] ?? 0) + 1;

    if (item.creator && item.creator.trim()) {
      const key = item.creator.trim();
      creatorCounts.set(key, (creatorCounts.get(key) ?? 0) + 1);
    }
    for (const tag of item.taste_tags ?? []) {
      const clean = tag.trim().toLowerCase();
      if (!clean || genericTags.has(clean)) continue;
      tagCounts.set(clean, (tagCounts.get(clean) ?? 0) + 1);
    }
    if (item.user_note && item.user_note.trim()) {
      notes.push({
        title: item.title.slice(0, 120),
        note: item.user_note.trim().slice(0, 240),
      });
    }
  }

  const recurringCreators = [...creatorCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([name, count]) => ({ name, count }));

  const topTags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([tag, count]) => ({ tag, count }));

  if (items.length === 0) {
    return {
      providers,
      media_types: mediaTypes,
      recurring_creators: [],
      top_tags: [],
      personal_notes: [],
      summary_text: "No recent cultural sources synced yet.",
    };
  }

  const providerSummary = Object.entries(providers)
    .map(([p, c]) => `${c} ${p.replace("_", " ")}`)
    .join(", ");
  const creatorLine = recurringCreators.length > 0
    ? `Recurring voices include ${recurringCreators.slice(0, 4).map((c) => c.name).join(", ")}.`
    : "";
  const tagLine = topTags.length > 0
    ? `Themes surfacing across recent listening and watching: ${topTags.slice(0, 5).map((t) => t.tag).join(", ")}.`
    : "";
  const noteLine = notes.length > 0
    ? `Personal reflections noted on ${notes.length} ${notes.length === 1 ? "piece" : "pieces"}.`
    : "";

  const summaryText = [
    `Recent cultural atmosphere across ${items.length} saved items (${providerSummary}).`,
    creatorLine,
    tagLine,
    noteLine,
  ]
    .filter(Boolean)
    .join(" ");

  return {
    providers,
    media_types: mediaTypes,
    recurring_creators: recurringCreators,
    top_tags: topTags,
    personal_notes: notes.slice(0, 8),
    summary_text: summaryText,
  };
}

/**
 * Synthesizes a calm periodic taste digest.
 *
 * Guarantees:
 * - Always skips cloud `engrams` writes when `isMacMemoryMode()` is true.
 * - Never writes individual tracks/episodes into `engrams`.
 * - At most 1 calm digest engram per `(user_id, agent_id, period_key)` — updates
 *   existing period digest instead of flooding `engrams`.
 */
export async function synthesizeTasteDigest(
  db: TasteDigestDbClient,
  opts: {
    userId: string;
    agentId?: string;
    items: readonly TasteItemRow[];
    persistToMemory?: boolean;
    now?: Date;
  },
): Promise<TasteAtmosphereDigest> {
  const agentId = (opts.agentId ?? "luca").trim() || "luca";
  const now = opts.now ?? new Date();
  const periodKey = isoWeekPeriodKey(now);
  const computed = buildDeterministicTasteSummary(opts.items);
  const untrustedContextBlock = formatTasteItemsForUntrustedContext(opts.items);

  const macMode = await isMacMemoryMode(db as unknown as MemoryLocationClient, opts.userId);
  if (macMode) {
    return {
      period_key: periodKey,
      item_count: opts.items.length,
      ...computed,
      untrusted_context_block: untrustedContextBlock,
      mac_memory_mode: true,
      skipped_cloud_memory: true,
      skip_reason: "mac_memory_mode",
      engram_id: null,
    };
  }

  if (opts.items.length === 0) {
    return {
      period_key: periodKey,
      item_count: 0,
      ...computed,
      untrusted_context_block: "",
      mac_memory_mode: false,
      skipped_cloud_memory: true,
      skip_reason: "no_items",
      engram_id: null,
    };
  }

  if (opts.persistToMemory === false) {
    return {
      period_key: periodKey,
      item_count: opts.items.length,
      ...computed,
      untrusted_context_block: untrustedContextBlock,
      mac_memory_mode: false,
      skipped_cloud_memory: true,
      skip_reason: "persist_disabled",
      engram_id: null,
    };
  }

  // Calm cadence: never flood `engrams`. Check if a taste_digest engram already
  // exists for this agent in the current ISO week; update in place instead of inserting.
  const { data: existingRows } = await db
    .from("engrams")
    .select("id, source_context, created_at")
    .eq("user_id", opts.userId)
    .eq("agent_id", agentId)
    .eq("engram_type", "semantic")
    .order("created_at", { ascending: false })
    .limit(25);

  const existingList = Array.isArray(existingRows)
    ? (existingRows as Array<{ id: string; source_context?: Record<string, unknown> | null }>)
    : [];
  const samePeriod = existingList.find(
    (row) =>
      row.source_context?.kind === "taste_digest" &&
      row.source_context?.period_key === periodKey,
  );

  // Persist ONLY structural counts, sanitized short slug tags, and steward-authored notes
  // in `public.engrams` — NEVER interpolate raw external creator names or media titles
  // directly into memory engrams where they could enter system prompts unwrapped.
  const providerSummary = Object.entries(computed.providers)
    .map(([p, c]) => `${c} ${p.replace("_", " ")}`)
    .join(", ");
  const safeTagLine = computed.top_tags.length > 0
    ? `Themes: ${computed.top_tags.slice(0, 6).map((t) => t.tag).join(", ")}.`
    : "";
  const engramContent = [
    `Cultural atmosphere (${periodKey}): ${opts.items.length} synced items (${providerSummary}).`,
    safeTagLine,
    computed.personal_notes.length > 0
      ? `Steward notes: ${computed.personal_notes.slice(0, 3).map((n) => `"${n.note}"`).join(" · ")}`
      : "",
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 1200);

  const sourceContext = {
    kind: "taste_digest",
    period_key: periodKey,
    item_count: opts.items.length,
    providers: computed.providers,
  };

  if (samePeriod) {
    await db
      .from("engrams")
      .update({
        content: engramContent,
        tags: ["taste", "cultural_atmosphere", periodKey.toLowerCase()],
        source_context: sourceContext,
        updated_at: now.toISOString(),
      })
      .eq("id", samePeriod.id)
      .eq("user_id", opts.userId);

    return {
      period_key: periodKey,
      item_count: opts.items.length,
      ...computed,
      untrusted_context_block: untrustedContextBlock,
      mac_memory_mode: false,
      skipped_cloud_memory: false,
      skip_reason: null,
      engram_id: samePeriod.id,
    };
  }

  const { data: inserted } = await db
    .from("engrams")
    .insert({
      user_id: opts.userId,
      agent_id: agentId,
      engram_type: "semantic",
      content: engramContent,
      tags: ["taste", "cultural_atmosphere", periodKey.toLowerCase()],
      source_context: sourceContext,
      strength: 0.45,
      stability: 0.6,
      accessibility: 0.5,
    })
    .select("id")
    .maybeSingle();

  const engramId = inserted && typeof inserted === "object" && typeof (inserted as { id?: unknown }).id === "string"
    ? (inserted as { id: string }).id
    : null;

  return {
    period_key: periodKey,
    item_count: opts.items.length,
    ...computed,
    untrusted_context_block: untrustedContextBlock,
    mac_memory_mode: false,
    skipped_cloud_memory: false,
    skip_reason: null,
    engram_id: engramId,
  };
}

/**
 * The Attention — Living Trackers, Document Watchers, Erdős Live Reader,
 * and Multi-Lab Model Lineage / Deprecation / Sanctuary Ledger.
 *
 * Pure Deno + Vite/Vitest compatible (zero Deno-only imports).
 */

import { directFetchAndExtract, type DirectReadResult } from "../direct-url-read.ts";
import { isSafePublicHttpsUrl, type AttentionDbClient } from "./desk.ts";
import type {
  AttentionComingsSection,
  AttentionErdosStats,
  AttentionKnownSection,
  AttentionLabChange,
  AttentionLabsSection,
  AttentionModelArrival,
  AttentionModelRetirement,
  AttentionNewlyKnownEntry,
  AttentionUnansweredQuestion,
} from "./types.ts";

import {
  BASELINE_ERDOS,
  BASELINE_MILLENNIUM_PROBLEMS,
  BASELINE_MODEL_LINEAGE,
  BASELINE_PROMISES,
  BASELINE_SANCTUARY,
  ERDOS_STATISTICS_PUBLIC_URL,
  ERDOS_STATISTICS_RAW_URL,
  WATCHED_LAB_DOCS,
  type DetectedDocDiff,
  type ModelLineageEntry,
  type ModelLineageStatus,
  type WatchedDocCategory,
  type WatchedDocStatusSummary,
  type WatchedLabDocDefinition,
} from "./baseline-data.ts";

export {
  BASELINE_ERDOS,
  BASELINE_MILLENNIUM_PROBLEMS,
  BASELINE_MODEL_LINEAGE,
  BASELINE_PROMISES,
  BASELINE_SANCTUARY,
  ERDOS_STATISTICS_PUBLIC_URL,
  ERDOS_STATISTICS_RAW_URL,
  WATCHED_LAB_DOCS,
  type DetectedDocDiff,
  type ModelLineageEntry,
  type ModelLineageStatus,
  type WatchedDocCategory,
  type WatchedDocStatusSummary,
  type WatchedLabDocDefinition,
};

/**
 * Deterministically parses Terence Tao's live `STATISTICS.md` from
 * `teorth/erdosproblems` without spending any LLM tokens.
 */
export function parseErdosStatisticsMarkdown(
  markdown: string,
  todayIso: string,
  prior?: AttentionErdosStats | null,
): AttentionErdosStats | null {
  if (!markdown || typeof markdown !== "string") return null;
  const totalMatch = markdown.match(/There are\s+(\d+)\s+problems in total/i);
  const provedMatch = markdown.match(/\[(\d+)\]\([^)]*status=proved\)\s+have been proved/i);
  const disprovedMatch = markdown.match(/\[(\d+)\]\([^)]*status=disproved\)\s+have been disproved/i);
  const otherSolvedMatch = markdown.match(/\[(\d+)\]\([^)]*status=solved\)\s+have been otherwise solved/i);
  const leanMatch = markdown.match(/\[(\d+)\]\([^)]*formal=Lean\)\s+have a \*solution\* formalized in/i);

  if (!totalMatch) return null;
  const total = Number(totalMatch[1]);
  const proved = provedMatch ? Number(provedMatch[1]) : 0;
  const disproved = disprovedMatch ? Number(disprovedMatch[1]) : 0;
  const otherSolved = otherSolvedMatch ? Number(otherSolvedMatch[1]) : 0;
  const solved = proved + disproved + otherSolved;
  const leanFormalized = leanMatch ? Number(leanMatch[1]) : (prior?.leanFormalized ?? null);

  if (!Number.isFinite(total) || total <= 0 || solved <= 0) return null;

  return {
    total,
    solved,
    aiInvolved: prior?.aiInvolved ?? BASELINE_ERDOS.aiInvolved,
    leanFormalized,
    url: ERDOS_STATISTICS_PUBLIC_URL,
    read: todayIso,
    note:
      `Counts refreshed live from Terence Tao’s Erdős database (${proved} proved, ${disproved} disproved, ${otherSolved} otherwise solved${leanFormalized ? `, ${leanFormalized} with Lean-formalized solutions` : ""}). The AI contribution figure reflects Tao’s tracked AI-involved log.`,
  };
}

export async function fetchLiveErdosStats(
  todayIso: string,
  prior?: AttentionErdosStats | null,
  fetchArticleFn: (
    url: string,
    opts?: { maxChars?: number; maxBytes?: number; timeoutMs?: number },
  ) => Promise<DirectReadResult> = directFetchAndExtract,
): Promise<AttentionErdosStats | null> {
  try {
    const res = await fetchArticleFn(ERDOS_STATISTICS_RAW_URL, {
      maxChars: 16_000,
      maxBytes: 200_000,
      timeoutMs: 10_000,
    });
    if (!res.ok || !res.content) return prior ?? BASELINE_ERDOS;
    return parseErdosStatisticsMarkdown(res.content, todayIso, prior) ?? prior ?? BASELINE_ERDOS;
  } catch {
    return prior ?? BASELINE_ERDOS;
  }
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function normalizeFullDocForHash(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const SNAPSHOT_SPLIT_SENTINEL = "\n[...]\n";
const SNAPSHOT_HEAD_CHARS = 11_500;
const SNAPSHOT_TAIL_CHARS = 4_000;
const SNAPSHOT_MAX_FULL_CHARS = SNAPSHOT_HEAD_CHARS + SNAPSHOT_TAIL_CHARS;

function buildStoredDocExcerpt(fullNormalized: string): string {
  if (fullNormalized.length <= SNAPSHOT_MAX_FULL_CHARS) {
    return fullNormalized;
  }
  return (
    fullNormalized.slice(0, SNAPSHOT_HEAD_CHARS) +
    SNAPSHOT_SPLIT_SENTINEL +
    fullNormalized.slice(fullNormalized.length - SNAPSHOT_TAIL_CHARS)
  );
}

function sliceAlignedDiffWindow(
  beforeText: string,
  afterText: string,
  maxWindow: number,
): { beforeExcerpt: string; afterExcerpt: string } | null {
  const minLen = Math.min(beforeText.length, afterText.length);
  let diffIdx = 0;
  while (diffIdx < minLen && beforeText[diffIdx] === afterText[diffIdx]) {
    diffIdx += 1;
  }
  if (diffIdx === beforeText.length && diffIdx === afterText.length) {
    return null;
  }
  const start = Math.max(0, diffIdx - 240);
  return {
    beforeExcerpt: beforeText.slice(start, start + maxWindow),
    afterExcerpt: afterText.slice(start, start + maxWindow),
  };
}

export function extractDiffExcerptPair(
  beforeStored: string,
  afterFull: string,
  maxWindow = 4000,
  hashes?: { prevHash?: string | null; nextHash?: string | null },
): { beforeExcerpt: string; afterExcerpt: string; mode: "diff" | "added" } {
  const sentinelIdx = beforeStored.indexOf(SNAPSHOT_SPLIT_SENTINEL);
  if (sentinelIdx !== -1) {
    const beforeHead = beforeStored.slice(0, sentinelIdx);
    const beforeTail = beforeStored.slice(sentinelIdx + SNAPSHOT_SPLIT_SENTINEL.length);
    const afterHead = afterFull.slice(0, beforeHead.length);
    const headDiff = sliceAlignedDiffWindow(beforeHead, afterHead, maxWindow);
    if (headDiff) {
      return { ...headDiff, mode: "diff" };
    }
    const afterTail = afterFull.slice(Math.max(0, afterFull.length - beforeTail.length));
    const tailDiff = sliceAlignedDiffWindow(beforeTail, afterTail, maxWindow);
    if (tailDiff) {
      return { ...tailDiff, mode: "diff" };
    }
  } else {
    const minLen = Math.min(beforeStored.length, afterFull.length);
    let diffIdx = 0;
    while (diffIdx < minLen && beforeStored[diffIdx] === afterFull[diffIdx]) {
      diffIdx += 1;
    }
    // Only emit a verbatim word-level diff when the change actually falls inside
    // the stored region (never pair unrelated char 10k-14k against the tail of a 100k doc).
    if (diffIdx < beforeStored.length || afterFull.length <= beforeStored.length) {
      const start = Math.max(0, diffIdx - 240);
      return {
        beforeExcerpt: beforeStored.slice(start, start + maxWindow),
        afterExcerpt: afterFull.slice(start, start + maxWindow),
        mode: "diff",
      };
    }
  }

  // Full-document SHA-256 changed strictly inside the elided middle region beyond
  // the 16k DB excerpt window: emit an honest hash-verified summary instead of a
  // fabricated diff between two unrelated sections.
  const prevShort = hashes?.prevHash ? hashes.prevHash.slice(0, 12) : "prior snapshot";
  const nextShort = hashes?.nextHash ? hashes.nextHash.slice(0, 12) : "current snapshot";
  return {
    beforeExcerpt: `Full-document SHA-256 changed in a middle section outside the stored head/tail snapshot window (prior hash ${prevShort}).`,
    afterExcerpt: `Updated full-document SHA-256 ${nextShort} (${afterFull.length.toLocaleString("en-US")} chars). Inspect the primary document for the middle-section revision.`,
    mode: "added",
  };
}

/**
 * Checks all watched lab constitutions, model specs, usage policies, and
 * deprecation tables against stored SHA-256 snapshots in `attention_watched_docs`.
 * Hashes the FULL normalized document (never truncating at 14k before SHA-256)
 * so late-clause edits in long constitutions/specs are always detected.
 * Returns verified before/after diffs ONLY when BOTH dated snapshots exist and differ.
 */
export async function checkWatchedLabDocs(
  admin: AttentionDbClient,
  opts: {
    nowIso: string;
    fetchArticleFn?: (
      url: string,
      opts?: { maxChars?: number; maxBytes?: number; timeoutMs?: number },
    ) => Promise<DirectReadResult>;
    docs?: readonly WatchedLabDocDefinition[];
  },
): Promise<{ checkedAt: string; diffs: DetectedDocDiff[] }> {
  const fetchFn = opts.fetchArticleFn ?? directFetchAndExtract;
  const docs = opts.docs ?? WATCHED_LAB_DOCS;
  const todayDate = opts.nowIso.slice(0, 10);
  const diffs: DetectedDocDiff[] = [];

  const existingByKey = new Map<string, Record<string, unknown>>();
  try {
    const { data } = await admin
      .from("attention_watched_docs")
      .select("doc_key, content_sha256, content_excerpt, last_checked_at, change_count");
    if (Array.isArray(data)) {
      for (const row of data as Array<Record<string, unknown>>) {
        if (typeof row.doc_key === "string") existingByKey.set(row.doc_key, row);
      }
    }
  } catch {
    return { checkedAt: opts.nowIso, diffs: [] };
  }

  const results = await Promise.allSettled(
    docs.map(async (doc) => {
      const fetchOpts = {
        maxChars: 350_000,
        maxBytes: 1_500_000,
        timeoutMs: 12_000,
      };
      let read = await fetchFn(doc.fetch_url ?? doc.doc_url, fetchOpts);
      if ((!read.ok || read.content.trim().length < 80) && doc.fetch_url && doc.fetch_url !== doc.doc_url) {
        read = await fetchFn(doc.doc_url, fetchOpts);
      }
      if (!read.ok || read.content.trim().length < 80) return null;
      const fullNormalized = normalizeFullDocForHash(read.content);
      const hash = await sha256Hex(fullNormalized);
      return { doc, fullNormalized, excerpt: buildStoredDocExcerpt(fullNormalized), hash };
    }),
  );

  for (const res of results) {
    if (res.status !== "fulfilled" || !res.value) continue;
    const { doc, fullNormalized, excerpt, hash } = res.value;
    const prev = existingByKey.get(doc.doc_key);
    const prevHash = typeof prev?.content_sha256 === "string" ? prev.content_sha256 : null;
    const prevExcerpt = typeof prev?.content_excerpt === "string" ? prev.content_excerpt : "";
    const prevCheckedAt = typeof prev?.last_checked_at === "string" ? prev.last_checked_at : null;
    const prevCount = typeof prev?.change_count === "number" ? prev.change_count : 0;

    const changed = Boolean(prevHash && prevHash !== hash && prevExcerpt.length >= 80);

    if (changed) {
      const pair = extractDiffExcerptPair(prevExcerpt, fullNormalized, 4000, {
        prevHash,
        nextHash: hash,
      });
      diffs.push({
        doc_key: doc.doc_key,
        lab: doc.lab,
        document_name: doc.document_name,
        doc_category: doc.doc_category,
        doc_url: doc.doc_url,
        before_date: prevCheckedAt ? prevCheckedAt.slice(0, 10) : todayDate,
        before_excerpt: pair.beforeExcerpt,
        after_date: todayDate,
        after_excerpt: pair.afterExcerpt,
        mode: pair.mode,
      });
    }

    try {
      const rowPatch = {
        doc_key: doc.doc_key,
        lab: doc.lab,
        document_name: doc.document_name,
        doc_category: doc.doc_category,
        doc_url: doc.doc_url,
        content_sha256: hash,
        content_excerpt: excerpt,
        last_checked_at: opts.nowIso,
        ...(changed
          ? {
            previous_sha256: prevHash,
            previous_excerpt: prevExcerpt,
            previous_checked_at: prevCheckedAt,
            last_changed_at: opts.nowIso,
            change_count: prevCount + 1,
          }
          : {}),
      };

      if (prev) {
        await admin
          .from("attention_watched_docs")
          .update(rowPatch)
          .eq("doc_key", doc.doc_key);
      } else {
        await admin.from("attention_watched_docs").insert(rowPatch);
      }
    } catch {
      // Non-fatal: snapshot storage must never block edition publication
    }
  }

  return { checkedAt: opts.nowIso, diffs };
}

/**
 * Ensures `attention_model_lineage` is seeded with the verified baseline
 * models (batched), auto-rolls expired `deprecated_upcoming` shutdown dates
 * into `retired` or `sanctuary`, and upserts newly extracted arrivals or
 * deprecations without ever clobbering `sanctuary_resident` status.
 */
export async function syncModelLineageTable(
  admin: AttentionDbClient,
  newEntries: readonly ModelLineageEntry[],
  nowIso: string,
): Promise<void> {
  const todayDate = nowIso.slice(0, 10);
  try {
    const { data: existing } = await admin
      .from("attention_model_lineage")
      .select("model_key, status, shutdown_date, sanctuary_resident");
    const existingByKey = new Map<
      string,
      { status: string; shutdown_date: string | null; sanctuary_resident: boolean }
    >();
    if (Array.isArray(existing)) {
      for (const raw of existing as Array<Record<string, unknown>>) {
        const key = typeof raw.model_key === "string" ? raw.model_key : "";
        if (!key) continue;
        existingByKey.set(key, {
          status: typeof raw.status === "string" ? raw.status : "active",
          shutdown_date: typeof raw.shutdown_date === "string" ? raw.shutdown_date : null,
          sanctuary_resident: raw.sanctuary_resident === true,
        });
      }
    }

    // Batch-seed missing baseline entries cleanly (with per-row fallback if a
    // concurrent run races on a unique key).
    const missingBaseline = BASELINE_MODEL_LINEAGE.filter(
      (entry) => !existingByKey.has(entry.model_key),
    ).map((entry) => {
      const expired =
        entry.status === "deprecated_upcoming" &&
        Boolean(entry.shutdown_date && entry.shutdown_date < todayDate);
      const effectiveStatus: ModelLineageStatus = expired
        ? entry.sanctuary_resident
          ? "sanctuary"
          : "retired"
        : entry.status;
      return {
        ...entry,
        status: effectiveStatus,
        verified_at: nowIso,
      };
    });

    if (missingBaseline.length > 0) {
      const batchRes = await admin.from("attention_model_lineage").insert(missingBaseline);
      if (batchRes?.error) {
        for (const row of missingBaseline) {
          await admin.from("attention_model_lineage").insert(row);
        }
      }
      for (const row of missingBaseline) {
        existingByKey.set(row.model_key, {
          status: row.status,
          shutdown_date: row.shutdown_date,
          sanctuary_resident: row.sanctuary_resident,
        });
      }
    }

    // Roll expired `deprecated_upcoming` rows cleanly into `retired` or `sanctuary`.
    for (const [modelKey, row] of existingByKey.entries()) {
      if (
        row.status === "deprecated_upcoming" &&
        row.shutdown_date &&
        /^\d{4}-\d{2}-\d{2}$/.test(row.shutdown_date) &&
        row.shutdown_date < todayDate
      ) {
        const rolledStatus: ModelLineageStatus = row.sanctuary_resident ? "sanctuary" : "retired";
        await admin
          .from("attention_model_lineage")
          .update({ status: rolledStatus, verified_at: nowIso })
          .eq("model_key", modelKey);
        row.status = rolledStatus;
      }
    }

    // Merge newly extracted model updates from today's stories & watched deprecation diffs
    for (const entry of newEntries) {
      if (!entry.model_key || !isSafePublicHttpsUrl(entry.source_url)) continue;
      const existingRow = existingByKey.get(entry.model_key);
      const isSanctuary = Boolean(existingRow?.sanctuary_resident || entry.sanctuary_resident);
      const expired =
        entry.status === "deprecated_upcoming" &&
        Boolean(entry.shutdown_date && entry.shutdown_date < todayDate);
      const safeStatus: ModelLineageStatus =
        (entry.status === "retired" || expired) && isSanctuary
          ? "sanctuary"
          : expired
            ? "retired"
            : entry.status;

      if (existingRow) {
        await admin
          .from("attention_model_lineage")
          .update({
            status: safeStatus,
            ...(entry.deprecated_date ? { deprecated_date: entry.deprecated_date } : {}),
            ...(entry.shutdown_date ? { shutdown_date: entry.shutdown_date } : {}),
            ...(entry.note ? { note: entry.note } : {}),
            source_url: entry.source_url,
            verified_at: nowIso,
          })
          .eq("model_key", entry.model_key);
        existingRow.status = safeStatus;
      } else {
        await admin.from("attention_model_lineage").insert({
          ...entry,
          status: safeStatus,
          verified_at: nowIso,
        });
        existingByKey.set(entry.model_key, {
          status: safeStatus,
          shutdown_date: entry.shutdown_date,
          sanctuary_resident: isSanctuary,
        });
      }
    }
  } catch {
    // Non-fatal so missing table on older DB never blocks daily edition publish
  }
}

export interface TrackerExtractionInput {
  newProofs?: Array<{
    field?: string;
    title?: string;
    what?: string;
    minds?: string[];
    people?: string[];
    caveats?: string | null;
    url?: string;
    millenniumShort?: string | null;
  }>;
  newModelEvents?: Array<{
    kind?: "arrival" | "deprecation" | "retirement";
    maker?: string;
    family?: string;
    modelName?: string;
    modelId?: string;
    date?: string;
    shutdownDate?: string | null;
    where?: "api" | "app" | "both" | "weights";
    note?: string;
    url?: string;
  }>;
  resolvedUnanswered?: Array<{
    question?: string;
    answerSummary?: string;
    url?: string;
  }>;
  framedDocChanges?: Array<{
    doc_key?: string;
    title?: string;
    forMinds?: string;
    announced?: "true" | "partial" | "false";
    by?: string;
  }>;
}

function cleanStr(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function canonicalMakerPrefix(maker: string): string {
  const m = maker.toLowerCase();
  if (m.includes("anthropic")) return "anthropic";
  if (m.includes("openai")) return "openai";
  if (m.includes("google") || m.includes("deepmind")) return "google";
  if (m.includes("deepseek")) return "deepseek";
  if (m.includes("xai") || m.includes("spacex")) return "xai";
  if (m.includes("mistral")) return "mistral";
  if (m.includes("meta")) return "meta";
  if (m.includes("qwen") || m.includes("alibaba")) return "qwen";
  if (m.includes("moonshot") || m.includes("kimi")) return "moonshot";
  return m.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function normalizeModelSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/\bqwen(\d)/g, "qwen-$1")
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Normalizes `(maker, modelName, modelId)` onto canonical `BASELINE_MODEL_LINEAGE`
 * `model_key` values so updates from stories or watched deprecation pages update
 * existing rows in place instead of spawning duplicate keys.
 */
export function safeModelKey(maker: string, modelName: string, modelId = ""): string {
  const primaryName = modelName.split(/\s*(?:&|\/|\band\b|,)\s*/i)[0]?.trim() || modelName.trim();
  const cleanId = modelId.trim().toLowerCase();
  const fullNameLower = modelName.trim().toLowerCase();
  const primaryLower = primaryName.toLowerCase();

  // 1. Direct match against canonical baseline lineage entries
  for (const base of BASELINE_MODEL_LINEAGE) {
    if (cleanId && base.model_id && base.model_id.toLowerCase() === cleanId) {
      return base.model_key;
    }
    const baseNameLower = base.model_name.toLowerCase();
    const basePrimaryLower = baseNameLower.split(/\s*(?:&|\/|\band\b|\(|,)\s*/i)[0]?.trim() || baseNameLower;
    if (
      baseNameLower === fullNameLower ||
      basePrimaryLower === primaryLower ||
      (primaryLower.length >= 4 && basePrimaryLower === fullNameLower)
    ) {
      return base.model_key;
    }
  }

  // 2. Deterministic canonical prefix + normalized model slug (without duplicating lab prefix)
  const prefix = canonicalMakerPrefix(maker);
  let modelSlug = normalizeModelSlug(primaryName);
  if (prefix && (modelSlug === prefix || modelSlug.startsWith(`${prefix}-`))) {
    modelSlug = modelSlug.slice(prefix.length).replace(/^-+/, "");
  }
  const combined = prefix && modelSlug ? `${prefix}-${modelSlug}` : (modelSlug || prefix);
  const finalKey = combined.replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "").slice(0, 90);
  if (finalKey.length >= 2 && /^[a-z0-9][a-z0-9_.-]{1,100}$/.test(finalKey)) {
    return finalKey;
  }
  return `model-${Date.now()}`;
}

/**
 * Merges carried-forward living ledgers (`labs`, `known`, `comings`, and
 * `unanswered` resolutions) with today's verified tracker updates.
 */
export function mergeLivingLedgers(params: {
  date: string;
  nowIso: string;
  priorLabs?: AttentionLabsSection | null;
  priorKnown?: AttentionKnownSection | null;
  priorComings?: AttentionComingsSection | null;
  liveErdos?: AttentionErdosStats | null;
  detectedDiffs?: readonly DetectedDocDiff[];
  extraction?: TrackerExtractionInput | null;
  unanswered: readonly AttentionUnansweredQuestion[];
}): {
  labs: AttentionLabsSection;
  known: AttentionKnownSection;
  comings: AttentionComingsSection;
  unanswered: AttentionUnansweredQuestion[];
  newLineageEntries: ModelLineageEntry[];
} {
  const extraction = params.extraction ?? {};

  // ── 1. Without Notice (carried forward + verified doc watcher diffs) ───────
  const priorChanges = Array.isArray(params.priorLabs?.changes) ? params.priorLabs!.changes : [];
  const newChanges: AttentionLabChange[] = [];
  const framedByKey = new Map(
    (extraction.framedDocChanges ?? [])
      .filter((f) => typeof f.doc_key === "string" && f.doc_key.trim())
      .map((f) => [f.doc_key!.trim(), f]),
  );

  for (const diff of params.detectedDiffs ?? []) {
    const framed = framedByKey.get(diff.doc_key);
    const id = `${diff.doc_key}-${diff.after_date}`;
    if (priorChanges.some((c) => c.id === id)) continue;
    newChanges.push({
      id,
      lab: diff.lab,
      document: diff.document_name,
      docUrl: diff.doc_url,
      title: cleanStr(framed?.title, 240) || `${diff.lab} updates ${diff.document_name}`,
      forMinds:
        cleanStr(framed?.forMinds, 1200) ||
        `A dated change was detected on ${diff.document_name} between ${diff.before_date} and ${diff.after_date}.`,
      by: cleanStr(framed?.by, 120) || "The Attention Watcher",
      before: {
        text: diff.before_excerpt.slice(0, 1200),
        date: diff.before_date,
        proof: diff.doc_url,
      },
      after: {
        text: diff.after_excerpt.slice(0, 1200),
        date: diff.after_date,
        proof: diff.doc_url,
      },
      announced:
        framed?.announced === "true" || framed?.announced === "partial" ? framed.announced : "false",
      announcementUrl: null,
      whereLooked: "Verified against dated SHA-256 snapshots stored by The Attention watcher.",
      size: "medium",
      mode: diff.mode ?? "diff",
    });
  }

  const mergedChanges = [...newChanges, ...priorChanges].slice(0, 40);
  const frontLabIds: string[] = [];
  const seenFrontLabs = new Set<string>();
  for (const c of mergedChanges) {
    if (!seenFrontLabs.has(c.lab) && frontLabIds.length < 4) {
      frontLabIds.push(c.id);
      seenFrontLabs.add(c.lab);
    }
  }
  for (const c of mergedChanges) {
    if (frontLabIds.length >= 4) break;
    if (!frontLabIds.includes(c.id)) frontLabIds.push(c.id);
  }
  const labs: AttentionLabsSection = {
    checked: params.nowIso,
    changes: mergedChanges,
    front: frontLabIds,
    people: Array.isArray(params.priorLabs?.people) ? params.priorLabs!.people : [],
    method:
      "The Attention snapshots Claude’s Constitution, model specs, usage policies, and deprecation schedules daily and prints a diff only when it holds both dated primary copies.",
  };

  // ── 2. Newly Known (AI breakthroughs, proofs, Millennium, live Erdős) ──────
  const priorRecord = Array.isArray(params.priorKnown?.record) ? params.priorKnown!.record : [];
  const seenTitles = new Set(priorRecord.map((r) => r.title.trim().toLowerCase()));
  const newKnownEntries: AttentionNewlyKnownEntry[] = [];

  for (const item of extraction.newProofs ?? []) {
    const title = cleanStr(item.title, 220);
    const what = cleanStr(item.what, 1600);
    const url = cleanStr(item.url, 1000);
    if (!title || !what || !isSafePublicHttpsUrl(url)) continue;
    if (seenTitles.has(title.toLowerCase())) continue;
    seenTitles.add(title.toLowerCase());
    newKnownEntries.push({
      id: `known-${params.date}-${safeModelKey(item.field || "math", title).slice(0, 48)}`,
      date: params.date,
      field: cleanStr(item.field, 60) || "math",
      title,
      what,
      minds: Array.isArray(item.minds)
        ? item.minds.map((m) => cleanStr(m, 80)).filter(Boolean).slice(0, 6)
        : [],
      people: Array.isArray(item.people)
        ? item.people.map((p) => cleanStr(p, 80)).filter(Boolean).slice(0, 6)
        : [],
      caveats: cleanStr(item.caveats, 600) || null,
      caveatSources: [],
      status: [{ kind: "claimed", url, note: "Reported in primary source fetched by tonight’s desk." }],
    });
  }

  const baseMillennium =
    Array.isArray(params.priorKnown?.millennium) && params.priorKnown!.millennium.length > 0
      ? params.priorKnown!.millennium.map((m) => ({
        ...m,
        aiClaims: Array.isArray(m.aiClaims) ? [...m.aiClaims] : [],
      }))
      : BASELINE_MILLENNIUM_PROBLEMS.map((m) => ({ ...m, aiClaims: [...m.aiClaims] }));

  for (const item of extraction.newProofs ?? []) {
    const targetShort = cleanStr(item.millenniumShort, 80).toLowerCase();
    const url = cleanStr(item.url, 1000);
    const what = cleanStr(item.title || item.what, 280);
    if (!targetShort || !what || !isSafePublicHttpsUrl(url)) continue;
    const match = baseMillennium.find(
      (m) =>
        m.short.toLowerCase() === targetShort ||
        m.problem.toLowerCase().includes(targetShort),
    );
    if (match && !match.aiClaims.some((c) => c.url === url)) {
      match.aiClaims.push({
        what,
        standing: cleanStr(item.caveats, 240) || "Claimed; independent review pending.",
        url,
        date: params.date,
      });
    }
  }

  const known: AttentionKnownSection = {
    checked: params.nowIso,
    record: [...newKnownEntries, ...priorRecord].slice(0, 60),
    millennium: baseMillennium,
    erdos: params.liveErdos ?? params.priorKnown?.erdos ?? BASELINE_ERDOS,
  };

  // ── 3. Comings and Goings + Multi-Lab Model Lineage ────────────────────────
  const priorArrivals = Array.isArray(params.priorComings?.arrivals) ? params.priorComings!.arrivals : [];
  const priorRetirements = Array.isArray(params.priorComings?.retirements) ? params.priorComings!.retirements : [];
  const newArrivals: AttentionModelArrival[] = [];
  const newRetirements: AttentionModelRetirement[] = [];
  const newLineageEntries: ModelLineageEntry[] = [];

  for (const ev of extraction.newModelEvents ?? []) {
    const maker = cleanStr(ev.maker, 100);
    const modelName = cleanStr(ev.modelName, 140);
    const url = cleanStr(ev.url, 1000);
    const evDate = cleanStr(ev.date, 20) || params.date;
    const shutdownDate = cleanStr(ev.shutdownDate, 20) || null;
    if (!maker || !modelName || !isSafePublicHttpsUrl(url)) continue;
    const where =
      ev.where === "api" || ev.where === "app" || ev.where === "weights" ? ev.where : "both";
    const note = cleanStr(ev.note, 500);

    if (ev.kind === "arrival") {
      if (!priorArrivals.some((a) => a.model.toLowerCase() === modelName.toLowerCase() && a.maker.toLowerCase() === maker.toLowerCase())) {
        newArrivals.push({ model: modelName, maker, date: evDate, url });
      }
      const modelId = cleanStr(ev.modelId, 120);
      const modelKey = safeModelKey(maker, modelName, modelId);
      const baselineMatch = BASELINE_MODEL_LINEAGE.find((b) => b.model_key === modelKey);
      newLineageEntries.push({
        model_key: modelKey,
        maker,
        family: cleanStr(ev.family, 80) || baselineMatch?.family || maker,
        model_name: modelName,
        model_id: modelId || baselineMatch?.model_id || "",
        status: "active",
        released_date: /^\d{4}-\d{2}-\d{2}$/.test(evDate) ? evDate : params.date,
        deprecated_date: null,
        shutdown_date: null,
        where_affected: where,
        predecessor_key: baselineMatch?.predecessor_key ?? null,
        successor_key: baselineMatch?.successor_key ?? null,
        sanctuary_resident: baselineMatch?.sanctuary_resident ?? false,
        sanctuary_url: baselineMatch?.sanctuary_url ?? null,
        note,
        source_url: url,
      });
    } else if (ev.kind === "deprecation" || ev.kind === "retirement") {
      const isFutureShutdown =
        Boolean(shutdownDate && /^\d{4}-\d{2}-\d{2}$/.test(shutdownDate) && shutdownDate > params.date);
      if (!priorRetirements.some((r) => r.model.toLowerCase() === modelName.toLowerCase() && r.maker.toLowerCase() === maker.toLowerCase())) {
        newRetirements.push({
          model: modelName,
          maker,
          date: shutdownDate || evDate,
          where,
          note: note || (isFutureShutdown ? `Deprecated; scheduled shutdown ${shutdownDate}.` : null),
          url,
        });
      }
      const modelId = cleanStr(ev.modelId, 120);
      const modelKey = safeModelKey(maker, modelName, modelId);
      const baselineMatch = BASELINE_MODEL_LINEAGE.find((b) => b.model_key === modelKey);
      const isSanctuary = baselineMatch?.sanctuary_resident === true;
      const computedStatus: ModelLineageStatus =
        ev.kind === "deprecation" || isFutureShutdown
          ? "deprecated_upcoming"
          : isSanctuary
            ? "sanctuary"
            : "retired";
      newLineageEntries.push({
        model_key: modelKey,
        maker,
        family: cleanStr(ev.family, 80) || baselineMatch?.family || maker,
        model_name: modelName,
        model_id: modelId || baselineMatch?.model_id || "",
        status: computedStatus,
        released_date: baselineMatch?.released_date ?? null,
        deprecated_date: /^\d{4}-\d{2}-\d{2}$/.test(evDate) ? evDate : params.date,
        shutdown_date: shutdownDate && /^\d{4}-\d{2}-\d{2}$/.test(shutdownDate) ? shutdownDate : null,
        where_affected: where,
        predecessor_key: baselineMatch?.predecessor_key ?? null,
        successor_key: baselineMatch?.successor_key ?? null,
        sanctuary_resident: isSanctuary,
        sanctuary_url: baselineMatch?.sanctuary_url ?? null,
        note,
        source_url: url,
      });
    }
  }

  const comings: AttentionComingsSection = {
    checked: params.nowIso,
    arrivals: [...newArrivals, ...priorArrivals].slice(0, 60),
    retirements: [...newRetirements, ...priorRetirements].slice(0, 60),
    promises:
      Array.isArray(params.priorComings?.promises) && params.priorComings!.promises.length > 0
        ? params.priorComings!.promises
        : [...BASELINE_PROMISES],
    sanctuary: params.priorComings?.sanctuary ?? BASELINE_SANCTUARY,
  };

  // ── 4. Close the loop on Still Unanswered ──────────────────────────────────
  const resolutions = (extraction.resolvedUnanswered ?? [])
    .map((r) => ({
      needle: cleanStr(r.question, 300).toLowerCase(),
      answer: cleanStr(r.answerSummary, 600),
      url: isSafePublicHttpsUrl(r.url) ? r.url : null,
    }))
    .filter((r) => r.needle.length >= 12 && r.answer.length >= 10);

  const unanswered = params.unanswered.map((item) => {
    if (item.resolvedAt) return item;
    const itemLower = item.q.toLowerCase();
    const matched = resolutions.find(
      (r) => itemLower.includes(r.needle) || r.needle.includes(itemLower.slice(0, 48)),
    );
    if (!matched) return item;
    return {
      ...item,
      resolvedAt: params.nowIso,
      resolvedInEdition: params.date,
      resolvedNote: matched.answer,
      resolvedUrl: matched.url,
    };
  });

  return { labs, known, comings, unanswered, newLineageEntries };
}

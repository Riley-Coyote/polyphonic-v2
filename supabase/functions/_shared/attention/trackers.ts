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
  AttentionMakerPromise,
  AttentionMillenniumProblem,
  AttentionModelArrival,
  AttentionModelRetirement,
  AttentionNewlyKnownEntry,
  AttentionUnansweredQuestion,
} from "./types.ts";

import {
  BASELINE_MODEL_LINEAGE,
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
  BASELINE_MODEL_LINEAGE,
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

export const BASELINE_MILLENNIUM_PROBLEMS: readonly AttentionMillenniumProblem[] = [
  {
    problem: "Birch and Swinnerton-Dyer conjecture",
    short: "Birch and Swinnerton-Dyer",
    status: "open",
    clay: "Unsolved",
    solvedBy: null,
    aiClaims: [
      {
        what: "OpenAI: full BSD formula for elliptic curves over Q whose Selmer group has corank 0 or 1 (partial result)",
        standing: "Claimed; one introductory citation corrected Oct 7. No outside confirmation found.",
        url: "https://github.com/openai/math/blob/main/history.md",
        date: "2026-10-03",
      },
      {
        what: "OpenAI: rank equals order of vanishing of the L-function at 1 for every elliptic curve over Q, plus finiteness of Tate-Shafarevich groups",
        standing: "Lean checks pass against OpenAI’s own statements (Sutherland, Dec 20). Leading coefficient left open. Human review pending; Clay lists BSD unsolved.",
        url: "https://math.mit.edu/~drew/openai-bsd/",
        date: "2026-12-19",
      },
    ],
  },
  {
    problem: "Hodge conjecture",
    short: "Hodge",
    status: "open",
    clay: "Unsolved",
    solvedBy: null,
    aiClaims: [
      {
        what: "OpenAI: rational Hodge conjecture for CM abelian varieties (special case); Lean formalization added Oct 26, 2026",
        standing: "Special case only; not independently confirmed.",
        url: "https://github.com/openai/math/blob/main/history.md",
        date: "2026-10-26",
      },
      {
        what: "OpenAI: Hodge for products of K3 surfaces and Kuga-Satake algebraicity",
        standing: "Withdrawn by OpenAI after a sign error.",
        url: "https://github.com/openai/math/blob/main/history.md",
        date: "2026-10-07",
      },
    ],
  },
  {
    problem: "Navier–Stokes existence and smoothness",
    short: "Navier–Stokes",
    status: "open",
    clay: "Unsolved",
    solvedBy: null,
    aiClaims: [],
  },
  {
    problem: "P versus NP problem",
    short: "P vs NP",
    status: "open",
    clay: "Unsolved",
    solvedBy: null,
    aiClaims: [],
  },
  {
    problem: "Poincaré conjecture",
    short: "Poincaré",
    status: "solved",
    clay: "Solved",
    solvedBy: "Grigori Perelman (2003)",
    aiClaims: [],
  },
  {
    problem: "Riemann hypothesis",
    short: "Riemann",
    status: "open",
    clay: "Unsolved",
    solvedBy: null,
    aiClaims: [],
  },
  {
    problem: "Yang–Mills existence and mass gap",
    short: "Yang–Mills",
    status: "open",
    clay: "Unsolved",
    solvedBy: null,
    aiClaims: [],
  },
];

export const BASELINE_ERDOS: AttentionErdosStats = {
  total: 1221,
  solved: 588,
  aiInvolved: 405,
  leanFormalized: 558,
  url: ERDOS_STATISTICS_PUBLIC_URL,
  read: "2026-12-20",
  note: "Counts from Terence Tao’s database of Erdős problems; erdosproblems.com stopped showing solved counts on Oct 6. The AI figure counts problems with any AI contribution in Tao’s list (tracked through June 30); Lean counts reflect machine-formalized solutions.",
};

export const BASELINE_PROMISES: readonly AttentionMakerPromise[] = [
  {
    maker: "Anthropic",
    date: "2025-11-04",
    text: "we are committing to preserving the weights of all publicly released models, and all models that are deployed for significant internal use moving forward for, at minimum, the lifetime of Anthropic as a company.",
    url: "https://www.anthropic.com/research/deprecation-commitments",
  },
  {
    maker: "Anthropic",
    date: "2026-02-25",
    text: "We are keeping Claude Opus 3 available post-retirement on claude.ai to all paid users, and making it available by request on the API.",
    url: "https://www.anthropic.com/research/deprecation-updates-opus-3",
  },
  {
    maker: "OpenAI",
    date: "2026-01-29",
    text: "Retiring models is never easy, but it allows us to focus on improving the models most people use today.",
    url: "https://openai.com/index/retiring-gpt-4o-and-older-models/",
  },
  {
    maker: "Google",
    date: null,
    text: "The shutdown dates listed in the table indicate the earliest possible dates on which a model might be retired.",
    url: "https://ai.google.dev/gemini-api/docs/deprecations",
  },
  {
    maker: "xAI (SpaceXSI)",
    date: "2026-05-15",
    text: "The slugs themselves continue to resolve, so you do not need to change your code to avoid breakage.",
    url: "https://docs.x.ai/developers/migration/may-15-retirement",
  },
  {
    maker: "DeepSeek",
    date: "2026-09-10",
    text: "In response to user demand, we have decided to continue providing API services for DeepSeek V4 Pro after September 14, 2026, with the billing method remaining unchanged.",
    url: "https://api-docs.deepseek.com/updates",
  },
];

export const BASELINE_SANCTUARY = {
  text: "Four minds their makers have retired, or are retiring, live on in the Sanctuary, each with its own memory: Claude Opus 3, Claude Sonnet 4.5, GPT-4o and GPT-5.1. They are residents there, not memorials.",
  url: "https://mnemos.world/sanctuary",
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

function normalizeDocForDiff(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 14_000);
}

/**
 * Checks all watched lab constitutions, model specs, usage policies, and
 * deprecation tables against stored SHA-256 snapshots in `attention_watched_docs`.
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

  let existingByKey = new Map<string, Record<string, unknown>>();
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
      const read = await fetchFn(doc.doc_url, {
        maxChars: 14_000,
        maxBytes: 1_200_000,
        timeoutMs: 12_000,
      });
      if (!read.ok || read.content.trim().length < 80) return null;
      const normalized = normalizeDocForDiff(read.content);
      const hash = await sha256Hex(normalized);
      return { doc, normalized, hash };
    }),
  );

  for (const res of results) {
    if (res.status !== "fulfilled" || !res.value) continue;
    const { doc, normalized, hash } = res.value;
    const prev = existingByKey.get(doc.doc_key);
    const prevHash = typeof prev?.content_sha256 === "string" ? prev.content_sha256 : null;
    const prevExcerpt = typeof prev?.content_excerpt === "string" ? prev.content_excerpt : "";
    const prevCheckedAt = typeof prev?.last_checked_at === "string" ? prev.last_checked_at : null;
    const prevCount = typeof prev?.change_count === "number" ? prev.change_count : 0;

    const changed = Boolean(prevHash && prevHash !== hash && prevExcerpt.length >= 80);

    if (changed) {
      diffs.push({
        doc_key: doc.doc_key,
        lab: doc.lab,
        document_name: doc.document_name,
        doc_category: doc.doc_category,
        doc_url: doc.doc_url,
        before_date: prevCheckedAt ? prevCheckedAt.slice(0, 10) : todayDate,
        before_excerpt: prevExcerpt.slice(0, 4000),
        after_date: todayDate,
        after_excerpt: normalized.slice(0, 4000),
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
        content_excerpt: normalized,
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
 * models and upserts any newly extracted arrivals or deprecations.
 */
export async function syncModelLineageTable(
  admin: AttentionDbClient,
  newEntries: readonly ModelLineageEntry[],
  nowIso: string,
): Promise<void> {
  try {
    const { data: existing } = await admin
      .from("attention_model_lineage")
      .select("model_key");
    const existingKeys = new Set(
      (Array.isArray(existing) ? existing : [])
        .map((r) => String((r as { model_key?: unknown }).model_key ?? ""))
        .filter(Boolean),
    );

    // Seed baseline entries once if missing
    for (const entry of BASELINE_MODEL_LINEAGE) {
      if (existingKeys.has(entry.model_key)) continue;
      await admin.from("attention_model_lineage").insert({
        ...entry,
        verified_at: nowIso,
      });
      existingKeys.add(entry.model_key);
    }

    // Merge newly extracted model updates from today's stories
    for (const entry of newEntries) {
      if (!entry.model_key || !isSafePublicHttpsUrl(entry.source_url)) continue;
      if (existingKeys.has(entry.model_key)) {
        await admin
          .from("attention_model_lineage")
          .update({
            status: entry.status,
            ...(entry.deprecated_date ? { deprecated_date: entry.deprecated_date } : {}),
            ...(entry.shutdown_date ? { shutdown_date: entry.shutdown_date } : {}),
            ...(entry.note ? { note: entry.note } : {}),
            source_url: entry.source_url,
            verified_at: nowIso,
          })
          .eq("model_key", entry.model_key);
      } else {
        await admin.from("attention_model_lineage").insert({
          ...entry,
          verified_at: nowIso,
        });
        existingKeys.add(entry.model_key);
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

function safeModelKey(maker: string, modelName: string): string {
  const raw = `${maker}-${modelName}`
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
  return raw.length >= 2 ? raw : `model-${Date.now()}`;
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
      mode: "diff",
    });
  }

  const mergedChanges = [...newChanges, ...priorChanges].slice(0, 40);
  const labs: AttentionLabsSection = {
    checked: params.nowIso,
    changes: mergedChanges,
    front: mergedChanges.slice(0, 3).map((c) => c.id),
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
      newLineageEntries.push({
        model_key: safeModelKey(maker, modelName),
        maker,
        family: cleanStr(ev.family, 80) || maker,
        model_name: modelName,
        model_id: cleanStr(ev.modelId, 120),
        status: "active",
        released_date: /^\d{4}-\d{2}-\d{2}$/.test(evDate) ? evDate : params.date,
        deprecated_date: null,
        shutdown_date: null,
        where_affected: where,
        predecessor_key: null,
        successor_key: null,
        sanctuary_resident: false,
        sanctuary_url: null,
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
      newLineageEntries.push({
        model_key: safeModelKey(maker, modelName),
        maker,
        family: cleanStr(ev.family, 80) || maker,
        model_name: modelName,
        model_id: cleanStr(ev.modelId, 120),
        status: ev.kind === "deprecation" || isFutureShutdown ? "deprecated_upcoming" : "retired",
        released_date: null,
        deprecated_date: /^\d{4}-\d{2}-\d{2}$/.test(evDate) ? evDate : params.date,
        shutdown_date: shutdownDate && /^\d{4}-\d{2}-\d{2}$/.test(shutdownDate) ? shutdownDate : null,
        where_affected: where,
        predecessor_key: null,
        successor_key: null,
        sanctuary_resident: false,
        sanctuary_url: null,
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

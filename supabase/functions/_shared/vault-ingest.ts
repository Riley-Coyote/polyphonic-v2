/**
 * Notes & Knowledge Vaults Ingestion Pipeline (Wave 2 — Team F, Cap #8).
 *
 * Security & privacy invariants:
 * 1. Calm SHA-256 deduplicated ingestion capped at `MAX_DOCS_PER_SYNC = 25`
 *    changed documents per sync cycle so large vaults never flood Mnemos.
 * 2. Extracts Markdown YAML frontmatter tags, inline `#tags`, and `[[wikilinks]]`.
 * 3. Explicitly skips locked / password-protected Apple Notes without storing
 *    any excerpt or engram.
 * 4. Checks `isMacMemoryMode()` (fails closed) and skips ALL cloud `engrams`
 *    writes in Mac mode while still recording the document index & local
 *    pickup metadata.
 * 5. Marks shared external pages `untrusted_shared = true`, wraps content in
 *    `<untrusted_external>`, and records a 24h rolling session taint.
 * 6. `forgetVaultMemories()` deletes ONLY the exact `engram_ids` linked to a
 *    vault's documents (strictly scoped by `user_id`), leaving all other
 *    memories completely untouched.
 */

import { sha256Hex } from "./external-vault/cipher.ts";
import { isMacMemoryMode, type MemoryLocationClient } from "./memory-location.ts";
import {
  recordUntrustedTaint,
  wrapUntrustedExternal,
  type TaintDbClient,
} from "./untrusted-input.ts";

export const MAX_DOCS_PER_SYNC = 25;
export const MAX_DOC_CONTENT_CHARS = 32_000;
export const EXCERPT_MAX_CHARS = 480;
export const MEMORY_BODY_MAX_CHARS = 3_500;

export type VaultProvider = "obsidian" | "notion" | "apple_notes";
export type VaultSyncMode = "manual" | "calm_daily" | "on_change";
export type VaultStatus =
  | "connected"
  | "syncing"
  | "paused"
  | "needs_reconnect"
  | "disconnected";

export interface KnowledgeVaultRow {
  id: string;
  user_id: string;
  agent_id: string;
  connection_id: string | null;
  provider: VaultProvider;
  label: string;
  external_vault_id: string | null;
  sync_mode: VaultSyncMode;
  scope_config: Record<string, unknown>;
  status: VaultStatus;
  last_synced_at: string | null;
  last_sync_cursor: string | null;
  doc_count: number;
  created_at: string;
  updated_at: string;
}

export interface VaultDocumentRow {
  id: string;
  vault_id: string;
  user_id: string;
  agent_id: string;
  external_doc_id: string;
  title: string;
  path_or_folder: string | null;
  content_sha256: string;
  excerpt: string | null;
  tags: string[];
  wikilinks: string[];
  untrusted_shared: boolean;
  source_updated_at: string | null;
  synced_at: string;
  engram_ids: string[];
  deleted_at: string | null;
}

export interface VaultDocumentInput {
  external_doc_id: string;
  title?: string | null;
  path_or_folder?: string | null;
  content: string;
  tags?: string[];
  wikilinks?: string[];
  untrusted_shared?: boolean;
  source_updated_at?: string | null;
  /** Apple Notes locked / password-protected guard. */
  is_locked?: boolean;
  is_password_protected?: boolean;
}

export interface ParsedMarkdownDocument {
  title: string;
  body: string;
  excerpt: string;
  tags: string[];
  wikilinks: string[];
  frontmatter: Record<string, unknown>;
}

export interface VaultEncodeMemoryInput {
  userId: string;
  agentId: string;
  content: string;
  tags: string[];
  sourceContext: Record<string, unknown>;
}

export interface VaultQueryResult {
  data: unknown;
  error: unknown;
  count?: number | null;
}

export interface VaultQuery extends PromiseLike<VaultQueryResult> {
  select(columns?: string, options?: { count?: "exact"; head?: boolean }): VaultQuery;
  insert(value: Record<string, unknown>): VaultQuery;
  update(value: Record<string, unknown>): VaultQuery;
  delete(): VaultQuery;
  eq(column: string, value: unknown): VaultQuery;
  neq(column: string, value: unknown): VaultQuery;
  is(column: string, value: unknown): VaultQuery;
  in(column: string, values: unknown[]): VaultQuery;
  gt(column: string, value: unknown): VaultQuery;
  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }): VaultQuery;
  limit(count: number): VaultQuery;
  maybeSingle(): VaultQuery;
  single(): VaultQuery;
}

export interface VaultRealtimeChannel {
  send(message: Record<string, unknown>): Promise<unknown>;
}

export interface VaultDbClient extends MemoryLocationClient, TaintDbClient {
  from(table: string): VaultQuery;
  rpc?: (fn: string, params?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
  channel?: (name: string) => VaultRealtimeChannel;
  removeChannel?: (channel: VaultRealtimeChannel) => Promise<unknown>;
}

export interface VaultIngestDeps {
  db: VaultDbClient;
  encodeMemory?: (input: VaultEncodeMemoryInput) => Promise<string | null>;
  now?: Date;
}

export interface VaultIngestSummary {
  ok: true;
  vault_id: string;
  provider: VaultProvider;
  ingested: number;
  updated: number;
  unchanged: number;
  skipped_locked: number;
  skipped_empty: number;
  capped: boolean;
  remaining_unprocessed: number;
  doc_count: number;
  mac_mode: boolean;
  mac_mode_skipped_cloud_writes: boolean;
  local_pickup_pending: boolean;
  engrams_created: number;
  documents: Array<{
    id: string;
    external_doc_id: string;
    title: string;
    status: "ingested" | "updated" | "unchanged";
    tags: string[];
    wikilinks: string[];
    untrusted_shared: boolean;
    engram_ids: string[];
  }>;
}

export interface ForgetVaultResult {
  ok: true;
  vault_id: string;
  forgotten_engrams: number;
  cleared_documents: number;
  status: "disconnected";
}

const IMAGE_OR_BINARY_EXT = /\.(?:png|jpe?g|gif|webp|svg|bmp|ico|pdf|mp3|m4a|wav|mp4|mov|zip)$/i;

function stripFencedAndInlineCode(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/`[^`\n]+`/g, " ");
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizeTag(raw: string): string | null {
  const clean = unquoteYamlScalar(raw)
    .replace(/^#+/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_/-]/g, "");
  if (!clean || clean.length > 48) return null;
  return clean;
}

function parseFrontmatterBlock(yaml: string): {
  title: string | null;
  tags: string[];
  fields: Record<string, unknown>;
} {
  const lines = yaml.split("\n");
  const fields: Record<string, unknown> = {};
  const tags: string[] = [];
  let title: string | null = null;
  let inTagsList = false;

  for (const line of lines) {
    if (inTagsList) {
      const listMatch = line.match(/^\s*-\s+(.+?)\s*$/);
      if (listMatch) {
        const tag = normalizeTag(listMatch[1]);
        if (tag) tags.push(tag);
        continue;
      }
      if (/^\s*$/.test(line)) continue;
      inTagsList = false;
    }

    const kvMatch = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kvMatch) continue;
    const key = kvMatch[1].toLowerCase();
    const rawVal = kvMatch[2].trim();

    if (key === "title" && rawVal) {
      title = unquoteYamlScalar(rawVal).slice(0, 300);
      fields.title = title;
      continue;
    }

    if (key === "tags" || key === "tag") {
      if (!rawVal) {
        inTagsList = true;
        continue;
      }
      if (rawVal.startsWith("[") && rawVal.endsWith("]")) {
        const inner = rawVal.slice(1, -1);
        for (const item of inner.split(",")) {
          const tag = normalizeTag(item);
          if (tag) tags.push(tag);
        }
      } else {
        for (const item of rawVal.split(/[,\s]+/)) {
          const tag = normalizeTag(item);
          if (tag) tags.push(tag);
        }
      }
      fields.tags = tags;
      continue;
    }

    if (rawVal) {
      fields[key] = unquoteYamlScalar(rawVal);
    }
  }

  return { title, tags, fields };
}

function deriveTitleFromPath(pathOrFolder?: string | null): string | null {
  if (!pathOrFolder) return null;
  const parts = pathOrFolder.replace(/\\/g, "/").split("/").filter(Boolean);
  const last = parts[parts.length - 1];
  if (!last) return null;
  const stripped = last.replace(/\.(?:md|markdown|txt)$/i, "").trim();
  return stripped ? stripped.slice(0, 300) : null;
}

function deriveExcerpt(body: string): string {
  const plain = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]#]+)(?:#[^\]]*)?\]\]/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_~`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.slice(0, EXCERPT_MAX_CHARS);
}

/**
 * Parses a Markdown note into clean body text, title, YAML frontmatter + inline
 * `#tags`, `[[wikilinks]]`, and a calm plain-text excerpt.
 */
export function parseMarkdownDocument(
  rawContent: string,
  opts: {
    title?: string | null;
    pathOrFolder?: string | null;
    extraTags?: string[];
    extraWikilinks?: string[];
  } = {},
): ParsedMarkdownDocument {
  const normalized = (typeof rawContent === "string" ? rawContent : "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .slice(0, MAX_DOC_CONTENT_CHARS);

  let body = normalized;
  let frontmatterTitle: string | null = null;
  let frontmatterTags: string[] = [];
  let frontmatter: Record<string, unknown> = {};

  const fmMatch = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (fmMatch) {
    const parsedFm = parseFrontmatterBlock(fmMatch[1]);
    frontmatterTitle = parsedFm.title;
    frontmatterTags = parsedFm.tags;
    frontmatter = parsedFm.fields;
    body = normalized.slice(fmMatch[0].length);
  }

  const scanText = stripFencedAndInlineCode(body);

  // Extract inline #tags (ignoring markdown headings & pure numeric/hex tokens)
  const tagSet = new Set<string>();
  for (const t of [...frontmatterTags, ...(opts.extraTags ?? [])]) {
    const clean = normalizeTag(t);
    if (clean) tagSet.add(clean);
  }
  for (const m of scanText.matchAll(/(?:^|\s)#([A-Za-z][A-Za-z0-9_/-]{0,47})(?=$|[\s.,;:!?)}\]])/gm)) {
    const clean = normalizeTag(m[1]);
    if (clean) tagSet.add(clean);
    if (tagSet.size >= 30) break;
  }

  // Extract [[wikilinks]] (including [[Target|Alias]] and [[Target#Heading]])
  const wikilinkSet = new Set<string>();
  for (const w of opts.extraWikilinks ?? []) {
    const clean = String(w ?? "").trim().slice(0, 200);
    if (clean) wikilinkSet.add(clean);
  }
  for (const m of scanText.matchAll(/(!)?\[\[([^\]\n|#]+)(?:#[^\]\n|]*)?(?:\|[^\]\n]*)?\]\]/g)) {
    const isEmbed = Boolean(m[1]);
    const target = m[2].trim();
    if (!target) continue;
    if (isEmbed && IMAGE_OR_BINARY_EXT.test(target)) continue;
    wikilinkSet.add(target.slice(0, 200));
    if (wikilinkSet.size >= 50) break;
  }

  const firstHeading = body.match(/^\s*#\s+(.+?)\s*$/m)?.[1]?.trim() ?? null;
  const resolvedTitle =
    (opts.title && opts.title.trim()) ||
    frontmatterTitle ||
    firstHeading ||
    deriveTitleFromPath(opts.pathOrFolder) ||
    "Untitled note";

  return {
    title: resolvedTitle.slice(0, 300),
    body: body.trim(),
    excerpt: deriveExcerpt(body),
    tags: [...tagSet].slice(0, 30),
    wikilinks: [...wikilinkSet].slice(0, 50),
    frontmatter,
  };
}

/**
 * Computes deterministic SHA-256 hex fingerprint over normalized title & body
 * so identical re-syncs never create duplicate Mnemos engrams.
 */
export async function computeDocumentSha256(title: string, rawContent: string): Promise<string> {
  const normalizedContent = rawContent.replace(/\r\n?/g, "\n").trim();
  const canonical = `${title.trim()}\n---\n${normalizedContent}`;
  return await sha256Hex(canonical);
}

/**
 * Converts Notion API block objects into clean Markdown preserving headings,
 * lists, checkboxes, quotes, code fences, callouts, and bookmarks.
 */
export function notionBlocksToMarkdown(blocks: unknown[]): string {
  if (!Array.isArray(blocks) || blocks.length === 0) return "";
  const lines: string[] = [];

  const readRichText = (arr: unknown): string => {
    if (!Array.isArray(arr)) return "";
    return arr
      .map((item) => {
        if (!item || typeof item !== "object") return "";
        const rec = item as {
          plain_text?: string;
          href?: string | null;
          annotations?: {
            bold?: boolean;
            italic?: boolean;
            code?: boolean;
            strikethrough?: boolean;
          };
        };
        let text = typeof rec.plain_text === "string" ? rec.plain_text : "";
        if (!text) return "";
        if (rec.annotations?.code) text = `\`${text}\``;
        if (rec.annotations?.bold) text = `**${text}**`;
        if (rec.annotations?.italic) text = `*${text}*`;
        if (rec.annotations?.strikethrough) text = `~~${text}~~`;
        if (rec.href && typeof rec.href === "string") {
          text = `[${text}](${rec.href})`;
        }
        return text;
      })
      .join("");
  };

  let numberedIndex = 0;

  for (const rawBlock of blocks) {
    if (!rawBlock || typeof rawBlock !== "object") continue;
    const block = rawBlock as Record<string, unknown>;
    const type = typeof block.type === "string" ? block.type : "";
    const data = (block[type] && typeof block[type] === "object"
      ? (block[type] as Record<string, unknown>)
      : {}) as Record<string, unknown>;

    if (type !== "numbered_list_item") {
      numberedIndex = 0;
    }

    switch (type) {
      case "paragraph": {
        const text = readRichText(data.rich_text).trim();
        if (text) lines.push(text, "");
        break;
      }
      case "heading_1": {
        const text = readRichText(data.rich_text).trim();
        if (text) lines.push(`# ${text}`, "");
        break;
      }
      case "heading_2": {
        const text = readRichText(data.rich_text).trim();
        if (text) lines.push(`## ${text}`, "");
        break;
      }
      case "heading_3": {
        const text = readRichText(data.rich_text).trim();
        if (text) lines.push(`### ${text}`, "");
        break;
      }
      case "bulleted_list_item": {
        const text = readRichText(data.rich_text).trim();
        if (text) lines.push(`- ${text}`);
        break;
      }
      case "numbered_list_item": {
        numberedIndex += 1;
        const text = readRichText(data.rich_text).trim();
        if (text) lines.push(`${numberedIndex}. ${text}`);
        break;
      }
      case "to_do": {
        const text = readRichText(data.rich_text).trim();
        const checked = data.checked === true ? "x" : " ";
        if (text) lines.push(`- [${checked}] ${text}`);
        break;
      }
      case "quote": {
        const text = readRichText(data.rich_text).trim();
        if (text) lines.push(`> ${text}`, "");
        break;
      }
      case "callout": {
        const text = readRichText(data.rich_text).trim();
        if (text) lines.push(`> ${text}`, "");
        break;
      }
      case "toggle": {
        const text = readRichText(data.rich_text).trim();
        if (text) lines.push(`- ${text}`);
        break;
      }
      case "code": {
        const text = readRichText(data.rich_text);
        const lang = typeof data.language === "string" && data.language !== "plain text"
          ? data.language
          : "";
        if (text) lines.push(`\`\`\`${lang}`, text, "```", "");
        break;
      }
      case "divider": {
        lines.push("---", "");
        break;
      }
      case "bookmark": {
        const url = typeof data.url === "string" ? data.url : "";
        const caption = readRichText(data.caption).trim();
        if (url) lines.push(caption ? `[${caption}](${url})` : url, "");
        break;
      }
      case "equation": {
        const expr = typeof data.expression === "string" ? data.expression.trim() : "";
        if (expr) lines.push(`$$${expr}$$`, "");
        break;
      }
      default: {
        const fallback = readRichText(data.rich_text).trim();
        if (fallback) lines.push(fallback);
        break;
      }
    }
  }

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function deleteEngramsByIds(
  db: VaultDbClient,
  userId: string,
  engramIds: readonly string[],
  throwOnError = false,
): Promise<number> {
  const uniqueIds = [...new Set(engramIds.filter((id) => typeof id === "string" && id.trim().length > 0))];
  if (uniqueIds.length === 0) return 0;

  let deletedCount = 0;
  const CHUNK_SIZE = 100;
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    const { error } = await db
      .from("engrams")
      .delete()
      .eq("user_id", userId)
      .in("id", chunk);
    if (!error) {
      deletedCount += chunk.length;
    } else {
      console.warn("[vault-ingest] failed to delete engrams chunk:", error);
      if (throwOnError) {
        throw new Error("Could not delete all vault-linked memories; retry disconnect to complete cleanup.");
      }
    }
  }
  return deletedCount;
}

/**
 * Calm SHA-256 deduplicated ingestion for Obsidian, Notion, and Apple Notes.
 * Caps changed/new docs at `MAX_DOCS_PER_SYNC` (25), respects Mac Memory Mode,
 * skips locked Apple Notes, wraps shared docs in `<untrusted_external>`, and
 * records `engram_ids` on every `vault_documents` row for clean forget-on-disconnect.
 */
export async function ingestVaultDocuments(
  deps: VaultIngestDeps,
  input: {
    userId: string;
    agentId: string;
    vault: KnowledgeVaultRow;
    documents: readonly VaultDocumentInput[];
    nextCursor?: string | null;
    maxDocsPerSync?: number;
  },
): Promise<VaultIngestSummary> {
  const now = deps.now ?? new Date();
  const nowIso = now.toISOString();
  const cap = Math.max(1, Math.min(MAX_DOCS_PER_SYNC, input.maxDocsPerSync ?? MAX_DOCS_PER_SYNC));
  const macMode = await isMacMemoryMode(deps.db, input.userId);

  let ingested = 0;
  let updated = 0;
  let unchanged = 0;
  let skippedLocked = 0;
  let skippedEmpty = 0;
  let engramsCreated = 0;
  let capped = false;
  let processedChanges = 0;
  let remainingUnprocessed = 0;
  const docSummaries: VaultIngestSummary["documents"] = [];

  for (let idx = 0; idx < input.documents.length; idx += 1) {
    const rawDoc = input.documents[idx];

    // Explicitly skip locked / password-protected Apple Notes without storing content.
    if (rawDoc.is_locked === true || rawDoc.is_password_protected === true) {
      skippedLocked += 1;
      continue;
    }

    const externalDocId = typeof rawDoc.external_doc_id === "string"
      ? rawDoc.external_doc_id.trim().slice(0, 512)
      : "";
    if (!externalDocId) {
      skippedEmpty += 1;
      continue;
    }

    const parsed = parseMarkdownDocument(rawDoc.content ?? "", {
      title: rawDoc.title,
      pathOrFolder: rawDoc.path_or_folder,
      extraTags: rawDoc.tags,
      extraWikilinks: rawDoc.wikilinks,
    });

    if (!parsed.body && !rawDoc.title?.trim()) {
      skippedEmpty += 1;
      continue;
    }

    const contentSha = await computeDocumentSha256(parsed.title, rawDoc.content ?? "");

    // Check existing record for SHA-256 deduplication
    const { data: existingRaw } = await deps.db
      .from("vault_documents")
      .select("id, content_sha256, engram_ids, deleted_at, tags, wikilinks, untrusted_shared, title")
      .eq("vault_id", input.vault.id)
      .eq("user_id", input.userId)
      .eq("external_doc_id", externalDocId)
      .maybeSingle();

    const existing = existingRaw as Pick<
      VaultDocumentRow,
      "id" | "content_sha256" | "engram_ids" | "deleted_at" | "tags" | "wikilinks" | "untrusted_shared" | "title"
    > | null;

    if (existing && existing.deleted_at === null && existing.content_sha256 === contentSha) {
      unchanged += 1;
      docSummaries.push({
        id: existing.id,
        external_doc_id: externalDocId,
        title: existing.title,
        status: "unchanged",
        tags: existing.tags ?? [],
        wikilinks: existing.wikilinks ?? [],
        untrusted_shared: existing.untrusted_shared === true,
        engram_ids: existing.engram_ids ?? [],
      });
      continue;
    }

    // Calm sync cap: at most MAX_DOCS_PER_SYNC changed/new documents per cycle.
    if (processedChanges >= cap) {
      capped = true;
      remainingUnprocessed = input.documents.length - idx;
      break;
    }
    processedChanges += 1;

    const untrustedShared = rawDoc.untrusted_shared === true;
    const pathOrFolder = typeof rawDoc.path_or_folder === "string" && rawDoc.path_or_folder.trim()
      ? rawDoc.path_or_folder.trim().slice(0, 500)
      : null;

    if (untrustedShared) {
      await recordUntrustedTaint(deps.db, {
        userId: input.userId,
        agentId: input.agentId,
        sessionKey: "global",
        sourceKind: input.vault.provider,
        sourceRef: `${input.vault.id}:${externalDocId}`,
        now,
      });
    }

    // In Mac Memory Mode, skip all cloud engram writes while preserving any
    // previously tracked engram_ids so forget-on-disconnect can never orphan them.
    let engramIds: string[] = macMode ? (existing?.engram_ids ?? []) : [];
    let newlyCreatedEngramId: string | null = null;

    if (!macMode && deps.encodeMemory) {
      const bodySnippet = parsed.body.slice(0, MEMORY_BODY_MAX_CHARS);
      const wikilinkLine = parsed.wikilinks.length > 0
        ? `\nLinked notes: ${parsed.wikilinks.slice(0, 12).map((w) => `[[${w}]]`).join(", ")}`
        : "";
      const locationLine = pathOrFolder ? ` (${pathOrFolder})` : "";
      const rawMemoryBody = `${parsed.title}${locationLine}\n\n${bodySnippet}${wikilinkLine}`.trim();
      const memoryContent = untrustedShared
        ? wrapUntrustedExternal(input.vault.provider, rawMemoryBody, {
            vault_id: input.vault.id,
            doc_id: externalDocId,
            title: parsed.title,
            shared: true,
          })
        : rawMemoryBody;

      const mergedTags = [
        ...new Set([input.vault.provider, "knowledge_vault", ...parsed.tags]),
      ].slice(0, 32);

      const encodedId = await deps.encodeMemory({
        userId: input.userId,
        agentId: input.agentId,
        content: memoryContent,
        tags: mergedTags,
        sourceContext: {
          // Use `type: "import"` so MnemosEngine.encode() treats explicit vault
          // syncs as user-requested imports rather than dropping calm technical
          // notes at the chat-salience gate.
          type: "import",
          origin: "knowledge_vault",
          provider: input.vault.provider,
          vault_id: input.vault.id,
          vault_label: input.vault.label,
          external_doc_id: externalDocId,
          path_or_folder: pathOrFolder,
          wikilinks: parsed.wikilinks,
          untrusted_shared: untrustedShared,
          content_sha256: contentSha,
        },
      }).catch((err) => {
        console.warn("[vault-ingest] encodeMemory failed:", err);
        return null;
      });

      if (encodedId) {
        newlyCreatedEngramId = encodedId;
        engramIds = [encodedId];
      }
    }

    const sourceUpdatedAt =
      typeof rawDoc.source_updated_at === "string" && Number.isFinite(Date.parse(rawDoc.source_updated_at))
        ? new Date(rawDoc.source_updated_at).toISOString()
        : null;

    if (existing) {
      const { data: updatedRow, error: updErr } = await deps.db
        .from("vault_documents")
        .update({
          title: parsed.title,
          path_or_folder: pathOrFolder,
          content_sha256: contentSha,
          excerpt: parsed.excerpt || null,
          tags: parsed.tags,
          wikilinks: parsed.wikilinks,
          untrusted_shared: untrustedShared,
          source_updated_at: sourceUpdatedAt,
          synced_at: nowIso,
          engram_ids: engramIds,
          deleted_at: null,
        })
        .eq("id", existing.id)
        .eq("user_id", input.userId)
        .select("id")
        .single();

      if (updErr) {
        console.warn("[vault-ingest] failed to update vault_document:", updErr);
        if (newlyCreatedEngramId) {
          await deleteEngramsByIds(deps.db, input.userId, [newlyCreatedEngramId]);
        }
        continue;
      }

      if (newlyCreatedEngramId) {
        engramsCreated += 1;
      }
      // Remove superseded cloud engrams only AFTER the updated document row commits.
      if (!macMode && existing.engram_ids && existing.engram_ids.length > 0) {
        const oldIds = existing.engram_ids.filter((id) => id !== newlyCreatedEngramId);
        if (oldIds.length > 0) {
          await deleteEngramsByIds(deps.db, input.userId, oldIds);
        }
      }

      const rowId = (updatedRow as { id?: string } | null)?.id ?? existing.id;
      updated += 1;
      docSummaries.push({
        id: rowId,
        external_doc_id: externalDocId,
        title: parsed.title,
        status: "updated",
        tags: parsed.tags,
        wikilinks: parsed.wikilinks,
        untrusted_shared: untrustedShared,
        engram_ids: engramIds,
      });
    } else {
      const { data: insertedRow, error: insErr } = await deps.db
        .from("vault_documents")
        .insert({
          vault_id: input.vault.id,
          user_id: input.userId,
          agent_id: input.agentId,
          external_doc_id: externalDocId,
          title: parsed.title,
          path_or_folder: pathOrFolder,
          content_sha256: contentSha,
          excerpt: parsed.excerpt || null,
          tags: parsed.tags,
          wikilinks: parsed.wikilinks,
          untrusted_shared: untrustedShared,
          source_updated_at: sourceUpdatedAt,
          synced_at: nowIso,
          engram_ids: engramIds,
          deleted_at: null,
        })
        .select("id")
        .single();

      if (insErr) {
        console.warn("[vault-ingest] failed to insert vault_document:", insErr);
        if (newlyCreatedEngramId) {
          await deleteEngramsByIds(deps.db, input.userId, [newlyCreatedEngramId]);
        }
        continue;
      }

      if (newlyCreatedEngramId) {
        engramsCreated += 1;
      }

      const rowId = (insertedRow as { id?: string } | null)?.id ?? externalDocId;
      ingested += 1;
      docSummaries.push({
        id: rowId,
        external_doc_id: externalDocId,
        title: parsed.title,
        status: "ingested",
        tags: parsed.tags,
        wikilinks: parsed.wikilinks,
        untrusted_shared: untrustedShared,
        engram_ids: engramIds,
      });
    }
  }

  // Recompute exact active document count for the vault (avoids PostgREST 1000-row cap)
  const activeDocsRes = await deps.db
    .from("vault_documents")
    .select("id", { count: "exact", head: true })
    .eq("vault_id", input.vault.id)
    .eq("user_id", input.userId)
    .is("deleted_at", null);

  const docCount = typeof activeDocsRes.count === "number"
    ? activeDocsRes.count
    : Array.isArray(activeDocsRes.data)
      ? activeDocsRes.data.length
      : input.vault.doc_count + ingested;
  const localPickupPending = macMode && (ingested > 0 || updated > 0);

  const nextScopeConfig: Record<string, unknown> = {
    ...(input.vault.scope_config ?? {}),
    ...(localPickupPending
      ? { local_pickup_pending: true, local_pickup_updated_at: nowIso }
      : {}),
  };

  await deps.db
    .from("knowledge_vaults")
    .update({
      doc_count: docCount,
      last_synced_at: nowIso,
      last_sync_cursor: input.nextCursor !== undefined ? input.nextCursor : input.vault.last_sync_cursor,
      scope_config: nextScopeConfig,
      status: "connected",
      updated_at: nowIso,
    })
    .eq("id", input.vault.id)
    .eq("user_id", input.userId);

  return {
    ok: true,
    vault_id: input.vault.id,
    provider: input.vault.provider,
    ingested,
    updated,
    unchanged,
    skipped_locked: skippedLocked,
    skipped_empty: skippedEmpty,
    capped,
    remaining_unprocessed: remainingUnprocessed,
    doc_count: docCount,
    mac_mode: macMode,
    mac_mode_skipped_cloud_writes: macMode,
    local_pickup_pending: localPickupPending,
    engrams_created: engramsCreated,
    documents: docSummaries,
  };
}

/**
 * Clean forget-on-disconnect: removes ONLY the exact cloud `engrams` linked to
 * `vault_documents.engram_ids` for `(vaultId, userId)` without touching any
 * other memories, clears `engram_ids` & soft-deletes vault documents, and marks
 * the vault `disconnected`.
 */
export async function forgetVaultMemories(
  db: VaultDbClient,
  userId: string,
  vaultId: string,
  now: Date = new Date(),
): Promise<ForgetVaultResult> {
  const nowIso = now.toISOString();

  const { data: docsData, error: docsErr } = await db
    .from("vault_documents")
    .select("id, engram_ids")
    .eq("vault_id", vaultId)
    .eq("user_id", userId);

  if (docsErr) {
    throw new Error("Could not load vault documents to forget memories");
  }

  const docs = Array.isArray(docsData)
    ? (docsData as Array<{ id: string; engram_ids?: string[] | null }>)
    : [];

  const linkedEngramIds = docs.flatMap((d) => (Array.isArray(d.engram_ids) ? d.engram_ids : []));
  const forgottenEngrams = await deleteEngramsByIds(db, userId, linkedEngramIds, true);

  if (docs.length > 0) {
    await db
      .from("vault_documents")
      .update({
        engram_ids: [],
        deleted_at: nowIso,
      })
      .eq("vault_id", vaultId)
      .eq("user_id", userId);
  }

  await db
    .from("knowledge_vaults")
    .update({
      status: "disconnected",
      doc_count: 0,
      last_sync_cursor: null,
      updated_at: nowIso,
    })
    .eq("id", vaultId)
    .eq("user_id", userId);

  return {
    ok: true,
    vault_id: vaultId,
    forgotten_engrams: forgottenEngrams,
    cleared_documents: docs.length,
    status: "disconnected",
  };
}

export type TeamFBridgeJobKind =
  | "vault_sync"
  | "apple_notes_sync"
  | "apple_calendar_sync"
  | "apple_reminders_sync";

/**
 * Enqueues a Mac companion job on `public.openclaw_jobs` for one of the user's
 * active paired `openclaw_devices` and broadcasts on Realtime channel
 * `device:{device_id}` when available.
 */
export async function enqueueOpenClawBridgeJob(
  db: VaultDbClient,
  opts: {
    userId: string;
    deviceId?: string | null;
    agentId?: string | null;
    kind: TeamFBridgeJobKind;
    payload: Record<string, unknown>;
  },
): Promise<
  | { ok: true; job_id: string; device_id: string; kind: TeamFBridgeJobKind }
  | { ok: false; code: "no_paired_mac_device" | "device_not_found" | "enqueue_failed"; error: string }
> {
  let targetDeviceId = typeof opts.deviceId === "string" && opts.deviceId.trim()
    ? opts.deviceId.trim()
    : null;

  if (targetDeviceId) {
    const { data: dev } = await db
      .from("openclaw_devices")
      .select("id, user_id, status")
      .eq("id", targetDeviceId)
      .eq("user_id", opts.userId)
      .maybeSingle();
    const row = dev as { id?: string; status?: string } | null;
    if (!row || row.status === "revoked") {
      return {
        ok: false,
        code: "device_not_found",
        error: "Paired Mac device not found or revoked.",
      };
    }
  } else {
    const { data: devices } = await db
      .from("openclaw_devices")
      .select("id, status, last_seen_at")
      .eq("user_id", opts.userId)
      .neq("status", "revoked")
      .order("last_seen_at", { ascending: false, nullsFirst: false })
      .limit(1);
    const first = Array.isArray(devices) ? (devices[0] as { id?: string } | undefined) : undefined;
    if (!first?.id) {
      return {
        ok: false,
        code: "no_paired_mac_device",
        error: "No paired Mac companion bridge found. Pair your Mac in Settings or upload files directly.",
      };
    }
    targetDeviceId = first.id;
  }

  const { data: job, error: jobErr } = await db
    .from("openclaw_jobs")
    .insert({
      user_id: opts.userId,
      device_id: targetDeviceId,
      agent_config_id: null,
      thread_id: null,
      kind: opts.kind,
      payload: {
        ...opts.payload,
        agent_id: opts.agentId || "luca",
      },
      status: "queued",
    })
    .select("id")
    .single();

  if (jobErr || !job) {
    return {
      ok: false,
      code: "enqueue_failed",
      error: "Could not enqueue Mac bridge sync job.",
    };
  }

  const jobId = String((job as { id: string }).id);

  // Best-effort Realtime broadcast so an online Mac bridge picks it up immediately.
  if (typeof db.channel === "function") {
    try {
      const ch = db.channel(`device:${targetDeviceId}`);
      await ch.send({
        type: "broadcast",
        event: "job.queued",
        payload: { job_id: jobId, kind: opts.kind, agent_id: opts.agentId || "luca" },
      });
      if (typeof db.removeChannel === "function") {
        await db.removeChannel(ch);
      }
    } catch (err) {
      console.warn("[vault-ingest] best-effort device broadcast failed:", err);
    }
  }

  return {
    ok: true,
    job_id: jobId,
    device_id: targetDeviceId,
    kind: opts.kind,
  };
}

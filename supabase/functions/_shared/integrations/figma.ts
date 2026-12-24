/**
 * Figma Visual Context Integration (Team G).
 *
 * Security & privacy invariants:
 * - Wave 0 OAuth2 (`file_content:read`, `file_comments:read`, `library_content:read`)
 *   or PAT stored encrypted in `private.external_credentials`.
 * - Strictly validates Figma URLs (`https://www.figma.com/...` / `https://figma.com/...`).
 * - Wraps ALL Figma file names, frame text layers, and comments in
 *   `<untrusted_external source="figma">` AND records a 24-hour rolling taint
 *   in `public.untrusted_session_taints`!
 * - Exports selected node PNGs via `/v1/images/:file_key`, validates download URL
 *   via `isSafePublicUrl()`, verifies PNG magic bytes, stores privately in
 *   `chat-attachments` + `chat_attachments`, and optionally calls Wave 0's
 *   `invokeSensoryIngest({ source_kind: 'figma', media_kind: 'image' })`
 *   (skipping cleanly in `isMacMemoryMode`).
 */

import { ATTACHMENT_BUCKET, capabilitiesFor } from "../attachments.ts";
import { isMacMemoryMode, type MemoryLocationClient } from "../memory-location.ts";
import {
  invokeSensoryIngest,
  type SensoryIngestResult,
} from "../sensory-memory/contract.ts";
import {
  recordUntrustedTaint,
  wrapUntrustedExternal,
  type TaintDbClient,
} from "../untrusted-input.ts";
import { cleanText } from "./taste-types.ts";
import { assertSafePublicUrl, isStrictPublicHttpUrl } from "./url-safety.ts";

export const FIGMA_SCOPES = [
  "file_content:read",
  "file_comments:read",
  "library_content:read",
] as const;

const FIGMA_API_BASE = "https://api.figma.com/v1";
const MAX_EXPORT_PNG_BYTES = 10 * 1024 * 1024; // 10 MiB

export type FigmaUrlKind = "design" | "file" | "board" | "proto" | "slides" | "make";

export interface ParsedFigmaUrl {
  fileKey: string;
  nodeId: string | null;
  urlType: FigmaUrlKind;
  canonicalUrl: string;
}

export interface FigmaFrameSummary {
  id: string;
  name: string;
  type: string;
  depth: number;
  width: number | null;
  height: number | null;
  textExcerpt: string | null;
}

export interface FigmaCommentSummary {
  id: string;
  author: string;
  message: string;
  createdAt: string | null;
  resolvedAt: string | null;
  nodeId: string | null;
}

export interface FigmaInspectionResult {
  fileKey: string;
  fileName: string;
  lastModified: string | null;
  nodeId: string | null;
  frames: FigmaFrameSummary[];
  comments: FigmaCommentSummary[];
  untrustedContext: string;
  taintRecorded: boolean;
}

export interface ExportedFigmaPng {
  nodeId: string;
  bytes: Uint8Array;
  sha256: string;
  mimeType: "image/png";
  byteSize: number;
}

export function normalizeFigmaNodeId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw.trim()).replace(/-/g, ":");
  } catch {
    return null;
  }
  if (!/^[0-9]{1,12}:[0-9]{1,12}$/.test(decoded)) return null;
  return decoded;
}

/**
 * Classifies a stored Figma vault credential as Personal Access Token (`X-Figma-Token`)
 * vs OAuth Bearer (`Authorization: Bearer`), handling both explicit `token_type: "pat"`
 * and plain `{ token }` saves via `ext-connections-manage`.
 */
export function detectFigmaAuthMode(secret: {
  access_token?: string | null;
  token?: string | null;
  token_type?: string | null;
}): "oauth" | "pat" {
  if (secret.token_type === "pat") return "pat";
  if (!secret.access_token && typeof secret.token === "string" && secret.token.trim().length > 0) {
    return "pat";
  }
  return "oauth";
}

/**
 * Parses a Figma file/design/board/proto/slides URL into `{ fileKey, nodeId, urlType }`.
 * Rejects non-Figma hosts, non-HTTPS schemes, and malformed file keys.
 */
export function parseFigmaUrl(rawUrl: unknown): ParsedFigmaUrl | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (host !== "figma.com" && host !== "www.figma.com") return null;

  const segments = parsed.pathname.split("/").filter(Boolean);
  if (segments.length < 2) return null;

  const validTypes = new Set<FigmaUrlKind>(["design", "file", "board", "proto", "slides", "make"]);
  const rawType = segments[0].toLowerCase() as FigmaUrlKind;
  if (!validTypes.has(rawType)) return null;

  // Handle `/design/:key/branch/:branchKey/...` by preferring branchKey when present
  let fileKey = segments[1];
  if (segments[2]?.toLowerCase() === "branch" && segments[3]) {
    fileKey = segments[3];
  }
  if (!/^[A-Za-z0-9]{8,64}$/.test(fileKey)) return null;

  const rawNode = parsed.searchParams.get("node-id") ?? parsed.searchParams.get("node_id");
  const nodeId = rawNode ? normalizeFigmaNodeId(rawNode) : null;
  const canonicalUrl = nodeId
    ? `https://www.figma.com/${rawType}/${fileKey}?node-id=${encodeURIComponent(nodeId.replace(":", "-"))}`
    : `https://www.figma.com/${rawType}/${fileKey}`;

  return { fileKey, nodeId, urlType: rawType, canonicalUrl };
}

export function summarizeFigmaNodeTree(
  rootNode: unknown,
  opts?: { maxDepth?: number; maxNodes?: number },
): FigmaFrameSummary[] {
  const maxDepth = Math.max(1, Math.min(8, opts?.maxDepth ?? 4));
  const maxNodes = Math.max(1, Math.min(120, opts?.maxNodes ?? 60));
  const out: FigmaFrameSummary[] = [];

  const interestingTypes = new Set([
    "DOCUMENT",
    "CANVAS",
    "SECTION",
    "FRAME",
    "COMPONENT",
    "COMPONENT_SET",
    "INSTANCE",
    "GROUP",
    "TEXT",
  ]);

  const walk = (node: unknown, depth: number) => {
    if (!node || typeof node !== "object" || out.length >= maxNodes || depth > maxDepth) return;
    const rec = node as Record<string, unknown>;
    const id = cleanText(rec.id, 64);
    const name = cleanText(rec.name, 160);
    const type = cleanText(rec.type, 40).toUpperCase();

    if (id && name && interestingTypes.has(type)) {
      const box = rec.absoluteBoundingBox && typeof rec.absoluteBoundingBox === "object"
        ? (rec.absoluteBoundingBox as Record<string, unknown>)
        : null;
      const chars = type === "TEXT" ? cleanText(rec.characters, 240) || null : null;
      out.push({
        id,
        name,
        type,
        depth,
        width: typeof box?.width === "number" && Number.isFinite(box.width) ? Math.round(box.width) : null,
        height: typeof box?.height === "number" && Number.isFinite(box.height) ? Math.round(box.height) : null,
        textExcerpt: chars,
      });
    }

    if (Array.isArray(rec.children) && depth < maxDepth) {
      for (const child of rec.children) {
        if (out.length >= maxNodes) break;
        walk(child, depth + 1);
      }
    }
  };

  walk(rootNode, 0);
  return out;
}

export function normalizeFigmaComments(raw: unknown, maxComments = 30): FigmaCommentSummary[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { comments?: unknown }).comments)
    ? ((raw as { comments: unknown[] }).comments)
    : [];
  const out: FigmaCommentSummary[] = [];

  for (const entry of list.slice(0, maxComments)) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const id = cleanText(rec.id, 80);
    const message = cleanText(rec.message, 800);
    if (!id || !message) continue;
    const user = rec.user && typeof rec.user === "object" ? (rec.user as Record<string, unknown>) : null;
    const clientMeta = rec.client_meta && typeof rec.client_meta === "object"
      ? (rec.client_meta as Record<string, unknown>)
      : null;

    out.push({
      id,
      author: cleanText(user?.handle ?? user?.email ?? "Collaborator", 120),
      message,
      createdAt: typeof rec.created_at === "string" ? rec.created_at : null,
      resolvedAt: typeof rec.resolved_at === "string" ? rec.resolved_at : null,
      nodeId: typeof clientMeta?.node_id === "string" ? clientMeta.node_id : null,
    });
  }
  return out;
}

export function wrapFigmaUntrustedContext(opts: {
  fileKey: string;
  fileName: string;
  frames: readonly FigmaFrameSummary[];
  comments: readonly FigmaCommentSummary[];
}): string {
  const frameLines = opts.frames.slice(0, 40).map((f) => {
    const dim = f.width && f.height ? ` (${f.width}x${f.height})` : "";
    const txt = f.textExcerpt ? ` — "${f.textExcerpt}"` : "";
    return `${"  ".repeat(Math.min(3, f.depth))}- [${f.type}] ${f.name} (id: ${f.id})${dim}${txt}`;
  });
  const commentLines = opts.comments.slice(0, 20).map((c) => {
    const status = c.resolvedAt ? "[resolved] " : "";
    const nodeRef = c.nodeId ? ` on node ${c.nodeId}` : "";
    return `- ${status}${c.author}${nodeRef}: ${c.message}`;
  });

  const body = [
    `File: ${opts.fileName}`,
    "",
    "Frames & layers:",
    ...(frameLines.length > 0 ? frameLines : ["(none)"]),
    "",
    "Comments:",
    ...(commentLines.length > 0 ? commentLines : ["(none)"]),
  ].join("\n");

  return wrapUntrustedExternal("figma", body, {
    file_key: opts.fileKey,
    frames: opts.frames.length,
    comments: opts.comments.length,
  });
}

function buildFigmaHeaders(accessToken: string, authMode: "oauth" | "pat" = "oauth"): Record<string, string> {
  if (authMode === "pat") {
    return {
      "X-Figma-Token": accessToken,
      Accept: "application/json",
    };
  }
  return {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/json",
  };
}

export async function inspectFigmaFileContext(opts: {
  db: TaintDbClient;
  userId: string;
  agentId?: string;
  sessionKey?: string;
  accessToken: string;
  authMode?: "oauth" | "pat";
  fileKey: string;
  nodeId?: string | null;
  includeComments?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<FigmaInspectionResult> {
  if (!/^[A-Za-z0-9]{8,64}$/.test(opts.fileKey)) {
    throw new Error("Invalid Figma file key.");
  }
  const fetchFn = opts.fetchImpl ?? fetch;
  const headers = buildFigmaHeaders(opts.accessToken, opts.authMode ?? "oauth");
  const normalizedNodeId = opts.nodeId ? normalizeFigmaNodeId(opts.nodeId) : null;

  const fileUrl = normalizedNodeId
    ? `${FIGMA_API_BASE}/files/${encodeURIComponent(opts.fileKey)}/nodes?ids=${encodeURIComponent(normalizedNodeId)}&depth=4`
    : `${FIGMA_API_BASE}/files/${encodeURIComponent(opts.fileKey)}?depth=3`;

  const fileRes = await fetchFn(fileUrl, {
    method: "GET",
    headers,
    signal: AbortSignal.timeout(15_000),
  });
  if (fileRes.status === 401 || fileRes.status === 403) {
    throw new Error("Figma authorization expired or lacks read access to this file.");
  }
  if (!fileRes.ok) {
    throw new Error(`Figma API returned HTTP ${fileRes.status}.`);
  }

  const fileJson = (await fileRes.json().catch(() => null)) as Record<string, unknown> | null;
  const fileName = cleanText(fileJson?.name, 200) || `Figma file ${opts.fileKey}`;
  const lastModified = typeof fileJson?.lastModified === "string" ? fileJson.lastModified : null;

  let frames: FigmaFrameSummary[] = [];
  if (normalizedNodeId && fileJson?.nodes && typeof fileJson.nodes === "object") {
    const nodeEntry = (fileJson.nodes as Record<string, { document?: unknown }>)[normalizedNodeId];
    if (nodeEntry?.document) {
      frames = summarizeFigmaNodeTree(nodeEntry.document);
    }
  } else if (fileJson?.document) {
    frames = summarizeFigmaNodeTree(fileJson.document);
  }

  let comments: FigmaCommentSummary[] = [];
  if (opts.includeComments !== false) {
    const commentsRes = await fetchFn(
      `${FIGMA_API_BASE}/files/${encodeURIComponent(opts.fileKey)}/comments`,
      { method: "GET", headers, signal: AbortSignal.timeout(12_000) },
    );
    if (commentsRes.ok) {
      const commentsJson = await commentsRes.json().catch(() => null);
      comments = normalizeFigmaComments(commentsJson);
    }
  }

  // Record 24-hour rolling taint whenever external Figma file/comments are read!
  const taint = await recordUntrustedTaint(opts.db, {
    userId: opts.userId,
    agentId: opts.agentId ?? "luca",
    sessionKey: opts.sessionKey ?? "global",
    sourceKind: "figma",
    sourceRef: normalizedNodeId ? `${opts.fileKey}:${normalizedNodeId}` : opts.fileKey,
  });

  const untrustedContext = wrapFigmaUntrustedContext({
    fileKey: opts.fileKey,
    fileName,
    frames,
    comments,
  });

  return {
    fileKey: opts.fileKey,
    fileName,
    lastModified,
    nodeId: normalizedNodeId,
    frames,
    comments,
    untrustedContext,
    taintRecorded: taint.ok,
  };
}

function isPngSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  );
}

async function computeBytesSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function readResponseBytesLimited(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const declaredLen = response.headers.get("content-length");
  if (declaredLen && /^\d+$/.test(declaredLen) && Number.parseInt(declaredLen, 10) > maxBytes) {
    await response.body?.cancel().catch(() => {});
    return null;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const buf = new Uint8Array(await response.arrayBuffer());
    return buf.byteLength > 0 && buf.byteLength <= maxBytes ? buf : null;
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  if (total === 0) return null;

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function exportFigmaNodePngs(opts: {
  accessToken: string;
  authMode?: "oauth" | "pat";
  fileKey: string;
  nodeIds: string[];
  scale?: number;
  fetchImpl?: typeof fetch;
}): Promise<ExportedFigmaPng[]> {
  if (!/^[A-Za-z0-9]{8,64}$/.test(opts.fileKey)) {
    throw new Error("Invalid Figma file key.");
  }
  const cleanIds = opts.nodeIds
    .map((id) => normalizeFigmaNodeId(id))
    .filter((id): id is string => Boolean(id))
    .slice(0, 4);
  if (cleanIds.length === 0) {
    throw new Error("At least one valid Figma node_id (e.g. 12:34) is required.");
  }

  const scale = Math.max(1, Math.min(2, Number(opts.scale ?? 2) || 2));
  const fetchFn = opts.fetchImpl ?? fetch;
  const headers = buildFigmaHeaders(opts.accessToken, opts.authMode ?? "oauth");

  const imgApiRes = await fetchFn(
    `${FIGMA_API_BASE}/images/${encodeURIComponent(opts.fileKey)}?ids=${encodeURIComponent(cleanIds.join(","))}&format=png&scale=${scale}`,
    { method: "GET", headers, signal: AbortSignal.timeout(15_000) },
  );
  if (imgApiRes.status === 401 || imgApiRes.status === 403) {
    throw new Error("Figma token unauthorized for image export.");
  }
  if (!imgApiRes.ok) {
    throw new Error(`Figma image export failed (HTTP ${imgApiRes.status}).`);
  }

  const data = (await imgApiRes.json().catch(() => null)) as {
    err?: string | null;
    images?: Record<string, string | null>;
  } | null;
  if (data?.err) {
    throw new Error(`Figma image export error: ${data.err}`);
  }

  const out: ExportedFigmaPng[] = [];
  for (const nodeId of cleanIds) {
    const imgUrl = data?.images?.[nodeId];
    if (!imgUrl || !isStrictPublicHttpUrl(imgUrl) || !imgUrl.startsWith("https://")) {
      continue;
    }
    try {
      await assertSafePublicUrl(imgUrl, { httpsOnly: true, skipDns: Boolean(opts.fetchImpl) });
    } catch {
      continue;
    }

    const dlRes = await fetchFn(imgUrl, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (!dlRes.ok) continue;

    const buf = await readResponseBytesLimited(dlRes, MAX_EXPORT_PNG_BYTES);
    if (!buf || !isPngSignature(buf)) continue;

    out.push({
      nodeId,
      bytes: buf,
      sha256: await computeBytesSha256Hex(buf),
      mimeType: "image/png",
      byteSize: buf.byteLength,
    });
  }

  return out;
}

export interface FigmaStorageAdmin {
  from: (table: string) => {
    insert: (row: Record<string, unknown>) => {
      select: (cols?: string) => {
        maybeSingle: () => PromiseLike<{ data: unknown; error: unknown }>;
      };
    };
    select: (cols?: string) => unknown;
  };
  storage: {
    from: (bucket: string) => {
      upload: (
        path: string,
        body: Uint8Array,
        opts: { contentType: string; upsert: boolean },
      ) => Promise<{ data: unknown; error: unknown }>;
      createSignedUrl: (
        path: string,
        expiresIn: number,
      ) => Promise<{ data: { signedUrl?: string } | null; error: unknown }>;
    };
  };
}

/**
 * Persists an exported Figma PNG privately in `chat-attachments` + `chat_attachments`,
 * records 24h untrusted taint, and optionally triggers Wave 0's
 * `invokeSensoryIngest({ source_kind: 'figma', media_kind: 'image' })`
 * (honoring `isMacMemoryMode`).
 */
export async function storeFigmaPngAndRemember(opts: {
  admin: FigmaStorageAdmin;
  userId: string;
  agentId?: string;
  sessionKey?: string;
  fileKey: string;
  fileName: string;
  canonicalUrl?: string | null;
  exported: ExportedFigmaPng;
  rememberVisually?: boolean;
  supabaseUrl?: string;
  serviceRoleKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  attachmentId: string | null;
  storageBucket: string;
  storagePath: string;
  signedUrl: string | null;
  taintRecorded: boolean;
  sensoryIngest: SensoryIngestResult | null;
}> {
  const safeNode = opts.exported.nodeId.replace(/[^0-9A-Za-z_-]+/g, "-");
  const fileLeaf = `figma-${opts.fileKey}-${safeNode}.png`;
  const storagePath = `${opts.userId}/figma/${opts.fileKey}/${crypto.randomUUID()}-${fileLeaf}`;

  const uploadRes = await opts.admin.storage.from(ATTACHMENT_BUCKET).upload(
    storagePath,
    opts.exported.bytes,
    { contentType: "image/png", upsert: false },
  );
  if (uploadRes.error) {
    throw new Error("Could not store Figma frame PNG in private attachment storage.");
  }

  const nowIso = new Date().toISOString();
  const { data: attRow, error: attErr } = await opts.admin
    .from("chat_attachments")
    .insert({
      user_id: opts.userId,
      bucket: ATTACHMENT_BUCKET,
      storage_path: storagePath,
      original_name: fileLeaf,
      declared_mime_type: "image/png",
      verified_mime_type: "image/png",
      kind: "image",
      size_bytes: opts.exported.byteSize,
      sha256: opts.exported.sha256,
      status: "ready",
      ready_at: nowIso,
      scanned_at: nowIso,
      capabilities: capabilitiesFor("image"),
    })
    .select("id")
    .maybeSingle();

  if (attErr) {
    throw new Error("Could not record Figma frame attachment metadata.");
  }

  const attachmentId =
    attRow && typeof attRow === "object" && typeof (attRow as { id?: unknown }).id === "string"
      ? (attRow as { id: string }).id
      : null;

  // Record 24-hour rolling taint whenever external Figma visual content is exported/ingested.
  const taint = await recordUntrustedTaint(opts.admin as unknown as TaintDbClient, {
    userId: opts.userId,
    agentId: opts.agentId ?? "luca",
    sessionKey: opts.sessionKey ?? "global",
    sourceKind: "figma",
    sourceRef: `${opts.fileKey}:${opts.exported.nodeId}`,
  });

  const signed = await opts.admin.storage.from(ATTACHMENT_BUCKET).createSignedUrl(storagePath, 900);
  const signedUrl = signed.data?.signedUrl ?? null;

  let sensoryIngest: SensoryIngestResult | null = null;
  if (opts.rememberVisually !== false && opts.supabaseUrl && opts.serviceRoleKey) {
    const macMode = await isMacMemoryMode(opts.admin as unknown as MemoryLocationClient, opts.userId);
    if (macMode) {
      sensoryIngest = { ok: true, skipped: true, skip_reason: "mac_memory_mode" };
    } else {
      sensoryIngest = await invokeSensoryIngest({
        supabaseUrl: opts.supabaseUrl,
        serviceRoleKey: opts.serviceRoleKey,
        fetchImpl: opts.fetchImpl,
        request: {
          user_id: opts.userId,
          agent_id: opts.agentId ?? "luca",
          media_kind: "image",
          source_kind: "figma",
          storage_bucket: ATTACHMENT_BUCKET,
          storage_path: storagePath,
          mime_type: "image/png",
          byte_size: opts.exported.byteSize,
          sha256: opts.exported.sha256,
          caption: `Figma frame ${opts.exported.nodeId} from ${opts.fileName}`,
          source_ref: opts.canonicalUrl ?? `https://www.figma.com/design/${opts.fileKey}`,
          untrusted_origin: true,
          metadata: {
            figma_file_key: opts.fileKey,
            figma_node_id: opts.exported.nodeId,
            attachment_id: attachmentId,
          },
        },
      });
    }
  }

  return {
    attachmentId,
    storageBucket: ATTACHMENT_BUCKET,
    storagePath,
    signedUrl,
    taintRecorded: taint.ok,
    sensoryIngest,
  };
}

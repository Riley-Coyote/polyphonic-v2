import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../cors.ts";
import { isAnonymousUser } from "../secret-compare.ts";
import { Sha256Stream } from "./sha256Stream.ts";
import { checkedExportHandoff, EXPORT_STALE_MS, openExportRecovery, sealExportRecovery, readArchiveBlock, reconcileUpload, type ArchivePiece, type UploadCheckpoint } from "./exportRecovery.ts";
import {
  ACCOUNT_EXPORT_FORMAT,
  ACCOUNT_EXPORT_VERSION,
  ACCOUNT_PORTABILITY_BUCKET,
  type AccountExportChunkRef,
  type AccountExportPayload,
  type ChunkedEncryptedArchive,
  type EncryptedArchiveChunk,
  type ImportIdMaps,
  type JsonRecord,
  type PortableAsset,
  type PortableTableConfig,
  EXCLUDED_PORTABILITY_TABLES,
  PORTABLE_TABLES,
  archiveFileName,
  assertArchivePayload,
  buildManifest,
  bytesToBase64,
  collectStorageRefsFromTables,
  createArchiveCryptoContext,
  createArchiveDecryptContext,
  createIdMaps,
  decryptArchive,
  decryptArchiveRowsChunk,
  encryptArchiveRowsChunk,
  encryptPayload,
  parsePortableArchiveText,
  redactPortableRow,
  rewriteStoragePathForUser,
  IMPORTABLE_ASSET_BUCKETS,
  importAssetContentType,
  isOwnedExportStorageRef,
  MAX_IMPORT_ASSET_BYTES,
  MAX_IMPORT_TOTAL_ASSET_BYTES,
  sha256Text,
  sourceRowId,
  tableCounts,
  transformRowForImport,
} from "./archive.ts";

type LooseTable = {
  Row: JsonRecord;
  Insert: JsonRecord;
  Update: JsonRecord;
  Relationships: [];
};

type LooseDatabase = {
  public: {
    Tables: Record<string, LooseTable>;
    Views: Record<string, LooseTable>;
    Functions: Record<string, never>;
    Enums: Record<string, string>;
    CompositeTypes: Record<string, never>;
  };
};

type SupabaseAdmin = ReturnType<typeof createClient<LooseDatabase>>;

const MAX_BUNDLED_ASSETS = 200;
// Kept modest so a single base64-encoded asset can never blow the isolate heap.
const MAX_SINGLE_ASSET_BYTES = 25 * 1024 * 1024;
const MAX_TOTAL_BUNDLED_ASSET_BYTES = 200 * 1024 * 1024;
const MAX_ARCHIVE_TEXT_CHARS = 50 * 1024 * 1024;
const MAX_ARCHIVE_CHUNKS = 2_000;
const BUNDLE_STORAGE_ASSETS = Deno.env.get("ACCOUNT_PORTABILITY_BUNDLE_ASSETS") !== "false";

export interface AuthContext {
  admin: SupabaseAdmin;
  user: { id: string; email?: string | null };
  authHeader: string;
}

export interface PreviewResult {
  archive_hash: string;
  export_id: string;
  exported_at: string;
  counts: Record<string, number>;
  assets: { total: number; missing: number };
  warnings: string[];
  duplicate_job_id: string | null;
  agent_mappings: Array<{
    source_id: string;
    target_id: string;
    mode: "resident-merge" | "keep" | "restored-id";
  }>;
  conflicts: Array<{ table: string; source_id: string; reason: string }>;
}

export interface ApplyResult {
  counts: Record<string, number>;
  warnings: string[];
  row_maps: number;
  assets_uploaded: number;
  assets_missing: number;
}

interface FullResolvedArchive {
  kind: "full";
  archiveText: string;
  archiveHash: string;
  payload: AccountExportPayload;
}

interface ChunkedResolvedArchive {
  kind: "chunked";
  archiveText: string;
  archiveHash: string;
  passphrase: string;
  archive: ChunkedEncryptedArchive;
  decryptContext?: Awaited<ReturnType<typeof createArchiveDecryptContext>>;
}

type ResolvedArchive = FullResolvedArchive | ChunkedResolvedArchive;

interface DeferredColumnUpdate {
  table: string;
  idColumn: string;
  targetRowId: string;
  column: string;
  value: string;
}

export function jsonResponse(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      "Content-Type": "application/json",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    },
  });
}

export async function requireAuth(req: Request): Promise<AuthContext> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) throw httpError("Missing authorization", 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) throw new Error("Supabase environment is not configured");

  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user }, error } = await authClient.auth.getUser();
  if (error || !user) throw httpError("Unauthorized", 401);
  if (isAnonymousUser(user)) throw httpError("Sign in with an account to use account portability", 403);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  return { admin, user, authHeader };
}

export async function readJsonBody(req: Request): Promise<JsonRecord> {
  try {
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid JSON body");
    return body as JsonRecord;
  } catch {
    throw httpError("Invalid JSON body", 400);
  }
}

export function requiredString(body: JsonRecord, key: string): string {
  const value = body[key];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw httpError(`${key} required`, 400);
  }
  return value;
}

export function handleError(req: Request, error: unknown): Response {
  const status = typeof (error as { status?: unknown })?.status === "number"
    ? (error as { status: number }).status
    : 500;
  const message = error instanceof Error ? error.message : "Unknown error";
  return jsonResponse(req, { error: message }, status);
}

export function httpError(message: string, status: number): Error & { status: number } {
  const error = new Error(message) as Error & { status: number };
  error.status = status;
  return error;
}

export async function createEncryptedAccountExport(
  admin: SupabaseAdmin,
  userId: string,
  passphrase: string,
): Promise<{
  exportId: string;
  fileName: string;
  archiveText: string;
  archiveHash: string;
  payload: AccountExportPayload;
}> {
  const exportId = crypto.randomUUID();
  const payload = await buildExportPayload(admin, userId, exportId);
  const encrypted = await encryptPayload(payload, passphrase);
  const archiveText = JSON.stringify(encrypted);
  const archiveHash = await sha256Text(archiveText);
  return {
    exportId,
    fileName: archiveFileName(exportId),
    archiveText,
    archiveHash,
    payload,
  };
}

// Exports run as a chain of short-lived slices. A single edge invocation cannot
// finish a large account (the worker is recycled once its CPU/wall budget is
// spent, which silently left jobs stuck in "processing"), so each slice does a
// bounded amount of work, persists its progress on the job row, and hands off
// to a fresh invocation of account-export-run.
const EXPORT_SLICE_BUDGET_MS = 8_000;
const EXPORT_SLICE_MAX_CHUNKS = 20;
const EXPORT_SLICE_MAX_ASSETS = 10;
const EXPORT_ROW_PAGE_SIZE = 500;

export interface ExportRunState {
  export_id: string;
  exported_at: string;
  expires_at: string;
  encryption: ChunkedEncryptedArchive["encryption"];
  phase: "tables" | "assets" | "assemble";
  table_index: number;
  page_offset: number;
  chunk_index: number;
  chunks: AccountExportChunkRef[];
  counts: Record<string, number>;
  warnings: string[];
  asset_refs: Array<{ bucket: string; path: string }>;
  asset_index: number;
  asset_files: string[];
  asset_total: number;
  asset_missing: number;
  asset_bytes: number;
  asset_bundled: number;
  assembly?: { index: number; pieces: ArchivePiece[]; upload: UploadCheckpoint };
}

export interface ExportRunPayload {
  job_id: string;
  user_id: string;
  passphrase: string;
  state?: ExportRunState | null;
  expires_at?: string;
}

/** Kicks off (or continues) an export chain in a fresh edge invocation. */
export async function startChunkedAccountExportJob(
  admin: SupabaseAdmin,
  userId: string,
  passphrase: string,
  jobId: string,
  expiresAt: string,
): Promise<void> {
  const payload = { job_id: jobId, user_id: userId, passphrase, state: null, expires_at: expiresAt };
  await saveExportRecovery(admin, payload);
  scheduleExportRun(payload, expiresAt);
}

function scheduleExportRun(payload: ExportRunPayload, expiresAt?: string): void {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return;
  const body = JSON.stringify(expiresAt ? { ...payload, expires_at: expiresAt } : payload);
  const task = checkedExportHandoff(() => fetch(`${supabaseUrl}/functions/v1/account-export-run`, {
    method: "POST",
    headers: { Authorization: `Bearer ${serviceRoleKey}`, apikey: serviceRoleKey, "Content-Type": "application/json" },
    body,
  })).catch(async (error) => {
    console.error("could not schedule export slice", payload.job_id, error instanceof Error ? error.message : "handoff failed");
    const admin = createClient<LooseDatabase>(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    await admin.from("account_portability_jobs").update({ errors: ["Export handoff failed; saved progress will be retried."] })
      .eq("id", payload.job_id).eq("user_id", payload.user_id).eq("status", "processing");
  });

  const runtime = globalThis as typeof globalThis & {
    EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void };
  };
  if (runtime.EdgeRuntime?.waitUntil) runtime.EdgeRuntime.waitUntil(task);
  else void task;
}

/**
 * Executes one bounded slice of an export job. Returns the phase reached so the
 * caller can report it; continuation is scheduled internally.
 */
/** Consecutive slice failures after which an export stops retrying and reports failure. */
const MAX_EXPORT_SLICE_FAILURES = 3;

export async function runExportSlice(
  admin: SupabaseAdmin,
  payload: ExportRunPayload,
  expiresAtFallback: string,
): Promise<{ status: "continue" | "completed" | "failed"; phase: string }> {
  const { job_id: jobId, user_id: userId, passphrase } = payload;
  let state: ExportRunState | null = null;
  let checkpoint: ExportRunPayload | null = null;
  let leaseStamp = "";
  let priorErrors: string[] = [];
  try {
    const { data: job, error: jobError } = await admin.from("account_portability_jobs").select("*")
      .eq("id", jobId).eq("user_id", userId).eq("direction", "export").maybeSingle();
    if (jobError || !job) throw new Error(jobError?.message || "Export job not found");
    priorErrors = Array.isArray(job.errors) ? job.errors.map(String) : [];
    if (typeof job.updated_at !== "string") throw new Error("Export timestamp missing");
    if (job.status !== "processing") return { status: job.status === "completed" ? "completed" : "failed", phase: "inactive" };
    const progress = (job.preview as { progress?: { active?: boolean } } | null)?.progress;
    if (progress?.active && Date.now() - Date.parse(String(job.updated_at)) < EXPORT_STALE_MS) {
      return { status: "continue", phase: "busy" };
    }
    leaseStamp = new Date().toISOString();
    const { data: claimed, error: claimError } = await admin.from("account_portability_jobs")
      .update({ updated_at: leaseStamp, preview: { progress: { active: true } } })
      .eq("id", jobId).eq("user_id", userId).eq("status", "processing").eq("updated_at", job.updated_at)
      .select("id").maybeSingle();
    if (claimError) throw new Error(claimError.message);
    if (!claimed) return { status: "continue", phase: "busy" };
    checkpoint = await loadExportRecovery(admin, userId, jobId);
    state = checkpoint?.state ?? payload.state ?? null;
    if (!state) {
      const context = await createArchiveCryptoContext(passphrase);
      state = {
        export_id: crypto.randomUUID(),
        exported_at: new Date().toISOString(),
        expires_at: expiresAtFallback,
        encryption: context.encryption,
        phase: "tables",
        table_index: 0,
        page_offset: 0,
        chunk_index: 0,
        chunks: [],
        counts: {},
        warnings: [],
        asset_refs: [],
        asset_index: 0,
        asset_files: [],
        asset_total: 0,
        asset_missing: 0,
        asset_bytes: 0,
        asset_bundled: 0,
      };
    }

    // Checkpoint before work, so a killed isolate can be restarted independently.
    await saveExportRecovery(admin, { job_id: jobId, user_id: userId, passphrase, state });
    const context = await createArchiveDecryptContext(passphrase, state.encryption);
    const started = Date.now();
    const outOfBudget = () => Date.now() - started > EXPORT_SLICE_BUDGET_MS;

    if (state.phase === "tables") {
      let chunksThisSlice = 0;
      while (state.table_index < PORTABLE_TABLES.length) {
        const config = PORTABLE_TABLES[state.table_index];
        if (state.counts[config.name] === undefined) state.counts[config.name] = 0;
        if (!config.userColumn) {
          state.table_index += 1;
          state.page_offset = 0;
          continue;
        }

        const { data, error } = await admin
          .from(config.name)
          .select("*")
          .eq(config.userColumn, userId)
          .order(config.idColumn || config.userColumn, { ascending: true })
          .range(state.page_offset, state.page_offset + EXPORT_ROW_PAGE_SIZE - 1);
        if (error) {
          state.warnings.push(`${config.name} could not be exported: ${error.message}`);
          state.table_index += 1;
          state.page_offset = 0;
          continue;
        }

        const rows = (data || []) as JsonRecord[];
        const redacted = rows.map((row) => redactPortableRow(config, row));
        state.counts[config.name] += redacted.length;
        for (const ref of collectStorageRefsFromTables({ [config.name]: redacted }, userId)) {
          state.asset_refs.push(ref);
        }

        if (redacted.length > 0) {
          const encryptedChunk = await encryptArchiveRowsChunk(config.name, state.chunk_index, redacted, context);
          const chunkText = JSON.stringify(encryptedChunk);
          const chunkPath = `${userId}/${jobId}/chunks/${String(state.chunk_index).padStart(6, "0")}-${safeStorageName(config.name)}.json`;
          const { error: uploadError } = await admin.storage
            .from(ACCOUNT_PORTABILITY_BUCKET)
            .upload(chunkPath, new Blob([chunkText], { type: "application/json" }), {
              upsert: true,
              contentType: "application/json",
            });
          if (uploadError) throw new Error(`Could not upload ${config.name} chunk: ${uploadError.message}`);
          state.chunks.push({
            table: config.name,
            index: state.chunk_index,
            row_count: redacted.length,
            storage_bucket: ACCOUNT_PORTABILITY_BUCKET,
            storage_path: chunkPath,
            sha256: await sha256Text(chunkText),
          });
          state.chunk_index += 1;
          chunksThisSlice += 1;
        }

        if (rows.length < EXPORT_ROW_PAGE_SIZE) {
          state.table_index += 1;
          state.page_offset = 0;
        } else {
          state.page_offset += EXPORT_ROW_PAGE_SIZE;
        }

        if (outOfBudget() || chunksThisSlice >= EXPORT_SLICE_MAX_CHUNKS) {
          await persistExportState(admin, userId, jobId, passphrase, state, `tables:${config.name}`);
          scheduleExportRun({ job_id: jobId, user_id: userId, passphrase, state });
          return { status: "continue", phase: "tables" };
        }
      }

      if (BUNDLE_STORAGE_ASSETS) {
        for (const ref of await listWorkspaceStorageRefs(admin, userId, state.warnings)) {
          state.asset_refs.push(ref);
        }
      }
      state.asset_refs = uniqueRefs(state.asset_refs);
      state.phase = "assets";
      await persistExportState(admin, userId, jobId, passphrase, state, "assets");
      scheduleExportRun({ job_id: jobId, user_id: userId, passphrase, state });
      return { status: "continue", phase: "assets" };
    }

    if (state.phase === "assets") {
      let processed = 0;
      while (state.asset_index < state.asset_refs.length) {
        const ref = state.asset_refs[state.asset_index];
        const asset = await encodeExportAsset(admin, userId, ref, state);
        const assetPath = `${userId}/${jobId}/assets/${String(state.asset_index).padStart(6, "0")}.json`;
        const { error: uploadError } = await admin.storage
          .from(ACCOUNT_PORTABILITY_BUCKET)
          .upload(assetPath, new Blob([JSON.stringify(asset)], { type: "application/json" }), {
            upsert: true,
            contentType: "application/json",
          });
        if (uploadError) throw new Error(`Could not stage asset: ${uploadError.message}`);
        state.asset_files.push(assetPath);
        state.asset_total += 1;
        if (asset.missing) state.asset_missing += 1;
        state.asset_index += 1;
        processed += 1;

        if (outOfBudget() || processed >= EXPORT_SLICE_MAX_ASSETS) {
          await persistExportState(admin, userId, jobId, passphrase, state, "assets");
          scheduleExportRun({ job_id: jobId, user_id: userId, passphrase, state });
          return { status: "continue", phase: "assets" };
        }
      }
      state.phase = "assemble";
      await persistExportState(admin, userId, jobId, passphrase, state, "assemble");
      scheduleExportRun({ job_id: jobId, user_id: userId, passphrase, state });
      return { status: "continue", phase: "assemble" };
    }

    // Assemble: stream the final archive straight out of the staged files, so
    // memory stays flat and no re-encryption work is needed.
    const result = await assembleChunkedExport(admin, userId, jobId, passphrase, state, outOfBudget);
    if (!result) {
      await persistExportState(admin, userId, jobId, passphrase, state, "assemble");
      scheduleExportRun({ job_id: jobId, user_id: userId, passphrase, state });
      return { status: "continue", phase: "assemble" };
    }
    const { error: updateError } = await admin
      .from("account_portability_jobs")
      .update({
        status: "completed",
        archive_hash: result.archiveHash,
        file_name: result.fileName,
        storage_bucket: ACCOUNT_PORTABILITY_BUCKET,
        storage_path: result.storagePath,
        counts: state.counts,
        warnings: state.warnings,
        manifest: result.manifest,
        preview: { progress: { stage: "completed", chunks: state.chunks.length, assets: state.asset_total } },
        expires_at: state.expires_at || expiresAtFallback,
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("user_id", userId);
    if (updateError) throw new Error(updateError.message);
    await deleteExportJobChunks(admin, userId, jobId).catch(() => {});
    return { status: "completed", phase: "completed" };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown export error";
    const errors = [...priorErrors, message].slice(-MAX_EXPORT_SLICE_FAILURES);
    const exhausted = errors.length >= MAX_EXPORT_SLICE_FAILURES;
    console.error("account export slice failed", jobId, message);
    // Preserve the last committed state and staged files. Status polling or the
    // existing maintenance job retries after the lease expires, but a job that
    // keeps failing must stop retrying and tell the user instead of hanging.
    await admin.from("account_portability_jobs").update({
      errors,
      ...(exhausted ? { status: "failed" } : {}),
    }).eq("id", jobId).eq("user_id", userId).eq("status", "processing");
    if (exhausted) await deleteExportJobChunks(admin, userId, jobId).catch(() => {});
    return { status: exhausted ? "failed" : "continue", phase: state?.phase || "unknown" };
  }
}

function recoveryCredential(): string {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!key) throw new Error("Export recovery is not configured");
  return key;
}

async function saveExportRecovery(admin: SupabaseAdmin, payload: ExportRunPayload): Promise<void> {
  const sealed = await sealExportRecovery(payload, recoveryCredential());
  const { error } = await admin.storage.from(ACCOUNT_PORTABILITY_BUCKET)
    .upload(`${payload.user_id}/${payload.job_id}/recovery.json`, new Blob([sealed]), { upsert: true, contentType: "application/json" });
  if (error) throw new Error(`Could not checkpoint export: ${error.message}`);
}

async function loadExportRecovery(admin: SupabaseAdmin, userId: string, jobId: string): Promise<ExportRunPayload | null> {
  const { data, error } = await admin.storage.from(ACCOUNT_PORTABILITY_BUCKET).download(`${userId}/${jobId}/recovery.json`);
  if (error) {
    const status = String((error as { statusCode?: unknown }).statusCode);
    if (status === "404" || status === "400" && error.message === "Object not found") return null;
    throw new Error(`Could not read export checkpoint: ${error.message}`);
  }
  if (!data) return null;
  return openExportRecovery<ExportRunPayload>(await data.text(), recoveryCredential());
}

export async function recoverStalledExport(admin: SupabaseAdmin, userId: string, jobId: string): Promise<boolean> {
  const payload = await loadExportRecovery(admin, userId, jobId);
  if (!payload || payload.user_id !== userId || payload.job_id !== jobId) return false;
  if (Date.parse(payload.state?.expires_at || payload.expires_at || "") <= Date.now()) return false;
  scheduleExportRun(payload);
  return true;
}

async function persistExportState(
  admin: SupabaseAdmin,
  userId: string,
  jobId: string,
  passphrase: string,
  state: ExportRunState,
  stage: string,
  active = false,
): Promise<void> {
  await saveExportRecovery(admin, { job_id: jobId, user_id: userId, passphrase, state });
  const { error } = await admin
    .from("account_portability_jobs")
    .update({
      counts: state.counts,
      preview: {
        progress: {
          stage,
          active,
          phase: state.phase,
          tables_done: state.table_index,
          total_tables: PORTABLE_TABLES.length,
          chunks: state.chunk_index,
          assets_done: state.asset_index,
          assets_total: state.asset_refs.length,
        },
      },
      updated_at: new Date().toISOString(),
    })
    .eq("id", jobId)
    .eq("user_id", userId);
  if (error) throw new Error(`Export progress update failed: ${error.message}`);
}

/** Downloads and base64-encodes a single asset, honouring the archive budgets. */
async function encodeExportAsset(
  admin: SupabaseAdmin,
  userId: string,
  ref: { bucket: string; path: string },
  state: ExportRunState,
): Promise<PortableAsset> {
  if (!BUNDLE_STORAGE_ASSETS) {
    return { ...ref, missing: true, error: "assets not bundled" };
  }
  if (!isOwnedExportStorageRef(ref.bucket, ref.path, userId)) {
    state.warnings.push(`Storage asset skipped because it is outside the caller's allowed buckets/prefix: ${ref.bucket}/${ref.path}`);
    return { ...ref, missing: true, error: "disallowed storage reference" };
  }
  if (state.asset_bundled >= MAX_BUNDLED_ASSETS) {
    state.warnings.push(`Storage asset skipped because the export reached the bundled asset limit: ${ref.bucket}/${ref.path}`);
    return { ...ref, missing: true, error: "bundled asset limit reached" };
  }

  const knownSize = await storageObjectSize(admin, ref.bucket, ref.path, userId);
  if (knownSize === null) {
    state.warnings.push(`Storage asset size unknown; not bundled: ${ref.bucket}/${ref.path}`);
    return { ...ref, missing: true, error: "size unknown" };
  }
  if (knownSize > MAX_SINGLE_ASSET_BYTES) {
    state.warnings.push(`Storage asset too large for encrypted archive: ${ref.bucket}/${ref.path}`);
    return { ...ref, size: knownSize, missing: true, error: "asset too large" };
  }
  if (state.asset_bytes + knownSize > MAX_TOTAL_BUNDLED_ASSET_BYTES) {
    state.warnings.push(`Storage asset skipped to keep the export under archive limits: ${ref.bucket}/${ref.path}`);
    return { ...ref, size: knownSize, missing: true, error: "archive asset budget reached" };
  }

  const { data, error } = await admin.storage.from(ref.bucket).download(ref.path);
  if (error || !data) {
    state.warnings.push(`Storage asset missing: ${ref.bucket}/${ref.path}`);
    return { ...ref, missing: true, error: error?.message || "missing" };
  }
  const buffer = await data.arrayBuffer();
  state.asset_bytes += buffer.byteLength;
  state.asset_bundled += 1;
  return {
    ...ref,
    content_type: data.type || "application/octet-stream",
    size: buffer.byteLength,
    base64: bytesToBase64(new Uint8Array(buffer)),
  };
}

async function assembleChunkedExport(
  admin: SupabaseAdmin, userId: string, jobId: string, passphrase: string,
  state: ExportRunState, outOfBudget: () => boolean,
): Promise<{ manifest: ChunkedEncryptedArchive["manifest"]; fileName: string; storagePath: string; archiveHash: string } | null> {
  const fileName = archiveFileName(state.export_id);
  const storagePath = `${userId}/${jobId}/${fileName}`;
  const header = {
    format: ACCOUNT_EXPORT_FORMAT, version: ACCOUNT_EXPORT_VERSION, mode: "chunked" as const,
    encryption: state.encryption, export_id: state.export_id, exported_at: state.exported_at, source_user_id: userId,
  };
  const manifest = { app: "polyphonic", tables: state.counts,
    assets: { total: state.asset_total, missing: state.asset_missing }, excluded: [...EXCLUDED_PORTABILITY_TABLES] } as ChunkedEncryptedArchive["manifest"];
  const assembly = state.assembly ??= { index: 0, pieces: [], upload: { offset: 0 } };
  const totalPieces = state.chunks.length + state.asset_files.length + 3;
  // Each JSON fragment is durable before its cursor advances. Replaying an
  // interrupted fragment overwrites the same path, preserving archive format.
  while (assembly.index < totalPieces) {
    const index = assembly.index;
    let text: string;
    if (index === 0) text = `${JSON.stringify(header).slice(0, -1)},"chunks":[`;
    else if (index <= state.chunks.length) {
      const ref = state.chunks[index - 1];
      const chunkText = await downloadServerStagedChunkText(admin, userId, jobId, ref);
      text = `${index === 1 ? "" : ","}${JSON.stringify({ ...ref, inline_payload: chunkText })}`;
    } else if (index === state.chunks.length + 1) text = `],"assets":[`;
    else if (index < totalPieces - 1) {
      const assetIndex = index - state.chunks.length - 2;
      const { data, error } = await admin.storage.from(ACCOUNT_PORTABILITY_BUCKET).download(state.asset_files[assetIndex]);
      if (error || !data) throw new Error("Staged export asset missing");
      text = `${assetIndex === 0 ? "" : ","}${await data.text()}`;
    } else text = `],"warnings":${JSON.stringify(state.warnings)},"manifest":${JSON.stringify(manifest)}}`;
    const blob = new Blob([text], { type: "application/json" });
    const path = `${userId}/${jobId}/assembly/${String(index).padStart(6, "0")}.json`;
    const { error } = await admin.storage.from(ACCOUNT_PORTABILITY_BUCKET).upload(path, blob, { upsert: true });
    if (error) throw new Error(`Could not stage archive fragment: ${error.message}`);
    assembly.pieces.push({ path, bytes: blob.size });
    assembly.index += 1;
    await persistExportState(admin, userId, jobId, passphrase, state, "assemble:packaging", true);
    if (outOfBudget()) return null;
  }
  const total = assembly.pieces.reduce((sum, piece) => sum + piece.bytes, 0);
  const headers = { Authorization: `Bearer ${recoveryCredential()}`, "Tus-Resumable": "1.0.0" };
  const baseUrl = Deno.env.get("SUPABASE_URL");
  if (!baseUrl) throw new Error("Export upload is not configured");
  if (!assembly.upload.url) {
    const metadata = Object.entries({ bucketName: ACCOUNT_PORTABILITY_BUCKET, objectName: storagePath, contentType: "application/json", cacheControl: "3600" })
      .map(([key, value]) => `${key} ${bytesToBase64(new TextEncoder().encode(value))}`).join(",");
    const response = await fetch(`${baseUrl}/storage/v1/upload/resumable`, {
      method: "POST", headers: { ...headers, "Upload-Length": String(total), "Upload-Metadata": metadata, "x-upsert": "true" },
    });
    if (!response.ok) throw new Error(`Could not start archive upload (${response.status})`);
    const location = response.headers.get("Location");
    await response.body?.cancel();
    if (!location) throw new Error("Archive upload location missing");
    const url = new URL(location, baseUrl);
    if (url.origin !== new URL(baseUrl).origin) throw new Error("Unexpected archive upload origin");
    assembly.upload.url = url.href;
    await persistExportState(admin, userId, jobId, passphrase, state, "assemble:upload", true);
  }
  const uploadUrl = assembly.upload.url;
  if (!uploadUrl) throw new Error("Archive upload location missing");
  const head = await fetch(uploadUrl, { method: "HEAD", headers });
  if (head.status === 404 || head.status === 410) {
    assembly.upload = { offset: 0 };
    await persistExportState(admin, userId, jobId, passphrase, state, "assemble:upload", true);
    return null;
  }
  if (!head.ok) throw new Error(`Could not check archive upload (${head.status})`);
  const serverOffset = Number(head.headers.get("Upload-Offset"));
  await head.body?.cancel();
  const read = (offset: number) => readArchiveBlock(assembly.pieces, offset, async (path) => {
    const { data, error } = await admin.storage.from(ACCOUNT_PORTABILITY_BUCKET).download(path);
    if (error || !data) throw new Error("Staged archive fragment missing");
    return data;
  });
  const hash = await reconcileUpload(assembly.upload, serverOffset, total, read);
  while (assembly.upload.offset < total) {
    const bytes = await read(assembly.upload.offset);
    const response = await fetch(uploadUrl, { method: "PATCH", headers: {
      ...headers, "Upload-Offset": String(assembly.upload.offset), "Content-Type": "application/offset+octet-stream",
    }, body: new Blob([bytes]) });
    if (!response.ok) throw new Error(`Archive block upload failed (${response.status})`);
    const nextOffset = Number(response.headers.get("Upload-Offset"));
    await response.body?.cancel();
    if (nextOffset !== assembly.upload.offset + bytes.length) throw new Error("Archive upload offset mismatch");
    hash.update(bytes);
    assembly.upload.offset = nextOffset;
    assembly.upload.hash = hash.snapshot();
    await persistExportState(admin, userId, jobId, passphrase, state, "assemble:upload", true);
    if (outOfBudget() && nextOffset < total) return null;
  }
  return { manifest, fileName, storagePath, archiveHash: hash.hex() };
}

/** Removes the scratch chunk/asset objects of an export job, keeping the archive. */
export async function deleteExportJobChunks(
  admin: SupabaseAdmin,
  userId: string,
  jobId: string,
): Promise<number> {
  let removed = 0;
  for (const folder of ["chunks", "assets", "assembly"]) {
    const prefix = `${userId}/${jobId}/${folder}`;
    const { data, error } = await admin.storage.from(ACCOUNT_PORTABILITY_BUCKET).list(prefix, { limit: 1000 });
    if (error || !data?.length) continue;
    const paths = data.map((item: { name: string }) => `${prefix}/${item.name}`);
    const { error: removeError } = await admin.storage.from(ACCOUNT_PORTABILITY_BUCKET).remove(paths);
    if (!removeError) removed += paths.length;
  }
  await admin.storage.from(ACCOUNT_PORTABILITY_BUCKET).remove([`${userId}/${jobId}/recovery.json`]);
  return removed;
}

export async function decryptArchiveBody(body: JsonRecord): Promise<{ archiveText: string; payload: AccountExportPayload; archiveHash: string }> {
  const archiveText = requiredString(body, "archive_text");
  const passphrase = requiredString(body, "passphrase");
  const archive = parsePortableArchiveText(archiveText);
  if (!("payload" in archive)) throw new Error("Use resolveArchiveBody for chunked archives");
  const payload = await decryptArchive(archive, passphrase);
  return { archiveText, payload: assertArchivePayload(payload), archiveHash: await sha256Text(archiveText) };
}

export async function resolveArchiveBody(body: JsonRecord): Promise<ResolvedArchive> {
  const archiveText = requiredString(body, "archive_text");
  if (archiveText.length > MAX_ARCHIVE_TEXT_CHARS) {
    throw httpError("Archive exceeds maximum allowed size", 413);
  }
  const passphrase = requiredString(body, "passphrase");
  const archive = parsePortableArchiveText(archiveText);
  const archiveHash = await sha256Text(archiveText);
  if (!("payload" in archive)) {
    if (archive.chunks.length > MAX_ARCHIVE_CHUNKS) {
      throw httpError("Archive exceeds maximum chunk count", 400);
    }
    return { kind: "chunked", archiveText, archiveHash, passphrase, archive };
  }
  const payload = await decryptArchive(archive, passphrase);
  return { kind: "full", archiveText, payload: assertArchivePayload(payload), archiveHash };
}

export async function buildImportPreview(
  admin: SupabaseAdmin,
  payload: AccountExportPayload,
  targetUserId: string,
  archiveHash: string,
): Promise<{ preview: PreviewResult; maps: ImportIdMaps }> {
  const existingAgentIds = await fetchExistingAgentIds(admin, targetUserId);
  const maps = createIdMaps(payload, existingAgentIds);
  const warnings = [...(payload.warnings || [])];
  const conflicts = await collectImportConflicts(admin, payload, targetUserId, maps);
  const duplicateJobId = await findDuplicateCompletedImport(admin, targetUserId, archiveHash);
  const agentMappings = (payload.tables.agent_configs || [])
    .map((row) => {
      const sourceId = typeof row.id === "string" ? row.id : "";
      if (!sourceId) return null;
      const targetId = maps.agents[sourceId] || sourceId;
      return {
        source_id: sourceId,
        target_id: targetId,
        mode: sourceId === targetId && isResidentAgent(sourceId)
          ? "resident-merge" as const
          : sourceId === targetId
            ? "keep" as const
            : "restored-id" as const,
      };
    })
    .filter(Boolean) as PreviewResult["agent_mappings"];

  if (payload.version !== ACCOUNT_EXPORT_VERSION || payload.format !== ACCOUNT_EXPORT_FORMAT) {
    warnings.push("Archive format is not the current Polyphonic export format.");
  }

  return {
    maps,
    preview: {
      archive_hash: archiveHash,
      export_id: payload.export_id,
      exported_at: payload.exported_at,
      counts: tableCounts(payload.tables),
      assets: payload.manifest?.assets ?? {
        total: payload.assets?.length ?? 0,
        missing: (payload.assets || []).filter((asset) => asset.missing).length,
      },
      warnings,
      duplicate_job_id: duplicateJobId,
      agent_mappings: agentMappings,
      conflicts,
    },
  };
}

export async function buildImportPreviewForArchive(
  admin: SupabaseAdmin,
  resolved: ResolvedArchive,
  targetUserId: string,
): Promise<{ preview: PreviewResult; maps: ImportIdMaps }> {
  if (resolved.kind === "full") {
    return buildImportPreview(admin, resolved.payload, targetUserId, resolved.archiveHash);
  }

  const existingAgentIds = await fetchExistingAgentIds(admin, targetUserId);
  const minimalPayload = await buildMinimalPayloadForIdMaps(admin, resolved);
  const maps = createIdMaps(minimalPayload, existingAgentIds);
  const conflicts = await collectImportConflictsForArchive(admin, resolved, targetUserId, maps);
  const duplicateJobId = await findDuplicateCompletedImport(admin, targetUserId, resolved.archiveHash);
  const agentMappings = (minimalPayload.tables.agent_configs || [])
    .map((row) => {
      const sourceId = typeof row.id === "string" ? row.id : "";
      if (!sourceId) return null;
      const targetId = maps.agents[sourceId] || sourceId;
      return {
        source_id: sourceId,
        target_id: targetId,
        mode: sourceId === targetId && isResidentAgent(sourceId)
          ? "resident-merge" as const
          : sourceId === targetId
            ? "keep" as const
            : "restored-id" as const,
      };
    })
    .filter(Boolean) as PreviewResult["agent_mappings"];

  return {
    maps,
    preview: {
      archive_hash: resolved.archiveHash,
      export_id: resolved.archive.export_id,
      exported_at: resolved.archive.exported_at,
      counts: resolved.archive.manifest.tables,
      assets: resolved.archive.manifest.assets,
      warnings: [...(resolved.archive.warnings || [])],
      duplicate_job_id: duplicateJobId,
      agent_mappings: agentMappings,
      conflicts,
    },
  };
}

export async function applyImportPayload(
  admin: SupabaseAdmin,
  payload: AccountExportPayload,
  targetUserId: string,
  importJobId: string,
  maps: ImportIdMaps,
): Promise<ApplyResult> {
  const warnings = [...(payload.warnings || [])];
  const counts: Record<string, number> = {};
  const deferredUpdates: DeferredColumnUpdate[] = [];
  let rowMaps = 0;
  const assetStats = await uploadAssetsForImport(admin, payload, targetUserId, importJobId, maps, warnings);

  for (const config of PORTABLE_TABLES) {
    counts[config.name] = 0;
    if (config.readOnly) continue;

    const sourceRows = payload.tables[config.name] || [];
    if (sourceRows.length === 0) continue;

    const prepared: Array<{ source: JsonRecord; target: JsonRecord }> = [];
    for (const source of sourceRows) {
      if (await shouldSkipExistingTarget(admin, config, source, targetUserId, maps)) {
        warnings.push(`${config.name}:${sourceRowId(config, source)} already exists in the target account; skipped.`);
        continue;
      }
      prepared.push({
        source,
        target: transformRowForImport(config, source, targetUserId, maps, importJobId, payload.export_id),
      });
    }

    if (prepared.length === 0) continue;

    for (const batch of chunk(prepared, importBatchSizeFor(config))) {
      const rows = batch.map((item) => item.target);
      const mapRows = batch
        .map((item) => buildMapRow(config, item.source, targetUserId, importJobId, maps))
        .filter(Boolean) as JsonRecord[];
      await insertRowMaps(admin, mapRows);
      rowMaps += mapRows.length;

      const query = config.onConflict
        ? admin.from(config.name).upsert(rows, { onConflict: config.onConflict })
        : admin.from(config.name).insert(rows);
      const { error } = await query;
      if (error) throw new Error(`Import failed on ${config.name}: ${error.message}`);

      counts[config.name] += rows.length;
      deferredUpdates.push(...buildDeferredColumnUpdates(config, batch, maps, warnings));
    }
  }

  await applyDeferredColumnUpdates(admin, targetUserId, deferredUpdates, warnings);
  const bridgeStats = await ensureImportedHypomnemaContinuity(admin, targetUserId, importJobId);
  warnings.push(...bridgeStats.warnings);
  if (bridgeStats.created > 0) {
    counts.hypomnema_entry = (counts.hypomnema_entry || 0) + bridgeStats.created;
    rowMaps += bridgeStats.rowMaps;
  }

  return {
    counts,
    warnings,
    row_maps: rowMaps,
    assets_uploaded: assetStats.uploaded,
    assets_missing: assetStats.missing,
  };
}

export async function applyImportArchive(
  admin: SupabaseAdmin,
  resolved: ResolvedArchive,
  targetUserId: string,
  importJobId: string,
  maps: ImportIdMaps,
): Promise<ApplyResult> {
  if (resolved.kind === "full") {
    return applyImportPayload(admin, resolved.payload, targetUserId, importJobId, maps);
  }

  const warnings = [...(resolved.archive.warnings || [])];
  const counts: Record<string, number> = {};
  const deferredUpdates: DeferredColumnUpdate[] = [];
  let rowMaps = 0;
  const assetPayload = archiveShellPayload(resolved.archive);
  const assetStats = await uploadAssetsForImport(admin, assetPayload, targetUserId, importJobId, maps, warnings);

  for (const config of PORTABLE_TABLES) {
    counts[config.name] = 0;
    if (config.readOnly) continue;

    for await (const sourceRows of iterateArchiveRows(admin, resolved, config.name)) {
      if (sourceRows.length === 0) continue;
      const prepared: Array<{ source: JsonRecord; target: JsonRecord }> = [];
      for (const source of sourceRows) {
        if (await shouldSkipExistingTarget(admin, config, source, targetUserId, maps)) {
          warnings.push(`${config.name}:${sourceRowId(config, source)} already exists in the target account; skipped.`);
          continue;
        }
        prepared.push({
          source,
          target: transformRowForImport(config, source, targetUserId, maps, importJobId, resolved.archive.export_id),
        });
      }

      for (const batch of chunk(prepared, importBatchSizeFor(config))) {
        if (batch.length === 0) continue;
        const rows = batch.map((item) => item.target);
        const mapRows = batch
          .map((item) => buildMapRow(config, item.source, targetUserId, importJobId, maps))
          .filter(Boolean) as JsonRecord[];
        await insertRowMaps(admin, mapRows);
        rowMaps += mapRows.length;

        const query = config.onConflict
          ? admin.from(config.name).upsert(rows, { onConflict: config.onConflict })
          : admin.from(config.name).insert(rows);
        const { error } = await query;
        if (error) throw new Error(`Import failed on ${config.name}: ${error.message}`);

        counts[config.name] += rows.length;
        deferredUpdates.push(...buildDeferredColumnUpdates(config, batch, maps, warnings));
      }
    }
  }

  await applyDeferredColumnUpdates(admin, targetUserId, deferredUpdates, warnings);
  const bridgeStats = await ensureImportedHypomnemaContinuity(admin, targetUserId, importJobId);
  warnings.push(...bridgeStats.warnings);
  if (bridgeStats.created > 0) {
    counts.hypomnema_entry = (counts.hypomnema_entry || 0) + bridgeStats.created;
    rowMaps += bridgeStats.rowMaps;
  }

  return {
    counts,
    warnings,
    row_maps: rowMaps,
    assets_uploaded: assetStats.uploaded,
    assets_missing: assetStats.missing,
  };
}

export function startAccountImportJob(
  admin: SupabaseAdmin,
  resolved: ResolvedArchive,
  targetUserId: string,
  importJobId: string,
  maps: ImportIdMaps,
): void {
  const task = runAccountImportJob(admin, resolved, targetUserId, importJobId, maps);
  const runtime = globalThis as typeof globalThis & {
    EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void };
  };
  if (runtime.EdgeRuntime?.waitUntil) {
    runtime.EdgeRuntime.waitUntil(task);
  } else {
    void task;
  }
}

async function runAccountImportJob(
  admin: SupabaseAdmin,
  resolved: ResolvedArchive,
  targetUserId: string,
  importJobId: string,
  maps: ImportIdMaps,
): Promise<void> {
  try {
    const result = await applyImportArchive(admin, resolved, targetUserId, importJobId, maps);
    const { error: updateError } = await admin
      .from("account_portability_jobs")
      .update({
        status: "completed",
        counts: result.counts,
        warnings: result.warnings,
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", importJobId)
      .eq("user_id", targetUserId);
    if (updateError) throw new Error(updateError.message);
  } catch (error) {
    const errors = [error instanceof Error ? error.message : "Unknown import error"];
    try {
      const deleted = await rollbackImportJob(admin, targetUserId, importJobId);
      const deletedCount = Object.values(deleted).reduce((sum, count) => sum + count, 0);
      errors.push(`Rolled back ${deletedCount} rows from the failed import job.`);
    } catch (rollbackError) {
      errors.push(`Rollback after import failure failed: ${rollbackError instanceof Error ? rollbackError.message : "Unknown rollback error"}`);
    }
    await admin
      .from("account_portability_jobs")
      .update({
        status: "failed",
        errors,
        updated_at: new Date().toISOString(),
      })
      .eq("id", importJobId)
      .eq("user_id", targetUserId);
  }
}

export async function rollbackFailedImportAttempts(
  admin: SupabaseAdmin,
  targetUserId: string,
  archiveHash: string,
): Promise<string[]> {
  const { data, error } = await admin
    .from("account_portability_jobs")
    .select("id")
    .eq("user_id", targetUserId)
    .eq("direction", "import")
    .eq("archive_hash", archiveHash)
    .eq("status", "failed");
  if (error) throw new Error(error.message);

  const rolledBack: string[] = [];
  for (const job of data || []) {
    const jobId = typeof job.id === "string" ? job.id : "";
    if (!jobId) continue;
    await rollbackImportJob(admin, targetUserId, jobId);
    const { error: updateError } = await admin
      .from("account_portability_jobs")
      .update({
        status: "rolled_back",
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("user_id", targetUserId);
    if (updateError) throw new Error(updateError.message);
    rolledBack.push(jobId);
  }
  return rolledBack;
}

export async function rollbackImportJob(admin: SupabaseAdmin, targetUserId: string, jobId: string): Promise<Record<string, number>> {
  const { data: maps, error } = await admin
    .from("account_portability_row_map")
    .select("table_name,target_id")
    .eq("user_id", targetUserId)
    .eq("job_id", jobId);
  if (error) throw new Error(error.message);

  const byTable = new Map<string, string[]>();
  const mapRows = (maps || []) as Array<{ table_name?: unknown; target_id?: unknown }>;
  for (const row of mapRows) {
    if (typeof row.table_name !== "string" || typeof row.target_id !== "string") continue;
    if (!row?.table_name || !row?.target_id) continue;
    const config = PORTABLE_TABLES.find((item) => item.name === row.table_name);
    if (!config?.idColumn || config.readOnly) continue;
    const ids = byTable.get(row.table_name) || [];
    ids.push(row.target_id);
    byTable.set(row.table_name, ids);
  }

  const deleted: Record<string, number> = {};
  const reverseTables = [...PORTABLE_TABLES].reverse();
  for (const config of reverseTables) {
    const ids = byTable.get(config.name);
    if (!ids?.length || !config.idColumn) continue;
    deleted[config.name] = 0;
    for (const batch of chunk([...new Set(ids)], 100)) {
      const { count, error: deleteError } = await admin
        .from(config.name)
        .delete({ count: "exact" })
        .eq(config.userColumn || "user_id", targetUserId)
        .in(config.idColumn, batch);
      if (deleteError) throw new Error(`Rollback failed on ${config.name}: ${deleteError.message}`);
      deleted[config.name] += count || 0;
    }
  }

  return deleted;
}

async function buildExportPayload(admin: SupabaseAdmin, userId: string, exportId: string): Promise<AccountExportPayload> {
  const tables: Record<string, JsonRecord[]> = {};
  const warnings: string[] = [];

  for (const config of PORTABLE_TABLES) {
    tables[config.name] = [];
    if (!config.userColumn) continue;
    const rows = await fetchTableRows(admin, config, userId, warnings);
    tables[config.name] = rows.map((row) => redactPortableRow(config, row));
  }

  const refs = collectStorageRefsFromTables(tables, userId);
  if (BUNDLE_STORAGE_ASSETS) {
    refs.push(...await listWorkspaceStorageRefs(admin, userId, warnings));
  }
  const assets = BUNDLE_STORAGE_ASSETS
    ? await downloadAssets(admin, userId, uniqueRefs(refs), warnings)
    : deferredAssets(uniqueRefs(refs), warnings);

  const manifest = buildManifest(tables, assets, warnings);
  return {
    format: ACCOUNT_EXPORT_FORMAT,
    version: ACCOUNT_EXPORT_VERSION,
    export_id: exportId,
    exported_at: new Date().toISOString(),
    source_user_id: userId,
    manifest,
    tables,
    assets,
    warnings,
  };
}

function deferredAssets(
  refs: Array<{ bucket: string; path: string }>,
  warnings: string[],
): PortableAsset[] {
  if (refs.length > 0) {
    warnings.push(
      `Storage asset binaries were deferred to keep this export within edge compute limits; ${refs.length} asset reference${refs.length === 1 ? "" : "s"} preserved.`,
    );
  }
  return refs.map((ref) => ({
    ...ref,
    missing: true,
    error: "asset binary deferred",
  }));
}

async function fetchTableRows(
  admin: SupabaseAdmin,
  config: PortableTableConfig,
  userId: string,
  warnings: string[],
): Promise<JsonRecord[]> {
  const rows: JsonRecord[] = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await admin
      .from(config.name)
      .select("*")
      .eq(config.userColumn!, userId)
      .range(from, from + pageSize - 1);
    if (error) {
      warnings.push(`${config.name} could not be exported: ${error.message}`);
      return rows;
    }
    rows.push(...((data || []) as JsonRecord[]));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

async function* fetchTableRowPages(
  admin: SupabaseAdmin,
  config: PortableTableConfig,
  userId: string,
  warnings: string[],
): AsyncGenerator<JsonRecord[]> {
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await admin
      .from(config.name)
      .select("*")
      .eq(config.userColumn!, userId)
      .range(from, from + pageSize - 1);
    if (error) {
      warnings.push(`${config.name} could not be exported: ${error.message}`);
      return;
    }
    const rows = (data || []) as JsonRecord[];
    if (rows.length > 0) yield rows;
    if (rows.length < pageSize) return;
  }
}

async function downloadAssets(
  admin: SupabaseAdmin,
  userId: string,
  refs: Array<{ bucket: string; path: string }>,
  warnings: string[],
): Promise<PortableAsset[]> {
  const assets: PortableAsset[] = [];
  let bundled = 0;
  let totalBytes = 0;
  for (const ref of refs) {
    if (!isOwnedExportStorageRef(ref.bucket, ref.path, userId)) {
      warnings.push(`Storage asset skipped because it is outside the caller's allowed buckets/prefix: ${ref.bucket}/${ref.path}`);
      assets.push({ ...ref, missing: true, error: "disallowed storage reference" });
      continue;
    }
    if (bundled >= MAX_BUNDLED_ASSETS) {
      warnings.push(`Storage asset skipped because the export reached the bundled asset limit: ${ref.bucket}/${ref.path}`);
      assets.push({ ...ref, missing: true, error: "bundled asset limit reached" });
      continue;
    }

    const knownSize = await storageObjectSize(admin, ref.bucket, ref.path, userId);
    if (knownSize === null) {
      warnings.push(`Storage asset size unknown; not bundled: ${ref.bucket}/${ref.path}`);
      assets.push({ ...ref, missing: true, error: "size unknown" });
      continue;
    }
    if (knownSize > MAX_SINGLE_ASSET_BYTES) {
      warnings.push(`Storage asset too large for encrypted archive: ${ref.bucket}/${ref.path}`);
      assets.push({ ...ref, size: knownSize, missing: true, error: "asset too large" });
      continue;
    }
    if (totalBytes + knownSize > MAX_TOTAL_BUNDLED_ASSET_BYTES) {
      warnings.push(`Storage asset skipped to keep the export under archive limits: ${ref.bucket}/${ref.path}`);
      assets.push({ ...ref, size: knownSize, missing: true, error: "archive asset budget reached" });
      continue;
    }

    const { data, error } = await admin.storage.from(ref.bucket).download(ref.path);
    if (error || !data) {
      warnings.push(`Storage asset missing: ${ref.bucket}/${ref.path}`);
      assets.push({ ...ref, missing: true, error: error?.message || "missing" });
      continue;
    }
    const buffer = await data.arrayBuffer();
    if (buffer.byteLength > MAX_SINGLE_ASSET_BYTES || totalBytes + buffer.byteLength > MAX_TOTAL_BUNDLED_ASSET_BYTES) {
      warnings.push(`Storage asset skipped after download size check: ${ref.bucket}/${ref.path}`);
      assets.push({ ...ref, size: buffer.byteLength, missing: true, error: "asset size cap exceeded" });
      continue;
    }
    totalBytes += buffer.byteLength;
    bundled += 1;
    assets.push({
      ...ref,
      content_type: data.type || "application/octet-stream",
      size: buffer.byteLength,
      base64: bytesToBase64(new Uint8Array(buffer)),
    });
  }
  return assets;
}

/**
 * Yields export assets one at a time so a streamed archive never holds more
 * than a single base64-encoded asset in memory.
 */
async function* streamExportAssets(
  admin: SupabaseAdmin,
  userId: string,
  refs: Array<{ bucket: string; path: string }>,
  warnings: string[],
): AsyncGenerator<PortableAsset> {
  if (!BUNDLE_STORAGE_ASSETS) {
    for (const asset of deferredAssets(refs, warnings)) yield asset;
    return;
  }

  let bundled = 0;
  let totalBytes = 0;
  for (const ref of refs) {
    if (!isOwnedExportStorageRef(ref.bucket, ref.path, userId)) {
      warnings.push(`Storage asset skipped because it is outside the caller's allowed buckets/prefix: ${ref.bucket}/${ref.path}`);
      yield { ...ref, missing: true, error: "disallowed storage reference" };
      continue;
    }
    if (bundled >= MAX_BUNDLED_ASSETS) {
      warnings.push(`Storage asset skipped because the export reached the bundled asset limit: ${ref.bucket}/${ref.path}`);
      yield { ...ref, missing: true, error: "bundled asset limit reached" };
      continue;
    }

    const knownSize = await storageObjectSize(admin, ref.bucket, ref.path, userId);
    if (knownSize === null) {
      warnings.push(`Storage asset size unknown; not bundled: ${ref.bucket}/${ref.path}`);
      yield { ...ref, missing: true, error: "size unknown" };
      continue;
    }
    if (knownSize > MAX_SINGLE_ASSET_BYTES) {
      warnings.push(`Storage asset too large for encrypted archive: ${ref.bucket}/${ref.path}`);
      yield { ...ref, size: knownSize, missing: true, error: "asset too large" };
      continue;
    }
    if (totalBytes + knownSize > MAX_TOTAL_BUNDLED_ASSET_BYTES) {
      warnings.push(`Storage asset skipped to keep the export under archive limits: ${ref.bucket}/${ref.path}`);
      yield { ...ref, size: knownSize, missing: true, error: "archive asset budget reached" };
      continue;
    }

    const { data, error } = await admin.storage.from(ref.bucket).download(ref.path);
    if (error || !data) {
      warnings.push(`Storage asset missing: ${ref.bucket}/${ref.path}`);
      yield { ...ref, missing: true, error: error?.message || "missing" };
      continue;
    }
    const buffer = await data.arrayBuffer();
    if (buffer.byteLength > MAX_SINGLE_ASSET_BYTES || totalBytes + buffer.byteLength > MAX_TOTAL_BUNDLED_ASSET_BYTES) {
      warnings.push(`Storage asset skipped after download size check: ${ref.bucket}/${ref.path}`);
      yield { ...ref, size: buffer.byteLength, missing: true, error: "asset size cap exceeded" };
      continue;
    }
    totalBytes += buffer.byteLength;
    bundled += 1;
    yield {
      ...ref,
      content_type: data.type || "application/octet-stream",
      size: buffer.byteLength,
      base64: bytesToBase64(new Uint8Array(buffer)),
    };
  }
}


async function storageObjectSize(
  admin: SupabaseAdmin,
  bucket: string,
  path: string,
  ownerUserId?: string,
): Promise<number | null> {
  if (ownerUserId && !isOwnedExportStorageRef(bucket, path, ownerUserId)) return null;
  const cleanPath = path.replace(/^\/+/, "");
  const parts = cleanPath.split("/");
  const name = parts.pop();
  if (!name) return null;
  const prefix = parts.join("/");
  const { data, error } = await admin.storage.from(bucket).list(prefix, {
    limit: 100,
    offset: 0,
    search: name,
  });
  if (error || !data) return null;
  const item = data.find((entry: unknown) => {
    const record = entry as { name?: unknown };
    return record.name === name;
  });
  return sizeFromStorageListItem(item);
}

function sizeFromStorageListItem(item: unknown): number | null {
  if (!item || typeof item !== "object") return null;
  const record = item as { metadata?: Record<string, unknown> | null; size?: unknown };
  const raw = record.metadata?.size ?? record.size;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim()) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

async function uploadAssetsForImport(
  admin: SupabaseAdmin,
  payload: AccountExportPayload,
  targetUserId: string,
  importJobId: string,
  maps: ImportIdMaps,
  warnings: string[],
): Promise<{ uploaded: number; missing: number }> {
  let uploaded = 0;
  let missing = 0;
  let totalBytes = 0;
  for (const asset of payload.assets || []) {
    const key = `${asset.bucket}/${asset.path}`;
    if (asset.missing || !asset.base64) {
      missing += 1;
      warnings.push(`Storage asset was not present in archive: ${key}`);
      continue;
    }
    if (typeof asset.bucket !== "string" || typeof asset.path !== "string" || !IMPORTABLE_ASSET_BUCKETS.has(asset.bucket)) {
      missing += 1;
      warnings.push(`Storage asset skipped: unsupported location (${String(asset.bucket)})`);
      continue;
    }
    const contentType = importAssetContentType(asset.bucket, asset.content_type);
    if (!contentType) {
      missing += 1;
      warnings.push(`Storage asset skipped: unsupported file type for ${key}`);
      continue;
    }
    // base64 is 4 characters per 3 bytes; check before decoding.
    const approxBytes = Math.floor((String(asset.base64).length * 3) / 4);
    if (approxBytes > MAX_IMPORT_ASSET_BYTES || totalBytes + approxBytes > MAX_IMPORT_TOTAL_ASSET_BYTES) {
      missing += 1;
      warnings.push(`Storage asset skipped: too large to import (${key})`);
      continue;
    }
    totalBytes += approxBytes;
    const targetPath = rewriteStoragePathForUser(asset, payload.source_user_id, targetUserId, importJobId);
    const bytes = base64ToUint8(asset.base64);
    const blob = new Blob([bytes as unknown as BlobPart], { type: contentType });
    const { error } = await admin.storage
      .from(asset.bucket)
      .upload(targetPath, blob, {
        upsert: true,
        contentType,
      });
    if (error) {
      missing += 1;
      warnings.push(`Storage asset could not be restored: ${key} (${error.message})`);
      continue;
    }

    let signedUrl: string | undefined;
    if (asset.bucket === "chat-attachments" || asset.bucket === "workspace-files") {
      const { data } = await admin.storage.from(asset.bucket).createSignedUrl(targetPath, 60 * 60 * 24 * 30);
      signedUrl = data?.signedUrl;
    }

    maps.assets[key] = { bucket: asset.bucket, path: targetPath, signedUrl };
    uploaded += 1;
  }
  return { uploaded, missing };
}

async function listWorkspaceStorageRefs(
  admin: SupabaseAdmin,
  userId: string,
  warnings: string[],
): Promise<Array<{ bucket: string; path: string }>> {
  const bucket = "workspace-files";
  const refs: Array<{ bucket: string; path: string }> = [];
  const root = `workspaces/${userId}`;

  async function visit(prefix: string, depth: number): Promise<void> {
    if (depth > 8) return;
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000, offset: 0 });
    if (error) {
      warnings.push(`Workspace files could not be listed: ${error.message}`);
      return;
    }
    for (const item of data || []) {
      const path = `${prefix}/${item.name}`;
      const metadata = (item as { metadata?: Record<string, unknown> | null }).metadata;
      if (metadata && (metadata.size || metadata.mimetype || metadata.cacheControl)) {
        refs.push({ bucket, path });
      } else {
        await visit(path, depth + 1);
      }
    }
  }

  await visit(root, 0);
  return refs;
}

async function fetchExistingAgentIds(admin: SupabaseAdmin, userId: string): Promise<Set<string>> {
  const { data, error } = await admin.from("agent_configs").select("id").eq("user_id", userId);
  if (error) throw new Error(error.message);
  return new Set((data || [])
    .map((row) => row.id)
    .filter((id): id is string => typeof id === "string"));
}

async function findDuplicateCompletedImport(admin: SupabaseAdmin, userId: string, archiveHash: string): Promise<string | null> {
  const { data } = await admin
    .from("account_portability_jobs")
    .select("id")
    .eq("user_id", userId)
    .eq("direction", "import")
    .eq("archive_hash", archiveHash)
    .in("status", ["completed", "processing"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return typeof data?.id === "string" ? data.id : null;
}

async function collectImportConflicts(
  admin: SupabaseAdmin,
  payload: AccountExportPayload,
  targetUserId: string,
  maps: ImportIdMaps,
): Promise<PreviewResult["conflicts"]> {
  const conflicts: PreviewResult["conflicts"] = [];
  for (const config of PORTABLE_TABLES) {
    if (config.readOnly) continue;
    for (const row of payload.tables[config.name] || []) {
      const sourceId = sourceRowId(config, row);
      if (await shouldSkipExistingTarget(admin, config, row, targetUserId, maps)) {
        conflicts.push({
          table: config.name,
          source_id: sourceId,
          reason: config.name === "agent_configs"
            ? "Target account already has this resident agent configuration."
            : "Target account already has a row for this merge key.",
        });
      }
    }
  }
  return conflicts;
}

async function buildMinimalPayloadForIdMaps(
  admin: SupabaseAdmin,
  resolved: ChunkedResolvedArchive,
): Promise<AccountExportPayload> {
  const tables: Record<string, JsonRecord[]> = {};
  for (const config of PORTABLE_TABLES) tables[config.name] = [];

  for await (const { config, rows } of iterateArchiveTableRows(admin, resolved)) {
    const target = tables[config.name] || [];
    for (const row of rows) {
      const minimal = minimalRowForIdMap(config, row);
      if (sourceRowId(config, minimal)) target.push(minimal);
    }
    tables[config.name] = target;
  }

  return {
    format: ACCOUNT_EXPORT_FORMAT,
    version: ACCOUNT_EXPORT_VERSION,
    export_id: resolved.archive.export_id,
    exported_at: resolved.archive.exported_at,
    source_user_id: resolved.archive.source_user_id,
    manifest: resolved.archive.manifest,
    tables,
    assets: resolved.archive.assets || [],
    warnings: resolved.archive.warnings || [],
  };
}

async function collectImportConflictsForArchive(
  admin: SupabaseAdmin,
  resolved: ChunkedResolvedArchive,
  targetUserId: string,
  maps: ImportIdMaps,
): Promise<PreviewResult["conflicts"]> {
  const conflicts: PreviewResult["conflicts"] = [];
  for await (const { config, rows } of iterateArchiveTableRows(admin, resolved)) {
    if (config.readOnly) continue;
    if (!config.singleton && config.name !== "agent_configs") continue;
    for (const row of rows) {
      const sourceId = sourceRowId(config, row);
      if (await shouldSkipExistingTarget(admin, config, row, targetUserId, maps)) {
        conflicts.push({
          table: config.name,
          source_id: sourceId,
          reason: config.name === "agent_configs"
            ? "Target account already has this resident agent configuration."
            : "Target account already has a row for this merge key.",
        });
      }
    }
  }
  return conflicts;
}

async function* iterateArchiveRows(
  admin: SupabaseAdmin,
  resolved: ResolvedArchive,
  tableName: string,
): AsyncGenerator<JsonRecord[]> {
  if (resolved.kind === "full") {
    const rows = resolved.payload.tables[tableName] || [];
    for (const batch of chunk(rows, 500)) yield batch;
    return;
  }
  for await (const item of iterateArchiveTableRows(admin, resolved, tableName)) {
    yield item.rows;
  }
}

async function* iterateArchiveTableRows(
  admin: SupabaseAdmin,
  resolved: ChunkedResolvedArchive,
  tableName?: string,
): AsyncGenerator<{ config: PortableTableConfig; rows: JsonRecord[] }> {
  const configByName = new Map(PORTABLE_TABLES.map((config) => [config.name, config]));
  const refs = [...resolved.archive.chunks]
    .filter((ref) => !tableName || ref.table === tableName)
    .sort((a, b) => a.index - b.index);
  if (refs.length === 0) return;
  const context = resolved.decryptContext
    ?? (resolved.decryptContext = await createArchiveDecryptContext(resolved.passphrase, resolved.archive.encryption));

  for (const ref of refs) {
    const config = configByName.get(ref.table);
    if (!config) continue;
    const encryptedChunk = await downloadArchiveChunk(admin, ref);
    const rows = await decryptArchiveRowsChunk(encryptedChunk, context);
    yield { config, rows };
  }
}

async function downloadArchiveChunk(
  _admin: SupabaseAdmin,
  ref: AccountExportChunkRef,
): Promise<EncryptedArchiveChunk> {
  // Security invariant: never fetch caller-supplied storage_bucket/storage_path
  // with the service-role client on import. All imported chunks MUST be inline.
  if (typeof ref.inline_payload !== "string" || ref.inline_payload.length === 0) {
    throw httpError(`Export chunk ${ref.index} is missing inline payload`, 400);
  }
  const text = ref.inline_payload;
  const actualHash = await sha256Text(text);
  if (actualHash !== ref.sha256) throw new Error(`Export chunk ${ref.index} failed integrity check`);
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`Export chunk ${ref.index} is invalid`);
  return parsed as EncryptedArchiveChunk;
}

/**
 * Server-only helper for assembling our own staged export chunks. Hardcodes
 * `ACCOUNT_PORTABILITY_BUCKET` and enforces the caller's `${userId}/${jobId}/chunks/` prefix.
 */
async function downloadServerStagedChunkText(
  admin: SupabaseAdmin,
  userId: string,
  jobId: string,
  ref: AccountExportChunkRef,
): Promise<string> {
  const expectedPrefix = `${userId}/${jobId}/chunks/`;
  if (
    typeof ref.storage_path !== "string" ||
    !ref.storage_path.startsWith(expectedPrefix) ||
    ref.storage_path.split("/").includes("..")
  ) {
    throw new Error(`Invalid staged chunk path for chunk ${ref.index}`);
  }
  const { data, error } = await admin.storage.from(ACCOUNT_PORTABILITY_BUCKET).download(ref.storage_path);
  if (error || !data) throw new Error(`Could not read export chunk ${ref.index}: ${error?.message || "missing"}`);
  return data.text();
}

function archiveShellPayload(archive: ChunkedEncryptedArchive): AccountExportPayload {
  return {
    format: ACCOUNT_EXPORT_FORMAT,
    version: ACCOUNT_EXPORT_VERSION,
    export_id: archive.export_id,
    exported_at: archive.exported_at,
    source_user_id: archive.source_user_id,
    manifest: archive.manifest,
    tables: {},
    assets: archive.assets || [],
    warnings: archive.warnings || [],
  };
}

function minimalRowForIdMap(config: PortableTableConfig, row: JsonRecord): JsonRecord {
  const minimal: JsonRecord = {};
  if (config.idColumn && row[config.idColumn] !== undefined) minimal[config.idColumn] = row[config.idColumn];
  if (config.userColumn && row[config.userColumn] !== undefined) minimal[config.userColumn] = row[config.userColumn];
  if (config.agentColumn && row[config.agentColumn] !== undefined) minimal[config.agentColumn] = row[config.agentColumn];
  if (row.doc_type !== undefined) minimal.doc_type = row.doc_type;
  return minimal;
}

async function shouldSkipExistingTarget(
  admin: SupabaseAdmin,
  config: PortableTableConfig,
  source: JsonRecord,
  targetUserId: string,
  maps: ImportIdMaps,
): Promise<boolean> {
  if (config.name === "agent_configs") {
    const sourceId = typeof source.id === "string" ? source.id : "";
    const targetId = sourceId ? maps.ids.agent_configs?.[sourceId] || sourceId : "";
    if (!targetId || !isResidentAgent(targetId)) return false;
    const { data } = await admin
      .from("agent_configs")
      .select("id")
      .eq("user_id", targetUserId)
      .eq("id", targetId)
      .maybeSingle();
    return Boolean(data);
  }

  if (!config.singleton || !config.onConflict) return false;

  let query = admin.from(config.name).select(config.idColumn || config.userColumn || "*");
  for (const column of config.onConflict.split(",").map((item) => item.trim()).filter(Boolean)) {
    const value = conflictColumnValue(column, config, source, targetUserId, maps);
    query = value === null ? query.is(column, null) : query.eq(column, value);
  }
  const { data } = await query.maybeSingle();
  return Boolean(data);
}

function conflictColumnValue(
  column: string,
  config: PortableTableConfig,
  source: JsonRecord,
  targetUserId: string,
  maps: ImportIdMaps,
): string | number | boolean | null {
  if (column === config.userColumn || column === "user_id") return targetUserId;
  if (column === config.agentColumn || column === "agent_id") {
    const agent = typeof source[column] === "string" ? source[column] : "";
    return maps.agents[agent] || agent;
  }
  const value = source[column];
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null
    ? value
    : null;
}

function buildMapRow(
  config: PortableTableConfig,
  row: JsonRecord,
  targetUserId: string,
  importJobId: string,
  maps: ImportIdMaps,
): JsonRecord | null {
  const sourceId = sourceRowId(config, row);
  const targetId = sourceId ? maps.ids[config.name]?.[sourceId] || sourceId : "";
  if (!sourceId || !targetId) return null;
  const sourceAgent = config.agentColumn && typeof row[config.agentColumn] === "string"
    ? row[config.agentColumn] as string
    : null;
  return {
    job_id: importJobId,
    user_id: targetUserId,
    table_name: config.name,
    source_id: sourceId,
    target_id: targetId,
    source_agent_id: sourceAgent,
    target_agent_id: sourceAgent ? maps.agents[sourceAgent] || sourceAgent : null,
  };
}

async function insertRowMaps(admin: SupabaseAdmin, mapRows: JsonRecord[]): Promise<void> {
  for (const mapBatch of chunk(mapRows, 500)) {
    if (mapBatch.length === 0) continue;
    const { error } = await admin.from("account_portability_row_map").insert(mapBatch);
    if (error) throw new Error(`Could not record import provenance: ${error.message}`);
  }
}

function buildDeferredColumnUpdates(
  config: PortableTableConfig,
  batch: Array<{ source: JsonRecord; target: JsonRecord }>,
  maps: ImportIdMaps,
  warnings: string[],
): DeferredColumnUpdate[] {
  if (!config.idColumn || !config.deferredRemapColumns) return [];
  const updates: DeferredColumnUpdate[] = [];
  for (const item of batch) {
    const targetRowId = typeof item.target[config.idColumn] === "string" ? item.target[config.idColumn] as string : "";
    if (!targetRowId) continue;
    for (const [column, tableName] of Object.entries(config.deferredRemapColumns)) {
      const sourceValue = item.source[column];
      if (typeof sourceValue !== "string" || !sourceValue) continue;
      const targetValue = maps.ids[tableName]?.[sourceValue];
      if (!targetValue) {
        warnings.push(`${config.name}:${sourceRowId(config, item.source)} deferred reference ${column} could not be restored.`);
        continue;
      }
      updates.push({
        table: config.name,
        idColumn: config.idColumn,
        targetRowId,
        column,
        value: targetValue,
      });
    }
  }
  return updates;
}

async function applyDeferredColumnUpdates(
  admin: SupabaseAdmin,
  targetUserId: string,
  updates: DeferredColumnUpdate[],
  warnings: string[],
): Promise<void> {
  for (const update of updates) {
    const { error } = await admin
      .from(update.table)
      .update({ [update.column]: update.value } as JsonRecord)
      .eq("user_id", targetUserId)
      .eq(update.idColumn, update.targetRowId);
    if (error) throw new Error(`Import failed while restoring ${update.table}.${update.column}: ${error.message}`);
  }
  if (updates.length > 0) warnings.push(`Restored ${updates.length} deferred portability reference${updates.length === 1 ? "" : "s"} after row import.`);
}

async function ensureImportedHypomnemaContinuity(
  admin: SupabaseAdmin,
  targetUserId: string,
  importJobId: string,
): Promise<{ created: number; rowMaps: number; warnings: string[] }> {
  try {
    const { data, error } = await admin
      .from("account_portability_row_map")
      .select("target_id,target_agent_id")
      .eq("user_id", targetUserId)
      .eq("job_id", importJobId)
      .eq("table_name", "hypomnema_entry");
    if (error) throw new Error(error.message);

    const byAgent = new Map<string, number>();
    for (const row of data || []) {
      const agentId = typeof row.target_agent_id === "string" ? row.target_agent_id : "";
      if (!shouldBridgeHypomnemaAgent(agentId)) continue;
      byAgent.set(agentId, (byAgent.get(agentId) || 0) + 1);
    }
    if (byAgent.size === 0) return { created: 0, rowMaps: 0, warnings: [] };

    const warnings: string[] = [];
    let created = 0;
    let rowMaps = 0;
    for (const [agentId, importedCount] of byAgent.entries()) {
      const { count, error: activeError } = await admin
        .from("hypomnema_entry")
        .select("id", { count: "exact", head: true })
        .eq("user_id", targetUserId)
        .eq("agent_id", agentId)
        .eq("active", true);
      if (activeError) {
        warnings.push(`Could not verify active hypomnema continuity for ${agentId}: ${activeError.message}`);
        continue;
      }
      if ((count || 0) > 0) continue;

      const { data: inserted, error: insertError } = await admin
        .from("hypomnema_entry")
        .insert({
          user_id: targetUserId,
          agent_id: agentId,
          content: "i'm carrying a restored account history here. the old hypomnema entries came through as imported prior context rather than active attention, so this bridge exists to keep the relationship from being treated as first contact while the imported substrate settles.",
          density: "primary",
          primary_in_thread: true,
          domain: "meta",
          tags: ["account-portability", "continuity", "restored"],
          confidence: 0.72,
          source: "onboarding",
          foundational: true,
          active_attention: true,
          meta: {
            account_portability: {
              bridge: true,
              import_job_id: importJobId,
              imported_hypomnema_rows: importedCount,
              target_agent_id: agentId,
              imported_at: new Date().toISOString(),
            },
          },
        })
        .select("id")
        .single();
      const targetId = typeof inserted?.id === "string" ? inserted.id : "";
      if (insertError || !targetId) {
        warnings.push(`Could not add hypomnema continuity bridge for ${agentId}: ${insertError?.message || "unknown error"}`);
        continue;
      }

      try {
        await insertRowMaps(admin, [{
          job_id: importJobId,
          user_id: targetUserId,
          table_name: "hypomnema_entry",
          source_id: `account-portability-continuity-bridge:${agentId}`,
          target_id: targetId,
          source_agent_id: agentId,
          target_agent_id: agentId,
        }]);
      } catch (mapError) {
        await admin
          .from("hypomnema_entry")
          .delete()
          .eq("user_id", targetUserId)
          .eq("id", targetId);
        warnings.push(`Could not track hypomnema continuity bridge for ${agentId}: ${mapError instanceof Error ? mapError.message : "unknown error"}`);
        continue;
      }
      created += 1;
      rowMaps += 1;
      warnings.push(`Added a hypomnema continuity bridge for ${agentId} because ${importedCount} imported hypomnema row${importedCount === 1 ? "" : "s"} were not active after restore.`);
    }
    return { created, rowMaps, warnings };
  } catch (error) {
    return {
      created: 0,
      rowMaps: 0,
      warnings: [`Hypomnema continuity bridge check failed: ${error instanceof Error ? error.message : "unknown error"}`],
    };
  }
}

function shouldBridgeHypomnemaAgent(agentId: string): boolean {
  const normalized = agentId.trim().toLowerCase();
  if (!normalized) return false;
  if (normalized === "observer" || normalized === "guardian") return false;
  if (normalized.startsWith("classic:")) return false;
  return true;
}

function uniqueRefs(refs: Array<{ bucket: string; path: string }>): Array<{ bucket: string; path: string }> {
  const map = new Map<string, { bucket: string; path: string }>();
  for (const ref of refs) {
    if (!ref.bucket || !ref.path) continue;
    map.set(`${ref.bucket}/${ref.path}`, ref);
  }
  return [...map.values()];
}

function base64ToUint8(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) out.push(items.slice(index, index + size));
  return out;
}

function importBatchSizeFor(config: PortableTableConfig): number {
  return config.importBatchSize ?? 200;
}

function isResidentAgent(agentId: string): boolean {
  return ["luca", "anima", "vektor", "observer", "guardian"].includes(agentId);
}

function safeStorageName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 80) || "table";
}

/**
 * Universal Draft-First Outbox (Wave 0).
 *
 * Security invariant:
 * Every external write draft (`public.external_drafts`) carries a canonical
 * SHA-256 `version_hash` over `(provider, action_kind, connection_id, title,
 * summary, payload)`. Approving & executing a draft ALWAYS re-computes and
 * verifies `version_hash` server-side right before execution, rejecting with
 * `409 draft_version_mismatch` if the draft was edited or tampered with after
 * the user inspected it.
 */

import {
  assertUuid,
  constantTimeEqualStrings,
  ExternalVaultError,
  isObject,
  sha256Hex,
} from "./cipher.ts";
import { isSessionTainted, type TaintDbClient } from "../untrusted-input.ts";

export type ExternalDraftStatus =
  | "pending"
  | "approved"
  | "executing"
  | "executed"
  | "failed"
  | "dismissed"
  | "expired";

export interface ExternalDraftRecord {
  id: string;
  user_id: string;
  agent_id: string;
  connection_id: string | null;
  thread_id: string | null;
  source_message_id: string | null;
  provider: string;
  action_kind: string;
  title: string;
  summary: string | null;
  payload: Record<string, unknown>;
  version_hash: string;
  untrusted_origin: boolean;
  status: ExternalDraftStatus;
  execution_result: Record<string, unknown> | null;
  error_message: string | null;
  approved_at: string | null;
  approved_version_hash: string | null;
  executed_at: string | null;
  dismissed_at: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DraftHashInput {
  provider: string;
  action_kind: string;
  connection_id?: string | null;
  title: string;
  summary?: string | null;
  payload: Record<string, unknown>;
}

export interface DraftQueryResult {
  data: unknown;
  error: unknown;
}

export interface DraftQuery extends PromiseLike<DraftQueryResult> {
  select(columns?: string): DraftQuery;
  insert(value: Record<string, unknown>): DraftQuery;
  update(value: Record<string, unknown>): DraftQuery;
  eq(column: string, value: unknown): DraftQuery;
  order(column: string, options?: { ascending?: boolean }): DraftQuery;
  limit(count: number): DraftQuery;
  maybeSingle(): DraftQuery;
  single(): DraftQuery;
}

export interface DraftDbClient {
  from(table: string): DraftQuery;
}

export interface DraftExecutionContext {
  db: DraftDbClient;
  userId: string;
  draft: ExternalDraftRecord;
}

export type DraftExecutor = (
  ctx: DraftExecutionContext,
) => Promise<{ ok: true; result?: Record<string, unknown> } | { ok: false; error: string }>;

const runtimeExecutors = new Map<string, DraftExecutor>();

export function draftExecutorKey(provider: string, actionKind: string): string {
  return `${provider.trim().toLowerCase()}:${actionKind.trim().toLowerCase()}`;
}

export function registerDraftExecutor(
  provider: string,
  actionKind: string,
  executor: DraftExecutor,
): void {
  runtimeExecutors.set(draftExecutorKey(provider, actionKind), executor);
}

export function getRuntimeDraftExecutor(
  provider: string,
  actionKind: string,
): DraftExecutor | null {
  return runtimeExecutors.get(draftExecutorKey(provider, actionKind)) ?? null;
}

/**
 * Deterministic recursive canonical JSON serialization so equivalent JSON
 * objects always produce identical SHA-256 digests regardless of key order.
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean" || typeof value === "number") {
    return Number.isFinite(value as number) || typeof value === "boolean"
      ? JSON.stringify(value)
      : "null";
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((k) => record[k] !== undefined)
      .sort();
    const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(record[k])}`);
    return `{${entries.join(",")}}`;
  }
  return "null";
}

/**
 * Computes the canonical 64-character lowercase SHA-256 hex `version_hash`
 * binding approval strictly to the exact external action and payload.
 */
export async function computeDraftVersionHash(input: DraftHashInput): Promise<string> {
  const canonical = canonicalizeJson({
    v: 1,
    provider: input.provider.trim().toLowerCase(),
    action_kind: input.action_kind.trim().toLowerCase(),
    connection_id: input.connection_id ?? null,
    title: input.title,
    summary: input.summary ?? null,
    payload: input.payload ?? {},
  });
  return await sha256Hex(canonical);
}

/**
 * Re-computes the draft's canonical hash and checks it in constant time
 * against BOTH the stored `draft.version_hash` and the caller's
 * `expectedVersionHash`.
 */
export async function verifyDraftVersionHash(
  draft: Pick<
    ExternalDraftRecord,
    "provider" | "action_kind" | "connection_id" | "title" | "summary" | "payload" | "version_hash"
  >,
  expectedVersionHash: string,
): Promise<{ valid: boolean; computedHash: string }> {
  const expected = typeof expectedVersionHash === "string" ? expectedVersionHash.trim().toLowerCase() : "";
  const stored = typeof draft.version_hash === "string" ? draft.version_hash.trim().toLowerCase() : "";
  const computedHash = await computeDraftVersionHash({
    provider: draft.provider,
    action_kind: draft.action_kind,
    connection_id: draft.connection_id,
    title: draft.title,
    summary: draft.summary,
    payload: draft.payload,
  });

  if (expected.length !== 64 || stored.length !== 64) {
    return { valid: false, computedHash };
  }
  const matchesStored = constantTimeEqualStrings(stored, computedHash);
  const matchesExpected = constantTimeEqualStrings(expected, computedHash);
  return { valid: matchesStored && matchesExpected, computedHash };
}

export interface CreateExternalDraftInput {
  userId: string;
  agentId?: string;
  connectionId?: string | null;
  threadId?: string | null;
  sourceMessageId?: string | null;
  provider: string;
  actionKind: string;
  title: string;
  summary?: string | null;
  payload: Record<string, unknown>;
  untrustedOrigin?: boolean;
  sessionKey?: string;
  expiresAt?: string | null;
}

export async function createExternalDraft(
  db: DraftDbClient & TaintDbClient,
  input: CreateExternalDraftInput,
): Promise<ExternalDraftRecord> {
  const provider = input.provider.trim().toLowerCase();
  const actionKind = input.actionKind.trim().toLowerCase();
  const title = input.title.trim().slice(0, 240);
  const summary = input.summary ? input.summary.trim().slice(0, 1000) : null;
  if (!provider || !actionKind || !title) {
    throw new ExternalVaultError("vault_invalid_request", 400, "provider, actionKind, and title are required");
  }
  if (!isObject(input.payload)) {
    throw new ExternalVaultError("vault_invalid_request", 400, "payload must be a JSON object");
  }

  let connectionId: string | null = null;
  if (input.connectionId) {
    connectionId = assertUuid(input.connectionId);
    const { data: connRow, error: connErr } = await db
      .from("external_connections")
      .select("id, user_id")
      .eq("id", connectionId)
      .eq("user_id", input.userId)
      .maybeSingle();
    if (connErr) {
      throw new ExternalVaultError("vault_unavailable", 503, "Could not verify connection ownership");
    }
    if (!connRow) {
      throw new ExternalVaultError("vault_permission_required", 403, "Connection not owned by user");
    }
  }

  let untrustedOrigin = input.untrustedOrigin === true;
  if (!untrustedOrigin) {
    const taint = await isSessionTainted(db, {
      userId: input.userId,
      agentId: input.agentId ?? "luca",
      sessionKey: input.sessionKey ?? (input.threadId ? `thread:${input.threadId}` : "global"),
    });
    if (taint.tainted) untrustedOrigin = true;
  }

  const versionHash = await computeDraftVersionHash({
    provider,
    action_kind: actionKind,
    connection_id: connectionId,
    title,
    summary,
    payload: input.payload,
  });

  const { data, error } = await db
    .from("external_drafts")
    .insert({
      user_id: input.userId,
      agent_id: input.agentId ?? "luca",
      connection_id: connectionId,
      thread_id: input.threadId ?? null,
      source_message_id: input.sourceMessageId ?? null,
      provider,
      action_kind: actionKind,
      title,
      summary,
      payload: input.payload,
      version_hash: versionHash,
      untrusted_origin: untrustedOrigin,
      status: "pending",
      expires_at: input.expiresAt ?? null,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new ExternalVaultError("vault_unavailable", 503, "Could not save external draft");
  }
  return data as ExternalDraftRecord;
}

export async function editExternalDraft(
  db: DraftDbClient,
  userId: string,
  draftId: string,
  patch: {
    title?: string;
    summary?: string | null;
    payload?: Record<string, unknown>;
    expectedVersionHash?: string;
    now?: Date;
  },
): Promise<ExternalDraftRecord> {
  const { data: existing, error: fetchErr } = await db
    .from("external_drafts")
    .select("*")
    .eq("id", draftId)
    .eq("user_id", userId)
    .maybeSingle();

  if (fetchErr) throw new ExternalVaultError("vault_unavailable", 503, "Failed to load draft");
  if (!existing) throw new ExternalVaultError("vault_not_found", 404, "Draft not found");

  const draft = existing as ExternalDraftRecord;
  if (draft.status !== "pending") {
    throw new ExternalVaultError("vault_conflict", 409, "Only pending drafts can be edited");
  }

  const now = patch.now ?? new Date();
  if (draft.expires_at && Date.parse(draft.expires_at) <= now.getTime()) {
    await db
      .from("external_drafts")
      .update({ status: "expired", updated_at: now.toISOString() })
      .eq("id", draft.id)
      .eq("user_id", userId);
    throw new ExternalVaultError("vault_conflict", 409, "Draft has expired");
  }

  if (patch.expectedVersionHash !== undefined) {
    const verification = await verifyDraftVersionHash(draft, patch.expectedVersionHash);
    if (!verification.valid) {
      throw new ExternalVaultError(
        "draft_version_mismatch",
        409,
        "Draft changed before your edit could be saved. Reload and review the latest version.",
      );
    }
  }

  if (patch.title !== undefined && (!patch.title || !patch.title.trim())) {
    throw new ExternalVaultError("vault_invalid_request", 400, "Title cannot be empty");
  }
  if (patch.payload !== undefined && !isObject(patch.payload)) {
    throw new ExternalVaultError("vault_invalid_request", 400, "Payload must be a JSON object");
  }

  const nextTitle = patch.title !== undefined
    ? patch.title.trim().slice(0, 240)
    : draft.title;
  const nextSummary = patch.summary !== undefined
    ? (patch.summary ? patch.summary.trim().slice(0, 1000) : null)
    : draft.summary;
  const nextPayload = patch.payload !== undefined ? patch.payload : draft.payload;

  const nextHash = await computeDraftVersionHash({
    provider: draft.provider,
    action_kind: draft.action_kind,
    connection_id: draft.connection_id,
    title: nextTitle,
    summary: nextSummary,
    payload: nextPayload,
  });

  const { data: updated, error: updateErr } = await db
    .from("external_drafts")
    .update({
      title: nextTitle,
      summary: nextSummary,
      payload: nextPayload,
      version_hash: nextHash,
      updated_at: now.toISOString(),
    })
    .eq("id", draftId)
    .eq("user_id", userId)
    .eq("status", "pending")
    .eq("version_hash", draft.version_hash)
    .select("*")
    .maybeSingle();

  if (updateErr || !updated) {
    throw new ExternalVaultError("vault_conflict", 409, "Draft changed concurrently; please reload");
  }
  return updated as ExternalDraftRecord;
}

export async function approveAndExecuteExternalDraft(
  db: DraftDbClient,
  opts: {
    userId: string;
    draftId: string;
    expectedVersionHash: string;
    resolveExecutor?: (provider: string, actionKind: string) => DraftExecutor | null;
    now?: Date;
  },
): Promise<ExternalDraftRecord> {
  const { data: existing, error: fetchErr } = await db
    .from("external_drafts")
    .select("*")
    .eq("id", opts.draftId)
    .eq("user_id", opts.userId)
    .maybeSingle();

  if (fetchErr) throw new ExternalVaultError("vault_unavailable", 503, "Failed to load draft");
  if (!existing) throw new ExternalVaultError("vault_not_found", 404, "Draft not found");

  const draft = existing as ExternalDraftRecord;
  if (draft.status !== "pending") {
    throw new ExternalVaultError("vault_conflict", 409, `Draft is already ${draft.status}`);
  }

  const now = opts.now ?? new Date();
  if (draft.expires_at && Date.parse(draft.expires_at) <= now.getTime()) {
    await db
      .from("external_drafts")
      .update({ status: "expired", updated_at: now.toISOString() })
      .eq("id", draft.id)
      .eq("user_id", opts.userId);
    throw new ExternalVaultError("vault_conflict", 409, "Draft has expired");
  }

  const verification = await verifyDraftVersionHash(draft, opts.expectedVersionHash);
  if (!verification.valid) {
    throw new ExternalVaultError(
      "draft_version_mismatch",
      409,
      "Draft changed after review (version_hash mismatch). Review the latest draft before approving.",
    );
  }

  const executor =
    opts.resolveExecutor?.(draft.provider, draft.action_kind) ??
    getRuntimeDraftExecutor(draft.provider, draft.action_kind);
  if (!executor) {
    throw new ExternalVaultError(
      "vault_configuration_required",
      501,
      `No executor registered for ${draft.provider}:${draft.action_kind}`,
    );
  }

  const approvedAt = now.toISOString();
  const { data: claimed, error: claimErr } = await db
    .from("external_drafts")
    .update({
      status: "executing",
      approved_at: approvedAt,
      approved_version_hash: verification.computedHash,
      updated_at: approvedAt,
    })
    .eq("id", draft.id)
    .eq("user_id", opts.userId)
    .eq("status", "pending")
    .eq("version_hash", verification.computedHash)
    .select("*")
    .maybeSingle();

  if (claimErr || !claimed) {
    throw new ExternalVaultError(
      "draft_version_mismatch",
      409,
      "Draft was modified or claimed concurrently before execution.",
    );
  }

  const claimedDraft = claimed as ExternalDraftRecord;
  try {
    const execOutcome = await executor({ db, userId: opts.userId, draft: claimedDraft });
    const doneIso = new Date().toISOString();
    if ('error' in execOutcome) {
      const { data: failedRow } = await db
        .from("external_drafts")
        .update({
          status: "failed",
          error_message: execOutcome.error.slice(0, 600),
          updated_at: doneIso,
        })
        .eq("id", draft.id)
        .eq("user_id", opts.userId)
        .select("*")
        .maybeSingle();
      return (failedRow ?? {
        ...claimedDraft,
        status: "failed",
        error_message: execOutcome.error,
      }) as ExternalDraftRecord;
    }

    const { data: executedRow } = await db
      .from("external_drafts")
      .update({
        status: "executed",
        execution_result: execOutcome.result ?? { ok: true },
        error_message: null,
        executed_at: doneIso,
        updated_at: doneIso,
      })
      .eq("id", draft.id)
      .eq("user_id", opts.userId)
      .select("*")
      .maybeSingle();

    return (executedRow ?? {
      ...claimedDraft,
      status: "executed",
      execution_result: execOutcome.result ?? { ok: true },
      executed_at: doneIso,
    }) as ExternalDraftRecord;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const doneIso = new Date().toISOString();
    const { data: failedRow } = await db
      .from("external_drafts")
      .update({
        status: "failed",
        error_message: errMsg.slice(0, 600),
        updated_at: doneIso,
      })
      .eq("id", draft.id)
      .eq("user_id", opts.userId)
      .select("*")
      .maybeSingle();
    return (failedRow ?? {
      ...claimedDraft,
      status: "failed",
      error_message: errMsg,
    }) as ExternalDraftRecord;
  }
}

export async function dismissExternalDraft(
  db: DraftDbClient,
  userId: string,
  draftId: string,
): Promise<ExternalDraftRecord> {
  const nowIso = new Date().toISOString();
  const { data, error } = await db
    .from("external_drafts")
    .update({
      status: "dismissed",
      dismissed_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", draftId)
    .eq("user_id", userId)
    .eq("status", "pending")
    .select("*")
    .maybeSingle();

  if (error) throw new ExternalVaultError("vault_unavailable", 503, "Could not dismiss draft");
  if (!data) throw new ExternalVaultError("vault_not_found", 404, "Pending draft not found");
  return data as ExternalDraftRecord;
}

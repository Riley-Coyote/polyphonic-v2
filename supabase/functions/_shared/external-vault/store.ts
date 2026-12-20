/**
 * External Integration Vault Store (Wave 0).
 *
 * Manages `public.external_connections`, `private.external_credentials`, and
 * `private.external_oauth_states` exclusively through service-role RPCs
 * (`external_secret`, `external_oauth_state`) with AES-GCM ciphertext sealed
 * client-side (inside Edge Functions) via `ExternalVaultCipher`.
 */

import {
  assertUuid,
  ExternalVaultCipher,
  ExternalVaultError,
  hashOpaque,
  isObject,
} from "./cipher.ts";

export type ExternalConnectionStatus =
  | "connected"
  | "identity_only"
  | "needs_reconnect"
  | "disabled";

export interface ExternalConnection {
  id: string;
  user_id: string;
  provider: string;
  label: string;
  account_id: string | null;
  account_handle: string | null;
  workspace_id: string | null;
  status: ExternalConnectionStatus;
  granted_scopes: string[];
  metadata: Record<string, unknown>;
  expires_at: string | null;
  last_synced_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExternalConnectionMetadata {
  provider: string;
  label: string;
  account_id?: string | null;
  account_handle?: string | null;
  workspace_id?: string | null;
  status: ExternalConnectionStatus;
  granted_scopes: string[];
  metadata?: Record<string, unknown>;
  expires_at?: string | null;
  last_error?: string | null;
}

export interface StoredExternalConnection {
  connection: ExternalConnection;
  encrypted_secret: string | null;
  version: number;
  lease_id: string | null;
  lease_until: string | null;
}

export interface VaultQueryResult {
  data: unknown;
  error: unknown;
}

export interface VaultQuery extends PromiseLike<VaultQueryResult> {
  select(columns?: string): VaultQuery;
  eq(column: string, value: unknown): VaultQuery;
  neq(column: string, value: unknown): VaultQuery;
  order(column: string, options?: { ascending?: boolean }): VaultQuery;
  limit(count: number): VaultQuery;
  maybeSingle(): VaultQuery;
}

export interface ExternalVaultDatabase {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<VaultQueryResult>;
  from(table: string): VaultQuery;
}

const VALID_STATUSES = new Set<ExternalConnectionStatus>([
  "connected",
  "identity_only",
  "needs_reconnect",
  "disabled",
]);

function normalizeProvider(value: unknown): string {
  const clean = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!clean || clean.length > 64 || !/^[a-z0-9][a-z0-9_.-]*$/.test(clean)) {
    throw new ExternalVaultError("vault_invalid_request", 400, "Invalid provider identifier");
  }
  return clean;
}

export class ExternalVaultStore {
  constructor(
    readonly db: ExternalVaultDatabase,
    readonly cipher: ExternalVaultCipher,
  ) {}

  private async rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
    const result = await this.db.rpc(name, args);
    if (result.error) {
      const msg = isObject(result.error) && typeof result.error.message === "string"
        ? result.error.message
        : "Vault operation failed";
      if (/Connection changed|Refresh lease expired|Provider changed/i.test(msg)) {
        throw new ExternalVaultError("vault_conflict", 409, msg);
      }
      if (/Not authorized/i.test(msg)) {
        throw new ExternalVaultError("vault_permission_required", 403, msg);
      }
      throw new ExternalVaultError("vault_unavailable", 503, msg);
    }
    return result.data;
  }

  private validateRecord(
    value: unknown,
    userId: string,
    connectionId: string,
  ): StoredExternalConnection | null {
    if (value === null || value === undefined) return null;
    if (!isObject(value) || !isObject(value.connection)) {
      throw new ExternalVaultError("vault_malformed", 500, "Malformed vault record");
    }
    const c = value.connection;
    if (
      String(c.id).toLowerCase() !== connectionId ||
      String(c.user_id).toLowerCase() !== userId ||
      typeof c.provider !== "string" ||
      !VALID_STATUSES.has(c.status as ExternalConnectionStatus) ||
      !Number.isSafeInteger(value.version) ||
      Number(value.version) < 1 ||
      !(value.encrypted_secret === null || typeof value.encrypted_secret === "string") ||
      !Array.isArray(c.granted_scopes)
    ) {
      throw new ExternalVaultError("vault_permission_required", 403, "Vault record ownership mismatch");
    }
    return value as unknown as StoredExternalConnection;
  }

  async list(userId: string, provider?: string): Promise<ExternalConnection[]> {
    const uid = assertUuid(userId);
    let query = this.db
      .from("external_connections")
      .select(
        "id,user_id,provider,label,account_id,account_handle,workspace_id,status,granted_scopes,metadata,expires_at,last_synced_at,last_error,created_at,updated_at",
      )
      .eq("user_id", uid)
      .neq("status", "disabled");

    if (provider) {
      query = query.eq("provider", normalizeProvider(provider));
    }

    const result = await query.order("created_at", { ascending: true });
    if (result.error) {
      throw new ExternalVaultError("vault_unavailable", 503, "Could not list external connections");
    }
    return (Array.isArray(result.data) ? result.data : []) as ExternalConnection[];
  }

  async read(userId: string, connectionId: string): Promise<StoredExternalConnection | null> {
    const uid = assertUuid(userId);
    const id = assertUuid(connectionId);
    const data = await this.rpc("external_secret", {
      p_action: "get",
      p_user: uid,
      p_id: id,
    });
    return this.validateRecord(data, uid, id);
  }

  async findActiveByProvider(
    userId: string,
    provider: string,
  ): Promise<StoredExternalConnection | null> {
    const rows = await this.list(userId, provider);
    const active = rows.find((r) => r.status === "connected") ?? rows[0];
    if (!active) return null;
    return await this.read(userId, active.id);
  }

  async credential<T = Record<string, unknown>>(record: StoredExternalConnection): Promise<T> {
    if (!record.encrypted_secret || record.connection.status === "disabled") {
      throw new ExternalVaultError("vault_auth_required", 401, "Connection credential unavailable");
    }
    return await this.cipher.open<T>(
      record.encrypted_secret,
      record.connection.user_id,
      record.connection.id,
      "credential",
    );
  }

  async save(
    userId: string,
    connectionId: string,
    metadata: ExternalConnectionMetadata,
    secret: unknown,
    version = 0,
    leaseId?: string,
  ): Promise<StoredExternalConnection> {
    const uid = assertUuid(userId);
    const id = assertUuid(connectionId);
    const cleanMeta: ExternalConnectionMetadata = {
      ...metadata,
      provider: normalizeProvider(metadata.provider),
    };
    const encrypted = await this.cipher.seal(secret, uid, id, "credential");
    const row = await this.rpc("external_secret", {
      p_action: "save",
      p_user: uid,
      p_id: id,
      p_metadata: cleanMeta,
      p_secret: encrypted,
      p_version: version,
      p_lease: leaseId ? assertUuid(leaseId) : null,
    });
    const saved = this.validateRecord(row, uid, id);
    if (!saved) {
      throw new ExternalVaultError("vault_unavailable", 503, "Failed to persist connection");
    }
    return saved;
  }

  async lease(
    userId: string,
    connectionId: string,
    version: number,
    leaseId: string,
  ): Promise<StoredExternalConnection | null> {
    const uid = assertUuid(userId);
    const id = assertUuid(connectionId);
    const row = await this.rpc("external_secret", {
      p_action: "lease",
      p_user: uid,
      p_id: id,
      p_version: version,
      p_lease: assertUuid(leaseId),
    });
    return this.validateRecord(row, uid, id);
  }

  async disconnect(userId: string, connectionId: string): Promise<void> {
    await this.rpc("external_secret", {
      p_action: "disconnect",
      p_user: assertUuid(userId),
      p_id: assertUuid(connectionId),
    });
  }

  async invalidate(record: StoredExternalConnection, lastError?: string): Promise<void> {
    await this.rpc("external_secret", {
      p_action: "invalidate",
      p_user: record.connection.user_id,
      p_id: record.connection.id,
      p_version: record.version,
      p_metadata: lastError ? { last_error: lastError.slice(0, 300) } : null,
    });
  }

  async createOAuthState(opts: {
    userId: string;
    provider: string;
    state: string;
    ticket: string;
    pkceChallenge?: string | null;
    payload: unknown;
    expiresAtMs: number;
  }): Promise<void> {
    const uid = assertUuid(opts.userId);
    const provider = normalizeProvider(opts.provider);
    const stateHash = await hashOpaque(opts.state);
    const encrypted = await this.cipher.seal(opts.payload, uid, stateHash, "oauth");
    await this.rpc("external_oauth_state", {
      p_action: "create",
      p_user: uid,
      p_provider: provider,
      p_state_hash: stateHash,
      p_ticket_hash: await hashOpaque(opts.ticket),
      p_pkce_challenge: opts.pkceChallenge ?? null,
      p_payload: encrypted,
      p_expires: new Date(opts.expiresAtMs).toISOString(),
    });
  }

  async bindOAuthState<T = Record<string, unknown>>(
    ticket: string,
    binding: string,
  ): Promise<{ userId: string; provider: string; payload: T } | null> {
    const row = await this.rpc("external_oauth_state", {
      p_action: "bind",
      p_ticket_hash: await hashOpaque(ticket),
      p_binding_hash: await hashOpaque(binding),
    });
    if (!row) return null;
    if (!isObject(row) || typeof row.state_hash !== "string" || typeof row.encrypted_payload !== "string") {
      throw new ExternalVaultError("vault_malformed", 500, "Malformed OAuth state row");
    }
    const uid = assertUuid(row.user_id);
    return {
      userId: uid,
      provider: String(row.provider ?? ""),
      payload: await this.cipher.open<T>(row.encrypted_payload, uid, row.state_hash, "oauth"),
    };
  }

  async consumeOAuthState<T = Record<string, unknown>>(
    state: string,
    binding: string,
  ): Promise<{ userId: string; provider: string; payload: T } | null> {
    const row = await this.rpc("external_oauth_state", {
      p_action: "consume",
      p_state_hash: await hashOpaque(state),
      p_binding_hash: await hashOpaque(binding),
    });
    if (!row) return null;
    if (!isObject(row) || typeof row.state_hash !== "string" || typeof row.encrypted_payload !== "string") {
      throw new ExternalVaultError("vault_malformed", 500, "Malformed OAuth state row");
    }
    const uid = assertUuid(row.user_id);
    return {
      userId: uid,
      provider: String(row.provider ?? ""),
      payload: await this.cipher.open<T>(row.encrypted_payload, uid, row.state_hash, "oauth"),
    };
  }
}

/**
 * Shared Wave 0 Vault Token Helper for Team F Integrations.
 *
 * Loads decrypted OAuth access tokens from `public.external_connections` +
 * `private.external_credentials`, refreshes near-expiry tokens atomically
 * via `refreshExternalOAuthToken`, and degrades gracefully with explicit
 * `not_connected`, `vault_configuration_required`, or `needs_reconnect` codes.
 */

import {
  ExternalVaultCipher,
  ExternalVaultError,
  resolveVaultKeyFromEnv,
} from "../external-vault/cipher.ts";
import {
  refreshExternalOAuthToken,
  type StoredOAuthTokenSecret,
} from "../external-vault/oauth-engine.ts";
import {
  ExternalVaultStore,
  type ExternalVaultDatabase,
  type StoredExternalConnection,
} from "../external-vault/store.ts";

export type ProviderTokenOutcome =
  | {
      status: "ok";
      accessToken: string;
      record: StoredExternalConnection;
      store: ExternalVaultStore;
    }
  | {
      status: "not_connected" | "vault_configuration_required" | "needs_reconnect" | "error";
      message: string;
    };

const REFRESH_SKEW_MS = 2 * 60 * 1000;

export async function resolveProviderAccessToken(opts: {
  db: ExternalVaultDatabase;
  userId: string;
  provider: string;
  connectionId?: string | null;
  vaultKeyOverride?: string;
  fetchImpl?: typeof fetch;
}): Promise<ProviderTokenOutcome> {
  let store: ExternalVaultStore;
  try {
    const key = opts.vaultKeyOverride ?? resolveVaultKeyFromEnv();
    const cipher = await ExternalVaultCipher.create(key);
    store = new ExternalVaultStore(opts.db, cipher);
  } catch (err) {
    if (err instanceof ExternalVaultError && err.code === "vault_configuration_required") {
      return {
        status: "vault_configuration_required",
        message: "External integration vault encryption key is not configured on this server yet.",
      };
    }
    return {
      status: "error",
      message: err instanceof Error ? err.message : "Could not initialize integration vault",
    };
  }

  let record: StoredExternalConnection | null = null;
  try {
    record = opts.connectionId
      ? await store.read(opts.userId, opts.connectionId)
      : await store.findActiveByProvider(opts.userId, opts.provider);
  } catch (err) {
    return {
      status: "error",
      message: err instanceof Error ? err.message : "Could not read external connection",
    };
  }

  if (!record || record.connection.status === "disabled") {
    return {
      status: "not_connected",
      message: `${opts.provider} is not connected.`,
    };
  }

  if (record.connection.status === "needs_reconnect") {
    return {
      status: "needs_reconnect",
      message: `${opts.provider} needs to be reconnected in Settings.`,
    };
  }

  try {
    let secret = await store.credential<StoredOAuthTokenSecret & { token?: string }>(record);
    const expiresAtMs = secret.expires_at ? Date.parse(secret.expires_at) : NaN;
    const isNearExpiry = Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now() + REFRESH_SKEW_MS;

    if (isNearExpiry && secret.refresh_token) {
      try {
        record = await refreshExternalOAuthToken({
          store,
          record,
          fetchImpl: opts.fetchImpl,
        });
        secret = await store.credential<StoredOAuthTokenSecret & { token?: string }>(record);
      } catch (refreshErr) {
        if (refreshErr instanceof ExternalVaultError && refreshErr.code === "vault_auth_required") {
          return {
            status: "needs_reconnect",
            message: `${opts.provider} session expired; please reconnect.`,
          };
        }
        // If refresh failed transiently, try existing token if not yet hard-expired.
        if (expiresAtMs <= Date.now()) {
          return {
            status: "error",
            message: refreshErr instanceof Error ? refreshErr.message : "Token refresh failed",
          };
        }
      }
    }

    const token = (secret.access_token || secret.token || "").trim();
    if (!token) {
      return {
        status: "needs_reconnect",
        message: `${opts.provider} credential is empty; please reconnect.`,
      };
    }

    return { status: "ok", accessToken: token, record, store };
  } catch (err) {
    if (err instanceof ExternalVaultError && err.code === "vault_auth_required") {
      return {
        status: "needs_reconnect",
        message: `${opts.provider} credential unavailable; please reconnect.`,
      };
    }
    return {
      status: "error",
      message: err instanceof Error ? err.message : "Could not decrypt provider token",
    };
  }
}

/**
 * Executes an authenticated provider fetch, automatically refreshing on a
 * single 401 response when a refresh token is stored.
 */
export async function fetchWithProviderAuth(opts: {
  token: Extract<ProviderTokenOutcome, { status: "ok" }>;
  url: string;
  init?: RequestInit;
  fetchImpl?: typeof fetch;
}): Promise<{ response: Response; refreshed: boolean }> {
  const fetchFn = opts.fetchImpl ?? fetch;
  const buildInit = (accessToken: string): RequestInit => {
    const headers = new Headers(opts.init?.headers);
    headers.set("Authorization", `Bearer ${accessToken}`);
    return {
      ...opts.init,
      headers,
      signal: opts.init?.signal ?? AbortSignal.timeout(12_000),
    };
  };

  let resp = await fetchFn(opts.url, buildInit(opts.token.accessToken));
  if (resp.status !== 401) {
    return { response: resp, refreshed: false };
  }

  try {
    const refreshedRecord = await refreshExternalOAuthToken({
      store: opts.token.store,
      record: opts.token.record,
      fetchImpl: fetchFn,
    });
    const nextSecret = await opts.token.store.credential<StoredOAuthTokenSecret>(refreshedRecord);
    resp = await fetchFn(opts.url, buildInit(nextSecret.access_token));
    return { response: resp, refreshed: true };
  } catch {
    return { response: resp, refreshed: false };
  }
}

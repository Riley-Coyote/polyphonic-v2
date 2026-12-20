/**
 * Per-link encrypted credential storage for Messaging Bridges.
 *
 * Uses Wave 0's `ExternalVaultCipher` (AES-GCM 256-bit with per-user, per-link,
 * per-purpose AAD) backed by `private.messaging_channel_credentials` via the
 * service-role-only RPC `public.messaging_channel_credential`.
 *
 * For Slack, also supports reading an active `slack` OAuth connection stored
 * in Wave 0's `ExternalVaultStore` (`public.external_connections`).
 */

import {
  assertUuid,
  ExternalVaultCipher,
  isObject,
  resolveVaultKeyFromEnv,
} from "../external-vault/cipher.ts";
import {
  ExternalVaultStore,
  type ExternalVaultDatabase,
} from "../external-vault/store.ts";
import type { MessagingBridgeDbClient, MessagingChannelLinkRow } from "./types.ts";

export const MESSAGING_CREDENTIAL_PURPOSE = "messaging_bridge";

export interface MessagingChannelSecretPayload {
  bot_token?: string | null;
  access_token?: string | null;
  webhook_secret?: string | null;
  phone_number_id?: string | null;
  bot_user_id?: string | null;
  updated_by?: string | null;
}

export interface StoredMessagingChannelCredential {
  link_id: string;
  user_id: string;
  encrypted_secret: string;
  version: number;
  updated_at: string;
}

function getEnv(name: string): string {
  const denoEnv = (globalThis as { Deno?: { env?: { get(k: string): string | undefined } } }).Deno?.env;
  return (denoEnv?.get(name) ?? "").trim();
}

export async function createMessagingCredentialCipher(
  explicitKey?: string,
): Promise<ExternalVaultCipher | null> {
  try {
    const rawKey = explicitKey?.trim() || resolveVaultKeyFromEnv();
    return await ExternalVaultCipher.create(rawKey);
  } catch {
    return null;
  }
}

export async function saveChannelCredential(
  db: MessagingBridgeDbClient,
  userId: string,
  linkId: string,
  secret: MessagingChannelSecretPayload,
  cipher: ExternalVaultCipher,
  expectedVersion?: number,
): Promise<StoredMessagingChannelCredential> {
  const uid = assertUuid(userId);
  const lid = assertUuid(linkId);
  const ciphertext = await cipher.seal(secret, uid, lid, MESSAGING_CREDENTIAL_PURPOSE);
  const { data, error } = await db.rpc("messaging_channel_credential", {
    p_action: "save",
    p_user: uid,
    p_link_id: lid,
    p_secret: ciphertext,
    p_version: expectedVersion ?? null,
  });
  if (error || !isObject(data)) {
    const msg = isObject(error) && typeof error.message === "string"
      ? error.message
      : "Could not save messaging channel credential";
    throw new Error(msg);
  }
  return data as unknown as StoredMessagingChannelCredential;
}

export async function loadChannelCredential(
  db: MessagingBridgeDbClient,
  userId: string,
  linkId: string,
  cipher: ExternalVaultCipher,
): Promise<{ secret: MessagingChannelSecretPayload; version: number } | null> {
  const uid = assertUuid(userId);
  const lid = assertUuid(linkId);
  const { data, error } = await db.rpc("messaging_channel_credential", {
    p_action: "get",
    p_user: uid,
    p_link_id: lid,
  });
  if (error || !data || !isObject(data) || typeof data.encrypted_secret !== "string") {
    return null;
  }
  const secret = await cipher.open<MessagingChannelSecretPayload>(
    data.encrypted_secret,
    uid,
    lid,
    MESSAGING_CREDENTIAL_PURPOSE,
  );
  return {
    secret,
    version: typeof data.version === "number" ? data.version : 1,
  };
}

export async function deleteChannelCredential(
  db: MessagingBridgeDbClient,
  userId: string,
  linkId: string,
): Promise<void> {
  const uid = assertUuid(userId);
  const lid = assertUuid(linkId);
  await db.rpc("messaging_channel_credential", {
    p_action: "delete",
    p_user: uid,
    p_link_id: lid,
  });
}

/**
 * Resolves the outbound bot/access token for a paired channel link:
 * 1. Per-link encrypted secret in `private.messaging_channel_credentials`
 * 2. (Slack) Active `slack` OAuth connection in Wave 0 `ExternalVaultStore`
 * 3. Platform server environment variable fallback (e.g. `TELEGRAM_BOT_TOKEN`,
 *    `SLACK_BOT_TOKEN`, `WHATSAPP_ACCESS_TOKEN`).
 */
export async function resolvePlatformBotToken(
  db: MessagingBridgeDbClient,
  link: MessagingChannelLinkRow | null,
  envVarName: string,
  explicitCipher?: ExternalVaultCipher | null,
): Promise<string | null> {
  if (link) {
    const cipher = explicitCipher ?? (await createMessagingCredentialCipher());
    if (cipher) {
      try {
        const stored = await loadChannelCredential(db, link.user_id, link.id, cipher);
        const token = (stored?.secret.bot_token || stored?.secret.access_token || "").trim();
        if (token) return token;
      } catch (err) {
        console.warn("[messaging-bridge] failed reading per-link credential:", err);
      }

      if (link.platform === "slack") {
        try {
          const vault = new ExternalVaultStore(db as unknown as ExternalVaultDatabase, cipher);
          const conn = await vault.findActiveByProvider(link.user_id, "slack");
          if (conn) {
            const cred = await vault.credential<{ access_token?: string; bot_token?: string }>(conn);
            const oauthToken = (cred.bot_token || cred.access_token || "").trim();
            if (oauthToken) return oauthToken;
          }
        } catch (err) {
          console.warn("[messaging-bridge] failed reading Wave 0 Slack vault credential:", err);
        }
      }
    }
  }

  const fallback = getEnv(envVarName);
  return fallback || null;
}

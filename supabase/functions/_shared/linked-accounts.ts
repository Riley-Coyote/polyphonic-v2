// Server-only: reads the linked account's public details from the provider
// and keeps the linked_accounts row in step with it.
import { appUserReconnectRequired, callAsAppUser } from "./appUserConnector.ts";
import { adminClient } from "./appUserConnections.ts";
import { GITHUB_SCOPES, X_SCOPES } from "./appUserScopes.ts";
import { hasExplicitAvatarChoice, normalizeProviderAvatarUrl } from "./default-avatar.ts";
import type { LinkedConnector } from "./linked-accounts-rules.ts";

export const GATEWAY_BASE_URL = "https://connector-gateway.lovable.dev";

export function scopesFor(connector: LinkedConnector): string[] {
  return connector === "github" ? GITHUB_SCOPES : X_SCOPES;
}

export class ProviderError extends Error {
  constructor(public status: number, public details: string, public reconnectRequired = false) {
    super(`Provider request failed [${status}]: ${details}`);
  }
}

/** Calls the provider as the user; throws ProviderError on any failure. */
export async function providerCall(
  userId: string,
  connector: LinkedConnector,
  connectionAPIKey: string,
  path: string,
  init?: RequestInit,
): Promise<unknown> {
  const res = await callAsAppUser({
    gatewayBaseUrl: GATEWAY_BASE_URL,
    connectionAPIKey,
    connectorId: connector,
    path,
    init,
    requiredScopes: scopesFor(connector),
  });
  if (await appUserReconnectRequired(res)) {
    await adminClient()
      .from("linked_accounts")
      .update({ reconnect_required: true, updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("connector_id", connector);
    throw new ProviderError(401, "reconnect required", true);
  }
  const text = await res.text();
  if (!res.ok) {
    console.error(`${connector} ${path.split("?")[0]} failed [${res.status}]: ${text.slice(0, 600)}`);
    throw new ProviderError(res.status, text.slice(0, 600));
  }
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new ProviderError(502, "The provider returned an unreadable answer.");
  }
}

export interface LinkedIdentity {
  providerUserId: string;
  username: string;
  displayName: string | null;
  profileUrl: string;
  avatarUrl: string | null;
}

export async function fetchLinkedIdentity(
  userId: string,
  connector: LinkedConnector,
  connectionAPIKey: string,
): Promise<LinkedIdentity> {
  if (connector === "github") {
    const u = (await providerCall(userId, connector, connectionAPIKey, "/user", {
      method: "GET",
      headers: { Accept: "application/vnd.github+json" },
    })) as Record<string, unknown>;
    const login = typeof u.login === "string" ? u.login : "";
    if (!login) throw new ProviderError(502, "GitHub did not return an account name.");
    return {
      providerUserId: String(u.id ?? login),
      username: login,
      displayName: typeof u.name === "string" ? u.name : null,
      profileUrl: `https://github.com/${encodeURIComponent(login)}`,
      avatarUrl: normalizeProviderAvatarUrl(u.avatar_url),
    };
  }
  const body = (await providerCall(
    userId,
    connector,
    connectionAPIKey,
    "/users/me?user.fields=id,name,username,profile_image_url",
    { method: "GET" },
  )) as { data?: Record<string, unknown> };
  const d = body.data ?? {};
  const username = typeof d.username === "string" ? d.username : "";
  if (!username) throw new ProviderError(502, "X did not return an account name.");
  return {
    providerUserId: String(d.id ?? username),
    username,
    displayName: typeof d.name === "string" ? d.name : null,
    profileUrl: `https://x.com/${encodeURIComponent(username)}`,
    avatarUrl: normalizeProviderAvatarUrl(d.profile_image_url),
  };
}

export async function saveLinkedIdentity(userId: string, connector: LinkedConnector, identity: LinkedIdentity) {
  const now = new Date().toISOString();
  const db = adminClient();
  const { data: existing } = await db
    .from("linked_accounts")
    .select("user_id")
    .eq("user_id", userId)
    .eq("connector_id", connector)
    .maybeSingle();
  const fields = {
    provider_user_id: identity.providerUserId,
    username: identity.username,
    display_name: identity.displayName,
    profile_url: identity.profileUrl,
    avatar_url: identity.avatarUrl,
    reconnect_required: false,
    updated_at: now,
  };
  const { error } = existing
    ? await db.from("linked_accounts").update(fields).eq("user_id", userId).eq("connector_id", connector)
    : await db.from("linked_accounts").insert({ user_id: userId, connector_id: connector, linked_at: now, ...fields });
  if (error) throw error;

  if (identity.avatarUrl) {
    await applyDefaultAvatarIfUnset(db, userId, identity.avatarUrl).catch((err) => {
      console.warn("applyDefaultAvatarIfUnset skipped:", err instanceof Error ? err.message : err);
    });
  }
}

async function applyDefaultAvatarIfUnset(
  db: ReturnType<typeof adminClient>,
  userId: string,
  avatarUrl: string,
): Promise<void> {
  const { data: commonsProfile } = await db
    .from("commons_profiles")
    .select("id, provenance")
    .eq("owner_user_id", userId)
    .is("agent_id", null)
    .eq("kind", "human")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (commonsProfile?.id) {
    const prov =
      commonsProfile.provenance && typeof commonsProfile.provenance === "object"
        ? (commonsProfile.provenance as Record<string, unknown>)
        : {};
    const studio =
      prov.studio && typeof prov.studio === "object"
        ? (prov.studio as Record<string, unknown>)
        : {};
    if (!hasExplicitAvatarChoice(studio)) {
      await db
        .from("commons_profiles")
        .update({
          provenance: { ...prov, studio: { ...studio, avatarUrl } },
          updated_at: new Date().toISOString(),
        })
        .eq("id", commonsProfile.id);
    }
  }

  const { data: handleRow } = await db
    .from("handles")
    .select("handle")
    .eq("owner_user_id", userId)
    .eq("owner_kind", "user")
    .limit(1)
    .maybeSingle();

  if (handleRow?.handle) {
    const { data: pub } = await db
      .from("profiles_public")
      .select("theme")
      .eq("handle", handleRow.handle)
      .maybeSingle();
    if (pub) {
      const theme =
        pub.theme && typeof pub.theme === "object"
          ? (pub.theme as Record<string, unknown>)
          : {};
      const studio =
        theme.studio && typeof theme.studio === "object"
          ? (theme.studio as Record<string, unknown>)
          : {};
      if (!hasExplicitAvatarChoice(studio)) {
        await db
          .from("profiles_public")
          .update({ theme: { ...theme, studio: { ...studio, avatarUrl } } })
          .eq("handle", handleRow.handle);
      }
    }
  }
}

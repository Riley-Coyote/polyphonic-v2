/**
 * External Integration OAuth 2.0 + PKCE Engine (Wave 0).
 *
 * Provides browser-bound PKCE OAuth start, callback token exchange, and
 * optimistic-lease refresh across Wave 2 integrations without colliding with
 * Lovable's `linked_accounts` / `app_user_connections` tables.
 */

import {
  assertUuid,
  ExternalVaultError,
  generatePkcePair,
  isObject,
  randomOpaque,
  safeLabel,
} from "./cipher.ts";
import type { ExternalVaultStore, StoredExternalConnection } from "./store.ts";

export const EXT_OAUTH_BINDING_COOKIE = "__Host-polyphonic-ext-oauth";
export const EXT_OAUTH_BIND_TICKET_TTL_MS = 60 * 1000;

export interface ExternalOAuthProviderConfig {
  id: string;
  displayName: string;
  authorizeUrl: string;
  tokenUrl: string;
  clientIdEnv: string;
  clientSecretEnv?: string;
  defaultScopes: string[];
  scopeSeparator?: string;
  usePkce: boolean;
  /** Some providers (Notion, X) require HTTP Basic auth on token exchange. */
  tokenAuthStyle?: "body" | "basic";
  extraAuthorizeParams?: Record<string, string>;
}

export interface StoredOAuthTokenSecret {
  access_token: string;
  refresh_token?: string | null;
  token_type?: string | null;
  scope?: string | null;
  expires_at?: string | null;
  raw_meta?: Record<string, unknown>;
}

export interface ExternalOAuthTransactionPayload {
  kind: "ext_oauth_start";
  provider: string;
  connectionId: string;
  version: number;
  label: string;
  scopes: string[];
  pkceVerifier: string;
  redirectUri: string;
  returnOrigin: string;
  authorizationUrl: string;
  ticketExpiresAtMs?: number;
  expiresAtMs: number;
}

const BUILTIN_PROVIDERS: ExternalOAuthProviderConfig[] = [
  {
    id: "notion",
    displayName: "Notion",
    authorizeUrl: "https://api.notion.com/v1/oauth/authorize",
    tokenUrl: "https://api.notion.com/v1/oauth/token",
    clientIdEnv: "EXT_OAUTH_NOTION_CLIENT_ID",
    clientSecretEnv: "EXT_OAUTH_NOTION_CLIENT_SECRET",
    defaultScopes: [],
    usePkce: false,
    tokenAuthStyle: "basic",
    extraAuthorizeParams: { owner: "user" },
  },
  {
    id: "google_calendar",
    displayName: "Google Calendar",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    clientIdEnv: "EXT_OAUTH_GOOGLE_CLIENT_ID",
    clientSecretEnv: "EXT_OAUTH_GOOGLE_CLIENT_SECRET",
    defaultScopes: [
      "https://www.googleapis.com/auth/calendar.readonly",
      "https://www.googleapis.com/auth/calendar.events",
    ],
    usePkce: true,
    extraAuthorizeParams: { access_type: "offline", prompt: "consent" },
  },
  {
    id: "gmail",
    displayName: "Gmail",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    clientIdEnv: "EXT_OAUTH_GOOGLE_CLIENT_ID",
    clientSecretEnv: "EXT_OAUTH_GOOGLE_CLIENT_SECRET",
    defaultScopes: [
      "https://www.googleapis.com/auth/gmail.readonly",
      "https://www.googleapis.com/auth/gmail.compose",
    ],
    usePkce: true,
    extraAuthorizeParams: { access_type: "offline", prompt: "consent" },
  },
  {
    id: "microsoft_graph",
    displayName: "Microsoft Outlook & Calendar",
    authorizeUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    clientIdEnv: "EXT_OAUTH_MICROSOFT_CLIENT_ID",
    clientSecretEnv: "EXT_OAUTH_MICROSOFT_CLIENT_SECRET",
    defaultScopes: ["offline_access", "User.Read", "Mail.ReadWrite", "Calendars.ReadWrite"],
    usePkce: true,
  },
  {
    id: "linear",
    displayName: "Linear",
    authorizeUrl: "https://linear.app/oauth/authorize",
    tokenUrl: "https://api.linear.app/oauth/token",
    clientIdEnv: "EXT_OAUTH_LINEAR_CLIENT_ID",
    clientSecretEnv: "EXT_OAUTH_LINEAR_CLIENT_SECRET",
    defaultScopes: ["read", "write"],
    scopeSeparator: ",",
    usePkce: true,
  },
  {
    id: "todoist",
    displayName: "Todoist",
    authorizeUrl: "https://todoist.com/oauth/authorize",
    tokenUrl: "https://todoist.com/oauth/access_token",
    clientIdEnv: "EXT_OAUTH_TODOIST_CLIENT_ID",
    clientSecretEnv: "EXT_OAUTH_TODOIST_CLIENT_SECRET",
    defaultScopes: ["data:read_write"],
    scopeSeparator: ",",
    usePkce: false,
  },
  {
    id: "spotify",
    displayName: "Spotify",
    authorizeUrl: "https://accounts.spotify.com/authorize",
    tokenUrl: "https://accounts.spotify.com/api/token",
    clientIdEnv: "EXT_OAUTH_SPOTIFY_CLIENT_ID",
    clientSecretEnv: "EXT_OAUTH_SPOTIFY_CLIENT_SECRET",
    defaultScopes: ["user-read-recently-played", "user-top-read", "user-library-read"],
    usePkce: true,
  },
  {
    id: "youtube",
    displayName: "YouTube",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    clientIdEnv: "EXT_OAUTH_GOOGLE_CLIENT_ID",
    clientSecretEnv: "EXT_OAUTH_GOOGLE_CLIENT_SECRET",
    defaultScopes: ["https://www.googleapis.com/auth/youtube.readonly"],
    usePkce: true,
    extraAuthorizeParams: { access_type: "offline", prompt: "consent" },
  },
  {
    id: "figma",
    displayName: "Figma",
    authorizeUrl: "https://www.figma.com/oauth",
    tokenUrl: "https://api.figma.com/v1/oauth/token",
    clientIdEnv: "EXT_OAUTH_FIGMA_CLIENT_ID",
    clientSecretEnv: "EXT_OAUTH_FIGMA_CLIENT_SECRET",
    defaultScopes: ["files:read"],
    usePkce: true,
  },
  {
    id: "x_publishing",
    displayName: "X (Threads)",
    authorizeUrl: "https://twitter.com/i/oauth2/authorize",
    tokenUrl: "https://api.x.com/2/oauth2/token",
    clientIdEnv: "EXT_OAUTH_X_CLIENT_ID",
    clientSecretEnv: "EXT_OAUTH_X_CLIENT_SECRET",
    defaultScopes: ["tweet.read", "tweet.write", "users.read", "offline.access"],
    usePkce: true,
    tokenAuthStyle: "basic",
  },
  {
    id: "github_builder",
    displayName: "GitHub Builder",
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    clientIdEnv: "EXT_OAUTH_GITHUB_BUILDER_CLIENT_ID",
    clientSecretEnv: "EXT_OAUTH_GITHUB_BUILDER_CLIENT_SECRET",
    defaultScopes: ["read:user", "public_repo"],
    usePkce: true,
  },
];

const providerMap = new Map<string, ExternalOAuthProviderConfig>(
  BUILTIN_PROVIDERS.map((p) => [p.id, p]),
);

export function registerExternalOAuthProvider(config: ExternalOAuthProviderConfig): void {
  providerMap.set(config.id.toLowerCase(), config);
}

export function getExternalOAuthProvider(providerId: string): ExternalOAuthProviderConfig | null {
  return providerMap.get(providerId.trim().toLowerCase()) ?? null;
}

export function listExternalOAuthProviders(): ExternalOAuthProviderConfig[] {
  return [...providerMap.values()];
}

function getEnv(name: string): string {
  const denoEnv = (globalThis as { Deno?: { env?: { get(k: string): string | undefined } } }).Deno?.env;
  return (denoEnv?.get(name) ?? "").trim();
}

export function isProviderOAuthConfigured(provider: ExternalOAuthProviderConfig): boolean {
  return Boolean(getEnv(provider.clientIdEnv));
}

// Pinned strictly to Polyphonic's Lovable project UUID / short ID so untrusted
// third-party `*.lovable.app` tenant origins cannot pass return-origin validation.
const LOVABLE_PREVIEW_ORIGIN =
  /^https:\/\/(?:(?:id-preview--|preview--)?483efe7e(?:-e882-4d1d-8f74-8b9b0098170f)?|polyphonic-v2)\.lovable(?:project)?\.(?:app|com)$/i;

/**
 * Validates and normalizes an OAuth return origin to strict `scheme://host[:port]`
 * with zero path, query, fragment, or userinfo components.
 */
export function normalizeAllowedReturnOrigin(origin: string | null | undefined): string | null {
  if (!origin) return null;
  const trimmed = origin.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return null;
    if (
      (parsed.pathname && parsed.pathname !== "/") ||
      parsed.search ||
      parsed.hash
    ) {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol === "https:") {
      if (host === "polyphonic.chat" || host.endsWith(".polyphonic.chat")) return parsed.origin;
      if (host === "mnemos.world" || host.endsWith(".mnemos.world")) return parsed.origin;
      if (LOVABLE_PREVIEW_ORIGIN.test(parsed.origin)) return parsed.origin;
      return null;
    }
    if (isLocalhostReturnAllowed() && parsed.protocol === "http:" && (host === "localhost" || host === "127.0.0.1")) {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

function isLocalhostReturnAllowed(): boolean {
  const explicit = getEnv("ALLOW_LOCALHOST_ORIGINS").toLowerCase();
  if (explicit === "true") return true;
  if (explicit === "false") return false;
  const env = (getEnv("DENO_ENV") || getEnv("ENVIRONMENT")).toLowerCase();
  if (env === "production") return false;
  if (getEnv("DENO_DEPLOYMENT_ID").length > 0) return false;
  const supabaseUrl = getEnv("SUPABASE_URL");
  if (supabaseUrl) {
    try {
      const host = new URL(supabaseUrl).hostname.toLowerCase();
      if (host !== "localhost" && host !== "127.0.0.1") return false;
    } catch {
      return false;
    }
  }
  return true;
}

export function isAllowedReturnOrigin(origin: string | null | undefined): boolean {
  return normalizeAllowedReturnOrigin(origin) !== null;
}

export function buildBindingCookieHeader(value: string, maxAgeSeconds = 600): string {
  return `${EXT_OAUTH_BINDING_COOKIE}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}`;
}

export function extractBindingCookie(request: Request): string {
  const raw = request.headers.get("Cookie") ?? "";
  const matches = raw
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${EXT_OAUTH_BINDING_COOKIE}=`));
  if (matches.length !== 1) {
    throw new ExternalVaultError("vault_auth_required", 401, "Missing OAuth browser binding");
  }
  const value = matches[0].slice(EXT_OAUTH_BINDING_COOKIE.length + 1).trim();
  if (!/^[A-Za-z0-9_-]{20,256}$/.test(value)) {
    throw new ExternalVaultError("vault_auth_required", 401, "Malformed OAuth browser binding");
  }
  return value;
}

export async function startExternalOAuth(opts: {
  store: ExternalVaultStore;
  userId: string;
  providerId: string;
  callbackUrl: string;
  bindBaseUrl: string;
  returnOrigin?: string | null;
  label?: string | null;
  scopes?: string[];
  connectionId?: string | null;
  nowMs?: number;
}): Promise<{
  provider: string;
  connectionId: string;
  ticket: string;
  bindUrl: string;
  expiresAt: string;
}> {
  const provider = getExternalOAuthProvider(opts.providerId);
  if (!provider) {
    throw new ExternalVaultError("vault_invalid_request", 400, `Unsupported provider: ${opts.providerId}`);
  }
  const clientId = getEnv(provider.clientIdEnv);
  if (!clientId) {
    throw new ExternalVaultError(
      "vault_configuration_required",
      503,
      `${provider.displayName} OAuth is not configured on this server yet.`,
    );
  }

  const requestedConnectionId = typeof opts.connectionId === "string" ? opts.connectionId.trim() : "";
  let connectionId = requestedConnectionId ? assertUuid(requestedConnectionId) : crypto.randomUUID();
  let version = 0;
  if (requestedConnectionId) {
    const existing = await opts.store.read(opts.userId, connectionId);
    if (existing) {
      if (existing.connection.provider !== provider.id) {
        throw new ExternalVaultError(
          "vault_conflict",
          409,
          "Connection belongs to a different provider",
        );
      }
      connectionId = existing.connection.id;
      version = existing.version;
    }
  }

  const returnOrigin = normalizeAllowedReturnOrigin(opts.returnOrigin) ?? "https://polyphonic.chat";
  const scopes = opts.scopes && opts.scopes.length > 0 ? opts.scopes : provider.defaultScopes;
  const pkce = await generatePkcePair();
  const state = randomOpaque(32);
  const ticket = randomOpaque(32);
  const nowMs = opts.nowMs ?? Date.now();
  const ticketExpiresAtMs = nowMs + EXT_OAUTH_BIND_TICKET_TTL_MS;
  const expiresAtMs = nowMs + 10 * 60 * 1000;

  const authUrl = new URL(provider.authorizeUrl);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", opts.callbackUrl);
  authUrl.searchParams.set("state", state);
  if (scopes.length > 0) {
    authUrl.searchParams.set("scope", scopes.join(provider.scopeSeparator ?? " "));
  }
  if (provider.usePkce) {
    authUrl.searchParams.set("code_challenge", pkce.challenge);
    authUrl.searchParams.set("code_challenge_method", pkce.method);
  }
  if (provider.extraAuthorizeParams) {
    for (const [k, v] of Object.entries(provider.extraAuthorizeParams)) {
      authUrl.searchParams.set(k, v);
    }
  }

  const payload: ExternalOAuthTransactionPayload = {
    kind: "ext_oauth_start",
    provider: provider.id,
    connectionId,
    version,
    label: safeLabel(opts.label, provider.displayName),
    scopes,
    pkceVerifier: pkce.verifier,
    redirectUri: opts.callbackUrl,
    returnOrigin,
    authorizationUrl: authUrl.toString(),
    ticketExpiresAtMs,
    expiresAtMs,
  };

  await opts.store.createOAuthState({
    userId: opts.userId,
    provider: provider.id,
    state,
    ticket,
    pkceChallenge: provider.usePkce ? pkce.challenge : null,
    payload,
    expiresAtMs,
  });

  const bindUrl = new URL(opts.bindBaseUrl);
  bindUrl.searchParams.set("ticket", ticket);

  return {
    provider: provider.id,
    connectionId,
    ticket,
    bindUrl: bindUrl.toString(),
    expiresAt: new Date(expiresAtMs).toISOString(),
  };
}

export async function bindExternalOAuthRedirect(opts: {
  store: ExternalVaultStore;
  ticket: string;
  nowMs?: number;
}): Promise<Response> {
  const binding = randomOpaque(32);
  const record = await opts.store.bindOAuthState<ExternalOAuthTransactionPayload>(opts.ticket, binding);
  if (!record || record.payload.kind !== "ext_oauth_start") {
    throw new ExternalVaultError("vault_auth_required", 401, "Invalid or expired OAuth ticket");
  }
  const nowMs = opts.nowMs ?? Date.now();
  const effectiveTicketExp = record.payload.ticketExpiresAtMs ?? record.payload.expiresAtMs;
  if (effectiveTicketExp <= nowMs || record.payload.expiresAtMs <= nowMs) {
    throw new ExternalVaultError("vault_auth_required", 401, "OAuth ticket expired");
  }
  const provider = getExternalOAuthProvider(record.payload.provider);
  if (!provider) {
    throw new ExternalVaultError("vault_invalid_request", 400, "Unknown OAuth provider");
  }
  let targetUrl: URL;
  try {
    targetUrl = new URL(record.payload.authorizationUrl);
  } catch {
    throw new ExternalVaultError("vault_auth_required", 401, "Malformed authorization URL");
  }
  if (targetUrl.origin !== new URL(provider.authorizeUrl).origin) {
    throw new ExternalVaultError("vault_auth_required", 401, "Authorization URL origin mismatch");
  }
  return new Response(null, {
    status: 303,
    headers: {
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      Location: targetUrl.toString(),
      "Set-Cookie": buildBindingCookieHeader(binding, 600),
    },
  });
}

async function exchangeOAuthAuthorizationCode(
  provider: ExternalOAuthProviderConfig,
  opts: {
    code: string;
    redirectUri: string;
    pkceVerifier: string;
    fetchImpl?: typeof fetch;
  },
): Promise<StoredOAuthTokenSecret> {
  const clientId = getEnv(provider.clientIdEnv);
  const clientSecret = provider.clientSecretEnv ? getEnv(provider.clientSecretEnv) : "";
  if (!clientId) {
    throw new ExternalVaultError("vault_configuration_required", 503, "OAuth client not configured");
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  let body: string;

  if (provider.id === "notion") {
    headers["Content-Type"] = "application/json";
    headers.Authorization = `Basic ${btoa(`${clientId}:${clientSecret}`)}`;
    body = JSON.stringify({
      grant_type: "authorization_code",
      code: opts.code,
      redirect_uri: opts.redirectUri,
    });
  } else {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    const params = new URLSearchParams({
      grant_type: "authorization_code",
      code: opts.code,
      redirect_uri: opts.redirectUri,
    });
    if (provider.usePkce && opts.pkceVerifier) {
      params.set("code_verifier", opts.pkceVerifier);
    }
    if (provider.tokenAuthStyle === "basic" && clientSecret) {
      headers.Authorization = `Basic ${btoa(`${clientId}:${clientSecret}`)}`;
    } else {
      params.set("client_id", clientId);
      if (clientSecret) params.set("client_secret", clientSecret);
    }
    body = params.toString();
  }

  const response = await (opts.fetchImpl ?? fetch)(provider.tokenUrl, {
    method: "POST",
    headers,
    body,
  });
  const parsed = await response.json().catch(() => null);
  if (
    !response.ok ||
    !isObject(parsed) ||
    typeof parsed.access_token !== "string" ||
    !parsed.access_token.trim()
  ) {
    throw new ExternalVaultError(
      "vault_auth_required",
      401,
      `OAuth token exchange failed for ${provider.displayName}`,
    );
  }

  const rawExpiresIn =
    typeof parsed.expires_in === "number"
      ? parsed.expires_in
      : typeof parsed.expires_in === "string" && parsed.expires_in.trim()
        ? Number(parsed.expires_in)
        : null;
  const expiresAt = rawExpiresIn !== null && Number.isFinite(rawExpiresIn) && rawExpiresIn > 0
    ? new Date(Date.now() + rawExpiresIn * 1000).toISOString()
    : null;

  return {
    access_token: parsed.access_token,
    refresh_token: typeof parsed.refresh_token === "string" ? parsed.refresh_token : null,
    token_type: typeof parsed.token_type === "string" ? parsed.token_type : "Bearer",
    scope: typeof parsed.scope === "string" ? parsed.scope : null,
    expires_at: expiresAt,
    raw_meta: {
      workspace_id: typeof parsed.workspace_id === "string" ? parsed.workspace_id : undefined,
      workspace_name: typeof parsed.workspace_name === "string" ? parsed.workspace_name : undefined,
    },
  };
}

export async function handleExternalOAuthCallback(
  request: Request,
  opts: {
    store: ExternalVaultStore;
    fetchImpl?: typeof fetch;
    nowMs?: number;
  },
): Promise<Response> {
  const url = new URL(request.url);
  const defaultRedirect = "https://polyphonic.chat/settings/connected-apps";
  let returnBase = defaultRedirect;

  try {
    const state = (url.searchParams.get("state") ?? "").trim();
    const code = (url.searchParams.get("code") ?? "").trim();
    const providerError = (url.searchParams.get("error") ?? "").trim();

    if (!state) {
      throw new ExternalVaultError("vault_auth_required", 401, "Missing OAuth state");
    }

    const binding = extractBindingCookie(request);
    const consumed = await opts.store.consumeOAuthState<ExternalOAuthTransactionPayload>(state, binding);
    if (!consumed || consumed.payload.kind !== "ext_oauth_start") {
      throw new ExternalVaultError("vault_auth_required", 401, "Invalid or expired OAuth state");
    }

    const { payload } = consumed;
    const normalizedReturnOrigin = normalizeAllowedReturnOrigin(payload.returnOrigin);
    if (normalizedReturnOrigin) {
      returnBase = `${normalizedReturnOrigin}/settings/connected-apps`;
    }

    if (providerError) {
      throw new ExternalVaultError("vault_auth_required", 401, providerError);
    }
    if (!code) {
      throw new ExternalVaultError("vault_invalid_request", 400, "Missing authorization code");
    }
    if (payload.expiresAtMs <= (opts.nowMs ?? Date.now())) {
      throw new ExternalVaultError("vault_auth_required", 401, "OAuth transaction expired");
    }

    const provider = getExternalOAuthProvider(payload.provider);
    if (!provider) {
      throw new ExternalVaultError("vault_invalid_request", 400, "Unknown provider");
    }

    const tokens = await exchangeOAuthAuthorizationCode(provider, {
      code,
      redirectUri: payload.redirectUri,
      pkceVerifier: payload.pkceVerifier,
      fetchImpl: opts.fetchImpl,
    });

    const grantedScopes = tokens.scope
      ? tokens.scope.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)
      : payload.scopes;

    const saved = await opts.store.save(
      consumed.userId,
      payload.connectionId,
      {
        provider: provider.id,
        label: payload.label,
        workspace_id: typeof tokens.raw_meta?.workspace_id === "string"
          ? tokens.raw_meta.workspace_id
          : null,
        account_handle: typeof tokens.raw_meta?.workspace_name === "string"
          ? tokens.raw_meta.workspace_name
          : null,
        status: "connected",
        granted_scopes: grantedScopes,
        expires_at: tokens.expires_at ?? null,
      },
      tokens,
      payload.version,
    );

    const finish = new URL(returnBase);
    finish.hash = new URLSearchParams({
      ext_connected: provider.id,
      connection_id: saved.connection.id,
    }).toString();

    return new Response(null, {
      status: 303,
      headers: {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        Location: finish.toString(),
        "Set-Cookie": buildBindingCookieHeader("", 0),
      },
    });
  } catch (err) {
    const code = err instanceof ExternalVaultError ? err.code : "vault_unavailable";
    const finish = new URL(returnBase);
    finish.hash = new URLSearchParams({ ext_error: code }).toString();
    return new Response(null, {
      status: 303,
      headers: {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        Location: finish.toString(),
        "Set-Cookie": buildBindingCookieHeader("", 0),
      },
    });
  }
}

export async function refreshExternalOAuthToken(opts: {
  store: ExternalVaultStore;
  record: StoredExternalConnection;
  fetchImpl?: typeof fetch;
}): Promise<StoredExternalConnection> {
  const provider = getExternalOAuthProvider(opts.record.connection.provider);
  if (!provider) {
    throw new ExternalVaultError("vault_invalid_request", 400, "Unknown OAuth provider");
  }
  const currentSecret = await opts.store.credential<StoredOAuthTokenSecret>(opts.record);
  if (!currentSecret.refresh_token) {
    await opts.store.invalidate(opts.record, "Missing refresh token; reconnect required");
    throw new ExternalVaultError("vault_auth_required", 401, "Reconnect required");
  }

  const clientId = getEnv(provider.clientIdEnv);
  const clientSecret = provider.clientSecretEnv ? getEnv(provider.clientSecretEnv) : "";
  if (!clientId) {
    throw new ExternalVaultError(
      "vault_configuration_required",
      503,
      `${provider.displayName} OAuth is not configured on this server yet.`,
    );
  }

  const leaseId = crypto.randomUUID();
  const leased = await opts.store.lease(
    opts.record.connection.user_id,
    opts.record.connection.id,
    opts.record.version,
    leaseId,
  );
  if (!leased) {
    throw new ExternalVaultError("vault_conflict", 409, "Token refresh already in progress");
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  let body: string;

  if (provider.id === "notion") {
    headers["Content-Type"] = "application/json";
    headers.Authorization = `Basic ${btoa(`${clientId}:${clientSecret}`)}`;
    body = JSON.stringify({
      grant_type: "refresh_token",
      refresh_token: currentSecret.refresh_token,
    });
  } else {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    const params = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: currentSecret.refresh_token,
    });
    if (provider.tokenAuthStyle === "basic" && clientSecret) {
      headers.Authorization = `Basic ${btoa(`${clientId}:${clientSecret}`)}`;
    } else {
      params.set("client_id", clientId);
      if (clientSecret) params.set("client_secret", clientSecret);
    }
    body = params.toString();
  }

  let response: Response;
  try {
    response = await (opts.fetchImpl ?? fetch)(provider.tokenUrl, {
      method: "POST",
      headers,
      body,
    });
  } catch {
    throw new ExternalVaultError("vault_unavailable", 503, "OAuth token endpoint unreachable");
  }

  const parsed = await response.json().catch(() => null);
  if (
    !response.ok ||
    !isObject(parsed) ||
    typeof parsed.access_token !== "string" ||
    !parsed.access_token.trim()
  ) {
    // Only mark needs_reconnect on terminal auth/grant errors; keep connection
    // intact across transient 429 / 5xx provider outages.
    if (response.status >= 400 && response.status < 500 && response.status !== 429) {
      await opts.store.invalidate(leased, `Token refresh rejected (${response.status})`);
      throw new ExternalVaultError("vault_auth_required", 401, "OAuth token refresh failed");
    }
    throw new ExternalVaultError(
      "vault_unavailable",
      503,
      `OAuth token refresh temporarily unavailable (${response.status})`,
    );
  }

  const rawExpiresIn =
    typeof parsed.expires_in === "number"
      ? parsed.expires_in
      : typeof parsed.expires_in === "string" && parsed.expires_in.trim()
        ? Number(parsed.expires_in)
        : null;
  const nextExpiresAt = rawExpiresIn !== null && Number.isFinite(rawExpiresIn) && rawExpiresIn > 0
    ? new Date(Date.now() + rawExpiresIn * 1000).toISOString()
    : null;
  const nextSecret: StoredOAuthTokenSecret = {
    ...currentSecret,
    access_token: parsed.access_token,
    refresh_token: typeof parsed.refresh_token === "string"
      ? parsed.refresh_token
      : currentSecret.refresh_token,
    token_type: typeof parsed.token_type === "string" ? parsed.token_type : currentSecret.token_type,
    scope: typeof parsed.scope === "string" ? parsed.scope : currentSecret.scope,
    expires_at: nextExpiresAt,
  };

  return await opts.store.save(
    leased.connection.user_id,
    leased.connection.id,
    {
      provider: leased.connection.provider,
      label: leased.connection.label,
      account_id: leased.connection.account_id,
      account_handle: leased.connection.account_handle,
      workspace_id: leased.connection.workspace_id,
      status: "connected",
      granted_scopes: leased.connection.granted_scopes,
      metadata: leased.connection.metadata,
      expires_at: nextExpiresAt,
      last_error: null,
    },
    nextSecret,
    leased.version,
    leaseId,
  );
}

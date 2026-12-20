/**
 * github-builder (Wave 2 — Team H)
 *
 * Authenticated surface for Deeper GitHub Presence on Wave 0's encrypted
 * integration vault (`provider: "github_builder"`), leaving `linked_accounts`
 * (`github` public identity badge) 100% untouched.
 *
 * Actions:
 * - `status`: returns active `github_builder` connection metadata & OAuth readiness.
 * - `connect_pat`: verifies a GitHub PAT against `/user` and stores it encrypted.
 * - `disconnect`: atomically clears encrypted secret and marks connection disabled.
 * - `list_repos`: bounded listing of repos accessible to the `github_builder` connection.
 * - `hydrate_showcase_repo`: fetches latest release tag, stars, primary language,
 *   homepage URL, and recent merged PR highlight for a PUBLIC repository.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import {
  ExternalVaultCipher,
  ExternalVaultError,
  resolveVaultKeyFromEnv,
} from "../_shared/external-vault/cipher.ts";
import {
  getExternalOAuthProvider,
  isProviderOAuthConfigured,
} from "../_shared/external-vault/oauth-engine.ts";
import {
  ExternalVaultStore,
  type ExternalVaultDatabase,
} from "../_shared/external-vault/store.ts";
import {
  fetchGithubAuthenticatedUser,
  GITHUB_BUILDER_PROVIDER,
  hydrateShowcaseRepo,
  inferScopeTierFromScopes,
  listGithubRepos,
  loadActiveGithubBuilderAuth,
  normalizeGithubScopeTier,
  parseGithubRepoInput,
  resolveScopesForTier,
} from "../_shared/github-builder/client.ts";

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      return json(req, { ok: false, error: "Method not allowed" }, 405);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json(req, { ok: false, error: "Server configuration incomplete" }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return json(req, { ok: false, error: "Sign in required" }, 401);
    }
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !userData.user || userData.user.is_anonymous === true) {
      return json(req, { ok: false, error: "Sign in required" }, 401);
    }
    const userId = userData.user.id;

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const action = typeof body?.action === "string" ? body.action.trim() : "";

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const vaultDb = admin as unknown as ExternalVaultDatabase;
    const oauthProvider = getExternalOAuthProvider(GITHUB_BUILDER_PROVIDER);
    const oauthConfigured = oauthProvider ? isProviderOAuthConfigured(oauthProvider) : false;

    if (action === "status") {
      const { data: rows, error } = await admin
        .from("external_connections")
        .select(
          "id,user_id,provider,label,account_id,account_handle,status,granted_scopes,metadata,last_synced_at,last_error,created_at,updated_at",
        )
        .eq("user_id", userId)
        .eq("provider", GITHUB_BUILDER_PROVIDER)
        .neq("status", "disabled")
        .order("created_at", { ascending: false })
        .limit(1);

      if (error) {
        return json(req, { ok: false, error: "Could not read GitHub Builder status" }, 503);
      }

      let connection = Array.isArray(rows) && rows[0] ? (rows[0] as Record<string, unknown>) : null;

      // Hydrate account_handle once after OAuth callback if missing.
      if (connection && connection.status === "connected" && !connection.account_handle) {
        try {
          const auth = await loadActiveGithubBuilderAuth(vaultDb, userId, {
            connectionId: String(connection.id),
          });
          if (auth) {
            const ghUser = await fetchGithubAuthenticatedUser(auth.token);
            const scopes = ghUser.scopes.length > 0
              ? ghUser.scopes
              : auth.record.connection.granted_scopes;
            const { data: updated } = await admin
              .from("external_connections")
              .update({
                account_id: ghUser.id,
                account_handle: ghUser.login,
                granted_scopes: scopes,
                last_synced_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              })
              .eq("id", auth.record.connection.id)
              .eq("user_id", userId)
              .select(
                "id,user_id,provider,label,account_id,account_handle,status,granted_scopes,metadata,last_synced_at,last_error,created_at,updated_at",
              )
              .maybeSingle();
            if (updated) connection = updated as Record<string, unknown>;
          }
        } catch {
          // Best-effort profile hydration; keep connection status readable.
        }
      }

      const grantedScopes = Array.isArray(connection?.granted_scopes)
        ? (connection.granted_scopes as unknown[]).filter((s): s is string => typeof s === "string")
        : [];
      const scopeTier = connection ? inferScopeTierFromScopes(grantedScopes) : null;

      return json(req, {
        ok: true,
        oauth_configured: oauthConfigured,
        connection,
        scope_tier: scopeTier,
        available_scope_tiers: {
          public_repo: resolveScopesForTier("public_repo"),
          repo: resolveScopesForTier("repo"),
        },
      });
    }

    if (action === "connect_pat") {
      const rawToken = typeof body?.token === "string" ? body.token.trim() : "";
      if (!rawToken || rawToken.length < 16 || rawToken.length > 400) {
        return json(req, { ok: false, error: "Provide a valid GitHub personal access token." }, 400);
      }

      const requestedTier = normalizeGithubScopeTier(body?.scope_tier);
      let ghUser;
      try {
        ghUser = await fetchGithubAuthenticatedUser(rawToken);
      } catch (err) {
        return json(
          req,
          {
            ok: false,
            error: err instanceof Error
              ? `GitHub rejected that token: ${err.message}`
              : "GitHub rejected that token.",
          },
          401,
        );
      }

      const cipher = await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
      const store = new ExternalVaultStore(vaultDb, cipher);
      const existing = await store.findActiveByProvider(userId, GITHUB_BUILDER_PROVIDER);
      const connectionId = existing?.connection.id ?? crypto.randomUUID();
      const version = existing?.version ?? 0;

      const scopes = ghUser.scopes.length > 0 ? ghUser.scopes : resolveScopesForTier(requestedTier);
      const saved = await store.save(
        userId,
        connectionId,
        {
          provider: GITHUB_BUILDER_PROVIDER,
          label: `GitHub Builder (@${ghUser.login})`,
          account_id: ghUser.id,
          account_handle: ghUser.login,
          status: "connected",
          granted_scopes: scopes,
          metadata: {
            auth_mode: "pat",
            html_url: ghUser.htmlUrl,
            scope_tier: inferScopeTierFromScopes(scopes),
          },
        },
        {
          access_token: rawToken,
          token_type: "Bearer",
          scope: scopes.join(" "),
        },
        version,
      );

      return json(req, {
        ok: true,
        connection: saved.connection,
        scope_tier: inferScopeTierFromScopes(saved.connection.granted_scopes),
      });
    }

    if (action === "disconnect") {
      const cipher = await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
      const store = new ExternalVaultStore(vaultDb, cipher);
      const existing = await store.findActiveByProvider(userId, GITHUB_BUILDER_PROVIDER);
      if (existing) {
        await store.disconnect(userId, existing.connection.id);
      }
      return json(req, { ok: true, disconnected: true });
    }

    if (action === "list_repos") {
      const auth = await loadActiveGithubBuilderAuth(vaultDb, userId);
      if (!auth) {
        return json(req, { ok: false, error: "Connect GitHub Builder first." }, 401);
      }
      const visibility = body?.visibility === "public" || body?.visibility === "private"
        ? body.visibility
        : "all";
      const limit = typeof body?.limit === "number" ? body.limit : 20;
      const repos = await listGithubRepos({ token: auth.token, visibility, limit });
      return json(req, { ok: true, repos });
    }

    if (action === "hydrate_showcase_repo") {
      const { owner, repo } = parseGithubRepoInput({
        owner: body?.owner,
        repo: body?.repo,
        repoUrl: body?.repo_url,
        fullName: body?.full_name,
      });

      const auth = await loadActiveGithubBuilderAuth(vaultDb, userId).catch(() => null);
      const hydrated = await hydrateShowcaseRepo({
        token: auth?.token ?? null,
        owner,
        repo,
      });

      return json(req, { ok: true, hydrated });
    }

    return json(req, { ok: false, error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { ok: false, error: err.message, code: err.code }, err.status);
    }
    const status = typeof (err as { status?: unknown })?.status === "number"
      ? (err as { status: number }).status
      : 400;
    const message = err instanceof Error ? err.message : "GitHub Builder request failed";
    return json(req, { ok: false, error: message }, status >= 400 && status < 600 ? status : 500);
  }
});

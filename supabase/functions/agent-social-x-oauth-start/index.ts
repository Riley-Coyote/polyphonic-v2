import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  assertEditableAgent,
  buildXOAuthBindingCookieHeader,
  defaultXBilling,
  defaultXPolicy,
  jsonResponse,
  pkceChallenge,
  randomBase64Url,
  requireUser,
  signXOAuthBindingValue,
  signXOAuthTicket,
  verifyXOAuthTicket,
  X_AUTH_URL,
  X_OAUTH_BIND_TICKET_TTL_MS,
  X_SCOPES,
} from "../_shared/social-x.ts";
import { claimIdempotencyKey } from "../_shared/idempotency.ts";
import {
  handleCorsPreflightIfNeeded,
  isAllowedOrigin,
  resolveSafeAppOrigin,
  resolveSafeRedirectPath,
} from "../_shared/cors.ts";

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const clientId = Deno.env.get("X_CLIENT_ID");

  // Browser navigation step: atomically consumes a single-use, short-lived (<=60s)
  // bind ticket and sets `__Host-polyphonic_x_oauth` HttpOnly Secure cookie before
  // 303-redirecting to X to prevent login-CSRF and bind-link replay.
  if (req.method === "GET") {
    if (!supabaseUrl || !serviceKey || !clientId) {
      return jsonResponse(req, { error: "X OAuth is not configured" }, 500);
    }
    // Reject explicit cross-site referers (e.g. phishing link shared on an external origin)
    const referer = req.headers.get("Referer")?.trim();
    if (referer) {
      try {
        const refOrigin = new URL(referer).origin;
        if (!isAllowedOrigin(refOrigin)) {
          return jsonResponse(req, { error: "Invalid OAuth initiation origin" }, 403);
        }
      } catch {
        return jsonResponse(req, { error: "Invalid OAuth initiation origin" }, 403);
      }
    }
    const ticket = (new URL(req.url).searchParams.get("ticket") ?? "").trim();
    const verifiedTicket = await verifyXOAuthTicket(ticket).catch(() => null);
    if (!verifiedTicket) {
      return jsonResponse(req, { error: "Invalid or expired OAuth ticket" }, 400);
    }
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { data: oauthState, error: stateErr } = await admin
      .from("agent_social_oauth_states")
      .select("state,user_id,code_verifier,expires_at,consumed_at")
      .eq("state", verifiedTicket.state)
      .eq("user_id", verifiedTicket.userId)
      .maybeSingle();
    if (
      stateErr ||
      !oauthState ||
      oauthState.consumed_at ||
      new Date(oauthState.expires_at).getTime() <= Date.now()
    ) {
      return jsonResponse(req, { error: "OAuth state is invalid or expired" }, 400);
    }

    // Strictly single-use bind ticket: atomically claim BEFORE issuing binding cookie/redirect.
    const ticketClaim = await claimIdempotencyKey(
      admin as any,
      `x_oauth_bind:${oauthState.state}`,
      oauthState.user_id,
      "x_oauth_bind_ticket",
    );
    if (ticketClaim.status !== "claimed") {
      return jsonResponse(req, { error: "OAuth ticket has already been used" }, 400);
    }

    const redirectUri = Deno.env.get("X_REDIRECT_URI")
      || `${supabaseUrl}/functions/v1/agent-social-x-oauth-callback`;
    const codeChallenge = await pkceChallenge(oauthState.code_verifier);
    const params = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: X_SCOPES.join(" "),
      state: oauthState.state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });

    const bindingCookie = await signXOAuthBindingValue(oauthState.state);
    return new Response(null, {
      status: 303,
      headers: {
        Location: `${X_AUTH_URL}?${params.toString()}`,
        "Set-Cookie": buildXOAuthBindingCookieHeader(bindingCookie, 600),
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (req.method !== "POST") {
    return jsonResponse(req, { error: "Method not allowed" }, 405);
  }

  try {
    const ctx = await requireUser(req);
    if (ctx instanceof Response) return ctx;

    if (!clientId || !supabaseUrl) return jsonResponse(req, { error: "X_CLIENT_ID is not configured" }, 500);

    const body = await req.json().catch(() => ({}));
    const agentId = typeof body.agent_id === "string" ? body.agent_id.trim() : "";
    if (!agentId) return jsonResponse(req, { error: "agent_id is required" }, 400);

    const agent = await assertEditableAgent(ctx.admin, ctx.userId, agentId);
    if (!agent.ok) return jsonResponse(req, { error: agent.error }, agent.status);

    const origin = resolveSafeAppOrigin(req);
    const redirectPath = resolveSafeRedirectPath(
      body.redirect_path,
      `/settings/agents/${encodeURIComponent(agentId)}`,
    );

    const state = await randomBase64Url(32);
    const codeVerifier = await randomBase64Url(64);
    const expiresAtMs = Date.now() + 10 * 60 * 1000;
    const expiresAt = new Date(expiresAtMs).toISOString();

    await ctx.admin
      .from("agent_social_oauth_states")
      .delete()
      .eq("user_id", ctx.userId)
      .eq("agent_id", agentId)
      .eq("platform", "x");

    const { error: stateError } = await ctx.admin
      .from("agent_social_oauth_states")
      .insert({
        user_id: ctx.userId,
        agent_id: agentId,
        platform: "x",
        state,
        code_verifier: codeVerifier,
        redirect_origin: origin,
        redirect_path: redirectPath,
        expires_at: expiresAt,
      });
    if (stateError) {
      console.error("[agent-social-x-oauth-start] state insert failed", stateError);
      return jsonResponse(req, { error: "Could not initialize X OAuth" }, 500);
    }

    const { data: existingChannel } = await ctx.admin
      .from("agent_social_channels")
      .select("policy,billing,posting_enabled")
      .eq("user_id", ctx.userId)
      .eq("agent_id", agentId)
      .eq("platform", "x")
      .maybeSingle();

    const { error: channelError } = await ctx.admin
      .from("agent_social_channels")
      .upsert({
        user_id: ctx.userId,
        agent_id: agentId,
        platform: "x",
        status: "connecting",
        policy: existingChannel?.policy ?? defaultXPolicy(),
        billing: existingChannel?.billing ?? defaultXBilling(),
        posting_enabled: existingChannel?.posting_enabled === true,
      }, { onConflict: "user_id,agent_id,platform" });
    if (channelError) {
      console.error("[agent-social-x-oauth-start] channel upsert failed", channelError);
      return jsonResponse(req, { error: "Could not prepare X channel" }, 500);
    }

    const ticket = await signXOAuthTicket(
      state,
      ctx.userId,
      Math.min(expiresAtMs, Date.now() + X_OAUTH_BIND_TICKET_TTL_MS),
    );
    const bindUrl = `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/agent-social-x-oauth-start?ticket=${encodeURIComponent(ticket)}`;

    return jsonResponse(req, {
      auth_url: bindUrl,
      expires_at: expiresAt,
      redirect_origin: origin,
      scopes: X_SCOPES,
    });
  } catch (error) {
    console.error("[agent-social-x-oauth-start] failed", error);
    return jsonResponse(req, { error: "Could not start X connection" }, 500);
  }
});

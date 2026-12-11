import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { sha256Hex } from "../_shared/imessage-billing.ts";
import {
  IMESSAGE_AGENT_ID_PATTERN,
  parseIMessageLinkCode,
  timingSafeEqual,
} from "./validation.ts";

const REDEEM_URL = "https://polyphonic-imessage-production.up.railway.app/api/weblink/redeem";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

async function requestJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

const UserBody = z.object({ code: z.unknown() });
const ServerBody = z.object({
  action: z.enum(["link", "unlink"]),
  supabase_user_id: z.string().uuid(),
  agent_ids: z.array(z.string().regex(IMESSAGE_AGENT_ID_PATTERN)).max(50),
});

const LinkedMind = z.object({
  agentId: z.string().regex(IMESSAGE_AGENT_ID_PATTERN),
  handle: z.string().min(1).max(100),
  displayName: z.string().min(1).max(200),
  kind: z.string().min(1).max(50),
  glyphSeed: z.string().min(1).max(500),
  tagline: z.string().max(500),
});
const RedeemSuccess = z.object({
  ok: z.literal(true),
  emailHint: z.string().optional(),
  linkedAt: z.string().min(1),
  imessageAccountId: z.string().regex(IMESSAGE_AGENT_ID_PATTERN).optional(),
  imessage_account_id: z.string().regex(IMESSAGE_AGENT_ID_PATTERN).optional(),
  environment: z.enum(["sandbox", "live"]).optional(),
  minds: z.array(LinkedMind).max(50),
});

function adminClient(): SupabaseClient {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

async function updateMindLinks(
  admin: SupabaseClient,
  action: "link" | "unlink",
  userId: string,
  agentIds: string[],
): Promise<{ updated: number } | { error: string }> {
  if (agentIds.length === 0) return { updated: 0 };

  let query = admin
    .from("imessage_minds")
    .update({
      supabase_user_id: action === "link" ? userId : null,
      updated_at: new Date().toISOString(),
    })
    .in("agent_id", agentIds);
  if (action === "unlink") query = query.eq("supabase_user_id", userId);

  const { data, error } = await query.select("agent_id");
  if (error) return { error: error.message };
  return { updated: data?.length ?? 0 };
}

async function handleUserRedeem(req: Request, token: string, secret: string) {
  const userClient = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
  );
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  if (authError || !authData.user || authData.user.is_anonymous) return json({ ok: false, reason: "unauthorized" }, 401);

  const parsedBody = UserBody.safeParse(await requestJson(req));
  const code = parsedBody.success ? parseIMessageLinkCode(parsedBody.data.code) : null;
  if (!code) return json({ ok: false, reason: "invalid_code" }, 400);

  const admin = adminClient();
  const codeHash = await sha256Hex(code);
  const { data: cached, error: cacheError } = await admin.from("imessage_link_attempts").select("payload")
    .eq("user_id", authData.user.id).eq("code_hash", codeHash).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (cacheError) return json({ ok: false, reason: "link_save_failed" }, 500);
  let payload: unknown = cached?.payload;
  if (!cached) {
  let upstream: Response;
  try {
    upstream = await fetch(REDEEM_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        code,
        supabase_user_id: authData.user.id,
        email: authData.user.email ?? "",
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return json({ ok: false, reason: timedOut ? "timeout" : "upstream_unavailable" }, timedOut ? 504 : 502);
  }

  payload = await upstream.json().catch(() => null);
  if (!upstream.ok) {
    if (
      payload && typeof payload === "object" &&
      (payload as { ok?: unknown }).ok === false &&
      typeof (payload as { reason?: unknown }).reason === "string"
    ) {
      return json(payload, upstream.status);
    }
    return json({ ok: false, reason: "upstream_unavailable" }, upstream.status);
  }
  }

  const redeemed = RedeemSuccess.safeParse(payload);
  if (!redeemed.success) return json({ ok: false, reason: "invalid_upstream_response" }, 502);
  if (!cached) {
    const { error } = await admin.from("imessage_link_attempts").upsert({ user_id: authData.user.id, code_hash: codeHash, payload: redeemed.data, expires_at: new Date(Date.now() + 86400000).toISOString() });
    if (error) return json({ ok: false, reason: "link_save_failed" }, 500);
  }

  const result = await updateMindLinks(
    admin,
    "link",
    authData.user.id,
    redeemed.data.minds.map((mind) => mind.agentId),
  );
  if ("error" in result) {
    console.error("iMessage account link save failed", result.error);
    return json({ ok: false, reason: "link_save_failed" }, 500);
  }

  let billingMerged: boolean | undefined;
  const imessageAccountId = redeemed.data.imessageAccountId ?? redeemed.data.imessage_account_id;
  if (imessageAccountId) {
    const { data: sourceWalletId, error: walletError } = await admin.rpc("billing_find_or_create_wallet", {
      p_imessage_account_id: imessageAccountId,
      p_environment: redeemed.data.environment ?? "sandbox",
    });
    if (walletError || typeof sourceWalletId !== "string") {
      console.error("iMessage billing wallet lookup failed");
      billingMerged = false;
    } else {
      const { error: mergeError } = await admin.rpc("billing_merge_wallet", {
        p_source_wallet_id: sourceWalletId,
        p_user_id: authData.user.id,
      });
      billingMerged = !mergeError;
      if (mergeError) console.error("iMessage billing wallet merge failed");
    }
  }

  return json({
    ok: true,
    linkedAt: redeemed.data.linkedAt,
    minds: redeemed.data.minds,
    ...(billingMerged === undefined ? {} : { billingMerged }),
  });
}

async function handleServerChange(req: Request) {
  const parsed = ServerBody.safeParse(await requestJson(req));
  if (!parsed.success) {
    return json({ ok: false, reason: "invalid_request", details: parsed.error.flatten().fieldErrors }, 400);
  }

  const { action, supabase_user_id: userId, agent_ids: agentIds } = parsed.data;
  const result = await updateMindLinks(adminClient(), action, userId, agentIds);
  if ("error" in result) {
    console.error("iMessage account link update failed", result.error);
    return json({ ok: false, reason: "update_failed" }, 500);
  }
  return json({ ok: true, updated: result.updated });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, reason: "method_not_allowed" }, 405);

  const secret = Deno.env.get("IMESSAGE_SYNC_SECRET");
  if (!secret) return json({ ok: false, reason: "server_not_configured" }, 500);

  const authorization = req.headers.get("Authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return json({ ok: false, reason: "unauthorized" }, 401);

  if (timingSafeEqual(token, secret)) return handleServerChange(req);
  return handleUserRedeem(req, token, secret);
});

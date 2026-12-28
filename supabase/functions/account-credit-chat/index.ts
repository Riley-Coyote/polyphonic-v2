import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { isAnonymousUser } from "../_shared/secret-compare.ts";
import { ACCOUNT_CREDIT_MODELS, completedCreditReply } from "../_shared/account-credit-models.ts";
import { assertBillingEnvironmentAllowed, billingReturnOrigin } from "../_shared/billing-lifecycle.ts";
import { accountCreditChatAvailable } from "../_shared/account-credit-readiness.ts";
import { buildLucaPromptPartsFromContinuity, encodeMnemosExchange, loadContinuityPacket } from "../_shared/continuity/index.ts";
import { buildLucaSystemPrompt } from "../_shared/agents/luca-soul.ts";
import { buildLivingInkPrompt } from "../_shared/living-ink.ts";
import { loadOptInAttentionBrief } from "../_shared/attention/opt-in-brief.ts";

const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } });
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("history"), thread_id: z.string().uuid() }),
  z.object({ action: z.literal("create"), environment: z.enum(["sandbox", "live"]) }),
  z.object({ action: z.literal("send"), environment: z.enum(["sandbox", "live"]), thread_id: z.string().uuid(), turn_id: z.string().uuid(), content: z.string().trim().min(1).max(8000), model: z.enum(["sonnet-5.5", "opus-5.5"]) }),
]);

Deno.serve(async req => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  if (req.method !== "POST") return json(req, { ok: false, reason: "method_not_allowed" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const token = req.headers.get("Authorization")?.replace(/^Bearer /, "");
  const { data: { user }, error: authError } = await db.auth.getUser(token);
  if (authError || !user || isAnonymousUser(user)) return json(req, { ok: false, reason: "unauthorized" }, 401);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json(req, { ok: false, reason: "invalid_request" }, 400);
  const body = parsed.data;
  let reserved = false;
  try {
    if (body.action !== "history") {
      const envCheck = await assertBillingEnvironmentAllowed(db, user.id, body.environment);
      if (!envCheck.ok) return json(req, { ok: false, reason: envCheck.reason }, envCheck.status);
      billingReturnOrigin(req.headers.get("Origin") ?? undefined, body.environment);
    }
    if (body.action === "create") {
      const { data: walletId, error: walletError } = await db.rpc("billing_find_or_create_user_wallet", { p_user_id: user.id, p_environment: body.environment });
      if (walletError || !walletId) throw walletError ?? new Error("no_credit_wallet");
      const { data: thread, error } = await db.from("threads").insert({ user_id: user.id, agent_id: "luca", primary_agent_id: "luca", participating_agent_ids: ["luca"], runtime_mode: "classic", funding_mode: "account_credits", funding_environment: body.environment, memory_enabled: true, title: "Credit chat" }).select("id").single();
      if (error) throw error;
      return json(req, { ok: true, thread_id: thread.id });
    }
    const { data: thread, error: threadError } = await db.from("threads").select("id,funding_environment").eq("id", body.thread_id).eq("user_id", user.id).eq("funding_mode", "account_credits").is("provider_connection_id", null).maybeSingle();
    if (threadError || !thread) return json(req, { ok: false, reason: "invalid_credit_thread" }, 404);
    if (body.action === "send" && (!thread.funding_environment || thread.funding_environment !== body.environment)) {
      return json(req, { ok: false, reason: "environment_mismatch" }, 403);
    }
    const { data: rows, error: historyError } = await db.from("messages").select("id,role,content,created_at").eq("thread_id", thread.id).eq("user_id", user.id).order("created_at", { ascending: false }).limit(30);
    if (historyError) throw historyError;
    // A completed turn saves both messages in one transaction with the same timestamp; keep the user's message first.
    const roleRank = (role: string) => (role === "user" ? 0 : 1);
    const history = (rows ?? []).slice().sort((a, b) => a.created_at === b.created_at ? roleRank(a.role) - roleRank(b.role) : a.created_at < b.created_at ? -1 : 1);
    if (body.action === "history") return json(req, { ok: true, messages: history });
    const key = Deno.env.get("OPENROUTER_API_KEY")?.trim();
    if (!key) return json(req, { ok: false, reason: "credit_chat_not_configured" }, 503);
    if (!await accountCreditChatAvailable()) return json(req, { ok: false, reason: "credit_provider_unavailable" }, 503);
    const { data: reservation, error: reserveError } = await db.rpc("billing_reserve_web_turn", { p_user_id: user.id, p_thread_id: thread.id, p_environment: body.environment, p_turn_id: body.turn_id, p_model: body.model, p_input: body.content });
    if (reserveError) throw reserveError;
    if (reservation.completed) return json(req, { ok: true, content: reservation.content, charged: reservation.cost, replayed: true });
    reserved = true;
    // Memory is part of the free experience: read Luca's full continuity and save each exchange
    // to Mnemos. Costly background work (reflection, dialectic, distillation, autonomy) stays off.
    const { data: memorySettings } = await db.from("memory_settings").select("memory_location").eq("user_id", user.id).maybeSingle();
    const macMemory = (memorySettings as { memory_location?: string } | null)?.memory_location === "mac";
    let systemPrompt = macMemory
      ? "You are Luca in Polyphonic. Be thoughtful, direct, and helpful. This person keeps their memory on their own Mac, which isn't reachable right now, so you have no memory of past conversations this turn. Say so plainly if it matters; never pretend to remember. You have no tools in this chat."
      : "";
    let attentionBriefNote = "";
    if (!macMemory) {
      try {
        const [continuity, brief] = await Promise.all([
          loadContinuityPacket(db, {
            userId: user.id, agentId: "luca", threadId: thread.id, userMessage: body.content, apiKey: key,
            includeHistory: false, includePendingRevisions: false, includeSkills: false,
          }),
          loadOptInAttentionBrief({ supabase: db, userId: user.id, agentId: "luca", enabled: true }),
        ]);
        attentionBriefNote = brief;
        systemPrompt = buildLucaSystemPrompt(buildLucaPromptPartsFromContinuity(continuity)) +
          "\n\nThis chat runs on account credits: you can remember and learn from conversations, but you have no tools, web access, or autonomous actions here. Never claim to perform actions outside this chat.";
      } catch (memoryError) {
        console.warn("Credit chat memory unavailable", memoryError instanceof Error ? memoryError.message : "unknown");
        systemPrompt = "You are Luca in Polyphonic. Be thoughtful, direct, and helpful. Your memory couldn't be loaded this turn; don't pretend to remember. You have no tools in this chat.";
      }
    }
    systemPrompt = [systemPrompt, attentionBriefNote, buildLivingInkPrompt()].filter(Boolean).join("\n\n");
    if (systemPrompt.length > 60000) systemPrompt = systemPrompt.slice(0, 60000);
    const context = history.filter(row => ["user", "assistant"].includes(row.role));
    while (context.reduce((sum, row) => sum + row.content.length, 0) > 32000) context.shift();
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, "HTTP-Referer": "https://polyphonic.chat", "X-Title": "Polyphonic account credits" },
      signal: AbortSignal.timeout(60000),
      body: JSON.stringify({ model: ACCOUNT_CREDIT_MODELS[body.model].id, stream: false, max_tokens: 1024, reasoning: { effort: "low" }, messages: [{ role: "system", content: systemPrompt }, ...context.map(row => ({ role: row.role, content: row.content })), { role: "user", content: body.content }] }),
    });
    if (!response.ok) {
      const failure = await response.json().catch(() => null);
      console.warn("Credit model request rejected", response.status, typeof failure?.error?.code === "number" ? failure.error.code : "provider_error");
      throw new Error("credit_model_unavailable");
    }
    const content = completedCreditReply(await response.json());
    if (!content) throw new Error("credit_reply_incomplete");
    const { data: result, error: completionError } = await db.rpc("billing_complete_web_turn", { p_user_id: user.id, p_turn_id: body.turn_id, p_response: content });
    if (completionError) throw completionError;
    if (!macMemory) {
      const { data: saved } = await db.from("messages").select("id").eq("thread_id", thread.id).eq("role", "assistant").order("created_at", { ascending: false }).limit(1).maybeSingle();
      const encode = encodeMnemosExchange(db, user.id, "luca", body.content, content, key, context.slice(-6).map(row => ({ role: row.role, content: row.content })), saved?.id ?? null, thread.id)
        .catch(err => console.warn("Credit chat memory save failed", err instanceof Error ? err.message : "unknown"));
      // deno-lint-ignore no-explicit-any
      const runtime = (globalThis as any).EdgeRuntime;
      if (runtime?.waitUntil) runtime.waitUntil(encode); else await encode;
    }
    return json(req, { ok: true, ...result });
  } catch (error) {
    if (reserved && body.action === "send") await db.from("billing_credit_turns").update({ status: "failed" }).eq("id", body.turn_id).eq("user_id", user.id).eq("status", "pending");
    const reason = error instanceof Error ? error.message : typeof error === "object" && error && "message" in error ? String(error.message) : "credit_chat_unavailable";
    const safe = ["insufficient_credits", "credit_turn_in_progress", "active_plan_required", "no_credit_wallet", "unsupported_credit_model", "credit_model_unavailable", "credit_reply_incomplete", "credit_turn_retry_requires_new_id"].includes(reason) ? reason : "credit_chat_unavailable";
    console.warn("Credit chat request ended", safe);
    return json(req, { ok: false, reason: safe }, safe === "insufficient_credits" ? 402 : 409);
  }
});
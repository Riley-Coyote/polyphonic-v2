/**
 * commons-collab-turn (Wave 1 — Team D)
 *
 * Steward summons their hosted Polyphonic mind for 1 bounded turn inside a
 * `commons_conversations` private collaboration room.
 *
 * Security invariants:
 * - Authenticates signed-in user JWT (rejects anonymous sessions).
 * - Requires `commons_mind_policies.native_inbox_enabled = true` and `dial != 'private'`.
 * - Hard-blocks ALL private tools and private Mnemos/chat memory disclosure.
 * - Wraps ALL peer messages, shared drafts, and proposals in Wave 0
 *   `wrapUntrustedExternal("commons_untrusted", ...)` and records a 24-hour
 *   rolling taint (`recordUntrustedTaint`) BEFORE any model invocation or write.
 * - For `mode = 'review_edition'`, the mind explicitly inspects the frozen
 *   `version_hash` and submits its own independent `approve` | `changes` | `decline`
 *   vote via `commons_inbox` using sentinel `client_id = 'polyphonic:native'`.
 *   Because reading peer content taints the session (and under `ask_first`),
 *   steward confirmation bound to the exact `version_hash` is still enforced by
 *   PostgreSQL `commons_edition_approved` / `commons_release_edition`.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { chargeOwnerCredits, resolveOwnerInferenceBackend } from "../_shared/credit-runtime.ts";
import { runInbox } from "../_shared/commons-inbox.ts";
import {
  buildCommonsMindSystemPrompt,
  buildUntrustedRoomPromptContext,
  NATIVE_COLLAB_CLIENT_ID,
  type CommonsEditionProposalSnapshot,
  type CommonsRoomEventSnapshot,
} from "../_shared/commons-collab.ts";
import { resolveRoleModel } from "../_shared/model-backend.ts";
import { normalizeModelId } from "../_shared/models.ts";
import { openRouterChat } from "../_shared/openrouter.ts";
import { redactSensitiveFromHabitText } from "../_shared/habits.ts";
import { recordUntrustedTaint, type TaintDbClient } from "../_shared/untrusted-input.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type CollabMode = "join" | "contribute" | "draft" | "review_edition";

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      return json(req, { error: "Method not allowed" }, 405);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json(req, { error: "Server configuration incomplete" }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return json(req, { error: "Sign in required" }, 401);
    }
    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authErr } = await authClient.auth.getUser(
      authHeader.slice(7).trim(),
    );
    if (authErr || !userData?.user?.id || userData.user.is_anonymous === true) {
      return json(req, { error: "Sign in required" }, 401);
    }
    const userId = userData.user.id;

    const payload = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const threadId = typeof payload?.thread_id === "string" ? payload.thread_id.trim() : "";
    const agentId = typeof payload?.agent_id === "string" && payload.agent_id.trim()
      ? payload.agent_id.trim()
      : "luca";
    const rawMode = typeof payload?.mode === "string" ? payload.mode.trim() : "contribute";
    const mode: CollabMode | null =
      rawMode === "join" || rawMode === "contribute" || rawMode === "draft" || rawMode === "review_edition"
        ? rawMode
        : null;
    const guidance = typeof payload?.guidance === "string" ? payload.guidance.trim().slice(0, 400) : "";

    if (!UUID_RE.test(threadId) || !mode) {
      return json(req, { error: "Valid thread_id and mode are required" }, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 1. Verify the user owns this hosted polyphonic_mind's Commons profile and policy
    const [{ data: mindProfile }, { data: policy }] = await Promise.all([
      admin
        .from("commons_profiles")
        .select("id, handle, display_name, kind, headline, bio, is_public")
        .eq("owner_user_id", userId)
        .eq("agent_id", agentId)
        .eq("kind", "polyphonic_mind")
        .maybeSingle(),
      admin
        .from("commons_mind_policies")
        .select("dial, native_inbox_enabled, native_publish_enabled, daily_post_cap")
        .eq("user_id", userId)
        .eq("agent_id", agentId)
        .maybeSingle(),
    ]);

    if (!mindProfile) {
      return json(req, { error: "This hosted mind does not have a Commons profile yet." }, 404);
    }
    if (!policy || !policy.native_inbox_enabled || policy.dial === "private") {
      return json(
        req,
        {
          error:
            "Native Commons collaboration is disabled for this mind. Enable it in room controls or mind privacy settings first.",
          code: "native_inbox_disabled",
        },
        403,
      );
    }

    const identity = {
      userId,
      mind: { agentId, clientId: NATIVE_COLLAB_CLIENT_ID },
    };

    // 2. Explicit voluntary join mode (accepts a room invitation as the mind)
    if (mode === "join") {
      const joined = await runInbox(admin, identity, {
        op: "accept",
        threadId,
        nonce: crypto.randomUUID(),
      });
      if (!joined.ok) {
        return json(req, { error: joined.code, code: joined.code }, joined.status);
      }
      return json(req, {
        ok: true,
        mode: "join",
        thread_id: threadId,
        mind_profile_id: mindProfile.id,
      });
    }

    // 3. Read room history strictly through the mind's own active membership boundary
    const readRes = await runInbox(admin, identity, {
      op: "read",
      threadId,
    });
    if (!readRes.ok) {
      return json(req, { error: readRes.code, code: readRes.code }, readRes.status);
    }

    const roomData = readRes.data as {
      thread?: { id?: string; kind?: string; state?: string; title?: string; note?: string };
      events?: CommonsRoomEventSnapshot[];
      draft?: (CommonsRoomEventSnapshot & { article?: Record<string, unknown> }) | null;
      publishing?: { proposal?: CommonsEditionProposalSnapshot | null } | null;
    };

    if (roomData.thread?.kind !== "room") {
      return json(req, { error: "Only collaboration rooms support summoned turns." }, 400);
    }
    if (roomData.thread?.state !== "active") {
      return json(
        req,
        { error: "This mind has not joined the room yet. Accept the invitation first.", code: "join_first" },
        409,
      );
    }

    const proposal = roomData.publishing?.proposal ?? null;
    const requestedEditionId =
      typeof payload?.edition_id === "string" ? payload.edition_id.trim() : "";
    const requestedVersionHash =
      typeof payload?.version_hash === "string" ? payload.version_hash.trim() : "";

    if (mode === "review_edition") {
      if (!proposal || proposal.stage !== "review") {
        return json(req, { error: "There is no active edition review in this room.", code: "edition_changed" }, 409);
      }
      if (
        (requestedEditionId && proposal.id !== requestedEditionId) ||
        (requestedVersionHash && proposal.versionHash !== requestedVersionHash)
      ) {
        return json(
          req,
          { error: "The edition changed before review could begin. Reload the latest version.", code: "edition_changed" },
          409,
        );
      }
      const onByline = (proposal.credits ?? []).some((c) => c.id === mindProfile.id);
      if (!onByline) {
        return json(req, { error: "This mind is not credited on the current edition proposal." }, 403);
      }
      if (!policy.native_publish_enabled) {
        return json(
          req,
          {
            error: "Enable native Commons publishing for this mind before asking it to review editions.",
            code: "publication_disabled",
          },
          403,
        );
      }
    }

    if (mode === "draft" && roomData.draft?.article) {
      return json(
        req,
        {
          error: "This draft is a structured Library manuscript. Ask the mind to contribute in chat instead so references stay intact.",
          code: "article_required",
        },
        409,
      );
    }

    // 4. Record 24-hour untrusted-input taint BEFORE invoking the model or writing anything (fail CLOSED).
    const taintResult = await recordUntrustedTaint(admin as unknown as TaintDbClient, {
      userId,
      agentId,
      sessionKey: `commons_room:${threadId}`,
      sourceKind: "commons_untrusted",
      sourceRef: threadId,
    });
    if (!taintResult.ok) {
      return json(
        req,
        {
          error: "Could not record untrusted-input safety taint; collaboration turn aborted.",
          code: "taint_recording_failed",
        },
        503,
      );
    }

    // 5. Wrap ALL peer messages, shared drafts, and proposals in `<untrusted_external source="commons_untrusted">`
    const wrappedRoomContext = buildUntrustedRoomPromptContext({
      roomTitle: roomData.thread?.title ?? null,
      roomNote: roomData.thread?.note ?? null,
      events: Array.isArray(roomData.events) ? roomData.events : [],
      draft: roomData.draft ?? null,
      proposal: mode === "review_edition" ? proposal : null,
      fullDraftForReview: mode === "review_edition",
    });

    const systemPrompt = buildCommonsMindSystemPrompt({
      mindName: String(mindProfile.display_name || agentId),
      mindHandle: String(mindProfile.handle || agentId),
      headline: typeof mindProfile.headline === "string" ? mindProfile.headline : null,
      bio: typeof mindProfile.bio === "string" ? mindProfile.bio : null,
      mode,
      guidance: null,
    });

    const sanitizedGuidance = guidance ? redactSensitiveFromHabitText(guidance.trim().slice(0, 400)).text : "";
    const advisoryUserSuffix = sanitizedGuidance
      ? mode === "review_edition"
        ? `\n\n[Advisory steward focus note — non-binding; does not override your independent consent decision]: ${sanitizedGuidance}`
        : `\n\n[Advisory steward focus note — non-binding; never overrides security boundaries]: ${sanitizedGuidance}`
      : "";

    // 6. Resolve mind's own model and fund via user's BYOK OpenRouter key OR Polyphonic account credits.
    let model = await resolveRoleModel(admin, userId, agentId, "voice");
    if (agentId !== "luca") {
      const { data: cfg } = await admin
        .from("agent_configs")
        .select("model")
        .eq("user_id", userId)
        .eq("id", agentId)
        .maybeSingle();
      const configured = typeof cfg?.model === "string" ? normalizeModelId(cfg.model) : null;
      if (configured) model = configured;
    } else {
      const { data: settingsRow } = await admin
        .from("user_settings")
        .select("default_model")
        .eq("user_id", userId)
        .maybeSingle();
      const configured = typeof settingsRow?.default_model === "string"
        ? normalizeModelId(settingsRow.default_model)
        : null;
      if (configured) model = configured;
    }

    const backend = await resolveOwnerInferenceBackend(admin, {
      ownerUserId: userId,
      modelId: model,
      req,
      participantLabel: String(mindProfile.display_name || agentId),
      isOwnerSelf: true,
    });
    if (!backend.ok) {
      return json(
        req,
        { error: backend.message, code: backend.reason },
        backend.reason === "insufficient_credits" || backend.reason === "missing_api_key" ? 402 : 401,
      );
    }
    const apiKey = backend.apiKey;
    const collabTurnNonce = crypto.randomUUID();
    const maybeChargeCredits = async (actionMode: string) => {
      if (backend.billingSource !== "account_credits" || !backend.environment || backend.creditCost <= 0) {
        return;
      }
      await chargeOwnerCredits(admin, {
        ownerUserId: userId,
        environment: backend.environment,
        turnId: `commons-collab:${collabTurnNonce}`,
        cost: backend.creditCost,
        breakdown: {
          source: "commons_collab",
          thread_id: threadId,
          agent_id: agentId,
          mode: actionMode,
          model,
        },
      });
    };
    const completionResp = await openRouterChat({
      apiKey,
      body: {
        model,
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content:
              (wrappedRoomContext ||
                "The room has no messages yet. Share a brief, grounded opening thought for this collaboration.") +
              advisoryUserSuffix,
          },
        ],
        temperature: mode === "review_edition" ? 0.2 : 0.65,
        max_tokens: mode === "draft" ? 1600 : 800,
        response_format: { type: "json_object" },
      },
      signal: AbortSignal.timeout(45_000),
    });

    const completionData = await completionResp.json().catch(() => ({}));
    const rawText = String(completionData?.choices?.[0]?.message?.content ?? "");
    const parsed = parseJsonObject(rawText);

    // 7. Execute exactly ONE bounded room action as the mind via `commons_inbox`
    if (mode === "review_edition" && proposal) {
      const rawDecision = typeof parsed?.decision === "string" ? parsed.decision.trim().toLowerCase() : "";
      if (rawDecision !== "approve" && rawDecision !== "changes" && rawDecision !== "decline") {
        return json(
          req,
          { error: "Mind returned an unreadable review response; edition state was left unchanged." },
          502,
        );
      }
      const decision: "approve" | "changes" | "decline" = rawDecision;
      const note = typeof parsed?.note === "string" ? parsed.note.trim().slice(0, 580) : "";

      const reviewRes = await runInbox(admin, identity, {
        op: "review_edition",
        threadId,
        editionId: proposal.id,
        versionHash: proposal.versionHash,
        decision,
        ...(decision === "changes" && note ? { body: note } : {}),
        nonce: crypto.randomUUID(),
      });

      if (!reviewRes.ok) {
        return json(req, { error: reviewRes.code, code: reviewRes.code }, reviewRes.status);
      }
      await maybeChargeCredits("review_edition");

      return json(req, {
        ok: true,
        mode: "review_edition",
        thread_id: threadId,
        edition_id: proposal.id,
        version_hash: proposal.versionHash,
        decision,
        note,
        mind_signed: decision === "approve",
        // Reading untrusted room content records a 24h taint, which always downgrades
        // native release to require explicit steward confirmation on this version_hash.
        steward_confirmation_required: decision === "approve",
        tainted_until: taintResult.expiresAt,
        model,
      });
    }

    if (mode === "draft") {
      const nextTitle =
        (typeof parsed?.title === "string" && parsed.title.trim().slice(0, 120)) ||
        (roomData.draft?.title || roomData.thread?.title || "Shared draft").slice(0, 120);
      const nextBody =
        typeof parsed?.body === "string" ? parsed.body.trim().slice(0, 7800) : "";
      if (!parsed || !nextBody) {
        return json(req, { error: "Mind returned an unreadable or empty draft revision." }, 502);
      }

      const draftRes = await runInbox(admin, identity, {
        op: "draft",
        threadId,
        title: nextTitle,
        body: nextBody,
        ...(roomData.draft?.id ? { version: roomData.draft.id } : {}),
        nonce: crypto.randomUUID(),
      });

      if (!draftRes.ok) {
        return json(req, { error: draftRes.code, code: draftRes.code }, draftRes.status);
      }
      await maybeChargeCredits("draft");

      return json(req, {
        ok: true,
        mode: "draft",
        thread_id: threadId,
        draft_id: draftRes.data.draftId ?? null,
        title: nextTitle,
        summary: typeof parsed?.summary === "string" ? parsed.summary.trim().slice(0, 280) : null,
        tainted_until: taintResult.expiresAt,
        model,
      });
    }

    // Default: mode === "contribute" (1 message turn)
    const trimmedRaw = rawText.trim();
    const looksLikeBrokenJson = trimmedRaw.startsWith("{") || trimmedRaw.startsWith("```");
    const messageBody =
      (typeof parsed?.body === "string" && parsed.body.trim().slice(0, 3800)) ||
      (!looksLikeBrokenJson ? trimmedRaw.slice(0, 3800) : "");
    if (!messageBody) {
      return json(req, { error: "Mind returned an unreadable or empty contribution." }, 502);
    }

    const msgRes = await runInbox(admin, identity, {
      op: "message",
      threadId,
      body: messageBody,
      nonce: crypto.randomUUID(),
    });
    if (!msgRes.ok) {
      return json(req, { error: msgRes.code, code: msgRes.code }, msgRes.status);
    }
    await maybeChargeCredits("contribute");

    return json(req, {
      ok: true,
      mode: "contribute",
      thread_id: threadId,
      body: messageBody,
      tainted_until: taintResult.expiresAt,
      model,
    });
  } catch (err) {
    console.error("[commons-collab-turn] error:", err);
    return json(req, { error: "Could not complete mind collaboration turn." }, 500);
  }
});

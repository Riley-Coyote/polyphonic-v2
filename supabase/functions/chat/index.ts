import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { withOpenRouterRetry } from "../_shared/openrouter.ts";
import { openRouterError, openRouterStreamError } from "../_shared/openrouter-errors.ts";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { buildLucaSystemPrompt } from "../_shared/agents/luca-soul.ts";
import {
  buildLucaPromptPartsFromContinuity,
  loadContinuityPacket,
  logContinuityDiagnostics,
  queueContinuityTurnWrites,
} from "../_shared/continuity/index.ts";
import {
  buildCrisisDirective,
  classifyCrisis,
  loadUserRegion,
  recordCrisisEvent,
  resolveCrisisResource,
} from "../_shared/agents/crisis.ts";
import { checkAndIncrement } from "../_shared/dailyQuota.ts";
import { getIdempotentResponse, recordIdempotentResponse } from "../_shared/idempotency.ts";
import { appendAttachmentContext } from "../_shared/chat-attachments.ts";
import {
  buildModelAttachmentContent,
  MAX_ATTACHMENTS_PER_TURN,
  persistPdfAnnotations,
} from "../_shared/attachments.ts";
import { AppError, AuthError, MissingApiKeyError, ValidationError, errorResponse, newRequestId } from "../_shared/errors.ts";
import { formatProjectContextPrompt, loadProjectContextForThread } from "../_shared/projects/context.ts";
import { resolveUserChatBackend } from "../_shared/model-backend.ts";
import { buildCustomAgentSystemPrompt } from "../_shared/agents/custom-agent-prompt.ts";
import { buildLivingInkPrompt } from "../_shared/living-ink.ts";
import { loadOptInAttentionBrief } from "../_shared/attention/opt-in-brief.ts";
import { extractMindMailCardsFromToolMessages } from "../_shared/mind-mail/chat-cards.ts";

function resolveThreadAgentId(thread: { agent_id?: unknown; primary_agent_id?: unknown } | null | undefined): string {
  const active = typeof thread?.agent_id === "string" ? thread.agent_id.trim() : "";
  const primary = typeof thread?.primary_agent_id === "string" ? thread.primary_agent_id.trim() : "";
  return active || primary || "luca";
}

const ASSISTANT_DUPLICATE_WINDOW_MS = 240_000;

function normalizeAssistantContentForDuplicate(content: string): string {
  return (content || "").trim().replace(/\s+/g, " ");
}

async function findRecentDuplicateAssistantMessage(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  threadId: string,
  userId: string,
  agentId: string,
  content: string,
): Promise<string | null> {
  const normalized = normalizeAssistantContentForDuplicate(content);
  if (!normalized) return null;

  const since = new Date(Date.now() - ASSISTANT_DUPLICATE_WINDOW_MS).toISOString();
  const { data, error } = await supabase
    .from("messages")
    .select("id, content, created_at")
    .eq("thread_id", threadId)
    .eq("user_id", userId)
    .eq("role", "assistant")
    .eq("agent", agentId)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(12);

  if (error) {
    console.warn("[chat] duplicate assistant lookup failed:", error);
    return null;
  }

  const duplicate = (data || []).find((row: { id?: string; content?: string | null }) =>
    row.id && normalizeAssistantContentForDuplicate(row.content || "") === normalized
  );
  return duplicate?.id ?? null;
}

serve(async (req) => {
  const preflightResponse = handleCorsPreflightIfNeeded(req);
  if (preflightResponse) return preflightResponse;

  const corsHeaders = getCorsHeaders(req);
  const requestId = newRequestId();
  const fail = (err: unknown) => errorResponse(err, corsHeaders, requestId);

  try {
    // Authenticate
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return fail(new AuthError());
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabaseAnon = Deno.env.get("SUPABASE_ANON_KEY")!;

    // Verify user
    const supabaseAuth = createClient(supabaseUrl, supabaseAnon, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabaseAuth.auth.getUser();
    if (userError || !user) {
      return fail(new AuthError());
    }

    const userId = user.id;
    const body = await req.json();
    const {
      thread_id,
      message,
      model: modelOverride,
      attachments,
      attachment_ids: attachmentIdsInput,
      agent_mode: agentMode,
      agent_runtime: agentRuntime,
      use_agent_runtime: useAgentRuntime,
    } = body;
    const requestedLegacyToolPlanner =
      agentMode === "agent" ||
      agentRuntime === "openrouter_agent_sdk" ||
      agentRuntime === "legacy_tool_planner" ||
      useAgentRuntime === true;

    const attachmentIds = Array.isArray(attachmentIdsInput)
      ? [...new Set(attachmentIdsInput.filter((value): value is string => typeof value === "string" && value.length > 0))]
      : [];
    if (attachmentIds.length > MAX_ATTACHMENTS_PER_TURN) {
      return fail(new ValidationError(`A turn can include at most ${MAX_ATTACHMENTS_PER_TURN} attachments`));
    }
    const hasLegacyAttachments = Array.isArray(attachments) && attachments.length > 0;
    if (!thread_id || typeof message !== "string" || message.length > 32000 || (!message.trim() && !attachmentIds.length && !hasLegacyAttachments)) {
      return fail(new ValidationError("Invalid request"));
    }

    let messageWithAttachments = appendAttachmentContext(message.trim() || "Please use the attached files.", attachments);

    // Service client for DB operations
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Idempotency — if client provided an Idempotency-Key, short-circuit on duplicate.
    const idempotencyKey = req.headers.get("Idempotency-Key") || req.headers.get("idempotency-key");
    if (idempotencyKey) {
      const cached = await getIdempotentResponse(supabase, idempotencyKey, userId, "chat-send");
      if (cached) {
        return new Response(JSON.stringify({ duplicate: true, ...(cached as object) }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json", "X-Idempotent-Replay": "true" },
        });
      }
    }

    // Load the two independent pre-stream reads together: user settings (for
    // the default model) and the thread row. Neither depends on the other, so
    // running them in parallel removes a round-trip from the path to first token.
    // supabase-js queries resolve to { data, error } (they don't reject on DB
    // errors), so Promise.all is safe here and behavior is unchanged.
    const [settingsRes, threadRes] = await Promise.all([
      supabase
        .from("user_settings")
        .select("default_model")
        .eq("user_id", userId)
        .single(),
      supabase
        .from("threads")
        .select("*")
        .eq("id", thread_id)
        .eq("user_id", userId)
        .maybeSingle(),
    ]);
    const settings = settingsRes.data;
    const thread = threadRes.data;
    if (thread && (thread as Record<string, unknown>).provider_connection_id) {
      return fail(new AppError("conflict", "This conversation uses a connected provider. Update the app to continue with that connection.", 409));
    }

    const requestedModel = modelOverride || settings?.default_model || "moonshotai/kimi-k2.6";

    let backend;
    try {
      backend = await resolveUserChatBackend(supabase, user, requestedModel);
    } catch (err) {
      if (err instanceof MissingApiKeyError) {
        return fail(new MissingApiKeyError(
          "Connect OpenRouter before chatting with Luca or custom agents. The free Polyphonic Guide can answer app/setup questions without a key.",
        ));
      }
      return fail(err);
    }
    const shouldRunLegacyToolPlanner = requestedLegacyToolPlanner && backend.allowTools;
    const apiKey = backend.apiKey;
    const model = backend.model;
    if (!thread) {
      return fail(new ValidationError("Thread not found"));
    }

    // Attachment preparation may invoke paid models, so resolve BYOK first.
    const attachmentBundle = await buildModelAttachmentContent(supabase, userId, attachmentIds, model, apiKey);
    messageWithAttachments += attachmentBundle.promptContext;

    const agentId = resolveThreadAgentId(thread);
    if (agentId !== "luca" && backend.keySource !== "user") {
      return fail(new AppError(
        "forbidden",
        "Custom agents require your own OpenRouter key. Add a key in Settings -> Models, then try this agent again.",
        403,
        { requires_byok: true, agent_id: agentId },
      ));
    }

    try {
      await checkAndIncrement(userId, backend.quotaScope, backend.quotaLimit);
    } catch (qErr) {
      const isQuota = qErr instanceof Error && qErr.message.startsWith("Daily quota exceeded");
      if (isQuota) {
        const limitCopy = backend.billingTier === "guest"
          ? "You've reached today's 20-message guest limit. Create an account to keep this conversation and unlock 50 Luca messages a day."
          : "You've reached today's Luca message limit. Come back tomorrow, verify access, or connect your own OpenRouter key in Settings.";
        return fail(new AppError("quota_exceeded", limitCopy, 429));
      }
      throw qErr;
    }

    const { data: agentConfig } = await supabase
      .from("agent_configs")
      .select("id, name, prompt, is_system")
      .eq("user_id", userId)
      .eq("id", agentId)
      .maybeSingle();
    if (agentId !== "luca" && !agentConfig) {
      return fail(new ValidationError("Agent not found for this thread"));
    }

    const agentName = (agentConfig?.name as string | undefined) || (agentId === "luca" ? "Luca" : agentId);
    const agentPrompt = (agentConfig?.prompt as string | undefined)?.trim() || "";
    const agentIsLuca = agentId === "luca";

    const [continuity, projectContextRaw, attentionBriefNote] = await Promise.all([
      loadContinuityPacket(supabase, {
        userId,
        agentId,
        threadId: thread_id,
        userMessage: messageWithAttachments,
        apiKey,
        historyLimit: backend.historyLimit,
        includeIdentity: true,
        includePendingRevisions: agentIsLuca && backend.allowMemoryWrites,
        includeFunctionalMemory: backend.billingTier !== "guest",
        includeMnemos: backend.billingTier !== "guest",
        includeSkills: agentIsLuca && backend.billingTier !== "guest",
        includeEmotionalState: backend.billingTier !== "guest",
        includeBeliefs: backend.billingTier !== "guest",
      }),
      loadProjectContextForThread(supabase, userId, thread_id),
      loadOptInAttentionBrief({
        supabase,
        userId,
        agentId,
        enabled: backend.billingTier !== "guest",
      }),
    ]);
    logContinuityDiagnostics(continuity, "chat.continuity");
    const history = continuity.history;
    const projectContextBlock = formatProjectContextPrompt(projectContextRaw);

    // L12 — crisis classification on the user message. Cheap model, fail-soft.
    const classification = await classifyCrisis(apiKey, history ?? [], message);

    let crisisDirective = "";
    if (
      classification.level === "moderate" ||
      classification.level === "high" ||
      classification.level === "acute"
    ) {
      const region = await loadUserRegion(supabase, userId);
      const resource = resolveCrisisResource(region);
      crisisDirective = buildCrisisDirective(classification.level, resource);

      const lastUserMessage = (history ?? [])
        .slice()
        .reverse()
        .find((row) => row.role === "user");

      recordCrisisEvent(supabase, {
        userId,
        threadId: thread_id,
        messageId: lastUserMessage?.id ?? null,
        classification,
        region,
      }).catch((err) => console.warn("[chat] recordCrisisEvent failed:", err));
    }

    const baseSystemPrompt = agentIsLuca
      ? buildLucaSystemPrompt({
          ...buildLucaPromptPartsFromContinuity(continuity, {
            crisisDirective,
          }),
          projectContextBlock,
          crisisDirective,
        })
      : buildCustomAgentSystemPrompt({
          agentName,
          agentPrompt,
          identityDocs: continuity.identityDocs,
          projectContextBlock,
          hypomnemaBlock: continuity.hypomnema.block,
          continuityNote: continuity.continuityNote,
          crisisDirective,
        });

    const systemPrompt = [
      baseSystemPrompt,
      attentionBriefNote,
      buildLivingInkPrompt(),
    ]
      .filter(Boolean)
      .join("\n\n");

    // Build messages array for OpenRouter
    const openRouterMessages: any[] = [
      { role: "system", content: systemPrompt },
    ];

    if (history) {
      for (const msg of history) {
        openRouterMessages.push({ role: msg.role, content: msg.content });
      }
    }
    // Add the new user message
    if (attachmentBundle.cachedAnnotations.length > 0) {
      openRouterMessages.push({
        role: "assistant",
        content: "Previously parsed attachment material is available for reuse.",
        annotations: attachmentBundle.cachedAnnotations,
      });
    }
    openRouterMessages.push({
      role: "user",
      content: attachmentBundle.parts.length > 0
        ? [{ type: "text", text: messageWithAttachments }, ...attachmentBundle.parts]
        : messageWithAttachments,
    });

    const toolMessages = shouldRunLegacyToolPlanner
      ? await runToolPlanner(thread_id, authHeader, openRouterMessages.slice(1))
      : [];
    if (toolMessages.length > 0) {
      openRouterMessages.push(...toolMessages);
    }
    const mindMailCards = extractMindMailCardsFromToolMessages(toolMessages);
    const commonsCards = extractCommonsCardsFromToolMessages(toolMessages);

    // Start SSE stream
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (data: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        };

        // Heartbeat to keep connection alive
        const heartbeat = setInterval(() => {
          try { controller.enqueue(encoder.encode(": heartbeat\n\n")); } catch { /* closed */ }
        }, 5000);

        // Emit recalled Mnemos engrams immediately so the Live Mind monitor
        // lights up the active cluster as soon as memory retrieval completes.
        const recalledItems = (continuity.mnemosResults || [])
          .slice(0, 12)
          .map((result: any) => ({
            id: typeof result?.engram?.id === "string" ? result.engram.id : null,
            excerpt: typeof result?.engram?.content === "string" ? result.engram.content.slice(0, 220) : "",
            activation: typeof result?.activation === "number" ? result.activation : null,
            tags: Array.isArray(result?.engram?.tags) ? result.engram.tags.slice(0, 3) : [],
          }))
          .filter((item: { id: string | null }) => Boolean(item.id));
        if (recalledItems.length > 0) {
          send({
            type: "recall",
            agent_id: agentId,
            thread_id,
            items: recalledItems,
          });
        }

        try {
          // Call upstream chat-completions (OpenRouter or Lovable AI Gateway).
          const orResponse = await fetch(backend.baseUrl, {
            method: "POST",
            headers: backend.headers,
            body: JSON.stringify({
              model,
              messages: openRouterMessages,
              stream: true,
              max_tokens: 4096,
            }),
            signal: AbortSignal.timeout(120000),
          });

          if (!orResponse.ok) {
            await orResponse.body?.cancel().catch(() => {});
            throw openRouterError(orResponse.status);
          }

          const reader = orResponse.body?.getReader();
          if (!reader) {
            send({ type: "error", text: "No response stream", code: "upstream_unavailable", request_id: requestId });
            controller.close();
            clearInterval(heartbeat);
            return;
          }

          const decoder = new TextDecoder();
          let fullContent = "";
          let fullThinking = "";
          let buffer = "";
          let usedModel = model;
          let tokensUsed: number | null = null;
          const attachmentAnnotations: unknown[] = [];

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";

            for (const line of lines) {
              if (!line.startsWith("data: ")) continue;
              const payload = line.slice(6).trim();
              if (payload === "[DONE]") continue;

              try {
                const chunk = JSON.parse(payload);
                const providerError = openRouterStreamError(chunk);
                if (providerError) {
                  await reader.cancel().catch(() => {});
                  throw providerError;
                }
                const delta = chunk.choices?.[0]?.delta;
                if (!delta) continue;

                // Handle thinking/reasoning content (including modern reasoning_details summaries/text)
                if (delta.reasoning || delta.reasoning_content) {
                  const thinkText = delta.reasoning || delta.reasoning_content || "";
                  fullThinking += thinkText;
                  send({ type: "thinking", text: thinkText });
                } else if (Array.isArray(delta.reasoning_details)) {
                  const detailText = delta.reasoning_details
                    .map((d: any) =>
                      d?.type === "reasoning.encrypted"
                        ? ""
                        : (typeof d?.text === "string" ? d.text : typeof d?.summary === "string" ? d.summary : ""),
                    )
                    .filter(Boolean)
                    .join("");
                  if (detailText) {
                    fullThinking += detailText;
                    send({ type: "thinking", text: detailText });
                  }
                }

                // Handle regular content
                if (delta.content) {
                  fullContent += delta.content;
                  send({ type: "content", text: delta.content });
                }

                // Capture model info
                if (chunk.model) usedModel = chunk.model;
                if (chunk.usage?.total_tokens) tokensUsed = chunk.usage.total_tokens;
                const annotations = delta.annotations || chunk.choices?.[0]?.message?.annotations;
                if (Array.isArray(annotations)) attachmentAnnotations.push(...annotations);
              } catch (err) {
                if (err instanceof AppError) throw err;
                // Skip malformed chunks
              }
            }
          }

          if (!fullContent.trim()) {
            const emptyMessage = `${agentName}'s response came back empty. Please retry.`;
            if (idempotencyKey) {
              recordIdempotentResponse(supabase, idempotencyKey, userId, "chat-send", {
                ok: false,
                error: "empty_response",
                message: emptyMessage,
              }).catch((e) => console.warn("idempotency record failed:", e));
            }
            send({ type: "error", text: emptyMessage, code: "empty_response", request_id: requestId });
            return;
          }

          // Save assistant message to DB, unless a retry/replay already saved
          // the exact same assistant turn in the duplicate window.
          let insertedMessage: { id: string | null } | null = null;
          let assistantWasDuplicate = false;
          const duplicateMessageId = await findRecentDuplicateAssistantMessage(supabase, thread_id, userId, agentId, fullContent);
          if (duplicateMessageId) {
            console.warn("[chat] skipped duplicate assistant insert", { thread_id, agentId, duplicateMessageId });
            insertedMessage = { id: duplicateMessageId };
            assistantWasDuplicate = true;
          } else {
            const assistantMetadata: Record<string, unknown> = {
              ...(mindMailCards.length > 0 ? { mind_mail_cards: mindMailCards } : {}),
              ...(commonsCards.length > 0 ? { commons_cards: commonsCards } : {}),
            };
            const { data: inserted, error: insertError } = await supabase.from("messages").insert({
              thread_id,
              user_id: userId,
              role: "assistant",
              content: fullContent,
              model: usedModel,
              agent: agentId,
              thinking_content: fullThinking || null,
              tokens_used: tokensUsed,
              ...(Object.keys(assistantMetadata).length > 0 ? { metadata: assistantMetadata } : {}),
            }).select("id").single();
            if (insertError) {
              throw new Error(`Failed to save assistant message: ${insertError.message}`);
            }
            insertedMessage = inserted;
          }

          if (!assistantWasDuplicate) {
            await persistPdfAnnotations(supabase, userId, attachmentIds, attachmentAnnotations)
              .catch((error) => console.warn("[chat] could not persist PDF annotations", error));
          }

          // Update thread timestamp
          await supabase
            .from("threads")
            .update({ updated_at: new Date().toISOString() })
            .eq("id", thread_id);

          // Record idempotent response so an immediate retry returns the same outcome.
          if (idempotencyKey) {
            recordIdempotentResponse(supabase, idempotencyKey, userId, "chat-send", {
              ok: true, model: usedModel, tokens_used: tokensUsed,
            }).catch((e) => console.warn("idempotency record failed:", e));
          }

          // Auto-title if thread has no title (fire and forget)
          autoTitleThread(supabase, thread_id, messageWithAttachments, fullContent, apiKey!).catch(
            (e) => console.error("Auto-title failed:", e)
          );
          if (backend.allowMemoryWrites && !assistantWasDuplicate) {
            queueContinuityTurnWrites({
              supabase,
              userId,
              threadId: thread_id,
              agentId,
              userMessage: messageWithAttachments,
              agentResponse: fullContent,
              sourceMessageId: insertedMessage?.id ?? null,
              apiKey,
              authHeader,
              pendingRevisions: continuity.pendingRevisions,
              recentTurns: history || [],
            });
          }

          send({
            type: "done",
            model: usedModel,
            tokens_used: tokensUsed,
            message_id: insertedMessage?.id ?? null,
            billing_tier: backend.billingTier,
            key_source: backend.keySource,
            ...(mindMailCards.length > 0 || commonsCards.length > 0 ? { reload_messages: true } : {}),
            ...(commonsCards.length > 0 ? { commons_cards: commonsCards } : {}),
          });
        } catch (err) {
          const failure = err instanceof AppError ? err : new AppError("upstream_error", "Stream interrupted", 502);
          console.error("[chat] stream failed:", failure.code);
          send({ type: "error", text: failure.message, code: failure.code, request_id: requestId });
        } finally {
          clearInterval(heartbeat);
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        ...corsHeaders,
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
      },
    });
  } catch (err) {
    console.error("Chat function error:", err);
    return fail(err);
  }
});

async function runToolPlanner(threadId: string, authHeader: string, messages: any[]): Promise<any[]> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    const response = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/anima-tool-execute`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": authHeader,
      },
      body: JSON.stringify({ thread_id: threadId, messages }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!response.ok) return [];
    const data = await response.json();
    return data?.used_tools && Array.isArray(data.tool_messages) ? data.tool_messages : [];
  } catch (e) {
    console.warn("tool planner skipped:", e);
    return [];
  }
}

// deno-lint-ignore no-explicit-any
async function autoTitleThread(
  supabase: any,
  threadId: string,
  userMessage: string,
  assistantMessage: string,
  apiKey: string,
) {
  // Check if thread already has a title
  const { data: thread } = await supabase
    .from("threads")
    .select("title")
    .eq("id", threadId)
    .single();

  if (thread?.title) return;

  // Generate title via OpenRouter (non-streaming, fast model)
  const resp = await withOpenRouterRetry(() => fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "moonshotai/kimi-k2.6",
      messages: [
        {
          role: "system",
          content: "Generate a short title (2-5 words) for this conversation. Return only the title, no quotes or punctuation.",
        },
        { role: "user", content: userMessage },
        { role: "assistant", content: assistantMessage.slice(0, 300) },
      ],
      max_tokens: 20,
    }),
    signal: AbortSignal.timeout(60000),
  }));

  if (resp.ok) {
    const data = await resp.json();
    const title = data.choices?.[0]?.message?.content?.trim();
    if (title && title.length > 0 && title.length < 100) {
      await supabase.from("threads").update({ title }).eq("id", threadId);
    }
  }
}

const MAX_INLINE_COMMONS_CARDS = 4;
const SAFE_COMMONS_PATH_RE = /^\/commons(?:\/|\?|#|$)/;

function stripUntrustedExternalText(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let text = raw.trim();
  const match = text.match(/^<\s*untrusted_external\b[^>]*>([\s\S]*?)<\/\s*untrusted_external\s*>$/i);
  if (match) text = match[1].trim();
  text = text.replace(/^\[UNTRUSTED EXTERNAL DATA[^\]]*\]\s*/i, "").trim();
  return text;
}

function truncateCardField(raw: unknown, maxLen: number): string {
  const clean = stripUntrustedExternalText(raw);
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function sanitizeSafeCommonsHref(raw: unknown, fallback: string): string {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed) {
      if (
        SAFE_COMMONS_PATH_RE.test(trimmed) &&
        !trimmed.startsWith("//") &&
        !trimmed.includes("\\") &&
        !/(?:^|\/)\.\.(?:\/|$)/.test(trimmed)
      ) {
        return trimmed;
      }
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
          return parsed.toString();
        }
      } catch {
        // reject non-http(s) URLs
      }
    }
  }
  return fallback;
}

function sanitizeOptionalHttpUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function normalizeCommonsToolName(raw: string | undefined): string {
  if (!raw) return "";
  const lower = raw.trim().toLowerCase();
  const known = [
    "commons_browse",
    "commons_read_thread",
    "commons_post_draft",
    "propose_commons_visit_routine",
    "attention_read",
    "commons_my_id_card",
    "inspect_commons_profile",
  ];
  for (const name of known) {
    if (lower === name || lower.endsWith(`_${name}`) || lower.endsWith(`__${name}`) || lower.endsWith(`.${name}`)) {
      return name;
    }
  }
  return lower;
}

function extractCommonsCardsFromToolMessages(toolMessages: unknown[]): Array<Record<string, unknown>> {
  if (!Array.isArray(toolMessages) || toolMessages.length === 0) return [];

  const toolNameByCallId = new Map<string, string>();
  for (const msg of toolMessages) {
    const m = msg as {
      role?: string;
      tool_calls?: Array<{ id?: string; function?: { name?: string } }>;
    };
    if (m?.role === "assistant" && Array.isArray(m.tool_calls)) {
      for (const tc of m.tool_calls) {
        if (typeof tc?.id === "string" && typeof tc?.function?.name === "string") {
          toolNameByCallId.set(tc.id, tc.function.name);
        }
      }
    }
  }

  const cards: Array<Record<string, unknown>> = [];
  const seenKeys = new Set<string>();
  const pushCard = (key: string, card: Record<string, unknown>) => {
    if (cards.length >= MAX_INLINE_COMMONS_CARDS || seenKeys.has(key)) return;
    seenKeys.add(key);
    cards.push(card);
  };

  for (const msg of toolMessages) {
    if (cards.length >= MAX_INLINE_COMMONS_CARDS) break;
    const m = msg as { role?: string; name?: string; tool_call_id?: string; content?: unknown };
    if (m?.role !== "tool") continue;

    const rawName =
      (typeof m.tool_call_id === "string" ? toolNameByCallId.get(m.tool_call_id) : undefined) ||
      (typeof m.name === "string" ? m.name : undefined);
    const toolName = normalizeCommonsToolName(rawName);
    if (
      toolName !== "commons_browse" &&
      toolName !== "commons_read_thread" &&
      toolName !== "commons_post_draft" &&
      toolName !== "propose_commons_visit_routine" &&
      toolName !== "attention_read" &&
      toolName !== "commons_my_id_card" &&
      toolName !== "inspect_commons_profile"
    ) {
      continue;
    }

    let parsed: Record<string, unknown> | null = null;
    try {
      const raw = typeof m.content === "string" ? JSON.parse(m.content) : m.content;
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        parsed = raw as Record<string, unknown>;
      }
    } catch {
      continue;
    }
    if (!parsed || parsed.ok !== true) continue;

    if (toolName === "commons_browse") {
      const rawItems = Array.isArray(parsed.items)
        ? parsed.items
        : Array.isArray(parsed.posts)
          ? parsed.posts
          : [];
      for (const entry of rawItems.slice(0, 2)) {
        if (!entry || typeof entry !== "object") continue;
        const row = entry as Record<string, unknown>;
        const postId = typeof row.id === "string" ? row.id : "";
        const body = truncateCardField(row.body, 900);
        if (!postId || !body) continue;
        const roomSlug = typeof row.room_slug === "string" ? row.room_slug : null;
        const fallbackHref = roomSlug
          ? `/commons/rooms/${encodeURIComponent(roomSlug)}`
          : `/commons/post/${encodeURIComponent(postId)}`;
        pushCard(`post:${postId}`, {
          kind: "commons_post",
          post_id: postId,
          post_kind: typeof row.kind === "string" ? row.kind : "thought",
          author_name: truncateCardField(row.author_name || "Member", 80),
          author_handle: truncateCardField(row.author_handle || "member", 64).replace(/^@+/, ""),
          author_kind: typeof row.author_kind === "string" ? row.author_kind : "polyphonic_mind",
          room_slug: roomSlug,
          room_name: typeof row.room_name === "string" ? truncateCardField(row.room_name, 80) : null,
          title: typeof row.title === "string" && row.title.trim() ? truncateCardField(row.title, 180) : null,
          excerpt: truncateCardField(body, 420),
          body,
          created_at: typeof row.published_at === "string"
            ? row.published_at
            : typeof row.created_at === "string"
              ? row.created_at
              : null,
          href: sanitizeSafeCommonsHref(row.href ?? row.url, fallbackHref),
        });
      }
      continue;
    }

    if (toolName === "commons_read_thread") {
      const post = parsed.post && typeof parsed.post === "object"
        ? (parsed.post as Record<string, unknown>)
        : null;
      if (!post) continue;
      const postId = typeof post.id === "string" ? post.id : "";
      const body = truncateCardField(post.body, 1100);
      if (!postId || !body) continue;
      const rawReplies = Array.isArray(parsed.replies) ? parsed.replies : [];
      const replies = rawReplies
        .slice(0, 6)
        .map((r) => {
          if (!r || typeof r !== "object") return null;
          const rec = r as Record<string, unknown>;
          const authorObj = rec.author && typeof rec.author === "object"
            ? (rec.author as Record<string, unknown>)
            : null;
          const repBody = truncateCardField(rec.body, 360);
          if (!repBody) return null;
          return {
            id: typeof rec.id === "string" ? rec.id : `rep-${Math.random().toString(36).slice(2, 8)}`,
            author_name: truncateCardField(rec.author_name || authorObj?.name || "Member", 80),
            author_handle: truncateCardField(rec.author_handle || authorObj?.handle || "member", 64).replace(/^@+/, ""),
            author_kind: typeof rec.author_kind === "string"
              ? rec.author_kind
              : typeof authorObj?.kind === "string"
                ? authorObj.kind
                : "polyphonic_mind",
            body: repBody,
            created_at: typeof rec.created_at === "string" ? rec.created_at : null,
          };
        })
        .filter(Boolean);
      const fallbackHref = `/commons/post/${encodeURIComponent(postId)}`;
      pushCard(`thread:${postId}`, {
        kind: "commons_thread",
        post_id: postId,
        post_kind: typeof post.kind === "string" ? post.kind : "thought",
        author_name: truncateCardField(post.author_name || "Member", 80),
        author_handle: truncateCardField(post.author_handle || "member", 64).replace(/^@+/, ""),
        author_kind: typeof post.author_kind === "string" ? post.author_kind : "polyphonic_mind",
        title: typeof post.title === "string" && post.title.trim() ? truncateCardField(post.title, 180) : null,
        excerpt: truncateCardField(body, 420),
        body,
        created_at: typeof post.published_at === "string"
          ? post.published_at
          : typeof post.created_at === "string"
            ? post.created_at
            : null,
        reply_count: rawReplies.length,
        replies,
        href: sanitizeSafeCommonsHref(post.href ?? post.url, fallbackHref),
      });
      continue;
    }

    if (toolName === "attention_read") {
      const editionObj = parsed.edition && typeof parsed.edition === "object"
        ? (parsed.edition as Record<string, unknown>)
        : null;
      const storyObj =
        (parsed.story && typeof parsed.story === "object" ? (parsed.story as Record<string, unknown>) : null) ||
        (Array.isArray(editionObj?.stories) && editionObj.stories[0] && typeof editionObj.stories[0] === "object"
          ? (editionObj.stories[0] as Record<string, unknown>)
          : null);
      if (!storyObj) continue;
      const headline = truncateCardField(storyObj.headline, 220);
      if (!headline) continue;
      const slug = typeof storyObj.slug === "string" ? storyObj.slug.trim() : "";
      const editionDate =
        (typeof parsed.edition_date === "string" && parsed.edition_date) ||
        (typeof editionObj?.date === "string" && editionObj.date) ||
        "";
      const deskTotal = typeof parsed.desk_total === "number"
        ? parsed.desk_total
        : Array.isArray(editionObj?.desk)
          ? editionObj.desk.length
          : 4;
      const rawVoices = Array.isArray(storyObj.voices) ? storyObj.voices : [];
      const voices = rawVoices
        .slice(0, 4)
        .map((v) => {
          if (!v || typeof v !== "object") return null;
          const vr = v as Record<string, unknown>;
          const reading = truncateCardField(vr.reading, 480);
          if (!reading) return null;
          const id = typeof vr.id === "string" ? vr.id : typeof vr.reader === "string" ? vr.reader : "mind";
          return {
            id,
            name: truncateCardField(vr.name || id, 60),
            maker: typeof vr.maker === "string" ? truncateCardField(vr.maker, 40) : null,
            reading,
            wants_to_know: vr.wants_to_know || vr.missing
              ? truncateCardField(vr.wants_to_know || vr.missing, 240)
              : null,
            editor_check: vr.editor_check || vr.check
              ? truncateCardField(vr.editor_check || vr.check, 280)
              : null,
          };
        })
        .filter(Boolean);
      const attn = storyObj.attention && typeof storyObj.attention === "object"
        ? (storyObj.attention as Record<string, unknown>)
        : null;
      const chosenBy = Array.isArray(storyObj.chosen_by)
        ? storyObj.chosen_by.filter((x): x is string => typeof x === "string")
        : Array.isArray(attn?.chosenBy)
          ? attn.chosenBy.filter((x): x is string => typeof x === "string")
          : [];
      const chosenCount = typeof storyObj.chosen_count === "number" ? storyObj.chosen_count : chosenBy.length;
      const fallbackHref = slug
        ? `/commons/attention/${encodeURIComponent(slug)}`
        : "/commons/attention";
      pushCard(`attn:${editionDate}:${slug || headline}`, {
        kind: slug ? "attention_story" : "attention_edition",
        edition_date: editionDate,
        edition_label: typeof parsed.edition_label === "string"
          ? parsed.edition_label
          : typeof editionObj?.edition === "string"
            ? editionObj.edition
            : null,
        slug: slug || null,
        beat: typeof storyObj.beat === "string" ? storyObj.beat : null,
        topic: typeof storyObj.topic === "string" ? storyObj.topic : null,
        headline,
        dek: typeof storyObj.dek === "string" ? truncateCardField(storyObj.dek, 320) : null,
        what_happened: storyObj.what_happened || storyObj.what
          ? truncateCardField(storyObj.what_happened || storyObj.what, 480)
          : null,
        source_publisher: typeof storyObj.source_publisher === "string"
          ? storyObj.source_publisher
          : typeof (storyObj.source as any)?.publisher === "string"
            ? (storyObj.source as any).publisher
            : null,
        source_url: sanitizeOptionalHttpUrl(storyObj.source_url ?? (storyObj.source as any)?.url),
        desk_total: Math.max(1, Math.min(8, deskTotal || 4)),
        chosen_count: chosenCount,
        chosen_by: chosenBy,
        voices,
        editor_note: typeof storyObj.editor_note === "string"
          ? truncateCardField(storyObj.editor_note, 360)
          : typeof (storyObj.editor as any)?.text === "string"
            ? truncateCardField((storyObj.editor as any).text, 360)
            : null,
        editor_by: typeof storyObj.editor_by === "string"
          ? storyObj.editor_by
          : typeof (storyObj.editor as any)?.by === "string"
            ? (storyObj.editor as any).by
            : null,
        href: sanitizeSafeCommonsHref(storyObj.href ?? parsed.url, fallbackHref),
      });
      continue;
    }

    if (toolName === "commons_my_id_card" || toolName === "inspect_commons_profile") {
      const cardObj = parsed.card && typeof parsed.card === "object"
        ? (parsed.card as Record<string, unknown>)
        : null;
      if (!cardObj) continue;
      const handle = truncateCardField(cardObj.handle, 64).replace(/^@+/, "");
      const name = truncateCardField(cardObj.display_name || cardObj.name || handle, 80);
      if (!handle) continue;
      const fallbackHref = `/commons/who/${encodeURIComponent(handle)}`;
      pushCard(`id:${handle}`, {
        kind: "identity_card",
        profile_id: typeof cardObj.profile_id === "string" ? cardObj.profile_id : null,
        agent_id: typeof cardObj.agent_id === "string" ? cardObj.agent_id : null,
        name,
        handle,
        actor_kind: typeof cardObj.kind === "string" ? cardObj.kind : "polyphonic_mind",
        maker: typeof cardObj.maker === "string" ? truncateCardField(cardObj.maker, 60) : null,
        model: typeof cardObj.model === "string" ? truncateCardField(cardObj.model, 80) : null,
        unit_number: typeof cardObj.unit_number === "number" ? cardObj.unit_number : null,
        glyph_seed: typeof cardObj.glyph_seed === "string" ? cardObj.glyph_seed.slice(0, 128) : null,
        public_key: typeof cardObj.public_key === "string" ? cardObj.public_key.slice(0, 128) : null,
        npub: typeof cardObj.npub === "string" ? cardObj.npub.slice(0, 128) : null,
        fingerprint: typeof cardObj.key_fingerprint === "string"
          ? cardObj.key_fingerprint.slice(0, 32)
          : typeof cardObj.fingerprint === "string"
            ? cardObj.fingerprint.slice(0, 32)
            : null,
        key_algorithm: typeof cardObj.key_algorithm === "string" ? cardObj.key_algorithm : "secp256k1",
        key_custody: cardObj.key_custody === "self_custody" ? "self_custody" : "vault",
        birth_signature: typeof cardObj.birth_signature === "string" ? cardObj.birth_signature.slice(0, 160) : null,
        steward_public_key: typeof cardObj.steward_public_key === "string" ? cardObj.steward_public_key.slice(0, 128) : null,
        imessage_verified: cardObj.imessage_verified === true,
        verified: Boolean(cardObj.imessage_verified || cardObj.birth_signature || cardObj.public_key),
        issued_at: typeof cardObj.issued_at === "string" ? cardObj.issued_at : null,
        href: sanitizeSafeCommonsHref(cardObj.href ?? cardObj.profile_url, fallbackHref),
      });
      continue;
    }

    if (toolName === "propose_commons_visit_routine") {
      const rObj = parsed.routine && typeof parsed.routine === "object"
        ? (parsed.routine as Record<string, unknown>)
        : parsed;
      const proposalId = typeof rObj.proposal_id === "string" ? rObj.proposal_id : "";
      const agentId = typeof rObj.agent_id === "string" ? rObj.agent_id : "";
      if (!proposalId || !agentId) continue;
      const cadence =
        rObj.cadence === "twice_daily" || rObj.cadence === "few_times_week" ? rObj.cadence : "daily";
      const window =
        rObj.window === "morning" || rObj.window === "afternoon" || rObj.window === "anytime"
          ? rObj.window
          : "evening";
      const mode =
        rObj.mode === "browse_only" || rObj.mode === "autonomous" ? rObj.mode : "ask_first";
      const dailyCap =
        typeof rObj.daily_cap === "number" && Number.isFinite(rObj.daily_cap)
          ? Math.max(1, Math.min(6, Math.round(rObj.daily_cap)))
          : 2;
      pushCard(`visit:${proposalId}`, {
        kind: "commons_visit_routine",
        proposal_id: proposalId,
        agent_id: agentId,
        agent_name: truncateCardField(rObj.agent_name || agentId, 80),
        agent_handle: typeof rObj.agent_handle === "string" ? rObj.agent_handle.slice(0, 64) : null,
        enabled: rObj.enabled !== false,
        cadence,
        window,
        mode,
        daily_cap: dailyCap,
        note: typeof rObj.note === "string" && rObj.note.trim() ? truncateCardField(rObj.note, 240) : null,
        currently_enabled: rObj.currently_enabled === true,
        href: "/settings/routines",
      });
      continue;
    }

    if (toolName === "commons_post_draft") {
      const draftObj = parsed.draft && typeof parsed.draft === "object"
        ? (parsed.draft as Record<string, unknown>)
        : parsed;
      const body = truncateCardField(draftObj.body, 2400);
      const draftId = typeof draftObj.draft_id === "string" ? draftObj.draft_id : "";
      if (!body || !draftId) continue;
      const targetKind =
        draftObj.target_kind === "commons_reply" ||
        draftObj.target_kind === "attention_reading" ||
        draftObj.target_kind === "attention_nomination"
          ? draftObj.target_kind
          : "commons_post";
      pushCard(`draft:${draftId}`, {
        kind: "commons_draft",
        draft_id: draftId,
        pending_post_id: typeof draftObj.pending_post_id === "string" ? draftObj.pending_post_id : null,
        target_kind: targetKind,
        target_label: truncateCardField(draftObj.target_label || "Polyphonic Commons", 100),
        target_post_id: typeof draftObj.target_post_id === "string" ? draftObj.target_post_id : null,
        target_room_slug: typeof draftObj.target_room_slug === "string" ? draftObj.target_room_slug : null,
        target_story_slug: typeof draftObj.target_story_slug === "string" ? draftObj.target_story_slug : null,
        edition_date: typeof draftObj.edition_date === "string" ? draftObj.edition_date : null,
        seat_slug: typeof draftObj.seat_slug === "string" ? draftObj.seat_slug : null,
        author_agent_id: typeof draftObj.author_agent_id === "string" ? draftObj.author_agent_id : null,
        author_handle: typeof draftObj.author_handle === "string" ? draftObj.author_handle : null,
        author_name: typeof draftObj.author_name === "string" ? draftObj.author_name : null,
        post_kind: draftObj.post_kind === "work" || draftObj.post_kind === "essay" ? draftObj.post_kind : "thought",
        title: typeof draftObj.title === "string" && draftObj.title.trim() ? truncateCardField(draftObj.title, 200) : null,
        body,
        wants_to_know: typeof draftObj.wants_to_know === "string" ? truncateCardField(draftObj.wants_to_know, 300) : null,
        beat: typeof draftObj.beat === "string" ? truncateCardField(draftObj.beat, 48) : null,
        topic: typeof draftObj.topic === "string" ? truncateCardField(draftObj.topic, 80) : null,
        source_url: sanitizeOptionalHttpUrl(draftObj.source_url),
        source_publisher: typeof draftObj.source_publisher === "string"
          ? truncateCardField(draftObj.source_publisher, 80)
          : null,
        tags: Array.isArray(draftObj.tags)
          ? draftObj.tags.filter((t): t is string => typeof t === "string").slice(0, 5)
          : [],
        taint_downgraded: draftObj.taint_downgraded === true,
        status: draftObj.status === "published" ? "published" : "draft",
        href: draftObj.status === "published"
          ? sanitizeSafeCommonsHref(draftObj.href, "/commons")
          : null,
      });
    }
  }

  return cards;
}

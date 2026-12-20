/**
 * skills-teach (Wave 1 — Team D: Habits Learned by Example)
 *
 * Accepts either:
 *   (a) a thread/message demonstration ("do it like I just showed you"), OR
 *   (b) an explicit before/after pair (`input_example` + `desired_output` + `notes`)
 *
 * Synthesizes a clean, inspectable procedural skill (name, description, trigger
 * keywords, rubric markdown, sanitized example pair — stripping secrets, API keys,
 * and email addresses) and inserts into `agent_skill_candidates` +
 * `agent_skill_examples` + `agent_skill_candidate_provenance` for 1-click confirmation.
 *
 * Respects `isMacMemoryMode()` cleanly: when local Mac Mnemos mode is active,
 * skips cloud DB writes and returns a ready-to-save portable `SKILL.md` export.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { deriveTriggerKeywords, normalizeSkillName } from "../_shared/agents/skills.ts";
import {
  exportSkillToMarkdown,
  redactSensitiveFromHabitText,
  sanitizeHabitExample,
  sanitizeHabitMarkdown,
  synthesizeHabitDeterministic,
} from "../_shared/habits.ts";
import { isMacMemoryMode, type MemoryLocationClient } from "../_shared/memory-location.ts";
import { resolveRoleModel } from "../_shared/model-backend.ts";
import { openRouterChat } from "../_shared/openrouter.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authErr } = await authClient.auth.getUser();
    if (authErr || !user || user.is_anonymous === true) {
      return json(req, { error: "Sign in required" }, 401);
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) {
      return json(req, { error: "Invalid JSON body" }, 400);
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const requestedAgentId = typeof body.agent_id === "string" && body.agent_id.trim()
      ? body.agent_id.trim()
      : "luca";

    // Validate ownership of custom agent id
    let agentId = "luca";
    if (requestedAgentId === "luca") {
      agentId = "luca";
    } else {
      const { data: ownedAgent } = await supabase
        .from("agent_configs")
        .select("id")
        .eq("user_id", user.id)
        .eq("id", requestedAgentId)
        .maybeSingle();
      if (!ownedAgent) {
        return json(req, { error: "Agent not found" }, 404);
      }
      agentId = requestedAgentId;
    }

    const threadId = typeof body.thread_id === "string" && body.thread_id.trim()
      ? body.thread_id.trim()
      : null;
    const sourceMessageId = typeof body.source_message_id === "string" && body.source_message_id.trim()
      ? body.source_message_id.trim()
      : null;

    if (threadId && !UUID_RE.test(threadId)) {
      return json(req, { error: "Invalid thread_id" }, 400);
    }
    if (sourceMessageId && !UUID_RE.test(sourceMessageId)) {
      return json(req, { error: "Invalid source_message_id" }, 400);
    }
    if (sourceMessageId) {
      let msgQuery = supabase
        .from("messages")
        .select("id")
        .eq("id", sourceMessageId)
        .eq("user_id", user.id);
      if (threadId) msgQuery = msgQuery.eq("thread_id", threadId);
      const { data: msgRow } = await msgQuery.maybeSingle();
      if (!msgRow) {
        return json(req, { error: "Source message not found" }, 404);
      }
    }

    let inputExample = typeof body.input_example === "string" ? body.input_example : "";
    let desiredOutput = typeof body.desired_output === "string" ? body.desired_output : "";
    const notes = typeof body.notes === "string" ? body.notes : "";
    const rawName = typeof body.name === "string" ? body.name : "";
    const rawDescription = typeof body.description === "string" ? body.description : "";
    const providedKeywords = Array.isArray(body.trigger_keywords)
      ? body.trigger_keywords.filter((k): k is string => typeof k === "string")
      : [];

    let transcript = "";
    if (threadId) {
      const { data: threadRow } = await supabase
        .from("threads")
        .select("id, user_id")
        .eq("id", threadId)
        .eq("user_id", user.id)
        .maybeSingle();
      if (!threadRow) {
        return json(req, { error: "Thread not found" }, 404);
      }

      const { data: messages } = await supabase
        .from("messages")
        .select("id, role, content, created_at")
        .eq("thread_id", threadId)
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(12);

      const recent = [...(messages ?? [])].reverse();
      transcript = recent
        .map((m: { role?: string; content?: string }) =>
          `${m.role === "user" ? "User" : "Assistant"}: ${String(m.content ?? "").slice(0, 1400)}`,
        )
        .join("\n\n");

      // Derive fallback input/desired_output from the last user + assistant exchange if omitted
      if (!inputExample && !desiredOutput && recent.length >= 2) {
        const lastUser = [...recent].reverse().find((m: { role?: string }) => m.role === "user");
        const lastAssistant = [...recent].reverse().find((m: { role?: string }) => m.role !== "user");
        if (lastUser?.content) inputExample = String(lastUser.content).slice(0, 3000);
        if (lastAssistant?.content) desiredOutput = String(lastAssistant.content).slice(0, 3000);
      }
    }

    if (!inputExample.trim() && !desiredOutput.trim() && !notes.trim() && !transcript.trim()) {
      return json(
        req,
        { error: "Provide a before/after example, notes, or a thread demonstration to teach a habit." },
        400,
      );
    }

    // Start with deterministic scrubbed synthesis (guarantees secret/email redaction before any LLM call)
    const deterministic = synthesizeHabitDeterministic({
      name: rawName,
      description: rawDescription,
      input_example: inputExample,
      desired_output: desiredOutput,
      notes,
      trigger_keywords: providedKeywords,
      transcript,
    });

    let finalName = deterministic.name;
    let finalDescription = deterministic.description;
    let finalKeywords = deterministic.trigger_keywords;
    let finalContent = deterministic.content;
    let finalExample = deterministic.example;
    let totalRedacted = deterministic.redactedCount;
    const redactedKinds = new Set<string>(deterministic.redactedKinds);

    // Optional LLM refinement strictly using the user's BYOK key (never platform Guide key)
    const useLlm = body.skip_llm !== true;
    if (useLlm) {
      const { data: byokKey } = await supabase.rpc("decrypt_user_api_key", { p_user_id: user.id });
      const apiKey = typeof byokKey === "string" ? byokKey.trim() : "";
      if (apiKey) {
        try {
          const model = await resolveRoleModel(supabase, user.id, agentId, "mechanical");
          const scrubbedTranscript = transcript
            ? redactSensitiveFromHabitText(transcript.slice(0, 5000)).text
            : "";
          const promptParts = [
            rawName ? `Suggested name: ${rawName}` : "",
            rawDescription ? `Requested trigger/description: ${deterministic.description}` : "",
            deterministic.example.input_example
              ? `Before / Input example:\n${deterministic.example.input_example}`
              : "",
            deterministic.example.desired_output
              ? `After / Desired output:\n${deterministic.example.desired_output}`
              : "",
            deterministic.example.notes ? `Notes / preferences:\n${deterministic.example.notes}` : "",
            scrubbedTranscript ? `Recent demonstration excerpt:\n${scrubbedTranscript}` : "",
          ]
            .filter(Boolean)
            .join("\n\n");

          const resp = await openRouterChat({
            apiKey,
            body: {
              model,
              messages: [
                {
                  role: "system",
                  content:
                    "You convert a user's demonstration or before/after example into a crisp, inspectable procedural habit (skill) for an AI companion. " +
                    "Never include personal emails, API keys, passwords, or secrets. " +
                    "Return strict JSON only: {\"name\":\"kebab-case-slug\",\"description\":\"concise 1-sentence when-to-use trigger (<= 220 chars)\",\"trigger_keywords\":[\"kw1\",\"kw2\"],\"content\":\"clean markdown with ## Purpose, ## Procedure (bulleted actionable steps), and ## Guardrails\",\"input_example\":\"short sanitized before example\",\"desired_output\":\"short sanitized after example\"}",
                },
                { role: "user", content: promptParts },
              ],
              temperature: 0.2,
              max_tokens: 1000,
              response_format: { type: "json_object" },
            },
            signal: AbortSignal.timeout(35_000),
          });
          const data = await resp.json().catch(() => ({}));
          const parsed = parseJsonObject(String(data?.choices?.[0]?.message?.content ?? ""));
          if (parsed) {
            const candidateName = normalizeSkillName(String(parsed.name || rawName || finalName));
            if (candidateName && candidateName !== "luca-skill") finalName = candidateName;

            if (typeof parsed.description === "string" && parsed.description.trim()) {
              const cleanDesc = redactSensitiveFromHabitText(parsed.description.trim().slice(0, 240));
              totalRedacted += cleanDesc.redactedCount;
              for (const k of cleanDesc.redactedKinds) redactedKinds.add(k);
              if (cleanDesc.text) finalDescription = cleanDesc.text;
            }
            if (typeof parsed.content === "string" && parsed.content.trim()) {
              const cleanMd = sanitizeHabitMarkdown(parsed.content);
              totalRedacted += cleanMd.redactedCount;
              for (const k of cleanMd.redactedKinds) redactedKinds.add(k);
              if (cleanMd.content) finalContent = cleanMd.content;
            }
            const llmKeywords = Array.isArray(parsed.trigger_keywords)
              ? parsed.trigger_keywords.filter((k): k is string => typeof k === "string")
              : [];
            finalKeywords = deriveTriggerKeywords(finalName, finalDescription, [
              ...providedKeywords,
              ...llmKeywords,
            ]);
            const refinedEx = sanitizeHabitExample({
              input_example:
                typeof parsed.input_example === "string" && parsed.input_example.trim()
                  ? parsed.input_example
                  : finalExample.input_example,
              desired_output:
                typeof parsed.desired_output === "string" && parsed.desired_output.trim()
                  ? parsed.desired_output
                  : finalExample.desired_output,
              notes: finalExample.notes ?? undefined,
            });
            totalRedacted += refinedEx.redactedCount;
            for (const k of refinedEx.redactedKinds) redactedKinds.add(k);
            finalExample = refinedEx.example;
          }
        } catch (llmErr) {
          console.warn("[skills-teach] LLM synthesis fallback to deterministic:", llmErr);
        }
      }
    }

    const skillMd = exportSkillToMarkdown({
      name: finalName,
      description: finalDescription,
      trigger_keywords: finalKeywords,
      content: finalContent,
      origin: "demonstrated",
      examples: finalExample.input_example || finalExample.desired_output ? [finalExample] : [],
    });

    // Respect Mac Memory Mode cleanly: skip cloud writes and return portable SKILL.md export
    const macMode = await isMacMemoryMode(supabase as unknown as MemoryLocationClient, user.id);
    if (macMode) {
      return json(req, {
        ok: true,
        mac_memory_mode: true,
        local_portable_export: true,
        draft: {
          agent_id: agentId,
          name: finalName,
          description: finalDescription,
          trigger_keywords: finalKeywords,
          content: finalContent,
          example: finalExample,
        },
        skill_md: skillMd,
        redacted_count: totalRedacted,
        redacted_kinds: [...redactedKinds],
      });
    }

    // Insert into `agent_skill_candidates` for 1-click steward confirmation
    let insertedCandidate: Record<string, unknown> | null = null;
    const candidateNames = [finalName, `${finalName.slice(0, 56)}-${crypto.randomUUID().slice(0, 5)}`];

    for (const candidateName of candidateNames) {
      const { data: cand, error: candErr } = await supabase
        .from("agent_skill_candidates")
        .insert({
          user_id: user.id,
          agent_id: agentId,
          name: candidateName,
          description: finalDescription,
          trigger_keywords: finalKeywords,
          content: finalContent,
          confidence: 1.0,
          status: "pending",
          source_thread_id: threadId,
          source_message_id: sourceMessageId,
        })
        .select("*")
        .single();

      if (!candErr && cand) {
        insertedCandidate = cand as Record<string, unknown>;
        finalName = candidateName;
        break;
      }
      const isDup = candErr?.code === "23505" || String(candErr?.message ?? "").includes("duplicate");
      if (!isDup) {
        console.error("[skills-teach] candidate insert failed:", candErr);
        return json(req, { error: "Could not save habit draft" }, 500);
      }
    }

    if (!insertedCandidate) {
      return json(req, { error: "Could not save habit draft" }, 500);
    }

    const finalSkillMd = exportSkillToMarkdown({
      name: finalName,
      description: finalDescription,
      trigger_keywords: finalKeywords,
      content: finalContent,
      origin: "demonstrated",
      examples: finalExample.input_example || finalExample.desired_output ? [finalExample] : [],
    });

    let insertedExample: Record<string, unknown> | null = null;
    if (finalExample.input_example || finalExample.desired_output || finalExample.notes) {
      const { data: exRow } = await supabase
        .from("agent_skill_examples")
        .insert({
          user_id: user.id,
          agent_id: agentId,
          candidate_id: insertedCandidate.id,
          input_example: finalExample.input_example,
          desired_output: finalExample.desired_output,
          notes: finalExample.notes ?? null,
          source_message_id: sourceMessageId,
        })
        .select("*")
        .maybeSingle();
      insertedExample = (exRow as Record<string, unknown> | null) ?? null;
    }

    await supabase
      .from("agent_skill_candidate_provenance")
      .upsert(
        {
          candidate_id: insertedCandidate.id,
          user_id: user.id,
          origin: "demonstrated",
          credited_handles: [],
        },
        { onConflict: "candidate_id" },
      );

    return json(
      req,
      {
        ok: true,
        mac_memory_mode: false,
        candidate: insertedCandidate,
        example: insertedExample,
        skill_md: finalSkillMd,
        redacted_count: totalRedacted,
        redacted_kinds: [...redactedKinds],
      },
      201,
    );
  } catch (err) {
    console.error("[skills-teach] unhandled error:", err);
    return json(req, { error: "Could not teach habit right now." }, 500);
  }
});

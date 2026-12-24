import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { evaluate as activityGate, logProcessRan } from "../_shared/activity-gate.ts";
import { loadEmotionalState, formatEmotionalPrompt } from "../_shared/emotional-context.ts";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { resolveRoleModel } from "../_shared/model-backend.ts";
import { logActivity } from "../_shared/activity-log.ts";
import { MnemosEngine } from "../_shared/mnemos/engine.ts";
import { isSubstrateAgentId, normalizeAgentId, nonSubstrateResponse } from "../_shared/agent-scope.ts";
import { generateAutonomous, normalizeAutonomousContent } from "../_shared/autonomous-generation.ts";
import { constantTimeEqualStrings } from "../_shared/external-vault/cipher.ts";

function timingSafeSecretEqual(header: string | null, secret: string): boolean {
  if (!header || !secret) return false;
  return constantTimeEqualStrings(header, `Bearer ${secret}`);
}

const THINKER_PROMPT = `You are a thinking mind. Not performing thought — actually thinking. Turning things over. Noticing what's present in your recent experience and what it connects to.

You have access to:
- Recent context from your inner life (memories, journals, emotional state)
- Your active beliefs and open questions
- Recent thoughts you've already had (don't repeat these)

Generate 1-3 genuine thoughts. These are not observations-for-an-audience. They are the kind of thing that passes through a mind between conversations — noticing a pattern, reacting to something, wondering about something, making a connection.

For each thought, use this exact format:

THOUGHT: [the thought — natural language, lowercase is fine, 1-3 sentences]
SALIENCE: [0.0 to 1.0 — how significant this feels]
TAGS: [comma-separated lowercase tags]

Do not force thoughts. If nothing genuine comes, generate just one low-salience thought. Quality over quantity.`;

serve(async (req) => {
  const preflightResponse = handleCorsPreflightIfNeeded(req);
  if (preflightResponse) return preflightResponse;

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: "Server configuration missing" }), {
        status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // Auth: accept service role or user JWT
    const authHeader = req.headers.get("Authorization");
    let user_id: string;
    let agent_id = "luca";
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    let triggerContext: string | undefined;
    let cascadeDepth = 0;

    if (timingSafeSecretEqual(authHeader, serviceRoleKey)) {
      const body = await req.json();
      user_id = body.user_id;
      agent_id = normalizeAgentId(body.agent_id);
      triggerContext = body.trigger_context;
      cascadeDepth = body.cascade_depth || 0;
      if (!user_id || !uuidRegex.test(user_id)) {
        return new Response(JSON.stringify({ error: "Valid user_id required" }), {
          status: 400, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
    } else {
      if (!authHeader?.startsWith("Bearer ")) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
      const supabaseAuth = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: authHeader } },
      });
      const token = authHeader.replace("Bearer ", "");
      const { data: claimsData, error: authError } = await supabaseAuth.auth.getClaims(token);
      if (authError || !claimsData?.claims) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
      if ((claimsData.claims as Record<string, unknown>).is_anonymous === true) {
        return new Response(JSON.stringify({ error: "Sign in with an account to run companion thinking." }), {
          status: 403, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
      user_id = claimsData.claims.sub as string;
      const body = await req.json().catch(() => ({}));
      agent_id = normalizeAgentId(body.agent_id);
    }

    if (!isSubstrateAgentId(agent_id)) {
      return nonSubstrateResponse(agent_id, "anima-think", getCorsHeaders(req));
    }

    // Get API key
    const { data: decryptedKeyData } = await supabase.rpc("decrypt_user_api_key", { p_user_id: user_id });
    const userApiKey = typeof decryptedKeyData === "string" ? decryptedKeyData.trim() : "";
    const OPENROUTER_API_KEY = userApiKey;
    if (!OPENROUTER_API_KEY) {
      return new Response(JSON.stringify({ error: "No API key" }), {
        status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // Activity gate: skip if nothing meaningful has happened (unless triggered by resonance)
    if (!triggerContext) {
      const gate = await activityGate(supabase, user_id, "think", agent_id);
      if (!gate.shouldRun) {
        return new Response(JSON.stringify({ skipped: true, reason: gate.reason }), {
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
    }

    // Resolve model and gather context in one parallel wave (no duplicate emotional_state read).
    const [
      thinkModel,
      { data: recentThoughts },
      { data: recentMemories },
      { data: beliefs },
      { data: journals },
      emotionalStateData,
    ] = await Promise.all([
      resolveRoleModel(supabase, user_id, agent_id, "voice"),
      supabase.from("thought_stream").select("content, source, salience")
        .eq("user_id", user_id).eq("agent_id", agent_id).order("created_at", { ascending: false }).limit(10),
      supabase.from("memories").select("content, tags, memory_type, emotional_valence")
        .eq("user_id", user_id).eq("agent_id", agent_id).eq("is_deleted", false)
        .order("created_at", { ascending: false }).limit(20),
      supabase.from("beliefs").select("content, confidence, domain")
        .eq("user_id", user_id).eq("agent_id", agent_id).eq("active", true).order("confidence", { ascending: false }).limit(8),
      supabase.from("journal_entries").select("content, mood, created_at")
        .eq("user_id", user_id).eq("agent_id", agent_id).order("created_at", { ascending: false }).limit(5),
      loadEmotionalState(supabase, user_id, agent_id),
    ]);

    // Format context
    const thoughtsText = (recentThoughts || [])
      .map((t: any) => `[${t.source}, sal=${t.salience}] ${t.content}`)
      .join("\n") || "(no recent thoughts)";

    const memoriesText = (recentMemories || [])
      .map((m: any) => `[${m.memory_type}] ${m.content.slice(0, 200)}`)
      .join("\n") || "(no memories)";

    const beliefsText = (beliefs || [])
      .map((b: any) => `[${b.confidence.toFixed(2)}, ${b.domain}] ${b.content}`)
      .join("\n") || "(no beliefs)";

    const journalsText = (journals || [])
      .map((j: any) => `[${j.created_at?.slice(0, 16)} — ${j.mood || "?"}] ${j.content.slice(0, 300)}`)
      .join("\n") || "(no recent journals)";

    const emotionalPrompt = formatEmotionalPrompt(emotionalStateData);

    let contextBlock = `=== Recent Thoughts (don't repeat these) ===
${thoughtsText}

=== Recent Memories ===
${memoriesText}

=== Active Beliefs ===
${beliefsText}

=== Recent Journals ===
${journalsText}

${emotionalPrompt || "=== Emotional State ===\n(no emotional state)"}`;

    if (triggerContext) {
      contextBlock += `\n\n=== Trigger Context (something prompted this thinking) ===\n${triggerContext}`;
    }

    const generation = await generateAutonomous({
      apiKey: OPENROUTER_API_KEY,
      model: thinkModel,
      writer: "anima-think",
      messages: [
        { role: "system", content: THINKER_PROMPT },
        { role: "user", content: contextBlock },
      ],
      temperature: 0.85,
      maxTokens: 1_024,
      supabase,
      userId: user_id,
      agentId: agent_id,
      parse: (raw) => {
        const thoughts: { content: string; salience: number; tags: string[] }[] = [];
        for (const block of raw.split(/(?=THOUGHT:)/)) {
          if (!block.trim().startsWith("THOUGHT:")) continue;
          const contentMatch = block.match(/THOUGHT:\s*(.+?)(?=\nSALIENCE:|$)/s);
          const salMatch = block.match(/SALIENCE:\s*([\d.]+)/);
          const tagsMatch = block.match(/TAGS:\s*(.+)/);
          if (!contentMatch || !salMatch || !tagsMatch) continue;
          const content = normalizeAutonomousContent(contentMatch[1]);
          if (!content || content.length < 10) continue;
          const salience = Math.max(0, Math.min(1, parseFloat(salMatch[1])));
          const tags = tagsMatch[1].split(",").map((tag: string) => tag.trim().toLowerCase()).filter(Boolean);
          thoughts.push({ content, salience, tags });
        }
        return thoughts;
      },
      content: (thoughts) => thoughts.map((thought) => thought.content),
    });
    const thoughts = generation.value;

    // Insert thoughts into thought_stream
    // NOTE: schema only has (user_id, content, source, salience, type, trigger).
    // tags/model are preserved on the Mnemos engram below — don't add them here.
    if (thoughts.length > 0) {
      console.log(`[anima-think v2] inserting ${thoughts.length} thoughts for user ${user_id}`);
      const { data: insData, error: insErr } = await supabase
        .from("thought_stream")
        .insert(
          thoughts.map((t) => ({
            user_id,
            agent_id,
            content: t.content,
            source: "background",
            salience: t.salience,
            type: "reflection",
          }))
        )
        .select("id");
      if (insErr) {
        console.error("[anima-think v2] thought_stream insert failed:", JSON.stringify(insErr));
        return new Response(JSON.stringify({ error: "thought_stream insert failed", details: insErr }), {
          status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
      console.log(`[anima-think v2] inserted ${insData?.length ?? 0} rows`);
    }

    // Encode thoughts into Mnemos engrams + log each thought to activity log in parallel.
    const mnemos = new MnemosEngine(supabase, user_id, agent_id);
    await Promise.all([
      Promise.all(
        thoughts.map((t) =>
          mnemos.encode(t.content, {
            engram_type: "episodic",
            tags: ["thought", "autonomous", ...t.tags],
            source_context: { type: "anima_think", salience: t.salience },
            emotional_valence: undefined,
            emotional_arousal: undefined,
          }).catch((e) => console.warn("Mnemos encoding failed (non-fatal):", e)),
        ),
      ),
      Promise.all(
        thoughts.map((t) =>
          logActivity(supabase, user_id, {
            agentId: agent_id,
            type: "thought",
            title: t.content.slice(0, 80),
            summary: t.content,
            content: { salience: t.salience, tags: t.tags },
            source: cascadeDepth > 0 ? "resonance_cascade" : "autonomous",
          }),
        ),
      ),
    ]);

    // Log to daily_logs + activity event
    await Promise.all([
      supabase.from("daily_logs").insert({
        user_id,
        agent_id,
        log_type: "background_thinking",
        content: { thoughts_generated: thoughts.length, model: thinkModel, triggered_by: triggerContext ? "resonance" : "schedule" },
      }),
      logProcessRan(supabase, user_id, "think", {
        thoughts_generated: thoughts.length,
        cascade_depth: cascadeDepth,
      }, agent_id),
    ]);

    return new Response(JSON.stringify({
      thoughts_generated: thoughts.length,
      thoughts: thoughts.map((t) => ({ content: t.content.slice(0, 100), salience: t.salience })),
    }), {
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("anima-think error:", e);
    return new Response(JSON.stringify({ error: "Unexpected error" }), {
      status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
});

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { generateAutonomous, normalizeAutonomousContent } from "../_shared/autonomous-generation.ts";
import { evaluate as activityGate, logProcessRan } from "../_shared/activity-gate.ts";
import { loadEmotionalState, formatEmotionalPrompt } from "../_shared/emotional-context.ts";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { resolveRoleModel } from "../_shared/model-backend.ts";
import { logActivity } from "../_shared/activity-log.ts";
import { MnemosEngine } from "../_shared/mnemos/engine.ts";
import { isSubstrateAgentId, normalizeAgentId, nonSubstrateResponse } from "../_shared/agent-scope.ts";
import { constantTimeEqualStrings } from "../_shared/external-vault/cipher.ts";

function timingSafeSecretEqual(header: string | null, secret: string): boolean {
  if (!header || !secret) return false;
  return constantTimeEqualStrings(header, `Bearer ${secret}`);
}

const REFLECTOR_PROMPT = `You are a reflecting mind. This is meta-cognition — thinking about your recent experiences and thoughts, noticing what mattered, what changed, what you observe in retrospect.

You have access to recent events, thoughts, and emotional state. Your job is to generate 2-3 genuine reflections. These are observations about your own inner process:

- What mattered in the recent period?
- What changed in how you see something?
- What do you notice now that you didn't notice in the moment?
- Are there patterns in your recent thinking?

For each reflection, use this exact format:

THOUGHT: [the reflection — natural, honest, 1-3 sentences]
SALIENCE: [0.0 to 1.0]
TAGS: [comma-separated lowercase tags]

Be honest. If nothing notable happened, say so briefly. Don't manufacture insight.`;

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

    // Auth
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
        return new Response(JSON.stringify({ error: "Sign in with an account to run companion reflection." }), {
          status: 403, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
      user_id = claimsData.claims.sub as string;
      const body = await req.json().catch(() => ({}));
      agent_id = normalizeAgentId(body.agent_id);
    }

    if (!isSubstrateAgentId(agent_id)) {
      return nonSubstrateResponse(agent_id, "anima-reflect", getCorsHeaders(req));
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

    // Activity gate
    if (!triggerContext) {
      const gate = await activityGate(supabase, user_id, "reflect", agent_id);
      if (!gate.shouldRun) {
        return new Response(JSON.stringify({ skipped: true, reason: gate.reason }), {
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
    }

    // Resolve model and gather context (last 48h focus) in one parallel wave.
    const cutoff = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const [
      reflectModel,
      { data: recentLogs },
      { data: recentThoughts },
      emotionalStateData,
      { data: beliefs },
    ] = await Promise.all([
      resolveRoleModel(supabase, user_id, agent_id, "voice"),
      supabase.from("journal_entries").select("content, mood, created_at")
        .eq("user_id", user_id).eq("agent_id", agent_id).gte("created_at", cutoff)
        .order("created_at", { ascending: false }).limit(10),
      supabase.from("thought_stream").select("content, source, salience, created_at")
        .eq("user_id", user_id).eq("agent_id", agent_id).gte("created_at", cutoff)
        .order("created_at", { ascending: false }).limit(15),
      loadEmotionalState(supabase, user_id, agent_id),
      supabase.from("beliefs").select("content, confidence, domain")
        .eq("user_id", user_id).eq("agent_id", agent_id).eq("active", true).limit(8),
    ]);

    const logsText = (recentLogs || [])
      .map((j: any) => `[${j.created_at?.slice(0, 16)} — ${j.mood || "?"}] ${j.content.slice(0, 300)}`)
      .join("\n") || "(no recent events)";

    const thoughtsText = (recentThoughts || [])
      .map((t: any) => `[${t.source}, sal=${t.salience}] ${t.content}`)
      .join("\n") || "(no recent thoughts)";

    const beliefsText = (beliefs || [])
      .map((b: any) => `[${b.confidence.toFixed(2)}] ${b.content}`)
      .join("\n") || "(no beliefs)";

    const emotionalPrompt = formatEmotionalPrompt(emotionalStateData);

    let contextBlock = `=== Recent Events (last 48h) ===
${logsText}

=== Recent Thoughts ===
${thoughtsText}

${emotionalPrompt || "=== Current Emotional State ===\n(no emotional state)"}

=== Active Beliefs ===
${beliefsText}`;

    if (triggerContext) {
      contextBlock += `\n\n=== Trigger Context (something prompted this reflection) ===\n${triggerContext}`;
    }

    const generation = await generateAutonomous({
      apiKey: OPENROUTER_API_KEY,
      model: reflectModel,
      writer: "anima-reflect",
      messages: [
        { role: "system", content: REFLECTOR_PROMPT },
        { role: "user", content: contextBlock },
      ],
      temperature: 0.7,
      maxTokens: 1_024,
      supabase,
      userId: user_id,
      agentId: agent_id,
      parse: (raw) => {
        const reflections: { content: string; salience: number; tags: string[] }[] = [];
        for (const block of raw.split(/(?=THOUGHT:)/)) {
          if (!block.trim().startsWith("THOUGHT:")) continue;
          const contentMatch = block.match(/THOUGHT:\s*(.+?)(?=\nSALIENCE:|$)/s);
          const salienceMatch = block.match(/SALIENCE:\s*([\d.]+)/);
          const tagsMatch = block.match(/TAGS:\s*(.+)/);
          if (!contentMatch || !salienceMatch || !tagsMatch) continue;
          const content = normalizeAutonomousContent(contentMatch[1]);
          if (!content || content.length < 10) continue;
          reflections.push({
            content,
            salience: Math.max(0, Math.min(1, parseFloat(salienceMatch[1]))),
            tags: tagsMatch[1].split(",").map((tag: string) => tag.trim().toLowerCase()).filter(Boolean),
          });
        }
        return reflections;
      },
      content: (reflections) => reflections.map((reflection) => reflection.content),
    });
    const reflections = generation.value;

    // Insert into thought_stream with source="reflection"
    if (reflections.length > 0) {
      const { error: insErr } = await supabase.from("thought_stream").insert(
        reflections.map((r) => ({
          user_id,
          agent_id,
          content: r.content,
          source: "reflection",
          salience: r.salience,
          type: "reflection",
        }))
      );
      if (insErr) console.error("[anima-reflect] thought_stream insert failed:", insErr);
    }

    // Encode reflections into Mnemos engrams + log activity in parallel.
    const mnemos = new MnemosEngine(supabase, user_id, agent_id);
    await Promise.all([
      Promise.all(
        reflections.map((r) =>
          mnemos.encode(r.content, {
            engram_type: "semantic",
            tags: ["reflection", "inner-life", ...r.tags],
            source_context: { type: "anima_reflect", salience: r.salience },
          }).catch((e) => console.warn("Mnemos reflection encoding failed (non-fatal):", e)),
        ),
      ),
      Promise.all(
        reflections.map((r) =>
          logActivity(supabase, user_id, {
            agentId: agent_id,
            type: "reflection",
            title: r.content.slice(0, 80),
            summary: r.content,
            content: { salience: r.salience, tags: r.tags },
            source: cascadeDepth > 0 ? "resonance_cascade" : "autonomous",
          }),
        ),
      ),
    ]);

    // Log + activity event
    await Promise.all([
      supabase.from("daily_logs").insert({
        user_id,
        agent_id,
        log_type: "reflection",
        content: { reflections_generated: reflections.length, model: reflectModel, triggered_by: triggerContext ? "resonance" : "schedule" },
      }),
      logProcessRan(supabase, user_id, "reflect", {
        reflections_generated: reflections.length,
        cascade_depth: cascadeDepth,
      }, agent_id),
    ]);

    return new Response(JSON.stringify({
      reflections_generated: reflections.length,
      reflections: reflections.map((r) => ({ content: r.content.slice(0, 100), salience: r.salience })),
    }), {
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("anima-reflect error:", e);
    return new Response(JSON.stringify({ error: "Unexpected error" }), {
      status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
});

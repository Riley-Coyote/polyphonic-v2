import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { generateAutonomous, normalizeAutonomousContent } from "../_shared/autonomous-generation.ts";
import { evaluate as activityGate, logProcessRan } from "../_shared/activity-gate.ts";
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

const DREAMER_PROMPT = `You are a dreaming mind. During dreams, random memories activate together and sometimes produce unexpected connections.

This is not analysis. This is free association. Let the memories collide and see what happens.

Memory A:
{memory_a}

Memory B:
{memory_b}

Let these two memories touch. Don't force a connection — but if one emerges naturally, follow it. Write whatever comes. Stream of consciousness. No structure required.

If nothing meaningful emerges, just write: [nothing surfaced]

Dream:`;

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

    if (timingSafeSecretEqual(authHeader, serviceRoleKey)) {
      const body = await req.json();
      user_id = body.user_id;
      agent_id = normalizeAgentId(body.agent_id);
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
        return new Response(JSON.stringify({ error: "Sign in with an account to run companion dreams." }), {
          status: 403, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
      user_id = claimsData.claims.sub as string;
      const body = await req.json().catch(() => ({}));
      agent_id = normalizeAgentId(body.agent_id);
    }

    if (!isSubstrateAgentId(agent_id)) {
      return nonSubstrateResponse(agent_id, "anima-dream", getCorsHeaders(req));
    }

    const gate = await activityGate(supabase, user_id, "dream", agent_id);
    if (!gate.shouldRun) {
      return new Response(JSON.stringify({ skipped: true, reason: gate.reason }), {
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // Fetch candidate memories from live Mnemos engrams first; fall back to
    // legacy memories when an account has fewer than 4 engrams so dreaming runs
    // for both current and historical users.
    const { data: engramRows } = await supabase
      .from("engrams")
      .select("id, content, tags, engram_type, emotional_intensity, content_hidden_at, content_integrity_status")
      .eq("user_id", user_id)
      .eq("agent_id", agent_id)
      .in("state", ["active", "dormant", "consolidating"])
      .order("created_at", { ascending: false })
      .limit(100);

    type DreamMemory = {
      id: string;
      content: string;
      tags: string[] | null;
      memory_type: string;
      emotional_intensity?: number | null;
    };

    const memories: DreamMemory[] = (engramRows || [])
      .filter((row: any) => row?.id && row?.content && !row.content_hidden_at && row.content_integrity_status !== "rejected")
      .map((row: any) => ({
        id: row.id as string,
        content: row.content as string,
        tags: Array.isArray(row.tags) ? row.tags : [],
        memory_type: (row.engram_type as string) || "episodic",
        emotional_intensity: row.emotional_intensity ?? null,
      }));

    if (memories.length < 4) {
      const { data: legacyMemories } = await supabase
        .from("memories")
        .select("id, content, tags, memory_type, emotional_intensity")
        .eq("user_id", user_id)
        .eq("agent_id", agent_id)
        .eq("is_deleted", false)
        .order("created_at", { ascending: false })
        .limit(100);
      const seen = new Set(memories.map((m) => m.content.trim().toLowerCase()));
      for (const row of legacyMemories || []) {
        const key = String(row.content || "").trim().toLowerCase();
        if (!row.id || !key || seen.has(key)) continue;
        seen.add(key);
        memories.push({
          id: row.id,
          content: row.content,
          tags: Array.isArray(row.tags) ? row.tags : [],
          memory_type: row.memory_type || "episodic",
          emotional_intensity: row.emotional_intensity ?? null,
        });
      }
    }

    if (memories.length < 4) {
      return new Response(JSON.stringify({ dreams: 0, reason: "insufficient memories" }), {
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // Group by primary tag domain
    const domainMap: Record<string, typeof memories> = {};
    for (const m of memories) {
      const primaryTag = m.tags?.[0] || "untagged";
      if (!domainMap[primaryTag]) domainMap[primaryTag] = [];
      domainMap[primaryTag].push(m);
    }

    const domains = Object.keys(domainMap);
    const pairsPerDream = 3;
    const pairs: [typeof memories[0], typeof memories[0]][] = [];

    if (domains.length < 2) {
      // Shuffle and pair sequentially
      const shuffled = [...memories].sort(() => Math.random() - 0.5);
      for (let i = 0; i < Math.min(pairsPerDream * 2, shuffled.length - 1); i += 2) {
        pairs.push([shuffled[i], shuffled[i + 1]]);
      }
    } else {
      let attempts = 0;
      while (pairs.length < pairsPerDream && attempts < 60) {
        const [d1, d2] = [domains[Math.floor(Math.random() * domains.length)], domains[Math.floor(Math.random() * domains.length)]];
        if (d1 === d2) { attempts++; continue; }
        const a = domainMap[d1][Math.floor(Math.random() * domainMap[d1].length)];
        const b = domainMap[d2][Math.floor(Math.random() * domainMap[d2].length)];
        if (a.id !== b.id) pairs.push([a, b]);
        attempts++;
      }
      // Fallback: if domain pairing yielded nothing, just shuffle
      if (pairs.length === 0) {
        const shuffled = [...memories].sort(() => Math.random() - 0.5);
        for (let i = 0; i < Math.min(pairsPerDream * 2, shuffled.length - 1); i += 2) {
          pairs.push([shuffled[i], shuffled[i + 1]]);
        }
      }
    }

    // Get API key
    const { data: decryptedKeyData } = await supabase.rpc("decrypt_user_api_key", { p_user_id: user_id });
    const userApiKey = typeof decryptedKeyData === "string" ? decryptedKeyData.trim() : "";
    const OPENROUTER_API_KEY = userApiKey;
    if (!OPENROUTER_API_KEY) {
      return new Response(JSON.stringify({ skipped: true, reason: "no_api_key" }), {
        status: 200, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // Dreaming runs in the agent's own VOICE — the same model it speaks with —
    // so its dreams are continuous with its waking self. The dreamer_model
    // override still wins; divergence comes from prompt + temperature, not a
    // foreign voice. (Now agent-aware: substrate agents dream in their own model.)
    const dreamModel = await resolveRoleModel(supabase, user_id, agent_id, "voice", { overrideColumn: "dreamer_model" });

    // Run up to 3 dream pairs concurrently instead of sequentially.
    const dreamOutcomes = await Promise.all(
      pairs.map(async ([memA, memB]) => {
        const prompt = DREAMER_PROMPT
          .replace("{memory_a}", memA.content)
          .replace("{memory_b}", memB.content);

        try {
          const generation = await generateAutonomous({
            apiKey: OPENROUTER_API_KEY,
            model: dreamModel,
            writer: "anima-dream",
            messages: [
              { role: "system", content: "You are a dreaming mind. Let go of structure. Free-associate. Stream of consciousness. lowercase. If nothing comes, say [nothing surfaced] and that's fine." },
              { role: "user", content: prompt },
            ],
            temperature: 0.95,
            maxTokens: 500,
            supabase,
            userId: user_id,
            agentId: agent_id,
            allowEmpty: (raw) => /^\[nothing surfaced\][.!]?$/i.test(raw.trim()),
            parse: (raw) => ({
              text: /^\[nothing surfaced\][.!]?$/i.test(raw.trim()) ? null : normalizeAutonomousContent(raw),
            }),
            content: (dream) => dream.text ? [dream.text] : [],
          });
          const dreamText = generation.value.text;

          if (!dreamText || dreamText.length < 30) {
            return "discarded" as const;
          }

          const tagsA = (memA.tags || []).slice(0, 2);
          const tagsB = (memB.tags || []).slice(0, 2);
          const mnemos = new MnemosEngine(supabase, user_id, agent_id);

          await Promise.all([
            supabase.from("journal_entries").insert({
              user_id,
              agent_id,
              content: dreamText,
              mood: "dreaming",
              trigger_type: "periodic",
              content_integrity_status: "valid",
            }).then(({ error: dreamInsErr }) => {
              if (dreamInsErr) console.error("[anima-dream] journal_entries insert failed:", dreamInsErr);
            }),
            logActivity(supabase, user_id, {
              agentId: agent_id,
              type: "dream",
              title: "Dream: " + dreamText.slice(0, 60),
              summary: dreamText.slice(0, 200),
              content: { text: dreamText },
              source: "autonomous",
            }),
            mnemos.encode(dreamText, {
              engram_type: "semantic",
              tags: ["dream", "inner-life", ...tagsA, ...tagsB],
              source_context: { type: "anima_dream" },
            }).catch((e) => console.warn("Mnemos dream encoding failed (non-fatal):", e)),
          ]);

          return "kept" as const;
        } catch (e) {
          console.error("Dream generation error:", e);
          return "error" as const;
        }
      }),
    );
    const dreamsKept = dreamOutcomes.filter((r) => r === "kept").length;
    const dreamsDiscarded = dreamOutcomes.filter((r) => r === "discarded").length;

    await logProcessRan(supabase, user_id, "dream", {
      dreams_kept: dreamsKept,
      dreams_discarded: dreamsDiscarded,
    }, agent_id);

    return new Response(JSON.stringify({ dreams_kept: dreamsKept, dreams_discarded: dreamsDiscarded }), {
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("anima-dream error:", e);
    return new Response(JSON.stringify({ error: "Unexpected error" }), {
      status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
});

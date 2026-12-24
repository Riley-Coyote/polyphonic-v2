// Mints a WebRTC conversation token for an ElevenLabs Conversational Agent.
// POST { agentId?: string }
import { createClient } from "npm:@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { checkAndIncrement } from "../_shared/dailyQuota.ts";
import { QuotaExceededError } from "../_shared/errors.ts";

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  const corsHeaders = getCorsHeaders(req);

  try {
    const apiKey = Deno.env.get("ELEVENLABS_API_KEY");
    if (!apiKey) {
      return new Response(JSON.stringify({ error: "ELEVENLABS_API_KEY not configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (userData.user.is_anonymous) {
      return new Response(JSON.stringify({ error: "Sign in with an account to use voice features." }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userId = userData.user.id;

    const body = await req.json().catch(() => ({}));
    const requestedAgentId: string | null = typeof body.agentId === "string" && body.agentId.trim()
      ? body.agentId.trim()
      : null;

    // The voice agent is always resolved server-side from app config unless
    // custom user agent IDs are explicitly permitted on the platform key.
    const allowCustomAgentId = (Deno.env.get("ALLOW_CUSTOM_ELEVENLABS_AGENT_ID") ?? "").toLowerCase() === "true";
    let userAgentId: string | null = null;
    if (allowCustomAgentId) {
      const { data: us } = await supabase
        .from("user_settings")
        .select("elevenlabs_agent_id")
        .eq("user_id", userId)
        .maybeSingle();
      userAgentId = typeof us?.elevenlabs_agent_id === "string" && us.elevenlabs_agent_id.trim()
        ? us.elevenlabs_agent_id.trim()
        : null;
    }
    const { data: cfg } = await supabase.rpc("get_app_config", {
      config_key: "elevenlabs_default_agent_id",
    });
    const defaultAgentId = typeof cfg === "string" && cfg.trim() ? cfg.trim() : null;
    const allowed = [userAgentId, defaultAgentId].filter((v): v is string => !!v);
    const agentId: string | null = requestedAgentId && allowed.includes(requestedAgentId)
      ? requestedAgentId
      : allowed[0] ?? null;

    if (!agentId) {
      return new Response(JSON.stringify({
        error: "no_agent_configured",
        message: "No ElevenLabs Agent ID set. Add one in Settings → Voice & security.",
      }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    try {
      await checkAndIncrement(userId, "voice-token", 20, { failClosed: true });
    } catch (quotaErr) {
      if (quotaErr instanceof QuotaExceededError) {
        return new Response(JSON.stringify({ error: "Daily voice session limit reached." }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "Usage quota check temporarily unavailable." }), {
        status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const upstream = await fetch(
      `https://api.elevenlabs.io/v1/convai/conversation/token?agent_id=${encodeURIComponent(agentId)}`,
      { headers: { "xi-api-key": apiKey }, signal: AbortSignal.timeout(15000) },
    );
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      console.error("[voice-conversation-token] upstream error:", upstream.status);
      return new Response(JSON.stringify({ error: "Voice token service temporarily unavailable" }), {
        status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ token: data.token, agentId }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error('edge function error:', err);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

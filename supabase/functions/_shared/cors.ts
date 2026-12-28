/**
 * Shared CORS configuration for all edge functions.
 *
 * Checks the request Origin against an allowlist and returns
 * appropriate headers. Falls back to the first allowed origin
 * if no Origin header is present (e.g., server-to-server calls).
 */

const ALLOWED_ORIGINS = [
  "https://polyphonic.chat",
  "https://www.polyphonic.chat",
  "https://commons.polyphonic.chat",
  "https://mnemos.world",
  "https://www.mnemos.world",
  "https://mnemos.chat",
  "https://polyphonic-v2.lovable.app",
  "https://483efe7e-e882-4d1d-8f74-8b9b0098170f.lovableproject.com",
];

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

// Local dev: any port on localhost / 127.0.0.1 over http. Vite picks 8080,
// 8081, 8082… depending on what's free, so a literal allowlist is brittle.
const LOCAL_DEV_ORIGIN = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/;

// Lovable preview/sandbox domains pinned strictly to this project's ID
// (`483efe7e-e882-4d1d-8f74-8b9b0098170f` / short `483efe7e`) and `polyphonic-v2`.
// Never trust arbitrary `*.lovable.app` tenant origins.
const LOVABLE_PREVIEW_ORIGIN =
  /^https:\/\/(?:(?:id-preview--|preview--)?483efe7e(?:-e882-4d1d-8f74-8b9b0098170f)?|polyphonic-v2)\.lovable(?:project)?\.(?:app|com)$/i;

// Fail closed on localhost origins in deployed Supabase Edge Functions
// (where DENO_DEPLOYMENT_ID is set or SUPABASE_URL points at a non-localhost
// host). Local dev remains enabled when neither is set or when
// ALLOW_LOCALHOST_ORIGINS="true" is explicitly configured.
export function isLocalhostOriginsAllowed(): boolean {
  const explicit = (Deno.env.get("ALLOW_LOCALHOST_ORIGINS") ?? "").trim().toLowerCase();
  if (explicit === "true") return true;
  if (explicit === "false") return false;
  const env = (Deno.env.get("DENO_ENV") ?? Deno.env.get("ENVIRONMENT") ?? "").trim().toLowerCase();
  if (env === "production") return false;
  if ((Deno.env.get("DENO_DEPLOYMENT_ID") ?? "").trim().length > 0) return false;
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").trim();
  if (supabaseUrl) {
    try {
      const host = new URL(supabaseUrl).hostname.toLowerCase();
      if (host !== "localhost" && host !== "127.0.0.1") return false;
    } catch {
      return false;
    }
  }
  return true;
}

export function isAllowedOrigin(origin: string): boolean {
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  if (LOVABLE_PREVIEW_ORIGIN.test(origin)) return true;
  if (isLocalhostOriginsAllowed() && LOCAL_DEV_ORIGIN.test(origin)) return true;
  return false;
}

export function resolveSafeAppOrigin(req?: Request, explicitCandidate?: string | null): string {
  const candidates = [
    explicitCandidate?.trim() || "",
    req?.headers.get("Origin")?.trim() || "",
    Deno.env.get("PUBLIC_APP_URL")?.trim() || "",
    Deno.env.get("SITE_URL")?.trim() || "",
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const normalized = new URL(raw).origin;
      if (isAllowedOrigin(normalized)) return normalized;
    } catch {
      // ignore malformed candidate
    }
  }
  return ALLOWED_ORIGINS[0];
}

export function resolveSafeRedirectPath(rawPath: unknown, fallback = "/settings/agents"): string {
  if (typeof rawPath !== "string") return fallback;
  const trimmed = rawPath.trim().slice(0, 256);
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("\\") ||
    hasControlChars(trimmed)
  ) {
    return fallback;
  }
  try {
    const parsed = new URL(trimmed, ALLOWED_ORIGINS[0]);
    if (parsed.origin !== ALLOWED_ORIGINS[0]) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

const ALLOWED_HEADERS =
  "authorization, x-client-info, apikey, content-type, idempotency-key, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version";

/**
 * Build CORS headers for a given request.
 * If the request Origin is in the allowlist, reflect it back.
 * Otherwise, use the primary production origin.
 */
export function getCorsHeaders(req?: Request): Record<string, string> {
  const origin = req?.headers.get("Origin") || "";
  const allowedOrigin = isAllowedOrigin(origin) ? origin : ALLOWED_ORIGINS[0];

  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers": ALLOWED_HEADERS,
  };
}

/**
 * Handle CORS preflight (OPTIONS) requests.
 * Returns a Response if the request is a preflight, or null if not.
 */
export function handleCorsPreflightIfNeeded(req: Request): Response | null {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }
  return null;
}

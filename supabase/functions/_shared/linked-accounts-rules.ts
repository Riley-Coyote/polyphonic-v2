// Pure rules for linked GitHub and X accounts. No Deno APIs, so the browser
// and the tests can import this file too.

export const LINKED_CONNECTORS = ["github", "x"] as const;
export type LinkedConnector = (typeof LINKED_CONNECTORS)[number];

export function isLinkedConnector(value: unknown): value is LinkedConnector {
  return value === "github" || value === "x";
}

const PROD_RETURN_ORIGINS = [
  /^https:\/\/(?:www\.)?polyphonic\.chat$/i,
  /^https:\/\/(?:www\.)?mnemos\.world$/i,
  /^https:\/\/(?:(?:id-preview--|preview--)?483efe7e(?:-e882-4d1d-8f74-8b9b0098170f)?|polyphonic-v2)\.lovable(?:project)?\.(?:app|com)$/i,
];
const LOCAL_RETURN_ORIGIN = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/;

function isLocalhostReturnAllowed(): boolean {
  const denoEnv = (globalThis as { Deno?: { env?: { get(k: string): string | undefined } } }).Deno?.env;
  if (!denoEnv) return true;
  const explicit = (denoEnv.get("ALLOW_LOCALHOST_ORIGINS") ?? "").trim().toLowerCase();
  if (explicit === "true") return true;
  if (explicit === "false") return false;
  const env = (denoEnv.get("DENO_ENV") ?? denoEnv.get("ENVIRONMENT") ?? "").trim().toLowerCase();
  if (env === "production") return false;
  if ((denoEnv.get("DENO_DEPLOYMENT_ID") ?? "").trim().length > 0) return false;
  const supabaseUrl = (denoEnv.get("SUPABASE_URL") ?? "").trim();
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

/** The consent flow may only return to one of the app's own addresses. */
export function linkedAccountReturnUrl(
  origin: unknown,
  connector: LinkedConnector,
  state?: string,
): string | null {
  if (typeof origin !== "string") return null;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return null;
  }
  if (parsed.username || parsed.password) return null;
  if (parsed.origin !== origin.replace(/\/$/, "")) return null;
  const allowed = PROD_RETURN_ORIGINS.some((pattern) => pattern.test(parsed.origin))
    || (isLocalhostReturnAllowed() && LOCAL_RETURN_ORIGIN.test(parsed.origin));
  if (!allowed) return null;
  const base = `${parsed.origin}/oauth/${connector}/return`;
  if (typeof state === "string" && state.length > 0) {
    return `${base}?state=${encodeURIComponent(state)}`;
  }
  return base;
}

/** X allows 280 characters and counts every link as 23. */
export const X_POST_LIMIT = 280;
const X_LINK_LENGTH = 23;

/**
 * The text sent to X for a Commons post: the title (if any) and the body,
 * shortened with an ellipsis so the link back to the post always fits.
 */
export function buildXShareText(input: { title?: string; body: string; url: string }): string {
  const title = (input.title ?? "").trim();
  const body = input.body.replace(/\s+\n/g, "\n").trim();
  const words = title ? `${title}\n\n${body}` : body;
  const room = X_POST_LIMIT - X_LINK_LENGTH - 2; // two line breaks before the link
  const chars = Array.from(words);
  const text = chars.length > room ? `${chars.slice(0, room - 1).join("").trimEnd()}…` : words;
  return `${text}\n\n${input.url}`;
}

/** Length as X counts it: every link is 23 characters whatever its real length. */
export function xPostLength(text: string): number {
  const withoutLinks = text.replace(/https?:\/\/\S+/g, "x".repeat(X_LINK_LENGTH));
  return Array.from(withoutLinks).length;
}

export interface LinkedRepo {
  id: string;
  name: string;
  fullName: string;
  description: string;
  url: string;
  homepage?: string;
  language?: string;
  stars: number;
  topics: string[];
  updatedAt: string;
}

/** Keep only the fields the picker shows; drop forks, archives and anything not public. */
export function projectGithubRepos(raw: unknown): LinkedRepo[] {
  if (!Array.isArray(raw)) return [];
  const out: LinkedRepo[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const r = entry as Record<string, unknown>;
    if (r.private === true || r.fork === true || r.archived === true) continue;
    const url = typeof r.html_url === "string" ? r.html_url : "";
    if (!/^https:\/\/github\.com\//.test(url) || typeof r.name !== "string") continue;
    const homepage = typeof r.homepage === "string" && /^https?:\/\//.test(r.homepage) ? r.homepage : undefined;
    out.push({
      id: String(r.id ?? url),
      name: r.name,
      fullName: typeof r.full_name === "string" ? r.full_name : r.name,
      description: typeof r.description === "string" ? r.description.slice(0, 400) : "",
      url,
      homepage,
      language: typeof r.language === "string" ? r.language : undefined,
      stars: typeof r.stargazers_count === "number" ? r.stargazers_count : 0,
      topics: Array.isArray(r.topics) ? r.topics.filter((t): t is string => typeof t === "string").slice(0, 6) : [],
      updatedAt: typeof r.updated_at === "string" ? r.updated_at : "",
    });
  }
  return out;
}

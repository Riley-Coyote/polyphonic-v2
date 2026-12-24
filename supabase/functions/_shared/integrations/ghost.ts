/**
 * Ghost Admin API Draft-Only Publishing Integration (Team G).
 *
 * Security invariants:
 * - Ghost Admin API key (`<id>:<hex_secret>`) lives exclusively in Wave 0
 *   `private.external_credentials` (never in `publishing_destinations.config`).
 * - Site URL validated strictly via `isSafePublicUrl()` (blocks `localhost`,
 *   `169.254.169.254`, `file://`, private IPs, and embedded credentials).
 * - Mints a real HS256 JWT (short-lived 5-minute TTL, `aud: "/admin/"`) via Web Crypto.
 * - **STRICTLY enforces `status: "draft"`** on every post creation payload —
 *   never publishes live even if a caller passes `status: "published"`.
 */

import { base64UrlEncode } from "../external-vault/cipher.ts";
import { markdownToSemanticHtml, sanitizeFallbackHtml } from "./substack.ts";
import { assertSafePublicUrl, isStrictPublicHttpUrl } from "./url-safety.ts";

export interface GhostDraftInput {
  title: string;
  markdown?: string;
  html?: string;
  excerpt?: string | null;
  tags?: string[];
  slug?: string | null;
  featureImage?: string | null;
  /** Ignored — Ghost integration strictly enforces `status: "draft"`. */
  status?: unknown;
}

export interface GhostDraftApiPayload {
  posts: Array<{
    title: string;
    html: string;
    status: "draft";
    custom_excerpt?: string;
    tags?: Array<{ name: string }>;
    slug?: string;
    feature_image?: string;
  }>;
}

export function validateGhostSiteUrl(
  rawUrl: unknown,
): { ok: true; siteUrl: string } | { ok: false; error: string } {
  if (typeof rawUrl !== "string") {
    return { ok: false, error: "Ghost site URL is required" };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) {
    return { ok: false, error: "Ghost site URL is empty or too long" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Ghost site URL must be a valid URL" };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: "Ghost site URL must not include credentials" };
  }
  if (!isStrictPublicHttpUrl(parsed.toString())) {
    return {
      ok: false,
      error: "Ghost site URL must be a public http(s) address (private, loopback, single-label, and metadata addresses are blocked)",
    };
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  return { ok: true, siteUrl: `${parsed.origin}${cleanPath}` };
}

export function parseGhostAdminApiKey(
  rawKey: unknown,
): { id: string; secretBytes: Uint8Array<ArrayBuffer> } | null {
  if (typeof rawKey !== "string") return null;
  const trimmed = rawKey.trim();
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx <= 0 || colonIdx !== trimmed.lastIndexOf(":")) return null;

  const id = trimmed.slice(0, colonIdx);
  const hexSecret = trimmed.slice(colonIdx + 1);
  if (!/^[a-f0-9]{16,64}$/i.test(id)) return null;
  if (!/^[a-f0-9]{32,128}$/i.test(hexSecret) || hexSecret.length % 2 !== 0) return null;

  const bytes = new Uint8Array(new ArrayBuffer(hexSecret.length / 2));
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hexSecret.slice(i * 2, i * 2 + 2), 16);
  }
  return { id, secretBytes: bytes };
}

/**
 * Mints a Ghost Admin API HS256 JWT (`kid: id`, `aud: "/admin/"`, 5-minute TTL).
 */
export async function mintGhostAdminJwt(
  adminApiKey: string,
  nowSeconds?: number,
): Promise<string> {
  const parsed = parseGhostAdminApiKey(adminApiKey);
  if (!parsed) {
    throw new Error("Invalid Ghost Admin API key format (expected <hex_id>:<hex_secret>).");
  }

  const now = Math.floor(nowSeconds ?? Date.now() / 1000);
  const header = { alg: "HS256", typ: "JWT", kid: parsed.id };
  const payload = { iat: now, exp: now + 300, aud: "/admin/" };

  const enc = new TextEncoder();
  const signingInput = `${base64UrlEncode(enc.encode(JSON.stringify(header)))}.${base64UrlEncode(enc.encode(JSON.stringify(payload)))}`;

  const hmacKey = await crypto.subtle.importKey(
    "raw",
    parsed.secretBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", hmacKey, enc.encode(signingInput));
  return `${signingInput}.${base64UrlEncode(new Uint8Array(sig))}`;
}

/**
 * Constructs a Ghost Admin API post payload while STRICTLY enforcing `status: "draft"`.
 */
export function buildGhostDraftPayload(input: GhostDraftInput): GhostDraftApiPayload {
  const title = input.title.trim().slice(0, 255);
  if (!title) {
    throw new Error("Ghost draft title is required.");
  }

  // Prefer compiling fresh XSS-safe HTML from `markdown` whenever present so
  // user edits to `markdown` in ExternalDraftCard always take effect.
  const html = input.markdown?.trim()
    ? markdownToSemanticHtml(input.markdown)
    : input.html?.trim()
      ? sanitizeFallbackHtml(input.html.trim())
      : "";

  const post: GhostDraftApiPayload["posts"][number] = {
    title,
    html: html || "<p></p>",
    // Non-negotiable invariant: Ghost integration ONLY creates drafts.
    status: "draft",
  };

  if (input.excerpt && input.excerpt.trim()) {
    post.custom_excerpt = input.excerpt.trim().slice(0, 300);
  }
  if (Array.isArray(input.tags) && input.tags.length > 0) {
    const cleanTags = input.tags
      .map((t) => String(t).trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 12);
    if (cleanTags.length > 0) {
      post.tags = cleanTags.map((name) => ({ name }));
    }
  }
  if (input.slug && input.slug.trim()) {
    const cleanSlug = input.slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 120);
    if (cleanSlug) {
      post.slug = cleanSlug;
    }
  }
  if (input.featureImage && isStrictPublicHttpUrl(input.featureImage)) {
    post.feature_image = input.featureImage;
  }

  return { posts: [post] };
}

export async function createGhostDraft(opts: {
  siteUrl: string;
  adminApiKey: string;
  post: GhostDraftInput;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: true;
  postId: string | null;
  slug: string | null;
  editorUrl: string | null;
  status: "draft";
} | {
  ok: false;
  error: string;
}> {
  const siteCheck = validateGhostSiteUrl(opts.siteUrl);
  if ('error' in siteCheck) {
    return { ok: false, error: siteCheck.error };
  }

  let jwt: string;
  let bodyPayload: GhostDraftApiPayload;
  try {
    jwt = await mintGhostAdminJwt(opts.adminApiKey);
    bodyPayload = buildGhostDraftPayload(opts.post);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Invalid Ghost draft configuration" };
  }

  const fetchFn = opts.fetchImpl ?? fetch;
  const endpoint = `${siteCheck.siteUrl}/ghost/api/admin/posts/?source=html`;
  try {
    await assertSafePublicUrl(endpoint, { skipDns: Boolean(opts.fetchImpl) });
  } catch (dnsErr) {
    return {
      ok: false,
      error: dnsErr instanceof Error ? dnsErr.message : "Ghost site resolves to a blocked address",
    };
  }
  let response: Response;
  try {
    response = await fetchFn(endpoint, {
      method: "POST",
      redirect: "manual",
      headers: {
        Authorization: `Ghost ${jwt}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "Accept-Version": "v5.0",
      },
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not reach Ghost Admin API",
    };
  }

  const parsed = (await response.json().catch(() => null)) as {
    posts?: Array<{ id?: string; slug?: string; url?: string; status?: string }>;
    errors?: Array<{ message?: string; context?: string }>;
  } | null;

  if (!response.ok) {
    const msg = parsed?.errors?.[0]?.message || `Ghost Admin API returned HTTP ${response.status}`;
    return { ok: false, error: msg };
  }

  const created = parsed?.posts?.[0];
  const postId = typeof created?.id === "string" ? created.id : null;
  const slug = typeof created?.slug === "string" ? created.slug : null;
  const editorUrl = postId ? `${siteCheck.siteUrl}/ghost/#/editor/post/${encodeURIComponent(postId)}` : null;

  return {
    ok: true,
    postId,
    slug,
    editorUrl,
    status: "draft",
  };
}

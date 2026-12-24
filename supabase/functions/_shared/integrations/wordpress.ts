/**
 * WordPress REST API (Draft-Only) & GitHub-Backed Markdown Blog Draft Builder (Team G).
 *
 * Security invariants:
 * - WordPress site URLs are strictly validated via `isSafePublicUrl()` (blocks
 *   `localhost`, `169.254.169.254`, `file://`, private IPs, and embedded credentials).
 * - WordPress posts ALWAYS enforce `status: "draft"` (never live publish).
 * - GitHub Markdown blog payloads generate properly escaped YAML frontmatter
 *   with `draft: true`, clean filename/slug, and optional Draft PR creation.
 */

import { markdownToSemanticHtml, sanitizeFallbackHtml, slugifyFilename } from "./substack.ts";
import { assertSafePublicUrl, isStrictPublicHttpUrl } from "./url-safety.ts";

export interface WordPressDraftInput {
  title: string;
  markdown?: string;
  html?: string;
  excerpt?: string | null;
  slug?: string | null;
  /** Ignored — WordPress integration strictly enforces `status: "draft"`. */
  status?: unknown;
}

export interface WordPressDraftApiPayload {
  title: string;
  content: string;
  status: "draft";
  excerpt?: string;
  slug?: string;
}

export function validateWordPressSiteUrl(
  rawUrl: unknown,
): { ok: true; siteUrl: string } | { ok: false; error: string } {
  if (typeof rawUrl !== "string") {
    return { ok: false, error: "WordPress site URL is required" };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) {
    return { ok: false, error: "WordPress site URL is empty or too long" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "WordPress site URL must be a valid URL" };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: "WordPress site URL must not include credentials" };
  }
  if (!isStrictPublicHttpUrl(parsed.toString())) {
    return {
      ok: false,
      error: "WordPress site URL must be a public http(s) address (private, loopback, single-label, and metadata addresses are blocked)",
    };
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  return { ok: true, siteUrl: `${parsed.origin}${cleanPath}` };
}

export function buildWordPressDraftPayload(input: WordPressDraftInput): WordPressDraftApiPayload {
  const title = input.title.trim().slice(0, 240);
  if (!title) {
    throw new Error("WordPress draft title is required.");
  }

  // Prefer compiling fresh XSS-safe HTML from `markdown` whenever present so
  // user edits to `markdown` in ExternalDraftCard always take effect.
  const content = input.markdown?.trim()
    ? markdownToSemanticHtml(input.markdown)
    : input.html?.trim()
      ? sanitizeFallbackHtml(input.html.trim())
      : "";

  const payload: WordPressDraftApiPayload = {
    title,
    content: content || "<p></p>",
    // Non-negotiable invariant: strictly draft-only!
    status: "draft",
  };
  if (input.excerpt && input.excerpt.trim()) {
    payload.excerpt = input.excerpt.trim().slice(0, 400);
  }
  if (input.slug && input.slug.trim()) {
    payload.slug = slugifyFilename(input.slug);
  }
  return payload;
}

export async function createWordPressDraft(opts: {
  siteUrl: string;
  username: string;
  appPassword: string;
  post: WordPressDraftInput;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: true;
  postId: number | string | null;
  link: string | null;
  editorUrl: string | null;
  status: "draft";
} | {
  ok: false;
  error: string;
}> {
  const siteCheck = validateWordPressSiteUrl(opts.siteUrl);
  if ('error' in siteCheck) {
    return { ok: false, error: siteCheck.error };
  }
  const username = opts.username.trim();
  const appPassword = opts.appPassword.trim();
  if (!username || !appPassword) {
    return { ok: false, error: "WordPress username and Application Password are required." };
  }

  let payload: WordPressDraftApiPayload;
  try {
    payload = buildWordPressDraftPayload(opts.post);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Invalid WordPress draft" };
  }

  const fetchFn = opts.fetchImpl ?? fetch;
  const endpoint = `${siteCheck.siteUrl}/wp-json/wp/v2/posts`;
  try {
    await assertSafePublicUrl(endpoint, { skipDns: Boolean(opts.fetchImpl) });
  } catch (dnsErr) {
    return {
      ok: false,
      error: dnsErr instanceof Error ? dnsErr.message : "WordPress site resolves to a blocked address",
    };
  }
  let response: Response;
  try {
    response = await fetchFn(endpoint, {
      method: "POST",
      redirect: "manual",
      headers: {
        Authorization: `Basic ${utf8ToBase64(`${username}:${appPassword}`)}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not reach WordPress REST API",
    };
  }

  const data = (await response.json().catch(() => null)) as {
    id?: number | string;
    link?: string;
    message?: string;
    code?: string;
  } | null;

  if (!response.ok) {
    return {
      ok: false,
      error: data?.message || `WordPress REST API returned HTTP ${response.status}`,
    };
  }

  const postId = data?.id ?? null;
  const editorUrl = postId !== null
    ? `${siteCheck.siteUrl}/wp-admin/post.php?post=${encodeURIComponent(String(postId))}&action=edit`
    : null;

  return {
    ok: true,
    postId,
    link: typeof data?.link === "string" && isStrictPublicHttpUrl(data.link) ? data.link : null,
    editorUrl,
    status: "draft",
  };
}

/* ──────────────── GitHub-Backed Markdown Blog Draft / Export ──────────────── */

export interface GithubBlogDraftInput {
  title: string;
  bodyMarkdown: string;
  excerpt?: string | null;
  tags?: string[];
  slug?: string | null;
  date?: string | null;
  author?: string | null;
  contentDir?: string | null;
}

export interface GithubBlogDraftBundle {
  slug: string;
  filename: string;
  filePath: string;
  branchName: string;
  prTitle: string;
  prBody: string;
  markdown: string;
  draft: true;
}

function escapeYamlScalar(value: string): string {
  return JSON.stringify(value.replace(/\r?\n/g, " ").trim());
}

function sanitizeContentDir(dir: string | null | undefined): string {
  const raw = (dir ?? "content/posts").trim().replace(/^\/+|\/+$/g, "");
  if (!raw || raw.includes("..") || raw.includes("\\") || !/^[a-zA-Z0-9._/-]{1,120}$/.test(raw)) {
    return "content/posts";
  }
  return raw;
}

export function buildGithubBlogMarkdown(input: GithubBlogDraftInput): GithubBlogDraftBundle {
  const title = input.title.trim().slice(0, 240) || "Untitled Post";
  const slug = slugifyFilename(input.slug?.trim() || title);
  const rawDate = input.date && /^\d{4}-\d{2}-\d{2}/.test(input.date.trim())
    ? input.date.trim().slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const contentDir = sanitizeContentDir(input.contentDir);
  const filename = `${rawDate}-${slug}.md`;
  const filePath = `${contentDir}/${filename}`;

  const cleanTags = Array.isArray(input.tags)
    ? input.tags.map((t) => String(t).trim().slice(0, 60)).filter(Boolean).slice(0, 12)
    : [];

  const frontmatterLines = [
    "---",
    `title: ${escapeYamlScalar(title)}`,
    `slug: ${escapeYamlScalar(slug)}`,
    `date: ${escapeYamlScalar(rawDate)}`,
    "draft: true",
  ];
  if (input.excerpt && input.excerpt.trim()) {
    frontmatterLines.push(`description: ${escapeYamlScalar(input.excerpt.trim().slice(0, 320))}`);
  }
  if (input.author && input.author.trim()) {
    frontmatterLines.push(`author: ${escapeYamlScalar(input.author.trim().slice(0, 120))}`);
  }
  if (cleanTags.length > 0) {
    frontmatterLines.push(`tags: [${cleanTags.map((t) => escapeYamlScalar(t)).join(", ")}]`);
  }
  frontmatterLines.push("---");

  const body = input.bodyMarkdown.replace(/\r\n/g, "\n").trim();
  const markdown = `${frontmatterLines.join("\n")}\n\n${body}\n`;

  return {
    slug,
    filename,
    filePath,
    branchName: `draft/${rawDate}-${slug}`.slice(0, 80),
    prTitle: `Draft: ${title}`,
    prBody: [
      `Draft blog post prepared in Polyphonic (\`draft: true\`).`,
      "",
      `- **File:** \`${filePath}\``,
      cleanTags.length > 0 ? `- **Tags:** ${cleanTags.join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    markdown,
    draft: true,
  };
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/**
 * Commits a Markdown blog post to a new branch and opens a **Draft Pull Request**
 * (`draft: true`) in the steward's GitHub blog repository.
 */
export async function createGithubBlogDraftPr(opts: {
  accessToken: string;
  owner: string;
  repo: string;
  baseBranch?: string;
  bundle: GithubBlogDraftBundle;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: true;
  prNumber: number | null;
  prUrl: string | null;
  branch: string;
  filePath: string;
  draft: true;
} | {
  ok: false;
  error: string;
}> {
  const owner = opts.owner.trim();
  const repo = opts.repo.trim();
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(owner) || !/^[a-zA-Z0-9._-]{1,100}$/.test(repo)) {
    return { ok: false, error: "Invalid GitHub repository owner or name." };
  }

  const fetchFn = opts.fetchImpl ?? fetch;
  const baseBranch = (opts.baseBranch ?? "main").trim() || "main";
  const apiBase = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const headers = {
    Authorization: `Bearer ${opts.accessToken}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Polyphonic-Publishing/1.0",
  };

  try {
    // 1. Resolve base branch HEAD SHA
    const refRes = await fetchFn(`${apiBase}/git/ref/heads/${encodeURIComponent(baseBranch)}`, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(12_000),
    });
    if (!refRes.ok) {
      return { ok: false, error: `Could not read base branch '${baseBranch}' (HTTP ${refRes.status}).` };
    }
    const refJson = (await refRes.json().catch(() => null)) as { object?: { sha?: string } } | null;
    const baseSha = refJson?.object?.sha;
    if (!baseSha) {
      return { ok: false, error: "Could not determine base commit SHA." };
    }

    // 2. Create draft branch
    const uniqueBranch = `${opts.bundle.branchName}-${Date.now().toString(36).slice(-4)}`;
    const createRefRes = await fetchFn(`${apiBase}/git/refs`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ref: `refs/heads/${uniqueBranch}`, sha: baseSha }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!createRefRes.ok) {
      return { ok: false, error: `Could not create draft branch (HTTP ${createRefRes.status}).` };
    }

    // 3. Commit Markdown file onto the draft branch
    const encodedPath = opts.bundle.filePath.split("/").map(encodeURIComponent).join("/");
    const putRes = await fetchFn(`${apiBase}/contents/${encodedPath}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        message: opts.bundle.prTitle,
        content: utf8ToBase64(opts.bundle.markdown),
        branch: uniqueBranch,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!putRes.ok) {
      return { ok: false, error: `Could not commit markdown file (HTTP ${putRes.status}).` };
    }

    // 4. Open Draft Pull Request (`draft: true` always enforced)
    const prRes = await fetchFn(`${apiBase}/pulls`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: opts.bundle.prTitle,
        head: uniqueBranch,
        base: baseBranch,
        body: opts.bundle.prBody,
        draft: true,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!prRes.ok) {
      return { ok: false, error: `Branch committed, but Draft PR creation failed (HTTP ${prRes.status}).` };
    }
    const prJson = (await prRes.json().catch(() => null)) as { number?: number; html_url?: string } | null;

    return {
      ok: true,
      prNumber: typeof prJson?.number === "number" ? prJson.number : null,
      prUrl: typeof prJson?.html_url === "string" ? prJson.html_url : null,
      branch: uniqueBranch,
      filePath: opts.bundle.filePath,
      draft: true,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not reach GitHub API",
    };
  }
}

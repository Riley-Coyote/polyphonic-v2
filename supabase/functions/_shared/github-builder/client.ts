/**
 * Deeper GitHub Presence — Bounded GitHub Builder Client & Draft Executors (Wave 2 — Team H).
 *
 * Security & privacy invariants:
 * 1. Uses a dedicated `github_builder` connection in Wave 0's `external_connections`
 *    + `private.external_credentials` vault, leaving `linked_accounts` (`github`
 *    identity badge) 100% untouched.
 * 2. Caps file reads and PR diffs strictly at 64 KiB (65,536 UTF-8 bytes) via
 *    byte-bounded streaming reads.
 * 3. Every read result returned to models is wrapped inside `<untrusted_external source="github">`
 *    and paired with a 24h rolling taint (`recordUntrustedTaint`).
 * 4. Writes are strictly draft-only (`createExternalDraft`). Draft executors re-verify
 *    ownership and forbid automated `APPROVE` / merge PR reviews.
 * 5. Pure Web APIs (zero Deno-only specifiers) so Vitest tests run directly against
 *    the exact production implementation.
 */

import {
  ExternalVaultCipher,
  ExternalVaultError,
  resolveVaultKeyFromEnv,
} from "../external-vault/cipher.ts";
import type { DraftExecutor } from "../external-vault/drafts.ts";
import {
  ExternalVaultStore,
  type ExternalVaultDatabase,
  type StoredExternalConnection,
} from "../external-vault/store.ts";

export const GITHUB_BUILDER_PROVIDER = "github_builder";
export const GITHUB_API_BASE = "https://api.github.com";
export const GITHUB_MAX_CONTENT_BYTES = 65_536; // 64 KiB hard cap
export const GITHUB_ALLOWED_REVIEW_EVENTS = ["COMMENT", "REQUEST_CHANGES"] as const;

export type GithubReviewEvent = (typeof GITHUB_ALLOWED_REVIEW_EVENTS)[number];
export type GithubScopeTier = "public_repo" | "repo";

export const GITHUB_SCOPE_TIERS: Record<GithubScopeTier, string[]> = {
  public_repo: ["read:user", "public_repo"],
  repo: ["read:user", "repo"],
};

export interface GithubBuilderSecret {
  access_token?: string;
  token?: string;
  token_type?: string | null;
  scope?: string | null;
}

export interface GithubRequestOpts {
  token?: string | null;
  accept?: string;
  method?: "GET" | "POST";
  body?: unknown;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  maxBytes?: number;
}

export interface BoundedTextResult {
  text: string;
  truncated: boolean;
  returnedBytes: number;
  totalBytes: number;
}

export interface GithubShowcaseHydration {
  owner: string;
  repo: string;
  fullName: string;
  name: string;
  description: string;
  url: string;
  homepage: string | null;
  language: string | null;
  stars: number;
  topics: string[];
  updatedAt: string;
  defaultBranch: string;
  latestRelease: {
    tagName: string;
    name: string | null;
    publishedAt: string | null;
    url: string;
  } | null;
  recentMergedPr: {
    number: number;
    title: string;
    mergedAt: string;
    url: string;
  } | null;
  metaLabel: string;
  suggestedNotesMarkdown: string;
}

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9])?$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const REF_RE = /^[A-Za-z0-9._/-]{1,200}$/;

export function normalizeGithubScopeTier(value: unknown): GithubScopeTier {
  return value === "repo" ? "repo" : "public_repo";
}

export function resolveScopesForTier(tier: GithubScopeTier): string[] {
  return [...GITHUB_SCOPE_TIERS[tier]];
}

export function inferScopeTierFromScopes(scopes: readonly string[]): GithubScopeTier {
  const normalized = scopes.map((s) => s.trim().toLowerCase());
  return normalized.includes("repo") ? "repo" : "public_repo";
}

export function assertGithubOwnerRepo(owner: unknown, repo: unknown): { owner: string; repo: string } {
  const cleanOwner = typeof owner === "string" ? owner.trim() : "";
  const cleanRepo = typeof repo === "string" ? repo.trim().replace(/\.git$/i, "") : "";
  if (
    !cleanOwner ||
    !cleanRepo ||
    cleanRepo === "." ||
    cleanRepo === ".." ||
    cleanOwner.includes("..") ||
    cleanRepo.includes("..") ||
    !OWNER_RE.test(cleanOwner) ||
    !REPO_RE.test(cleanRepo)
  ) {
    throw new Error("Invalid GitHub repository owner or name.");
  }
  return { owner: cleanOwner, repo: cleanRepo };
}

export function parseGithubRepoInput(input: {
  owner?: unknown;
  repo?: unknown;
  repoUrl?: unknown;
  fullName?: unknown;
}): { owner: string; repo: string } {
  if (typeof input.owner === "string" && typeof input.repo === "string" && input.owner.trim() && input.repo.trim()) {
    return assertGithubOwnerRepo(input.owner, input.repo);
  }
  const combined = typeof input.fullName === "string" && input.fullName.trim()
    ? input.fullName.trim()
    : typeof input.repoUrl === "string" && input.repoUrl.trim()
      ? input.repoUrl.trim()
      : "";
  if (!combined) {
    throw new Error("Specify owner and repo (or a https://github.com/owner/repo URL).");
  }
  if (/^https?:\/\//i.test(combined)) {
    let parsed: URL;
    try {
      parsed = new URL(combined);
    } catch {
      throw new Error("Invalid GitHub repository URL.");
    }
    if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== "github.com") {
      throw new Error("Repository URL must point to https://github.com/owner/repo.");
    }
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length < 2) {
      throw new Error("Repository URL must include owner and repo name.");
    }
    return assertGithubOwnerRepo(parts[0], parts[1]);
  }
  const parts = combined.split("/").filter(Boolean);
  if (parts.length !== 2) {
    throw new Error("Repository must be formatted as owner/repo.");
  }
  return assertGithubOwnerRepo(parts[0], parts[1]);
}

export function assertGithubRef(ref: unknown): string | undefined {
  if (ref === undefined || ref === null || ref === "") return undefined;
  if (typeof ref !== "string") throw new Error("Invalid git ref.");
  const clean = ref.trim();
  if (!clean || clean.includes("..") || clean.startsWith("/") || !REF_RE.test(clean)) {
    throw new Error("Invalid git ref.");
  }
  return clean;
}

export function assertGithubFilePath(path: unknown): string {
  if (typeof path !== "string") throw new Error("File path is required.");
  const clean = path.trim().replace(/^\/+/, "");
  if (
    !clean ||
    clean.length > 500 ||
    clean.includes("\u0000") ||
    clean.includes("\\") ||
    clean.split("/").some((seg) => !seg || seg === "." || seg === "..")
  ) {
    throw new Error("Invalid repository file path.");
  }
  return clean;
}

export function assertPositiveInt(value: unknown, label: string): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(num) || num < 1 || num > 10_000_000) {
    throw new Error(`${label} must be a positive integer.`);
  }
  return num;
}

export function validateGithubPrReviewEvent(raw: unknown): GithubReviewEvent {
  if (raw === undefined || raw === null || raw === "") return "COMMENT";
  if (typeof raw !== "string") {
    throw new Error("PR review event must be COMMENT or REQUEST_CHANGES.");
  }
  const upper = raw.trim().toUpperCase();
  if (upper === "APPROVE" || upper === "MERGE") {
    throw new Error(
      "Automated PR approvals and merges are disabled. Use COMMENT or REQUEST_CHANGES and approve/merge manually on GitHub.",
    );
  }
  if (upper !== "COMMENT" && upper !== "REQUEST_CHANGES") {
    throw new Error("PR review event must be COMMENT or REQUEST_CHANGES.");
  }
  return upper;
}

/**
 * Trims ONLY an incomplete trailing multi-byte UTF-8 sequence at the end of a
 * byte-capped buffer while preserving any complete multi-byte character whose
 * final byte lands cleanly on the boundary.
 */
function trimIncompleteTrailingUtf8(bytes: Uint8Array): Uint8Array {
  const len = bytes.byteLength;
  if (len === 0) return bytes;
  let i = len - 1;
  // Walk back over up to 3 trailing continuation bytes (10xxxxxx).
  let contCount = 0;
  while (i >= 0 && contCount < 3 && (bytes[i] & 0b1100_0000) === 0b1000_0000) {
    i -= 1;
    contCount += 1;
  }
  if (i < 0) return bytes.subarray(0, 0);
  const lead = bytes[i];
  if ((lead & 0b1000_0000) === 0) {
    // ASCII byte: only trim stray orphaned continuation bytes if any.
    return contCount === 0 ? bytes : bytes.subarray(0, i + 1);
  }
  let expectedLen = 1;
  if ((lead & 0b1110_0000) === 0b1100_0000) expectedLen = 2;
  else if ((lead & 0b1111_0000) === 0b1110_0000) expectedLen = 3;
  else if ((lead & 0b1111_1000) === 0b1111_0000) expectedLen = 4;
  else return bytes.subarray(0, i);

  const actualLen = len - i;
  return actualLen === expectedLen ? bytes : bytes.subarray(0, i);
}
export function truncateUtf8ToMaxBytes(
  input: string,
  maxBytes = GITHUB_MAX_CONTENT_BYTES,
): BoundedTextResult {
  const encoder = new TextEncoder();
  const raw = encoder.encode(input);
  if (raw.byteLength <= maxBytes) {
    return {
      text: input,
      truncated: false,
      returnedBytes: raw.byteLength,
      totalBytes: raw.byteLength,
    };
  }
  const sliced = trimIncompleteTrailingUtf8(raw.subarray(0, maxBytes));
  const text = new TextDecoder("utf-8", { fatal: false }).decode(sliced);
  return {
    text,
    truncated: true,
    returnedBytes: sliced.byteLength,
    totalBytes: raw.byteLength,
  };
}

export async function readBoundedResponseText(
  response: Response,
  maxBytes = GITHUB_MAX_CONTENT_BYTES,
): Promise<BoundedTextResult> {
  const reader = response.body?.getReader();
  if (!reader) {
    const rawText = await response.text();
    return truncateUtf8ToMaxBytes(rawText, maxBytes);
  }
  const chunks: Uint8Array[] = [];
  let collected = 0;
  let truncated = false;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;

    const remaining = maxBytes - collected;
    if (remaining <= 0) {
      truncated = true;
      await reader.cancel().catch(() => {});
      break;
    }

    if (value.byteLength > remaining) {
      chunks.push(value.subarray(0, remaining));
      collected += remaining;
      truncated = true;
      await reader.cancel().catch(() => {});
      break;
    }

    chunks.push(value);
    collected += value.byteLength;
  }

  const merged = new Uint8Array(collected);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const finalBytes = truncated ? trimIncompleteTrailingUtf8(merged) : merged;
  const text = new TextDecoder("utf-8", { fatal: false }).decode(finalBytes);
  return {
    text,
    truncated,
    returnedBytes: finalBytes.byteLength,
    totalBytes: truncated ? Math.max(collected, finalBytes.byteLength) : finalBytes.byteLength,
  };
}

function decodeGithubBase64Utf8(rawBase64: string, maxBytes = GITHUB_MAX_CONTENT_BYTES): BoundedTextResult {
  const cleaned = rawBase64.replace(/\s+/g, "");
  const binary = atob(cleaned);
  const totalBytes = binary.length;
  const take = Math.min(totalBytes, maxBytes);
  const bytes = new Uint8Array(take);
  let nulCount = 0;
  for (let i = 0; i < take; i += 1) {
    const code = binary.charCodeAt(i);
    if (code === 0) nulCount += 1;
    bytes[i] = code;
  }
  if (nulCount > 0) {
    throw new Error("Binary file cannot be read as text.");
  }
  const truncated = totalBytes > maxBytes;
  const slice = truncated ? trimIncompleteTrailingUtf8(bytes) : bytes;
  return {
    text: new TextDecoder("utf-8", { fatal: false }).decode(slice),
    truncated,
    returnedBytes: slice.byteLength,
    totalBytes,
  };
}

export function extractGithubAccessToken(secret: GithubBuilderSecret | null | undefined): string | null {
  if (!secret || typeof secret !== "object") return null;
  const candidate = typeof secret.access_token === "string" && secret.access_token.trim()
    ? secret.access_token.trim()
    : typeof secret.token === "string" && secret.token.trim()
      ? secret.token.trim()
      : null;
  return candidate;
}

export async function createGithubVaultStore(
  db: ExternalVaultDatabase,
  cipher?: ExternalVaultCipher,
): Promise<ExternalVaultStore> {
  const activeCipher = cipher ?? await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
  return new ExternalVaultStore(db, activeCipher);
}

export async function loadActiveGithubBuilderAuth(
  db: ExternalVaultDatabase,
  userId: string,
  opts: { cipher?: ExternalVaultCipher; connectionId?: string | null } = {},
): Promise<{ record: StoredExternalConnection; token: string } | null> {
  const store = await createGithubVaultStore(db, opts.cipher);
  const record = opts.connectionId
    ? await store.read(userId, opts.connectionId)
    : await store.findActiveByProvider(userId, GITHUB_BUILDER_PROVIDER);

  if (!record || record.connection.provider !== GITHUB_BUILDER_PROVIDER) return null;
  if (record.connection.status !== "connected") return null;

  const secret = await store.credential<GithubBuilderSecret>(record);
  const token = extractGithubAccessToken(secret);
  if (!token) return null;
  return { record, token };
}

export async function githubApiFetch(
  path: string,
  opts: GithubRequestOpts = {},
): Promise<Response> {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const headers: Record<string, string> = {
    Accept: opts.accept ?? "application/vnd.github+json",
    "User-Agent": "Polyphonic-GitHub-Builder/1.0 (+https://polyphonic.chat)",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (opts.token) {
    headers.Authorization = `Bearer ${opts.token}`;
  }
  if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const fetchFn = opts.fetchImpl ?? fetch;
  return await fetchFn(`${GITHUB_API_BASE}${cleanPath}`, {
    method: opts.method ?? "GET",
    headers,
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    signal: opts.signal,
  });
}

async function githubJson<T>(path: string, opts: GithubRequestOpts = {}): Promise<{ data: T; response: Response }> {
  const response = await githubApiFetch(path, opts);
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const errMsg = payload && typeof payload === "object" && typeof (payload as Record<string, unknown>).message === "string"
      ? String((payload as Record<string, unknown>).message)
      : `GitHub API returned HTTP ${response.status}`;
    const err = new Error(errMsg) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }
  return { data: payload as T, response };
}

export async function fetchGithubAuthenticatedUser(
  token: string,
  fetchImpl?: typeof fetch,
): Promise<{
  id: string;
  login: string;
  name: string | null;
  htmlUrl: string;
  scopes: string[];
}> {
  const { data, response } = await githubJson<Record<string, unknown>>("/user", {
    token,
    fetchImpl,
  });
  const login = typeof data.login === "string" ? data.login.trim() : "";
  if (!login) throw new Error("GitHub user response missing login.");
  const rawScopes = response.headers.get("X-OAuth-Scopes") ?? "";
  const scopes = rawScopes
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    id: String(data.id ?? login),
    login,
    name: typeof data.name === "string" ? data.name.trim() || null : null,
    htmlUrl: typeof data.html_url === "string" ? data.html_url : `https://github.com/${login}`,
    scopes,
  };
}

export async function listGithubRepos(opts: {
  token: string;
  visibility?: "all" | "public" | "private";
  limit?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}) {
  const limit = Math.max(1, Math.min(50, Math.round(opts.limit ?? 20)));
  const vis = opts.visibility === "public" || opts.visibility === "private" ? opts.visibility : "all";
  const { data } = await githubJson<Array<Record<string, unknown>>>(
    `/user/repos?per_page=${limit}&sort=updated&affiliation=owner,collaborator,organization_member&visibility=${vis}`,
    { token: opts.token, fetchImpl: opts.fetchImpl, signal: opts.signal },
  );
  const rows = Array.isArray(data) ? data : [];
  return rows.map((r) => ({
    id: String(r.id ?? ""),
    name: String(r.name ?? ""),
    full_name: String(r.full_name ?? ""),
    private: r.private === true,
    description: typeof r.description === "string" ? r.description.slice(0, 400) : "",
    url: typeof r.html_url === "string" ? r.html_url : "",
    homepage: typeof r.homepage === "string" && /^https?:\/\//i.test(r.homepage) ? r.homepage : null,
    language: typeof r.language === "string" ? r.language : null,
    stars: typeof r.stargazers_count === "number" ? r.stargazers_count : 0,
    open_issues_count: typeof r.open_issues_count === "number" ? r.open_issues_count : 0,
    default_branch: typeof r.default_branch === "string" ? r.default_branch : "main",
    updated_at: typeof r.updated_at === "string" ? r.updated_at : "",
  }));
}

export async function readGithubFileTree(opts: {
  token: string;
  owner: string;
  repo: string;
  ref?: string;
  pathPrefix?: string;
  limit?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}) {
  const { owner, repo } = assertGithubOwnerRepo(opts.owner, opts.repo);
  const ref = assertGithubRef(opts.ref);
  let targetRef = ref;
  if (!targetRef) {
    const { data: repoMeta } = await githubJson<Record<string, unknown>>(`/repos/${owner}/${repo}`, {
      token: opts.token,
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
    });
    targetRef = typeof repoMeta.default_branch === "string" ? repoMeta.default_branch : "main";
  }

  const { data } = await githubJson<{
    sha?: string;
    truncated?: boolean;
    tree?: Array<{ path?: string; type?: string; size?: number }>;
  }>(`/repos/${owner}/${repo}/git/trees/${encodeURIComponent(targetRef)}?recursive=1`, {
    token: opts.token,
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });

  const prefix = typeof opts.pathPrefix === "string" && opts.pathPrefix.trim()
    ? assertGithubFilePath(opts.pathPrefix)
    : null;
  const maxEntries = Math.max(1, Math.min(300, Math.round(opts.limit ?? 150)));
  const rawTree = Array.isArray(data.tree) ? data.tree : [];
  const filtered = prefix
    ? rawTree.filter((e) => typeof e.path === "string" && (e.path === prefix || e.path.startsWith(`${prefix}/`)))
    : rawTree;

  const entries = filtered.slice(0, maxEntries).map((e) => ({
    path: String(e.path ?? ""),
    type: e.type === "tree" ? "dir" : "file",
    size: typeof e.size === "number" ? e.size : null,
  }));

  return {
    owner,
    repo,
    ref: targetRef,
    sha: typeof data.sha === "string" ? data.sha : null,
    truncated: Boolean(data.truncated) || filtered.length > maxEntries,
    total_entries: filtered.length,
    entries,
  };
}

export async function readGithubFile(opts: {
  token: string;
  owner: string;
  repo: string;
  path: string;
  ref?: string;
  maxBytes?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}) {
  const { owner, repo } = assertGithubOwnerRepo(opts.owner, opts.repo);
  const path = assertGithubFilePath(opts.path);
  const ref = assertGithubRef(opts.ref);
  const maxBytes = Math.min(GITHUB_MAX_CONTENT_BYTES, Math.max(1024, opts.maxBytes ?? GITHUB_MAX_CONTENT_BYTES));
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";

  const { data } = await githubJson<Record<string, unknown>>(
    `/repos/${owner}/${repo}/contents/${encodedPath}${query}`,
    { token: opts.token, fetchImpl: opts.fetchImpl, signal: opts.signal },
  );

  if (Array.isArray(data) || data.type !== "file") {
    throw new Error("Target path is a directory, not a file. Use github_read_file_tree instead.");
  }

  let bounded: BoundedTextResult;
  if (typeof data.content === "string" && data.encoding === "base64") {
    bounded = decodeGithubBase64Utf8(data.content, maxBytes);
  } else if (typeof data.content === "string") {
    bounded = truncateUtf8ToMaxBytes(data.content, maxBytes);
  } else {
    // GitHub omits inline `content` for files > 1 MiB; request bounded raw stream via contents API.
    const rawResp = await githubApiFetch(`/repos/${owner}/${repo}/contents/${encodedPath}${query}`, {
      token: opts.token,
      accept: "application/vnd.github.raw+json",
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
    });
    if (!rawResp.ok) {
      throw new Error(`Could not read raw file content (HTTP ${rawResp.status}).`);
    }
    bounded = await readBoundedResponseText(rawResp, maxBytes);
  }

  const declaredSize = typeof data.size === "number" ? data.size : bounded.totalBytes;
  return {
    owner,
    repo,
    path,
    ref: ref ?? null,
    sha: typeof data.sha === "string" ? data.sha : null,
    html_url: typeof data.html_url === "string" ? data.html_url : null,
    content: bounded.text,
    truncated: bounded.truncated || declaredSize > maxBytes,
    returned_bytes: bounded.returnedBytes,
    total_bytes: Math.max(declaredSize, bounded.totalBytes),
  };
}

export async function listGithubPrs(opts: {
  token: string;
  owner: string;
  repo: string;
  state?: "open" | "closed" | "all";
  limit?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}) {
  const { owner, repo } = assertGithubOwnerRepo(opts.owner, opts.repo);
  const state = opts.state === "closed" || opts.state === "all" ? opts.state : "open";
  const limit = Math.max(1, Math.min(30, Math.round(opts.limit ?? 15)));
  const { data } = await githubJson<Array<Record<string, unknown>>>(
    `/repos/${owner}/${repo}/pulls?state=${state}&sort=updated&direction=desc&per_page=${limit}`,
    { token: opts.token, fetchImpl: opts.fetchImpl, signal: opts.signal },
  );
  const rows = Array.isArray(data) ? data : [];
  return rows.map((pr) => ({
    number: typeof pr.number === "number" ? pr.number : 0,
    title: typeof pr.title === "string" ? pr.title.slice(0, 240) : "",
    state: typeof pr.state === "string" ? pr.state : state,
    draft: pr.draft === true,
    author: typeof (pr.user as Record<string, unknown> | undefined)?.login === "string"
      ? String((pr.user as Record<string, unknown>).login)
      : null,
    head_ref: typeof (pr.head as Record<string, unknown> | undefined)?.ref === "string"
      ? String((pr.head as Record<string, unknown>).ref)
      : null,
    base_ref: typeof (pr.base as Record<string, unknown> | undefined)?.ref === "string"
      ? String((pr.base as Record<string, unknown>).ref)
      : null,
    html_url: typeof pr.html_url === "string" ? pr.html_url : "",
    updated_at: typeof pr.updated_at === "string" ? pr.updated_at : "",
    merged_at: typeof pr.merged_at === "string" ? pr.merged_at : null,
    body_excerpt: typeof pr.body === "string" ? pr.body.slice(0, 1200) : "",
  }));
}

export async function readGithubPrDiff(opts: {
  token: string;
  owner: string;
  repo: string;
  prNumber: number;
  maxBytes?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}) {
  const { owner, repo } = assertGithubOwnerRepo(opts.owner, opts.repo);
  const prNumber = assertPositiveInt(opts.prNumber, "pr_number");
  const maxBytes = Math.min(GITHUB_MAX_CONTENT_BYTES, Math.max(1024, opts.maxBytes ?? GITHUB_MAX_CONTENT_BYTES));

  const response = await githubApiFetch(`/repos/${owner}/${repo}/pulls/${prNumber}`, {
    token: opts.token,
    accept: "application/vnd.github.v3.diff",
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
  if (!response.ok) {
    throw new Error(`GitHub PR diff request failed (HTTP ${response.status}).`);
  }
  const bounded = await readBoundedResponseText(response, maxBytes);
  return {
    owner,
    repo,
    pr_number: prNumber,
    diff: bounded.text,
    truncated: bounded.truncated,
    returned_bytes: bounded.returnedBytes,
    max_bytes: maxBytes,
  };
}

export async function listGithubIssues(opts: {
  token: string;
  owner: string;
  repo: string;
  state?: "open" | "closed" | "all";
  limit?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}) {
  const { owner, repo } = assertGithubOwnerRepo(opts.owner, opts.repo);
  const state = opts.state === "closed" || opts.state === "all" ? opts.state : "open";
  const limit = Math.max(1, Math.min(30, Math.round(opts.limit ?? 15)));
  const { data } = await githubJson<Array<Record<string, unknown>>>(
    `/repos/${owner}/${repo}/issues?state=${state}&sort=updated&direction=desc&per_page=${limit}`,
    { token: opts.token, fetchImpl: opts.fetchImpl, signal: opts.signal },
  );
  // GitHub's /issues endpoint also returns PRs; exclude rows with `pull_request`.
  const rows = (Array.isArray(data) ? data : []).filter((r) => !r.pull_request);
  return rows.map((issue) => ({
    number: typeof issue.number === "number" ? issue.number : 0,
    title: typeof issue.title === "string" ? issue.title.slice(0, 240) : "",
    state: typeof issue.state === "string" ? issue.state : state,
    author: typeof (issue.user as Record<string, unknown> | undefined)?.login === "string"
      ? String((issue.user as Record<string, unknown>).login)
      : null,
    labels: Array.isArray(issue.labels)
      ? (issue.labels as Array<Record<string, unknown>>)
          .map((l) => (typeof l?.name === "string" ? l.name : ""))
          .filter(Boolean)
          .slice(0, 10)
      : [],
    comments: typeof issue.comments === "number" ? issue.comments : 0,
    html_url: typeof issue.html_url === "string" ? issue.html_url : "",
    updated_at: typeof issue.updated_at === "string" ? issue.updated_at : "",
    body_excerpt: typeof issue.body === "string" ? issue.body.slice(0, 1200) : "",
  }));
}

export async function listGithubReleases(opts: {
  token?: string | null;
  owner: string;
  repo: string;
  limit?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}) {
  const { owner, repo } = assertGithubOwnerRepo(opts.owner, opts.repo);
  const limit = Math.max(1, Math.min(20, Math.round(opts.limit ?? 10)));
  const { data } = await githubJson<Array<Record<string, unknown>>>(
    `/repos/${owner}/${repo}/releases?per_page=${limit}`,
    { token: opts.token, fetchImpl: opts.fetchImpl, signal: opts.signal },
  );
  const rows = Array.isArray(data) ? data : [];
  return rows.map((rel) => ({
    id: String(rel.id ?? ""),
    tag_name: typeof rel.tag_name === "string" ? rel.tag_name : "",
    name: typeof rel.name === "string" ? rel.name.slice(0, 180) : null,
    prerelease: rel.prerelease === true,
    draft: rel.draft === true,
    published_at: typeof rel.published_at === "string" ? rel.published_at : null,
    html_url: typeof rel.html_url === "string" ? rel.html_url : "",
    body_excerpt: typeof rel.body === "string" ? rel.body.slice(0, 1600) : "",
  }));
}

/**
 * Hydrates shipped-work showcase metadata for a PUBLIC GitHub repository:
 * latest release tag, stars, primary language, homepage URL, and recent merged PR.
 * Refuses private repositories so private code is never surfaced on public shelves.
 */
export async function hydrateShowcaseRepo(opts: {
  token?: string | null;
  owner: string;
  repo: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<GithubShowcaseHydration> {
  const { owner, repo } = assertGithubOwnerRepo(opts.owner, opts.repo);

  const { data: repoData } = await githubJson<Record<string, unknown>>(`/repos/${owner}/${repo}`, {
    token: opts.token,
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });

  if (repoData.private === true) {
    throw new Error("Only public repositories can be hydrated onto your public Works shelf.");
  }

  const [releaseRes, prsRes] = await Promise.all([
    githubApiFetch(`/repos/${owner}/${repo}/releases/latest`, {
      token: opts.token,
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
    }).catch(() => null),
    githubApiFetch(`/repos/${owner}/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=8`, {
      token: opts.token,
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
    }).catch(() => null),
  ]);

  let latestRelease: GithubShowcaseHydration["latestRelease"] = null;
  if (releaseRes && releaseRes.ok) {
    const rel = (await releaseRes.json().catch(() => null)) as Record<string, unknown> | null;
    if (rel && typeof rel.tag_name === "string" && rel.tag_name.trim()) {
      latestRelease = {
        tagName: rel.tag_name.trim().slice(0, 64),
        name: typeof rel.name === "string" && rel.name.trim() ? rel.name.trim().slice(0, 140) : null,
        publishedAt: typeof rel.published_at === "string" ? rel.published_at : null,
        url: typeof rel.html_url === "string" ? rel.html_url : `https://github.com/${owner}/${repo}/releases`,
      };
    }
  }

  let recentMergedPr: GithubShowcaseHydration["recentMergedPr"] = null;
  if (prsRes && prsRes.ok) {
    const prs = (await prsRes.json().catch(() => null)) as Array<Record<string, unknown>> | null;
    const merged = Array.isArray(prs)
      ? prs.find((p) => typeof p.merged_at === "string" && p.merged_at.trim().length > 0)
      : undefined;
    if (merged && typeof merged.number === "number" && typeof merged.title === "string") {
      recentMergedPr = {
        number: merged.number,
        title: merged.title.trim().slice(0, 180),
        mergedAt: String(merged.merged_at),
        url: typeof merged.html_url === "string"
          ? merged.html_url
          : `https://github.com/${owner}/${repo}/pull/${merged.number}`,
      };
    }
  }

  const name = typeof repoData.name === "string" ? repoData.name : repo;
  const fullName = typeof repoData.full_name === "string" ? repoData.full_name : `${owner}/${repo}`;
  const description = typeof repoData.description === "string" ? repoData.description.trim().slice(0, 400) : "";
  const url = typeof repoData.html_url === "string" && /^https:\/\/github\.com\//.test(repoData.html_url)
    ? repoData.html_url
    : `https://github.com/${owner}/${repo}`;
  const homepage = typeof repoData.homepage === "string" && /^https?:\/\//i.test(repoData.homepage.trim())
    ? repoData.homepage.trim().slice(0, 500)
    : null;
  const language = typeof repoData.language === "string" && repoData.language.trim()
    ? repoData.language.trim()
    : null;
  const stars = typeof repoData.stargazers_count === "number" ? repoData.stargazers_count : 0;
  const topics = Array.isArray(repoData.topics)
    ? (repoData.topics as unknown[]).filter((t): t is string => typeof t === "string").slice(0, 8)
    : [];
  const updatedAt = typeof repoData.updated_at === "string" ? repoData.updated_at : "";
  const defaultBranch = typeof repoData.default_branch === "string" ? repoData.default_branch : "main";

  const metaLabel = [
    latestRelease?.tagName ?? null,
    language,
    stars > 0 ? `${stars} stars` : null,
    "GitHub",
  ]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 80);

  const noteLines: string[] = [];
  if (latestRelease) {
    noteLines.push(`- **Latest release:** [${latestRelease.tagName}](${latestRelease.url})${latestRelease.name && latestRelease.name !== latestRelease.tagName ? ` — ${latestRelease.name}` : ""}`);
  }
  if (recentMergedPr) {
    noteLines.push(`- **Recent shipped PR:** [#${recentMergedPr.number} ${recentMergedPr.title}](${recentMergedPr.url})`);
  }
  if (homepage) {
    noteLines.push(`- **Homepage:** ${homepage}`);
  }

  return {
    owner,
    repo,
    fullName,
    name,
    description,
    url,
    homepage,
    language,
    stars,
    topics,
    updatedAt,
    defaultBranch,
    latestRelease,
    recentMergedPr,
    metaLabel,
    suggestedNotesMarkdown: noteLines.join("\n"),
  };
}

export function createGithubCreateIssueExecutor(opts: {
  fetchImpl?: typeof fetch;
  cipher?: ExternalVaultCipher;
} = {}): DraftExecutor {
  return async ({ db, userId, draft }) => {
    try {
      const payload = draft.payload ?? {};
      const { owner, repo } = assertGithubOwnerRepo(payload.owner, payload.repo);
      const title = typeof payload.title === "string" ? payload.title.trim().slice(0, 240) : "";
      const body = typeof payload.body === "string" ? payload.body.trim().slice(0, 16_000) : "";
      if (!title) {
        return { ok: false, error: "GitHub issue draft is missing a title." };
      }

      const auth = await loadActiveGithubBuilderAuth(db as unknown as ExternalVaultDatabase, userId, {
        cipher: opts.cipher,
        connectionId: draft.connection_id,
      });
      if (!auth) {
        return { ok: false, error: "Connect GitHub Builder in Settings → Connected apps first." };
      }

      const labels = Array.isArray(payload.labels)
        ? (payload.labels as unknown[]).filter((l): l is string => typeof l === "string" && l.trim().length > 0).slice(0, 10)
        : undefined;
      const assignees = Array.isArray(payload.assignees)
        ? (payload.assignees as unknown[]).filter((a): a is string => typeof a === "string" && a.trim().length > 0).slice(0, 5)
        : undefined;

      const { data } = await githubJson<Record<string, unknown>>(`/repos/${owner}/${repo}/issues`, {
        token: auth.token,
        method: "POST",
        body: {
          title,
          body,
          ...(labels && labels.length > 0 ? { labels } : {}),
          ...(assignees && assignees.length > 0 ? { assignees } : {}),
        },
        fetchImpl: opts.fetchImpl,
      });

      return {
        ok: true,
        result: {
          owner,
          repo,
          number: typeof data.number === "number" ? data.number : null,
          html_url: typeof data.html_url === "string" ? data.html_url : null,
          state: typeof data.state === "string" ? data.state : "open",
          title: typeof data.title === "string" ? data.title : title,
        },
      };
    } catch (err) {
      if (err instanceof ExternalVaultError) {
        return { ok: false, error: err.message };
      }
      return { ok: false, error: err instanceof Error ? err.message : "Could not create GitHub issue." };
    }
  };
}

export function createGithubCreatePrReviewExecutor(opts: {
  fetchImpl?: typeof fetch;
  cipher?: ExternalVaultCipher;
} = {}): DraftExecutor {
  return async ({ db, userId, draft }) => {
    try {
      const payload = draft.payload ?? {};
      const { owner, repo } = assertGithubOwnerRepo(payload.owner, payload.repo);
      const prNumber = assertPositiveInt(payload.pr_number, "pr_number");
      const event = validateGithubPrReviewEvent(payload.event);
      const body = typeof payload.body === "string" ? payload.body.trim().slice(0, 16_000) : "";
      if (!body) {
        return { ok: false, error: "PR review draft is missing a review body." };
      }

      const auth = await loadActiveGithubBuilderAuth(db as unknown as ExternalVaultDatabase, userId, {
        cipher: opts.cipher,
        connectionId: draft.connection_id,
      });
      if (!auth) {
        return { ok: false, error: "Connect GitHub Builder in Settings → Connected apps first." };
      }

      const comments = Array.isArray(payload.comments)
        ? (payload.comments as Array<Record<string, unknown>>)
            .slice(0, 20)
            .filter(
              (c) =>
                c &&
                typeof c.path === "string" &&
                c.path.trim().length > 0 &&
                typeof c.body === "string" &&
                c.body.trim().length > 0 &&
                typeof c.line === "number" &&
                Number.isInteger(c.line) &&
                c.line >= 1,
            )
            .map((c) => ({
              path: assertGithubFilePath(c.path),
              line: Number(c.line),
              body: String(c.body).trim().slice(0, 4000),
            }))
        : undefined;

      const { data } = await githubJson<Record<string, unknown>>(
        `/repos/${owner}/${repo}/pulls/${prNumber}/reviews`,
        {
          token: auth.token,
          method: "POST",
          body: {
            body,
            event,
            ...(comments && comments.length > 0 ? { comments } : {}),
          },
          fetchImpl: opts.fetchImpl,
        },
      );

      return {
        ok: true,
        result: {
          owner,
          repo,
          pr_number: prNumber,
          review_id: typeof data.id === "number" ? data.id : null,
          html_url: typeof data.html_url === "string" ? data.html_url : null,
          state: typeof data.state === "string" ? data.state : event,
          event,
        },
      };
    } catch (err) {
      if (err instanceof ExternalVaultError) {
        return { ok: false, error: err.message };
      }
      return { ok: false, error: err instanceof Error ? err.message : "Could not submit GitHub PR review." };
    }
  };
}

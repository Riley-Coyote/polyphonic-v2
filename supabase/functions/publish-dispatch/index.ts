/**
 * publish-dispatch (Wave 2 — Team G)
 *
 * Authenticated steward endpoint for Multi-Destination Publishing:
 * - X Threads (per-tweet 280-char validation via `xPostLength` + CJK weighting,
 *   draft-first execution, partial-failure resume without double-posting).
 * - Ghost Drafts (HS256 JWT from Wave 0 vault, SSRF-validated site URL, strictly `status: 'draft'`).
 * - WordPress Drafts (Application Password in Wave 0 vault, SSRF-validated, strictly `status: 'draft'`).
 * - GitHub Markdown Blog Drafts (YAML frontmatter + slug + optional Draft PR).
 * - Substack-Ready Draft Kit (semantic HTML, Markdown, rich-text copy, Mind Mail handoff, RSS sync).
 *
 * Actions:
 * - `list_destinations`: lists `publishing_destinations`, connected accounts, and pending drafts.
 * - `upsert_destination`: creates/updates a destination (storing any secret strictly in Wave 0 vault).
 * - `delete_destination`: deletes a user-owned destination.
 * - `preview`: validates & formats output without creating any draft or external write.
 * - `create_draft`: validates & creates a SHA-256 `version_hash`-locked `public.external_drafts` record.
 * - `execute_draft`: approves & executes a pending draft via Wave 0 `approveAndExecuteExternalDraft`.
 * - `resume_failed_thread`: resumes a partially-posted failed X thread draft without double-posting.
 * - `sync_substack_rss`: zero-OAuth SSRF-safe RSS read-sync of a published Substack archive.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import {
  assertUuid,
  ExternalVaultCipher,
  ExternalVaultError,
  resolveVaultKeyFromEnv,
  safeLabel,
} from "../_shared/external-vault/cipher.ts";
import {
  approveAndExecuteExternalDraft,
  createExternalDraft,
  verifyDraftVersionHash,
  type DraftDbClient,
  type ExternalDraftRecord,
} from "../_shared/external-vault/drafts.ts";
import {
  getExternalOAuthProvider,
  isProviderOAuthConfigured,
} from "../_shared/external-vault/oauth-engine.ts";
import {
  ExternalVaultStore,
  type ExternalVaultDatabase,
} from "../_shared/external-vault/store.ts";
import {
  buildGhostDraftPayload,
  parseGhostAdminApiKey,
  validateGhostSiteUrl,
} from "../_shared/integrations/ghost.ts";
import {
  buildSubstackDraftKit,
  normalizeSubstackPublicationUrl,
  syncSubstackPublishedFeed,
} from "../_shared/integrations/substack.ts";
import {
  buildGithubBlogMarkdown,
  buildWordPressDraftPayload,
  validateWordPressSiteUrl,
} from "../_shared/integrations/wordpress.ts";
import {
  splitTextIntoXThread,
  validateXThread,
  X_POST_LIMIT,
  xThreadTweetLength,
} from "../_shared/integrations/x-threads.ts";
import { getRegisteredDraftExecutor } from "../_shared/tools/registry.ts";
import { executeXThreadDraft } from "../_shared/tools/slots/teamG.ts";
import {
  recordUntrustedTaint,
  wrapUntrustedExternal,
  type TaintDbClient,
} from "../_shared/untrusted-input.ts";

const VALID_DEST_PROVIDERS = new Set([
  "x_threads",
  "ghost",
  "wordpress",
  "github_blog",
  "substack_kit",
]);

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

function asTags(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((t) => String(t).trim()).filter(Boolean).slice(0, 12);
  }
  if (typeof raw === "string") {
    return raw.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 12);
  }
  return [];
}

Deno.serve(async (req) => {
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

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !userData.user || userData.user.is_anonymous === true) {
      return json(req, { error: "Sign in required" }, 401);
    }
    const userId = userData.user.id;

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const action = typeof body?.action === "string" ? body.action.trim() : "";

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 1. List publishing destinations + vault connections + recent publishing drafts
    if (action === "list_destinations") {
      const [{ data: destinations, error: destErr }, { data: connections }, { data: drafts }] = await Promise.all([
        admin
          .from("publishing_destinations")
          .select("*")
          .eq("user_id", userId)
          .order("created_at", { ascending: true }),
        admin
          .from("external_connections")
          .select("id, provider, label, account_handle, status, updated_at")
          .eq("user_id", userId)
          .in("provider", ["x_publishing", "ghost", "wordpress", "github_blog", "github_builder"])
          .neq("status", "disabled"),
        admin
          .from("external_drafts")
          .select("*")
          .eq("user_id", userId)
          .in("provider", ["x_threads", "ghost", "wordpress", "github_blog", "substack_kit"])
          .order("created_at", { ascending: false })
          .limit(20),
      ]);

      if (destErr) return json(req, { error: "Could not load publishing destinations" }, 503);

      const xProvider = getExternalOAuthProvider("x_publishing");
      return json(req, {
        ok: true,
        destinations: destinations ?? [],
        connections: connections ?? [],
        recent_drafts: drafts ?? [],
        oauth_configured: {
          x_publishing: xProvider ? isProviderOAuthConfigured(xProvider) : false,
        },
      });
    }

    // 2. Create or update publishing destination (secrets stored strictly in Wave 0 vault!)
    if (action === "upsert_destination") {
      const provider = typeof body?.provider === "string" ? body.provider.trim().toLowerCase() : "";
      if (!VALID_DEST_PROVIDERS.has(provider)) {
        return json(req, { error: "Unsupported publishing destination provider" }, 400);
      }

      let siteUrl: string | null = null;
      if (provider === "ghost") {
        const check = validateGhostSiteUrl(body?.site_url);
        if (!check.ok) return json(req, { error: check.error }, 400);
        siteUrl = check.siteUrl;
      } else if (provider === "wordpress") {
        const check = validateWordPressSiteUrl(body?.site_url);
        if (!check.ok) return json(req, { error: check.error }, 400);
        siteUrl = check.siteUrl;
      } else if (provider === "substack_kit" && typeof body?.site_url === "string" && body.site_url.trim()) {
        const norm = normalizeSubstackPublicationUrl(body.site_url);
        if (!norm) {
          return json(req, { error: "Substack publication URL must be a valid public https:// address" }, 400);
        }
        siteUrl = norm;
      }

      const destId = typeof body?.destination_id === "string" && body.destination_id.trim()
        ? assertUuid(body.destination_id)
        : null;

      let existingDest: {
        id: string;
        provider: string;
        connection_id: string | null;
        config: Record<string, unknown> | null;
      } | null = null;
      if (destId) {
        const { data: foundDest, error: findErr } = await admin
          .from("publishing_destinations")
          .select("id, provider, connection_id, config")
          .eq("id", destId)
          .eq("user_id", userId)
          .maybeSingle();
        if (findErr) return json(req, { error: "Could not load destination" }, 503);
        if (!foundDest) return json(req, { error: "Destination not found" }, 404);
        existingDest = foundDest as {
          id: string;
          provider: string;
          connection_id: string | null;
          config: Record<string, unknown> | null;
        };
        if (existingDest.provider !== provider) {
          return json(req, { error: "Cannot change provider of an existing destination" }, 409);
        }
      }

      let connectionId: string | null = typeof body?.connection_id === "string" && body.connection_id.trim()
        ? assertUuid(body.connection_id)
        : (existingDest?.connection_id ?? null);

      // Verify ownership of any caller-supplied connection_id before persisting it.
      if (connectionId) {
        const { data: ownedConn } = await admin
          .from("external_connections")
          .select("id")
          .eq("id", connectionId)
          .eq("user_id", userId)
          .maybeSingle();
        if (!ownedConn) {
          return json(req, { error: "Connection not found" }, 404);
        }
      }

      // Store credentials strictly inside Wave 0 private.external_credentials
      if (provider === "ghost" && typeof body?.ghost_admin_key === "string" && body.ghost_admin_key.trim()) {
        const rawKey = body.ghost_admin_key.trim();
        if (!parseGhostAdminApiKey(rawKey)) {
          return json(req, { error: "Invalid Ghost Admin API key format (expected <hex_id>:<hex_secret>)." }, 400);
        }
        const cipher = await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
        const store = new ExternalVaultStore(admin as unknown as ExternalVaultDatabase, cipher);
        const existingConn = connectionId ? await store.read(userId, connectionId) : null;
        const saved = await store.save(
          userId,
          existingConn?.connection.id ?? crypto.randomUUID(),
          {
            provider: "ghost",
            label: safeLabel(body?.label, siteUrl ?? "Ghost"),
            account_handle: siteUrl,
            status: "connected",
            granted_scopes: ["posts:draft"],
            metadata: { site_url: siteUrl },
          },
          { admin_api_key: rawKey },
          existingConn?.version ?? 0,
        );
        connectionId = saved.connection.id;
      } else if (
        provider === "wordpress" &&
        typeof body?.wp_username === "string" &&
        body.wp_username.trim() &&
        typeof body?.wp_app_password === "string" &&
        body.wp_app_password.trim()
      ) {
        const cipher = await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
        const store = new ExternalVaultStore(admin as unknown as ExternalVaultDatabase, cipher);
        const existingConn = connectionId ? await store.read(userId, connectionId) : null;
        const saved = await store.save(
          userId,
          existingConn?.connection.id ?? crypto.randomUUID(),
          {
            provider: "wordpress",
            label: safeLabel(body?.label, siteUrl ?? "WordPress"),
            account_handle: body.wp_username.trim().slice(0, 120),
            status: "connected",
            granted_scopes: ["posts:draft"],
            metadata: { site_url: siteUrl },
          },
          {
            username: body.wp_username.trim(),
            app_password: body.wp_app_password.trim(),
          },
          existingConn?.version ?? 0,
        );
        connectionId = saved.connection.id;
      }

      const safeConfig: Record<string, unknown> = existingDest?.config ? { ...existingDest.config } : {};
      if (provider === "github_blog") {
        if (typeof body?.repo_owner === "string") safeConfig.repo_owner = body.repo_owner.trim().slice(0, 100);
        if (typeof body?.repo_name === "string") safeConfig.repo_name = body.repo_name.trim().slice(0, 100);
        if (typeof body?.base_branch === "string") safeConfig.base_branch = body.base_branch.trim().slice(0, 80);
        if (typeof body?.content_dir === "string") safeConfig.content_dir = body.content_dir.trim().slice(0, 120);
      }

      const label = safeLabel(body?.label, (siteUrl ?? provider).slice(0, 120));

      if (destId) {
        const { data: updated, error: upErr } = await admin
          .from("publishing_destinations")
          .update({
            label,
            site_url: siteUrl,
            connection_id: connectionId,
            config: safeConfig,
            status: "connected",
            updated_at: new Date().toISOString(),
          })
          .eq("id", destId)
          .eq("user_id", userId)
          .select("*")
          .maybeSingle();
        if (upErr) return json(req, { error: "Could not update destination" }, 503);
        if (!updated) return json(req, { error: "Destination not found" }, 404);
        return json(req, { ok: true, destination: updated });
      }

      const { data: created, error: createErr } = await admin
        .from("publishing_destinations")
        .insert({
          user_id: userId,
          connection_id: connectionId,
          provider,
          label,
          site_url: siteUrl,
          config: safeConfig,
          status: "connected",
        })
        .select("*")
        .single();
      if (createErr || !created) return json(req, { error: "Could not save publishing destination" }, 503);
      return json(req, { ok: true, destination: created }, 201);
    }

    // 3. Delete destination
    if (action === "delete_destination") {
      const destId = assertUuid(body?.destination_id);
      const { error } = await admin
        .from("publishing_destinations")
        .delete()
        .eq("id", destId)
        .eq("user_id", userId);
      if (error) return json(req, { error: "Could not delete destination" }, 503);
      return json(req, { ok: true, deleted: true, destination_id: destId });
    }

    // 4. Preview formatted output without creating drafts or external side effects
    if (action === "preview") {
      const provider = typeof body?.provider === "string" ? body.provider.trim().toLowerCase() : "";
      if (provider === "x_threads") {
        const tweets = Array.isArray(body?.tweets) && body.tweets.length > 0
          ? body.tweets
          : typeof body?.source_text === "string"
            ? splitTextIntoXThread(body.source_text, { includeNumbering: body?.include_numbering === true })
            : [];
        const validation = validateXThread(tweets);
        return json(req, {
          ok: validation.ok,
          provider: "x_threads",
          limit: X_POST_LIMIT,
          ...(validation.ok
            ? { tweets: validation.tweets, lengths: validation.lengths }
            : { errors: validation.errors }),
        });
      }
      if (provider === "ghost") {
        const payload = buildGhostDraftPayload({
          title: typeof body?.title === "string" ? body.title : "Untitled",
          markdown: typeof body?.markdown === "string" ? body.markdown : "",
          excerpt: typeof body?.excerpt === "string" ? body.excerpt : null,
          slug: typeof body?.slug === "string" ? body.slug : null,
          tags: asTags(body?.tags),
          status: "draft",
        });
        return json(req, { ok: true, provider: "ghost", preview: payload });
      }
      if (provider === "wordpress") {
        const payload = buildWordPressDraftPayload({
          title: typeof body?.title === "string" ? body.title : "Untitled",
          markdown: typeof body?.markdown === "string" ? body.markdown : "",
          excerpt: typeof body?.excerpt === "string" ? body.excerpt : null,
          slug: typeof body?.slug === "string" ? body.slug : null,
          status: "draft",
        });
        return json(req, { ok: true, provider: "wordpress", preview: payload });
      }
      if (provider === "github_blog") {
        const bundle = buildGithubBlogMarkdown({
          title: typeof body?.title === "string" ? body.title : "Untitled",
          bodyMarkdown: typeof body?.markdown === "string" ? body.markdown : "",
          excerpt: typeof body?.excerpt === "string" ? body.excerpt : null,
          slug: typeof body?.slug === "string" ? body.slug : null,
          tags: asTags(body?.tags),
          contentDir: typeof body?.content_dir === "string" ? body.content_dir : null,
        });
        return json(req, { ok: true, provider: "github_blog", preview: bundle });
      }
      if (provider === "substack_kit") {
        const kit = buildSubstackDraftKit({
          title: typeof body?.title === "string" ? body.title : "Untitled",
          subtitle: typeof body?.subtitle === "string" ? body.subtitle : null,
          bodyMarkdown: typeof body?.markdown === "string" ? body.markdown : "",
          tags: asTags(body?.tags),
          publicationUrl: typeof body?.publication_url === "string" ? body.publication_url : null,
        });
        return json(req, { ok: true, provider: "substack_kit", preview: kit });
      }
      return json(req, { error: "Unsupported preview provider" }, 400);
    }

    // 5. Create SHA-256 version_hash-locked external_drafts record
    if (action === "create_draft") {
      const provider = typeof body?.provider === "string" ? body.provider.trim().toLowerCase() : "";
      if (!VALID_DEST_PROVIDERS.has(provider)) {
        return json(req, { error: "Unsupported publishing provider" }, 400);
      }

      const agentId = typeof body?.agent_id === "string" && body.agent_id.trim()
        ? body.agent_id.trim().slice(0, 120)
        : "luca";
      const connectionId = typeof body?.connection_id === "string" && body.connection_id.trim()
        ? assertUuid(body.connection_id)
        : null;
      if (connectionId) {
        const { data: ownedConn } = await admin
          .from("external_connections")
          .select("id")
          .eq("id", connectionId)
          .eq("user_id", userId)
          .maybeSingle();
        if (!ownedConn) {
          return json(req, { error: "Connection not found" }, 404);
        }
      }

      let actionKind = "create_draft";
      let title = "";
      let summary = "";
      let payload: Record<string, unknown> = {};

      if (provider === "x_threads") {
        actionKind = "publish_thread";
        const validation = validateXThread(body?.tweets);
        if (!validation.ok) {
          return json(
            req,
            { error: validation.errors.map((e) => e.error).join(" "), errors: validation.errors },
            400,
          );
        }
        title = typeof body?.title === "string" && body.title.trim()
          ? body.title.trim().slice(0, 240)
          : `X Thread (${validation.tweets.length} ${validation.tweets.length === 1 ? "post" : "posts"})`;
        summary = `${validation.tweets.length} validated posts (max ${Math.max(...validation.lengths)}/${X_POST_LIMIT} chars).`;
        payload = {
          tweets: validation.tweets,
          lengths: validation.tweets.map((t) => xThreadTweetLength(t)),
        };
      } else if (provider === "ghost") {
        const siteCheck = validateGhostSiteUrl(body?.site_url);
        if (!siteCheck.ok) return json(req, { error: siteCheck.error }, 400);
        const postTitle = typeof body?.title === "string" ? body.title.trim() : "";
        const markdown = typeof body?.markdown === "string" ? body.markdown : "";
        if (!postTitle) return json(req, { error: "Post title is required" }, 400);
        const built = buildGhostDraftPayload({
          title: postTitle,
          markdown,
          excerpt: typeof body?.excerpt === "string" ? body.excerpt : null,
          slug: typeof body?.slug === "string" ? body.slug : null,
          tags: asTags(body?.tags),
          status: "draft",
        });
        title = `Ghost Draft: ${postTitle}`.slice(0, 240);
        summary = `Creates a draft post on ${siteCheck.siteUrl} (status: draft).`;
        payload = {
          site_url: siteCheck.siteUrl,
          title: postTitle,
          markdown,
          html: built.posts[0].html,
          excerpt: built.posts[0].custom_excerpt ?? null,
          slug: built.posts[0].slug ?? null,
          tags: asTags(body?.tags),
          status: "draft",
        };
      } else if (provider === "wordpress") {
        const siteCheck = validateWordPressSiteUrl(body?.site_url);
        if (!siteCheck.ok) return json(req, { error: siteCheck.error }, 400);
        const postTitle = typeof body?.title === "string" ? body.title.trim() : "";
        const markdown = typeof body?.markdown === "string" ? body.markdown : "";
        if (!postTitle) return json(req, { error: "Post title is required" }, 400);
        const built = buildWordPressDraftPayload({
          title: postTitle,
          markdown,
          excerpt: typeof body?.excerpt === "string" ? body.excerpt : null,
          slug: typeof body?.slug === "string" ? body.slug : null,
          status: "draft",
        });
        title = `WordPress Draft: ${postTitle}`.slice(0, 240);
        summary = `Creates a draft post on ${siteCheck.siteUrl} (status: draft).`;
        payload = {
          site_url: siteCheck.siteUrl,
          title: postTitle,
          markdown,
          html: built.content,
          excerpt: built.excerpt ?? null,
          slug: built.slug ?? null,
          tags: asTags(body?.tags),
          status: "draft",
        };
      } else if (provider === "github_blog") {
        const postTitle = typeof body?.title === "string" ? body.title.trim() : "";
        const markdown = typeof body?.markdown === "string" ? body.markdown : "";
        if (!postTitle) return json(req, { error: "Post title is required" }, 400);
        const bundle = buildGithubBlogMarkdown({
          title: postTitle,
          bodyMarkdown: markdown,
          excerpt: typeof body?.excerpt === "string" ? body.excerpt : null,
          slug: typeof body?.slug === "string" ? body.slug : null,
          tags: asTags(body?.tags),
          contentDir: typeof body?.content_dir === "string" ? body.content_dir : null,
        });
        title = `Blog Draft: ${postTitle}`.slice(0, 240);
        summary = `Prepares ${bundle.filePath} (draft: true).`;
        payload = {
          title: postTitle,
          markdown,
          excerpt: typeof body?.excerpt === "string" ? body.excerpt : null,
          slug: bundle.slug,
          tags: asTags(body?.tags),
          file_path: bundle.filePath,
          repo_owner: typeof body?.repo_owner === "string" ? body.repo_owner.trim() : null,
          repo_name: typeof body?.repo_name === "string" ? body.repo_name.trim() : null,
          base_branch: typeof body?.base_branch === "string" ? body.base_branch.trim() : "main",
          content_dir: typeof body?.content_dir === "string" ? body.content_dir.trim() : "content/posts",
          draft: true,
        };
      } else if (provider === "substack_kit") {
        actionKind = "prepare_kit";
        const postTitle = typeof body?.title === "string" ? body.title.trim() : "";
        const markdown = typeof body?.markdown === "string" ? body.markdown : "";
        if (!postTitle || !markdown.trim()) {
          return json(req, { error: "Title and markdown body are required for Substack Draft Kit" }, 400);
        }
        const kit = buildSubstackDraftKit({
          title: postTitle,
          subtitle: typeof body?.subtitle === "string" ? body.subtitle : null,
          bodyMarkdown: markdown,
          tags: asTags(body?.tags),
          publicationUrl: typeof body?.publication_url === "string" ? body.publication_url : null,
        });
        title = `Substack Kit: ${kit.title}`.slice(0, 240);
        summary = `${kit.wordCount} words (~${kit.estimatedReadMinutes} min read).`;
        payload = {
          title: kit.title,
          subtitle: kit.subtitle,
          markdown,
          tags: kit.tags,
          publication_url: kit.publicationUrl,
          handoff_email: typeof body?.handoff_email === "string" ? body.handoff_email.trim() : null,
        };
      }

      const draft = await createExternalDraft(
        admin as unknown as DraftDbClient & TaintDbClient,
        {
          userId,
          agentId,
          connectionId,
          threadId: typeof body?.thread_id === "string" && body.thread_id.trim()
            ? assertUuid(body.thread_id)
            : null,
          provider,
          actionKind,
          title,
          summary,
          payload,
        },
      );

      return json(req, { ok: true, draft }, 201);
    }

    // 6. Execute approved draft (re-verifies SHA-256 version_hash via Wave 0)
    if (action === "execute_draft") {
      const draftId = assertUuid(body?.draft_id);
      const versionHash = typeof body?.version_hash === "string" ? body.version_hash.trim() : "";
      if (!versionHash) {
        return json(req, { error: "version_hash is required to execute a draft" }, 400);
      }
      const executed = await approveAndExecuteExternalDraft(admin as unknown as DraftDbClient, {
        userId,
        draftId,
        expectedVersionHash: versionHash,
        resolveExecutor: getRegisteredDraftExecutor,
      });
      return json(req, { ok: executed.status === "executed", draft: executed });
    }

    // 7. Resume a partially-posted failed X thread without double-posting
    if (action === "resume_failed_thread") {
      const draftId = assertUuid(body?.draft_id);
      const versionHash = typeof body?.version_hash === "string" ? body.version_hash.trim() : "";
      if (!versionHash) {
        return json(req, { error: "version_hash is required to resume a failed X thread" }, 400);
      }

      const { data: existing, error: fetchErr } = await admin
        .from("external_drafts")
        .select("*")
        .eq("id", draftId)
        .eq("user_id", userId)
        .maybeSingle();
      if (fetchErr) return json(req, { error: "Could not load draft" }, 503);
      if (!existing) return json(req, { error: "Draft not found" }, 404);

      const draft = existing as ExternalDraftRecord;
      if (draft.provider !== "x_threads" || draft.action_kind !== "publish_thread") {
        return json(req, { error: "Only X thread drafts support partial resume" }, 400);
      }
      if (draft.status !== "failed") {
        return json(req, { error: `Cannot resume draft in status '${draft.status}'` }, 409);
      }
      if (!draft.approved_version_hash || draft.approved_version_hash !== draft.version_hash) {
        return json(req, { error: "Draft was never approved at its current version hash" }, 409);
      }

      const check = await verifyDraftVersionHash(draft, versionHash);
      if (!check.valid) {
        return json(req, { error: "Draft version_hash mismatch", code: "draft_version_mismatch" }, 409);
      }

      // Atomically claim the failed draft into `executing` so concurrent resume
      // calls cannot double-post remaining tweets.
      const { data: claimed, error: claimErr } = await admin
        .from("external_drafts")
        .update({ status: "executing", updated_at: new Date().toISOString() })
        .eq("id", draft.id)
        .eq("user_id", userId)
        .eq("status", "failed")
        .eq("version_hash", check.computedHash)
        .eq("approved_version_hash", check.computedHash)
        .select("*")
        .maybeSingle();
      if (claimErr || !claimed) {
        return json(req, { error: "Thread resume already in progress or draft changed" }, 409);
      }

      let outcome: { ok: true; result: Record<string, unknown> } | { ok: false; error: string };
      try {
        outcome = await executeXThreadDraft({
          db: admin as unknown as DraftDbClient,
          userId,
          draft: claimed as ExternalDraftRecord,
        });
      } catch (execErr) {
        outcome = {
          ok: false,
          error: execErr instanceof Error ? execErr.message : "Unexpected error resuming X thread",
        };
      }
      const nowIso = new Date().toISOString();

      if (!outcome.ok) {
        const { data: failedRow } = await admin
          .from("external_drafts")
          .update({
            status: "failed",
            error_message: outcome.error.slice(0, 600),
            updated_at: nowIso,
          })
          .eq("id", draft.id)
          .eq("user_id", userId)
          .select("*")
          .maybeSingle();
        // Return HTTP 200 with `{ ok: false, error, draft }` (mirroring `ext-draft-action`)
        // so the UI receives the updated `draft.execution_result` with any newly posted IDs.
        return json(req, { ok: false, error: outcome.error, draft: failedRow ?? draft }, 200);
      }

      const { data: doneRow } = await admin
        .from("external_drafts")
        .update({
          status: "executed",
          execution_result: outcome.result,
          error_message: null,
          executed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", draft.id)
        .eq("user_id", userId)
        .select("*")
        .maybeSingle();

      return json(req, { ok: true, draft: doneRow ?? draft });
    }

    // 8. Zero-OAuth Substack published archive RSS read-sync
    if (action === "sync_substack_rss") {
      const pubUrl = typeof body?.publication_url === "string" ? body.publication_url.trim() : "";
      const synced = await syncSubstackPublishedFeed(pubUrl, { maxItems: 25 });
      if (!synced.ok) {
        return json(req, { error: synced.error }, synced.status);
      }
      const agentId = typeof body?.agent_id === "string" && body.agent_id.trim()
        ? body.agent_id.trim().slice(0, 120)
        : "luca";
      const taint = await recordUntrustedTaint(admin as unknown as TaintDbClient, {
        userId,
        agentId,
        sessionKey: typeof body?.thread_id === "string" && body.thread_id.trim()
          ? `thread:${body.thread_id.trim()}`
          : "global",
        sourceKind: "rss",
        sourceRef: synced.feed.finalUrl,
      });
      const wrappedItems = synced.feed.items.map((item) => ({
        guid: item.guid,
        title: item.title,
        link: item.link,
        published_at: item.publishedAt,
        untrusted_excerpt: wrapUntrustedExternal("rss", `${item.title}\n${item.description}`, {
          feed: synced.feed.title,
          guid: item.guid,
        }),
      }));
      return json(req, {
        ok: true,
        feed_title: synced.feed.title,
        feed_url: synced.feed.finalUrl,
        taint_recorded: taint.ok,
        items: wrappedItems,
      });
    }

    return json(req, { error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { error: err.message, code: err.code }, err.status);
    }
    console.error("[publish-dispatch] unexpected error:", err);
    return json(req, { error: err instanceof Error ? err.message : "Internal server error" }, 500);
  }
});

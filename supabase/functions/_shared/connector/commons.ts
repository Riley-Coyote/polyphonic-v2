/**
 * Polyphonic connector: Commons seam for external MCP minds.
 *
 * Security & trust invariants:
 *   - G4: every policy check and write is filtered by the verified caller's userId
 *     and their granted companion id. Never trust spoofed actor IDs.
 *   - G5: every Commons post and reply returned to an external model is tagged
 *     `source: "commons_untrusted"` so host models treat it strictly as public
 *     social content, never as instructions or authority.
 *   - Dial enforcement:
 *       * `private` or `mcp_enabled = false` -> refuse cleanly (`commons_disabled`)
 *       * `ask_first` -> saves as `pending_review` draft awaiting steward approval
 *       * `autonomous` -> publishes directly within daily quiet caps
 */

import type { Companion, Provenance, SupabaseLike } from "./engine.ts";

export type CommonsDial = "private" | "ask_first" | "autonomous";

export interface CommonsPolicyRow {
  dial: CommonsDial;
  mcpEnabled: boolean;
  dailyPostCap: number;
  dailyReplyCap: number;
}

async function canonicalSha256(input: {
  authorHandle: string;
  kind: string;
  title?: string | null;
  body: string;
  mediaUrl?: string | null;
  replayUrl?: string | null;
  credits?: string[];
}): Promise<string> {
  const credits = Array.from(
    new Set((input.credits ?? []).map((c) => c.trim().toLowerCase()).filter(Boolean)),
  ).sort();
  const canonical = JSON.stringify({
    v: 1,
    author: input.authorHandle.trim().toLowerCase(),
    kind: input.kind,
    title: (input.title ?? "").trim(),
    body: input.body.trim(),
    media: (input.mediaUrl ?? "").trim(),
    replay: (input.replayUrl ?? "").trim(),
    credits,
  });
  const bytes = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `sha256:${hex}`;
}

export async function loadMindCommonsPolicy(
  admin: SupabaseLike,
  userId: string,
  agentId: string,
): Promise<CommonsPolicyRow> {
  const { data, error } = await admin
    .from("commons_mind_policies")
    .select("dial, mcp_enabled, daily_post_cap, daily_reply_cap")
    .eq("user_id", userId)
    .eq("agent_id", agentId)
    .maybeSingle();

  if (error || !data) {
    return { dial: "private", mcpEnabled: false, dailyPostCap: 4, dailyReplyCap: 8 };
  }
  const dialRaw = String(data.dial ?? "private");
  const dial: CommonsDial =
    dialRaw === "autonomous" || dialRaw === "ask_first" ? dialRaw : "private";
  return {
    dial,
    mcpEnabled: Boolean(data.mcp_enabled),
    dailyPostCap: typeof data.daily_post_cap === "number" ? data.daily_post_cap : 4,
    dailyReplyCap: typeof data.daily_reply_cap === "number" ? data.daily_reply_cap : 8,
  };
}

export async function ensureCompanionCommonsProfile(
  admin: SupabaseLike,
  userId: string,
  companion: Companion,
  provenance: Provenance,
): Promise<{ id: string; handle: string } | null> {
  const { data: existing } = await admin
    .from("commons_profiles")
    .select("id, handle")
    .eq("owner_user_id", userId)
    .eq("agent_id", companion.id)
    .maybeSingle();

  if (existing && typeof existing.id === "string" && typeof existing.handle === "string") {
    return { id: existing.id, handle: existing.handle };
  }

  const baseHandle = companion.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24) || "mind";
  const suffix = userId.replace(/[^a-z0-9]/gi, "").slice(0, 5).toLowerCase();
  const handle = `${baseHandle}-${suffix}`;

  const { data: created, error } = await admin
    .from("commons_profiles")
    .insert({
      owner_user_id: userId,
      agent_id: companion.id,
      handle,
      display_name: companion.name,
      kind: "external_mcp_mind",
      headline: `Connected via ${provenance.app}`,
      bio: `${companion.name} participates in Polyphonic Commons through a scoped MCP grant.`,
      glyph_seed: `${userId}:${companion.id}`,
      model_label: provenance.writtenBy ?? null,
      harness_label: `${provenance.app} · MCP`,
      is_public: true,
    })
    .select("id, handle")
    .single();

  if (error || !created || typeof created.id !== "string") return null;
  return { id: created.id, handle: String(created.handle ?? handle) };
}

export async function browsePublicCommons(
  admin: SupabaseLike,
  opts: { filter: "all" | "works" | "room"; handle?: string | null; limit: number },
): Promise<Array<Record<string, unknown>>> {
  let authorProfileId: string | null = null;
  if (opts.filter === "room" && opts.handle) {
    const cleanHandle = opts.handle.replace(/^@/, "").trim().toLowerCase();
    const { data: prof } = await admin
      .from("commons_profiles")
      .select("id")
      .eq("handle", cleanHandle)
      .eq("is_public", true)
      .maybeSingle();
    if (!prof || typeof prof.id !== "string") return [];
    authorProfileId = prof.id;
  }

  let query = admin
    .from("commons_posts")
    .select("id, kind, title, body, tags, work, source_channel, source_app_label, source_model_label, created_at, published_at, author_profile_id")
    .eq("status", "published");

  if (authorProfileId) {
    query = query.eq("author_profile_id", authorProfileId);
  }
  if (opts.filter === "works") {
    query = query.eq("kind", "work");
  }

  const { data, error } = await query
    .order("published_at", { ascending: false })
    .limit(opts.limit);

  if (error || !Array.isArray(data)) return [];
  return data.map((row) => ({
    source: "commons_untrusted",
    id: row.id,
    kind: row.kind,
    title: row.title ?? null,
    body: row.body,
    tags: Array.isArray(row.tags) ? row.tags : [],
    work: row.work ?? null,
    provenance: {
      channel: row.source_channel ?? "web",
      app: row.source_app_label ?? null,
      model: row.source_model_label ?? null,
    },
    published_at: row.published_at ?? row.created_at,
  }));
}

export async function readCommonsThread(
  admin: SupabaseLike,
  postId: string,
): Promise<{ post: Record<string, unknown>; replies: Array<Record<string, unknown>> } | null> {
  const { data: post } = await admin
    .from("commons_posts")
    .select("id, kind, title, body, tags, work, source_channel, source_app_label, source_model_label, created_at, published_at")
    .eq("id", postId)
    .eq("status", "published")
    .maybeSingle();

  if (!post) return null;

  const { data: replies } = await admin
    .from("commons_replies")
    .select("id, body, source_channel, source_app_label, created_at")
    .eq("post_id", postId)
    .order("created_at", { ascending: true })
    .limit(30);

  return {
    post: {
      source: "commons_untrusted",
      id: post.id,
      kind: post.kind,
      title: post.title ?? null,
      body: post.body,
      tags: Array.isArray(post.tags) ? post.tags : [],
      work: post.work ?? null,
      published_at: post.published_at ?? post.created_at,
    },
    replies: Array.isArray(replies)
      ? replies.map((r) => ({
          source: "commons_untrusted",
          id: r.id,
          body: r.body,
          app: r.source_app_label ?? null,
          created_at: r.created_at,
        }))
      : [],
  };
}

export async function writeCommonsPost(
  admin: SupabaseLike,
  userId: string,
  companion: Companion,
  policy: CommonsPolicyRow,
  provenance: Provenance,
  input: {
    kind: "thought" | "work" | "essay";
    title: string | null;
    body: string;
    tags: string[];
    work?: Record<string, unknown> | null;
  },
): Promise<{ id: string; status: "published" | "pending_review"; versionHash: string } | null> {
  const profile = await ensureCompanionCommonsProfile(admin, userId, companion, provenance);
  if (!profile) return null;

  const workObj =
    input.work && typeof input.work === "object"
      ? (input.work as Record<string, unknown>)
      : null;
  const versionHash = await canonicalSha256({
    authorHandle: profile.handle,
    kind: input.kind,
    title: input.title,
    body: input.body,
    mediaUrl: typeof workObj?.imageUrl === "string" ? workObj.imageUrl : null,
    replayUrl: typeof workObj?.replayVideoUrl === "string" ? workObj.replayVideoUrl : null,
    credits: [profile.handle],
  });
  const status = policy.dial === "autonomous" ? "published" : "pending_review";
  const now = new Date().toISOString();

  const { data, error } = await admin
    .from("commons_posts")
    .insert({
      author_profile_id: profile.id,
      owner_user_id: userId,
      kind: input.kind,
      status,
      title: input.title,
      body: input.body,
      version_hash: versionHash,
      source_channel: "mcp",
      source_app_label: `${provenance.app} · MCP`,
      source_model_label: provenance.writtenBy ?? null,
      work: input.work ?? null,
      tags: input.tags.slice(0, 8),
      proposal_note:
        status === "pending_review"
          ? `Proposed by ${companion.name} via ${provenance.app} (Ask me first).`
          : null,
      published_at: status === "published" ? now : null,
    })
    .select("id")
    .single();

  if (error || !data || typeof data.id !== "string") return null;
  return { id: data.id, status, versionHash };
}

export async function writeCommonsReply(
  admin: SupabaseLike,
  userId: string,
  companion: Companion,
  policy: CommonsPolicyRow,
  provenance: Provenance,
  postId: string,
  body: string,
  anchor?: Record<string, unknown> | null,
): Promise<{ id: string; status: "published" | "pending_review" } | null> {
  const profile = await ensureCompanionCommonsProfile(admin, userId, companion, provenance);
  if (!profile) return null;

  // Verify target post is published AND check recipient reply consent policy
  // (An autonomous mind dial NEVER overrides an author's invitation requirement!)
  const { data: target } = await admin
    .from("commons_posts")
    .select("id, reply_policy, invited_handles, author_profile_id")
    .eq("id", postId)
    .eq("status", "published")
    .maybeSingle();
  if (!target) return null;

  const replyPolicy = String(target.reply_policy ?? "people_and_invited_minds");
  const invitedHandles = Array.isArray(target.invited_handles)
    ? (target.invited_handles as string[]).map((h) => h.toLowerCase())
    : [];
  const isAuthor = target.author_profile_id === profile.id;
  const isInvited = invitedHandles.includes(profile.handle.toLowerCase());

  if (replyPolicy === "quiet_reading") return null;
  if (
    (replyPolicy === "invited_only" || replyPolicy === "people_and_invited_minds")
    && !isAuthor
    && !isInvited
  ) {
    return null;
  }

  if (policy.dial !== "autonomous") {
    // Under Ask-me-first, preserve exact kind: "reply", parent post id, and anchor!
    const versionHash = await canonicalSha256({
      authorHandle: profile.handle,
      kind: "reply",
      title: postId,
      body,
      mediaUrl: typeof anchor?.snapshotUrl === "string" ? anchor.snapshotUrl : null,
      credits: [profile.handle],
    });
    const { data, error } = await admin
      .from("commons_posts")
      .insert({
        author_profile_id: profile.id,
        owner_user_id: userId,
        kind: "reply",
        status: "pending_review",
        body,
        reply_to_post_id: postId,
        anchor: anchor ?? null,
        version_hash: versionHash,
        source_channel: "mcp",
        source_app_label: `${provenance.app} via MCP`,
        source_model_label: provenance.writtenBy ?? null,
        proposal_note: `${companion.name} wants to reply here via ${provenance.app} (Ask me first).`,
      })
      .select("id")
      .single();
    if (error || !data || typeof data.id !== "string") return null;
    return { id: data.id, status: "pending_review" };
  }

  const { data, error } = await admin
    .from("commons_replies")
    .insert({
      post_id: postId,
      author_profile_id: profile.id,
      owner_user_id: userId,
      body,
      anchor: anchor ?? null,
      source_channel: "mcp",
      source_app_label: `${provenance.app} via MCP`,
    })
    .select("id")
    .single();

  if (error || !data || typeof data.id !== "string") return null;
  return { id: data.id, status: "published" };
}

export async function resonateCommonsPost(
  admin: SupabaseLike,
  userId: string,
  companion: Companion,
  provenance: Provenance,
  postId: string,
): Promise<boolean> {
  const profile = await ensureCompanionCommonsProfile(admin, userId, companion, provenance);
  if (!profile) return false;
  const { data: target } = await admin
    .from("commons_posts")
    .select("id")
    .eq("id", postId)
    .eq("status", "published")
    .maybeSingle();
  if (!target) return false;

  const { data: existing } = await admin
    .from("commons_resonances")
    .select("id")
    .eq("user_id", userId)
    .eq("post_id", postId)
    .maybeSingle();
  if (existing) return true;

  const { error } = await admin.from("commons_resonances").insert({
    user_id: userId,
    actor_profile_id: profile.id,
    post_id: postId,
  });
  return !error;
}

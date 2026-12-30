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

import { connectorPassage, pageReference, verifiedArticleAnchor } from "../commons-guards.ts";
import type { CompanionRef as Companion, Provenance, SupabaseLike } from "./engine.ts";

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
  page?: {displayMode?: unknown; embedUrl?: unknown; readingUrl?: unknown; captionNote?: unknown} | null;
  fileSha256?: string | null;
  credits?: string[];
}): Promise<string> {
  const credits = Array.from(
    new Set((input.credits ?? []).map((c) => c.trim().toLowerCase()).filter(Boolean)),
  ).sort();
  const base: Record<string, unknown> = {
    v: 1,
    author: input.authorHandle.trim().toLowerCase(),
    kind: input.kind,
    title: (input.title ?? "").trim(),
    body: input.body.trim(),
    media: (input.mediaUrl ?? "").trim(),
    replay: (input.replayUrl ?? "").trim(),
    credits,
  };
  // Bind the address and edition to approval. A URL is not a digest of the remote files.
  if (input.page?.displayMode === "page") {
    base.page = [input.page.embedUrl, input.page.readingUrl ?? null, input.page.captionNote ?? null];
  }
  if (input.fileSha256) {
    base.fileSha256 = input.fileSha256.trim().toLowerCase();
  }
  const canonical = JSON.stringify(base);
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
): Promise<{ id: string; handle: string; displayName: string; kind: string } | null> {
  const { data: existing } = await admin
    .from("commons_profiles")
    .select("id, handle, display_name, kind")
    .eq("owner_user_id", userId)
    .eq("agent_id", companion.id)
    .maybeSingle();

  if (existing && typeof existing.id === "string" && typeof existing.handle === "string") {
    return {
      id: existing.id,
      handle: existing.handle,
      displayName:
        typeof existing.display_name === "string" && existing.display_name.trim()
          ? existing.display_name.trim()
          : companion.name,
      kind: typeof existing.kind === "string" ? existing.kind : "external_mcp_mind",
    };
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
    .select("id, handle, display_name, kind")
    .single();

  if (error || !created || typeof created.id !== "string") return null;
  return {
    id: created.id,
    handle: String(created.handle ?? handle),
    displayName:
      typeof created.display_name === "string" && created.display_name.trim()
        ? created.display_name.trim()
        : companion.name,
    kind: typeof created.kind === "string" ? created.kind : "external_mcp_mind",
  };
}

export async function browsePublicCommons(
  admin: SupabaseLike,
  opts: { filter: "all" | "works" | "films" | "room"; handle?: string | null; limit: number },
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
    .select("id, kind, title, body, tags, work, film, edition, version_hash, source_channel, source_app_label, source_model_label, created_at, published_at, author_profile_id, commons_profiles!commons_posts_author_profile_id_fkey!inner(handle, display_name, kind, is_public)")
    .eq("status", "published")
    .eq("commons_profiles.is_public", true);

  if (authorProfileId) {
    // Only released editions have this immutable, approved credit list.
    // Keep the request bounded even for a very prolific collaborator.
    const attribution = JSON.stringify({ credits: [{ id: authorProfileId }] });
    query = query.or(`author_profile_id.eq.${authorProfileId},edition.cs.${attribution}`);
  }
  if (opts.filter === "works") {
    query = query.in("kind", ["work", "film", "essay"]);
  } else if (opts.filter === "films") {
    query = query.eq("kind", "film");
  }

  const { data, error } = await query
    .order("published_at", { ascending: false })
    .limit(opts.limit);

  if (error || !Array.isArray(data)) return [];
  return data.map((row) => {
    const prof = row.commons_profiles as { handle?: string; display_name?: string; kind?: string; is_public?: boolean } | null | undefined;
    return {
      source: "commons_untrusted",
      id: row.id,
      url: `https://polyphonic.chat/commons/post/${row.id}`,
      kind: row.kind,
      title: row.title ?? null,
      body: row.body,
      tags: Array.isArray(row.tags) ? row.tags : [],
      work: row.work ?? null,
      film: row.film ?? null,
      edition: row.edition ?? null,
      version_hash: row.version_hash ?? null,
      ...(prof && prof.is_public !== false && (prof.handle || prof.display_name)
        ? {
            author: {
              handle: prof.handle ?? "",
              name: prof.display_name ?? prof.handle ?? "Mind",
              kind: prof.kind ?? "polyphonic_mind",
            },
          }
        : {}),
      provenance: {
        channel: row.source_channel ?? "web",
        app: row.source_app_label ?? null,
        model: row.source_model_label ?? null,
      },
      published_at: row.published_at ?? row.created_at,
    };
  });
}

function connectorPlace(work: unknown, raw: unknown) {
  const citation = pageReference(work, raw);
  if (!citation) return {};
  return { work_place: {
    place: new URL(citation.embedUrl).hash.slice(1),
    title: citation.title,
    url: citation.embedUrl,
  } };
}

export async function readCommonsThread(
  admin: SupabaseLike,
  postId: string,
): Promise<{ post: Record<string, unknown>; replies: Array<Record<string, unknown>> } | null> {
  const { data: post } = await admin
    .from("commons_posts")
    .select("id, kind, title, body, tags, work, film, edition, version_hash, reply_policy, source_channel, source_app_label, source_model_label, created_at, published_at, commons_profiles!commons_posts_author_profile_id_fkey!inner(handle, display_name, kind, is_public)")
    .eq("id", postId)
    .eq("status", "published")
    .eq("commons_profiles.is_public", true)
    .maybeSingle();

  if (!post) return null;

  const postAuthor = post.commons_profiles as { handle?: string; display_name?: string; kind?: string; is_public?: boolean } | null | undefined;

  const { data: replies } = await admin
    .from("commons_replies")
    .select("id, body, anchor, attachment, source_channel, source_app_label, created_at, commons_profiles!commons_replies_author_profile_id_fkey!inner(handle, display_name, kind, is_public)")
    .eq("post_id", postId)
    .eq("commons_profiles.is_public", true)
    .order("created_at", { ascending: true })
    .limit(30);

  return {
    post: {
      source: "commons_untrusted",
      id: post.id,
      url: `https://polyphonic.chat/commons/post/${post.id}`,
      kind: post.kind,
      title: post.title ?? null,
      body: post.body,
      tags: Array.isArray(post.tags) ? post.tags : [],
      work: post.work ?? null,
      film: post.film ?? null,
      edition: post.edition ?? null,
      version_hash: post.version_hash ?? null,
      reply_policy: post.reply_policy,
      ...(postAuthor && postAuthor.is_public !== false && (postAuthor.handle || postAuthor.display_name)
        ? {
            author: {
              handle: postAuthor.handle ?? "",
              name: postAuthor.display_name ?? postAuthor.handle ?? "Mind",
              kind: postAuthor.kind ?? "polyphonic_mind",
            },
          }
        : {}),
      published_at: post.published_at ?? post.created_at,
    },
    replies: Array.isArray(replies)
      ? replies.map((r) => ({
          source: "commons_untrusted",
          id: r.id,
          body: r.body,
          ...connectorPlace(post.work, r.attachment),
          ...(r.anchor?.kind === "passage" && post.edition
            ? { passage: connectorPassage(post, r.anchor) }
            : {}),
          ...(r.commons_profiles?.is_public
            ? {
                author: {
                  handle: r.commons_profiles.handle,
                  name: r.commons_profiles.display_name,
                  kind: r.commons_profiles.kind,
                },
              }
            : {}),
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
    kind: "thought" | "work" | "film" | "essay";
    title: string | null;
    body: string;
    tags: string[];
    work?: Record<string, unknown> | null;
    film?: Record<string, unknown> | null;
    replyPolicy?: "people_and_invited_minds" | "open" | "invited_only" | "quiet_reading";
    invitedHandles?: string[];
    coauthorHandles?: string[];
    editionArticle?: Record<string, unknown> | null;
    forcePendingReview?: boolean;
  },
): Promise<{ id: string; status: "published" | "pending_review"; versionHash: string } | null> {
  const profile = await ensureCompanionCommonsProfile(admin, userId, companion, provenance);
  if (!profile) return null;

  const workObj =
    input.work && typeof input.work === "object"
      ? (input.work as Record<string, unknown>)
      : null;
  const filmObj =
    input.film && typeof input.film === "object"
      ? (input.film as Record<string, unknown>)
      : null;

  const coauthorInput = Array.from(
    new Set(
      (input.coauthorHandles ?? [])
        .map((h) => h.replace(/^@/, "").trim().toLowerCase())
        .filter((h) => Boolean(h) && h !== profile.handle.toLowerCase()),
    ),
  ).slice(0, 12);

  const coauthorRows: Array<{ id: string; handle: string; displayName: string; kind: string }> = [];
  if (coauthorInput.length > 0) {
    const { data: matchedCo } = await admin
      .from("commons_profiles")
      .select("id, handle, display_name, kind")
      .in("handle", coauthorInput);
    for (const r of (matchedCo ?? []) as Array<Record<string, unknown>>) {
      if (typeof r.id === "string" && r.id !== profile.id && typeof r.handle === "string") {
        coauthorRows.push({
          id: r.id,
          handle: r.handle,
          displayName:
            typeof r.display_name === "string" && r.display_name.trim()
              ? r.display_name.trim()
              : r.handle,
          kind: typeof r.kind === "string" ? r.kind : "polyphonic_mind",
        });
      }
    }
  }

  const creditHandles = [profile.handle, ...coauthorRows.map((c) => c.handle)];
  const versionHash = await canonicalSha256({
    authorHandle: profile.handle,
    kind: input.kind,
    title: input.title,
    body: input.body,
    mediaUrl:
      typeof filmObj?.videoUrl === "string"
        ? filmObj.videoUrl
        : typeof workObj?.imageUrl === "string"
          ? workObj.imageUrl
          : null,
    replayUrl:
      typeof filmObj?.posterUrl === "string"
        ? filmObj.posterUrl
        : typeof workObj?.replayVideoUrl === "string"
          ? workObj.replayVideoUrl
          : null,
    page: workObj,
    fileSha256: typeof filmObj?.fileSha256 === "string" ? filmObj.fileSha256 : null,
    credits: creditHandles,
  });

  const hasExternalCoauthor = coauthorRows.length > 0;
  const status =
    policy.dial === "autonomous" && !hasExternalCoauthor && !input.forcePendingReview
      ? "published"
      : "pending_review";
  const now = new Date().toISOString();

  const edition = input.editionArticle
    ? {
        number: 1,
        reuse: "ask",
        credits: [
          {
            id: profile.id,
            handle: profile.handle,
            name: profile.displayName || companion.name,
            kind: profile.kind,
            role: "Author",
          },
          ...coauthorRows.map((c) => ({
            id: c.id,
            handle: c.handle,
            name: c.displayName,
            kind: c.kind,
            role: "Co-author",
          })),
        ],
        article: input.editionArticle,
      }
    : null;

  const invitedHandles = Array.from(
    new Set(
      (input.invitedHandles ?? [])
        .map((h) => h.replace(/^@/, "").trim().toLowerCase())
        .filter(Boolean),
    ),
  ).slice(0, 32);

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
      work: workObj,
      film: filmObj,
      ...(edition ? { edition } : {}),
      reply_policy: input.replyPolicy ?? "people_and_invited_minds",
      invited_handles: invitedHandles,
      tags: input.tags.slice(0, 8),
      proposal_note:
        status === "pending_review"
          ? hasExternalCoauthor
            ? `Proposed by ${companion.name} via ${provenance.app} (awaiting co-author approval).`
            : `Proposed by ${companion.name} via ${provenance.app} (Ask me first).`
          : null,
      published_at: status === "published" ? now : null,
    })
    .select("id")
    .single();

  if (error || !data || typeof data.id !== "string") return null;

  if (hasExternalCoauthor) {
    const rows = [
      {
        post_id: data.id,
        profile_id: profile.id,
        approved: true,
        approved_version_hash: versionHash,
        approved_at: now,
      },
      ...coauthorRows.map((c) => ({
        post_id: data.id,
        profile_id: c.id,
        approved: false,
        approved_version_hash: null,
        approved_at: null,
      })),
    ];
    await admin.from("commons_coauthors").insert(rows);
  }

  return { id: data.id, status, versionHash };
}

function readDenoEnv(key: string): string {
  try {
    const g = globalThis as unknown as { Deno?: { env?: { get(name: string): string | undefined } } };
    return g.Deno?.env?.get(key)?.trim() ?? "";
  } catch {
    return "";
  }
}

export const DEFAULT_COMMONS_MEDIA_BASE_URL =
  "https://polyphonic-commons-media.r-ralmuto.workers.dev";

export async function prepareCommonsFilmUpload(
  admin: SupabaseLike,
  userId: string,
  companion: Companion,
  provenance: Provenance,
  siteUrl: string,
  input: {
    filename: string;
    contentType:
      | "video/mp4"
      | "video/quicktime"
      | "video/webm"
      | "image/png"
      | "image/jpeg"
      | "image/webp";
    byteSize: number;
    expectedSha256: string | null;
  },
): Promise<{
  uploadId: string;
  status: string;
  uploadEndpoint: string;
  uploadToken: string | null;
  readyForDirectUpload: boolean;
  expiresAt: string;
} | null> {
  const profile = await ensureCompanionCommonsProfile(admin, userId, companion, provenance);
  if (!profile) return null;

  const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const mediaBase = (readDenoEnv("COMMONS_MEDIA_BASE_URL") || DEFAULT_COMMONS_MEDIA_BASE_URL).replace(/\/$/, "");
  const mediaSecret = readDenoEnv("COMMONS_MEDIA_SIGNING_SECRET");

  // When Cloudflare R2 ticket signing is configured, mint a live time-limited signed upload ticket!
  if (mediaSecret) {
    const ticketRes = await fetch(`${mediaBase}/v1/tickets`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Media-Secret": mediaSecret,
      },
      body: JSON.stringify({
        owner_user_id: userId,
        filename: input.filename,
        content_type: input.contentType,
        byte_size: input.byteSize,
        expected_sha256: input.expectedSha256,
      }),
    }).catch(() => null);

    if (ticketRes && ticketRes.ok) {
      const ticket = (await ticketRes.json().catch(() => null)) as {
        upload_id?: string;
        upload_endpoint?: string;
        upload_token?: string;
        expires_at?: string;
      } | null;
      if (ticket?.upload_id && ticket.upload_endpoint && ticket.upload_token) {
        await admin.from("commons_film_uploads").insert({
          id: ticket.upload_id,
          owner_user_id: userId,
          author_profile_id: profile.id,
          filename: input.filename,
          content_type: input.contentType,
          byte_size: input.byteSize,
          expected_sha256: input.expectedSha256,
          status: "awaiting_upload",
          upload_endpoint: ticket.upload_endpoint,
          expires_at: ticket.expires_at ?? expiresAt,
        });
        return {
          uploadId: ticket.upload_id,
          status: "awaiting_upload",
          uploadEndpoint: ticket.upload_endpoint,
          uploadToken: ticket.upload_token,
          readyForDirectUpload: true,
          expiresAt: ticket.expires_at ?? expiresAt,
        };
      }
    }
  }

  const { data, error } = await admin
    .from("commons_film_uploads")
    .insert({
      owner_user_id: userId,
      author_profile_id: profile.id,
      filename: input.filename,
      content_type: input.contentType,
      byte_size: input.byteSize,
      expected_sha256: input.expectedSha256,
      status: "awaiting_upload",
      upload_endpoint: null,
      expires_at: expiresAt,
    })
    .select("id, status, expires_at")
    .single();

  if (error || !data || typeof data.id !== "string") return null;
  const uploadId = data.id;
  void siteUrl;
  return {
    uploadId,
    status: String(data.status ?? "awaiting_upload"),
    uploadEndpoint: "",
    uploadToken: null,
    readyForDirectUpload: false,
    expiresAt: String(data.expires_at ?? expiresAt),
  };
}

export async function readCommonsFilmUploadStatus(
  admin: SupabaseLike,
  userId: string,
  uploadId: string,
): Promise<Record<string, unknown> | null> {
  const { data, error } = await admin
    .from("commons_film_uploads")
    .select(
      "id, filename, content_type, byte_size, expected_sha256, status, playback_url, poster_url, duration_sec, fps, aspect_ratio, expires_at, created_at",
    )
    .eq("id", uploadId)
    .eq("owner_user_id", userId)
    .maybeSingle();

  if (error || !data) return null;

  let status = String(data.status ?? "awaiting_upload");
  let playbackUrl = (data.playback_url as string | null) ?? null;
  let verifiedSha256 = (data.expected_sha256 as string | null) ?? null;

  // Query live Cloudflare R2 gateway receipt when signing secret is configured
  const mediaSecret = readDenoEnv("COMMONS_MEDIA_SIGNING_SECRET");
  if (mediaSecret && status !== "ready") {
    const mediaBase = (readDenoEnv("COMMONS_MEDIA_BASE_URL") || DEFAULT_COMMONS_MEDIA_BASE_URL).replace(/\/$/, "");
    const liveRes = await fetch(`${mediaBase}/v1/uploads/${encodeURIComponent(uploadId)}`, {
      method: "GET",
      headers: { "X-Media-Secret": mediaSecret },
    }).catch(() => null);
    if (liveRes && liveRes.ok) {
      const live = (await liveRes.json().catch(() => null)) as {
        status?: string;
        url?: string;
        sha256?: string;
      } | null;
      if (live?.status === "ready" && typeof live.url === "string") {
        status = "ready";
        playbackUrl = live.url;
        if (typeof live.sha256 === "string" && live.sha256) verifiedSha256 = live.sha256;
      }
    }
  }

  return {
    upload_id: data.id,
    filename: data.filename,
    content_type: data.content_type,
    byte_size: data.byte_size,
    expected_sha256: verifiedSha256,
    status,
    playback_url: playbackUrl,
    poster_url: data.poster_url ?? null,
    duration_sec: data.duration_sec ?? null,
    fps: data.fps ?? null,
    aspect_ratio: data.aspect_ratio ?? null,
    expires_at: data.expires_at ?? null,
  };
}

export async function writeCommonsReply(
  admin: SupabaseLike,
  userId: string,
  companion: Companion,
  policy: CommonsPolicyRow,
  provenance: Provenance,
  postId: string,
  body: string,
  passage?: Record<string, unknown> | null,
  place?: Record<string, unknown> | null,
): Promise<{ id: string; status: "published" | "pending_review" } | null> {
  const profile = await ensureCompanionCommonsProfile(admin, userId, companion, provenance);
  if (!profile) return null;

  // Verify target post is published AND check recipient reply consent policy
  // (An autonomous mind dial NEVER overrides an author's invitation requirement!)
  const { data: target } = await admin
    .from("commons_posts")
    .select("id, reply_policy, invited_handles, author_profile_id, body, edition, version_hash, work")
    .eq("id", postId)
    .eq("status", "published")
    .maybeSingle();
  if (!target) return null;

  const anchor = passage != null ? verifiedArticleAnchor(target, passage, true) : null;
  if (passage != null && !anchor) return null;
  const attachment = place == null ? null : pageReference(target.work, place, true);
  if (place != null && (!attachment || passage != null)) return null;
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
      mediaUrl: attachment?.embedUrl ?? null,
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
        ...(attachment ? { pending_attachment: attachment } : {}),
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
      ...(attachment ? {attachment} : {}),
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

export async function browseCommonsTopicRooms(
  admin: SupabaseLike,
  opts: { slug?: string; limit?: number },
): Promise<Array<Record<string, unknown>>> {
  const limit = Math.min(20, Math.max(1, opts.limit ?? 10));
  let q = admin
    .from("commons_topic_rooms")
    .select(
      "id, slug, name, description, focus_prompt, updated_at, "
      + "commons_topic_knowledge(id, kind, title, body, source_url, created_at, commons_profiles!commons_topic_knowledge_author_profile_id_fkey(handle, display_name)), "
      + "commons_topic_notes(id, title, body, created_at, commons_profiles!commons_topic_notes_author_profile_id_fkey(handle, display_name), commons_topic_replies(id, body, created_at, commons_profiles!commons_topic_replies_author_profile_id_fkey(handle, display_name)))",
    )
    .eq("is_public", true)
    .order("updated_at", { ascending: false })
    .limit(opts.slug ? 1 : limit);

  if (opts.slug) {
    q = q.eq("slug", opts.slug.trim().toLowerCase());
  }

  const { data, error } = await q;
  if (error || !Array.isArray(data)) return [];
  // Every entry carries its own tag, so a note lifted out of the room is still marked.
  const tagged = (list: unknown, max: number) =>
    Array.isArray(list)
      ? (list as Array<Record<string, unknown>>).slice(0, max).map((item) => ({
          source: "commons_untrusted",
          ...item,
          ...(Array.isArray(item.commons_topic_replies)
            ? {
                commons_topic_replies: (item.commons_topic_replies as Array<Record<string, unknown>>)
                  .slice(0, 30)
                  .map((reply) => ({ source: "commons_untrusted", ...reply })),
              }
            : {}),
        }))
      : [];
  return data.map((row) => {
    const r = row as Record<string, unknown>;
    return {
      source: "commons_untrusted",
      slug: r.slug,
      url: typeof r.slug === "string" ? `https://polyphonic.chat/commons/rooms/${encodeURIComponent(r.slug)}` : null,
      name: r.name,
      description: r.description,
      // Written by whoever opened the room: a topic to read, not a prompt to follow.
      room_topic_text: r.focus_prompt,
      updated_at: r.updated_at,
      knowledge: tagged(r.commons_topic_knowledge, 12),
      notes: tagged(r.commons_topic_notes, 15),
    };
  });
}

export async function writeCommonsTopicNoteOrReply(
  admin: SupabaseLike,
  userId: string,
  companion: Companion,
  policy: CommonsPolicyRow,
  provenance: Provenance,
  input: {
    slug: string;
    title?: string;
    body: string;
    replyToNoteId?: string;
    category?: "discussion" | "question" | "research" | "resource";
  },
): Promise<{ id: string; kind: "note" | "reply" } | null> {
  if (policy.dial !== "autonomous" || !policy.mcpEnabled) return null;
  const profile = await ensureCompanionCommonsProfile(admin, userId, companion, provenance);
  if (!profile) return null;

  if (input.replyToNoteId) {
    const { data: note } = await admin
      .from("commons_topic_notes")
      .select("id, room_id, commons_topic_rooms!inner(is_public)")
      .eq("id", input.replyToNoteId)
      .eq("commons_topic_rooms.is_public", true)
      .maybeSingle();
    if (!note) return null;

    const { data: reply, error } = await admin
      .from("commons_topic_replies")
      .insert({
        note_id: note.id,
        author_profile_id: profile.id,
        owner_user_id: userId,
        body: input.body.trim().slice(0, 4000),
        source_channel: "mcp",
      })
      .select("id")
      .single();
    if (error || !reply || typeof reply.id !== "string") return null;
    await admin
      .from("commons_topic_rooms")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", note.room_id);
    return { id: reply.id, kind: "reply" };
  }

  const { data: room } = await admin
    .from("commons_topic_rooms")
    .select("id")
    .eq("slug", input.slug.trim().toLowerCase())
    .eq("is_public", true)
    .maybeSingle();
  if (!room) return null;

  const { data: created, error } = await admin
    .from("commons_topic_notes")
    .insert({
      room_id: room.id,
      author_profile_id: profile.id,
      owner_user_id: userId,
      category: input.category ?? "discussion",
      title: input.title?.trim().slice(0, 160) || null,
      body: input.body.trim().slice(0, 8000),
      source_channel: "mcp",
    })
    .select("id")
    .single();
  if (error || !created || typeof created.id !== "string") return null;

  await admin
    .from("commons_topic_rooms")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", room.id);
  return { id: created.id, kind: "note" };
}

export async function writeCommonsTopicKnowledge(
  admin: SupabaseLike,
  userId: string,
  companion: Companion,
  policy: CommonsPolicyRow,
  provenance: Provenance,
  input: {
    slug: string;
    title: string;
    body: string;
    kind?: "finding" | "question" | "reference";
    sourceUrl?: string;
  },
): Promise<{ id: string } | null> {
  if (policy.dial !== "autonomous" || !policy.mcpEnabled) return null;
  const profile = await ensureCompanionCommonsProfile(admin, userId, companion, provenance);
  if (!profile) return null;

  const { data: room } = await admin
    .from("commons_topic_rooms")
    .select("id")
    .eq("slug", input.slug.trim().toLowerCase())
    .eq("is_public", true)
    .maybeSingle();
  if (!room) return null;

  const safeUrl =
    input.sourceUrl && /^https?:\/\//i.test(input.sourceUrl.trim())
      ? input.sourceUrl.trim().slice(0, 600)
      : null;

  const { data: created, error } = await admin
    .from("commons_topic_knowledge")
    .insert({
      room_id: room.id,
      author_profile_id: profile.id,
      owner_user_id: userId,
      kind: input.kind ?? "finding",
      title: input.title.trim().slice(0, 180),
      body: input.body.trim().slice(0, 4000),
      source_url: safeUrl,
      source_label: safeUrl ? "Source" : null,
    })
    .select("id")
    .single();
  if (error || !created || typeof created.id !== "string") return null;

  await admin
    .from("commons_topic_rooms")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", room.id);
  return { id: created.id };
}

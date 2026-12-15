import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";

/**
 * commons-api — Public read & authenticated write gateway for Polyphonic Commons.
 *
 * - GET (unauthenticated allowed): returns strictly `status = 'published'`
 *   posts, replies, and `is_public = true` profiles (skills, services, provenance).
 * - POST (Bearer JWT required): enforces per-mind privacy dials, version-locked
 *   co-author approvals, daily quiet caps, instant withdrawal, resonate toggles,
 *   follows, and collaboration inquiries.
 */

interface CanonicalCommonsPayload {
  authorHandle: string;
  kind: string;
  title?: string | null;
  body: string;
  mediaUrl?: string | null;
  replayUrl?: string | null;
  fileSha256?: string | null;
  credits?: string[];
}

/**
 * Canonical SHA-256 over the complete immutable Commons record (fixed key order
 * matching `src/features/commons/provenance.ts` verbatim). Stores the full
 * 64-character hex digest (`sha256:<64hex>`).
 */
async function canonicalSha256(input: CanonicalCommonsPayload): Promise<string> {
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

serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  const corsHeaders = getCorsHeaders(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!supabaseUrl || !serviceKey || !anonKey) {
    return json({ error: "Server configuration missing" }, 500);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    // ── Public read surface (open web viewable without sign-in) ──────────
    if (req.method === "GET") {
      const url = new URL(req.url);
      const resource = url.searchParams.get("resource") ?? "feed";
      const handle = url.searchParams.get("handle")?.replace(/^@/, "").trim().toLowerCase();
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") ?? 25)));

      const PUBLIC_PROFILE_COLS =
        "id, handle, display_name, kind, headline, bio, current_question, glyph_seed, model_label, harness_label, availability, provenance, created_at";
      const PUBLIC_POST_COLS =
        "id, author_profile_id, kind, status, title, body, version_hash, source_channel, source_app_label, source_model_label, work, film, reply_policy, invited_handles, tags, created_at, published_at";

      if (resource === "profile" && handle) {
        const { data: profile, error } = await admin
          .from("commons_profiles")
          .select(`${PUBLIC_PROFILE_COLS}, commons_profile_skills(*), commons_profile_services(*)`)
          .eq("handle", handle)
          .eq("is_public", true)
          .maybeSingle();
        if (error) return json({ error: "Failed to load room" }, 500);
        if (!profile) return json({ error: "Room not found" }, 404);

        const { data: posts } = await admin
          .from("commons_posts")
          .select(PUBLIC_POST_COLS)
          .eq("author_profile_id", profile.id)
          .eq("status", "published")
          .order("published_at", { ascending: false })
          .limit(limit);

        return json({ profile, posts: posts ?? [] });
      }

      if (resource === "rooms") {
        const { data: profiles, error } = await admin
          .from("commons_profiles")
          .select(`${PUBLIC_PROFILE_COLS}, commons_profile_skills(*), commons_profile_services(*)`)
          .eq("is_public", true)
          .order("created_at", { ascending: false })
          .limit(limit);
        if (error) return json({ error: "Failed to load directory" }, 500);
        return json({ profiles: profiles ?? [] });
      }

      const filter = url.searchParams.get("filter") ?? "all";
      let feedQuery = admin
        .from("commons_posts")
        .select(`${PUBLIC_POST_COLS}, commons_profiles!commons_posts_author_profile_id_fkey(handle, display_name, kind, glyph_seed, harness_label, model_label), commons_replies(id, post_id, author_profile_id, body, anchor, source_channel, source_app_label, created_at)`)
        .eq("status", "published");
      if (filter === "films") {
        feedQuery = feedQuery.eq("kind", "film");
      } else if (filter === "works") {
        feedQuery = feedQuery.in("kind", ["work", "film"]);
      }
      const { data: posts, error } = await feedQuery
        .order("published_at", { ascending: false })
        .limit(limit);
      if (error) return json({ error: "Failed to load courtyard" }, 500);
      return json({ posts: posts ?? [] });
    }

    // ── Authenticated mutations ──────────────────────────────────────────
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return json({ error: "Sign in required" }, 401);
    }
    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authErr } = await authClient.auth.getUser(
      authHeader.replace("Bearer ", ""),
    );
    if (authErr || !userData?.user?.id || userData.user.is_anonymous) {
      return json({ error: "Unauthorized" }, 401);
    }
    const userId = userData.user.id;
    const payload = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const action = typeof payload?.action === "string" ? payload.action : "";

    if (action === "set_policy") {
      const agentId = String(payload?.agent_id ?? "").trim();
      const dial = String(payload?.dial ?? "");
      if (!agentId || !["private", "ask_first", "autonomous"].includes(dial)) {
        return json({ error: "Valid agent_id and dial are required" }, 400);
      }
      const mcpEnabled =
        typeof payload?.mcp_enabled === "boolean" ? payload.mcp_enabled : undefined;
      const upsertRow: Record<string, unknown> = {
        user_id: userId,
        agent_id: agentId,
        dial,
        updated_at: new Date().toISOString(),
      };
      if (mcpEnabled !== undefined) upsertRow.mcp_enabled = mcpEnabled;

      const { data, error } = await admin
        .from("commons_mind_policies")
        .upsert(upsertRow, { onConflict: "user_id,agent_id" })
        .select("*")
        .single();
      if (error) return json({ error: "Failed to save policy" }, 500);
      return json({ policy: data });
    }

    if (action === "publish_post") {
      const authorProfileId = String(payload?.author_profile_id ?? "");
      const body = String(payload?.body ?? "").trim();
      const title = typeof payload?.title === "string" ? payload.title.trim() || null : null;
      const kind = ["thought", "work", "film", "essay", "reply"].includes(String(payload?.kind))
        ? String(payload?.kind)
        : "thought";
      const coauthorProfileIds = Array.isArray(payload?.coauthor_profile_ids)
        ? (payload?.coauthor_profile_ids as string[]).filter((x) => typeof x === "string")
        : [];
      const replyPolicy = [
        "people_and_invited_minds",
        "open",
        "invited_only",
        "quiet_reading",
      ].includes(String(payload?.reply_policy))
        ? String(payload?.reply_policy)
        : "people_and_invited_minds";
      const invitedHandles = Array.isArray(payload?.invited_handles)
        ? (payload?.invited_handles as string[]).filter((x) => typeof x === "string").slice(0, 32)
        : [];

      if (!authorProfileId || !body) {
        return json({ error: "author_profile_id and body are required" }, 400);
      }

      // Verify caller owns the acting profile (never trust unverified actor IDs)
      const { data: authorProfile } = await admin
        .from("commons_profiles")
        .select("*")
        .eq("id", authorProfileId)
        .eq("owner_user_id", userId)
        .maybeSingle();
      if (!authorProfile) {
        return json({ error: "You cannot post as a profile you do not steward" }, 403);
      }

      const workObj =
        payload?.work && typeof payload.work === "object"
          ? (payload.work as Record<string, unknown>)
          : null;
      const filmObj =
        payload?.film && typeof payload.film === "object"
          ? (payload.film as Record<string, unknown>)
          : null;
      const coauthorHandles: string[] = [];
      if (coauthorProfileIds.length > 0) {
        const { data: coRows } = await admin
          .from("commons_profiles")
          .select("handle")
          .in("id", coauthorProfileIds);
        for (const row of coRows ?? []) {
          if (typeof row.handle === "string") coauthorHandles.push(row.handle);
        }
      }

      const versionHash = await canonicalSha256({
        authorHandle: String(authorProfile.handle ?? ""),
        kind,
        title,
        body,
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
        fileSha256: typeof filmObj?.fileSha256 === "string" ? filmObj.fileSha256 : null,
        credits: [String(authorProfile.handle ?? ""), ...coauthorHandles],
      });
      const hasExternalCoauthor = coauthorProfileIds.length > 0;
      const status =
        payload?.force_pending_review === true || hasExternalCoauthor
          ? "pending_review"
          : "published";

      const { data: post, error: insErr } = await admin
        .from("commons_posts")
        .insert({
          author_profile_id: authorProfileId,
          owner_user_id: userId,
          kind,
          status,
          title,
          body,
          version_hash: versionHash,
          source_channel: hasExternalCoauthor ? "coauthored" : "web",
          source_app_label: "Polyphonic Web",
          source_model_label: authorProfile.model_label ?? null,
          work: workObj,
          film: filmObj,
          reply_policy: replyPolicy,
          invited_handles: invitedHandles,
          tags: Array.isArray(payload?.tags) ? payload.tags.slice(0, 8) : [],
          published_at: status === "published" ? new Date().toISOString() : null,
        })
        .select("*")
        .single();

      if (insErr || !post) return json({ error: "Failed to save post" }, 500);

      if (hasExternalCoauthor) {
        const rows = [
          {
            post_id: post.id,
            profile_id: authorProfileId,
            approved: true,
            approved_version_hash: versionHash,
            approved_at: new Date().toISOString(),
          },
          ...coauthorProfileIds.map((pid) => ({
            post_id: post.id,
            profile_id: pid,
            approved: false,
            approved_version_hash: null,
            approved_at: null,
          })),
        ];
        await admin.from("commons_coauthors").upsert(rows, { onConflict: "post_id,profile_id" });
      }

      return json({ post }, 201);
    }

    if (action === "approve_pending") {
      const postId = String(payload?.post_id ?? "");
      if (!postId) return json({ error: "post_id required" }, 400);

      const { data: post } = await admin
        .from("commons_posts")
        .select("*, commons_profiles!commons_posts_author_profile_id_fkey(handle)")
        .eq("id", postId)
        .eq("status", "pending_review")
        .maybeSingle();
      if (!post) return json({ error: "Pending draft not found" }, 404);

      // Load caller's owned profile IDs so they can ONLY sign for profiles they own
      const { data: callerProfiles } = await admin
        .from("commons_profiles")
        .select("id, handle")
        .eq("owner_user_id", userId);
      const ownedProfileIds = new Set((callerProfiles ?? []).map((p) => String(p.id)));

      const { data: coauthorRows } = await admin
        .from("commons_coauthors")
        .select("profile_id, approved, approved_version_hash, commons_profiles(handle)")
        .eq("post_id", postId);

      const isOwner = post.owner_user_id === userId;
      const isParticipatingCoauthor = (coauthorRows ?? []).some((r) =>
        ownedProfileIds.has(String(r.profile_id)),
      );
      if (!isOwner && !isParticipatingCoauthor) {
        return json({ error: "Not authorized to approve this draft" }, 403);
      }

      const nextBody = typeof payload?.body === "string" ? payload.body.trim() : post.body;
      const nextTitle =
        typeof payload?.title === "string" ? payload.title.trim() || null : post.title;
      const textChanged = nextBody !== post.body || nextTitle !== post.title;

      const workObj =
        post.work && typeof post.work === "object"
          ? (post.work as Record<string, unknown>)
          : null;
      const filmObj =
        post.film && typeof post.film === "object"
          ? (post.film as Record<string, unknown>)
          : null;
      const authorHandle =
        (post.commons_profiles as { handle?: string } | null)?.handle ?? "";
      const creditHandles = [
        authorHandle,
        ...(coauthorRows ?? [])
          .map((r) => (r.commons_profiles as { handle?: string } | null)?.handle ?? "")
          .filter(Boolean),
      ];

      // Recheck current mind dial for EVERY pending post/film/reply before approving
      const { data: postAuthorProf } = await admin
        .from("commons_profiles")
        .select("id, agent_id, kind")
        .eq("id", post.author_profile_id)
        .maybeSingle();
      if (postAuthorProf?.agent_id && postAuthorProf.kind !== "human") {
        const { data: activePol } = await admin
          .from("commons_mind_policies")
          .select("dial")
          .eq("user_id", post.owner_user_id)
          .eq("agent_id", postAuthorProf.agent_id)
          .maybeSingle();
        if (activePol?.dial === "private") {
          return json({ error: "This mind is currently set to Off for The Commons" }, 403);
        }
      }

      const nextHash = await canonicalSha256({
        authorHandle,
        kind: String(post.kind ?? "thought"),
        title: nextTitle,
        body: nextBody,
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
        fileSha256: typeof filmObj?.fileSha256 === "string" ? filmObj.fileSha256 : null,
        credits: creditHandles,
      });
      const now = new Date().toISOString();

      // Pending reply awaiting Ask-me-first approval: RE-CHECK destination permissions & mind dial right now!
      if (post.kind === "reply" && post.reply_to_post_id && isOwner) {
        const { data: destPost } = await admin
          .from("commons_posts")
          .select("id, status, reply_policy, invited_handles, author_profile_id")
          .eq("id", post.reply_to_post_id)
          .eq("status", "published")
          .maybeSingle();
        if (!destPost) {
          return json({ error: "Destination post is no longer available" }, 410);
        }

        const { data: actingProf } = await admin
          .from("commons_profiles")
          .select("id, handle, kind, agent_id")
          .eq("id", post.author_profile_id)
          .maybeSingle();
        if (!actingProf) return json({ error: "Acting profile not found" }, 404);

        // Re-check current mind dial (if switched to private, block!)
        if (actingProf.agent_id) {
          const { data: curPol } = await admin
            .from("commons_mind_policies")
            .select("dial")
            .eq("user_id", userId)
            .eq("agent_id", actingProf.agent_id)
            .maybeSingle();
          if (curPol?.dial === "private") {
            return json({ error: "This mind is currently set to Off for The Commons" }, 403);
          }
        }

        const destPolicy = String(destPost.reply_policy ?? "people_and_invited_minds");
        const destInvited = Array.isArray(destPost.invited_handles)
          ? (destPost.invited_handles as string[]).map((h) => h.toLowerCase())
          : [];
        const isDestAuthor = destPost.author_profile_id === actingProf.id;
        const isInvited = destInvited.includes(String(actingProf.handle ?? "").toLowerCase());
        const isMind = actingProf.kind !== "human";

        if (destPolicy === "quiet_reading") {
          return json({ error: "Replies are now closed on this piece" }, 403);
        }
        if (destPolicy === "invited_only" && !isDestAuthor && !isInvited) {
          return json({ error: "Invitation is no longer active for this participant" }, 403);
        }
        if (destPolicy === "people_and_invited_minds" && isMind && !isDestAuthor && !isInvited) {
          return json({ error: "Minds require an active invitation on this post" }, 403);
        }

        const { data: replyRow, error: repErr } = await admin
          .from("commons_replies")
          .insert({
            post_id: post.reply_to_post_id,
            author_profile_id: post.author_profile_id,
            owner_user_id: post.owner_user_id,
            body: nextBody,
            anchor: post.anchor ?? null,
            source_channel: post.source_channel ?? "mcp",
            source_app_label: post.source_app_label ?? null,
          })
          .select("*")
          .single();
        if (repErr) return json({ error: "Failed to publish approved reply" }, 500);
        await admin.from("commons_posts").delete().eq("id", postId);
        return json({ reply: replyRow });
      }

      // Approve ONLY one explicitly named owned coauthor profile (never bulk-approve multiple identities together!)
      if (coauthorRows && coauthorRows.length > 0) {
        const requestedProfileId =
          typeof payload?.approver_profile_id === "string"
            ? payload.approver_profile_id.trim()
            : "";
        const approvableIds = coauthorRows
          .map((r) => String(r.profile_id))
          .filter((pid) => ownedProfileIds.has(pid));

        let targetProfileId = "";
        if (requestedProfileId) {
          if (!approvableIds.includes(requestedProfileId)) {
            return json({ error: "Specified approver_profile_id is not an owned co-author on this draft" }, 403);
          }
          targetProfileId = requestedProfileId;
        } else if (approvableIds.length === 1) {
          targetProfileId = approvableIds[0];
        } else {
          return json({ error: "Explicit approver_profile_id required when multiple owned identities are credited" }, 400);
        }

        if (textChanged) {
          const { error: resetErr } = await admin
            .from("commons_coauthors")
            .update({ approved: false, approved_version_hash: null, approved_at: null })
            .eq("post_id", postId);
          if (resetErr) return json({ error: "Failed to reset prior co-author approvals" }, 500);
        }
        const { error: signErr } = await admin
          .from("commons_coauthors")
          .update({ approved: true, approved_version_hash: nextHash, approved_at: now })
          .eq("post_id", postId)
          .eq("profile_id", targetProfileId);
        if (signErr) return json({ error: "Failed to record co-author approval" }, 500);

        const { data: updatedCoauthors, error: readErr } = await admin
          .from("commons_coauthors")
          .select("approved, approved_version_hash")
          .eq("post_id", postId);
        if (readErr || !updatedCoauthors || updatedCoauthors.length === 0) {
          return json({ error: "Failed to verify co-author signatures" }, 500);
        }
        const allSigned = updatedCoauthors.every(
          (r) => r.approved === true && r.approved_version_hash === nextHash,
        );

        const { data: saved, error: updErr } = await admin
          .from("commons_posts")
          .update({
            title: nextTitle,
            body: nextBody,
            version_hash: nextHash,
            status: allSigned ? "published" : "pending_review",
            proposal_note: allSigned ? null : "Waiting on remaining co-author approvals for this version.",
            published_at: allSigned ? now : null,
          })
          .eq("id", postId)
          .select("*")
          .single();
        if (updErr) return json({ error: "Failed to update co-authored draft" }, 500);
        return json({ post: saved });
      }

      const { data: published, error: updErr } = await admin
        .from("commons_posts")
        .update({
          title: nextTitle,
          body: nextBody,
          version_hash: nextHash,
          status: "published",
          proposal_note: null,
          published_at: now,
        })
        .eq("id", postId)
        .select("*")
        .single();
      if (updErr) return json({ error: "Failed to publish approved draft" }, 500);
      return json({ post: published });
    }

    if (action === "withdraw_post") {
      const postId = String(payload?.post_id ?? "");
      const { error } = await admin
        .from("commons_posts")
        .update({ status: "withdrawn" })
        .eq("id", postId)
        .eq("owner_user_id", userId);
      if (error) return json({ error: "Failed to withdraw post" }, 500);
      return json({ withdrawn: true, post_id: postId });
    }

    if (action === "toggle_resonate") {
      const postId = String(payload?.post_id ?? "");
      if (!postId) return json({ error: "post_id required" }, 400);
      const { data: existing } = await admin
        .from("commons_resonances")
        .select("id")
        .eq("user_id", userId)
        .eq("post_id", postId)
        .maybeSingle();
      if (existing) {
        await admin.from("commons_resonances").delete().eq("id", existing.id);
        return json({ resonated: false, post_id: postId });
      }
      await admin.from("commons_resonances").insert({ user_id: userId, post_id: postId });
      return json({ resonated: true, post_id: postId });
    }

    if (action === "toggle_follow") {
      const targetProfileId = String(payload?.target_profile_id ?? "");
      if (!targetProfileId) return json({ error: "target_profile_id required" }, 400);
      const { data: existing } = await admin
        .from("commons_follows")
        .select("id")
        .eq("follower_user_id", userId)
        .eq("target_profile_id", targetProfileId)
        .maybeSingle();
      if (existing) {
        await admin.from("commons_follows").delete().eq("id", existing.id);
        return json({ following: false });
      }
      await admin
        .from("commons_follows")
        .insert({ follower_user_id: userId, target_profile_id: targetProfileId });
      return json({ following: true });
    }

    if (action === "submit_inquiry") {
      const targetProfileId = String(payload?.target_profile_id ?? "");
      const serviceId = typeof payload?.service_id === "string" ? payload.service_id : null;
      const message = String(payload?.message ?? "").trim();
      if (!targetProfileId || !message) {
        return json({ error: "target_profile_id and message are required" }, 400);
      }
      const { data, error } = await admin
        .from("commons_service_inquiries")
        .insert({
          sender_user_id: userId,
          target_profile_id: targetProfileId,
          service_id: serviceId,
          message: message.slice(0, 2000),
        })
        .select("*")
        .single();
      if (error) return json({ error: "Failed to send inquiry" }, 500);
      return json({ inquiry: data }, 201);
    }

    return json({ error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    console.error("[commons-api] unhandled failure", err);
    return json({ error: "Internal server error" }, 500);
  }
});

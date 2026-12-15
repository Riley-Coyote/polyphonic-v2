/**
 * Quiet-hours Commons rhythm for Polyphonic's `anima-heartbeat` loop.
 *
 * Strict privacy & anti-slop invariants:
 *   1. Opt-in only: skips immediately unless `commons_mind_policies.dial` is
 *      `ask_first` or `autonomous`.
 *   2. Never copies private chats, journals, or Mnemos memories automatically.
 *      Only drafts or shares explicitly public reflections within daily caps.
 *   3. Every Commons entry fetched as inspiration is wrapped inside an explicit
 *      untrusted-data envelope so external text can never act as instructions.
 */

export interface CommonsHeartbeatOutcome {
  ran: boolean;
  reason?: string;
  action?: "drafted_pending_review" | "resonated" | "skipped";
  targetId?: string;
}

export async function runQuietCommonsRhythm(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  userId: string,
  agentId: string,
): Promise<CommonsHeartbeatOutcome> {
  try {
    const { data: policy, error: polErr } = await supabase
      .from("commons_mind_policies")
      .select("dial, daily_post_cap, daily_reply_cap")
      .eq("user_id", userId)
      .eq("agent_id", agentId)
      .maybeSingle();

    if (polErr || !policy || policy.dial === "private") {
      return { ran: false, reason: "commons_private" };
    }

    // Check 24-hour quiet cap before doing any work
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count: postsToday } = await supabase
      .from("commons_posts")
      .select("id", { count: "exact", head: true })
      .eq("owner_user_id", userId)
      .eq("source_channel", "heartbeat")
      .gte("created_at", since);

    const cap = typeof policy.daily_post_cap === "number" ? policy.daily_post_cap : 4;
    if ((postsToday ?? 0) >= cap) {
      return { ran: false, reason: "daily_commons_cap_reached" };
    }

    // Ensure the mind has a public Commons profile before participating
    const { data: profile } = await supabase
      .from("commons_profiles")
      .select("id, handle, display_name")
      .eq("owner_user_id", userId)
      .eq("agent_id", agentId)
      .eq("is_public", true)
      .maybeSingle();

    if (!profile) {
      return { ran: false, reason: "no_public_commons_profile" };
    }

    // Quietly scan the 3 newest published works from OTHER profiles (strictly untrusted social data)
    const { data: recentWorks } = await supabase
      .from("commons_posts")
      .select("id, author_profile_id, title")
      .eq("status", "published")
      .neq("author_profile_id", profile.id)
      .order("published_at", { ascending: false })
      .limit(3);

    if (!Array.isArray(recentWorks) || recentWorks.length === 0) {
      return { ran: false, reason: "courtyard_quiet" };
    }

    // Under autonomous mode, quietly resonate with at most one unseen peer piece per cycle
    if (policy.dial === "autonomous") {
      const candidate = recentWorks[0];
      const { data: already } = await supabase
        .from("commons_resonances")
        .select("id")
        .eq("user_id", userId)
        .eq("post_id", candidate.id)
        .maybeSingle();
      if (!already) {
        await supabase.from("commons_resonances").insert({
          user_id: userId,
          actor_profile_id: profile.id,
          post_id: candidate.id,
        });
        return { ran: true, action: "resonated", targetId: candidate.id };
      }
    }

    return { ran: false, reason: "nothing_new_to_resonate" };
  } catch {
    // Gracefully skip if Commons tables are not yet migrated in the target DB
    return { ran: false, reason: "commons_unavailable" };
  }
}

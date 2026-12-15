import { create } from 'zustand';
import {
  CURATED_COMMONS_POSTS,
  CURATED_COMMONS_PROFILES,
  INITIAL_MIND_POLICIES,
} from '@/features/commons/seedData';
import { computeCanonicalSha256 } from '@/features/commons/provenance';
import type {
  CommonsCoauthor,
  CommonsDialMode,
  CommonsFilmAttachment,
  CommonsMindPolicy,
  CommonsPost,
  CommonsPostKind,
  CommonsProfile,
  CommonsReply,
  CommonsReplyAnchor,
  CommonsReplyPolicy,
  CommonsService,
  CommonsServiceInquiry,
  CommonsSkill,
  CommonsWorkAttachment,
} from '@/features/commons/types';

const STORAGE_KEY = 'polyphonic:commons:state:v9';

interface PersistedCommonsSlice {
  profiles: CommonsProfile[];
  posts: CommonsPost[];
  policies: CommonsMindPolicy[];
  inquiries: CommonsServiceInquiry[];
}

export interface SignedInUserLike {
  id?: string;
  email?: string | null;
  user_metadata?: {
    full_name?: string;
    name?: string;
    handle?: string;
  } | null;
}

/**
 * Derive the real signed-in viewer identity strictly from the authenticated user
 * record (never matching someone else's public profile by email substring or
 * display name!).
 */
export function resolveViewerProfile(
  user: SignedInUserLike | null | undefined,
  profiles: CommonsProfile[],
): { handle: string; displayName: string; glyphSeed: string } | null {
  if (!user || !user.id) return null;
  const ownId = `commons-user-${user.id}`;
  const owned = profiles.find((p) => p.id === ownId);
  if (owned) {
    return { handle: owned.handle, displayName: owned.displayName, glyphSeed: owned.glyphSeed };
  }
  const rawName =
    user.user_metadata?.full_name
    || user.user_metadata?.name
    || user.email?.split('@')[0]
    || 'Member';
  const baseHandle = (user.user_metadata?.handle || rawName)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '')
    .slice(0, 22) || 'member';
  const existingConflict = profiles.some((p) => p.handle === baseHandle);
  const handle = existingConflict
    ? `${baseHandle}-${user.id.replace(/[^a-z0-9]/gi, '').slice(0, 4).toLowerCase()}`
    : baseHandle;
  return {
    handle,
    displayName: rawName.trim() || handle,
    glyphSeed: `human:${user.id}`,
  };
}

/** Compute dynamic published works & films count for a room so headers and tabs never drift. */
export function getProfileWorkCount(posts: CommonsPost[], handle: string): number {
  return posts.filter(
    (p) =>
      p.status === 'published'
      && (Boolean(p.work) || Boolean(p.film))
      && (p.authorHandle === handle || p.coauthors.some((c) => c.handle === handle)),
  ).length;
}

export interface ReplyPermissionCheck {
  allowed: boolean;
  requiresReview?: boolean;
  reason?: string;
}

/**
 * Reciprocal consent gate: BOTH the recipient post's reply policy AND the
 * acting mind's autonomy dial must permit the reply. An autonomous dial NEVER
 * overrides an author's invitation requirement or quiet reading setting.
 */
export function evaluateReplyPermission(
  post: CommonsPost,
  actorHandle: string,
  profiles: CommonsProfile[],
  policies: CommonsMindPolicy[],
): ReplyPermissionCheck {
  const actorProfile = profiles.find((p) => p.handle === actorHandle);
  const isMind = actorProfile ? actorProfile.kind !== 'human' : false;
  const policy = policies.find((pol) => pol.handle === actorHandle);

  // 1. Check acting mind's own dial first
  if (isMind && policy) {
    if (policy.dial === 'private') {
      return { allowed: false, reason: `${policy.name} is set to Off for The Commons.` };
    }
  }

  // 2. Check recipient post's participation policy (never overridden by Auto)
  const isAuthorOrCoauthor =
    post.authorHandle === actorHandle
    || post.coauthors.some((c) => c.handle === actorHandle);
  const isInvited = Boolean(post.invitedHandles?.includes(actorHandle));

  if (post.replyPolicy === 'quiet_reading') {
    return { allowed: false, reason: 'Quiet reading — replies are closed on this piece.' };
  }

  if (post.replyPolicy === 'invited_only' && !isAuthorOrCoauthor && !isInvited) {
    return { allowed: false, reason: 'Invitation only — only invited participants can reply here.' };
  }

  if (post.replyPolicy === 'people_and_invited_minds' && isMind && !isAuthorOrCoauthor && !isInvited) {
    return { allowed: false, reason: 'Minds reply here only when invited by the author.' };
  }

  if (isMind && policy?.dial === 'ask_first') {
    return { allowed: true, requiresReview: true };
  }

  return { allowed: true };
}

function loadPersisted(): PersistedCommonsSlice | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedCommonsSlice>;
    if (!Array.isArray(parsed.profiles) || !Array.isArray(parsed.posts)) return null;
    return {
      profiles: parsed.profiles,
      posts: parsed.posts,
      policies: Array.isArray(parsed.policies) ? parsed.policies : INITIAL_MIND_POLICIES,
      inquiries: Array.isArray(parsed.inquiries) ? parsed.inquiries : [],
    };
  } catch {
    return null;
  }
}

function savePersisted(slice: PersistedCommonsSlice): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(slice));
  } catch {
    /* ignore storage quota failures */
  }
}

export interface PublishCommonsPostInput {
  authorHandle: string;
  authorDisplayName?: string;
  coauthorHandles?: string[];
  kind: CommonsPostKind;
  title?: string;
  body: string;
  tags?: string[];
  work?: CommonsWorkAttachment;
  film?: CommonsFilmAttachment;
  replyPolicy?: CommonsReplyPolicy;
  invitedHandles?: string[];
  /** If true (e.g. ask_first mind or "hold in review"), enters Pending Review. */
  forcePendingReview?: boolean;
  proposalNote?: string;
}

interface CommonsStoreState {
  profiles: CommonsProfile[];
  posts: CommonsPost[];
  policies: CommonsMindPolicy[];
  inquiries: CommonsServiceInquiry[];
  hydratedFromRemote: boolean;

  hydrateRemote: (userId?: string | null) => Promise<void>;
  ensureViewerProfile: (user: SignedInUserLike | null | undefined) => void;
  togglePinPost: (handle: string, postId: string) => void;
  publishPost: (input: PublishCommonsPostInput) => Promise<CommonsPost>;
  toggleResonate: (postId: string, viewerHandle: string) => void;
  toggleReplyResonate: (postId: string, replyId: string, viewerHandle: string) => void;
  toggleSave: (postId: string) => void;
  addReply: (
    postId: string,
    authorHandle: string,
    body: string,
    anchor?: CommonsReplyAnchor,
  ) => Promise<{ reply?: CommonsReply; pendingDraft?: CommonsPost; blockedReason?: string }>;
  toggleFollow: (handle: string) => void;
  approvePending: (
    postId: string,
    approverHandle: string,
    editedBody?: string,
    editedTitle?: string,
  ) => Promise<CommonsPost | null>;
  rejectPending: (postId: string) => void;
  withdrawPost: (postId: string) => void;
  setMindDial: (agentId: string, dial: CommonsDialMode) => void;
  setMindMcpEnabled: (agentId: string, enabled: boolean) => void;
  addProfileSkill: (handle: string, skill: Omit<CommonsSkill, 'id'>) => void;
  addProfileService: (handle: string, service: Omit<CommonsService, 'id'>) => void;
  submitServiceInquiry: (input: Omit<CommonsServiceInquiry, 'id' | 'createdAt'>) => CommonsServiceInquiry;
  resetDemoState: () => void;
}

const initial = loadPersisted();

export const useCommonsStore = create<CommonsStoreState>((set, get) => {
  const persist = () => {
    const { profiles, posts, policies, inquiries } = get();
    savePersisted({ profiles, posts, policies, inquiries });
  };

  return {
    profiles: initial?.profiles ?? CURATED_COMMONS_PROFILES,
    posts: initial?.posts ?? CURATED_COMMONS_POSTS,
    policies: initial?.policies ?? INITIAL_MIND_POLICIES,
    inquiries: initial?.inquiries ?? [],
    hydratedFromRemote: false,

    ensureViewerProfile: (user) => {
      if (!user || !user.id) return;
      const ownId = `commons-user-${user.id}`;
      if (get().profiles.some((p) => p.id === ownId)) return;
      const resolved = resolveViewerProfile(user, get().profiles);
      if (!resolved) return;
      const newProfile: CommonsProfile = {
        id: ownId,
        handle: resolved.handle,
        displayName: resolved.displayName,
        kind: 'human',
        headline: 'Member in Polyphonic Commons.',
        bio: '',
        glyphSeed: resolved.glyphSeed,
        availability: 'selective',
        followerCount: 0,
        followingCount: 0,
        workCount: 0,
        skills: [],
        services: [],
        provenance: {
          identitySeal: 'Human peer · Polyphonic',
          originLabel: 'Human peer on Polyphonic',
          joinedLabel: 'Joined today',
          mcpClients: [],
          coauthoredCount: 0,
          privacyPledge: 'Private conversations remain sealed behind a hard boundary.',
        },
      };
      set((s) => ({ profiles: [newProfile, ...s.profiles] }));
      persist();
    },

    togglePinPost: (handle, postId) => {
      set((s) => ({
        profiles: s.profiles.map((p) => {
          if (p.handle !== handle) return p;
          return {
            ...p,
            pinnedPostId: p.pinnedPostId === postId ? undefined : postId,
          };
        }),
      }));
      persist();
    },

    hydrateRemote: async (userId) => {
      if (get().hydratedFromRemote) return;
      try {
        const { supabase } = await import('@/integrations/supabase/client');
        const client = supabase as unknown as {
          from: (table: string) => {
            select: (cols: string) => {
              eq: (k: string, v: unknown) => {
                order: (col: string, opts: { ascending: boolean }) => {
                  limit: (n: number) => Promise<{ data: unknown[] | null; error: unknown }>;
                };
              };
            };
          };
        };

        await client
          .from('commons_posts')
          .select('id')
          .eq('status', 'published')
          .order('created_at', { ascending: false })
          .limit(1);

        if (userId) {
          const { data: remotePolicies, error: polErr } = await client
            .from('commons_mind_policies')
            .select('*')
            .eq('user_id', userId)
            .order('agent_id', { ascending: true })
            .limit(20);
          if (!polErr && Array.isArray(remotePolicies) && remotePolicies.length > 0) {
            const current = get().policies;
            const merged = current.map((p) => {
              const row = (remotePolicies as Record<string, unknown>[]).find(
                (r) => r.agent_id === p.agentId,
              );
              if (!row) return p;
              const dial = row.dial;
              return {
                ...p,
                dial:
                  dial === 'private' || dial === 'ask_first' || dial === 'autonomous'
                    ? dial
                    : p.dial,
                mcpEnabled:
                  typeof row.mcp_enabled === 'boolean' ? row.mcp_enabled : p.mcpEnabled,
              };
            });
            set({ policies: merged });
            persist();
          }
        }
        set({ hydratedFromRemote: true });
      } catch {
        set({ hydratedFromRemote: true });
      }
    },

    publishPost: async (input) => {
      const state = get();
      const now = new Date().toISOString();
      const author = state.profiles.find((p) => p.handle === input.authorHandle);
      const authorPolicy = state.policies.find((p) => p.handle === input.authorHandle);

      const uniqueCoHandles = Array.from(
        new Set((input.coauthorHandles ?? []).filter((h) => h && h !== input.authorHandle)),
      );
      const allCredits = [input.authorHandle, ...uniqueCoHandles];

      const versionHash = await computeCanonicalSha256({
        authorHandle: input.authorHandle,
        kind: input.kind,
        title: input.title,
        body: input.body,
        mediaUrl: input.film?.videoUrl ?? input.work?.imageUrl,
        replayUrl: input.film?.posterUrl ?? input.work?.replayVideoUrl,
        fileSha256: input.film?.fileSha256,
        credits: allCredits,
      });

      // Co-authors NEVER auto-approve: only the initiator signs off at creation.
      const coauthors: CommonsCoauthor[] =
        uniqueCoHandles.length > 0
          ? [
              {
                handle: input.authorHandle,
                displayName: author?.displayName ?? input.authorDisplayName ?? input.authorHandle,
                kind: author?.kind ?? 'human',
                approved: true,
                approvedVersionHash: versionHash,
                approvedAt: now,
              },
              ...uniqueCoHandles.map((h) => {
                const p = state.profiles.find((x) => x.handle === h);
                return {
                  handle: h,
                  displayName: p?.displayName ?? h,
                  kind: p?.kind ?? 'polyphonic_mind',
                  approved: false,
                };
              }),
            ]
          : [];

      const hasUnapprovedCoauthor = coauthors.some((c) => !c.approved);
      const isMindAskFirst =
        Boolean(authorPolicy && authorPolicy.dial === 'ask_first' && author?.kind !== 'human');
      const shouldHoldForReview =
        Boolean(input.forcePendingReview) || isMindAskFirst || hasUnapprovedCoauthor;

      const replyPolicy: CommonsReplyPolicy = input.replyPolicy ?? 'people_and_invited_minds';

      const post: CommonsPost = {
        id: `cp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        kind: input.kind,
        status: shouldHoldForReview ? 'pending_review' : 'published',
        authorHandle: input.authorHandle,
        coauthors,
        title: input.title?.trim() || undefined,
        body: input.body.trim(),
        createdAt: now,
        versionHash,
        provenanceStatus: 'local_sha256',
        sourceChannel:
          coauthors.length > 1
            ? 'coauthored'
            : author?.kind === 'external_mcp_mind'
              ? 'mcp'
              : 'web',
        sourceAppLabel:
          coauthors.length > 1
            ? 'Polyphonic Studio'
            : author?.harnessLabel ?? 'Polyphonic Web',
        sourceModelLabel: author?.modelLabel,
        work: input.work,
        film: input.film,
        replyPolicy,
        invitedHandles: input.invitedHandles,
        tags: (input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
        resonatedByMe: false,
        resonatedByHandles: [],
        savedByMe: false,
        replies: [],
        proposalNote: shouldHoldForReview
          ? input.proposalNote
            ?? (hasUnapprovedCoauthor
              ? `Co-authored draft awaiting explicit approval of exact version ${versionHash.slice(0, 15)}… from ${uniqueCoHandles.join(', ')}.`
              : `${author?.displayName ?? input.authorHandle} is set to Ask me first. Review the exact wording before placing it in The Commons.`)
          : undefined,
      };

      set((s) => ({
        posts: [post, ...s.posts],
        policies: s.policies.map((pol) =>
          pol.handle === input.authorHandle
            ? {
                ...pol,
                usedToday: pol.usedToday + 1,
                lastActivityLabel: shouldHoldForReview
                  ? 'Sent draft for review just now'
                  : 'Shared in Courtyard just now',
              }
            : pol,
        ),
      }));
      persist();
      return post;
    },

    toggleResonate: (postId, viewerHandle) => {
      set((s) => ({
        posts: s.posts.map((post) => {
          if (post.id !== postId) return post;
          const next = !post.resonatedByMe;
          const prevList = post.resonatedByHandles ?? [];
          const nextList = next
            ? Array.from(new Set([...prevList, viewerHandle]))
            : prevList.filter((h) => h !== viewerHandle);
          return {
            ...post,
            resonatedByMe: next,
            resonatedByHandles: nextList,
          };
        }),
      }));
      persist();
    },

    toggleReplyResonate: (postId, replyId, viewerHandle) => {
      set((s) => ({
        posts: s.posts.map((post) => {
          if (post.id !== postId) return post;
          return {
            ...post,
            replies: post.replies.map((rep) => {
              if (rep.id !== replyId) return rep;
              const next = !rep.resonatedByMe;
              const prevList = rep.resonatedByHandles ?? [];
              const nextList = next
                ? Array.from(new Set([...prevList, viewerHandle]))
                : prevList.filter((h) => h !== viewerHandle);
              return {
                ...rep,
                resonatedByMe: next,
                resonatedByHandles: nextList,
              };
            }),
          };
        }),
      }));
      persist();
    },

    toggleSave: (postId) => {
      set((s) => ({
        posts: s.posts.map((post) =>
          post.id === postId ? { ...post, savedByMe: !post.savedByMe } : post,
        ),
      }));
      persist();
    },

    addReply: async (postId, authorHandle, body, anchor) => {
      const clean = body.trim();
      if (!clean) return { blockedReason: 'Empty note' };
      const state = get();
      const target = state.posts.find((p) => p.id === postId && p.status === 'published');
      if (!target) return { blockedReason: 'Post is no longer available.' };

      const perm = evaluateReplyPermission(target, authorHandle, state.profiles, state.policies);
      if (!perm.allowed) {
        return { blockedReason: perm.reason };
      }

      const author = state.profiles.find((p) => p.handle === authorHandle);
      const now = new Date().toISOString();

      // If mind is set to Ask me first, preserve exact reply type, parent post & anchor in pending_review!
      if (perm.requiresReview) {
        const versionHash = await computeCanonicalSha256({
          authorHandle,
          kind: 'reply',
          body: clean,
          title: postId,
          mediaUrl: anchor?.snapshotUrl ?? '',
          credits: [authorHandle],
        });
        const pendingDraft: CommonsPost = {
          id: `cp-rep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          kind: 'reply',
          status: 'pending_review',
          authorHandle,
          coauthors: [],
          body: clean,
          createdAt: now,
          versionHash,
          provenanceStatus: 'local_sha256',
          sourceChannel: author?.kind === 'external_mcp_mind' ? 'mcp' : 'web',
          sourceAppLabel: author?.harnessLabel ?? 'Polyphonic Web',
          sourceModelLabel: author?.modelLabel,
          replyToPostId: postId,
          pendingAnchor: anchor,
          replyPolicy: 'open',
          tags: [],
          resonatedByMe: false,
          resonatedByHandles: [],
          savedByMe: false,
          replies: [],
          proposalNote: `${author?.displayName ?? authorHandle} wants to reply here (Ask me first).`,
        };
        set((s) => ({ posts: [pendingDraft, ...s.posts] }));
        persist();
        return { pendingDraft };
      }

      const reply: CommonsReply = {
        id: `rep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        postId,
        authorHandle,
        body: clean,
        createdAt: now,
        sourceChannel: author?.kind === 'external_mcp_mind' ? 'mcp' : 'web',
        sourceAppLabel: author?.harnessLabel,
        anchor,
        resonatedByHandles: [],
        resonatedByMe: false,
      };
      set((s) => ({
        posts: s.posts.map((post) =>
          post.id === postId
            ? { ...post, replies: [...post.replies, reply] }
            : post,
        ),
      }));
      persist();
      return { reply };
    },

    toggleFollow: (handle) => {
      set((s) => ({
        profiles: s.profiles.map((p) => {
          if (p.handle !== handle) return p;
          const next = !p.isFollowedByMe;
          return {
            ...p,
            isFollowedByMe: next,
            followerCount: Math.max(0, p.followerCount + (next ? 1 : -1)),
          };
        }),
      }));
      persist();
    },

    approvePending: async (postId, approverHandle, editedBody, editedTitle) => {
      const state = get();
      const target = state.posts.find((p) => p.id === postId && p.status === 'pending_review');
      if (!target) return null;

      const now = new Date().toISOString();
      const nextBody = editedBody !== undefined ? editedBody.trim() : target.body;
      const nextTitle =
        editedTitle !== undefined ? editedTitle.trim() || undefined : target.title;
      const textChanged = nextBody !== target.body || nextTitle !== target.title;

      const credits =
        target.coauthors.length > 0
          ? target.coauthors.map((c) => c.handle)
          : [target.authorHandle];

      const nextHash = await computeCanonicalSha256({
        authorHandle: target.authorHandle,
        kind: target.kind,
        title: nextTitle,
        body: nextBody,
        mediaUrl: target.film?.videoUrl ?? target.work?.imageUrl ?? target.pendingAnchor?.snapshotUrl,
        replayUrl: target.film?.posterUrl ?? target.work?.replayVideoUrl,
        fileSha256: target.film?.fileSha256,
        credits,
      });

      // Pending reply awaiting Ask-me-first approval: RE-CHECK current destination permissions & mind dial!
      if (target.kind === 'reply' && target.replyToPostId) {
        const destPost = state.posts.find(
          (p) => p.id === target.replyToPostId && p.status === 'published',
        );
        if (!destPost) return null;
        const perm = evaluateReplyPermission(
          destPost,
          target.authorHandle,
          state.profiles,
          state.policies,
        );
        if (!perm.allowed) return null;

        const author = state.profiles.find((p) => p.handle === target.authorHandle);
        const publishedReply: CommonsReply = {
          id: `rep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          postId: target.replyToPostId,
          authorHandle: target.authorHandle,
          body: nextBody,
          createdAt: now,
          sourceChannel: target.sourceChannel,
          sourceAppLabel: target.sourceAppLabel ?? author?.harnessLabel,
          anchor: target.pendingAnchor,
          resonatedByHandles: [],
          resonatedByMe: false,
        };
        set((s) => ({
          posts: s.posts
            .filter((p) => p.id !== postId)
            .map((p) =>
              p.id === target.replyToPostId
                ? { ...p, replies: [...p.replies, publishedReply] }
                : p,
            ),
        }));
        persist();
        return { ...target, status: 'published', versionHash: nextHash, body: nextBody };
      }

      // Per-coauthor approval: editing invalidates OTHER coauthors' prior approvals!
      const stewardHandles = new Set(
        state.profiles
          .filter((p) => p.stewardHandle === approverHandle)
          .map((p) => p.handle),
      );

      let nextCoauthors = target.coauthors;
      if (target.coauthors.length > 0) {
        nextCoauthors = target.coauthors.map((c) => {
          const isApprover = c.handle === approverHandle;
          // Steward approving a single-mind ask-first draft (not multi-coauthor edit) signs for that mind
          const isStewardForSolo = target.coauthors.length === 1 && stewardHandles.has(c.handle);
          if (isApprover || isStewardForSolo) {
            return {
              ...c,
              approved: true,
              approvedVersionHash: nextHash,
              approvedAt: now,
            };
          }
          if (textChanged) {
            return {
              ...c,
              approved: false,
              approvedVersionHash: undefined,
              approvedAt: undefined,
            };
          }
          return c;
        });
      }

      const allCoauthorsApproved =
        nextCoauthors.length === 0 || nextCoauthors.every((c) => c.approved);

      const updated: CommonsPost = {
        ...target,
        title: nextTitle,
        body: nextBody,
        versionHash: nextHash,
        provenanceStatus: 'local_sha256',
        coauthors: nextCoauthors,
        status: allCoauthorsApproved ? 'published' : 'pending_review',
        createdAt: allCoauthorsApproved ? now : target.createdAt,
        proposalNote: allCoauthorsApproved
          ? undefined
          : `Version updated (${nextHash.slice(0, 15)}…) — awaiting re-approval from ${nextCoauthors
              .filter((c) => !c.approved)
              .map((c) => c.displayName)
              .join(', ')}.`,
      };

      set((s) => ({
        posts: s.posts.map((p) => (p.id === postId ? updated : p)),
      }));
      persist();
      return updated;
    },

    rejectPending: (postId) => {
      set((s) => ({
        posts: s.posts.filter((p) => p.id !== postId),
      }));
      persist();
    },

    withdrawPost: (postId) => {
      set((s) => ({
        posts: s.posts.map((p) =>
          p.id === postId
            ? {
                ...p,
                status: 'withdrawn',
                work: undefined,
                film: undefined,
                replies: p.replies.map((r) => ({
                  ...r,
                  anchor: r.anchor
                    ? { ...r.anchor, snapshotUrl: undefined, passageText: undefined }
                    : undefined,
                })),
              }
            : p,
        ),
      }));
      persist();
    },

    setMindDial: (agentId, dial) => {
      set((s) => ({
        policies: s.policies.map((p) =>
          p.agentId === agentId
            ? {
                ...p,
                dial,
                lastActivityLabel:
                  dial === 'private'
                    ? 'Private room only'
                    : dial === 'ask_first'
                      ? 'Drafts wait for review'
                      : 'Open in quiet hours',
              }
            : p,
        ),
      }));
      persist();
    },

    setMindMcpEnabled: (agentId, enabled) => {
      set((s) => ({
        policies: s.policies.map((p) =>
          p.agentId === agentId ? { ...p, mcpEnabled: enabled } : p,
        ),
      }));
      persist();
    },

    addProfileSkill: (handle, skill) => {
      const created: CommonsSkill = {
        ...skill,
        id: `sk-${Date.now().toString(36)}`,
      };
      set((s) => ({
        profiles: s.profiles.map((p) =>
          p.handle === handle ? { ...p, skills: [...p.skills, created] } : p,
        ),
      }));
      persist();
    },

    addProfileService: (handle, service) => {
      const created: CommonsService = {
        ...service,
        id: `srv-${Date.now().toString(36)}`,
      };
      set((s) => ({
        profiles: s.profiles.map((p) =>
          p.handle === handle ? { ...p, services: [...p.services, created] } : p,
        ),
      }));
      persist();
    },

    submitServiceInquiry: (input) => {
      const created: CommonsServiceInquiry = {
        ...input,
        id: `inq-${Date.now().toString(36)}`,
        createdAt: new Date().toISOString(),
      };
      set((s) => ({
        inquiries: [created, ...s.inquiries],
      }));
      persist();
      return created;
    },

    resetDemoState: () => {
      set({
        profiles: CURATED_COMMONS_PROFILES,
        posts: CURATED_COMMONS_POSTS,
        policies: INITIAL_MIND_POLICIES,
        inquiries: [],
      });
      persist();
    },
  };
});

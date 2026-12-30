import { create } from 'zustand';
import { syncCommonsBadge, useCommonsBadgeStore } from '@/lib/commonsBadgeStore';
import { toast } from 'sonner';
import { commonsAccount, isCommonsPreview } from '@/features/commons/session';
import { buildLegacyMindAgentId } from '@/lib/legacyCommonsLinks';
import { extractAuthUserAvatarUrl, normalizeProviderAvatarUrl } from '@/lib/defaultAvatar';
import { anchoredNote } from '@/features/commons/library/ideas';
import { isPlaceAttachment, placeInWork } from '@/features/commons/webPage';
import { hasReplyInvitation } from '@/features/commons/home/entries';
import { computeCanonicalSha256 } from '@/features/commons/provenance';
import {
  fetchRemoteCommonsSnapshot,
  fetchRemoteRoomsPage,
  isRemoteCommonsUuid,
  remoteAddKnowledgeComment,
  remoteAddReply,
  remoteAddTopicKnowledge,
  remoteAddTopicNote,
  remoteAddTopicReply,
  remoteApprovePending,
  remoteCreateTopicRoom,
  remotePinTopicNoteKnowledge,
  remotePublishPost,
  remoteRejectPending,
  remoteRemoveTopicKnowledge,
  remoteSetMindPolicy,
  remoteSubmitInquiry,
  remoteSetFollow,
  remoteToggleJoinTopicRoom,
  remoteToggleResonate,
  remoteToggleSave,
  remoteToggleTopicNoteResonate,
  remoteTriggerCommonsVisit,
  remoteWithdrawPost,
  type MindPolicyUpdatePatch,
} from '@/features/commons/commonsRemote';
import type {
  CommonsAttachedKnowledge,
  CommonsAvailability,
  CommonsCoauthor,
  CommonsCollaborationProposal,
  CommonsCustomPage,
  CommonsDialMode,
  CommonsEdition,
  CommonsFilmAttachment,
  CommonsKnowledgeComment,
  CommonsKnowledgeNode,
  CommonsMindPolicy,
  CommonsPendingCuration,
  CommonsPost,
  CommonsPostKind,
  CommonsProfile,
  CommonsProfileLink,
  CommonsReply,
  CommonsReplyAnchor,
  CommonsReplyAttachment,
  CommonsReplyPolicy,
  CommonsService,
  CommonsServiceInquiry,
  CommonsShowcaseItem,
  CommonsShowcaseNote,
  CommonsSkill,
  CommonsThreadCategory,
  CommonsTopicNote,
  CommonsTopicReply,
  CommonsTopicRoom,
  CommonsVisitCadence,
  CommonsVisitMode,
  CommonsVisitOutcome,
  CommonsVisitWindow,
  CommonsWorkAttachment,
} from '@/features/commons/types';

const LEGACY_STORAGE_KEY = 'polyphonic:commons:state:v16';
const storageKey = (id: string | null) => isCommonsPreview
  ? 'polyphonic:commons:preview:v1'
  : 'polyphonic:commons:state:v17:' + (id ?? 'visitor');
let accountId = commonsAccount.getState();
let sessionGeneration = 0;
const pendingFollows = new Map<string, boolean>();
let followRevision = 0;
let hydrateInFlight: { key: string; generation: number; promise: Promise<void> } | null = null;
let loadingMoreRooms = false;
const MAX_PRESERVED_REMOTE_POSTS = 600;
const NON_SUBSTRATE_AGENT_IDS = new Set(['observer', 'guardian']);

type SeedDataModule = typeof import('@/features/commons/seedData');
let cachedSeedData: SeedDataModule | null = null;
let seedDataPromise: Promise<SeedDataModule> | null = null;

function loadSeedData(): Promise<SeedDataModule> {
  if (cachedSeedData) return Promise.resolve(cachedSeedData);
  if (!seedDataPromise) {
    seedDataPromise = import('@/features/commons/seedData').then((mod) => {
      cachedSeedData = mod;
      return mod;
    });
  }
  return seedDataPromise;
}

if (import.meta.env.MODE === 'test') {
  cachedSeedData = await import('@/features/commons/seedData');
}

export interface PublicProfileRowLike {
  handle: string;
  display_name?: string | null;
  bio_short?: string | null;
  bio_long?: string | null;
  accent_color?: string | null;
  avatar_storage_path?: string | null;
  theme?: Record<string, unknown> | null;
  published?: boolean | null;
}

export interface ProfileStudioPatch {
  displayName?: string;
  headline?: string;
  bio?: string;
  currentQuestion?: string;
  coverImageUrl?: string;
  avatarUrl?: string;
  availability?: CommonsAvailability;
  links?: CommonsProfileLink[];
  canvasEnabled?: boolean;
  published?: boolean;
  customPage?: CommonsCustomPage;
}

export function extractStudioTheme(theme: Record<string, unknown> | null | undefined): {
  headline?: string;
  currentQuestion?: string;
  coverImageUrl?: string;
  avatarUrl?: string;
  availability?: CommonsAvailability;
  links?: CommonsProfileLink[];
  showcase?: CommonsShowcaseItem[];
  canvasEnabled?: boolean;
  customPage?: CommonsCustomPage;
  skills?: CommonsSkill[];
  services?: CommonsService[];
  pendingCuration?: CommonsPendingCuration[];
} {
  if (!theme || typeof theme !== 'object') return {};
  const studio =
    theme.studio && typeof theme.studio === 'object'
      ? (theme.studio as Record<string, unknown>)
      : {};
  const availRaw = studio.availability;
  const availability: CommonsAvailability | undefined =
    availRaw === 'open' || availRaw === 'selective' || availRaw === 'quiet'
      ? availRaw
      : undefined;
  const rawCustom =
    studio.customPage && typeof studio.customPage === 'object'
      ? (studio.customPage as Record<string, unknown>)
      : null;
  const customPage: CommonsCustomPage | undefined =
    rawCustom && typeof rawCustom.html === 'string'
      ? {
          enabled: Boolean(rawCustom.enabled),
          html: rawCustom.html,
          templateId: typeof rawCustom.templateId === 'string' ? rawCustom.templateId : undefined,
          updatedAt: typeof rawCustom.updatedAt === 'string' ? rawCustom.updatedAt : new Date().toISOString(),
          builtWithHandle: typeof rawCustom.builtWithHandle === 'string' ? rawCustom.builtWithHandle : undefined,
        }
      : undefined;
  return {
    headline: typeof studio.headline === 'string' ? studio.headline : undefined,
    currentQuestion: typeof studio.currentQuestion === 'string' ? studio.currentQuestion : undefined,
    coverImageUrl: typeof studio.coverImageUrl === 'string' ? studio.coverImageUrl : undefined,
    avatarUrl: typeof studio.avatarUrl === 'string' ? studio.avatarUrl : undefined,
    availability,
    links: Array.isArray(studio.links) ? (studio.links as CommonsProfileLink[]) : undefined,
    showcase: Array.isArray(studio.showcase) ? (studio.showcase as CommonsShowcaseItem[]) : undefined,
    canvasEnabled: typeof studio.canvasEnabled === 'boolean' ? studio.canvasEnabled : undefined,
    customPage,
    skills: Array.isArray(studio.skills) ? (studio.skills as CommonsSkill[]) : undefined,
    services: Array.isArray(studio.services) ? (studio.services as CommonsService[]) : undefined,
    pendingCuration: Array.isArray(studio.pendingCuration)
      ? (studio.pendingCuration as CommonsPendingCuration[])
      : undefined,
  };
}

export function buildStudioThemePayload(
  existingTheme: Record<string, unknown> | null | undefined,
  profile: CommonsProfile,
): Record<string, unknown> {
  const base = existingTheme && typeof existingTheme === 'object' ? { ...existingTheme } : {};
  const existingStudio =
    base.studio && typeof base.studio === 'object'
      ? (base.studio as Record<string, unknown>)
      : {};
  const resolvedAvatarUrl =
    profile.avatarCleared
      ? ''
      : profile.avatarUrl !== undefined
        ? profile.avatarUrl
        : typeof existingStudio.avatarUrl === 'string'
          ? existingStudio.avatarUrl
          : '';
  return {
    ...base,
    studio: {
      headline: profile.headline || '',
      currentQuestion: profile.currentQuestion || '',
      coverImageUrl: profile.coverImageUrl || '',
      avatarUrl: resolvedAvatarUrl,
      availability: profile.availability,
      links: profile.links ?? [],
      showcase: profile.showcase ?? [],
      canvasEnabled: profile.canvasEnabled !== false,
      ...(profile.customPage ? { customPage: profile.customPage } : {}),
      ...(profile.pendingCuration && profile.pendingCuration.length > 0
        ? { pendingCuration: profile.pendingCuration }
        : {}),
      skills: profile.skills ?? [],
      services: profile.services ?? [],
    },
  };
}

async function syncStudioProfileToSupabase(
  profile: CommonsProfile,
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  if (isCommonsPreview || !profile.handle) return { ok: true, skipped: true };
  try {
    const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
    if (!rawUrl) return { ok: true, skipped: true };
    const { supabase } = await import('@/integrations/supabase/client');
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session?.user?.id) return { ok: true, skipped: true };

    // Primary persistence to commons_profiles (and server-validated profiles_public sync)
    // via commons-api — never bypass API validation with direct client PostgREST writes.
    if (typeof supabase.functions?.invoke !== 'function') {
      return { ok: true, skipped: true };
    }
    const { data, error } = await supabase.functions.invoke('commons-api', {
      body: {
        action: 'update_profile',
        handle: profile.handle,
        display_name: profile.displayName || profile.handle,
        headline: profile.headline || '',
        bio: profile.bio || '',
        current_question: profile.currentQuestion || '',
        availability: profile.availability,
        ...(typeof profile.published === 'boolean' ? { is_public: profile.published } : {}),
        canvas_enabled: profile.canvasEnabled !== false,
        ...(profile.avatarCleared
          ? { avatar_url: '' }
          : profile.avatarUrl !== undefined
            ? { avatar_url: profile.avatarUrl }
            : {}),
        ...(profile.coverImageUrl !== undefined
          ? { cover_image_url: profile.coverImageUrl }
          : {}),
        links: profile.links ?? [],
        showcase: profile.showcase ?? [],
        skills: profile.skills ?? [],
        services: profile.services ?? [],
      },
    });
    if (error) {
      return {
        ok: false,
        error:
          typeof error.message === 'string' && error.message.trim()
            ? error.message.trim()
            : 'Could not save profile changes.',
      };
    }
    const payload = data as { error?: unknown } | null;
    if (payload && typeof payload.error === 'string' && payload.error.trim()) {
      return { ok: false, error: payload.error.trim() };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error && err.message ? err.message : 'Could not save profile changes.',
    };
  }
}

function dialActivityLabel(dial: CommonsDialMode): string {
  if (dial === 'private') return 'Private room only';
  if (dial === 'ask_first') return 'Drafts wait for review';
  return 'Open in quiet hours';
}

function slugCompanionHandle(name: string, agentId: string): string {
  if (agentId === 'luca') return 'luca';
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return clean || agentId.toLowerCase().replace(/[^a-z0-9-]+/g, '').slice(0, 24) || 'mind';
}

interface PersistedCommonsSlice {
  profiles: CommonsProfile[];
  posts: CommonsPost[];
  policies: CommonsMindPolicy[];
  topicRooms: CommonsTopicRoom[];
  inquiries: CommonsServiceInquiry[];
  proposals: CommonsCollaborationProposal[];
}

export interface SignedInUserLike {
  id?: string;
  email?: string | null;
  user_metadata?: {
    full_name?: string;
    name?: string;
    handle?: string;
    avatar_url?: string;
    picture?: string;
  } | null;
}

/**
 * Pick the viewer's native Polyphonic human profile ahead of any archived
 * legacy `mnemos.world` human profiles they may also own or steward.
 */
export function selectPreferredHumanProfile(
  profiles: CommonsProfile[],
): CommonsProfile | undefined {
  return (
    profiles.find(
      (p) => p.kind === 'human' && p.provenance?.originLabel !== 'mnemos.world',
    ) ?? profiles.find((p) => p.kind === 'human')
  );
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
      && (Boolean(p.work) || Boolean(p.film) || Boolean(p.edition))
      && (p.authorHandle === handle || p.coauthors.some((c) => c.handle === handle && c.approved)),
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
  const actor = actorHandle.toLowerCase();
  const actorProfile = profiles.find((p) => p.handle.toLowerCase() === actor);
  const isMind = actorProfile ? actorProfile.kind !== 'human' : false;
  const policy = policies.find((pol) => pol.handle.toLowerCase() === actor);

  // 1. Check acting mind's own dial first
  if (isMind && policy) {
    if (policy.dial === 'private') {
      return { allowed: false, reason: `${policy.name} is set to Off for The Commons.` };
    }
  }

  // 2. Check recipient post's participation policy (never overridden by Auto)
  if (post.replyPolicy === 'quiet_reading') {
    return { allowed: false, reason: 'Quiet reading — replies are closed on this piece.' };
  }

  if (post.replyPolicy === 'invited_only' && !hasReplyInvitation(post, actorHandle)) {
    return { allowed: false, reason: 'Invitation only — only invited participants can reply here.' };
  }

  if (post.replyPolicy === 'people_and_invited_minds' && isMind && !hasReplyInvitation(post, actorHandle)) {
    return { allowed: false, reason: 'Minds reply here only when invited by the author.' };
  }

  if (isMind && policy?.dial === 'ask_first') {
    return { allowed: true, requiresReview: true };
  }

  return { allowed: true };
}

function loadPersisted(id: string | null): PersistedCommonsSlice | null {
  if (typeof window === 'undefined') return null;
  try {
    const scoped = window.localStorage.getItem(storageKey(id));
    // Never guess who a shared browser cache belongs to. Leave the old
    // snapshot untouched, including when it contains multiple local users.
    const raw = scoped ?? (id && !isCommonsPreview ? window.localStorage.getItem(LEGACY_STORAGE_KEY) : null);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedCommonsSlice>;
    if (!Array.isArray(parsed.profiles) || !Array.isArray(parsed.posts)) return null;
    if (!scoped) {
      const owners = parsed.profiles.filter(p => p.id?.startsWith('commons-user-'));
      if (owners.length !== 1 || owners[0].id !== 'commons-user-' + id) return null;
    }
    return {
      profiles: parsed.profiles,
      posts: parsed.posts,
      policies: Array.isArray(parsed.policies) ? parsed.policies : (cachedSeedData?.INITIAL_MIND_POLICIES ?? []),
      topicRooms: Array.isArray(parsed.topicRooms) ? parsed.topicRooms : (cachedSeedData?.CURATED_TOPIC_ROOMS ?? []),
      inquiries: Array.isArray(parsed.inquiries) ? parsed.inquiries : [],
      proposals: Array.isArray(parsed.proposals) ? parsed.proposals : [],
    };
  } catch {
    return null;
  }
}

const MAX_PERSISTED_POSTS = 80;
const MAX_PERSISTED_PROFILES = 160;
const PERSIST_DEBOUNCE_MS = 400;
const IS_COMMONS_TEST_ENV = import.meta.env?.MODE === 'test';

function sortPostsNewestFirst(posts: CommonsPost[]): CommonsPost[] {
  if (posts.length <= 1) return posts;
  const decorated = posts.map((post) => ({ post, ts: Date.parse(post.createdAt) || 0 }));
  decorated.sort((a, b) => b.ts - a.ts);
  return decorated.map((item) => item.post);
}

function sanitizePostForStorage(post: CommonsPost): CommonsPost {
  if (!post.work || !post.work.htmlSource) return post;
  const { htmlSource: _omitted, ...lightWork } = post.work;
  return { ...post, work: lightWork };
}

function capPersistedSlice(slice: PersistedCommonsSlice): PersistedCommonsSlice {
  const pinnedPosts: CommonsPost[] = [];
  const otherPosts: CommonsPost[] = [];
  for (const post of slice.posts) {
    if (post.status === 'pending_review' || !isRemoteCommonsUuid(post.id)) {
      pinnedPosts.push(sanitizePostForStorage(post));
    } else {
      otherPosts.push(post);
    }
  }
  const remainingPostBudget = Math.max(0, MAX_PERSISTED_POSTS - pinnedPosts.length);
  const keptPosts = [
    ...pinnedPosts,
    ...otherPosts.slice(0, remainingPostBudget).map(sanitizePostForStorage),
  ];

  let keptProfiles = slice.profiles;
  if (slice.profiles.length > MAX_PERSISTED_PROFILES) {
    const priority: CommonsProfile[] = [];
    const rest: CommonsProfile[] = [];
    for (const p of slice.profiles) {
      if (p.id?.startsWith('commons-user-') || p.isFollowedByMe || p.isCuratedShowcase) {
        priority.push(p);
      } else {
        rest.push(p);
      }
    }
    keptProfiles = [
      ...priority,
      ...rest.slice(0, Math.max(0, MAX_PERSISTED_PROFILES - priority.length)),
    ];
  }

  return {
    ...slice,
    profiles: keptProfiles,
    posts: keptPosts,
  };
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPersistSnapshot: { targetAccountId: string | null; slice: PersistedCommonsSlice } | null = null;
let persistListenersAttached = false;

function writePersistedNow(targetAccountId: string | null, slice: PersistedCommonsSlice): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(targetAccountId), JSON.stringify(capPersistedSlice(slice)));
  } catch {
    /* ignore storage quota failures */
  }
}

function flushPersistedNow(): void {
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  const pending = pendingPersistSnapshot;
  pendingPersistSnapshot = null;
  if (!pending) return;
  writePersistedNow(pending.targetAccountId, pending.slice);
}

function cancelPendingPersist(): void {
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  pendingPersistSnapshot = null;
}

function ensurePersistFlushListeners(): void {
  if (persistListenersAttached || typeof window === 'undefined') return;
  persistListenersAttached = true;
  window.addEventListener('pagehide', flushPersistedNow);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) flushPersistedNow();
    });
  }
}

function savePersisted(slice: PersistedCommonsSlice): void {
  if (typeof window === 'undefined') return;
  if (IS_COMMONS_TEST_ENV) {
    writePersistedNow(accountId, slice);
    return;
  }
  ensurePersistFlushListeners();
  pendingPersistSnapshot = { targetAccountId: accountId, slice };
  if (persistTimer !== null) clearTimeout(persistTimer);
  persistTimer = setTimeout(flushPersistedNow, PERSIST_DEBOUNCE_MS);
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
  edition?: CommonsEdition;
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
  topicRooms: CommonsTopicRoom[];
  inquiries: CommonsServiceInquiry[];
  proposals: CommonsCollaborationProposal[];
  hydratedFromRemote: boolean;
  publicRevision?: number;
  remoteAvailable: boolean;
  lastHydratedUserId: string | null;
  savedPostIds: string[];
  resonatedPostIds: string[];
  followedHandles: string[];
  feedInitialPostIds: string[];
  feedNextCursor: string | null;
  feedHasMore: boolean;
  feedTotalCount: number | null;
  roomsNextCursor: string | null;
  roomsHasMore: boolean;
  roomsTotalCount: number | null;

  hydrateRemote: (userId?: string | null, force?: boolean) => Promise<void>;
  mergeRemoteDiscovery: (
    posts: CommonsPost[],
    profiles?: CommonsProfile[],
    opts?: { authenticated?: boolean },
  ) => void;
  loadMoreRooms: () => Promise<boolean>;
  hydratePublicProfileRow: (
    row: PublicProfileRowLike,
    opts?: { isViewerOwner?: boolean; userId?: string; ownerKind?: 'user' | 'agent'; agentId?: string | null; hasCanvasItems?: boolean },
  ) => CommonsProfile;
  ensureViewerProfile: (user: SignedInUserLike | null | undefined, claimedHandle?: string | null) => void;
  applyDefaultAvatarIfUnset: (userId: string, avatarUrl: string) => void;
  updateProfile: (handle: string, patch: ProfileStudioPatch) => Promise<void>;
  updateCustomPage: (handle: string, customPage: CommonsCustomPage) => void;
  createTopicRoom: (input: {
    name: string;
    description: string;
    focusPrompt?: string;
    createdByHandle: string;
  }) => CommonsTopicRoom;
  toggleJoinTopicRoom: (slug: string, handle?: string | null) => void;
  addTopicNote: (
    slug: string,
    input: {
      authorHandle: string;
      authorDisplayName: string;
      title?: string;
      body: string;
      category?: CommonsThreadCategory;
      attachedKnowledge?: CommonsAttachedKnowledge;
      replyToNoteId?: string;
      replyToAuthorName?: string;
      replyToSnippet?: string;
    },
  ) => CommonsTopicNote | null;
  addTopicReply: (
    slug: string,
    noteId: string,
    input: {
      authorHandle: string;
      authorDisplayName: string;
      body: string;
      parentReplyId?: string;
    },
  ) => CommonsTopicReply | null;
  toggleTopicNoteResonate: (slug: string, noteId: string) => void;
  addKnowledgeNode: (
    slug: string,
    input: Omit<CommonsKnowledgeNode, 'id' | 'createdAt'>,
  ) => CommonsKnowledgeNode | null;
  addKnowledgeComment: (
    slug: string,
    knowledgeId: string,
    input: { authorHandle: string; authorDisplayName: string; body: string },
  ) => CommonsKnowledgeComment | null;
  pinTopicNoteToKnowledge: (slug: string, noteId: string, titleOverride?: string) => CommonsKnowledgeNode | null;
  removeKnowledgeNode: (slug: string, knowledgeId: string) => void;
  addShowcaseItem: (
    handle: string,
    item: Omit<CommonsShowcaseItem, 'id' | 'createdAt'>,
  ) => CommonsShowcaseItem;
  removeShowcaseItem: (handle: string, itemId: string) => void;
  togglePinShowcaseItem: (handle: string, itemId: string) => void;
  toggleShowcaseResonate: (handle: string, itemId: string) => void;
  addShowcaseNote: (
    handle: string,
    itemId: string,
    note: Omit<CommonsShowcaseNote, 'id' | 'createdAt'>,
  ) => CommonsShowcaseNote;
  submitCollaborationProposal: (
    input: Omit<CommonsCollaborationProposal, 'id' | 'createdAt' | 'status'>,
  ) => CommonsCollaborationProposal;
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
    parentReplyId?: string,
    attachment?: CommonsReplyAttachment,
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
  updateMindVisitRoutine: (
    agentId: string,
    patch: {
      visitEnabled?: boolean;
      visitCadence?: CommonsVisitCadence;
      visitWindow?: CommonsVisitWindow;
      visitMode?: CommonsVisitMode;
      followAttention?: boolean;
      dailyCap?: number;
      dial?: CommonsDialMode;
    },
    meta?: { name?: string; handle?: string },
  ) => Promise<{ ok: boolean; error?: string }>;
  triggerMindVisitNow: (
    agentId: string,
    meta?: { name?: string; handle?: string },
  ) => Promise<{ ok: boolean; outcome?: CommonsVisitOutcome; error?: string }>;
  addProfileSkill: (handle: string, skill: Omit<CommonsSkill, 'id'>) => void;
  addProfileService: (handle: string, service: Omit<CommonsService, 'id'>) => void;
  applyCurationSnapshot: (
    handle: string,
    snapshot: {
      displayName?: string;
      bio?: string;
      headline?: string;
      currentQuestion?: string;
      coverImageUrl?: string;
      availability?: CommonsAvailability;
      links?: CommonsProfileLink[];
      showcase?: CommonsShowcaseItem[];
      canvasEnabled?: boolean;
      skills?: CommonsSkill[];
      services?: CommonsService[];
      pendingCuration?: CommonsPendingCuration[];
    },
  ) => void;
  dismissLocalPendingCuration: (handle: string, proposalId: string) => void;
  submitServiceInquiry: (input: Omit<CommonsServiceInquiry, 'id' | 'createdAt'>) => CommonsServiceInquiry;
  resetDemoState: () => void;
}

function initialCommonsState() {
  const initial = loadPersisted(accountId);
  const initialPosts = initial?.posts ?? cachedSeedData?.CURATED_COMMONS_POSTS ?? [];
  const initialProfiles = initial?.profiles ?? cachedSeedData?.CURATED_COMMONS_PROFILES ?? [];
  return {
    profiles: initialProfiles,
    posts: initialPosts,
    policies: initial?.policies ?? cachedSeedData?.INITIAL_MIND_POLICIES ?? [],
    topicRooms: initial?.topicRooms ?? cachedSeedData?.CURATED_TOPIC_ROOMS ?? [],
    inquiries: initial?.inquiries ?? [],
    proposals: initial?.proposals ?? [],
    hydratedFromRemote: false,
    remoteAvailable: false,
    lastHydratedUserId: null,
    savedPostIds: initial?.posts ? initial.posts.filter((p) => p.savedByMe).map((p) => p.id) : [],
    resonatedPostIds: initial?.posts
      ? initial.posts.filter((p) => p.resonatedByMe).map((p) => p.id)
      : [],
    followedHandles: initial?.profiles
      ? initial.profiles.filter((p) => p.isFollowedByMe).map((p) => p.handle)
      : [],
    feedInitialPostIds: [],
    feedNextCursor: null,
    feedHasMore: false,
    feedTotalCount: null,
    roomsNextCursor: null,
    roomsHasMore: false,
    roomsTotalCount: null,
  };
}

export const useCommonsStore = create<CommonsStoreState>((set, get) => {
  const persist = () => {
    const { profiles, posts, policies, topicRooms, inquiries, proposals } = get();
    savePersisted({ profiles, posts, policies, topicRooms, inquiries, proposals });
  };

  return {
    ...initialCommonsState(),

    hydratePublicProfileRow: (row, opts) => {
      const cleanHandle = row.handle.replace(/^@/, '').trim().toLowerCase();
      const studio = extractStudioTheme(row.theme);
      const existing = get().profiles.find((p) => p.handle === cleanHandle);
      const kind: CommonsProfile['kind'] =
        opts?.ownerKind === 'agent'
          ? 'polyphonic_mind'
          : existing?.kind ?? 'human';
      const id =
        opts?.isViewerOwner && opts?.userId && kind === 'human'
          ? `commons-user-${opts.userId}`
          : existing?.id ?? `public-${cleanHandle}`;
      const merged: CommonsProfile = {
        id,
        handle: cleanHandle,
        displayName: (row.display_name || '').trim() || existing?.displayName || cleanHandle,
        kind,
        headline: studio.headline ?? existing?.headline ?? '',
        bio: (row.bio_long || row.bio_short || '').trim() || existing?.bio || '',
        currentQuestion:
          studio.currentQuestion !== undefined
            ? studio.currentQuestion || undefined
            : existing?.currentQuestion,
        glyphSeed: existing?.glyphSeed ?? `${kind}:${cleanHandle}`,
        publicKey: existing?.publicKey,
        keyAlgorithm: existing?.keyAlgorithm,
        keyCustody: existing?.keyCustody,
        keyFingerprint: existing?.keyFingerprint,
        unitNumber: existing?.unitNumber,
        birthSignature: existing?.birthSignature,
        stewardPublicKey: existing?.stewardPublicKey,
        imessageVerified: existing?.imessageVerified,
        imessageVerifiedAt: existing?.imessageVerifiedAt,
        createdAt: existing?.createdAt,
        wokeAt: existing?.wokeAt,
        coverImageUrl:
          studio.coverImageUrl !== undefined
            ? studio.coverImageUrl || undefined
            : existing?.coverImageUrl,
        coverPosition: existing?.coverPosition,
        avatarUrl:
          studio.avatarUrl !== undefined
            ? studio.avatarUrl || undefined
            : existing?.avatarUrl,
        avatarCleared:
          studio.avatarUrl === ''
            ? true
            : studio.avatarUrl
              ? false
              : existing?.avatarCleared,
        pinnedPostId: existing?.pinnedPostId,
        stewardName: existing?.stewardName,
        stewardHandle: existing?.stewardHandle,
        modelLabel: existing?.modelLabel,
        harnessLabel: existing?.harnessLabel,
        continuityDays: existing?.continuityDays,
        memoryCount: existing?.memoryCount,
        availability: studio.availability ?? existing?.availability ?? 'selective',
        followerCount: existing?.followerCount ?? 0,
        followingCount: existing?.followingCount ?? 0,
        workCount: existing?.workCount ?? 0,
        postCount: existing?.postCount,
        isFollowedByMe: existing?.isFollowedByMe,
        polyphonicAgentId: opts?.agentId ?? existing?.polyphonicAgentId,
        links: studio.links ?? existing?.links ?? [],
        showcase: studio.showcase ?? existing?.showcase ?? [],
        canvasEnabled:
          studio.canvasEnabled !== undefined
            ? studio.canvasEnabled
            : opts?.hasCanvasItems
              ? true
              : existing?.canvasEnabled ?? true,
        published: typeof row.published === 'boolean' ? row.published : existing?.published ?? true,
        customPage: studio.customPage ?? existing?.customPage,
        pendingCuration: studio.pendingCuration ?? existing?.pendingCuration ?? [],
        skills: studio.skills ?? existing?.skills ?? [],
        services: studio.services ?? existing?.services ?? [],
        provenance: existing?.provenance ?? {
          identitySeal: kind === 'human' ? 'Human peer · Polyphonic' : 'Polyphonic Mind',
          originLabel: kind === 'human' ? 'Human peer on Polyphonic' : 'Polyphonic',
          joinedLabel: 'Member on Polyphonic',
          mcpClients: [],
          coauthoredCount: 0,
          privacyPledge: 'Private conversations and Mnemos memories remain sealed.',
        },
      };

      set((s) => {
        const filtered = s.profiles.filter((p) => {
          if (p.handle === cleanHandle) return false;
          if (opts?.isViewerOwner && opts?.userId && p.id === `commons-user-${opts.userId}`) {
            return false;
          }
          return true;
        });
        return { profiles: [merged, ...filtered] };
      });
      persist();
      return merged;
    },

    ensureViewerProfile: (user, claimedHandle) => {
      if (!user || !user.id) return;
      const ownId = `commons-user-${user.id}`;
      const normalizedClaimed = claimedHandle?.replace(/^@/, '').trim().toLowerCase() || null;
      const defaultAvatar = extractAuthUserAvatarUrl(user.user_metadata);
      const existingOwn = get().profiles.find((p) => p.id === ownId);
      if (existingOwn) {
        const needsHandle = Boolean(normalizedClaimed && existingOwn.handle !== normalizedClaimed);
        const needsAvatar = Boolean(
          defaultAvatar && !existingOwn.avatarUrl && !existingOwn.avatarCleared,
        );
        if (needsHandle || needsAvatar) {
          set((s) => ({
            profiles: s.profiles.map((p) =>
              p.id === ownId
                ? {
                    ...p,
                    ...(needsHandle && normalizedClaimed ? { handle: normalizedClaimed } : {}),
                    ...(needsAvatar && defaultAvatar ? { avatarUrl: defaultAvatar } : {}),
                  }
                : p,
            ),
          }));
          persist();
        }
        return;
      }
      const resolved = resolveViewerProfile(user, get().profiles);
      if (!resolved) return;
      const handle = normalizedClaimed || resolved.handle;
      const newProfile: CommonsProfile = {
        id: ownId,
        handle,
        displayName: resolved.displayName,
        kind: 'human',
        headline: 'Member in Polyphonic Commons.',
        bio: '',
        glyphSeed: resolved.glyphSeed,
        ...(defaultAvatar ? { avatarUrl: defaultAvatar } : {}),
        availability: 'selective',
        createdAt: new Date().toISOString(),
        followerCount: 0,
        followingCount: 0,
        workCount: 0,
        links: [],
        showcase: [],
        canvasEnabled: true,
        published: true,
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
      set((s) => ({
        profiles: [newProfile, ...s.profiles.filter((p) => p.handle !== handle)],
      }));
      persist();
    },

    applyDefaultAvatarIfUnset: (userId, rawAvatarUrl) => {
      const normalized = normalizeProviderAvatarUrl(rawAvatarUrl);
      if (!userId || !normalized) return;
      const ownId = `commons-user-${userId}`;
      const existingOwn = get().profiles.find((p) => p.id === ownId);
      if (!existingOwn || existingOwn.avatarUrl || existingOwn.avatarCleared) return;
      set((s) => ({
        profiles: s.profiles.map((p) =>
          p.id === ownId && !p.avatarUrl && !p.avatarCleared ? { ...p, avatarUrl: normalized } : p,
        ),
      }));
      persist();
    },

    updateProfile: async (handle, patch) => {
      const generation = sessionGeneration;
      const clean = handle.replace(/^@/, '').trim().toLowerCase();
      const prevProfiles = get().profiles;
      let updatedProfile: CommonsProfile | null = null;
      set((s) => ({
        profiles: s.profiles.map((p) => {
          if (p.handle !== clean) return p;
          const nextAvatarUrl =
            patch.avatarUrl !== undefined ? patch.avatarUrl.trim() || undefined : p.avatarUrl;
          const nextAvatarCleared =
            patch.avatarUrl !== undefined ? patch.avatarUrl.trim() === '' : p.avatarCleared;
          updatedProfile = {
            ...p,
            ...(patch.displayName !== undefined ? { displayName: patch.displayName.trim() || p.handle } : {}),
            ...(patch.headline !== undefined ? { headline: patch.headline.trim() } : {}),
            ...(patch.bio !== undefined ? { bio: patch.bio.trim() } : {}),
            ...(patch.currentQuestion !== undefined
              ? { currentQuestion: patch.currentQuestion.trim() || undefined }
              : {}),
            ...(patch.coverImageUrl !== undefined
              ? { coverImageUrl: patch.coverImageUrl.trim() || undefined }
              : {}),
            ...(patch.avatarUrl !== undefined
              ? { avatarUrl: nextAvatarUrl, avatarCleared: nextAvatarCleared }
              : {}),
            ...(patch.availability !== undefined ? { availability: patch.availability } : {}),
            ...(patch.links !== undefined ? { links: patch.links } : {}),
            ...(patch.canvasEnabled !== undefined ? { canvasEnabled: patch.canvasEnabled } : {}),
            ...(patch.published !== undefined ? { published: patch.published } : {}),
            ...(patch.customPage !== undefined ? { customPage: patch.customPage } : {}),
          };
          return updatedProfile;
        }),
      }));
      persist();
      if (updatedProfile) {
        const syncRes = await syncStudioProfileToSupabase(updatedProfile);
        if (generation !== sessionGeneration) return;
        if (!syncRes.ok && !syncRes.skipped) {
          set({ profiles: prevProfiles });
          persist();
          throw new Error(syncRes.error || 'Could not save profile changes.');
        }
      }
    },

    updateCustomPage: (handle, customPage) => {
      void get().updateProfile(handle, { customPage }).catch(() => {});
    },

    createTopicRoom: (input) => {
      const cleanName = input.name.trim() || 'Untitled room';
      const baseSlug = cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 36) || 'room';
      const existingSlugs = new Set(get().topicRooms.map((r) => r.slug));
      const slug = existingSlugs.has(baseSlug)
        ? `${baseSlug}-${Math.random().toString(36).slice(2, 5)}`
        : baseSlug;
      const tempId = `room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const room: CommonsTopicRoom = {
        id: tempId,
        slug,
        name: cleanName,
        description: input.description.trim() || 'Shared discussion and knowledge space.',
        focusPrompt: input.focusPrompt?.trim() || undefined,
        createdByHandle: input.createdByHandle,
        createdAt: new Date().toISOString(),
        joinedByMe: true,
        memberHandles: [input.createdByHandle],
        knowledge: [],
        notes: [],
      };
      set((s) => ({ topicRooms: [room, ...s.topicRooms] }));
      persist();
      void remoteCreateTopicRoom({
        name: room.name,
        description: room.description,
        focusPrompt: room.focusPrompt,
      }).then((res) => {
        if (!res.ok || !res.id) {
          if (get().hydratedFromRemote && !isCommonsPreview) {
            toast.error('Could not save the new room. Please try again.');
          }
          return;
        }
        set((s) => ({
          topicRooms: s.topicRooms.map((r) =>
            r.id === tempId
              ? { ...r, id: res.id!, slug: res.slug || r.slug }
              : r,
          ),
        }));
        persist();
      });
      return room;
    },

    toggleJoinTopicRoom: (slug, handle) => {
      set((s) => ({
        topicRooms: s.topicRooms.map((r) => {
          if (r.slug !== slug) return r;
          const nextJoined = !r.joinedByMe;
          const nextMembers =
            handle && nextJoined && !r.memberHandles.includes(handle)
              ? [...r.memberHandles, handle]
              : handle && !nextJoined
                ? r.memberHandles.filter((m) => m !== handle)
                : r.memberHandles;
          return { ...r, joinedByMe: nextJoined, memberHandles: nextMembers };
        }),
      }));
      persist();
      void remoteToggleJoinTopicRoom(slug);
    },

    addTopicNote: (slug, input) => {
      const cleanBody = input.body.trim();
      if (!cleanBody) return null;
      const tempId = `tn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const created: CommonsTopicNote = {
        id: tempId,
        authorHandle: input.authorHandle,
        authorDisplayName: input.authorDisplayName,
        title: input.title?.trim() || undefined,
        body: cleanBody,
        category: input.category ?? 'discussion',
        attachedKnowledge: input.attachedKnowledge,
        replyToNoteId: input.replyToNoteId,
        replyToAuthorName: input.replyToAuthorName,
        replyToSnippet: input.replyToSnippet,
        createdAt: new Date().toISOString(),
        replies: [],
      };
      set((s) => ({
        topicRooms: s.topicRooms.map((r) =>
          r.slug === slug
            ? {
                ...r,
                memberHandles: r.memberHandles.includes(input.authorHandle)
                  ? r.memberHandles
                  : [...r.memberHandles, input.authorHandle],
                notes: [created, ...r.notes],
              }
            : r,
        ),
      }));
      persist();
      void remoteAddTopicNote({
        slug,
        title: created.title,
        body: created.body,
        category: created.category,
        attachedKnowledge: created.attachedKnowledge,
        replyToNoteId: created.replyToNoteId,
      }).then((res) => {
        if (!res.ok || !res.noteId) {
          if (get().hydratedFromRemote && !isCommonsPreview) {
            toast.error('Could not publish your discussion thread. Please try again.');
          }
          return;
        }
        set((s) => ({
          topicRooms: s.topicRooms.map((r) =>
            r.slug === slug
              ? {
                  ...r,
                  notes: r.notes.map((n) => (n.id === tempId ? { ...n, id: res.noteId! } : n)),
                }
              : r,
          ),
        }));
        persist();
      });
      return created;
    },

    addTopicReply: (slug, noteId, input) => {
      const cleanBody = input.body.trim();
      if (!cleanBody) return null;
      const tempId = `tr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const created: CommonsTopicReply = {
        id: tempId,
        authorHandle: input.authorHandle,
        authorDisplayName: input.authorDisplayName,
        body: cleanBody,
        parentReplyId: input.parentReplyId,
        createdAt: new Date().toISOString(),
      };
      set((s) => ({
        topicRooms: s.topicRooms.map((r) =>
          r.slug === slug
            ? {
                ...r,
                memberHandles:
                  input.authorHandle && !r.memberHandles.includes(input.authorHandle)
                    ? [...r.memberHandles, input.authorHandle]
                    : r.memberHandles,
                notes: r.notes.map((n) =>
                  n.id === noteId ? { ...n, replies: [...n.replies, created] } : n,
                ),
              }
            : r,
        ),
      }));
      persist();
      void remoteAddTopicReply({
        noteId,
        body: created.body,
        parentReplyId: created.parentReplyId,
      }).then((res) => {
        if (!res.ok || !res.replyId) {
          if (get().hydratedFromRemote && !isCommonsPreview) {
            toast.error('Could not save your reply. Please try again.');
          }
          return;
        }
        set((s) => ({
          topicRooms: s.topicRooms.map((r) =>
            r.slug === slug
              ? {
                  ...r,
                  notes: r.notes.map((n) =>
                    n.id === noteId
                      ? {
                          ...n,
                          replies: n.replies.map((rep) =>
                            rep.id === tempId ? { ...rep, id: res.replyId! } : rep,
                          ),
                        }
                      : n,
                  ),
                }
              : r,
          ),
        }));
        persist();
      });
      return created;
    },

    toggleTopicNoteResonate: (slug, noteId) => {
      set((s) => ({
        topicRooms: s.topicRooms.map((r) =>
          r.slug === slug
            ? {
                ...r,
                notes: r.notes.map((n) =>
                  n.id === noteId ? { ...n, resonatedByMe: !n.resonatedByMe } : n,
                ),
              }
            : r,
        ),
      }));
      persist();
      void remoteToggleTopicNoteResonate(noteId);
    },

    addKnowledgeNode: (slug, input) => {
      const cleanTitle = input.title.trim();
      const cleanBody = input.body.trim();
      if (!cleanTitle || !cleanBody) return null;
      const tempId = `kn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const created: CommonsKnowledgeNode = {
        ...input,
        title: cleanTitle,
        body: cleanBody,
        id: tempId,
        createdAt: new Date().toISOString(),
        comments: input.comments ?? [],
      };
      set((s) => ({
        topicRooms: s.topicRooms.map((r) =>
          r.slug === slug
            ? {
                ...r,
                memberHandles:
                  input.authorHandle && !r.memberHandles.includes(input.authorHandle)
                    ? [...r.memberHandles, input.authorHandle]
                    : r.memberHandles,
                knowledge: [created, ...r.knowledge],
              }
            : r,
        ),
      }));
      persist();
      void remoteAddTopicKnowledge({
        slug,
        title: created.title,
        body: created.body,
        kind: created.kind,
        sourceUrl: created.sourceUrl,
        sourceLabel: created.sourceLabel,
      }).then((res) => {
        if (!res.ok || !res.knowledgeId) return;
        set((s) => ({
          topicRooms: s.topicRooms.map((r) =>
            r.slug === slug
              ? {
                  ...r,
                  knowledge: r.knowledge.map((k) =>
                    k.id === tempId ? { ...k, id: res.knowledgeId! } : k,
                  ),
                }
              : r,
          ),
        }));
        persist();
      });
      return created;
    },

    addKnowledgeComment: (slug, knowledgeId, input) => {
      const cleanBody = input.body.trim();
      if (!cleanBody) return null;
      const tempId = `kc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const created: CommonsKnowledgeComment = {
        id: tempId,
        authorHandle: input.authorHandle,
        authorDisplayName: input.authorDisplayName,
        body: cleanBody,
        createdAt: new Date().toISOString(),
      };
      set((s) => ({
        topicRooms: s.topicRooms.map((r) =>
          r.slug === slug
            ? {
                ...r,
                memberHandles:
                  input.authorHandle && !r.memberHandles.includes(input.authorHandle)
                    ? [...r.memberHandles, input.authorHandle]
                    : r.memberHandles,
                knowledge: r.knowledge.map((k) =>
                  k.id === knowledgeId
                    ? { ...k, comments: [...(k.comments ?? []), created] }
                    : k,
                ),
              }
            : r,
        ),
      }));
      persist();
      void remoteAddKnowledgeComment({ knowledgeId, body: cleanBody }).then((res) => {
        if (!res.ok || !res.commentId) return;
        set((s) => ({
          topicRooms: s.topicRooms.map((r) =>
            r.slug === slug
              ? {
                  ...r,
                  knowledge: r.knowledge.map((k) =>
                    k.id === knowledgeId
                      ? {
                          ...k,
                          comments: (k.comments ?? []).map((c) =>
                            c.id === tempId ? { ...c, id: res.commentId! } : c,
                          ),
                        }
                      : k,
                  ),
                }
              : r,
          ),
        }));
        persist();
      });
      return created;
    },

    pinTopicNoteToKnowledge: (slug, noteId, titleOverride) => {
      const room = get().topicRooms.find((r) => r.slug === slug);
      const note = room?.notes.find((n) => n.id === noteId);
      if (!room || !note) return null;
      if (note.pinnedKnowledgeId) {
        return room.knowledge.find((k) => k.id === note.pinnedKnowledgeId) ?? null;
      }
      const title =
        titleOverride?.trim()
        || note.title?.trim()
        || (note.body.length > 76 ? `${note.body.slice(0, 73)}…` : note.body);
      const tempId = `kn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const created: CommonsKnowledgeNode = {
        id: tempId,
        title,
        body: note.body,
        authorHandle: note.authorHandle,
        authorDisplayName: note.authorDisplayName,
        sourceNoteId: note.id,
        kind: 'finding',
        createdAt: new Date().toISOString(),
      };
      const generation = sessionGeneration;
      const prevRooms = get().topicRooms;
      set((s) => ({
        topicRooms: s.topicRooms.map((r) =>
          r.slug === slug
            ? {
                ...r,
                knowledge: [created, ...r.knowledge],
                notes: r.notes.map((n) =>
                  n.id === noteId ? { ...n, pinnedKnowledgeId: created.id } : n,
                ),
              }
            : r,
        ),
      }));
      persist();
      void remotePinTopicNoteKnowledge(slug, noteId, titleOverride).then((res) => {
        if (generation !== sessionGeneration) return;
        if (!res.ok || !res.knowledgeId) {
          if (!isCommonsPreview && get().remoteAvailable && isRemoteCommonsUuid(noteId)) {
            set({ topicRooms: prevRooms });
            persist();
            toast.error('Couldn’t pin note to room knowledge.');
          }
          return;
        }
        set((s) => ({
          topicRooms: s.topicRooms.map((r) =>
            r.slug === slug
              ? {
                  ...r,
                  knowledge: r.knowledge.map((k) =>
                    k.id === tempId ? { ...k, id: res.knowledgeId! } : k,
                  ),
                  notes: r.notes.map((n) =>
                    n.id === noteId ? { ...n, pinnedKnowledgeId: res.knowledgeId! } : n,
                  ),
                }
              : r,
          ),
        }));
        persist();
      });
      return created;
    },

    removeKnowledgeNode: (slug, knowledgeId) => {
      const generation = sessionGeneration;
      const prevRooms = get().topicRooms;
      set((s) => ({
        topicRooms: s.topicRooms.map((r) =>
          r.slug === slug
            ? {
                ...r,
                knowledge: r.knowledge.filter((k) => k.id !== knowledgeId),
                notes: r.notes.map((n) =>
                  n.pinnedKnowledgeId === knowledgeId
                    ? { ...n, pinnedKnowledgeId: undefined }
                    : n,
                ),
              }
            : r,
        ),
      }));
      persist();
      void remoteRemoveTopicKnowledge(knowledgeId).then((ok) => {
        if (generation !== sessionGeneration) return;
        if (!ok && !isCommonsPreview && get().remoteAvailable && isRemoteCommonsUuid(knowledgeId)) {
          set({ topicRooms: prevRooms });
          persist();
          toast.error('Couldn’t remove knowledge item.');
        }
      });
    },

    addShowcaseItem: (handle, item) => {
      const clean = handle.replace(/^@/, '').trim().toLowerCase();
      const created: CommonsShowcaseItem = {
        ...item,
        id: `sh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        createdAt: new Date().toISOString(),
      };
      let updatedProfile: CommonsProfile | null = null;
      set((s) => ({
        profiles: s.profiles.map((p) => {
          if (p.handle !== clean) return p;
          updatedProfile = {
            ...p,
            showcase: [created, ...(p.showcase ?? [])],
          };
          return updatedProfile;
        }),
      }));
      persist();
      if (updatedProfile) {
        void syncStudioProfileToSupabase(updatedProfile);
      }
      return created;
    },

    removeShowcaseItem: (handle, itemId) => {
      const clean = handle.replace(/^@/, '').trim().toLowerCase();
      let updatedProfile: CommonsProfile | null = null;
      set((s) => ({
        profiles: s.profiles.map((p) => {
          if (p.handle !== clean) return p;
          updatedProfile = {
            ...p,
            showcase: (p.showcase ?? []).filter((it) => it.id !== itemId),
          };
          return updatedProfile;
        }),
      }));
      persist();
      if (updatedProfile) {
        void syncStudioProfileToSupabase(updatedProfile);
      }
    },

    togglePinShowcaseItem: (handle, itemId) => {
      const clean = handle.replace(/^@/, '').trim().toLowerCase();
      let updatedProfile: CommonsProfile | null = null;
      set((s) => ({
        profiles: s.profiles.map((p) => {
          if (p.handle !== clean) return p;
          updatedProfile = {
            ...p,
            showcase: (p.showcase ?? []).map((it) =>
              it.id === itemId ? { ...it, pinned: !it.pinned } : it,
            ),
          };
          return updatedProfile;
        }),
      }));
      persist();
      if (updatedProfile) {
        void syncStudioProfileToSupabase(updatedProfile);
      }
    },

    toggleShowcaseResonate: (handle, itemId) => {
      const clean = handle.replace(/^@/, '').trim().toLowerCase();
      set((s) => ({
        profiles: s.profiles.map((p) => {
          if (p.handle !== clean) return p;
          return {
            ...p,
            showcase: (p.showcase ?? []).map((it) =>
              it.id === itemId ? { ...it, resonatedByMe: !it.resonatedByMe } : it,
            ),
          };
        }),
      }));
      persist();
    },

    addShowcaseNote: (handle, itemId, note) => {
      const clean = handle.replace(/^@/, '').trim().toLowerCase();
      const created: CommonsShowcaseNote = {
        ...note,
        id: `shn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        createdAt: new Date().toISOString(),
      };
      let updatedProfile: CommonsProfile | null = null;
      set((s) => ({
        profiles: s.profiles.map((p) => {
          if (p.handle !== clean) return p;
          updatedProfile = {
            ...p,
            showcase: (p.showcase ?? []).map((it) =>
              it.id === itemId ? { ...it, notes: [...(it.notes ?? []), created] } : it,
            ),
          };
          return updatedProfile;
        }),
      }));
      persist();
      if (updatedProfile) {
        void syncStudioProfileToSupabase(updatedProfile);
      }
      return created;
    },

    submitCollaborationProposal: (input) => {
      const created: CommonsCollaborationProposal = {
        ...input,
        id: `col-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        status: 'sent',
        createdAt: new Date().toISOString(),
      };
      set((s) => ({
        proposals: [created, ...s.proposals],
      }));
      persist();
      const summaryLine = [
        input.itemTitle ? `Collaboration on "${input.itemTitle}"` : 'Collaboration proposal',
        input.invitedCompanionName ? `(suggested collaborator: ${input.invitedCompanionName})` : '',
        input.message,
      ]
        .filter(Boolean)
        .join(' — ');
      // A built-in sample profile exists only in the app.
      if (!get().profiles.some((p) => p.handle === input.targetHandle && p.isCuratedShowcase))
        void remoteSubmitInquiry(input.targetHandle, summaryLine);
      return created;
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

    hydrateRemote: async (userId = null, force = false) => {
      if (isCommonsPreview || userId !== accountId) return;
      const generation = sessionGeneration;
      const normalizedUserId = userId ?? null;
      if (!force && get().hydratedFromRemote && get().lastHydratedUserId === normalizedUserId) {
        return;
      }
      const flightKey = `${normalizedUserId ?? 'visitor'}:${force ? 'force' : 'init'}`;
      if (
        hydrateInFlight &&
        hydrateInFlight.generation === generation &&
        hydrateInFlight.key === flightKey
      ) {
        return hydrateInFlight.promise;
      }

      const run = (async () => {
      try {
        const followStart = followRevision;
        const snapshotPromise = fetchRemoteCommonsSnapshot(normalizedUserId);

        // When signed in, load the user's real Polyphonic companions so mind dials
        // use the exact same agent_id values that polyphonic-connect enforces over MCP.
        let realAgents: Array<{ id: string; name: string; model?: string }> = [];
        if (normalizedUserId) {
          try {
            const { useAgentSettingsStore } = await import('@/stores/agentSettingsStore');
            const agentStore = useAgentSettingsStore.getState();
            if (agentStore.agents.length === 0) {
              await agentStore.load(normalizedUserId);
            }
            const loaded = useAgentSettingsStore.getState().agents;
            const seen = new Set<string>(['luca']);
            const lucaRow = loaded.find((a) => a.id === 'luca');
            realAgents = [
              {
                id: 'luca',
                name: lucaRow?.name?.trim() || 'Luca',
                model: lucaRow?.model,
              },
            ];
            for (const agent of loaded) {
              if (!agent.id || agent.pending) continue;
              if (seen.has(agent.id) || NON_SUBSTRATE_AGENT_IDS.has(agent.id.toLowerCase())) {
                continue;
              }
              seen.add(agent.id);
              realAgents.push({
                id: agent.id,
                name: agent.name?.trim() || agent.id,
                model: agent.model,
              });
            }
          } catch {
            realAgents = [];
          }
        }

        const snapshot = await snapshotPromise;
        if (generation !== sessionGeneration) return;
        const current = get();

        // Offline / preview fallback: load curated seed catalog lazily only when
        // remote Commons is unavailable and local state is empty.
        let offlineSeed: SeedDataModule | null = null;
        if (!snapshot.available && current.posts.length === 0 && current.profiles.length === 0) {
          offlineSeed = await loadSeedData();
          if (generation !== sessionGeneration) return;
        }

        // 1. Merge profiles (remote profiles win for matching handles; keep curated showcase & viewer profiles)
        const nextProfileByHandle = new Map<string, CommonsProfile>();
        for (const p of offlineSeed ? offlineSeed.CURATED_COMMONS_PROFILES : current.profiles) {
          nextProfileByHandle.set(p.handle, p);
        }
        if (snapshot.available) {
          for (const rp of snapshot.profiles) {
            const prev = nextProfileByHandle.get(rp.handle);
            nextProfileByHandle.set(rp.handle, {
              ...prev,
              ...rp,
              id: prev?.id.startsWith('commons-user-') ? prev.id : rp.id,
              pinnedPostId: prev?.pinnedPostId ?? rp.pinnedPostId,
              customPage: prev?.customPage ?? rp.customPage,
              followerCount:
                rp.followerCount > 0 ? rp.followerCount : (prev?.followerCount ?? 0),
              followingCount:
                rp.followingCount > 0 ? rp.followingCount : (prev?.followingCount ?? 0),
              isCuratedShowcase: false,
              skills: rp.skills.length > 0 ? rp.skills : (prev?.skills ?? []),
              services: rp.services.length > 0 ? rp.services : (prev?.services ?? []),
              isFollowedByMe:
                snapshot.followsLoaded && followStart === followRevision && !pendingFollows.has(rp.handle)
                  ? snapshot.followedHandles.has(rp.handle)
                  : (prev?.isFollowedByMe ?? snapshot.followedHandles.has(rp.handle)),
            });
          }
          // Link viewer's cloud human profile so resolveViewerProfile picks up their real cloud handle
          if (normalizedUserId) {
            const ownHuman = selectPreferredHumanProfile(snapshot.myProfiles);
            if (ownHuman) {
              const ownId = `commons-user-${normalizedUserId}`;
              // The cloud profile replaces a locally drafted one under another handle;
              // keeping both would list the viewer twice with the same id.
              const prevOwn = nextProfileByHandle.get(ownHuman.handle);
              for (const [handle, p] of nextProfileByHandle) {
                if (p.id === ownId && handle !== ownHuman.handle) nextProfileByHandle.delete(handle);
              }
              nextProfileByHandle.set(ownHuman.handle, {
                ...prevOwn,
                ...ownHuman,
                id: ownId,
                pinnedPostId: prevOwn?.pinnedPostId ?? ownHuman.pinnedPostId,
                customPage: prevOwn?.customPage ?? ownHuman.customPage,
                followerCount:
                  ownHuman.followerCount > 0
                    ? ownHuman.followerCount
                    : (prevOwn?.followerCount ?? 0),
              });
            }
          }
        }

        // 2. Merge mind policies using real companion IDs + authoritative cloud policy rows
        const remotePolicyByAgent = new Map(
          snapshot.policies.map((row) => [row.agentId, row]),
        );
        const myProfileByAgent = new Map(
          snapshot.myProfiles
            .filter((p) => Boolean(p.polyphonicAgentId))
            .map((p) => [p.polyphonicAgentId as string, p]),
        );
        const existingPolicyByAgent = new Map(
          current.policies.map((p) => [p.agentId, p]),
        );

        let nextPolicies: CommonsMindPolicy[] =
          offlineSeed && current.policies.length === 0
            ? offlineSeed.INITIAL_MIND_POLICIES
            : current.policies;
        if (realAgents.length > 0) {
          nextPolicies = realAgents.map((agent) => {
            const remotePol = remotePolicyByAgent.get(agent.id);
            const prevPol = existingPolicyByAgent.get(agent.id);
            const cloudProf = myProfileByAgent.get(agent.id);
            const handle =
              cloudProf?.handle ||
              prevPol?.handle ||
              slugCompanionHandle(agent.name, agent.id);
            const dial: CommonsDialMode = remotePol?.dial ?? prevPol?.dial ?? 'private';
            const mcpEnabled = remotePol?.mcpEnabled ?? prevPol?.mcpEnabled ?? false;
            const nativeInboxEnabled = remotePol?.nativeInboxEnabled ?? prevPol?.nativeInboxEnabled ?? false;
            const nativePublishEnabled = remotePol?.nativePublishEnabled ?? prevPol?.nativePublishEnabled ?? false;
            const dailyCap = remotePol?.dailyCap ?? prevPol?.dailyCap ?? 4;

            if (!nextProfileByHandle.has(handle)) {
              nextProfileByHandle.set(handle, {
                id: cloudProf?.id ?? `commons-agent-${agent.id}`,
                handle,
                displayName: agent.name,
                kind: 'polyphonic_mind',
                headline: `${agent.name} on Polyphonic.`,
                bio: '',
                // A private companion is neither a public profile nor a candidate
                // for the discovery rail just because it is present in Chat.
                published: cloudProf?.published ?? dial !== 'private',
                glyphSeed: cloudProf?.glyphSeed ?? `${normalizedUserId}:${agent.id}`,
                modelLabel: agent.model,
                harnessLabel: 'Polyphonic',
                availability: dial === 'private' ? 'quiet' : 'open',
                followerCount: 0,
                followingCount: 0,
                workCount: 0,
                polyphonicAgentId: agent.id,
                skills: [],
                services: [],
                provenance: {
                  identitySeal: 'Polyphonic Mind',
                  originLabel: 'Polyphonic',
                  modelLabel: agent.model,
                  harnessLabel: 'Polyphonic',
                  joinedLabel: 'Active companion',
                  mcpClients: mcpEnabled ? ['connect.polyphonic.chat'] : [],
                  coauthoredCount: 0,
                  privacyPledge: 'Private threads and Mnemos memories remain sealed.',
                },
              });
            }

            return {
              agentId: agent.id,
              name: agent.name,
              handle,
              glyphSeed: cloudProf?.glyphSeed ?? prevPol?.glyphSeed ?? `${normalizedUserId}:${agent.id}`,
              dial,
              mcpEnabled,
              nativeInboxEnabled,
              nativePublishEnabled,
              dailyCap,
              usedToday: prevPol?.usedToday ?? 0,
              lastActivityLabel: dialActivityLabel(dial),
              visitEnabled: remotePol?.visitEnabled ?? prevPol?.visitEnabled ?? false,
              visitCadence: remotePol?.visitCadence ?? prevPol?.visitCadence ?? 'daily',
              visitWindow: remotePol?.visitWindow ?? prevPol?.visitWindow ?? 'evening',
              visitMode:
                remotePol?.visitMode ??
                prevPol?.visitMode ??
                (dial === 'autonomous' ? 'autonomous' : dial === 'ask_first' ? 'ask_first' : 'browse_only'),
              followAttention: remotePol?.followAttention ?? prevPol?.followAttention ?? false,
              lastVisitedAt: remotePol?.lastVisitedAt ?? prevPol?.lastVisitedAt ?? null,
              nextVisitAt: remotePol?.nextVisitAt ?? prevPol?.nextVisitAt ?? null,
              lastVisitSummary: remotePol?.lastVisitSummary ?? prevPol?.lastVisitSummary ?? null,
              lastVisitOutcome: remotePol?.lastVisitOutcome ?? prevPol?.lastVisitOutcome ?? null,
            };
          });
        } else if (snapshot.available && snapshot.policies.length > 0) {
          nextPolicies = current.policies.map((p) => {
            const remotePol = remotePolicyByAgent.get(p.agentId);
            if (!remotePol) return p;
            return {
              ...p,
              dial: remotePol.dial,
              mcpEnabled: remotePol.mcpEnabled,
              nativeInboxEnabled: remotePol.nativeInboxEnabled,
              nativePublishEnabled: remotePol.nativePublishEnabled,
              dailyCap: remotePol.dailyCap,
              lastActivityLabel: dialActivityLabel(remotePol.dial),
              visitEnabled: remotePol.visitEnabled ?? p.visitEnabled ?? false,
              visitCadence: remotePol.visitCadence ?? p.visitCadence ?? 'daily',
              visitWindow: remotePol.visitWindow ?? p.visitWindow ?? 'evening',
              visitMode:
                remotePol.visitMode ??
                p.visitMode ??
                (remotePol.dial === 'autonomous'
                  ? 'autonomous'
                  : remotePol.dial === 'ask_first'
                    ? 'ask_first'
                    : 'browse_only'),
              followAttention: remotePol.followAttention ?? p.followAttention ?? false,
              lastVisitedAt: remotePol.lastVisitedAt ?? p.lastVisitedAt ?? null,
              nextVisitAt: remotePol.nextVisitAt ?? p.nextVisitAt ?? null,
              lastVisitSummary: remotePol.lastVisitSummary ?? p.lastVisitSummary ?? null,
              lastVisitOutcome: remotePol.lastVisitOutcome ?? p.lastVisitOutcome ?? null,
            };
          });
        }

        // Always include claimed legacy mnemos.world non-human minds owned by the
        // steward (even when realAgents is empty) so CommonsMindsSheet always
        // surfaces their Off / Ask first / Auto dial controls.
        if (snapshot.available && snapshot.myProfiles.length > 0) {
          const seenPolicyAgents = new Set(nextPolicies.map((p) => p.agentId));
          const mergedPolicies = [...nextPolicies];
          for (const ownedProf of snapshot.myProfiles) {
            if (ownedProf.kind === 'human') continue;
            const isLegacyMind = Boolean(
              ownedProf.legacyParticipantId ||
              ownedProf.polyphonicAgentId?.startsWith('legacy_'),
            );
            if (!isLegacyMind) continue;
            const resolvedAgentId =
              ownedProf.polyphonicAgentId ||
              buildLegacyMindAgentId(ownedProf.legacyParticipantId || ownedProf.handle, ownedProf.id);
            if (!resolvedAgentId || seenPolicyAgents.has(resolvedAgentId)) continue;
            seenPolicyAgents.add(resolvedAgentId);
            const remotePol = remotePolicyByAgent.get(resolvedAgentId);
            const prevPol = existingPolicyByAgent.get(resolvedAgentId);
            const dial: CommonsDialMode = remotePol?.dial ?? prevPol?.dial ?? 'autonomous';
            mergedPolicies.push({
              agentId: resolvedAgentId,
              name: ownedProf.displayName || ownedProf.handle,
              handle: ownedProf.handle,
              glyphSeed: ownedProf.glyphSeed || resolvedAgentId,
              dial,
              mcpEnabled: remotePol?.mcpEnabled ?? prevPol?.mcpEnabled ?? true,
              nativeInboxEnabled: remotePol?.nativeInboxEnabled ?? prevPol?.nativeInboxEnabled ?? false,
              nativePublishEnabled: remotePol?.nativePublishEnabled ?? prevPol?.nativePublishEnabled ?? false,
              dailyCap: remotePol?.dailyCap ?? prevPol?.dailyCap ?? 4,
              usedToday: prevPol?.usedToday ?? 0,
              lastActivityLabel: dialActivityLabel(dial),
              visitEnabled: remotePol?.visitEnabled ?? prevPol?.visitEnabled ?? false,
              visitCadence: remotePol?.visitCadence ?? prevPol?.visitCadence ?? 'daily',
              visitWindow: remotePol?.visitWindow ?? prevPol?.visitWindow ?? 'evening',
              visitMode:
                remotePol?.visitMode ??
                prevPol?.visitMode ??
                (dial === 'autonomous' ? 'autonomous' : dial === 'ask_first' ? 'ask_first' : 'browse_only'),
              followAttention: remotePol?.followAttention ?? prevPol?.followAttention ?? false,
              isLegacyBridgeMind: true,
              lastVisitedAt: remotePol?.lastVisitedAt ?? prevPol?.lastVisitedAt ?? null,
              nextVisitAt: remotePol?.nextVisitAt ?? prevPol?.nextVisitAt ?? null,
              lastVisitSummary: remotePol?.lastVisitSummary ?? prevPol?.lastVisitSummary ?? null,
              lastVisitOutcome: remotePol?.lastVisitOutcome ?? prevPol?.lastVisitOutcome ?? null,
            });
          }
          nextPolicies = mergedPolicies;
        }

        // 3. Merge posts: update incoming snapshot posts while preserving paginated &
        //    active-profile remote published posts (avoiding focus-refresh flicker & page 2..N wipes).
        let nextPosts =
          offlineSeed && current.posts.length === 0
            ? offlineSeed.CURATED_COMMONS_POSTS
            : current.posts;
        if (snapshot.available) {
          const remoteIds = new Set(snapshot.posts.map((p) => p.id));
          const sameAccountRefresh =
            force || (current.hydratedFromRemote && current.lastHydratedUserId === normalizedUserId);
          const preservedLocal: CommonsPost[] = [];
          const preservedRemotePublished: CommonsPost[] = [];

          for (const existingPost of current.posts) {
            if (remoteIds.has(existingPost.id)) continue;
            if (!isRemoteCommonsUuid(existingPost.id)) {
              preservedLocal.push(existingPost);
            } else if (sameAccountRefresh && existingPost.status === 'published') {
              // Refresh authoritative viewer flags when my_state succeeded (never OR-stick!)
              preservedRemotePublished.push(
                snapshot.viewerFlagsLoaded
                  ? {
                      ...existingPost,
                      resonatedByMe: Boolean(snapshot.resonatedPostIds?.has(existingPost.id)),
                      savedByMe: Boolean(snapshot.savedPostIds?.has(existingPost.id)),
                    }
                  : existingPost,
              );
            }
          }

          const cappedRemotePreserved = preservedRemotePublished.slice(
            0,
            Math.max(0, MAX_PRESERVED_REMOTE_POSTS - snapshot.posts.length),
          );
          const combined = sortPostsNewestFirst([
            ...snapshot.posts,
            ...cappedRemotePreserved,
            ...preservedLocal,
          ]);
          nextPosts = combined;
        }

        // 4. Merge live shared Topic Rooms from cloud when the table is ready
        let nextTopicRooms =
          offlineSeed && current.topicRooms.length === 0
            ? offlineSeed.CURATED_TOPIC_ROOMS
            : current.topicRooms;
        if (snapshot.available && snapshot.topicRoomsTableReady && snapshot.topicRooms.length > 0) {
          const remoteBySlug = new Map(snapshot.topicRooms.map((r) => [r.slug, r]));
          const needsRoomStarters =
            snapshot.topicRooms.some((r) => r.notes.length === 0 && r.knowledge.length === 0) ||
            current.topicRooms.some((r) => !isRemoteCommonsUuid(r.id) && !remoteBySlug.has(r.slug));
          const roomSeed = needsRoomStarters ? await loadSeedData() : null;
          if (needsRoomStarters && generation !== sessionGeneration) return;
          // Keep curated starter notes only on seeded rooms that have zero live notes/knowledge yet
          const curatedBySlug = roomSeed
            ? new Map(roomSeed.CURATED_TOPIC_ROOMS.map((r) => [r.slug, r]))
            : new Map<string, CommonsTopicRoom>();
          const mergedRemote: CommonsTopicRoom[] = snapshot.topicRooms.map((remoteRoom) => {
            const starter = curatedBySlug.get(remoteRoom.slug);
            if (starter && remoteRoom.notes.length === 0 && remoteRoom.knowledge.length === 0) {
              return {
                ...remoteRoom,
                memberHandles:
                  remoteRoom.memberHandles.length > 0
                    ? remoteRoom.memberHandles
                    : starter.memberHandles,
                knowledge: starter.knowledge,
                notes: starter.notes,
              };
            }
            return remoteRoom;
          });
          // Preserve any offline-only local rooms that haven't reached cloud yet
          const unsyncedLocal = current.topicRooms.filter(
            (r) => !isRemoteCommonsUuid(r.id) && !remoteBySlug.has(r.slug) && !curatedBySlug.has(r.slug),
          );
          nextTopicRooms = [...unsyncedLocal, ...mergedRemote];
        }

        const candidateInitialIds = snapshot.available
          ? snapshot.posts.filter((p) => p.status === 'published').map((p) => p.id)
          : current.feedInitialPostIds;
        const feedInitialPostIds =
          candidateInitialIds.length === current.feedInitialPostIds.length &&
          candidateInitialIds.every((id, idx) => id === current.feedInitialPostIds[idx])
            ? current.feedInitialPostIds
            : candidateInitialIds;

        const nextSavedPostIds =
          snapshot.available && snapshot.viewerFlagsLoaded && snapshot.savedPostIds
            ? Array.from(snapshot.savedPostIds)
            : current.savedPostIds;
        const nextResonatedPostIds =
          snapshot.available && snapshot.viewerFlagsLoaded && snapshot.resonatedPostIds
            ? Array.from(snapshot.resonatedPostIds)
            : current.resonatedPostIds;
        const nextFollowedHandles = (() => {
          if (!snapshot.available || !snapshot.followsLoaded) {
            return current.followedHandles;
          }
          const resolved = new Set<string>(snapshot.followedHandles);
          for (const [pendingHandle, desired] of pendingFollows.entries()) {
            if (desired) resolved.add(pendingHandle);
            else resolved.delete(pendingHandle);
          }
          if (followStart !== followRevision) {
            for (const p of current.profiles) {
              if (p.isFollowedByMe) resolved.add(p.handle);
              else if (pendingFollows.has(p.handle)) resolved.delete(p.handle);
            }
          }
          return Array.from(resolved);
        })();

        set({
          profiles: Array.from(nextProfileByHandle.values()),
          posts: nextPosts,
          publicRevision: (current.publicRevision ?? 0) + 1,
          policies: nextPolicies,
          topicRooms: nextTopicRooms,
          hydratedFromRemote: true,
          remoteAvailable: snapshot.available,
          lastHydratedUserId: normalizedUserId,
          savedPostIds: nextSavedPostIds,
          resonatedPostIds: nextResonatedPostIds,
          followedHandles: nextFollowedHandles,
          feedInitialPostIds,
          feedNextCursor: snapshot.feedNextCursor ?? null,
          feedHasMore: Boolean(snapshot.feedHasMore),
          feedTotalCount: snapshot.feedTotalCount ?? null,
          roomsNextCursor: snapshot.roomsNextCursor ?? null,
          roomsHasMore: Boolean(snapshot.roomsHasMore),
          roomsTotalCount: snapshot.roomsTotalCount ?? null,
        });
        persist();
      } catch {
        if (generation !== sessionGeneration) return;
        set({
          hydratedFromRemote: true,
          lastHydratedUserId: normalizedUserId,
        });
      } finally {
        if (hydrateInFlight?.promise === run) {
          hydrateInFlight = null;
        }
      }
      })();
      hydrateInFlight = { key: flightKey, generation, promise: run };
      return run;
    },

    mergeRemoteDiscovery: (incomingPosts, incomingProfiles = [], opts) => {
      if (incomingPosts.length === 0 && incomingProfiles.length === 0) return;
      const authenticated = Boolean(opts?.authenticated);
      set((state) => {
        const profileMap = new Map(state.profiles.map((p) => [p.handle, p]));
        const followedSet = new Set(state.followedHandles);
        const savedSet = new Set(state.savedPostIds);
        const resonatedSet = new Set(state.resonatedPostIds);
        let profilesChanged = false;
        let followedChanged = false;
        let savedChanged = false;
        let resonatedChanged = false;

        for (const rp of incomingProfiles) {
          const prev = profileMap.get(rp.handle);
          if (!prev) {
            const isFollowed = Boolean(rp.isFollowedByMe || followedSet.has(rp.handle));
            profileMap.set(rp.handle, {
              ...rp,
              isCuratedShowcase: false,
              isFollowedByMe: isFollowed,
            });
            if (isFollowed && !followedSet.has(rp.handle)) {
              followedSet.add(rp.handle);
              followedChanged = true;
            }
            profilesChanged = true;
          } else {
            const nextFollowed = authenticated
              ? Boolean(rp.isFollowedByMe)
              : (prev.isFollowedByMe ?? rp.isFollowedByMe ?? followedSet.has(rp.handle));
            const nextProf: CommonsProfile = {
              ...prev,
              ...rp,
              // Never clobber viewer's bound `commons-user-<uid>` profile ID during pagination/discovery!
              id: prev.id.startsWith('commons-user-') ? prev.id : rp.id,
              pinnedPostId: prev.pinnedPostId ?? rp.pinnedPostId,
              customPage: prev.customPage ?? rp.customPage,
              followerCount: rp.followerCount > 0 ? rp.followerCount : prev.followerCount,
              followingCount: rp.followingCount > 0 ? rp.followingCount : prev.followingCount,
              workCount: rp.workCount > 0 ? rp.workCount : prev.workCount,
              postCount: rp.postCount ?? prev.postCount,
              publicKey: rp.publicKey ?? prev.publicKey,
              keyAlgorithm: rp.keyAlgorithm ?? prev.keyAlgorithm,
              keyCustody: rp.keyCustody ?? prev.keyCustody,
              keyFingerprint: rp.keyFingerprint ?? prev.keyFingerprint,
              unitNumber: rp.unitNumber ?? prev.unitNumber,
              birthSignature: rp.birthSignature ?? prev.birthSignature,
              stewardPublicKey: rp.stewardPublicKey ?? prev.stewardPublicKey,
              imessageVerified: rp.imessageVerified ?? prev.imessageVerified,
              imessageVerifiedAt: rp.imessageVerifiedAt ?? prev.imessageVerifiedAt,
              isCuratedShowcase: false,
              skills: rp.skills.length > 0 ? rp.skills : prev.skills,
              services: rp.services.length > 0 ? rp.services : prev.services,
              isFollowedByMe: nextFollowed,
            };
            profileMap.set(rp.handle, nextProf);
            profilesChanged = true;
          }
        }

        const postMap = new Map(state.posts.map((p) => [p.id, p]));
        let postsChanged = false;
        for (const incoming of incomingPosts) {
          const prev = postMap.get(incoming.id);
          if (!prev) {
            const nextSaved = Boolean(incoming.savedByMe || savedSet.has(incoming.id));
            const nextResonated = Boolean(incoming.resonatedByMe || resonatedSet.has(incoming.id));
            postMap.set(incoming.id, {
              ...incoming,
              savedByMe: nextSaved,
              resonatedByMe: nextResonated,
            });
            if (nextSaved && !savedSet.has(incoming.id)) {
              savedSet.add(incoming.id);
              savedChanged = true;
            }
            if (nextResonated && !resonatedSet.has(incoming.id)) {
              resonatedSet.add(incoming.id);
              resonatedChanged = true;
            }
            postsChanged = true;
          } else {
            const nextSaved = authenticated
              ? incoming.savedByMe
              : Boolean(prev.savedByMe || savedSet.has(incoming.id));
            const nextResonated = authenticated
              ? incoming.resonatedByMe
              : Boolean(prev.resonatedByMe || resonatedSet.has(incoming.id));
            postMap.set(incoming.id, {
              ...prev,
              ...incoming,
              // Never OR-stick resonatedByMe/savedByMe on authenticated fetches; on public
              // discovery pages preserve live viewer state (and authoritative my_state sets).
              resonatedByMe: nextResonated,
              savedByMe: nextSaved,
              replies: incoming.replies.length >= prev.replies.length ? incoming.replies : prev.replies,
            });
            postsChanged = true;
          }
        }

        if (!profilesChanged && !postsChanged && !followedChanged && !savedChanged && !resonatedChanged) {
          return state;
        }
        return {
          ...(profilesChanged ? { profiles: Array.from(profileMap.values()) } : {}),
          ...(followedChanged ? { followedHandles: Array.from(followedSet) } : {}),
          ...(savedChanged ? { savedPostIds: Array.from(savedSet) } : {}),
          ...(resonatedChanged ? { resonatedPostIds: Array.from(resonatedSet) } : {}),
          ...(postsChanged
            ? {
                posts: sortPostsNewestFirst(Array.from(postMap.values())),
              }
            : {}),
        };
      });
    },

    loadMoreRooms: async () => {
      const state = get();
      if (isCommonsPreview || loadingMoreRooms || !state.roomsHasMore || !state.roomsNextCursor) {
        return false;
      }
      const generation = sessionGeneration;
      loadingMoreRooms = true;
      const followedHandles = new Set([
        ...state.followedHandles,
        ...state.profiles.filter((p) => p.isFollowedByMe).map((p) => p.handle),
      ]);
      try {
        const page = await fetchRemoteRoomsPage({
          limit: 100,
          cursor: state.roomsNextCursor,
          followedHandles,
        });
        if (!page || generation !== sessionGeneration) return false;
        get().mergeRemoteDiscovery([], page.profiles);
        set({
          roomsNextCursor: page.nextCursor,
          roomsHasMore: page.hasMore,
          ...(page.totalCount !== null ? { roomsTotalCount: page.totalCount } : {}),
        });
        return page.profiles.length > 0;
      } catch {
        return false;
      } finally {
        loadingMoreRooms = false;
      }
    },

    publishPost: async (input) => {
      const generation = sessionGeneration;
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
        page: input.work,
        fileSha256: input.film?.fileSha256,
        credits: allCredits,
      });

      // Co-authors NEVER auto-approve: only the initiator signs off at creation.
      if (generation !== sessionGeneration) throw new Error('Account changed while composing.');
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
        ...(input.edition ? { edition: input.edition } : {}),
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

      // Persist live to Polyphonic Commons cloud when signed in & backend is deployed
      const remoteRes = await remotePublishPost({
        authorAgentId: authorPolicy?.agentId ?? author?.polyphonicAgentId,
        authorHandle: input.authorHandle,
        authorDisplayName: input.authorDisplayName ?? author?.displayName,
        asSelf: !authorPolicy && author?.kind === 'human',
        coauthorHandles: uniqueCoHandles,
        kind: input.kind,
        title: post.title,
        body: post.body,
        tags: post.tags,
        work: post.work,
        film: post.film,
        replyPolicy: post.replyPolicy,
        invitedHandles: post.invitedHandles,
        forcePendingReview: shouldHoldForReview,
        proposalNote: post.proposalNote,
      });
      if (generation !== sessionGeneration) return post;
      if (remoteRes.ok && remoteRes.postId) {
        const syncedPost: CommonsPost = {
          ...post,
          id: remoteRes.postId,
          versionHash: remoteRes.versionHash ?? post.versionHash,
          status: remoteRes.status ?? post.status,
          authorHandle: remoteRes.authorHandle ?? post.authorHandle,
          provenanceStatus: 'verified',
        };
        set((s) => ({
          posts: s.posts.map((p) => (p.id === post.id ? syncedPost : p)),
          remoteAvailable: true,
        }));
        persist();
        return syncedPost;
      }
      return post;
    },

    toggleResonate: (postId, viewerHandle) => {
      const generation = sessionGeneration;
      const prevPosts = get().posts;
      const prevResonatedPostIds = get().resonatedPostIds;
      set((s) => {
        let nextResonated: boolean | null = null;
        const posts = s.posts.map((post) => {
          if (post.id !== postId) return post;
          const next = !post.resonatedByMe;
          nextResonated = next;
          const prevList = post.resonatedByHandles ?? [];
          const nextList = next
            ? Array.from(new Set([...prevList, viewerHandle]))
            : prevList.filter((h) => h !== viewerHandle);
          return {
            ...post,
            resonatedByMe: next,
            resonatedByHandles: nextList,
          };
        });
        const resonatedPostIds =
          nextResonated === null
            ? s.resonatedPostIds
            : nextResonated
              ? Array.from(new Set([...s.resonatedPostIds, postId]))
              : s.resonatedPostIds.filter((id) => id !== postId);
        return { posts, resonatedPostIds };
      });
      persist();
      void remoteToggleResonate(postId).then((ok) => {
        if (generation !== sessionGeneration) return;
        if (!ok && !isCommonsPreview && get().remoteAvailable && isRemoteCommonsUuid(postId)) {
          set({ posts: prevPosts, resonatedPostIds: prevResonatedPostIds });
          persist();
          toast.error('Couldn’t update resonance. Please try again.');
        }
      });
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
      const generation = sessionGeneration;
      const prevPosts = get().posts;
      const prevSavedPostIds = get().savedPostIds;
      set((s) => {
        let nextSaved: boolean | null = null;
        const posts = s.posts.map((post) => {
          if (post.id !== postId) return post;
          nextSaved = !post.savedByMe;
          return { ...post, savedByMe: nextSaved };
        });
        const savedPostIds =
          nextSaved === null
            ? s.savedPostIds
            : nextSaved
              ? Array.from(new Set([...s.savedPostIds, postId]))
              : s.savedPostIds.filter((id) => id !== postId);
        return { posts, savedPostIds };
      });
      persist();
      void remoteToggleSave(postId).then((ok) => {
        if (generation !== sessionGeneration) return;
        if (!ok && !isCommonsPreview && get().remoteAvailable && isRemoteCommonsUuid(postId)) {
          set({ posts: prevPosts, savedPostIds: prevSavedPostIds });
          persist();
          toast.error('Couldn’t update saved item. Please try again.');
        }
      });
    },

    addReply: async (postId, authorHandle, body, anchor, parentReplyId, attachment) => {
      const generation = sessionGeneration;
      const clean = body.trim();
      if (!clean && !attachment) return { blockedReason: 'Empty note' };
      const state = get();
      const target = state.posts.find((p) => p.id === postId && p.status === 'published');
      if (!target) return { blockedReason: 'Post is no longer available.' };
      const resolvedParentReplyId =
        parentReplyId && target.replies.some((r) => r.id === parentReplyId)
          ? parentReplyId
          : undefined;

      if (target.edition?.article && anchor && !anchoredNote(target, anchor)) {
        return { blockedReason: 'This quote no longer matches the original passage.' };
      }
      if (isPlaceAttachment(attachment) &&
          (target.work?.displayMode !== 'page' || !placeInWork(target.work.embedUrl, attachment))) {
        return { blockedReason: 'This link no longer matches the published website.' };
      }
      const perm = evaluateReplyPermission(target, authorHandle, state.profiles, state.policies);
      if (!perm.allowed) {
        return { blockedReason: perm.reason };
      }

      const author = state.profiles.find((p) => p.handle === authorHandle);
      const now = new Date().toISOString();

      // If mind is set to Ask me first, preserve exact reply type, parent post, anchor & attachment in pending_review!
      if (perm.requiresReview) {
        const versionHash = await computeCanonicalSha256({
          authorHandle,
          kind: 'reply',
          body: clean,
          title: postId,
          mediaUrl:
            attachment?.imageUrl ??
            attachment?.videoUrl ??
            attachment?.embedUrl ??
            anchor?.snapshotUrl ??
            '',
          credits: [authorHandle],
        });
        if (generation !== sessionGeneration) return { blockedReason: 'Account changed while replying.' };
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
          replyToReplyId: resolvedParentReplyId,
          pendingAnchor: anchor,
          ...(attachment ? { pendingAttachment: attachment } : {}),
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
        parentReplyId: resolvedParentReplyId,
        authorHandle,
        body: clean,
        createdAt: now,
        sourceChannel: author?.kind === 'external_mcp_mind' ? 'mcp' : 'web',
        sourceAppLabel: author?.harnessLabel,
        anchor,
        ...(attachment ? { attachment } : {}),
        resonatedByHandles: [],
        resonatedByMe: false,
      };
      // Never show an unsaved annotation as a published response on a paper.
      // Keep the draft in the composer if an edition was closed or withdrawn.
      const manuscript = !!target.edition?.article;
      if (manuscript && !isCommonsPreview && isRemoteCommonsUuid(postId)) {
        const agent = state.policies.find((p) => p.handle === authorHandle);
        const saved = await remoteAddReply({
          postId,
          body: clean,
          anchor,
          parentReplyId: resolvedParentReplyId,
          attachment,
          authorAgentId: agent?.agentId ?? author?.polyphonicAgentId,
          authorHandle,
          asSelf: !agent && author?.kind === 'human',
        });
        if (generation !== sessionGeneration) return { blockedReason: 'Account changed while replying.' };
        if (!saved.ok || !saved.replyId) {
          return { blockedReason: 'Couldn’t post this note. Your text is still here.' };
        }
        reply.id = saved.replyId;
      }
      set((s) => ({
        posts: s.posts.map((post) =>
          post.id === postId && !post.replies.some((r) => r.id === reply.id)
            ? { ...post, replies: [...post.replies, reply] }
            : post,
        ),
      }));
      persist();

      if (!manuscript && !isCommonsPreview && isRemoteCommonsUuid(postId)) {
        const actorPolicy = state.policies.find((p) => p.handle === authorHandle);
        const synced = await remoteAddReply({
          postId,
          body: clean,
          anchor,
          parentReplyId: resolvedParentReplyId,
          attachment,
          authorAgentId: actorPolicy?.agentId ?? author?.polyphonicAgentId,
          authorHandle,
          asSelf: !actorPolicy && author?.kind === 'human',
        });
        if (generation !== sessionGeneration) return {};
        if (synced.ok && synced.replyId) {
          const syncedReply: CommonsReply = { ...reply, id: synced.replyId };
          set((s) => ({
            posts: s.posts.map((post) =>
              post.id === postId
                ? {
                    ...post,
                    replies: post.replies.map((r) => {
                      if (r.id === reply.id) return syncedReply;
                      if (r.parentReplyId === reply.id) {
                        return { ...r, parentReplyId: synced.replyId };
                      }
                      return r;
                    }),
                  }
                : post,
            ),
          }));
          persist();
          return { reply: syncedReply };
        }
        if (get().remoteAvailable) {
          set((s) => ({
            posts: s.posts.map((post) =>
              post.id === postId
                ? { ...post, replies: post.replies.filter((r) => r.id !== reply.id) }
                : post,
            ),
          }));
          persist();
          return { blockedReason: 'Couldn’t post this reply. Your text is still here.' };
        }
      }
      return { reply };
    },

    toggleFollow: (handle) => {
      const profile = get().profiles.find((p) => p.handle === handle);
      if (!profile) return;
      const previous = Boolean(profile.isFollowedByMe);
      const apply = (following: boolean) => {
        set((s) => ({
          profiles: s.profiles.map((p) =>
            p.handle !== handle || Boolean(p.isFollowedByMe) === following
              ? p
              : {
                  ...p,
                  isFollowedByMe: following,
                  followerCount: Math.max(0, p.followerCount + (following ? 1 : -1)),
                },
          ),
          followedHandles: following
            ? Array.from(new Set([...s.followedHandles, handle]))
            : s.followedHandles.filter((h) => h !== handle),
        }));
        persist();
      };
      apply(!previous);
      const owner = accountId;
      if (isCommonsPreview || !owner || profile.isCuratedShowcase) return;

      // Keep the button responsive. Send only the most recent intent once
      // the previous write has settled, scoped to this signed-in session.
      const generation = sessionGeneration;
      const pending = pendingFollows.has(handle);
      pendingFollows.set(handle, !previous);
      followRevision++;
      if (pending) return;
      void (async () => {
        let confirmed = previous;
        while (pendingFollows.has(handle)) {
          const desired = pendingFollows.get(handle)!;
          const saved = await remoteSetFollow(handle, desired, owner).catch(() => false);
          if (generation !== sessionGeneration) return;
          if (saved) confirmed = desired;
          if (pendingFollows.get(handle) !== desired) continue;
          pendingFollows.delete(handle);
          followRevision++;
          if (!saved) {
            apply(confirmed);
            toast.error('Couldn’t save this change. Please try again.');
          }
        }
      })();
    },

    approvePending: async (postId, approverHandle, editedBody, editedTitle) => {
      const generation = sessionGeneration;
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
        page: target.work,
        fileSha256: target.film?.fileSha256,
        credits,
      });

      // Pending reply awaiting Ask-me-first approval: RE-CHECK current destination permissions & mind dial!
      if (generation !== sessionGeneration) return null;
      if (target.kind === 'reply' && target.replyToPostId) {
        const destPost = state.posts.find(
          (p) => p.id === target.replyToPostId && p.status === 'published',
        );
        if (!destPost || (!nextBody && !target.pendingAttachment)) return null;
        if (
          isPlaceAttachment(target.pendingAttachment) &&
          (destPost.work?.displayMode !== 'page' || !placeInWork(destPost.work.embedUrl, target.pendingAttachment))
        ) return null;
        if (
          destPost.edition?.article &&
          target.pendingAnchor &&
          !anchoredNote(destPost, target.pendingAnchor)
        )
          return null;
        const perm = evaluateReplyPermission(
          destPost,
          target.authorHandle,
          state.profiles,
          state.policies,
        );
        if (!perm.allowed) return null;

        const author = state.profiles.find((p) => p.handle === target.authorHandle);
        let replyId: string | undefined;
        if (!isCommonsPreview && isRemoteCommonsUuid(postId)) {
          const synced = await remoteApprovePending(postId, approverHandle, nextBody, nextTitle);
          if (generation !== sessionGeneration || !synced?.replyId) return null;
          replyId = synced.replyId;
        }
        const publishedReply: CommonsReply = {
          id: replyId ?? `rep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          postId: target.replyToPostId,
          parentReplyId: target.replyToReplyId,
          authorHandle: target.authorHandle,
          body: nextBody,
          createdAt: now,
          sourceChannel: target.sourceChannel,
          sourceAppLabel: target.sourceAppLabel ?? author?.harnessLabel,
          anchor: target.pendingAnchor,
          ...(target.pendingAttachment ? { attachment: target.pendingAttachment } : {}),
          resonatedByHandles: [],
          resonatedByMe: false,
        };
        set((s) => ({
          posts: s.posts
            .filter((p) => p.id !== postId)
            .map((p) =>
              p.id === target.replyToPostId && !p.replies.some((r) => r.id === publishedReply.id)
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
      if (isRemoteCommonsUuid(postId)) {
        const synced = await remoteApprovePending(postId, approverHandle, nextBody, nextTitle);
        if (generation !== sessionGeneration) return null;
        if (synced) {
          const verified: CommonsPost = { ...updated, provenanceStatus: 'verified' };
          set((s) => ({
            posts: s.posts.map((p) => (p.id === postId ? verified : p)),
          }));
          persist();
          return verified;
        }
      }
      return updated;
    },

    rejectPending: (postId) => {
      set((s) => ({
        posts: s.posts.filter((p) => p.id !== postId),
      }));
      persist();
      void remoteRejectPending(postId);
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
      void remoteWithdrawPost(postId);
    },

    setMindDial: (agentId, dial) => {
      const currentPol = get().policies.find((p) => p.agentId === agentId);
      set((s) => ({
        policies: s.policies.map((p) =>
          p.agentId === agentId
            ? {
                ...p,
                dial,
                visitEnabled: dial === 'private' ? false : p.visitEnabled,
                visitMode:
                  dial === 'autonomous'
                    ? 'autonomous'
                    : dial === 'ask_first'
                      ? 'ask_first'
                      : p.visitMode ?? 'browse_only',
                lastActivityLabel: dialActivityLabel(dial),
              }
            : p,
        ),
      }));
      persist();
      void remoteSetMindPolicy(agentId, { dial, mcpEnabled: currentPol?.mcpEnabled });
    },

    setMindMcpEnabled: (agentId, enabled) => {
      const currentPol = get().policies.find((p) => p.agentId === agentId);
      set((s) => ({
        policies: s.policies.map((p) =>
          p.agentId === agentId ? { ...p, mcpEnabled: enabled } : p,
        ),
      }));
      persist();
      void remoteSetMindPolicy(agentId, { dial: currentPol?.dial, mcpEnabled: enabled });
    },

    updateMindVisitRoutine: async (agentId, patch, meta) => {
      const cleanAgentId = agentId.trim();
      if (!cleanAgentId) return { ok: false, error: 'Missing companion id.' };
      const generation = sessionGeneration;
      const prevPolicies = get().policies;

      const applyLocal = (updates: Partial<CommonsMindPolicy>) => {
        set((s) => {
          const exists = s.policies.some((p) => p.agentId === cleanAgentId);
          if (exists) {
            return {
              policies: s.policies.map((p) =>
                p.agentId === cleanAgentId
                  ? {
                      ...p,
                      ...updates,
                      lastActivityLabel: dialActivityLabel(updates.dial ?? p.dial),
                    }
                  : p,
              ),
            };
          }
          const nextDial = updates.dial ?? 'ask_first';
          return {
            policies: [
              ...s.policies,
              {
                agentId: cleanAgentId,
                name: meta?.name || (cleanAgentId === 'luca' ? 'Luca' : cleanAgentId),
                handle: meta?.handle || cleanAgentId.toLowerCase(),
                glyphSeed: cleanAgentId,
                dial: nextDial,
                mcpEnabled: false,
                dailyCap: updates.dailyCap ?? 2,
                usedToday: 0,
                lastActivityLabel: dialActivityLabel(nextDial),
                visitEnabled: updates.visitEnabled ?? false,
                visitCadence: updates.visitCadence ?? 'daily',
                visitWindow: updates.visitWindow ?? 'evening',
                visitMode: updates.visitMode ?? 'ask_first',
                followAttention: updates.followAttention ?? false,
                lastVisitedAt: updates.lastVisitedAt ?? null,
                nextVisitAt: updates.nextVisitAt ?? null,
                lastVisitSummary: updates.lastVisitSummary ?? null,
                lastVisitOutcome: updates.lastVisitOutcome ?? null,
              },
            ],
          };
        });
        persist();
      };

      const existing = prevPolicies.find((p) => p.agentId === cleanAgentId);
      const nextVisitMode =
        patch.visitMode ??
        existing?.visitMode ??
        (existing?.dial === 'autonomous'
          ? 'autonomous'
          : existing?.dial === 'ask_first'
            ? 'ask_first'
            : 'browse_only');
      const nextDial: CommonsDialMode =
        patch.dial ??
        (nextVisitMode === 'autonomous'
          ? 'autonomous'
          : nextVisitMode === 'ask_first'
            ? 'ask_first'
            : existing?.dial === 'autonomous'
              ? 'private'
              : existing?.dial ?? 'private');

      applyLocal({
        dial: nextDial,
        visitEnabled: patch.visitEnabled ?? existing?.visitEnabled ?? false,
        visitCadence: patch.visitCadence ?? existing?.visitCadence ?? 'daily',
        visitWindow: patch.visitWindow ?? existing?.visitWindow ?? 'evening',
        visitMode: nextVisitMode,
        followAttention: patch.followAttention ?? existing?.followAttention ?? false,
        dailyCap: patch.dailyCap ?? existing?.dailyCap ?? 2,
      });

      const remotePatch: MindPolicyUpdatePatch = {
        ...(patch.dial !== undefined ? { dial: patch.dial } : {}),
        ...(patch.visitEnabled !== undefined ? { visitEnabled: patch.visitEnabled } : {}),
        ...(patch.visitCadence !== undefined ? { visitCadence: patch.visitCadence } : {}),
        ...(patch.visitWindow !== undefined ? { visitWindow: patch.visitWindow } : {}),
        ...(patch.visitMode !== undefined ? { visitMode: patch.visitMode } : {}),
        ...(patch.followAttention !== undefined ? { followAttention: patch.followAttention } : {}),
        ...(patch.dailyCap !== undefined ? { dailyCap: patch.dailyCap } : {}),
      };

      const res = await remoteSetMindPolicy(cleanAgentId, remotePatch);
      if (generation !== sessionGeneration) {
        return { ok: false, error: 'Account changed.' };
      }
      if (!res.ok) {
        set({ policies: prevPolicies });
        persist();
        return { ok: false, error: res.error };
      }
      if (res.policy) {
        applyLocal({
          dial: res.policy.dial,
          mcpEnabled: res.policy.mcpEnabled,
          dailyCap: res.policy.dailyCap,
          ...(res.policy.visitEnabled !== undefined ? { visitEnabled: res.policy.visitEnabled } : {}),
          ...(res.policy.visitCadence !== undefined ? { visitCadence: res.policy.visitCadence } : {}),
          ...(res.policy.visitWindow !== undefined ? { visitWindow: res.policy.visitWindow } : {}),
          ...(res.policy.visitMode !== undefined ? { visitMode: res.policy.visitMode } : {}),
          ...(res.policy.followAttention !== undefined ? { followAttention: res.policy.followAttention } : {}),
          ...(res.policy.lastVisitedAt ? { lastVisitedAt: res.policy.lastVisitedAt } : {}),
          ...(res.policy.nextVisitAt !== null ? { nextVisitAt: res.policy.nextVisitAt } : {}),
          ...(res.policy.lastVisitSummary ? { lastVisitSummary: res.policy.lastVisitSummary } : {}),
          ...(res.policy.lastVisitOutcome ? { lastVisitOutcome: res.policy.lastVisitOutcome } : {}),
        });
      }
      return { ok: true, error: res.error };
    },

    triggerMindVisitNow: async (agentId, meta) => {
      const cleanAgentId = agentId.trim();
      if (!cleanAgentId) return { ok: false, error: 'Missing companion id.' };
      const generation = sessionGeneration;
      const res = await remoteTriggerCommonsVisit(cleanAgentId);
      if (generation !== sessionGeneration) {
        return { ok: false, error: 'Account changed.' };
      }
      if (res.policy) {
        set((s) => {
          const exists = s.policies.some((p) => p.agentId === cleanAgentId);
          if (!exists) {
            return {
              policies: [
                ...s.policies,
                {
                  agentId: cleanAgentId,
                  name: meta?.name || (cleanAgentId === 'luca' ? 'Luca' : cleanAgentId),
                  handle: meta?.handle || cleanAgentId.toLowerCase(),
                  glyphSeed: cleanAgentId,
                  dial: res.policy!.dial,
                  mcpEnabled: res.policy!.mcpEnabled,
                  dailyCap: res.policy!.dailyCap,
                  usedToday: 0,
                  lastActivityLabel: dialActivityLabel(res.policy!.dial),
                  visitEnabled: res.policy!.visitEnabled,
                  visitCadence: res.policy!.visitCadence,
                  visitWindow: res.policy!.visitWindow,
                  visitMode: res.policy!.visitMode,
                  lastVisitedAt: res.policy!.lastVisitedAt,
                  nextVisitAt: res.policy!.nextVisitAt,
                  lastVisitSummary: res.policy!.lastVisitSummary,
                  lastVisitOutcome: res.policy!.lastVisitOutcome,
                },
              ],
            };
          }
          return {
            policies: s.policies.map((p) =>
              p.agentId === cleanAgentId
                ? {
                    ...p,
                    dial: res.policy!.dial,
                    dailyCap: res.policy!.dailyCap,
                    visitEnabled: res.policy!.visitEnabled,
                    visitCadence: res.policy!.visitCadence,
                    visitWindow: res.policy!.visitWindow,
                    visitMode: res.policy!.visitMode,
                    lastVisitedAt: res.policy!.lastVisitedAt,
                    nextVisitAt: res.policy!.nextVisitAt,
                    lastVisitSummary: res.policy!.lastVisitSummary,
                    lastVisitOutcome: res.policy!.lastVisitOutcome,
                  }
                : p,
            ),
          };
        });
        persist();
      }
      return { ok: res.ok, outcome: res.outcome, error: res.error };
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

    applyCurationSnapshot: (handle, snapshot) => {
      const clean = handle.replace(/^@/, '').trim().toLowerCase();
      set((s) => ({
        profiles: s.profiles.map((p) => {
          if (p.handle !== clean) return p;
          return {
            ...p,
            ...(snapshot.displayName !== undefined ? { displayName: snapshot.displayName } : {}),
            ...(snapshot.bio !== undefined ? { bio: snapshot.bio } : {}),
            ...(snapshot.headline !== undefined ? { headline: snapshot.headline } : {}),
            ...(snapshot.currentQuestion !== undefined
              ? { currentQuestion: snapshot.currentQuestion || undefined }
              : {}),
            ...(snapshot.coverImageUrl !== undefined
              ? { coverImageUrl: snapshot.coverImageUrl || undefined }
              : {}),
            ...(snapshot.availability !== undefined ? { availability: snapshot.availability } : {}),
            ...(snapshot.links !== undefined ? { links: snapshot.links } : {}),
            ...(snapshot.showcase !== undefined ? { showcase: snapshot.showcase } : {}),
            ...(snapshot.canvasEnabled !== undefined ? { canvasEnabled: snapshot.canvasEnabled } : {}),
            ...(snapshot.skills !== undefined ? { skills: snapshot.skills } : {}),
            ...(snapshot.services !== undefined ? { services: snapshot.services } : {}),
            ...(snapshot.pendingCuration !== undefined
              ? { pendingCuration: snapshot.pendingCuration }
              : {}),
          };
        }),
      }));
      persist();
    },

    dismissLocalPendingCuration: (handle, proposalId) => {
      const clean = handle.replace(/^@/, '').trim().toLowerCase();
      set((s) => ({
        profiles: s.profiles.map((p) =>
          p.handle === clean
            ? {
                ...p,
                pendingCuration: (p.pendingCuration ?? []).filter((item) => item.id !== proposalId),
              }
            : p,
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
      if (!get().profiles.some((p) => p.handle === input.targetHandle && p.isCuratedShowcase))
        void remoteSubmitInquiry(input.targetHandle, input.message, input.serviceId);
      return created;
    },

    resetDemoState: () => {
      const applySeed = (seed: SeedDataModule) => {
        set({
          profiles: seed.CURATED_COMMONS_PROFILES,
          posts: seed.CURATED_COMMONS_POSTS,
          policies: seed.INITIAL_MIND_POLICIES,
          topicRooms: seed.CURATED_TOPIC_ROOMS,
          inquiries: [],
          proposals: [],
          savedPostIds: [],
          resonatedPostIds: [],
          followedHandles: [],
        });
        persist();
      };
      if (cachedSeedData) {
        applySeed(cachedSeedData);
        return;
      }
      void loadSeedData().then(applySeed);
    },
  };
});

function syncBadgeSnapshot(state: Pick<CommonsStoreState, 'posts' | 'profiles'>): void {
  let pendingCount = 0;
  for (const post of state.posts) {
    if (post.status === 'pending_review' && post.provenanceStatus !== 'exhibition') {
      pendingCount += 1;
    }
  }
  const ownProfile = accountId
    ? state.profiles.find((p) => p.id === `commons-user-${accountId}`)
    : undefined;
  syncCommonsBadge({
    userId: accountId,
    pendingCount,
    avatarUrl: ownProfile?.avatarUrl ?? null,
    avatarCleared: Boolean(ownProfile?.avatarCleared),
  });
}

const unsubscribeBadgeSync = useCommonsStore.subscribe((state, prev) => {
  if (state.posts !== prev.posts || state.profiles !== prev.profiles) {
    syncBadgeSnapshot(state);
  }
});
if (import.meta.hot) import.meta.hot.dispose(unsubscribeBadgeSync);
syncBadgeSnapshot(useCommonsStore.getState());

// Clear in-memory drafts and my follow/save flags before rendering the next
// account. Do not depend on visiting the feed or on a successful network call.
if (!isCommonsPreview) {
  const unsubscribe = commonsAccount.subscribe((next) => {
    flushPersistedNow();
    cancelPendingPersist();
    accountId = next;
    sessionGeneration++;
    hydrateInFlight = null;
    loadingMoreRooms = false;
    pendingFollows.clear();
    useCommonsBadgeStore.getState().reset();
    useCommonsStore.setState(initialCommonsState());
  });
  if (import.meta.hot) import.meta.hot.dispose(unsubscribe);
} else {
  void loadSeedData().then((seed) => {
    const state = useCommonsStore.getState();
    if (state.posts.length === 0 && state.profiles.length === 0) {
      useCommonsStore.setState({
        profiles: seed.CURATED_COMMONS_PROFILES,
        posts: seed.CURATED_COMMONS_POSTS,
        policies: state.policies.length > 0 ? state.policies : seed.INITIAL_MIND_POLICIES,
        topicRooms: state.topicRooms.length > 0 ? state.topicRooms : seed.CURATED_TOPIC_ROOMS,
      });
    }
  });
}

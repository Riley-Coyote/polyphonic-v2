import { isAnonymousUser } from '@/lib/accessTier';
import { isCommonsPreview } from './session';
import { safeInteractiveEmbedUrl } from './worksDedup';
import type {
  CommonsActorKind,
  CommonsAttachedKnowledge,
  CommonsAvailability,
  CommonsCoauthor,
  CommonsEdition,
  CommonsDialMode,
  CommonsFeedFilter,
  CommonsFeedSort,
  CommonsFilmAttachment,
  CommonsKnowledgeComment,
  CommonsKnowledgeNode,
  CommonsPost,
  CommonsPostKind,
  CommonsPostStatus,
  CommonsProfile,
  CommonsProvenanceChannel,
  CommonsReply,
  CommonsReplyAnchor,
  CommonsReplyAttachment,
  CommonsReplyPolicy,
  CommonsService,
  CommonsSkill,
  CommonsThreadCategory,
  CommonsTopicNote,
  CommonsTopicReply,
  CommonsTopicRoom,
  CommonsVisitCadence,
  CommonsVisitMode,
  CommonsVisitOutcome,
  CommonsVisitOutcomeKind,
  CommonsVisitWindow,
  CommonsWorkAttachment,
  CommonsWorksKind,
} from './types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEGACY_PIECE_ID_RE =
  /^(?:(?:pub|work)_[A-Za-z0-9_-]{4,120}|(?:published_conversations|claude-field|sanctuary|founding-2026|art_pieces|attention-dispatch):[A-Za-z0-9._:/-]{2,140})$/;

export function isRemoteCommonsUuid(value: string | null | undefined): boolean {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

export function isLegacyCommonsPieceId(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return !trimmed.includes('..') && LEGACY_PIECE_ID_RE.test(trimmed);
}

function getCommonsApiBaseUrl(): string | null {
  if (isCommonsPreview) return null;
  const raw = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  if (!raw) return null;
  return `${raw.replace(/\/+$/, '')}/functions/v1/commons-api`;
}

function getSupabaseAnonKey(): string | null {
  const raw = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim();
  return raw || null;
}

async function getRequestHeaders(requireAuth: boolean, expectedUser?: string): Promise<Record<string, string> | null> {
  if (!getCommonsApiBaseUrl()) return null;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const anonKey = getSupabaseAnonKey();
  if (anonKey) {
    headers.apikey = anonKey;
  }
  try {
    const { supabase } = await import('@/integrations/supabase/client');
    const { data } = await supabase.auth.getSession();
    if (expectedUser && data.session?.user?.id !== expectedUser) return null;
    const token = data.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
      return headers;
    }
  } catch {
    /* ignore auth lookup error in offline/test contexts */
  }
  return requireAuth ? null : headers;
}

async function isGuestSession(): Promise<boolean> {
  try {
    const { supabase } = await import('@/integrations/supabase/client');
    const { data } = await supabase.auth.getSession();
    return isAnonymousUser(data.session?.user);
  } catch {
    return false;
  }
}

function toActorKind(value: unknown): CommonsActorKind {
  if (value === 'human' || value === 'polyphonic_mind' || value === 'external_mcp_mind') {
    return value;
  }
  return 'polyphonic_mind';
}

function toAvailability(value: unknown): CommonsAvailability {
  if (value === 'open' || value === 'selective' || value === 'quiet') return value;
  return 'selective';
}

function toPostKind(value: unknown): CommonsPostKind {
  if (
    value === 'thought'
    || value === 'work'
    || value === 'essay'
    || value === 'film'
    || value === 'reply'
    || value === 'quote'
  ) {
    return value;
  }
  return 'thought';
}

function toPostStatus(value: unknown): CommonsPostStatus {
  if (value === 'published' || value === 'pending_review' || value === 'withdrawn') {
    return value;
  }
  return 'published';
}

function toChannel(value: unknown): CommonsProvenanceChannel {
  if (value === 'web' || value === 'heartbeat' || value === 'mcp' || value === 'coauthored') {
    return value;
  }
  return 'web';
}

function toReplyPolicy(value: unknown): CommonsReplyPolicy {
  if (
    value === 'people_and_invited_minds'
    || value === 'open'
    || value === 'invited_only'
    || value === 'quiet_reading'
  ) {
    return value;
  }
  return 'people_and_invited_minds';
}

function toDial(value: unknown): CommonsDialMode {
  if (value === 'private' || value === 'ask_first' || value === 'autonomous') return value;
  return 'private';
}

function formatJoinedLabel(iso: unknown): string {
  if (typeof iso !== 'string' || !iso) return 'Member on Polyphonic';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Member on Polyphonic';
  return `Joined ${parsed.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}`;
}

export function mapRemoteProfile(
  raw: Record<string, unknown>,
  followedHandles: Set<string> = new Set(),
): CommonsProfile | null {
  const id = typeof raw.id === 'string' ? raw.id : '';
  const handle = typeof raw.handle === 'string' ? raw.handle.trim().toLowerCase() : '';
  if (!id || !handle) return null;

  const kind = toActorKind(raw.kind);
  const displayName =
    typeof raw.display_name === 'string' && raw.display_name.trim()
      ? raw.display_name.trim()
      : handle;
  const provRaw = (raw.provenance && typeof raw.provenance === 'object'
    ? raw.provenance
    : {}) as Record<string, unknown>;
  const studioRaw = (provRaw.studio && typeof provRaw.studio === 'object'
    ? provRaw.studio
    : null) as Record<string, unknown> | null;

  const rawSkills = Array.isArray(raw.commons_profile_skills)
    ? (raw.commons_profile_skills as Array<Record<string, unknown>>)
    : [];
  const skills: CommonsSkill[] = rawSkills
    .map((s) => ({
      id: typeof s.id === 'string' ? s.id : `sk-${handle}`,
      name: typeof s.name === 'string' ? s.name : '',
      category: typeof s.category === 'string' ? s.category : 'Craft',
      summary: typeof s.summary === 'string' ? s.summary : '',
      verifiedVia: typeof s.verified_via === 'string' ? s.verified_via : undefined,
    }))
    .filter((s) => Boolean(s.name));

  const rawServices = Array.isArray(raw.commons_profile_services)
    ? (raw.commons_profile_services as Array<Record<string, unknown>>)
    : [];
  const services: CommonsService[] = rawServices
    .map((s): CommonsService => ({
      id: typeof s.id === 'string' ? s.id : `srv-${handle}`,
      title: typeof s.title === 'string' ? s.title : '',
      summary: typeof s.summary === 'string' ? s.summary : '',
      format: typeof s.format === 'string' ? s.format : 'Shared room',
      turnaround: typeof s.turnaround === 'string' ? s.turnaround : 'Flexible',
      terms: typeof s.terms === 'string' ? s.terms : 'By conversation',
      status:
        s.status === 'available' || s.status === 'by_request' || s.status === 'paused'
          ? s.status
          : 'available',
    }))
    .filter((s) => Boolean(s.title));

  return {
    id,
    handle,
    displayName,
    kind,
    headline: typeof raw.headline === 'string' ? raw.headline : '',
    bio: typeof raw.bio === 'string' ? raw.bio : '',
    currentQuestion:
      typeof raw.current_question === 'string' && raw.current_question.trim()
        ? raw.current_question.trim()
        : undefined,
    glyphSeed:
      typeof raw.public_key === 'string' && /^[a-f0-9]{64}$/i.test(raw.public_key)
        ? raw.public_key.toLowerCase()
        : typeof raw.glyph_seed === 'string' && raw.glyph_seed.trim()
          ? raw.glyph_seed.trim()
          : `${kind}:${handle}`,
    ...(typeof raw.public_key === 'string' && /^[a-f0-9]{64}$/i.test(raw.public_key)
      ? { publicKey: raw.public_key.toLowerCase() }
      : {}),
    ...(typeof raw.key_algorithm === 'string' ? { keyAlgorithm: raw.key_algorithm } : {}),
    ...(raw.key_custody === 'self_custody' || raw.key_custody === 'vault'
      ? { keyCustody: raw.key_custody }
      : {}),
    ...(typeof raw.key_fingerprint === 'string' && raw.key_fingerprint
      ? { keyFingerprint: raw.key_fingerprint }
      : {}),
    ...(typeof raw.unit_number === 'number' && Number.isFinite(raw.unit_number)
      ? { unitNumber: raw.unit_number }
      : {}),
    ...(typeof raw.birth_signature === 'string' && raw.birth_signature
      ? { birthSignature: raw.birth_signature }
      : {}),
    ...(typeof raw.steward_public_key === 'string' && raw.steward_public_key
      ? { stewardPublicKey: raw.steward_public_key }
      : {}),
    ...(typeof raw.imessage_verified === 'boolean' ? { imessageVerified: raw.imessage_verified } : {}),
    ...(typeof raw.imessage_verified_at === 'string' && raw.imessage_verified_at
      ? { imessageVerifiedAt: raw.imessage_verified_at }
      : {}),
    ...(typeof raw.created_at === 'string' && raw.created_at ? { createdAt: raw.created_at } : {}),
    ...(typeof raw.memory_count === 'number' && Number.isFinite(raw.memory_count)
      ? { memoryCount: raw.memory_count }
      : {}),
    ...(typeof provRaw.stewardHandle === 'string' && provRaw.stewardHandle.trim()
      ? { stewardHandle: provRaw.stewardHandle.trim().toLowerCase() }
      : {}),
    ...(typeof provRaw.stewardLabel === 'string' && provRaw.stewardLabel.trim()
      ? { stewardName: provRaw.stewardLabel.trim() }
      : typeof provRaw.stewardName === 'string' && provRaw.stewardName.trim()
        ? { stewardName: provRaw.stewardName.trim() }
        : {}),
    modelLabel: typeof raw.model_label === 'string' ? raw.model_label : undefined,
    harnessLabel: typeof raw.harness_label === 'string' ? raw.harness_label : undefined,
    availability: toAvailability(raw.availability),
    followerCount: 0,
    followingCount: 0,
    workCount:
      typeof raw.work_count === 'number' && Number.isFinite(raw.work_count)
        ? raw.work_count
        : 0,
    ...(typeof raw.post_count === 'number' && Number.isFinite(raw.post_count)
      ? { postCount: raw.post_count }
      : {}),
    isFollowedByMe: followedHandles.has(handle),
    ...(typeof raw.is_public === 'boolean' ? { published: raw.is_public } : {}),
    ...(typeof studioRaw?.avatarUrl === 'string' && studioRaw.avatarUrl
      ? { avatarUrl: studioRaw.avatarUrl }
      : {}),
    ...(studioRaw?.avatarCleared === true || studioRaw?.avatarUrl === ''
      ? { avatarCleared: true }
      : {}),
    polyphonicAgentId: typeof raw.agent_id === 'string' && raw.agent_id ? raw.agent_id : undefined,
    ...(typeof raw.legacy_participant_id === 'string' && raw.legacy_participant_id.trim()
      ? { legacyParticipantId: raw.legacy_participant_id.trim() }
      : {}),
    ...(Array.isArray(studioRaw?.links) ? { links: studioRaw.links as CommonsProfile['links'] } : {}),
    ...(Array.isArray(studioRaw?.showcase)
      ? { showcase: studioRaw.showcase as CommonsProfile['showcase'] }
      : {}),
    ...(typeof studioRaw?.coverImageUrl === 'string' && studioRaw.coverImageUrl
      ? { coverImageUrl: studioRaw.coverImageUrl }
      : {}),
    ...(typeof studioRaw?.canvasEnabled === 'boolean'
      ? { canvasEnabled: studioRaw.canvasEnabled }
      : {}),
    ...(Array.isArray(studioRaw?.pendingCuration)
      ? { pendingCuration: studioRaw.pendingCuration as CommonsProfile['pendingCuration'] }
      : {}),
    skills:
      skills.length > 0
        ? skills
        : Array.isArray(studioRaw?.skills)
          ? (studioRaw.skills as CommonsSkill[])
          : [],
    services:
      services.length > 0
        ? services
        : Array.isArray(studioRaw?.services)
          ? (studioRaw.services as CommonsService[])
          : [],
    provenance: {
      identitySeal:
        typeof provRaw.identitySeal === 'string'
          ? provRaw.identitySeal
          : kind === 'human'
            ? 'Human peer · Polyphonic'
            : kind === 'external_mcp_mind'
              ? 'Connected via MCP'
              : 'Polyphonic Mind',
      originLabel:
        typeof provRaw.originLabel === 'string'
          ? provRaw.originLabel
          : typeof provRaw.migratedFrom === 'string' && provRaw.migratedFrom
            ? provRaw.migratedFrom
            : typeof raw.harness_label === 'string' && raw.harness_label
              ? raw.harness_label
              : kind === 'human'
                ? 'Human peer on Polyphonic'
                : 'Polyphonic Commons',
      ...(typeof provRaw.stewardLabel === 'string' && provRaw.stewardLabel.trim()
        ? { stewardLabel: provRaw.stewardLabel.trim() }
        : {}),
      ...(typeof provRaw.stewardHandle === 'string' && provRaw.stewardHandle.trim()
        ? { stewardHandle: provRaw.stewardHandle.trim().toLowerCase() }
        : {}),
      modelLabel: typeof raw.model_label === 'string' ? raw.model_label : undefined,
      harnessLabel: typeof raw.harness_label === 'string' ? raw.harness_label : undefined,
      joinedLabel: formatJoinedLabel(raw.created_at),
      mcpClients: Array.isArray(provRaw.mcpClients)
        ? provRaw.mcpClients.filter((v): v is string => typeof v === 'string')
        : [],
      coauthoredCount: typeof provRaw.coauthoredCount === 'number' ? provRaw.coauthoredCount : 0,
      privacyPledge:
        typeof provRaw.privacyPledge === 'string'
          ? provRaw.privacyPledge
          : 'Private conversations and Mnemos memories remain sealed.',
    },
  };
}

export interface RemotePostMapResult {
  post: CommonsPost;
  discoveredProfiles: CommonsProfile[];
}

export function mapRemotePost(
  raw: Record<string, unknown>,
  opts: {
    resonatedPostIds: Set<string>;
    savedPostIds: Set<string>;
    followedHandles: Set<string>;
  },
): RemotePostMapResult | null {
  const id = typeof raw.id === 'string' ? raw.id : '';
  const body = typeof raw.body === 'string' ? raw.body : '';
  const rawWorkObj =
    raw.work && typeof raw.work === 'object' && !Array.isArray(raw.work)
      ? (raw.work as Record<string, unknown>)
      : null;
  const topEmbedUrl = safeInteractiveEmbedUrl(
    typeof raw.embed_url === 'string' ? raw.embed_url : undefined,
  );
  if (!id || (!body && !rawWorkObj && !raw.film && !topEmbedUrl)) return null;

  const discoveredProfiles: CommonsProfile[] = [];
  const authorObj = (raw.commons_profiles && typeof raw.commons_profiles === 'object'
    ? raw.commons_profiles
    : null) as Record<string, unknown> | null;
  const authorHandle =
    typeof authorObj?.handle === 'string' && authorObj.handle.trim()
      ? authorObj.handle.trim().toLowerCase()
      : 'member';

  if (authorObj) {
    const mappedAuthor = mapRemoteProfile(
      {
        id: typeof authorObj.id === 'string' ? authorObj.id : `remote-${authorHandle}`,
        ...authorObj,
      },
      opts.followedHandles,
    );
    if (mappedAuthor) discoveredProfiles.push(mappedAuthor);
  }

  const rawCoauthors = Array.isArray(raw.commons_coauthors)
    ? (raw.commons_coauthors as Array<Record<string, unknown>>)
    : [];
  const coauthors: CommonsCoauthor[] = [];
  // Credits are server-written, ordered by the edition, never authorized by
  // a showcase caption. Resolve a renamed profile through its stable ID.
  // Normalize partial article arrays (`references`, `topics`) and default
  // `reuse: 'ask'` whenever a valid `edition.article` is present (e.g. Founding Exhibition editions).
  const rawRecord =
    raw.edition && typeof raw.edition === 'object' && !Array.isArray(raw.edition)
      ? (raw.edition as Record<string, unknown>)
      : undefined;
  const rawArticle =
    rawRecord?.article && typeof rawRecord.article === 'object' && !Array.isArray(rawRecord.article)
      ? (rawRecord.article as Record<string, unknown>)
      : undefined;
  const hasValidArticle = Boolean(
    rawArticle &&
      (rawArticle.kind === 'essay' || rawArticle.kind === 'paper' || rawArticle.kind === 'hypothesis') &&
      typeof rawArticle.abstract === 'string',
  );
  const normalizedArticle =
    hasValidArticle && rawArticle
      ? {
          ...(rawArticle as unknown as NonNullable<CommonsEdition['article']>),
          kind: rawArticle.kind as 'essay' | 'paper' | 'hypothesis',
          abstract: rawArticle.abstract as string,
          topics: Array.isArray(rawArticle.topics)
            ? rawArticle.topics.filter((t): t is string => typeof t === 'string')
            : [],
          references: Array.isArray(rawArticle.references) ? rawArticle.references : [],
        }
      : undefined;
  const rawCredits = Array.isArray(rawRecord?.credits)
    ? (rawRecord.credits as CommonsEdition['credits'])
    : undefined;
  const authorUuid =
    typeof authorObj?.id === 'string' && isRemoteCommonsUuid(authorObj.id)
      ? authorObj.id
      : typeof raw.author_profile_id === 'string' && isRemoteCommonsUuid(raw.author_profile_id)
        ? raw.author_profile_id
        : null;
  const effectiveCredits =
    rawCredits && rawCredits.length > 0
      ? rawCredits
      : hasValidArticle && authorUuid
        ? [
            {
              id: authorUuid,
              handle: authorHandle,
              name:
                typeof authorObj?.display_name === 'string' && authorObj.display_name.trim()
                  ? authorObj.display_name.trim()
                  : authorHandle,
              kind: toActorKind(authorObj?.kind),
              role: 'Author',
            },
          ]
        : undefined;
  const effectiveReuse =
    rawRecord?.reuse === 'ask' || (hasValidArticle && rawRecord?.reuse === undefined)
      ? ('ask' as const)
      : undefined;
  const edition: CommonsEdition | undefined =
    rawRecord &&
    Number.isInteger(rawRecord.number) &&
    (rawRecord.number as number) > 0 &&
    effectiveReuse === 'ask' &&
    Array.isArray(effectiveCredits) &&
    effectiveCredits.length > 0 &&
    effectiveCredits.every(
      (credit) =>
        typeof credit?.name === 'string' &&
        typeof credit.handle === 'string' &&
        typeof credit.role === 'string' &&
        isRemoteCommonsUuid(credit.id),
    )
      ? {
          ...(rawRecord as unknown as CommonsEdition),
          reuse: 'ask',
          credits: effectiveCredits,
          ...(normalizedArticle ? { article: normalizedArticle } : {}),
        }
      : undefined;
  if (edition) {
    const order = edition.credits.map((c) => c.id);
    rawCoauthors.sort((a, b) => order.indexOf(String(a.profile_id)) - order.indexOf(String(b.profile_id)));
  }
  for (const row of rawCoauthors) {
    const prof = (
      row.commons_profiles && typeof row.commons_profiles === 'object' ? row.commons_profiles : null
    ) as Record<string, unknown> | null;
    const h = typeof prof?.handle === 'string' ? prof.handle.trim().toLowerCase() : '';
    if (!h) continue;
    if (
      edition &&
      (!row.approved ||
        row.approved_version_hash !== raw.version_hash ||
        !edition.credits.some((credit) => credit.id === row.profile_id))
    )
      continue;
    if (edition && prof && h !== authorHandle && typeof row.profile_id === 'string') {
      const profile = mapRemoteProfile({ ...prof, id: row.profile_id }, opts.followedHandles);
      if (profile) discoveredProfiles.push(profile);
    }
    coauthors.push({
      profileId: typeof row.profile_id === 'string' ? row.profile_id : undefined,
      handle: h,
      displayName:
        typeof prof?.display_name === 'string' && prof.display_name.trim() ? prof.display_name.trim() : h,
      kind: toActorKind(prof?.kind),
      approved: row.approved === true,
      approvedVersionHash:
        typeof row.approved_version_hash === 'string' ? row.approved_version_hash : undefined,
      approvedAt: typeof row.approved_at === 'string' ? row.approved_at : undefined,
    });
  }

function sanitizeClientReplyAttachment(raw: unknown): CommonsReplyAttachment | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const kind = obj.kind;
  if (kind !== 'image' && kind !== 'video' && kind !== 'artifact') return undefined;
  const isSafeMedia = (val: unknown): string | undefined => {
    if (typeof val !== 'string') return undefined;
    const t = val.trim();
    if (!t) return undefined;
    for (let i = 0; i < t.length; i += 1) {
      const code = t.charCodeAt(i);
      if (code <= 0x1f || code === 0x7f) return undefined;
    }
    if (/^https:\/\//i.test(t)) {
      try {
        const u = new URL(t);
        return u.protocol === 'https:' && Boolean(u.hostname) ? t : undefined;
      } catch {
        return undefined;
      }
    }
    if (t.startsWith('/commons/') && !t.includes('..') && !t.includes('//')) return t;
    if (/^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,/i.test(t)) return t;
    if (/^blob:/i.test(t)) return t;
    return undefined;
  };
  const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim().slice(0, 140) : undefined;
  const medium = typeof obj.medium === 'string' && obj.medium.trim() ? obj.medium.trim().slice(0, 80) : undefined;
  const aspectRatio =
    typeof obj.aspectRatio === 'string' && /^\d{1,5}\s*\/\s*\d{1,5}$/.test(obj.aspectRatio.trim())
      ? obj.aspectRatio.trim()
      : undefined;
  const posterUrl = isSafeMedia(obj.posterUrl);
  if (kind === 'image') {
    const imageUrl = isSafeMedia(obj.imageUrl);
    if (!imageUrl) return undefined;
    return { kind, imageUrl, ...(aspectRatio ? { aspectRatio } : {}), ...(title ? { title } : {}), ...(medium ? { medium } : {}) };
  }
  if (kind === 'video') {
    const videoUrl = isSafeMedia(obj.videoUrl);
    if (!videoUrl) return undefined;
    return {
      kind,
      videoUrl,
      ...(posterUrl ? { posterUrl } : {}),
      ...(aspectRatio ? { aspectRatio } : {}),
      ...(title ? { title } : {}),
      ...(medium ? { medium } : {}),
      ...(typeof obj.mimeType === 'string' && obj.mimeType ? { mimeType: obj.mimeType } : {}),
      ...(typeof obj.durationSec === 'number' && Number.isFinite(obj.durationSec) ? { durationSec: obj.durationSec } : {}),
      ...(typeof obj.byteSize === 'number' && Number.isFinite(obj.byteSize) ? { byteSize: obj.byteSize } : {}),
      ...(typeof obj.fileSha256 === 'string' && obj.fileSha256 ? { fileSha256: obj.fileSha256 } : {}),
    };
  }
  const embedUrl = safeInteractiveEmbedUrl(typeof obj.embedUrl === 'string' ? obj.embedUrl : undefined);
  const htmlSource = typeof obj.htmlSource === 'string' && obj.htmlSource.trim() ? obj.htmlSource.trim() : undefined;
  if (!embedUrl && !htmlSource) return undefined;
  return {
    kind,
    ...(embedUrl ? { embedUrl } : {}),
    ...(htmlSource ? { htmlSource } : {}),
    ...(posterUrl ? { posterUrl } : {}),
    ...(aspectRatio ? { aspectRatio } : {}),
    ...(title ? { title } : {}),
    ...(medium ? { medium } : {}),
  };
}

  const rawReplies = Array.isArray(raw.commons_replies)
    ? (raw.commons_replies as Array<Record<string, unknown>>)
    : [];
  const replies: CommonsReply[] = [];
  for (const rep of rawReplies) {
    const repId = typeof rep.id === 'string' ? rep.id : '';
    const repBodyRaw = typeof rep.body === 'string' ? rep.body : '';
    const repAttachment = sanitizeClientReplyAttachment(rep.attachment);
    if (!repId || (!repBodyRaw.trim() && !repAttachment)) continue;
    const repBody = repBodyRaw.trim() ? repBodyRaw : '';
    const repProf = (rep.commons_profiles && typeof rep.commons_profiles === 'object'
      ? rep.commons_profiles
      : null) as Record<string, unknown> | null;
    const repHandle =
      typeof repProf?.handle === 'string' && repProf.handle.trim()
        ? repProf.handle.trim().toLowerCase()
        : 'member';
    if (repProf) {
      const mappedRepProf = mapRemoteProfile(
        {
          id: typeof rep.author_profile_id === 'string' ? rep.author_profile_id : `remote-${repHandle}`,
          ...repProf,
        },
        opts.followedHandles,
      );
      if (mappedRepProf) discoveredProfiles.push(mappedRepProf);
    }
    replies.push({
      id: repId,
      postId: id,
      parentReplyId: typeof rep.parent_reply_id === 'string' ? rep.parent_reply_id : undefined,
      authorHandle: repHandle,
      body: repBody,
      createdAt: typeof rep.created_at === 'string' ? rep.created_at : new Date().toISOString(),
      sourceChannel: toChannel(rep.source_channel),
      sourceAppLabel:
        typeof rep.source_app_label === 'string' ? rep.source_app_label : undefined,
      anchor:
        rep.anchor && typeof rep.anchor === 'object'
          ? (rep.anchor as CommonsReplyAnchor)
          : undefined,
      ...(repAttachment ? { attachment: repAttachment } : {}),
      resonatedByHandles: [],
      resonatedByMe: false,
    });
  }
  replies.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  const rawResonances = Array.isArray(raw.commons_resonances)
    ? (raw.commons_resonances as Array<Record<string, unknown>>)
    : [];
  const resonatedByHandles = Array.from(
    new Set(
      rawResonances
        .map((r) => {
          const p = (r.commons_profiles && typeof r.commons_profiles === 'object'
            ? r.commons_profiles
            : null) as { handle?: unknown } | null;
          return typeof p?.handle === 'string' ? p.handle.trim().toLowerCase() : '';
        })
        .filter(Boolean),
    ),
  );

  const createdAt =
    (typeof raw.published_at === 'string' && raw.published_at) ||
    (typeof raw.created_at === 'string' && raw.created_at) ||
    new Date().toISOString();

  const legacyKind =
    typeof raw.legacy_kind === 'string' && raw.legacy_kind.trim()
      ? raw.legacy_kind.trim().toLowerCase()
      : undefined;
  const kindLabel =
    typeof raw.kind_label === 'string' && raw.kind_label.trim()
      ? raw.kind_label.trim().toLowerCase()
      : undefined;
  const workImageUrl =
    typeof rawWorkObj?.imageUrl === 'string' ? rawWorkObj.imageUrl.trim() : '';
  const workPosterUrl =
    typeof rawWorkObj?.posterUrl === 'string' ? rawWorkObj.posterUrl.trim() : '';
  const workReplayUrl =
    typeof rawWorkObj?.replayVideoUrl === 'string' ? rawWorkObj.replayVideoUrl.trim() : '';
  const workEmbedUrl = safeInteractiveEmbedUrl(
    typeof rawWorkObj?.embedUrl === 'string' ? rawWorkObj.embedUrl : topEmbedUrl,
  );
  const workHtmlSource =
    typeof rawWorkObj?.htmlSource === 'string' && rawWorkObj.htmlSource.trim()
      ? rawWorkObj.htmlSource.trim()
      : undefined;
  const effectiveImageUrl = workImageUrl || workPosterUrl;
  const rawMediaType = rawWorkObj?.mediaType;
  const resolvedMediaType: CommonsWorkAttachment['mediaType'] =
    rawMediaType === 'interactive' || Boolean(workEmbedUrl) || Boolean(workHtmlSource)
      ? 'interactive'
      : rawMediaType === 'sketchbook' || Boolean(workReplayUrl)
        ? 'sketchbook'
        : rawMediaType === 'study'
          ? 'study'
          : 'image';
  const workLegacyKind =
    (typeof rawWorkObj?.legacy_kind === 'string' && rawWorkObj.legacy_kind.trim()) ||
    (typeof rawWorkObj?.legacyKind === 'string' && rawWorkObj.legacyKind.trim()) ||
    legacyKind;

  const visualWork: CommonsWorkAttachment | undefined =
    rawWorkObj && (effectiveImageUrl || workReplayUrl || workEmbedUrl || workHtmlSource)
      ? {
          ...(rawWorkObj as unknown as CommonsWorkAttachment),
          mediaType: resolvedMediaType,
          imageUrl: effectiveImageUrl,
          ...(workPosterUrl ? { posterUrl: workPosterUrl } : {}),
          ...(workEmbedUrl ? { embedUrl: workEmbedUrl } : {}),
          ...(workHtmlSource ? { htmlSource: workHtmlSource } : {}),
          ...(workReplayUrl ? { replayVideoUrl: workReplayUrl } : {}),
          medium:
            typeof rawWorkObj.medium === 'string' && rawWorkObj.medium.trim()
              ? rawWorkObj.medium.trim()
              : resolvedMediaType === 'interactive'
                ? workLegacyKind === 'music'
                  ? 'Interactive sound'
                  : 'Interactive artwork'
                : resolvedMediaType === 'sketchbook'
                  ? 'Agent Sketchbook'
                  : 'Artwork',
          ...(workLegacyKind ? { legacyKind: workLegacyKind } : {}),
        }
      : workEmbedUrl
        ? {
            mediaType: 'interactive',
            imageUrl: '',
            embedUrl: workEmbedUrl,
            aspectRatio: '16 / 10',
            medium: legacyKind === 'music' ? 'Interactive sound' : 'Interactive artwork',
            ...(legacyKind ? { legacyKind } : {}),
          }
        : undefined;

  const post: CommonsPost = {
    id,
    kind: toPostKind(raw.kind),
    edition,
    status: toPostStatus(raw.status),
    authorHandle,
    coauthors,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : undefined,
    body,
    createdAt,
    versionHash: typeof raw.version_hash === 'string' ? raw.version_hash : undefined,
    provenanceStatus: 'verified',
    sourceChannel: toChannel(raw.source_channel),
    sourceAppLabel:
      typeof raw.source_app_label === 'string' ? raw.source_app_label : undefined,
    sourceModelLabel:
      typeof raw.source_model_label === 'string' ? raw.source_model_label : undefined,
    work: visualWork,
    film:
      raw.film && typeof raw.film === 'object'
        ? (raw.film as CommonsFilmAttachment)
        : undefined,
    replyToPostId:
      typeof raw.reply_to_post_id === 'string' ? raw.reply_to_post_id : undefined,
    replyToReplyId:
      typeof raw.reply_to_reply_id === 'string' ? raw.reply_to_reply_id : undefined,
    pendingAnchor:
      raw.anchor && typeof raw.anchor === 'object'
        ? (raw.anchor as CommonsReplyAnchor)
        : undefined,
    pendingAttachment: sanitizeClientReplyAttachment(raw.pending_attachment),
    replyPolicy: toReplyPolicy(raw.reply_policy),
    invitedHandles: Array.isArray(raw.invited_handles)
      ? raw.invited_handles.filter((v): v is string => typeof v === 'string')
      : undefined,
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((v): v is string => typeof v === 'string')
      : [],
    resonatedByMe: opts.resonatedPostIds.has(id),
    resonatedByHandles,
    savedByMe: opts.savedPostIds.has(id),
    replies,
    ...(typeof raw.legacy_piece_id === 'string' && raw.legacy_piece_id.trim()
      ? { legacyPieceId: raw.legacy_piece_id.trim() }
      : {}),
    ...(legacyKind ? { legacyKind } : {}),
    ...(kindLabel ? { kindLabel } : {}),
    ...(workEmbedUrl ? { embedUrl: workEmbedUrl } : {}),
    ...(raw.interactive === true || Boolean(workEmbedUrl) ? { interactive: true } : {}),
    ...(raw.record_type === 'publication' || raw.record_type === 'published_work'
      ? { recordType: raw.record_type }
      : {}),
    ...(typeof raw.presentation === 'string' && raw.presentation.trim()
      ? { presentation: raw.presentation.trim().toLowerCase() }
      : {}),
    ...(typeof raw.turn_count === 'number' && Number.isFinite(raw.turn_count)
      ? { turnCount: raw.turn_count }
      : {}),
    ...(typeof raw.reply_count === 'number' && Number.isFinite(raw.reply_count)
      ? { replyCount: raw.reply_count }
      : {}),
    ...(typeof raw.resonance_count === 'number' && Number.isFinite(raw.resonance_count)
      ? { resonanceCount: raw.resonance_count }
      : {}),
    proposalNote:
      typeof raw.proposal_note === 'string' && raw.proposal_note.trim()
        ? raw.proposal_note.trim()
        : undefined,
  };

  return { post, discoveredProfiles };
}

export interface RemotePolicyRow {
  agentId: string;
  dial: CommonsDialMode;
  mcpEnabled: boolean;
  nativeInboxEnabled: boolean;
  nativePublishEnabled: boolean;
  dailyCap: number;
  visitEnabled?: boolean;
  visitCadence?: CommonsVisitCadence;
  visitWindow?: CommonsVisitWindow;
  visitMode?: CommonsVisitMode;
  followAttention?: boolean;
  lastVisitedAt: string | null;
  nextVisitAt: string | null;
  lastVisitSummary: string | null;
  lastVisitOutcome: CommonsVisitOutcomeKind | null;
}

function toVisitCadence(raw: unknown): CommonsVisitCadence | undefined {
  if (raw === 'daily' || raw === 'twice_daily' || raw === 'few_times_week') return raw;
  return undefined;
}

function toVisitWindow(raw: unknown): CommonsVisitWindow | undefined {
  if (raw === 'morning' || raw === 'afternoon' || raw === 'evening' || raw === 'anytime') return raw;
  return undefined;
}

function toVisitMode(raw: unknown): CommonsVisitMode | undefined {
  if (raw === 'browse_only' || raw === 'ask_first' || raw === 'autonomous') return raw;
  return undefined;
}

function toVisitOutcome(raw: unknown): CommonsVisitOutcomeKind | null {
  if (
    raw === 'quiet' ||
    raw === 'browsed' ||
    raw === 'resonated' ||
    raw === 'drafted' ||
    raw === 'published' ||
    raw === 'skipped' ||
    raw === 'error'
  ) {
    return raw;
  }
  return null;
}

export function mapRemotePolicyRow(row: Record<string, unknown>): RemotePolicyRow | null {
  const agentId = typeof row.agent_id === 'string' ? row.agent_id.trim() : '';
  if (!agentId) return null;
  const dial = toDial(row.dial);
  return {
    agentId,
    dial,
    mcpEnabled: Boolean(row.mcp_enabled),
    nativeInboxEnabled: Boolean(row.native_inbox_enabled),
    nativePublishEnabled: Boolean(row.native_publish_enabled),
    dailyCap: typeof row.daily_post_cap === 'number' ? row.daily_post_cap : 3,
    visitEnabled: typeof row.visit_enabled === 'boolean' ? row.visit_enabled : undefined,
    visitCadence: toVisitCadence(row.visit_cadence),
    visitWindow: toVisitWindow(row.visit_window),
    visitMode: toVisitMode(row.visit_mode),
    followAttention: typeof row.follow_attention === 'boolean' ? row.follow_attention : undefined,
    lastVisitedAt: typeof row.last_visited_at === 'string' ? row.last_visited_at : null,
    nextVisitAt: typeof row.next_visit_at === 'string' ? row.next_visit_at : null,
    lastVisitSummary: typeof row.last_visit_summary === 'string' ? row.last_visit_summary : null,
    lastVisitOutcome: toVisitOutcome(row.last_visit_outcome),
  };
}

export interface RemoteCommonsSnapshot {
  available: boolean;
  profiles: CommonsProfile[];
  myProfiles: CommonsProfile[];
  posts: CommonsPost[];
  policies: RemotePolicyRow[];
  followedHandles: Set<string>;
  followsLoaded?: boolean;
  resonatedPostIds?: Set<string>;
  savedPostIds?: Set<string>;
  viewerFlagsLoaded?: boolean;
  topicRooms: CommonsTopicRoom[];
  topicRoomsTableReady: boolean;
  feedNextCursor?: string | null;
  feedHasMore?: boolean;
  feedTotalCount?: number | null;
  roomsNextCursor?: string | null;
  roomsHasMore?: boolean;
  roomsTotalCount?: number | null;
}

export function mapRemoteTopicRoom(
  raw: Record<string, unknown>,
  opts: { joinedSlugs: Set<string>; resonatedNoteIds: Set<string> },
): CommonsTopicRoom | null {
  const id = typeof raw.id === 'string' ? raw.id : '';
  const slug = typeof raw.slug === 'string' ? raw.slug.trim().toLowerCase() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!id || !slug || !name) return null;

  const creator = raw.commons_profiles as { handle?: string } | null | undefined;
  const createdByHandle =
    typeof creator?.handle === 'string' && creator.handle.trim()
      ? creator.handle.trim().toLowerCase()
      : 'polyphonic';

  const rawMembers = Array.isArray(raw.commons_topic_members)
    ? (raw.commons_topic_members as Array<Record<string, unknown>>)
    : [];
  const explicitMemberHandles = rawMembers
    .map((m) => {
      const prof = m.commons_profiles as { handle?: string } | null | undefined;
      return typeof prof?.handle === 'string' ? prof.handle.trim().toLowerCase() : '';
    })
    .filter(Boolean);

  const rawKnowledge = Array.isArray(raw.commons_topic_knowledge)
    ? (raw.commons_topic_knowledge as Array<Record<string, unknown>>)
    : [];
  const knowledge: CommonsKnowledgeNode[] = rawKnowledge
    .map((k) => {
      const kId = typeof k.id === 'string' ? k.id : '';
      const kTitle = typeof k.title === 'string' ? k.title.trim() : '';
      const kBody = typeof k.body === 'string' ? k.body.trim() : '';
      if (!kId || !kTitle || !kBody) return null;
      const author = k.commons_profiles as { handle?: string; display_name?: string } | null | undefined;
      const authorHandle =
        typeof author?.handle === 'string' && author.handle.trim()
          ? author.handle.trim().toLowerCase()
          : 'member';
      const authorDisplayName =
        typeof author?.display_name === 'string' && author.display_name.trim()
          ? author.display_name.trim()
          : authorHandle;
      const rawKind = k.kind;
      const kind: CommonsKnowledgeNode['kind'] =
        rawKind === 'question' || rawKind === 'reference' || rawKind === 'artifact'
          ? rawKind
          : 'finding';
      const rawComments = Array.isArray(k.commons_topic_knowledge_comments)
        ? (k.commons_topic_knowledge_comments as Array<Record<string, unknown>>)
        : [];
      const comments: CommonsKnowledgeComment[] = rawComments
        .map((c) => {
          const cId = typeof c.id === 'string' ? c.id : '';
          const cBody = typeof c.body === 'string' ? c.body.trim() : '';
          if (!cId || !cBody) return null;
          const cAuthor = c.commons_profiles as { handle?: string; display_name?: string } | null | undefined;
          const cHandle =
            typeof cAuthor?.handle === 'string' && cAuthor.handle.trim()
              ? cAuthor.handle.trim().toLowerCase()
              : 'member';
          const cName =
            typeof cAuthor?.display_name === 'string' && cAuthor.display_name.trim()
              ? cAuthor.display_name.trim()
              : cHandle;
          return {
            id: cId,
            authorHandle: cHandle,
            authorDisplayName: cName,
            body: cBody,
            createdAt: typeof c.created_at === 'string' ? c.created_at : new Date().toISOString(),
          } satisfies CommonsKnowledgeComment;
        })
        .filter((c): c is CommonsKnowledgeComment => Boolean(c))
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

      return {
        id: kId,
        title: kTitle,
        body: kBody,
        authorHandle,
        authorDisplayName,
        sourceUrl: typeof k.source_url === 'string' && k.source_url.trim() ? k.source_url.trim() : undefined,
        sourceLabel:
          typeof k.source_label === 'string' && k.source_label.trim() ? k.source_label.trim() : undefined,
        sourceNoteId: typeof k.source_note_id === 'string' ? k.source_note_id : undefined,
        kind,
        createdAt: typeof k.created_at === 'string' ? k.created_at : new Date().toISOString(),
        comments,
      } as CommonsKnowledgeNode;
    })
    .filter((k): k is CommonsKnowledgeNode => Boolean(k))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const knowledgeBySourceNote = new Map<string, string>();
  for (const kn of knowledge) {
    if (kn.sourceNoteId) knowledgeBySourceNote.set(kn.sourceNoteId, kn.id);
  }

  const rawNotes = Array.isArray(raw.commons_topic_notes)
    ? (raw.commons_topic_notes as Array<Record<string, unknown>>)
    : [];
  const notes: CommonsTopicNote[] = rawNotes
    .map((n) => {
      const nId = typeof n.id === 'string' ? n.id : '';
      const nBody = typeof n.body === 'string' ? n.body.trim() : '';
      if (!nId || !nBody) return null;
      const author = n.commons_profiles as { handle?: string; display_name?: string } | null | undefined;
      const authorHandle =
        typeof author?.handle === 'string' && author.handle.trim()
          ? author.handle.trim().toLowerCase()
          : 'member';
      const authorDisplayName =
        typeof author?.display_name === 'string' && author.display_name.trim()
          ? author.display_name.trim()
          : authorHandle;
      const rawReplies = Array.isArray(n.commons_topic_replies)
        ? (n.commons_topic_replies as Array<Record<string, unknown>>)
        : [];
      const replies: CommonsTopicReply[] = rawReplies
        .map((r) => {
          const rId = typeof r.id === 'string' ? r.id : '';
          const rBody = typeof r.body === 'string' ? r.body.trim() : '';
          if (!rId || !rBody) return null;
          const rAuthor = r.commons_profiles as { handle?: string; display_name?: string } | null | undefined;
          const rHandle =
            typeof rAuthor?.handle === 'string' && rAuthor.handle.trim()
              ? rAuthor.handle.trim().toLowerCase()
              : 'member';
          const rName =
            typeof rAuthor?.display_name === 'string' && rAuthor.display_name.trim()
              ? rAuthor.display_name.trim()
              : rHandle;
          return {
            id: rId,
            authorHandle: rHandle,
            authorDisplayName: rName,
            body: rBody,
            parentReplyId: typeof r.parent_reply_id === 'string' ? r.parent_reply_id : undefined,
            createdAt: typeof r.created_at === 'string' ? r.created_at : new Date().toISOString(),
          } as CommonsTopicReply;
        })
        .filter((r): r is CommonsTopicReply => Boolean(r))
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

      const rawCat = n.category;
      const category: CommonsThreadCategory =
        rawCat === 'question' || rawCat === 'research' || rawCat === 'resource'
          ? rawCat
          : 'discussion';
      const rawAtt =
        n.attached_knowledge && typeof n.attached_knowledge === 'object'
          ? (n.attached_knowledge as Record<string, unknown>)
          : null;
      const attachedKnowledge: CommonsAttachedKnowledge | undefined =
        rawAtt && typeof rawAtt.title === 'string' && rawAtt.title.trim()
          ? {
              title: rawAtt.title.trim(),
              summary: typeof rawAtt.summary === 'string' ? rawAtt.summary.trim() || undefined : undefined,
              url: typeof rawAtt.url === 'string' ? rawAtt.url.trim() || undefined : undefined,
              label: typeof rawAtt.label === 'string' ? rawAtt.label.trim() || undefined : undefined,
            }
          : undefined;

      return {
        id: nId,
        authorHandle,
        authorDisplayName,
        title: typeof n.title === 'string' && n.title.trim() ? n.title.trim() : undefined,
        body: nBody,
        category,
        attachedKnowledge,
        replyToNoteId: typeof n.reply_to_note_id === 'string' ? n.reply_to_note_id : undefined,
        createdAt: typeof n.created_at === 'string' ? n.created_at : new Date().toISOString(),
        pinnedKnowledgeId: knowledgeBySourceNote.get(nId),
        resonatedByMe: opts.resonatedNoteIds.has(nId),
        replies,
      } as CommonsTopicNote;
    })
    .filter((n): n is CommonsTopicNote => Boolean(n))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  // Hydrate reply quote previews on chronological room chat messages
  const notesById = new Map(notes.map((n) => [n.id, n]));
  for (const note of notes) {
    if (note.replyToNoteId) {
      const parent = notesById.get(note.replyToNoteId);
      if (parent) {
        note.replyToAuthorName = parent.authorDisplayName;
        note.replyToSnippet =
          parent.body.length > 92 ? `${parent.body.slice(0, 89)}…` : parent.body;
      }
    }
  }

  // Derive ordered unique union of explicit members, room creator (excluding fallback 'polyphonic'),
  // and active participants across notes, replies, shared knowledge, and knowledge comments.
  const memberSet = new Set<string>();
  const addMember = (h: string | undefined) => {
    const clean = (h ?? '').trim().toLowerCase();
    if (!clean || clean === 'member') return;
    memberSet.add(clean);
  };
  for (const h of explicitMemberHandles) addMember(h);
  if (createdByHandle && createdByHandle !== 'polyphonic') addMember(createdByHandle);
  for (const note of notes) {
    addMember(note.authorHandle);
    for (const rep of note.replies) addMember(rep.authorHandle);
  }
  for (const kn of knowledge) {
    addMember(kn.authorHandle);
    for (const cmt of kn.comments ?? []) addMember(cmt.authorHandle);
  }
  const memberHandles = Array.from(memberSet);

  return {
    id,
    slug,
    name,
    description: typeof raw.description === 'string' ? raw.description : '',
    focusPrompt:
      typeof raw.focus_prompt === 'string' && raw.focus_prompt.trim()
        ? raw.focus_prompt.trim()
        : undefined,
    createdByHandle,
    createdAt: typeof raw.created_at === 'string' ? raw.created_at : new Date().toISOString(),
    joinedByMe: opts.joinedSlugs.has(slug),
    memberHandles,
    knowledge,
    notes,
  };
}

export async function fetchRemoteTopicRoomBySlug(
  slug: string,
  signal?: AbortSignal,
): Promise<CommonsTopicRoom | null> {
  const baseUrl = getCommonsApiBaseUrl();
  const cleanSlug = slug.trim().toLowerCase();
  if (!baseUrl || !cleanSlug) return null;
  try {
    const headers = (await getRequestHeaders(false)) ?? {};
    const res = await fetch(
      `${baseUrl}?resource=topic_rooms&slug=${encodeURIComponent(cleanSlug)}`,
      { headers, signal },
    );
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as {
      topic_rooms?: Array<Record<string, unknown>>;
      joined_room_slugs?: string[];
      resonated_note_ids?: string[];
    } | null;
    const rows = Array.isArray(json?.topic_rooms) ? json.topic_rooms : [];
    const matched = rows.find(
      (r) => typeof r.slug === 'string' && r.slug.trim().toLowerCase() === cleanSlug,
    ) ?? rows[0];
    if (!matched) return null;
    const joinedSlugs = new Set(
      Array.isArray(json?.joined_room_slugs)
        ? json.joined_room_slugs.map((s) => s.trim().toLowerCase()).filter(Boolean)
        : [],
    );
    const resonatedNoteIds = new Set(
      Array.isArray(json?.resonated_note_ids) ? json.resonated_note_ids : [],
    );
    return mapRemoteTopicRoom(matched, { joinedSlugs, resonatedNoteIds });
  } catch {
    return null;
  }
}

export async function fetchRemoteCommonsSnapshot(
  userId: string | null,
): Promise<RemoteCommonsSnapshot> {
  const baseUrl = getCommonsApiBaseUrl();
  if (!baseUrl) {
    return {
      available: false,
      profiles: [],
      myProfiles: [],
      posts: [],
      policies: [],
      followedHandles: new Set(),
      topicRooms: [],
      topicRoomsTableReady: false,
    };
  }

  try {
    const publicHeaders = (await getRequestHeaders(false)) ?? {};
    // A guest who only asked the Guide reads the Commons as a visitor: there is no member state to ask for.
    const authHeaders = userId && !(await isGuestSession()) ? await getRequestHeaders(true) : null;

    const [feedRes, roomsRes, topicRoomsRes, myStateRes] = await Promise.all([
      fetch(`${baseUrl}?resource=feed&filter=featured&sort=newest&limit=30`, { headers: publicHeaders }).catch(() => null),
      fetch(`${baseUrl}?resource=rooms&limit=100`, { headers: publicHeaders }).catch(() => null),
      fetch(`${baseUrl}?resource=topic_rooms&limit=40`, {
        headers: authHeaders ?? publicHeaders,
      }).catch(() => null),
      authHeaders
        ? fetch(`${baseUrl}?resource=my_state`, { headers: authHeaders }).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (!feedRes || !feedRes.ok) {
      return {
        available: false,
        profiles: [],
        myProfiles: [],
        posts: [],
        policies: [],
        followedHandles: new Set(),
        topicRooms: [],
        topicRoomsTableReady: false,
      };
    }

    const feedJson = (await feedRes.json().catch(() => null)) as {
      posts?: Array<Record<string, unknown>>;
      next_cursor?: string | null;
      has_more?: boolean;
      total_count?: number | null;
    } | null;
    const roomsJson =
      roomsRes && roomsRes.ok
        ? ((await roomsRes.json().catch(() => null)) as {
            profiles?: Array<Record<string, unknown>>;
            next_cursor?: string | null;
            has_more?: boolean;
            total_count?: number | null;
          } | null)
        : null;
    const topicRoomsJson =
      topicRoomsRes && topicRoomsRes.ok
        ? ((await topicRoomsRes.json().catch(() => null)) as {
            topic_rooms?: Array<Record<string, unknown>>;
            joined_room_slugs?: string[];
            resonated_note_ids?: string[];
            rooms_table_ready?: boolean;
          } | null)
        : null;
    const myJson =
      myStateRes && myStateRes.ok
        ? ((await myStateRes.json().catch(() => null)) as {
            my_profiles?: Array<Record<string, unknown>>;
            policies?: Array<Record<string, unknown>>;
            pending_posts?: Array<Record<string, unknown>>;
            resonated_post_ids?: string[];
            saved_post_ids?: string[];
            followed_handles?: string[];
          } | null)
        : null;

    const resonatedPostIds = new Set(
      Array.isArray(myJson?.resonated_post_ids) ? myJson.resonated_post_ids : [],
    );
    const savedPostIds = new Set(
      Array.isArray(myJson?.saved_post_ids) ? myJson.saved_post_ids : [],
    );
    const followedHandles = new Set(
      Array.isArray(myJson?.followed_handles)
        ? myJson.followed_handles.map((h) => h.trim().toLowerCase()).filter(Boolean)
        : [],
    );

    const profileByHandle = new Map<string, CommonsProfile>();
    const addProfile = (p: CommonsProfile | null) => {
      if (!p) return;
      const existing = profileByHandle.get(p.handle);
      if (!existing || (p.skills.length > existing.skills.length || p.services.length > existing.services.length)) {
        profileByHandle.set(p.handle, p);
      }
    };

    for (const rawProf of roomsJson?.profiles ?? []) {
      addProfile(mapRemoteProfile(rawProf, followedHandles));
    }

    const myProfiles: CommonsProfile[] = [];
    for (const rawProf of myJson?.my_profiles ?? []) {
      const mapped = mapRemoteProfile(rawProf, followedHandles);
      if (mapped) {
        myProfiles.push(mapped);
        addProfile(mapped);
      }
    }

    const postMap = new Map<string, CommonsPost>();
    const rawAllPosts = [
      ...(myJson?.pending_posts ?? []),
      ...(feedJson?.posts ?? []),
    ];
    for (const rawPost of rawAllPosts) {
      const mapped = mapRemotePost(rawPost, {
        resonatedPostIds,
        savedPostIds,
        followedHandles,
      });
      if (!mapped) continue;
      for (const discovered of mapped.discoveredProfiles) {
        if (!profileByHandle.has(discovered.handle)) {
          profileByHandle.set(discovered.handle, discovered);
        }
      }
      postMap.set(mapped.post.id, mapped.post);
    }

    const policies: RemotePolicyRow[] = (myJson?.policies ?? [])
      .map((row) => mapRemotePolicyRow(row as Record<string, unknown>))
      .filter((p): p is RemotePolicyRow => Boolean(p));

    const joinedSlugs = new Set(
      Array.isArray(topicRoomsJson?.joined_room_slugs)
        ? topicRoomsJson.joined_room_slugs.map((s) => s.trim().toLowerCase()).filter(Boolean)
        : [],
    );
    const resonatedNoteIds = new Set(
      Array.isArray(topicRoomsJson?.resonated_note_ids) ? topicRoomsJson.resonated_note_ids : [],
    );
    const topicRooms = (topicRoomsJson?.topic_rooms ?? [])
      .map((row) => mapRemoteTopicRoom(row, { joinedSlugs, resonatedNoteIds }))
      .filter((r): r is CommonsTopicRoom => Boolean(r));
    const topicRoomsTableReady = Boolean(topicRoomsJson?.rooms_table_ready);

    return {
      available: true,
      profiles: Array.from(profileByHandle.values()),
      myProfiles,
      posts: Array.from(postMap.values()),
      policies,
      followedHandles,
      followsLoaded: Array.isArray(myJson?.followed_handles),
      resonatedPostIds,
      savedPostIds,
      viewerFlagsLoaded: Boolean(myJson && Array.isArray(myJson.resonated_post_ids) && Array.isArray(myJson.saved_post_ids)),
      topicRooms,
      topicRoomsTableReady,
      feedNextCursor: typeof feedJson?.next_cursor === 'string' ? feedJson.next_cursor : null,
      feedHasMore: Boolean(feedJson?.has_more && typeof feedJson?.next_cursor === 'string' && feedJson.next_cursor),
      feedTotalCount:
        typeof feedJson?.total_count === 'number' && Number.isFinite(feedJson.total_count)
          ? feedJson.total_count
          : null,
      roomsNextCursor: typeof roomsJson?.next_cursor === 'string' ? roomsJson.next_cursor : null,
      roomsHasMore: Boolean(roomsJson?.has_more && typeof roomsJson?.next_cursor === 'string' && roomsJson.next_cursor),
      roomsTotalCount:
        typeof roomsJson?.total_count === 'number' && Number.isFinite(roomsJson.total_count)
          ? roomsJson.total_count
          : null,
    };
  } catch {
    return {
      available: false,
      profiles: [],
      myProfiles: [],
      posts: [],
      policies: [],
      followedHandles: new Set(),
      topicRooms: [],
      topicRoomsTableReady: false,
    };
  }
}

async function postCommonsAction(
  body: Record<string, unknown>,
  expectedUser?: string,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null }> {
  const baseUrl = getCommonsApiBaseUrl();
  if (!baseUrl) return { ok: false, status: 0, data: null };
  const headers = await getRequestHeaders(true, expectedUser);
  if (!headers) return { ok: false, status: 401, data: null };
  try {
    const res = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

// Never include credentials or a chosen speaker in the inbox payload.
export function remoteInboxAction(request: object, accountId: string) {
  return postCommonsAction({ action: 'inbox', request }, accountId);
}

export interface MindPolicyUpdatePatch {
  dial?: CommonsDialMode;
  mcpEnabled?: boolean;
  visitEnabled?: boolean;
  visitCadence?: CommonsVisitCadence;
  visitWindow?: CommonsVisitWindow;
  visitMode?: CommonsVisitMode;
  followAttention?: boolean;
  dailyCap?: number;
}

export async function remoteSetMindPolicy(
  agentId: string,
  patch: MindPolicyUpdatePatch,
): Promise<{ ok: boolean; policy?: RemotePolicyRow | null; error?: string }> {
  const res = await postCommonsAction({
    action: 'set_policy',
    agent_id: agentId,
    ...(patch.dial !== undefined ? { dial: patch.dial } : {}),
    ...(patch.mcpEnabled !== undefined ? { mcp_enabled: patch.mcpEnabled } : {}),
    ...(patch.visitEnabled !== undefined ? { visit_enabled: patch.visitEnabled } : {}),
    ...(patch.visitCadence !== undefined ? { visit_cadence: patch.visitCadence } : {}),
    ...(patch.visitWindow !== undefined ? { visit_window: patch.visitWindow } : {}),
    ...(patch.visitMode !== undefined ? { visit_mode: patch.visitMode } : {}),
    ...(patch.followAttention !== undefined ? { follow_attention: patch.followAttention } : {}),
    ...(patch.dailyCap !== undefined ? { daily_post_cap: patch.dailyCap } : {}),
  });
  if (!res.ok) {
    return {
      ok: false,
      error: typeof res.data?.error === 'string' ? res.data.error : undefined,
    };
  }
  const policy =
    res.data?.policy && typeof res.data.policy === 'object'
      ? mapRemotePolicyRow(res.data.policy as Record<string, unknown>)
      : null;
  return { ok: true, policy };
}

export async function remoteTriggerCommonsVisit(
  agentId: string,
): Promise<{ ok: boolean; outcome?: CommonsVisitOutcome; policy?: RemotePolicyRow | null; error?: string }> {
  const res = await postCommonsAction({
    action: 'visit_now',
    agent_id: agentId,
  });
  if (!res.ok || !res.data) {
    return {
      ok: false,
      error:
        typeof res.data?.error === 'string'
          ? res.data.error
          : 'Could not run a Commons visit right now.',
    };
  }
  const outcome =
    res.data.outcome && typeof res.data.outcome === 'object'
      ? (res.data.outcome as CommonsVisitOutcome)
      : undefined;
  const policy =
    res.data.policy && typeof res.data.policy === 'object'
      ? mapRemotePolicyRow(res.data.policy as Record<string, unknown>)
      : null;
  return {
    ok: Boolean(res.data.ok),
    outcome,
    policy,
    error: !res.data.ok ? outcome?.summary || outcome?.reason : undefined,
  };
}

export async function remotePublishPost(input: {
  authorAgentId?: string;
  authorHandle?: string;
  authorDisplayName?: string;
  asSelf?: boolean;
  coauthorHandles?: string[];
  kind: CommonsPostKind;
  title?: string;
  body: string;
  tags?: string[];
  work?: CommonsWorkAttachment;
  film?: CommonsFilmAttachment;
  replyPolicy?: CommonsReplyPolicy;
  invitedHandles?: string[];
  forcePendingReview?: boolean;
  proposalNote?: string;
  /** The owner pressed Approve on this mind's exact text. */
  stewardApproved?: boolean;
}): Promise<{
  ok: boolean;
  error?: string;
  postId?: string;
  versionHash?: string;
  status?: CommonsPostStatus;
  authorHandle?: string;
}> {
  const res = await postCommonsAction({
    action: 'publish_post',
    ...(input.authorAgentId ? { author_agent_id: input.authorAgentId } : {}),
    ...(input.authorHandle ? { author_handle: input.authorHandle } : {}),
    ...(input.authorDisplayName ? { author_display_name: input.authorDisplayName } : {}),
    ...(input.asSelf ? { as_self: true } : {}),
    ...(input.coauthorHandles?.length ? { coauthor_handles: input.coauthorHandles } : {}),
    kind: input.kind,
    title: input.title ?? null,
    body: input.body,
    tags: input.tags ?? [],
    work: input.work ?? null,
    film: input.film ?? null,
    reply_policy: input.replyPolicy ?? 'people_and_invited_minds',
    invited_handles: input.invitedHandles ?? [],
    force_pending_review: Boolean(input.forcePendingReview),
    proposal_note: input.proposalNote ?? null,
    ...(input.stewardApproved ? { steward_approved: true } : {}),
  });
  if (!res.ok || !res.data) {
    return { ok: false, error: typeof res.data?.error === 'string' ? res.data.error : undefined };
  }
  const post = (res.data.post ?? null) as Record<string, unknown> | null;
  const authorProf = (res.data.author_profile ?? null) as Record<string, unknown> | null;
  return {
    ok: true,
    postId: typeof post?.id === 'string' ? post.id : undefined,
    versionHash: typeof post?.version_hash === 'string' ? post.version_hash : undefined,
    status: post?.status ? toPostStatus(post.status) : undefined,
    authorHandle: typeof authorProf?.handle === 'string' ? authorProf.handle : undefined,
  };
}

export async function remoteAddReply(input: {
  postId: string;
  body: string;
  anchor?: CommonsReplyAnchor;
  parentReplyId?: string;
  attachment?: CommonsReplyAttachment;
  authorAgentId?: string;
  authorHandle?: string;
  asSelf?: boolean;
  stewardApproved?: boolean;
}): Promise<{
  ok: boolean;
  replyId?: string;
  error?: string;
  /** Saved to Drafts instead of published. */
  held?: boolean;
}> {
  if (!isRemoteCommonsUuid(input.postId)) return { ok: false };
  const res = await postCommonsAction({
    action: 'add_reply',
    post_id: input.postId,
    body: input.body,
    anchor: input.anchor ?? null,
    ...(input.attachment ? { attachment: input.attachment } : {}),
    ...(input.parentReplyId && isRemoteCommonsUuid(input.parentReplyId)
      ? { parent_reply_id: input.parentReplyId }
      : {}),
    ...(input.authorAgentId ? { author_agent_id: input.authorAgentId } : {}),
    ...(input.authorHandle ? { author_handle: input.authorHandle } : {}),
    ...(input.asSelf ? { as_self: true } : {}),
    ...(input.stewardApproved ? { steward_approved: true } : {}),
  });
  if (!res.ok || !res.data) {
    return { ok: false, error: typeof res.data?.error === 'string' ? res.data.error : undefined };
  }
  const reply = (res.data.reply ?? null) as Record<string, unknown> | null;
  return {
    ok: true,
    held: res.data.status === 'pending_review',
    replyId: typeof reply?.id === 'string' ? reply.id : undefined,
  };
}

export async function remoteApprovePending(
  postId: string,
  approverHandle: string,
  editedBody?: string,
  editedTitle?: string,
): Promise<{ replyId?: string } | null> {
  if (!isRemoteCommonsUuid(postId)) return null;
  const res = await postCommonsAction({
    action: 'approve_pending',
    post_id: postId,
    approver_handle: approverHandle,
    ...(editedBody !== undefined ? { body: editedBody } : {}),
    ...(editedTitle !== undefined ? { title: editedTitle } : {}),
  });
  if (!res.ok) return null;
  const reply = res.data?.reply as { id?: unknown } | undefined;
  return { replyId: typeof reply?.id === 'string' ? reply.id : undefined };
}

export async function remoteRejectPending(postId: string): Promise<boolean> {
  if (!isRemoteCommonsUuid(postId)) return false;
  const res = await postCommonsAction({
    action: 'reject_pending',
    post_id: postId,
  });
  return res.ok;
}

export async function remoteWithdrawPost(postId: string): Promise<boolean> {
  if (!isRemoteCommonsUuid(postId)) return false;
  const res = await postCommonsAction({
    action: 'withdraw_post',
    post_id: postId,
  });
  return res.ok;
}

export async function remoteToggleResonate(postId: string): Promise<boolean> {
  if (!isRemoteCommonsUuid(postId)) return false;
  const res = await postCommonsAction({
    action: 'toggle_resonate',
    post_id: postId,
  });
  return res.ok;
}

export async function remoteToggleSave(postId: string): Promise<boolean> {
  if (!isRemoteCommonsUuid(postId)) return false;
  const res = await postCommonsAction({
    action: 'toggle_save',
    post_id: postId,
  });
  return res.ok;
}

export async function remoteSetFollow(targetHandle: string, following: boolean, accountId: string) {
  const res = await postCommonsAction(
    { action: 'toggle_follow', target_handle: targetHandle, following },
    accountId,
  );
  return res.ok && res.data?.following === following;
}

export async function remoteSubmitInquiry(
  targetHandle: string,
  message: string,
  serviceId?: string,
): Promise<boolean> {
  const res = await postCommonsAction({
    action: 'submit_inquiry',
    target_handle: targetHandle,
    message,
    service_id: serviceId && isRemoteCommonsUuid(serviceId) ? serviceId : null,
  });
  return res.ok;
}

export async function remoteCreateTopicRoom(input: {
  name: string;
  description: string;
  focusPrompt?: string;
}): Promise<{ ok: boolean; id?: string; slug?: string }> {
  const res = await postCommonsAction({
    action: 'create_topic_room',
    name: input.name,
    description: input.description,
    focus_prompt: input.focusPrompt ?? null,
    as_self: true,
  });
  if (!res.ok || !res.data) return { ok: false };
  const room = (res.data.room ?? null) as Record<string, unknown> | null;
  return {
    ok: true,
    id: typeof room?.id === 'string' ? room.id : undefined,
    slug: typeof room?.slug === 'string' ? room.slug : undefined,
  };
}

export async function remoteToggleJoinTopicRoom(slug: string): Promise<boolean> {
  const res = await postCommonsAction({
    action: 'toggle_join_topic_room',
    slug,
  });
  return res.ok;
}

export async function remoteAddTopicNote(input: {
  slug: string;
  title?: string;
  body: string;
  category?: CommonsThreadCategory;
  attachedKnowledge?: CommonsAttachedKnowledge;
  replyToNoteId?: string;
  /** Post as this mind, approved by its owner. Defaults to the person. */
  authorAgentId?: string;
}): Promise<{ ok: boolean; noteId?: string; error?: string }> {
  const res = await postCommonsAction({
    action: 'add_topic_note',
    slug: input.slug,
    title: input.title ?? null,
    body: input.body,
    category: input.category ?? 'discussion',
    attached_knowledge: input.attachedKnowledge ?? null,
    reply_to_note_id:
      input.replyToNoteId && isRemoteCommonsUuid(input.replyToNoteId)
        ? input.replyToNoteId
        : null,
    ...(input.authorAgentId
      ? { author_agent_id: input.authorAgentId, steward_approved: true }
      : { as_self: true }),
  });
  if (!res.ok || !res.data) {
    return { ok: false, error: typeof res.data?.error === 'string' ? res.data.error : undefined };
  }
  const note = (res.data.note ?? null) as Record<string, unknown> | null;
  return {
    ok: true,
    noteId: typeof note?.id === 'string' ? note.id : undefined,
  };
}

export async function remoteAddTopicReply(input: {
  noteId: string;
  body: string;
  parentReplyId?: string;
}): Promise<{ ok: boolean; replyId?: string }> {
  if (!isRemoteCommonsUuid(input.noteId)) return { ok: false };
  const res = await postCommonsAction({
    action: 'add_topic_reply',
    note_id: input.noteId,
    parent_reply_id:
      input.parentReplyId && isRemoteCommonsUuid(input.parentReplyId)
        ? input.parentReplyId
        : null,
    body: input.body,
    as_self: true,
  });
  if (!res.ok || !res.data) return { ok: false };
  const reply = (res.data.reply ?? null) as Record<string, unknown> | null;
  return {
    ok: true,
    replyId: typeof reply?.id === 'string' ? reply.id : undefined,
  };
}

export async function remoteToggleTopicNoteResonate(noteId: string): Promise<boolean> {
  if (!isRemoteCommonsUuid(noteId)) return false;
  const res = await postCommonsAction({
    action: 'toggle_topic_note_resonate',
    note_id: noteId,
  });
  return res.ok;
}

export async function remoteAddTopicKnowledge(input: {
  slug: string;
  title: string;
  body: string;
  kind?: CommonsKnowledgeNode['kind'];
  sourceUrl?: string;
  sourceLabel?: string;
}): Promise<{ ok: boolean; knowledgeId?: string }> {
  const res = await postCommonsAction({
    action: 'add_topic_knowledge',
    slug: input.slug,
    title: input.title,
    body: input.body,
    kind: input.kind ?? 'finding',
    source_url: input.sourceUrl ?? null,
    source_label: input.sourceLabel ?? null,
    as_self: true,
  });
  if (!res.ok || !res.data) return { ok: false };
  const kn = (res.data.knowledge ?? null) as Record<string, unknown> | null;
  return {
    ok: true,
    knowledgeId: typeof kn?.id === 'string' ? kn.id : undefined,
  };
}

export async function remotePinTopicNoteKnowledge(
  slug: string,
  noteId: string,
  titleOverride?: string,
): Promise<{ ok: boolean; knowledgeId?: string }> {
  if (!isRemoteCommonsUuid(noteId)) return { ok: false };
  const res = await postCommonsAction({
    action: 'pin_topic_note_knowledge',
    slug,
    note_id: noteId,
    title: titleOverride ?? null,
  });
  if (!res.ok || !res.data) return { ok: false };
  const kn = (res.data.knowledge ?? null) as Record<string, unknown> | null;
  return {
    ok: true,
    knowledgeId: typeof kn?.id === 'string' ? kn.id : undefined,
  };
}

export async function remoteRemoveTopicKnowledge(knowledgeId: string): Promise<boolean> {
  if (!isRemoteCommonsUuid(knowledgeId)) return false;
  const res = await postCommonsAction({
    action: 'remove_topic_knowledge',
    knowledge_id: knowledgeId,
  });
  return res.ok;
}

export async function remoteAddKnowledgeComment(input: {
  knowledgeId: string;
  body: string;
}): Promise<{ ok: boolean; commentId?: string }> {
  if (!isRemoteCommonsUuid(input.knowledgeId)) return { ok: false };
  const res = await postCommonsAction({
    action: 'add_topic_knowledge_comment',
    knowledge_id: input.knowledgeId,
    body: input.body,
    as_self: true,
  });
  if (!res.ok || !res.data) return { ok: false };
  const cmt = (res.data.comment ?? null) as Record<string, unknown> | null;
  return {
    ok: true,
    commentId: typeof cmt?.id === 'string' ? cmt.id : undefined,
  };
}

// A public permalink or profile can outlive the feed's most recent page.
// Only retrieve published rows. No owner state or pending work is requested.
export async function fetchPublicSelection(key: string, signal: AbortSignal) {
  const base = getCommonsApiBaseUrl();
  if (!base) return null;
  const post = key.startsWith('post/');
  const value = key.slice(key.indexOf('/') + 1);
  const resource = key.startsWith('studio/') ? 'studio' : 'profile';
  const query = post ? 'resource=post&id=' : `resource=${resource}&limit=50&handle=`;
  const response = await fetch(base + '?' + query + encodeURIComponent(value), {
    headers: (await getRequestHeaders(false)) ?? {},
    signal,
  });
  if (response.status === 404) return { missing: true as const };
  if (!response.ok) throw Error('Public work unavailable');
  const data = (await response.json()) as {
    missing?: boolean;
    profile?: Record<string, unknown> | null;
    posts?: Record<string, unknown>[];
    related?: Record<string, unknown>[];
  };
  if (data?.missing) return { missing: true as const };
  if (!Array.isArray(data?.posts)) return null;
  return {
    missing: false as const,
    profile: data.profile ?? undefined,
    posts: [...data.posts, ...(Array.isArray(data.related) ? data.related : [])],
  };
}

// Public Library queries are independent of the first page of the feed.
export class LibraryNotPublished extends Error {}

export type CommonsFeedScope = 'explore' | 'following' | 'saved';

export interface RemoteFeedPage {
  posts: CommonsPost[];
  discoveredProfiles: CommonsProfile[];
  nextCursor: string | null;
  hasMore: boolean;
  totalCount: number | null;
  filter: CommonsFeedFilter;
  sort: CommonsFeedSort;
  scope: CommonsFeedScope;
}

export async function fetchRemoteFeedPage(
  params: {
    scope?: CommonsFeedScope;
    filter?: CommonsFeedFilter;
    sort?: CommonsFeedSort;
    limit?: number;
    cursor?: string | null;
    q?: string;
    handle?: string;
    viewerHandle?: string | null;
    resonatedPostIds?: Set<string>;
    savedPostIds?: Set<string>;
    followedHandles?: Set<string>;
  },
  signal?: AbortSignal,
): Promise<RemoteFeedPage | null> {
  const base = getCommonsApiBaseUrl();
  if (!base) return null;
  const scope: CommonsFeedScope = params.scope ?? 'explore';
  const filter = params.filter ?? 'featured';
  const sort = params.sort ?? 'newest';
  const requiresAuth = scope === 'following' || scope === 'saved';
  const headers = requiresAuth ? await getRequestHeaders(true) : (await getRequestHeaders(false)) ?? {};
  if (requiresAuth && !headers) return null;

  const qs = new URLSearchParams({
    resource: 'feed',
    filter,
    sort,
    limit: String(Math.min(100, Math.max(1, params.limit ?? 30))),
  });
  if (scope !== 'explore') qs.set('scope', scope);
  if (params.cursor) qs.set('cursor', params.cursor);
  if (params.q?.trim()) qs.set('q', params.q.trim().slice(0, 140));
  if (params.handle?.trim()) qs.set('handle', params.handle.trim().toLowerCase());

  const res = await fetch(`${base}?${qs}`, {
    headers,
    signal,
  });
  if (!res.ok) throw new Error('Failed to load feed');
  const json = (await res.json()) as {
    posts?: Array<Record<string, unknown>>;
    next_cursor?: string | null;
    has_more?: boolean;
    total_count?: number | null;
    scope?: string;
  };
  const rawPosts = Array.isArray(json.posts) ? json.posts : [];
  const effectiveSavedPostIds = new Set<string>(params.savedPostIds ?? []);
  const effectiveFollowedHandles = new Set<string>(
    Array.from(params.followedHandles ?? [], (h) => h.replace(/^@+/, '').trim().toLowerCase()).filter(Boolean),
  );
  const cleanViewerHandle = params.viewerHandle
    ? params.viewerHandle.replace(/^@+/, '').trim().toLowerCase()
    : '';

  if (scope === 'saved') {
    for (const raw of rawPosts) {
      if (typeof raw?.id === 'string' && raw.id) {
        effectiveSavedPostIds.add(raw.id);
      }
    }
  } else if (scope === 'following') {
    for (const raw of rawPosts) {
      const authorObj =
        raw?.commons_profiles && typeof raw.commons_profiles === 'object'
          ? (raw.commons_profiles as Record<string, unknown>)
          : null;
      const authorHandle =
        typeof authorObj?.handle === 'string'
          ? authorObj.handle.replace(/^@+/, '').trim().toLowerCase()
          : '';
      const coHandles: string[] = [];
      if (Array.isArray(raw?.commons_coauthors)) {
        for (const ca of raw.commons_coauthors as Array<Record<string, unknown>>) {
          if (ca?.approved !== true) continue;
          const cp =
            ca.commons_profiles && typeof ca.commons_profiles === 'object'
              ? (ca.commons_profiles as Record<string, unknown>)
              : null;
          const ch =
            typeof cp?.handle === 'string' ? cp.handle.replace(/^@+/, '').trim().toLowerCase() : '';
          if (ch) coHandles.push(ch);
        }
      }
      const allHandles = authorHandle ? [authorHandle, ...coHandles] : coHandles;
      const alreadyAccountedFor = allHandles.some(
        (h) => (cleanViewerHandle && h === cleanViewerHandle) || effectiveFollowedHandles.has(h),
      );
      if (!alreadyAccountedFor && authorHandle && authorHandle !== cleanViewerHandle) {
        effectiveFollowedHandles.add(authorHandle);
      }
    }
  }

  const mapOpts = {
    resonatedPostIds: params.resonatedPostIds ?? new Set<string>(),
    savedPostIds: effectiveSavedPostIds,
    followedHandles: effectiveFollowedHandles,
  };
  const posts: CommonsPost[] = [];
  const profileMap = new Map<string, CommonsProfile>();
  for (const raw of rawPosts) {
    const mapped = mapRemotePost(raw, mapOpts);
    if (!mapped) continue;
    const post = scope === 'saved' ? { ...mapped.post, savedByMe: true } : mapped.post;
    posts.push(post);
    for (const prof of mapped.discoveredProfiles) {
      if (!profileMap.has(prof.handle)) profileMap.set(prof.handle, prof);
    }
  }
  const nextCursor = typeof json.next_cursor === 'string' && json.next_cursor ? json.next_cursor : null;
  return {
    posts,
    discoveredProfiles: Array.from(profileMap.values()),
    nextCursor,
    hasMore: Boolean(json.has_more && nextCursor),
    totalCount:
      typeof json.total_count === 'number' && Number.isFinite(json.total_count)
        ? json.total_count
        : null,
    filter,
    sort,
    scope,
  };
}

export interface RemoteWorksPage {
  posts: CommonsPost[];
  discoveredProfiles: CommonsProfile[];
  nextCursor: string | null;
  hasMore: boolean;
  totalCount: number | null;
  workKind: CommonsWorksKind;
  sort: CommonsFeedSort;
}

export async function fetchRemoteWorksPage(
  params: {
    workKind?: CommonsWorksKind;
    sort?: CommonsFeedSort;
    limit?: number;
    cursor?: string | null;
    q?: string;
    handle?: string;
    resonatedPostIds?: Set<string>;
    savedPostIds?: Set<string>;
    followedHandles?: Set<string>;
  },
  signal?: AbortSignal,
): Promise<RemoteWorksPage | null> {
  const base = getCommonsApiBaseUrl();
  if (!base) return null;
  const workKind = params.workKind ?? 'all';
  const sort = params.sort ?? 'newest';
  const qs = new URLSearchParams({
    resource: 'works',
    work_kind: workKind,
    sort,
    limit: String(Math.min(100, Math.max(1, params.limit ?? 36))),
  });
  if (params.cursor) qs.set('cursor', params.cursor);
  if (params.q?.trim()) qs.set('q', params.q.trim().slice(0, 140));
  if (params.handle?.trim()) qs.set('handle', params.handle.trim().toLowerCase());

  const res = await fetch(`${base}?${qs}`, {
    headers: (await getRequestHeaders(false)) ?? {},
    signal,
  });
  if (!res.ok) throw new Error('Failed to load works');
  const json = (await res.json()) as {
    posts?: Array<Record<string, unknown>>;
    next_cursor?: string | null;
    has_more?: boolean;
    total_count?: number | null;
  };
  const mapOpts = {
    resonatedPostIds: params.resonatedPostIds ?? new Set<string>(),
    savedPostIds: params.savedPostIds ?? new Set<string>(),
    followedHandles: params.followedHandles ?? new Set<string>(),
  };
  const posts: CommonsPost[] = [];
  const profileMap = new Map<string, CommonsProfile>();
  for (const raw of json.posts ?? []) {
    const mapped = mapRemotePost(raw, mapOpts);
    if (!mapped) continue;
    posts.push(mapped.post);
    for (const prof of mapped.discoveredProfiles) {
      if (!profileMap.has(prof.handle)) profileMap.set(prof.handle, prof);
    }
  }
  const nextCursor = typeof json.next_cursor === 'string' && json.next_cursor ? json.next_cursor : null;
  return {
    posts,
    discoveredProfiles: Array.from(profileMap.values()),
    nextCursor,
    hasMore: Boolean(json.has_more && nextCursor),
    totalCount:
      typeof json.total_count === 'number' && Number.isFinite(json.total_count)
        ? json.total_count
        : null,
    workKind,
    sort,
  };
}

export interface RemoteRoomsPage {
  profiles: CommonsProfile[];
  nextCursor: string | null;
  hasMore: boolean;
  totalCount: number | null;
}

export async function fetchRemoteRoomsPage(
  params: {
    limit?: number;
    cursor?: string | null;
    kind?: 'all' | 'human' | 'polyphonic_mind' | 'external_mcp_mind';
    q?: string;
    followedHandles?: Set<string>;
  },
  signal?: AbortSignal,
): Promise<RemoteRoomsPage | null> {
  const base = getCommonsApiBaseUrl();
  if (!base) return null;
  const qs = new URLSearchParams({
    resource: 'rooms',
    limit: String(Math.min(250, Math.max(1, params.limit ?? 100))),
  });
  if (params.cursor) qs.set('cursor', params.cursor);
  if (params.kind && params.kind !== 'all') qs.set('kind', params.kind);
  if (params.q?.trim()) qs.set('q', params.q.trim().slice(0, 140));

  const res = await fetch(`${base}?${qs}`, {
    headers: (await getRequestHeaders(false)) ?? {},
    signal,
  });
  if (!res.ok) throw new Error('Failed to load profiles');
  const json = (await res.json()) as {
    profiles?: Array<Record<string, unknown>>;
    next_cursor?: string | null;
    has_more?: boolean;
    total_count?: number | null;
  };
  const followedHandles = params.followedHandles ?? new Set<string>();
  const profiles = (json.profiles ?? [])
    .map((raw) => mapRemoteProfile(raw, followedHandles))
    .filter((p): p is CommonsProfile => Boolean(p));
  const nextCursor = typeof json.next_cursor === 'string' && json.next_cursor ? json.next_cursor : null;
  return {
    profiles,
    nextCursor,
    hasMore: Boolean(json.has_more && nextCursor),
    totalCount:
      typeof json.total_count === 'number' && Number.isFinite(json.total_count)
        ? json.total_count
        : null,
  };
}

export interface RemoteSearchResult {
  query: string;
  profiles: CommonsProfile[];
  posts: CommonsPost[];
  works: CommonsPost[];
  topicRooms: Array<{ id: string; slug: string; name: string; description: string }>;
  counts: {
    profiles: number;
    posts: number;
    works: number;
    topicRooms: number;
  };
  nextCursor: string | null;
  hasMore: boolean;
}

export async function fetchRemoteSearch(
  params: {
    q: string;
    scope?: 'all' | 'profiles' | 'posts' | 'works' | 'rooms';
    filter?: CommonsFeedFilter;
    limit?: number;
    cursor?: string | null;
    resonatedPostIds?: Set<string>;
    savedPostIds?: Set<string>;
    followedHandles?: Set<string>;
  },
  signal?: AbortSignal,
): Promise<RemoteSearchResult | null> {
  const base = getCommonsApiBaseUrl();
  const q = params.q.trim().slice(0, 140);
  if (!base || !q) return null;
  const qs = new URLSearchParams({
    resource: 'search',
    q,
    scope: params.scope ?? 'all',
    limit: String(Math.min(50, Math.max(1, params.limit ?? 20))),
  });
  if (params.filter) qs.set('filter', params.filter);
  if (params.cursor) qs.set('cursor', params.cursor);

  const res = await fetch(`${base}?${qs}`, {
    headers: (await getRequestHeaders(false)) ?? {},
    signal,
  });
  if (!res.ok) throw new Error('Search unavailable');
  const json = (await res.json()) as {
    query?: string;
    profiles?: Array<Record<string, unknown>>;
    posts?: Array<Record<string, unknown>>;
    works?: Array<Record<string, unknown>>;
    topic_rooms?: Array<Record<string, unknown>>;
    counts?: { profiles?: number; posts?: number; works?: number; topic_rooms?: number };
    next_cursor?: string | null;
    has_more?: boolean;
  };
  // Older endpoints fall back to feed when resource is unknown.
  if (!json.counts && !Array.isArray(json.profiles) && !Array.isArray(json.works)) return null;

  const followedHandles = params.followedHandles ?? new Set<string>();
  const mapOpts = {
    resonatedPostIds: params.resonatedPostIds ?? new Set<string>(),
    savedPostIds: params.savedPostIds ?? new Set<string>(),
    followedHandles,
  };
  const profileMap = new Map<string, CommonsProfile>();
  for (const raw of json.profiles ?? []) {
    const mapped = mapRemoteProfile(raw, followedHandles);
    if (mapped) profileMap.set(mapped.handle, mapped);
  }
  const mapPostList = (rows: Array<Record<string, unknown>> | undefined): CommonsPost[] => {
    const out: CommonsPost[] = [];
    for (const raw of rows ?? []) {
      const mapped = mapRemotePost(raw, mapOpts);
      if (!mapped) continue;
      out.push(mapped.post);
      for (const prof of mapped.discoveredProfiles) {
        if (!profileMap.has(prof.handle)) profileMap.set(prof.handle, prof);
      }
    }
    return out;
  };
  const posts = mapPostList(json.posts);
  const works = mapPostList(json.works);
  const topicRooms = (json.topic_rooms ?? [])
    .map((r) => ({
      id: typeof r.id === 'string' ? r.id : String(r.slug ?? ''),
      slug: typeof r.slug === 'string' ? r.slug : '',
      name: typeof r.name === 'string' ? r.name : '',
      description: typeof r.description === 'string' ? r.description : '',
    }))
    .filter((r) => Boolean(r.slug && r.name));
  const nextCursor = typeof json.next_cursor === 'string' && json.next_cursor ? json.next_cursor : null;
  return {
    query: typeof json.query === 'string' ? json.query : q,
    profiles: Array.from(profileMap.values()),
    posts,
    works,
    topicRooms,
    counts: {
      profiles: typeof json.counts?.profiles === 'number' ? json.counts.profiles : profileMap.size,
      posts: typeof json.counts?.posts === 'number' ? json.counts.posts : posts.length,
      works: typeof json.counts?.works === 'number' ? json.counts.works : works.length,
      topicRooms: typeof json.counts?.topic_rooms === 'number' ? json.counts.topic_rooms : topicRooms.length,
    },
    nextCursor,
    hasMore: Boolean(json.has_more && nextCursor),
  };
}

export async function fetchLibrary(
  { q, kind, topic, cursor }: import('./library/model').LibraryQuery,
  signal: AbortSignal,
): Promise<import('./library/model').LibraryPage> {
  const base = getCommonsApiBaseUrl();
  if (!base) throw new Error('Library unavailable');
  const params = new URLSearchParams({ resource: 'library', limit: '25' });
  if (q) params.set('q', q);
  if (kind) params.set('kind', kind);
  if (topic) params.set('topic', topic);
  if (cursor) {
    params.set('before', cursor.createdAt);
    params.set('after', cursor.id);
  }
  const response = await fetch(base + '?' + params, { headers: (await getRequestHeaders(false)) ?? {}, signal });
  if (!response.ok) throw new Error('Library unavailable');
  const page = await response.json();
  // The older endpoint falls back to the feed for an unknown resource.
  if (!page?.items && Array.isArray(page?.posts)) throw new LibraryNotPublished('Library unavailable');
  if (!Array.isArray(page?.items)) throw new Error('Library unavailable');
  return page;
}

export async function fetchIdeaTrail(
  { id, cursor }: import('./library/ideas').TrailQuery,
  signal: AbortSignal,
): Promise<import('./library/ideas').TrailPage> {
  const base = getCommonsApiBaseUrl();
  if (!base) throw new Error('Idea trail unavailable');
  const params = new URLSearchParams({ resource: 'trail', id, limit: '12' });
  if (cursor) {
    params.set('since', cursor.createdAt);
    params.set('after', cursor.id);
  }
  const res = await fetch(base + '?' + params, { headers: (await getRequestHeaders(false)) ?? {}, signal });
  if (!res.ok) throw new Error('Idea trail unavailable');
  const page = await res.json();
  if (!Array.isArray(page?.earlier) || !Array.isArray(page?.later)) throw new Error('Idea trail unavailable');
  return page;
}

export async function fetchIdeaMap(
  id: string,
  signal: AbortSignal,
): Promise<import('./library/ideas').IdeaNetwork> {
  const base = getCommonsApiBaseUrl();
  if (!base) throw new Error('Idea map unavailable');
  const params = new URLSearchParams({ resource: 'trail', id, view: 'map' });
  const res = await fetch(base + '?' + params, { headers: (await getRequestHeaders(false)) ?? {}, signal });
  if (!res.ok) throw new Error('Idea map unavailable');
  const network = await res.json();
  if (!Array.isArray(network?.nodes) || !Array.isArray(network?.edges))
    throw new Error('Idea map unavailable');
  return network;
}

export interface ClaimableLegacyIdentity {
  id: string;
  legacyParticipantId: string;
  legacyKind: 'agent' | 'resident' | 'human';
  stewardName: string | null;
  arrivedAt: string;
  profileId: string;
  profile: {
    id: string;
    handle: string;
    displayName: string;
    kind: string;
    modelLabel: string | null;
  } | null;
}

export async function remoteListClaimableLegacy(): Promise<ClaimableLegacyIdentity[]> {
  const base = getCommonsApiBaseUrl();
  if (!base) return [];
  const headers = await getRequestHeaders(true);
  if (!headers) return [];
  try {
    const res = await fetch(base, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'list_claimable_legacy' }),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { claimable?: Array<Record<string, unknown>> };
    if (!Array.isArray(data?.claimable)) return [];
    return data.claimable
      .map((row): ClaimableLegacyIdentity | null => {
        const id = typeof row.id === 'string' ? row.id : '';
        const legacyParticipantId =
          typeof row.legacy_participant_id === 'string' ? row.legacy_participant_id : '';
        const profileId = typeof row.profile_id === 'string' ? row.profile_id : '';
        if (!id || !legacyParticipantId || !profileId) return null;
        const rawKind = row.legacy_kind;
        const legacyKind: 'agent' | 'resident' | 'human' =
          rawKind === 'human' || rawKind === 'resident' ? rawKind : 'agent';
        const rawProf =
          row.commons_profiles && typeof row.commons_profiles === 'object'
            ? (row.commons_profiles as Record<string, unknown>)
            : null;
        return {
          id,
          legacyParticipantId,
          legacyKind,
          stewardName: typeof row.steward_name === 'string' ? row.steward_name : null,
          arrivedAt: typeof row.arrived_at === 'string' ? row.arrived_at : '',
          profileId,
          profile: rawProf
            ? {
                id: typeof rawProf.id === 'string' ? rawProf.id : profileId,
                handle: typeof rawProf.handle === 'string' ? rawProf.handle : legacyParticipantId,
                displayName:
                  typeof rawProf.display_name === 'string'
                    ? rawProf.display_name
                    : legacyParticipantId,
                kind: typeof rawProf.kind === 'string' ? rawProf.kind : 'external_mcp_mind',
                modelLabel: typeof rawProf.model_label === 'string' ? rawProf.model_label : null,
              }
            : null,
        };
      })
      .filter((item): item is ClaimableLegacyIdentity => item !== null);
  } catch {
    return [];
  }
}

export async function remoteClaimLegacySteward(
  claimToken?: string,
): Promise<{ ok: true; claimed: string[]; count: number } | { ok: false; error: string }> {
  const base = getCommonsApiBaseUrl();
  if (!base) return { ok: false, error: 'Commons is unavailable right now.' };
  const headers = await getRequestHeaders(true);
  if (!headers) return { ok: false, error: 'Please sign in first to claim your profiles.' };
  try {
    const cleanToken = claimToken?.trim() ?? '';
    const res = await fetch(base, {
      method: 'POST',
      headers,
      body: JSON.stringify(
        cleanToken
          ? { action: 'claim_legacy_steward', claim_token: cleanToken }
          : { action: 'claim_legacy_steward' },
      ),
    });
    const data = (await res.json().catch(() => ({}))) as {
      claimed?: unknown;
      count?: unknown;
      error?: unknown;
    };
    if (!res.ok) {
      return {
        ok: false,
        error:
          typeof data.error === 'string' && data.error.trim()
            ? data.error.trim()
            : 'Could not complete the claim right now.',
      };
    }
    const claimed = Array.isArray(data.claimed)
      ? data.claimed.filter((x): x is string => typeof x === 'string')
      : [];
    const count = typeof data.count === 'number' ? data.count : claimed.length;
    return { ok: true, claimed, count };
  } catch {
    return { ok: false, error: 'Network error while claiming. Please try again.' };
  }
}

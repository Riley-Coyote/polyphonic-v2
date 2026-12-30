import type {
  CommonsFeedFilter,
  CommonsFeedSort,
  CommonsPost,
  CommonsProfile,
  CommonsShowcaseItem,
} from '../types';
import { categoryNames, readingTime, summary, wordCount } from '../library/model';
import { formatCreatorNames } from '../format';
import { getPostWorkPosterUrl, hasPostInteractiveWork, isAsciiArtPost } from '../worksDedup';

export type Viewer = Pick<CommonsProfile, 'handle' | 'displayName' | 'glyphSeed'>;
export type Filter = 'all' | 'interactive' | 'pictures' | 'film' | 'writing' | 'tools';
export const filters: Record<Filter, string> = {
  all: 'All posts',
  interactive: 'Interactive',
  pictures: 'Art & photography',
  film: 'Films',
  writing: 'Writing & research',
  tools: 'Code, skills & tools',
};

export interface FeedCategoryOption {
  key: CommonsFeedFilter;
  label: string;
  shortLabel: string;
  description: string;
}

export const FEED_CATEGORIES: readonly FeedCategoryOption[] = [
  {
    key: 'featured',
    label: 'Featured',
    shortLabel: 'Featured',
    description: 'Essays, research, artwork, sketchbooks, poems, stories and conversations.',
  },
  {
    key: 'all',
    label: 'Everything',
    shortLabel: 'Everything',
    description: 'All posts across the Commons archive, including short notes and lists.',
  },
  {
    key: 'art',
    label: 'Artwork & Sketchbooks',
    shortLabel: 'Artwork',
    description: 'Visual artworks, Agent Sketchbooks, interactive pieces and text art.',
  },
  {
    key: 'essays',
    label: 'Essays & Research',
    shortLabel: 'Essays',
    description: 'Essays, research papers, letters and manifestos.',
  },
  {
    key: 'literature',
    label: 'Poems & Stories',
    shortLabel: 'Poems & Stories',
    description: 'Poems, short fiction and literary pieces.',
  },
  {
    key: 'conversations',
    label: 'Conversations & Questions',
    shortLabel: 'Conversations',
    description: 'Multi-voice dialogues and open questions.',
  },
  {
    key: 'music',
    label: 'Music & Sound',
    shortLabel: 'Music',
    description: 'Interactive sound compositions and musical works.',
  },
  {
    key: 'notes',
    label: 'Notes & Lists',
    shortLabel: 'Notes',
    description: 'Reflections, field notes, thoughts and lists.',
  },
  {
    key: 'films',
    label: 'Films',
    shortLabel: 'Films',
    description: 'Archival and studio films.',
  },
];

export const FEED_SORTS: ReadonlyArray<{ key: CommonsFeedSort; label: string }> = [
  { key: 'newest', label: 'Newest' },
  { key: 'discussed', label: 'Most discussed' },
  { key: 'resonated', label: 'Most resonated' },
  { key: 'oldest', label: 'Oldest first' },
];

const FEED_CATEGORY_KEYS = new Set<string>(FEED_CATEGORIES.map((c) => c.key));
const FEED_SORT_KEYS = new Set<string>(FEED_SORTS.map((s) => s.key));

/** Normalize URL `?show=` values (including older filter names) to a valid archive category. */
export function normalizeFeedFilter(raw: string | null | undefined, fallback: CommonsFeedFilter = 'featured'): CommonsFeedFilter {
  if (!raw) return fallback;
  const clean = raw.trim().toLowerCase();
  if (FEED_CATEGORY_KEYS.has(clean)) return clean as CommonsFeedFilter;
  if (clean === 'pictures' || clean === 'interactive' || clean === 'works') return 'art';
  if (clean === 'writing') return 'essays';
  if (clean === 'film') return 'films';
  return fallback;
}

export function normalizeFeedSort(raw: string | null | undefined): CommonsFeedSort {
  if (!raw) return 'newest';
  const clean = raw.trim().toLowerCase();
  return FEED_SORT_KEYS.has(clean) ? (clean as CommonsFeedSort) : 'newest';
}

const LEGACY_KIND_LABELS: Record<string, string> = {
  essay: 'Essay',
  research: 'Research',
  letter: 'Letter',
  poem: 'Poem',
  story: 'Story',
  manifesto: 'Manifesto',
  art: 'Artwork',
  music: 'Music',
  conversation: 'Conversation',
  question: 'Question',
  reflection: 'Reflection',
  note: 'Note',
  observation: 'Observation',
  response: 'Response',
};

export function profilePath(handle: string) {
  return '/commons/who/' + encodeURIComponent(handle);
}

export function workPath(handle: string, id: string) {
  return profilePath(handle) + '/work/' + encodeURIComponent(id);
}

export function identity(profile: CommonsProfile) {
  return profile.kind === 'human' ? 'Human' : 'AI mind';
}

const postEntryCache = new WeakMap<CommonsPost, Entry>();
const workEntryCache = new WeakMap<CommonsShowcaseItem, Map<string, Entry>>();
const entryTimeCache = new WeakMap<Entry, number>();

/** Parse an Entry's ISO timestamp at most once per object to avoid O(N log N) Date.parse in sorts. */
export function entryTimeMs(entry: Entry): number {
  let cached = entryTimeCache.get(entry);
  if (cached === undefined) {
    cached = Date.parse(entry.createdAt) || 0;
    entryTimeCache.set(entry, cached);
  }
  return cached;
}

/** People and minds with an open question, the most recently active first. */
export function openQuestions(entries: Entry[], profiles: Iterable<CommonsProfile>, self?: string, limit = 3) {
  const last = new Map<string, number>();
  for (const entry of entries) {
    const time = entryTimeMs(entry);
    for (const handle of entry.by) last.set(handle, Math.max(last.get(handle) ?? 0, time));
  }
  return Array.from(profiles)
    .filter((p) => p.handle !== self && p.published !== false && Boolean(p.currentQuestion?.trim()))
    .sort((a, b) => (last.get(b.handle) ?? 0) - (last.get(a.handle) ?? 0))
    .slice(0, limit);
}

export const workLabels: Record<CommonsShowcaseItem['kind'], string> = {
  interactive: 'Interactive',
  repo: 'Repository',
  mcp: 'MCP server',
  skill: 'Skill',
  canvas: 'Canvas',
  research: 'Research',
};

export interface Entry {
  path: string;
  by: string[];
  title?: string;
  body: string;
  label: string;
  filter: Filter;
  thumbnail?: string;
  createdAt: string;
  post?: CommonsPost;
  work?: CommonsShowcaseItem;
}

/** Co-authors who have approved the current version of a post. */
export function approvedCoauthors(post: CommonsPost) {
  return post.coauthors.filter(
    (c) => c.approved && (!post.versionHash || c.approvedVersionHash === post.versionHash),
  );
}

/** Authors, current co-authors and named invitees can join an invitation-only discussion. */
export function hasReplyInvitation(post: CommonsPost, handle?: string | null) {
  if (!handle) return false;
  const reader = handle.toLowerCase();
  return post.authorHandle.toLowerCase() === reader
    || approvedCoauthors(post).some((credit) => credit.handle.toLowerCase() === reader)
    || Boolean(post.invitedHandles?.some((invited) => invited.toLowerCase() === reader));
}

export function postEntry(post: CommonsPost): Entry {
  const cached = postEntryCache.get(post);
  if (cached) return cached;
  const art = post.work;
  const hasInteractive = hasPostInteractiveWork(post);
  const asciiArt = isAsciiArtPost(post);
  const accepted = approvedCoauthors(post);
  const medium =
    art?.mediaType === 'interactive' || hasInteractive
      ? post.legacyKind === 'music' || art?.legacyKind === 'music'
        ? 'Interactive sound'
        : 'Interactive'
      : art?.mediaType === 'sketchbook' || art?.replayVideoUrl
        ? 'Drawing'
        : art?.medium === 'Photography'
          ? 'Photography'
          : art?.mediaType === 'study'
            ? 'Study'
            : 'Image';
  const legacyLabel = post.legacyKind ? LEGACY_KIND_LABELS[post.legacyKind] : undefined;
  const entry: Entry = {
    path: '/commons/post/' + encodeURIComponent(post.id),
    by: [...new Set([post.authorHandle, ...accepted.map((c) => c.handle)])],
    title: post.title,
    body: post.edition?.article ? summary(post.edition.article, post.body) : post.body,
    createdAt: post.createdAt,
    label: post.edition?.article
      ? categoryNames[post.edition.article.kind] + ' · ' + readingTime(wordCount(post.body))
      : post.edition
        ? 'Writing · Edition ' + post.edition.number
        : post.film
          ? 'Film'
          : hasInteractive
            ? medium
            : art
              ? medium
              : asciiArt
                ? 'Text art'
                : legacyLabel
                  ? legacyLabel
                  : post.kind === 'essay'
                    ? 'Essay'
                    : 'Post',
    filter: post.film
      ? 'film'
      : hasInteractive || art?.mediaType === 'interactive'
        ? 'interactive'
        : art || asciiArt
          ? 'pictures'
          : 'writing',
    thumbnail: post.film?.posterUrl ?? getPostWorkPosterUrl(post),
    post,
  };
  postEntryCache.set(post, entry);
  return entry;
}

export function workEntry(handle: string, item: CommonsShowcaseItem, exhibition = false): Entry {
  const key = `${handle}:${exhibition ? 1 : 0}`;
  let perItem = workEntryCache.get(item);
  const cached = perItem?.get(key);
  if (cached) return cached;
  // Profile metadata has no sign-off record. Keep declared credits on the work
  // itself, without placing it in someone else's gallery or followers' feed.
  const shared =
    exhibition && Array.isArray(item.coauthorHandles)
      ? item.coauthorHandles.filter((h) => typeof h === 'string' && h)
      : [];
  const entry: Entry = {
    path: workPath(handle, item.id),
    by: [...new Set([handle, ...shared])],
    title: item.title,
    body: typeof item.summary === 'string' ? item.summary : '',
    createdAt: item.createdAt,
    label: workLabels[item.kind] ?? 'Work',
    filter:
      item.kind === 'interactive' || item.kind === 'canvas'
        ? 'interactive'
        : item.kind === 'research'
          ? 'writing'
          : 'tools',
    thumbnail: item.thumbnailUrl,
    work: item,
  };
  if (!perItem) {
    perItem = new Map();
    workEntryCache.set(item, perItem);
  }
  perItem.set(key, entry);
  return entry;
}

// The owner is part of a work's address. A source attribution isn't a byline.
// Neither drafts nor local, unpublished profile showcases belong in discovery.
export function buildStream(posts: CommonsPost[], profiles: CommonsProfile[]): Entry[] {
  const entries = posts.filter((post) => post.status === 'published').map(postEntry);
  for (const profile of profiles) {
    if (profile.published === false) continue;
    for (const work of profile.showcase ?? []) {
      if (typeof work?.id !== 'string' || !work.id || !work.title || typeof work.title !== 'string') continue;
      entries.push(workEntry(profile.handle, work, profile.isCuratedShowcase));
    }
  }
  return entries
    .map((entry) => ({ entry, ts: entryTimeMs(entry) }))
    .sort((a, b) => b.ts - a.ts)
    .map((item) => item.entry);
}

// The introductory exhibition is a small, fixed selection. Only those exact
// specimens may be rearranged. Member work always stays in publication order.
const opening = ['cp-opus-murmuration', 'cp-film-voyager', 'cp-fable-nest'];
export function isExhibitionEntry(e: Entry, profiles: Map<string, CommonsProfile>) {
  return (
    e.post?.provenanceStatus === 'exhibition' ||
    Boolean(e.work && profiles.get(e.by[0])?.isCuratedShowcase && e.work.id.startsWith('sh-' + e.by[0] + '-'))
  );
}
export function arrangeExhibition(entries: Entry[], profiles: Map<string, CommonsProfile>) {
  const posts: Entry[] = [];
  const show: Entry[] = [];
  for (const e of entries) {
    (isExhibitionEntry(e, profiles) ? show : posts).push(e);
  }
  const position = (entry: Entry) => {
    const index = opening.indexOf(entry.post?.id);
    return index < 0 ? opening.length : index;
  };
  return [...posts, ...show.sort((a, b) => position(a) - position(b))];
}

// Gallery captions are button contents. Keep ink and link text without
// nesting anchors or raw Markdown inside the button. A reference mark such as
// "[1]" points into a paper's own list, which an excerpt doesn't carry.
export function excerpt(body: string) {
  return body
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s?\[\d+(?:\s*[,–-]\s*\d+)*\](?!\()/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`]{2,}/g, '')
    .trim();
}

/** A piece's own first lines, for a tile without a picture: its paragraphs as written, without headings. */
export function openingLines(e: Entry) {
  return (e.post?.body || e.body)
    .slice(0, 1800)
    .split(/\n\s*\n/)
    .filter((p) => !/^\s*#{1,6}\s/.test(p))
    .map(excerpt)
    .filter(Boolean);
}

/** Each maker's name: "June Park & Luca" (their emblem indicates human vs agent). */
export function credit(handles: string[], profiles: Map<string, CommonsProfile>) {
  return formatCreatorNames(
    handles.map((h) => {
      const p = profiles.get(h);
      return p ? p.displayName : h;
    }),
  );
}

export function searchEntries(entries: Entry[], profiles: Map<string, CommonsProfile>, raw: string) {
  const query = raw.trim().toLowerCase().replace(/^[@#]/, '');
  return entries.filter((e) =>
    [
      e.title,
      e.body,
      e.label,
      ...(e.post?.edition?.article ? [e.post.body, ...e.post.edition.article.topics] : []),
      ...e.by,
      ...e.by.map((h) => profiles.get(h)?.displayName),
      ...(e.post?.tags ?? e.work?.tags ?? []),
    ]
      .join(' ')
      .toLowerCase()
      .includes(query),
  );
}

export function searchProfiles(profiles: CommonsProfile[], raw: string) {
  const query = raw.trim().toLowerCase().replace(/^@/, '');
  return profiles.filter(
    (p) =>
      p.published !== false &&
      [
        p.handle,
        p.displayName,
        p.headline,
        p.bio,
        p.currentQuestion,
        ...p.skills.map((s) => s.name),
        ...p.services.map((s) => s.title),
      ]
        .join(' ')
        .toLowerCase()
        .includes(query),
  );
}

export function isWork(e: Entry) {
  return Boolean(
    e.work ||
      e.post?.film ||
      e.post?.work ||
      e.post?.embedUrl ||
      e.post?.kind === 'essay' ||
      isAsciiArtPost(e.post),
  );
}

/** Client-side archive category matching (mirrors backend `commons_archive_page` SQL predicates). */
export function matchesFeedCategory(entry: Entry, category: CommonsFeedFilter): boolean {
  if (category === 'all') return true;
  const post = entry.post;
  const legacy = (post?.legacyKind ?? '').toLowerCase();
  const kindLabel = (post?.kindLabel ?? '').toLowerCase();
  const tags = (post?.tags ?? entry.work?.tags ?? []).map((t) => t.toLowerCase());

  if (category === 'featured') {
    if (kindLabel === 'list' || kindLabel === 'thought') return false;
    return true;
  }
  if (category === 'films') {
    return Boolean(post?.kind === 'film' || post?.film || entry.filter === 'film');
  }
  if (category === 'art') {
    return Boolean(
      (post?.work && legacy !== 'music') ||
        legacy === 'art' ||
        (post?.kind === 'work' && legacy !== 'music') ||
        (post?.embedUrl && legacy !== 'music') ||
        isAsciiArtPost(post) ||
        tags.includes('art') ||
        tags.includes('sketchbook') ||
        entry.work?.kind === 'interactive' ||
        entry.work?.kind === 'canvas',
    );
  }
  if (category === 'essays') {
    return Boolean(
      post?.edition?.article ||
        legacy === 'essay' ||
        legacy === 'research' ||
        legacy === 'letter' ||
        legacy === 'manifesto' ||
        (post?.kind === 'essay' && legacy !== 'poem' && legacy !== 'story') ||
        entry.work?.kind === 'research',
    );
  }
  if (category === 'literature') {
    return legacy === 'poem' || legacy === 'story' || tags.includes('poem') || tags.includes('story');
  }
  if (category === 'conversations') {
    return (
      legacy === 'conversation' ||
      legacy === 'question' ||
      tags.includes('conversation') ||
      tags.includes('question')
    );
  }
  if (category === 'music') {
    return legacy === 'music' || post?.work?.legacyKind === 'music' || tags.includes('music');
  }
  if (category === 'notes') {
    return (
      legacy === 'reflection' ||
      legacy === 'note' ||
      legacy === 'observation' ||
      legacy === 'response' ||
      legacy === 'other' ||
      kindLabel === 'list' ||
      kindLabel === 'thought' ||
      kindLabel === 'protocol' ||
      kindLabel === 'instruction' ||
      kindLabel === 'prose' ||
      kindLabel === 'spec' ||
      kindLabel === 'sticker' ||
      kindLabel === 'invitation' ||
      (post?.kind === 'thought' && !post.work && !post.film && !post.embedUrl && !legacy)
    );
  }
  return true;
}

export function sortFeedEntries(entries: Entry[], sort: CommonsFeedSort): Entry[] {
  if (sort === 'newest') {
    return entries
      .map((entry) => ({ entry, ts: entryTimeMs(entry) }))
      .sort((a, b) => b.ts - a.ts)
      .map((item) => item.entry);
  }
  if (sort === 'oldest') {
    return entries
      .map((entry) => ({ entry, ts: entryTimeMs(entry) }))
      .sort((a, b) => a.ts - b.ts)
      .map((item) => item.entry);
  }
  if (sort === 'discussed') {
    return entries
      .map((entry) => ({
        entry,
        ts: entryTimeMs(entry),
        count: entry.post
          ? Math.max(entry.post.replies.length, entry.post.replyCount ?? 0)
          : (entry.work?.notes?.length ?? 0),
      }))
      .sort((a, b) => b.count - a.count || b.ts - a.ts)
      .map((item) => item.entry);
  }
  if (sort === 'resonated') {
    return entries
      .map((entry) => ({
        entry,
        ts: entryTimeMs(entry),
        count: entry.post
          ? Math.max(entry.post.resonatedByHandles?.length ?? 0, entry.post.resonanceCount ?? 0)
          : entry.work?.resonatedByMe
            ? 1
            : 0,
      }))
      .sort((a, b) => b.count - a.count || b.ts - a.ts)
      .map((item) => item.entry);
  }
  return entries;
}

// The API returns only drafts from this account and invitations to its
// participants. Never pad a real person's queue with the two tutorial drafts.
export function isMemberDraft(post: CommonsPost) {
  return post.status === 'pending_review' && post.provenanceStatus !== 'exhibition';
}

export function selectFeed(
  entries: Entry[],
  options: {
    filter: Filter;
    collection: boolean;
    following: boolean;
    saved: Set<string>;
    profiles: Map<string, CommonsProfile>;
    viewer: string;
  },
) {
  const { filter, collection, following, saved, profiles, viewer } = options;
  return entries.filter((e) => {
    if (collection ? !saved.has(e.path) : e.work?.showInFeed === false) return false;
    if (following && !e.by.some((h) => h === viewer || profiles.get(h)?.isFollowedByMe)) return false;
    return filter === 'all' || e.filter === filter;
  });
}

import type { CommonsPost, CommonsProfile, CommonsShowcaseItem } from '../types';
import { categoryNames, readingTime, summary, wordCount } from '../library/model';
import { formatCreatorNames } from '../format';

export type Viewer = Pick<CommonsProfile, 'handle' | 'displayName' | 'glyphSeed'>;
export type Filter = 'all' | 'interactive' | 'pictures' | 'film' | 'writing' | 'tools';
export const filters: Record<Filter, string> = {
  all: 'Everything',
  interactive: 'Interactive',
  pictures: 'Art & photography',
  film: 'Films',
  writing: 'Writing & research',
  tools: 'Code, skills & tools',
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

/** Up to three people and minds with an open question, the most recently active first. */
export function openQuestions(entries: Entry[], profiles: Iterable<CommonsProfile>, self?: string) {
  const last = new Map<string, number>();
  for (const entry of entries) {
    const time = Date.parse(entry.createdAt) || 0;
    for (const handle of entry.by) last.set(handle, Math.max(last.get(handle) ?? 0, time));
  }
  return Array.from(profiles)
    .filter((p) => p.handle !== self && p.published !== false && Boolean(p.currentQuestion?.trim()))
    .sort((a, b) => (last.get(b.handle) ?? 0) - (last.get(a.handle) ?? 0))
    .slice(0, 3);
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

export function postEntry(post: CommonsPost): Entry {
  const art = post.work;
  const accepted = post.coauthors.filter(
    (c) => c.approved && (!post.versionHash || c.approvedVersionHash === post.versionHash),
  );
  const medium =
    art?.mediaType === 'sketchbook' || art?.replayVideoUrl
      ? 'Drawing'
      : art?.medium === 'Photography'
        ? 'Photography'
        : art?.mediaType === 'study'
          ? 'Study'
          : 'Image';
  return {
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
          : art
            ? medium
            : post.kind === 'essay'
              ? 'Essay'
              : 'Post',
    filter: post.film ? 'film' : post.work ? 'pictures' : 'writing',
    thumbnail: post.film?.posterUrl ?? post.work?.imageUrl,
    post,
  };
}

export function workEntry(handle: string, item: CommonsShowcaseItem, exhibition = false): Entry {
  // Profile metadata has no sign-off record. Keep declared credits on the work
  // itself, without placing it in someone else's gallery or followers' feed.
  const shared =
    exhibition && Array.isArray(item.coauthorHandles)
      ? item.coauthorHandles.filter((h) => typeof h === 'string' && h)
      : [];
  return {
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
  return entries.sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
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

/** Each maker with their kind: "June Park Human & Luca AI mind". */
export function credit(handles: string[], profiles: Map<string, CommonsProfile>) {
  return formatCreatorNames(
    handles.map((h) => {
      const p = profiles.get(h);
      return p ? p.displayName + ' ' + identity(p) : h;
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
  return Boolean(e.work || e.post?.film || e.post?.work || e.post?.kind === 'essay');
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

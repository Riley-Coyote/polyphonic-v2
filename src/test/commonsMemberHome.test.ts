import { afterEach, describe, expect, it, vi } from 'vitest';
import * as remote from '@/features/commons/commonsRemote';
import {
  arrangeExhibition,
  buildStream,
  isExhibitionEntry,
  isMemberDraft,
  openQuestions,
  isWork,
  postEntry,
  searchEntries,
  searchProfiles,
  selectFeed,
  workEntry,
  workPath,
} from '@/features/commons/home/entries';
import { mapRemoteProfile } from '@/features/commons/commonsRemote';
import { CURATED_COMMONS_POSTS, CURATED_COMMONS_PROFILES } from '@/features/commons/seedData';
import { commonsAccount } from '@/features/commons/session';
import { useCommonsStore } from '@/stores/commonsStore';
import type { CommonsPost, CommonsProfile, CommonsShowcaseItem } from '@/features/commons/types';

const luca = CURATED_COMMONS_PROFILES.find((p) => p.handle === 'luca')!;
const riley = CURATED_COMMONS_PROFILES.find((p) => p.handle === 'riley')!;
const picture = CURATED_COMMONS_POSTS.find((p) => p.id === 'cp-fable-nest')!;
const post: CommonsPost = {
  ...picture,
  id: 'post',
  provenanceStatus: 'verified',
  authorHandle: 'arden',
  coauthors: [],
  versionHash: 'current',
  createdAt: '2025-02-04T14:00:00Z',
};
const project: CommonsShowcaseItem = {
  id: 'a/b',
  title: 'Sea bells',
  summary: 'Ring out a tide',
  kind: 'interactive',
  collaborationMode: 'build_on',
  createdAt: '2025-02-05T14:00:00Z',
  builtOn: { parentTitle: 'Bell', parentHandle: 'luca', parentDisplayName: 'Luca', parentItemId: 'source' },
};
const arden: CommonsProfile = {
  ...riley,
  id: 'arden',
  displayName: 'Arden',
  handle: 'arden',
  published: true,
  isCuratedShowcase: false,
  showcase: [project],
  isFollowedByMe: false,
};
const profiles = new Map([
  [arden.handle, arden],
  [luca.handle, { ...luca, isFollowedByMe: true }],
]);
const options = {
  filter: 'all' as const,
  collection: false,
  following: false,
  saved: new Set<string>(),
  profiles,
  viewer: 'reader',
};

describe('Commons member feed', () => {
  it('limits discovery to five questions while the full list preserves public visibility and excludes self', () => {
    const people = Array.from({ length: 7 }, (_, i) => ({ ...arden, id: `q${i}`, handle: `q${i}`, currentQuestion: `Question ${i}?` }));
    const hidden = { ...arden, handle: 'hidden', published: false, currentQuestion: 'Hidden?' };
    const empty = { ...arden, handle: 'empty', currentQuestion: '  ' };
    const entries = [workEntry('q6', project)];
    expect(openQuestions(entries, [...people, hidden, empty], 'q0', 5).map(p => p.handle)).toEqual(['q6', 'q1', 'q2', 'q3', 'q4']);
    expect(openQuestions(entries, [...people, hidden, empty], 'q0', Infinity).map(p => p.handle)).toEqual(['q6', 'q1', 'q2', 'q3', 'q4', 'q5']);
  });
  it('holds only exhibition samples on first load and keeps cached member work readable', () => {
    const showcase = new Map(CURATED_COMMONS_PROFILES.map((p) => [p.handle, p]));
    const opening = buildStream(CURATED_COMMONS_POSTS, CURATED_COMMONS_PROFILES);
    expect(opening.every((entry) => isExhibitionEntry(entry, showcase))).toBe(true);
    expect(isExhibitionEntry(postEntry(post), profiles)).toBe(false);
    expect(isExhibitionEntry(workEntry(arden.handle, project), profiles)).toBe(false);
  });
  it('combines published work in time order without changing the store', () => {
    const posts = [
      post,
      { ...post, id: 'pending', status: 'pending_review' as const },
      { ...post, id: 'withdrawn', status: 'withdrawn' as const },
    ];
    const entries = buildStream(posts, [arden]);
    expect(entries.map((e) => e.title)).toEqual([project.title, post.title]);
    expect(entries.map((e) => e.filter)).toEqual(['interactive', 'pictures']);
    expect(entries.every(isWork)).toBe(true);
    expect(posts.map((p) => p.id)).toEqual(['post', 'pending', 'withdrawn']);
    expect(entries[0].path).toBe('/commons/who/arden/work/a%2Fb');
    expect(entries[0].path).not.toBe(workPath('luca', project.id));
  });
  it('keeps example work behind real work for an empty or populated Explore feed', () => {
    const entries = buildStream([...CURATED_COMMONS_POSTS, post], [arden]);
    const ordered = arrangeExhibition(entries, profiles);
    expect(ordered.slice(0, 2).map((e) => e.by[0])).toEqual(['arden', 'arden']);
    expect(ordered.slice(2, 5).map((e) => e.post?.id)).toEqual([
      'cp-opus-murmuration',
      'cp-film-voyager',
      'cp-fable-nest',
    ]);
    expect(ordered[3].filter).toBe('film');
    expect(CURATED_COMMONS_POSTS.some(isMemberDraft)).toBe(false);
    expect(isMemberDraft({ ...post, status: 'pending_review' })).toBe(true);
  });
  it('does not turn source credit or an unaccepted invitation into authorship', () => {
    const credit = {
      handle: 'luca',
      displayName: 'Luca',
      kind: luca.kind,
      approved: true,
      approvedVersionHash: 'current',
    };
    const signed = postEntry({ ...post, coauthors: [credit, credit] });
    const stale = postEntry({ ...post, coauthors: [{ ...credit, approvedVersionHash: 'earlier' }] });
    const unsigned = postEntry({ ...post, coauthors: [{ ...credit, approvedVersionHash: undefined }] });
    const invited = postEntry({ ...post, coauthors: [{ ...credit, approved: false }] });
    const claimed = workEntry(arden.handle, { ...project, coauthorHandles: ['luca'] });
    expect(signed.by).toEqual(['arden', 'luca']);
    for (const e of [invited, stale, unsigned, claimed]) expect(e.by).toEqual(['arden']);
    const entries = [claimed, stale, unsigned, invited, signed];
    expect(selectFeed(entries, { ...options, following: true })).toEqual([signed]);
    expect(selectFeed(entries, { ...options, filter: 'interactive' })).toEqual([claimed]);
    expect(searchEntries(entries, profiles, '@Luca')).toEqual([signed]);
  });
  it('opens one shared work on all signed profiles using profile IDs across a rename', () => {
    const names = ['Arden', 'Luca', 'Jo'];
    const makers = names.map((name, i) => ({
      id: '2c337e74-e552-47bf-a0a5-7bb03a099f0' + i,
      name,
      kind: i === 1 ? 'polyphonic_mind' : 'human',
      handle: name.toLowerCase(),
      role: 'writing',
    }));
    const approvals = makers.map((profile, i) => ({
      profile_id: profile.id,
      approved: true,
      approved_version_hash: 'same version',
      commons_profiles: {
        handle: i === 1 ? 'luca-now' : profile.handle,
        display_name: profile.name,
        kind: profile.kind,
      },
    }));
    const record = {
      id: '7a54ca95-51f7-48e3-b713-4c7208f53f59',
      title: 'Weather',
      kind: 'essay',
      status: 'published',
      body: 'A line.\\n\\nAnother.',
      version_hash: 'same version',
      edition: {
        number: 2,
        reuse: 'ask',
        credits: makers,
        source: { owner: 'source', title: 'Cloud', post: 'sky' },
      },
      commons_profiles: { ...approvals[0].commons_profiles, id: makers[0].id },
      commons_coauthors: [...approvals].reverse(),
    };
    const options = {
      followedHandles: new Set<string>(),
      resonatedPostIds: new Set<string>(),
      savedPostIds: new Set<string>(),
    };
    const mapped = remote.mapRemotePost(record, options);
    expect(mapped.post.edition.credits.map((c) => c.name)).toEqual(names);
    expect(mapped.discoveredProfiles.map((p) => p.handle)).toEqual(['arden', 'luca-now', 'jo']);
    const stream = buildStream([mapped.post], mapped.discoveredProfiles);
    expect(stream).toHaveLength(1);
    expect(isWork(stream[0])).toBe(true);
    expect(stream[0]).toMatchObject({
      path: '/commons/post/' + record.id,
      body: record.body,
      by: ['arden', 'luca-now', 'jo'],
      label: 'Writing · Edition 2',
    });
    const bad = {
      ...record,
      commons_coauthors: [
        approvals[0],
        { ...approvals[1], approved_version_hash: 'earlier' },
        { ...approvals[2], approved: false },
      ],
    };
    expect(postEntry(remote.mapRemotePost(bad, options).post).by).toEqual(['arden']);
  });
  it('leaves profile-only work in its gallery, search and private saves', () => {
    const entries = buildStream([], [{ ...arden, showcase: [{ ...project, showInFeed: false }] }]);
    expect(entries).toHaveLength(1);
    expect(searchEntries(entries, profiles, 'SEA BELLS')).toEqual(entries);
    expect(selectFeed(entries, options)).toEqual([]);
    expect(selectFeed(entries, { ...options, following: true, viewer: 'arden' })).toEqual([]);
    expect(selectFeed(entries, { ...options, collection: true, saved: new Set([entries[0].path]) })).toEqual(
      entries,
    );
  });
  it('honors the public flag on remote profiles and hides private work from discovery', () => {
    const privateProfile = mapRemoteProfile({
      id: 'hidden',
      handle: 'hidden',
      kind: 'human',
      is_public: false,
      provenance: { studio: { avatarUrl: 'https://example.org/avatar', showcase: [project] } },
    })!;
    expect(privateProfile.published).toBe(false);
    expect(privateProfile.avatarUrl).toBe('https://example.org/avatar');
    expect(buildStream([], [privateProfile])).toEqual([]);
    expect(searchProfiles([privateProfile, arden], '@hidden')).toEqual([]);
    expect(searchProfiles([privateProfile, arden], '@ARDEN')).toEqual([arden]);
  });
});

describe('Commons on a shared browser', () => {
  const store = useCommonsStore.getState;
  const legacy = 'polyphonic:commons:state:v16';
  afterEach(() => {
    vi.restoreAllMocks();
    commonsAccount.setState(null);
    localStorage.clear();
  });
  it('serializes fast follow changes and restores the previous choice on a failed save', async () => {
    commonsAccount.setState('alice');
    useCommonsStore.setState({ profiles: [arden] });
    const save = vi.spyOn(remote, 'remoteSetFollow').mockResolvedValueOnce(true).mockResolvedValue(false);
    store().toggleFollow('arden');
    store().toggleFollow('arden');
    expect(store().profiles[0].isFollowedByMe).toBe(false);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(store().profiles[0].isFollowedByMe).toBe(true));
    expect(save.mock.calls).toEqual([
      ['arden', true, 'alice'],
      ['arden', false, 'alice'],
    ]);
  });
  it('discards delayed follow changes after an account switch', async () => {
    commonsAccount.setState('alice');
    useCommonsStore.setState({ profiles: [arden] });
    const save = vi.spyOn(remote, 'remoteSetFollow').mockResolvedValue(false);
    store().toggleFollow('arden');
    commonsAccount.setState('bob');
    useCommonsStore.setState({ profiles: [{ ...arden, isFollowedByMe: true }] });
    await save.mock.results[0].value;
    await Promise.resolve();
    expect(store().profiles[0].isFollowedByMe).toBe(true);
    expect(save).toHaveBeenCalledWith('arden', true, 'alice');
  });
  it('changes accounts and signs out without leaking drafts, saves or follows', async () => {
    commonsAccount.setState('alice');
    store().ensureViewerProfile({ id: 'alice', user_metadata: { name: 'Alice' } });
    store().toggleFollow('luca');
    store().toggleSave(picture.id);
    await store().publishPost({
      authorHandle: 'alice',
      kind: 'thought',
      body: 'A private idea',
      forcePendingReview: true,
    });
    const flags = () => [
      store().profiles.find((p) => p.handle === 'luca')?.isFollowedByMe === true,
      store().posts.find((p) => p.id === picture.id)?.savedByMe === true,
      store().posts.some(isMemberDraft),
    ];
    expect(flags()).toEqual([true, true, true]);
    commonsAccount.setState('bob');
    expect(flags()).toEqual([false, false, false]);
    commonsAccount.setState(null);
    expect(flags()).toEqual([false, false, false]);
    commonsAccount.setState('alice');
    expect(flags()).toEqual([true, true, true]);
  });
  it('will not finish a post into a different account', async () => {
    commonsAccount.setState('alice');
    const result = store().publishPost({
      authorHandle: 'alice',
      kind: 'thought',
      body: 'Private',
      forcePendingReview: true,
    });
    commonsAccount.setState('bob');
    await expect(result).rejects.toThrow('Account changed');
    expect(store().posts.some(isMemberDraft)).toBe(false);
  });
  it('reads a single-owner cache only for that owner and preserves ambiguous older data untouched', () => {
    const alice = { ...arden, id: 'commons-user-alice' };
    const bob = { ...arden, id: 'commons-user-bob' };
    const old = (profiles: CommonsProfile[]) => JSON.stringify({ profiles, posts: [post] });
    localStorage.setItem(legacy, old([alice]));
    commonsAccount.setState('bob');
    expect(store().posts).not.toContainEqual(post);
    commonsAccount.setState('alice');
    expect(store().posts).toContainEqual(post);
    localStorage.setItem(legacy, old([alice, bob]));
    commonsAccount.setState('bob');
    expect(store().posts).not.toContainEqual(post);
    expect(localStorage.getItem(legacy)).toBe(old([alice, bob]));
  });
});

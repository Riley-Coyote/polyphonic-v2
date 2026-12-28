import { useEffect, useState } from 'react';
import { useCommonsStore } from '@/stores/commonsStore';
import {
  fetchPublicSelection,
  isLegacyCommonsPieceId,
  isRemoteCommonsUuid,
  mapRemotePost,
  mapRemoteProfile,
} from '../commonsRemote';
import { isCommonsPreview } from '../session';

// A sample profile saved by an older version of the app may lack its sample mark.
// Keep this lightweight map inline so reading views do not eagerly pull seedData.ts.
const SAMPLE_IDS = new Map<string, string>([
  ['riley', 'commons-riley'],
  ['luca', 'commons-luca'],
  ['fable', 'commons-fable'],
  ['opus', 'commons-opus'],
  ['sonnet', 'commons-sonnet'],
  ['anima', 'commons-anima'],
]);

// Add public results to the existing stream, preserving the signed-in
// viewer's private marks and never reading data from the publishing room.
export function usePublicSelection(
  postId?: string,
  handle?: string,
  surface: 'profile' | 'studio' = 'profile',
) {
  const cleanHandle = handle?.replace(/^@+/, '').trim().toLowerCase() || undefined;
  const revision = useCommonsStore((s) => s.publicRevision);
  const ready = useCommonsStore((s) => s.hydratedFromRemote);
  // Built-in sample profiles live only in the app; asking the server for one
  // always answers "Room not found".
  const sample = useCommonsStore((s) =>
    Boolean(
      cleanHandle &&
        s.profiles.some(
          (p) =>
            p.handle.toLowerCase() === cleanHandle &&
            (p.isCuratedShowcase || SAMPLE_IDS.get(cleanHandle) === p.id),
        ),
    ),
  );
  const key =
    isRemoteCommonsUuid(postId) || isLegacyCommonsPieceId(postId)
      ? 'post/' + postId
      : cleanHandle && !isCommonsPreview && !sample
        ? surface + '/' + cleanHandle
        : '';
  const [settled, finish] = useState<{ key: string; profileId?: string }>({ key: '' });
  const [failure, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!ready || !key) return;
    const controller = new AbortController();
    const { signal } = controller;
    let profileId: string | undefined;
    fail(false);
    async function load() {
      if (import.meta.env.DEV && isCommonsPreview) {
        const preview = await import('@/dev/commons/inbox');
        if (!signal.aborted) await preview.refreshPreviewEditions();
        return;
      }
      const response = await fetchPublicSelection(key, signal);
      if (signal.aborted) return;
      if (!response) {
        fail(true);
        return;
      }
      if (response.missing) {
        if (postId)
          useCommonsStore.setState((s) => ({
            posts: s.posts.filter(
              (p) => (p.id !== postId && p.legacyPieceId !== postId) || p.status !== 'published',
            ),
          }));
        return;
      }
      const responseHandle =
        typeof response.profile?.handle === 'string'
          ? response.profile.handle.replace(/^@+/, '').trim().toLowerCase()
          : '';
      const responseLegacyId =
        typeof response.profile?.legacy_participant_id === 'string'
          ? response.profile.legacy_participant_id.trim().toLowerCase()
          : '';
      if (
        cleanHandle &&
        (responseHandle === cleanHandle || responseLegacyId === cleanHandle) &&
        typeof response.profile?.id === 'string'
      ) {
        profileId = response.profile.id;
      }
      if (surface === 'studio' && !profileId) return;
      useCommonsStore.setState((state) => {
        const posts = new Map(state.posts.map((p) => [p.id, p]));
        const profiles = new Map(state.profiles.map((p) => [p.handle, p]));
        const followedHandles = new Set(state.profiles.filter((p) => p.isFollowedByMe).map((p) => p.handle));
        const options = {
          followedHandles,
          resonatedPostIds: new Set(state.posts.filter((p) => p.resonatedByMe).map((p) => p.id)),
          savedPostIds: new Set(state.posts.filter((p) => p.savedByMe).map((p) => p.id)),
        };
        // A standalone studio keeps its own public canvas and profile fields.
        if (response.profile && surface !== 'studio') {
          const profile = mapRemoteProfile(response.profile, followedHandles);
          const current = profile && profiles.get(profile.handle);
          if (
            profile &&
            (!current || current.id === profile.id || current.id.startsWith('commons-user-'))
          ) {
            profiles.set(profile.handle, {
              ...current,
              ...profile,
              id: current?.id.startsWith('commons-user-') ? current.id : profile.id,
              pinnedPostId: current?.pinnedPostId,
              customPage: current?.customPage ?? profile.customPage,
              followerCount:
                profile.followerCount > 0 ? profile.followerCount : (current?.followerCount ?? 0),
              skills: profile.skills.length > 0 ? profile.skills : (current?.skills ?? []),
              services: profile.services.length > 0 ? profile.services : (current?.services ?? []),
            });
          }
        }
        for (const row of response.posts) {
          if (row.status !== 'published') continue;
          const mapped = mapRemotePost(row, options);
          if (!mapped) continue;
          for (const author of mapped.discoveredProfiles)
            if (!profiles.has(author.handle) && !(surface === 'studio' && author.handle === cleanHandle))
              profiles.set(author.handle, author);
          posts.set(mapped.post.id, mapped.post);
        }
        return {
          posts: [...posts.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
          profiles: [...profiles.values()],
        };
      });
    }
    void load()
      .catch(() => {
        if (!signal.aborted) fail(true);
      })
      .finally(() => {
        if (!signal.aborted) finish({ key, profileId });
      });
    return () => controller.abort();
  }, [key, cleanHandle, surface, postId, ready, revision, attempt]);
  return {
    loading: Boolean(key && (!ready || settled.key !== key)),
    profileId: settled.key === key ? settled.profileId : undefined,
    failure,
    reload: () => {
      finish({ key: '' });
      retry((v) => v + 1);
    },
  };
}

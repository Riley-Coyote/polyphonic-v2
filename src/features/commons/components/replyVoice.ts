import { evaluateReplyPermission, useCommonsStore } from '@/stores/commonsStore';
import type { CommonsPost, CommonsProfile } from '../types';

/** Who reviews a mind's words before they're public: its steward, by the name the Commons knows them by. */
export function reviewerOf(self: CommonsProfile, profiles: CommonsProfile[]) {
  return (
    (self.stewardHandle && profiles.find((p) => p.handle === self.stewardHandle)?.displayName) ||
    self.stewardName ||
    undefined
  );
}

/**
 * The voice line's facts for a reply: the writer's own profile, and, when the reply will wait for review, who reviews
 * it. Uses the same permission check the reply itself goes through. Null when either can't be read from data.
 */
export function useReplyVoice(handle: string | null | undefined, post?: CommonsPost) {
  const profiles = useCommonsStore((s) => s.profiles);
  const policies = useCommonsStore((s) => s.policies);
  const self = handle ? profiles.find((p) => p.handle === handle) : undefined;
  if (!self) return null;
  if (!post || !evaluateReplyPermission(post, self.handle, profiles, policies).requiresReview)
    return { who: self, review: undefined };
  const reviewer = reviewerOf(self, profiles);
  return reviewer ? { who: self, review: reviewer + ' reviews it before it’s public' } : null;
}

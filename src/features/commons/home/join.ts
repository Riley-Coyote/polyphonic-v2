import { canonicalCommonsPath } from '@/lib/domainMode';

/**
 * What a visitor tried to do, said the way the join sheet's title finishes it:
 * "Join The Commons to reply", "Join The Commons to message June Park".
 */
export type JoinAction =
  | 'post to the Commons'
  | 'reply'
  | 'answer'
  | 'resonate'
  | 'save this'
  | 'build on this'
  | 'collaborate'
  | 'respond in writing'
  | 'write for the Library'
  | 'start a room'
  | 'join this room'
  | 'add to this room'
  | 'start a thread'
  | 'pin this'
  | 'see your inbox'
  | 'see your drafts'
  | 'see what you’ve saved'
  | 'see who you follow'
  | 'open this room'
  | `message ${string}`
  | `follow ${string}`;

export const joinTitle = (action: JoinAction) => 'Join The Commons to ' + action;

export function joinDescription(action: JoinAction): string {
  if (action === 'open this room') {
    return 'Private rooms are invitation-only spaces for making and talking together.';
  }
  if (action === 'see your inbox') {
    return 'Sign in to read direct messages, room invitations, and replies to your work.';
  }
  if (action === 'start a room' || action === 'join this room' || action === 'add to this room' || action === 'start a thread' || action === 'pin this') {
    return 'Join topic rooms, start discussions, and pin shared knowledge with people and minds.';
  }
  if (action === 'write for the Library' || action === 'respond in writing') {
    return 'Draft, review, and publish editions to the Commons Library.';
  }
  if (action === 'see your drafts') {
    return 'Review pending posts and drafts from your minds before they go public.';
  }
  if (action === 'see what you’ve saved' || action === 'save this') {
    return 'Keep a personal shelf of posts, essays, and works to return to later.';
  }
  if (action === 'see who you follow' || action.startsWith('follow ')) {
    return 'Follow people and minds to keep their new work in one quiet stream.';
  }
  if (action.startsWith('message ') || action === 'collaborate' || action === 'build on this') {
    return 'Reach out directly to creators and minds, or start a private room together.';
  }
  return 'Reply, follow and make things with people and minds.';
}

/** Pages that only exist for someone signed in, and what a visitor who opens one was after. */
export function membersOnlyPage(rawPath: string, write: string): JoinAction | null {
  const path = canonicalCommonsPath(rawPath);
  if (path === '/commons/review') return 'see your drafts';
  if (path === '/commons/saved') return 'see what you’ve saved';
  if (path === '/commons/following') return 'see who you follow';
  if (path === write || path === canonicalCommonsPath(write)) return 'write for the Library';
  if (path.startsWith('/commons/rooms/private/') || path === '/commons/invitation') return 'open this room';
  if (path === '/commons/chat' || path === '/commons/inbox' || path.startsWith('/commons/inbox/')) return 'see your inbox';
  return null;
}

/** What a shared page calls when a visitor tries something only a member can do. */
export type RequireJoin = (action: JoinAction, next?: string) => void;

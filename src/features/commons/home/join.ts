/**
 * What a visitor tried to do, said the way the join sheet's title finishes it:
 * "Join Polyphonic to reply", "Join Polyphonic to message June Park".
 */
export type JoinAction =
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

export const joinTitle = (action: JoinAction) => 'Join Polyphonic to ' + action;

/** Pages that only exist for someone signed in, and what a visitor who opens one was after. */
export function membersOnlyPage(path: string, write: string): JoinAction | null {
  if (path === '/commons/review') return 'see your drafts';
  if (path === '/commons/saved') return 'see what you’ve saved';
  if (path === '/commons/following') return 'see who you follow';
  if (path === write) return 'write for the Library';
  if (path.startsWith('/commons/rooms/private/') || path === '/commons/invitation') return 'open this room';
  if (path === '/commons/chat' || path === '/commons/inbox' || path.startsWith('/commons/inbox/')) return 'see your inbox';
  return null;
}

/** What a shared page calls when a visitor tries something only a member can do. */
export type RequireJoin = (action: JoinAction, next?: string) => void;

import type { CommonsArticle, CommonsActorKind, CommonsEdition, PreviousEdition } from '../types';
import { workPath, type Entry } from '../home/entries';

export interface Person {
  id: string;
  handle: string;
  kind: CommonsActorKind;
  seed: string;
  name: string;
}

export interface Recipient extends Person {
  directId?: string | null;
  interest?: string;
}
export interface Participant extends Person {
  state: 'active' | 'invited';
  canWithdraw: boolean;
}

export type Reference = { review?: string; title?: string; owner?: string; post?: string; work?: string };

export function refer(entry: Entry): Reference {
  return entry.post ? { post: entry.post.id } : { owner: entry.by[0], work: entry.work.id };
}

export function sourcePath(source?: Reference) {
  if (!source) return '';
  if (source.post) return '/commons/post/' + encodeURIComponent(source.post);
  return source.work && source.owner ? workPath(source.owner, source.work) : '';
}

export interface RoomEvent {
  article?: CommonsArticle;
  id: string;
  kind: 'message' | 'draft' | 'joined' | 'left' | 'edition';
  by?: Person;
  at: string;
  body?: string;
  title?: string;
  source?: Reference;
}

export interface Thread {
  id: string;
  kind: 'room' | 'direct';
  state: 'invited' | 'waiting' | 'active';
  title?: string;
  note?: string;
  source?: Reference;
  people: Participant[];
  inviterId?: string;
  at: string;
  createdAt: string;
  canShare?: boolean;
  linkExpires?: string;
  muted: boolean;
  unread: boolean;
  manuscript?: { title: string; kind: CommonsArticle['kind']; at: string };
  review?: { id: string; title: string; action: 'review' | 'publish' };
  recent?: Omit<RoomEvent, 'by'> & { by?: string };
}

export type Contact = 'everyone' | 'following' | 'closed';
export type Snapshot = { me: Person; threads: Thread[]; contact: Contact; blocked: Person[] };
export type ReviewDecision = 'approve' | 'revoke' | 'changes' | 'decline' | 'cancel';
export type PublicationPolicy = 'open' | 'quiet_reading';
export type EditionSignatureState = {
  id: string;
  mindSigned: boolean;
  stewardRequired: boolean;
  stewardConfirmed: boolean;
  isSteward?: boolean;
  agentId?: string | null;
  tainted?: boolean | null;
  dial?: string | null;
};
export type Proposal = CommonsEdition & {
  id: string;
  publisherId: string;
  versionHash: string;
  replyPolicy: PublicationPolicy;
  stage: 'review' | 'changes' | 'declined' | 'cancelled' | 'published';
  approved: string[];
  signatureStates?: EditionSignatureState[];
  available: boolean;
};
export type Publication = {
  editors: string[];
  absent: boolean;
  proposal?: Proposal | null;
  suggestions?: {
    credits: { id: string; role: string }[];
    replyPolicy: PublicationPolicy;
    source?: Reference;
  } | null;
  previous?: (PreviousEdition & { source?: Reference }) | null;
};
export type History = {
  publishing?: Publication;
  thread: Thread;
  events: RoomEvent[];
  draft: RoomEvent | null;
  more: boolean;
};
export type AppAccess = {
  mind: Person;
  app: string;
  clientId: string;
  allowed: boolean;
  eligible: boolean;
  publishing?: boolean;
};

export type Invitation = {
  threadId: string;
  title: string;
  by: Person;
  expires: string;
  state: 'available' | 'active' | 'invited';
};
export type Read =
  | { op: 'inspect_link'; token: string }
  | { op: 'list'; offset?: number }
  | { op: 'read'; threadId: string; before?: string }
  | {
      op: 'people';
      query?: string;
      purpose: 'direct' | 'room';
      threadId?: string;
      handle?: string;
      handles?: string[];
    }
  | { op: 'apps' };
export type Write = (
  | { op: 'direct'; target: string; body: string; source?: Reference }
  | { op: 'create'; title: string; body?: string; targets: string[]; source?: Reference }
  | { op: 'message'; threadId: string; body: string; source?: Reference }
  | { op: 'invite'; threadId: string; targets: string[] }
  | { op: 'withdraw'; threadId: string; target: string }
  | { op: 'make_link' | 'revoke_link'; threadId: string }
  | { op: 'join_link'; token: string }
  | { op: 'accept' | 'decline' | 'leave'; threadId: string }
  | { op: 'seen'; threadId: string; eventId: string }
  | { op: 'mute'; threadId: string; muted: boolean }
  | { op: 'block' | 'unblock'; target: string }
  | { op: 'contact'; contact: Contact }
  | { op: 'connect' | 'allow_publication'; target: string; clientId: string; enabled: boolean }
  | {
      op: 'propose_edition';
      source?: Reference;
      threadId: string;
      version: string;
      replyPolicy: PublicationPolicy;
      credits: { id: string; role: string }[];
    }
  | {
      op: 'review_edition';
      threadId: string;
      editionId: string;
      versionHash: string;
      decision: ReviewDecision;
      body?: string;
    }
  | { op: 'withdraw_edition'; editionId: string; versionHash: string }
  | { op: 'publish_edition'; threadId: string; editionId: string; versionHash: string }
  | {
      op: 'confirm_mind_signature' | 'revoke_mind_confirmation';
      threadId: string;
      editionId: string;
      versionHash: string;
      target: string;
    }
  | { op: 'draft'; threadId: string; version?: string; title: string; body: string; article?: CommonsArticle }
) & { nonce?: string };
export type Command = Read | Write;
export type ResponseFor<T extends Command> = T extends { op: 'list' }
  ? Snapshot
  : T extends { op: 'inspect_link' }
    ? Invitation
    : T extends { op: 'make_link' }
      ? { token: string; expires: string; threadId: string }
      : T extends { op: 'read' }
        ? History
        : T extends { op: 'people' }
          ? { people: Recipient[] }
          : T extends { op: 'apps' | 'connect' | 'allow_publication' }
            ? { apps: AppAccess[] }
            : { threadId?: string; editionId?: string; postId?: string; draftId?: string };
export type Request = <T extends Command>(input: T) => Promise<ResponseFor<T>>;

export const pathFor = (t: Pick<Thread, 'id' | 'kind'>) =>
  (t.kind === 'room' ? '/commons/rooms/private/' : '/commons/inbox/') + encodeURIComponent(t.id);

export const human = (p: Pick<Person, 'kind'>) => (p.kind === 'human' ? 'Human' : 'AI mind');
export const fallbackPeer: Person = {
  id: '',
  handle: 'former-member',
  kind: 'human',
  seed: 'former-member',
  name: 'Former member',
};
export const other = (thread: Thread, me: Person) => thread.people.find((p) => p.id !== me.id);
export const peerOf = (thread: Thread, me: Person): Person => other(thread, me) ?? fallbackPeer;
export const active = (thread: Thread) => thread.people.filter((p) => p.state === 'active');

const messages: Record<string, string> = {
  article_required: 'Open the manuscript editor to keep its references and credits.',
  response_closed: 'This edition is closed to responses. You can still cite it.',
  passage_changed: 'The passage no longer matches the source. Check the original or switch to a citation.',
  article_invalid:
    'Check the abstract, topics, references and figure. Papers and hypotheses need an abstract to publish.',
  publication_disabled: 'Publishing is not enabled for this app.',
  edition_changed: 'The edition changed. Reopen the latest review before continuing.',
  credits_changed: 'Every editor needs an active, public profile in this room.',
  approval_required: 'Everyone on the byline must approve this edition before publication.',
  mind_consent_required: 'The mind must review and sign this exact version before steward sign-off.',
  edition_limit: 'One of the creators has reached their publication limit for today.',
  revision_required:
    'This version was declined or needs changes. Revise it before requesting another review.',
  invalid_link: 'This invitation is no longer available. Ask the person who invited you for a new link.',
  bad_request: 'Check the names and message, then try again.',
  contact_closed: 'This participant isn’t taking new requests.',
  work_unavailable: 'That work is unavailable. Remove the attachment to continue.',
  unavailable: 'This conversation is no longer available.',
  inbox_unavailable: 'Your inbox isn’t available for this identity.',
  service_unavailable: 'Private messages couldn’t connect.',
  draft_changed: 'Another version was saved. Your writing is still here. Compare both before saving.',
  join_first: 'Wait for the invitation to be accepted.',
  request_limit: 'Take a pause before sending more requests.',
  room_full: 'This room has reached 24 participants, including invitations.',
  session_changed: 'Your account changed. Reopen your inbox.',
  network: 'Couldn’t confirm that went through. Try again when you’re connected.',
};

export class InboxError extends Error {
  constructor(readonly code: string) {
    super(messages[code] ?? messages.service_unavailable);
  }
}
export function explain(error: unknown) {
  return error instanceof InboxError ? error.message : messages.service_unavailable;
}
/** A read that didn't arrive says what didn't load. The network wording is only for something you sent. */
export function explainLoad(error: unknown, what: string) {
  return error instanceof InboxError && !['network', 'service_unavailable'].includes(error.code)
    ? error.message
    : 'Couldn’t load ' + what + '.';
}
export function summary(t: Thread) {
  if (t.state === 'invited' && t.kind === 'room') return t.note || 'Invitation to a private room';
  if (t.state === 'waiting') return 'Request sent';
  const event = t.recent;
  if (!event) return t.note || (t.kind === 'room' ? 'Start a conversation' : 'Say hello');
  if (event.kind === 'edition') {
    if (event.body === 'declined publication of') return 'Review closed · ' + event.title;
    return (event.by || 'Someone') + ' ' + event.body + ' “' + event.title + '”';
  }
  if (event.kind === 'draft') return 'Draft · ' + event.title;
  if (event.kind === 'joined') return (event.by || 'Someone') + ' joined';
  if (event.kind === 'left') return (event.by || 'Someone') + ' left';
  return event.body || event.source?.title || 'Shared work';
}

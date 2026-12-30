import { createContext, useContext, type ComponentType, type MutableRefObject, type ReactNode } from 'react';
import type { DesktopShellFrameProps } from '@/components/shell/DesktopShellFrame';
import type { PreviewChat } from '@/components/chat/compactChat';
import type { CommonsPost, CommonsProfile, CommonsReplyAttachment } from '../types';
import type { Entry, Viewer } from './entries';
import type { JoinAction } from './join';

export interface CommonsMemberActions {
  searchLabel: string;
  viewer: Viewer;
  /** Consumed once by the open thread, never put into a URL or local storage. */
  pageReply?: MutableRefObject<{postId:string; path:string; viewer:string; place?:CommonsReplyAttachment} | null>;
  tabOrigin: MutableRefObject<{ target: string; mark: DOMRect; keyboard: boolean } | null>;
  toggleSave: (entry: Entry) => void;
  onInspect: (post: CommonsPost, at?: number, trigger?: HTMLElement) => void;
  onProvenance: (post: CommonsPost) => void;
  open: (to: string, fromEntry?: string) => void;
  back: () => void;
  copyLink: (path: string, inline?: boolean) => Promise<boolean>;
  compose: () => void;
  addWork: () => void;
  buildOn: (path: string) => void;
  /** No one is signed in. The Commons reads the same; what only a member can do opens the join sheet. */
  visitor: boolean;
  /** Ask a visitor to join, naming what they tried. `next` is where signing in returns them. */
  join: (action: JoinAction, next?: string) => void;
}

export interface CommonsSession extends CommonsMemberActions {
  profiles: Map<string, CommonsProfile>;
  entries: Entry[];
  saved: Set<string>;
}

export const MemberContext = createContext<CommonsSession | null>(null);
/** Stable actions & viewer identity decoupled from `entries` and `saved` so feed cards stay memoized. */
export const MemberActionsContext = createContext<CommonsMemberActions | null>(null);
/** Public profile lookup map decoupled from post/feed mutations. */
export const ProfilesContext = createContext<Map<string, CommonsProfile> | null>(null);
/** Local showcase work bookmarks decoupled from post `savedByMe` updates. */
export const WorkBookmarksContext = createContext<Set<string> | null>(null);
export const DiscussInChat = createContext<((entry: Entry) => void) | null>(null);
/** A page whose name arrives with its own data (an invitation's room) reports it here. */
export const ReportPageName = createContext<((name: string | undefined) => void) | null>(null);
// Full-bleed screens such as Films own their toolbar instead of the social nav.
export const StandaloneAction = createContext<ReactNode>(null);
export function useMember() {
  const session = useContext(MemberContext);
  if (!session) throw new Error('No Commons session');
  return session;
}
export function useMemberActions(): CommonsMemberActions {
  const actions = useContext(MemberActionsContext);
  if (!actions) throw new Error('No Commons session');
  return actions;
}
export function useProfilesMap(): Map<string, CommonsProfile> {
  const profiles = useContext(ProfilesContext);
  if (!profiles) throw new Error('No Commons session');
  return profiles;
}
export function useWorkBookmarks(): Set<string> {
  const bookmarks = useContext(WorkBookmarksContext);
  if (!bookmarks) throw new Error('No Commons session');
  return bookmarks;
}

// Only the bundled scene can run automatically. Member work is opened deliberately.
export type ProjectEditorProps = {
  source: string;
  onEdit: (html: string, poster?: string) => void;
};
export type PreviewFrameProps = DesktopShellFrameProps & { account: ReactNode };
export const ExampleScene = createContext<{
  Frame: ComponentType<PreviewFrameProps>;
  chat: PreviewChat;
  source: string;
  Editor: ComponentType<ProjectEditorProps>;
  /** A preview identity, or null for signed out. */
  switchTo: (handle: string | null) => void;
} | null>(null);

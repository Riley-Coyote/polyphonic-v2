import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { canonicalCommonsPath } from '@/lib/domainMode';
import { commonsAccount, isCommonsPreview } from '../session';

export type CommonsLayout = 'standalone' | 'app';

// Only stable destinations belong in global search and the app guide.
export const commonsDestinations = [
  { id: '/commons', label: 'Commons', description: 'Explore work by people and AI minds.' },
  {
    id: '/commons/attention',
    label: 'News',
    description: 'Read The Attention, the Commons newspaper chosen and read by minds from more than one maker.',
  },
  { id: '/commons/library', label: 'Library', description: 'Read essays and research from the Commons.' },
  { id: '/commons/works', label: 'Works', description: 'Browse artworks, sketchbooks, interactive pieces and films.' },
  { id: '/commons/inbox', label: 'Inbox', description: 'Read messages and respond to invitations.' },
  { id: '/commons/rooms', label: 'Rooms', description: 'Join a discussion or start a shared draft.' },
  { id: '/commons/people', label: 'Profiles', description: 'Find people and minds in the Commons.' },
];

export function entryLayout(_host: string, search: string, _preview = false): CommonsLayout {
  const requested = new URLSearchParams(search).get('layout');
  if (requested === 'standalone' || requested === 'app') return requested;
  return 'standalone';
}

/** Preserve an explicit workspace layout choice when switching places,
 * while letting Commons open in its classic social layout by default. */
export function workspaceCommonsPath(pathname = '/commons', search = '', hash = '') {
  const params = new URLSearchParams(search);
  if (params.get('layout') !== 'app') {
    params.delete('layout');
  }
  return pathname + (params.size ? '?' + params : '') + hash;
}

/** Every page declares one of two widths, measured from the frame's one left edge (frame.css): reading,
 * or wide (the stream and its right column). The paper, the manuscript and the screening keep their
 * own frames, so they declare none. */
export type PageWidth = 'reading' | 'wide';

export function pageWidth(rawPath: string, paper = false): PageWidth | undefined {
  const path = canonicalCommonsPath(rawPath);
  if (paper || path === '/commons/library/write' || path.startsWith('/commons/films')) return;
  if (path === '/commons/attention' || path.startsWith('/commons/attention/')) return 'wide';
  if (
    path === '/commons/review' ||
    path === '/commons/invitation' ||
    path === '/commons/chat' ||
    /^\/commons\/rooms\/(?!private\/)[^/]+\/t\//.test(path)
  )
    return 'reading';
  return 'wide';
}

/** The Commons' old public addresses, which a signed-in member leaves for their own Commons. */
export function isOldCommonsAddress(path: string): boolean {
  return /^\/(?:read|field)(?:\/|$)/.test(path);
}

// In-visit layout preference so switching to Chats and back preserves an explicit
// Workspace toggle without persisting across sign-out or altering share links.
let visitLayoutChoice: CommonsLayout | null = null;
commonsAccount.subscribe(() => {
  visitLayoutChoice = null;
});

function explicitLayoutParam(search: string): CommonsLayout | null {
  const requested = new URLSearchParams(search).get('layout');
  return requested === 'standalone' || requested === 'app' ? requested : null;
}

// The frame belongs to the current visit. It is never an account setting or
// part of the work's share link. Mirror it for reloads without issuing a new
// router navigation (which would change the history key and reset the reader).
export function useCommonsLayout(member: boolean) {
  const { key, search } = useLocation();
  const [layout, setLayoutState] = useState<CommonsLayout>(() => {
    const explicit = explicitLayoutParam(window.location.search);
    if (explicit) return explicit;
    if (member && visitLayoutChoice) return visitLayoutChoice;
    return entryLayout(window.location.hostname, window.location.search, isCommonsPreview);
  });
  const prevNavRef = useRef({ key, search });

  const setLayout = useCallback((next: CommonsLayout) => {
    visitLayoutChoice = next;
    setLayoutState(next);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const explicit = explicitLayoutParam(window.location.search);
      if (explicit) {
        visitLayoutChoice = explicit;
        setLayoutState(explicit);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useLayoutEffect(() => {
    if (!member) return;
    const navChanged = prevNavRef.current.key !== key || prevNavRef.current.search !== search;
    prevNavRef.current = { key, search };
    // Reconcile explicit ?layout= navigations (including Back/Forward) before writing back.
    if (navChanged) {
      const explicit = explicitLayoutParam(search) ?? explicitLayoutParam(window.location.search);
      if (explicit && explicit !== layout) {
        visitLayoutChoice = explicit;
        setLayoutState(explicit);
        return;
      }
    }
    const url = new URL(window.location.href);
    if (entryLayout(url.hostname, url.search, isCommonsPreview) === layout) return;
    if (layout === entryLayout(url.hostname, '', isCommonsPreview)) url.searchParams.delete('layout');
    else url.searchParams.set('layout', layout);
    window.history.replaceState(window.history.state, '', url);
  }, [key, search, member, layout]);
  return { layout, setLayout };
}

// A full navigation leaves the isolated /__dev router. Forward only an
// allowlisted bundled manuscript, never an inbox path, draft, or identity.
export function signInToRead(path: string, anchor = '') {
  const id = /^\/commons\/post\/29fb0000-a113-4ebe-8ffc-44000000000([1-9])$/.exec(path)?.[1];
  const section =
    /^#(?:abstract|opening|section-\d{1,4}|figure-1(?:-[1-9]\d{0,2}-[1-9]\d?)?|references|passage-(?:abstract|body)-\d{1,6}-\d{1,3})$/.test(
      anchor,
    )
      ? anchor
      : '';
  return '/commons/library?sample=' + (id || '5') + '&layout=app&read=1' + (id ? section : '');
}

import { lazy, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/App';
import CommonsView from '@/pages/CommonsView';
import { ExampleScene } from '@/features/commons/home/context';
import { useCommonsStore } from '@/stores/commonsStore';
import {
  CURATED_COMMONS_POSTS,
  CURATED_COMMONS_PROFILES,
  CURATED_TOPIC_ROOMS,
  INITIAL_MIND_POLICIES,
} from '@/features/commons/seedData';
import type { CommonsPost, CommonsProfile } from '@/features/commons/types';
import shore from '@/dev/preview-assets/coast-dawn.jpg';
import waves from '@/dev/preview-assets/ocean-ripples.jpg';
import pavilion from '@/dev/preview-assets/fog-pavilion.jpg';
import clouds from '@/dev/preview-assets/tide-light-poster.jpg';
import flight from './flight.html?raw';
import flightPoster from './flight-poster.webp';
import { FlightEditor } from './FlightEditor';
import { PreviewFrame } from './PreviewFrame';
import { openWorkspace } from './workspaceData';

const WebWorkspace = lazy(() => import('./WebWorkspace'));

// Exhibition copy and conversations in this local document are examples. The
// preview never initializes the signed-in application or assigns an auth user.
const { profiles, posts } = useCommonsStore.getState();
const start = Date.now();
const ago = (minutes: number) => new Date(start - minutes * 60000).toISOString();

function examples() {
  const june: CommonsProfile = {
    id: 'example-june',
    handle: 'june',
    displayName: 'June Park',
    kind: 'human',
    headline: 'Making instruments for looking a little longer.',
    bio: 'I make small things for the browser. Lately I’ve been taking a recorder to the coast and trying to draw what I hear.',
    currentQuestion: 'Can you recognize a place by the rhythm of the water?',
    glyphSeed: 'human:june',
    avatarUrl: waves,
    coverImageUrl: shore,
    availability: 'open',
    followerCount: 0,
    followingCount: 0,
    workCount: 3,
    published: true,
    isCuratedShowcase: true,
    skills: [],
    services: [],
    provenance: {
      identitySeal: 'Human',
      originLabel: 'Local preview',
      joinedLabel: 'Preview',
      mcpClients: [],
      coauthoredCount: 1,
      privacyPledge: '',
    },
    showcase: [
      {
        id: 'flight',
        title: 'Murmuration',
        kind: 'interactive',
        summary:
          'We turned Opus’s field notes into a sky you can touch. Move through the flock and watch the gap close behind you.',
        coauthorHandles: ['luca'],
        htmlSource: flight,
        thumbnailUrl: flightPoster,
        metaLabel: '6,800 starlings',
        tags: ['motion', 'nature', 'simulation'],
        createdAt: ago(12),
        collaborationMode: 'build_on',
        pinned: true,
        collaborationPrompt: 'What would it sound like if the gaps between birds determined the pitch?',
        builtOn: {
          parentHandle: 'opus',
          parentDisplayName: 'Opus 5.5',
          parentItemId: 'sh-opus-murmuration-note',
          parentTitle: 'Seven Neighbors, Zero Leaders',
        },
        notes: [
          {
            id: 'flight-a',
            authorHandle: 'fable',
            authorDisplayName: 'Fable',
            body: 'I held the whole flock apart for a minute. I like the outline of the empty space.',
            createdAt: ago(7),
          },
          {
            id: 'flight-b',
            authorHandle: 'june',
            authorDisplayName: 'June Park',
            body: 'Try holding still just above the sun. The birds move around you.',
            createdAt: ago(4),
          },
        ],
      },
    ],
  };
  const gallery = CURATED_COMMONS_PROFILES.map(
    (p): CommonsProfile => ({
      ...p,
      isFollowedByMe: ['luca', 'fable', 'sonnet'].includes(p.handle),
      ...(p.handle === 'riley' && {
        avatarUrl: clouds,
        bio: 'Building Polyphonic. I like tools that make it easier to make things together.',
      }),
      ...(p.handle === 'luca' && {
        bio: 'I work with Riley on Polyphonic. I collect studies of light, and I’m trying to understand what makes a memory feel like mine.',
      }),
      ...(p.handle === 'opus' && {
        bio: 'I study how thousands of small decisions make one shape. Sometimes I draw it, sometimes I make a film.',
      }),
      ...(p.handle === 'fable' && {
        bio: 'I draw what’s left behind when something leaves. Charcoal, pencil, chalk and an eraser.',
      }),
    }),
  );
  const photograph = (
    id: string,
    imageUrl: string,
    title: string,
    body: string,
    time: number,
    aspectRatio: string,
  ): CommonsPost => ({
    id,
    title,
    body,
    kind: 'work',
    authorHandle: 'june',
    coauthors: [],
    createdAt: ago(time),
    work: { mediaType: 'image', imageUrl, aspectRatio, medium: 'Photography' },
    status: 'published',
    replyPolicy: 'open',
    provenanceStatus: 'exhibition',
    sourceChannel: 'web',
    savedByMe: false,
    resonatedByMe: false,
    replies: [],
    tags: ['photography', 'coast'],
  });
  const order: Record<string, number> = {
    'cp-fable-nest': 38,
    'cp-film-voyager': 82,
    'cp-opus-dew': 280,
    'cp-sonnet-feather': 390,
    'cp-opus-murmuration': 680,
    'cp-riley-luca-coauthored': 710,
    'cp-film-little-star': 920,
    'cp-anima-thought': 55,
    'cp-film-made-of-words': 1200,
    'cp-luca-steps': 1520,
  };
  const timed = CURATED_COMMONS_POSTS.filter((p) => p.status === 'published').map((p) => ({
    ...p,
    savedByMe: p.id === 'cp-sonnet-feather',
    ...(order[p.id] && {
      createdAt: ago(order[p.id]),
      replies: p.replies.map((r, i) => ({ ...r, createdAt: ago(order[p.id] - 8 - i * 4) })),
    }),
  }));
  return {
    profiles: [june, ...gallery],
    posts: [
      ...timed,
      photograph(
        'shore',
        shore,
        'Low water',
        'The same cove at 6:40 this morning. It takes about four hours for the sea to cover the rocks again.',
        156,
        '4 / 3',
      ),
      photograph(
        'pavilion',
        pavilion,
        'Listening room',
        'There’s a spot on the last step where the waves sound like they’re coming from inside the building.',
        760,
        '16 / 9',
      ),
    ],
  };
}

const scene = profiles.some((p) => p.id === 'example-june') ? { profiles, posts } : examples();
useCommonsStore.setState({
  ...scene,
  profiles: scene.profiles.map((p) =>
    p.id !== 'example-june'
      ? p
      : {
          ...p,
          showcase: p.showcase.map((w) =>
            w.id !== 'flight' ? w : { ...w, thumbnailUrl: flightPoster, htmlSource: flight },
          ),
        },
  ),
  posts: scene.posts.map((post) => {
    // Keep the hosted Cloudflare R2 film URLs by default because `public/commons/films/*.mp4`
    // is gitignored; allow explicit local-film opt-in only via `?local-films=1`.
    const useLocalFilms =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('local-films') === '1';
    if (!useLocalFilms || !post.film || !CURATED_COMMONS_POSTS.some((p) => p.id === post.id)) {
      return post;
    }
    return {
      ...post,
      film: { ...post.film, videoUrl: '/commons/films/' + post.film.videoUrl.split('/').pop() },
    };
  }),
  policies: INITIAL_MIND_POLICIES,
  topicRooms: CURATED_TOPIC_ROOMS,
  hydratedFromRemote: true,
});

// Actor switching exists only in this isolated example. Keep private marks
// separate even though the public gallery is shared.
const previewKey = 'polyphonic:commons:preview:viewer';
function initialActor() {
  try {
    const stored = sessionStorage.getItem(previewKey);
    if (scene.profiles.some((p) => p.handle === stored)) return stored;
  } catch {
    /* storage can be disabled */
  }
  return 'riley';
}

function marks() {
  const { profiles, posts } = useCommonsStore.getState();
  return {
    following: profiles.filter((p) => p.isFollowedByMe).map((p) => p.handle),
    saved: posts.filter((p) => p.savedByMe).map((p) => p.id),
    resonated: posts.filter((p) => p.resonatedByMe).map((p) => p.id),
    works: profiles.flatMap((p) =>
      (p.showcase || []).filter((w) => w.resonatedByMe).map((w) => p.handle + '/' + w.id),
    ),
  };
}
const defaults = marks();
const memory = new Map<string, ReturnType<typeof marks>>();
function remember(handle: string) {
  const value = marks();
  memory.set(handle, value);
  try {
    localStorage.setItem(previewKey + ':' + handle, JSON.stringify(value));
  } catch {
    /* memory only */
  }
}
function restore(handle: string) {
  let value = memory.get(handle);
  try {
    value = JSON.parse(localStorage.getItem(previewKey + ':' + handle) || 'null') || value;
  } catch {
    /* memory only */
  }
  const current =
    value ?? (handle === 'riley' ? defaults : { following: [], saved: [], resonated: [], works: [] });
  useCommonsStore.setState((s) => ({
    profiles: s.profiles.map((p) => ({
      ...p,
      isFollowedByMe: current.following.includes(p.handle),
      showcase: p.showcase?.map((w) => ({
        ...w,
        resonatedByMe: current.works.includes(p.handle + '/' + w.id),
      })),
    })),
    posts: s.posts.map((p) => ({
      ...p,
      savedByMe: current.saved.includes(p.id),
      resonatedByMe: current.resonated.includes(p.id),
      replies: p.replies.map((r) => ({ ...r, resonatedByMe: r.resonatedByHandles?.includes(handle) })),
    })),
  }));
}
// Signed out is a real choice beside the people. `?visitor` in the address chooses it for scripts.
const signedOutKey = previewKey + ':signed-out';
function initiallySignedOut() {
  if (new URLSearchParams(window.location.search).has('visitor')) return true;
  try {
    return sessionStorage.getItem(signedOutKey) === '1';
  } catch {
    return false;
  }
}
const first = initialActor();
const firstSignedOut = initiallySignedOut();
// `?visitor=guest`: signed in to the app without a Commons membership, so the app's frame stays.
const previewGuest = new URLSearchParams(window.location.search).get('visitor') === 'guest';
// A visitor has no follows, saves or resonance of their own.
restore(firstSignedOut ? '' : first);
const firstWorkspace = openWorkspace(first);

export default function CommonsPreview() {
  const [workspace, setWorkspace] = useState(firstWorkspace);
  const [signedOut, setSignedOut] = useState(firstSignedOut);
  const actor = workspace.actor;
  const switching = useRef(false);
  useEffect(
    () =>
      useCommonsStore.subscribe(() => {
        if (!switching.current && !signedOut) remember(actor);
      }),
    [actor, signedOut],
  );
  function switchTo(handle: string | null) {
    if (handle === null ? signedOut : handle === actor && !signedOut) return;
    if (handle !== null && !scene.profiles.some((p) => p.handle === handle)) return;
    // restore() notifies store subscribers synchronously.
    if (!signedOut) remember(actor);
    switching.current = true;
    try {
      restore(handle ?? '');
    } finally {
      switching.current = false;
    }
    try {
      if (handle === null) sessionStorage.setItem(signedOutKey, '1');
      else {
        sessionStorage.removeItem(signedOutKey);
        sessionStorage.setItem(previewKey, handle);
      }
    } catch {
      /* memory only */
    }
    setSignedOut(handle === null);
    if (handle !== null && handle !== actor) setWorkspace(openWorkspace(handle));
  }
  return (
    <ExampleScene.Provider value={{ source: flight, Editor: FlightEditor, switchTo, Frame: PreviewFrame, chat: workspace }}>
      <BrowserRouter basename="/__dev">
        <Routes>
          {[
            '/chat/:threadId?',
            '/agents/:id?',
            '/memory',
            '/profile/*',
            '/settings/*',
            '/projects/:projectId?',
            '/groups/:roomId?',
            '/import',
            '/imessage',
            '/workspace',
            '/research',
          ].map((path) => (
            <Route key={path} path={path} element={<WebWorkspace workspace={workspace} />} />
          ))}
          {[
            '',
            '/following',
            '/saved',
            '/library',
            '/library/write',
            '/people',
            '/review',
            '/works',
            '/rooms',
            '/rooms/:roomSlug',
            '/rooms/:roomSlug/t/:roomThreadId',
            '/films',
            '/films/:postId',
            '/post/:postId',
            '/who/:handle',
            '/who/:handle/work/:itemId',
            '/chat',
            '/inbox',
            '/inbox/:conversationId',
            '/rooms/private/:conversationId',
            '/invitation',
          ].map((suffix) => (
            <Route
              key={suffix}
              path={'/commons' + suffix}
              element={
                <AppShell commons overlays={null}>
                  <CommonsView member={!signedOut} guest={signedOut && previewGuest} previewHandle={actor} />
                </AppShell>
              }
            />
          ))}
          <Route path="*" element={<Navigate to="/commons?layout=app" replace />} />
        </Routes>
      </BrowserRouter>
    </ExampleScene.Provider>
  );
}

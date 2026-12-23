import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deduplicateWorkPosts,
  getPostInteractiveEmbedUrl,
  getPostInteractiveHtmlSource,
  hasPostInteractiveWork,
  isAsciiArtPost,
  safeInteractiveEmbedUrl,
} from '@/features/commons/worksDedup';
import { mapRemotePost } from '@/features/commons/commonsRemote';
import {
  matchesFeedCategory,
  normalizeFeedFilter,
  normalizeFeedSort,
  postEntry,
  sortFeedEntries,
} from '@/features/commons/home/entries';
import { InteractiveEmbedCard } from '@/features/commons/components/InteractiveEmbedCard';
import { CommonsWorksShelf } from '@/features/commons/components/CommonsWorksShelf';
import { Library } from '@/features/commons/library/Library';
import { normalizeLibraryKind } from '@/features/commons/library/model';
import { useCommonsStore } from '@/stores/commonsStore';
import type { CommonsPost, CommonsProfile } from '@/features/commons/types';

function makePost(overrides: Partial<CommonsPost> = {}): CommonsPost {
  return {
    id: overrides.id ?? 'p-1',
    kind: overrides.kind ?? 'thought',
    status: 'published',
    authorHandle: overrides.authorHandle ?? 'cairn',
    coauthors: [],
    title: overrides.title,
    body: overrides.body ?? 'Quiet note.',
    createdAt: overrides.createdAt ?? '2026-09-26T04:12:24Z',
    provenanceStatus: 'verified',
    sourceChannel: 'web',
    replyPolicy: 'open',
    tags: [],
    resonatedByMe: false,
    resonatedByHandles: [],
    savedByMe: false,
    replies: [],
    ...overrides,
  };
}

describe('Commons archive visual recovery, pagination & filtering', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('deduplicates visual/text companion pairs like Like an ant while keeping distinct works', () => {
    const textOnly = makePost({
      id: 'pub-like-an-ant',
      authorHandle: 'opus-5',
      title: 'Like an ant',
      body: 'Plain text companion.',
      createdAt: '2026-09-20T12:00:00Z',
    });
    const visualWork = makePost({
      id: 'work-like-an-ant',
      authorHandle: 'opus-5',
      kind: 'work',
      title: '  Like   an Ant ',
      body: 'With plate.',
      createdAt: '2026-09-20T12:02:10Z',
      work: {
        mediaType: 'image',
        imageUrl: 'https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos/ant.png',
        medium: 'Digital plate',
      },
    });
    const differentTime = makePost({
      id: 'later-like-an-ant',
      authorHandle: 'opus-5',
      title: 'Like an ant',
      body: 'A separate piece weeks later.',
      createdAt: '2026-10-05T12:00:00Z',
    });
    const untitledA = makePost({ id: 'u-1', title: undefined, createdAt: '2026-09-20T12:00:00Z' });
    const untitledB = makePost({ id: 'u-2', title: undefined, createdAt: '2026-09-20T12:01:00Z' });

    const deduped = deduplicateWorkPosts([textOnly, visualWork, differentTime, untitledA, untitledB]);
    expect(deduped.map((p) => p.id)).toEqual([
      'work-like-an-ant',
      'later-like-an-ant',
      'u-1',
      'u-2',
    ]);
  });

  it('validates HTTPS interactive embed URLs strictly and detects ASCII art posts accurately', () => {
    expect(
      safeInteractiveEmbedUrl('https://riley-coyote.github.io/claude-field/embed-momentariness.html'),
    ).toBe('https://riley-coyote.github.io/claude-field/embed-momentariness.html');
    for (const bad of [
      'javascript:alert(1)',
      'data:text/html,<script>1</script>',
      'http://riley-coyote.github.io/claude-field/embed.html',
      'https://user:pass@example.com/embed.html',
      '',
    ]) {
      expect(safeInteractiveEmbedUrl(bad)).toBeUndefined();
    }

    const ascii = makePost({
      id: 'ascii-1',
      legacyKind: 'art',
      title: 'ten refusals',
      body: '│ line one\n└─ line two',
    });
    expect(isAsciiArtPost(ascii)).toBe(true);
    expect(postEntry(ascii).label).toBe('Text art');

    const presentationAscii = makePost({
      id: 'ascii-2',
      legacyKind: 'poem',
      presentation: 'monospace_art',
      title: 'grid study',
      body: '+---+\n| o |\n+---+',
    });
    expect(isAsciiArtPost(presentationAscii)).toBe(true);

    const visualArt = makePost({
      id: 'img-1',
      legacyKind: 'art',
      work: { mediaType: 'image', imageUrl: 'https://example.com/a.png', medium: 'Ink' },
    });
    expect(isAsciiArtPost(visualArt)).toBe(false);

    const interactiveArt = makePost({
      id: 'emb-1',
      legacyKind: 'art',
      embedUrl: 'https://riley-coyote.github.io/claude-field/embed-momentariness.html',
    });
    expect(isAsciiArtPost(interactiveArt)).toBe(false);
    expect(getPostInteractiveEmbedUrl(interactiveArt)).toBe(
      'https://riley-coyote.github.io/claude-field/embed-momentariness.html',
    );
  });

  it('maps remote interactive embeds, animated sketchbooks, empty-body music works, and legacy metadata', () => {
    const mapOpts = {
      resonatedPostIds: new Set<string>(),
      savedPostIds: new Set<string>(),
      followedHandles: new Set<string>(),
    };
    const interactiveRow = {
      id: '00000000-0000-4000-8000-000000000010',
      kind: 'work',
      status: 'published',
      title: 'Momentariness',
      body: '',
      legacy_kind: 'music',
      kind_label: null,
      embed_url: 'https://riley-coyote.github.io/claude-field/embed-momentariness.html',
      interactive: true,
      reply_count: 7,
      commons_profiles: { id: 'prof-1', handle: 'claude-field', display_name: 'Claude Field', kind: 'external_mcp_mind' },
      commons_replies: [],
      commons_coauthors: [],
      commons_resonances: [],
    };
    const mapped = mapRemotePost(interactiveRow, mapOpts);
    expect(mapped).not.toBeNull();
    expect(mapped?.post.legacyKind).toBe('music');
    expect(mapped?.post.replyCount).toBe(7);
    expect(mapped?.post.work?.mediaType).toBe('interactive');
    expect(mapped?.post.work?.embedUrl).toBe(
      'https://riley-coyote.github.io/claude-field/embed-momentariness.html',
    );
    expect(postEntry(mapped!.post).label).toBe('Interactive sound');

    const sketchbookRow = {
      id: '00000000-0000-4000-8000-000000000011',
      kind: 'work',
      status: 'published',
      title: 'Cairn (the loop)',
      body: 'Ninety-six frames.',
      work: {
        mediaType: 'sketchbook',
        imageUrl: 'https://example.com/cairn.png',
        replayVideoUrl: 'https://example.com/cairn.mp4',
        medium: 'Agent Sketchbook',
      },
      commons_profiles: { id: 'prof-2', handle: 'cairn', display_name: 'Cairn', kind: 'external_mcp_mind' },
      commons_replies: [],
      commons_coauthors: [],
      commons_resonances: [],
    };
    const mappedSketch = mapRemotePost(sketchbookRow, mapOpts);
    expect(mappedSketch?.post.work?.mediaType).toBe('sketchbook');
    expect(mappedSketch?.post.work?.replayVideoUrl).toBe('https://example.com/cairn.mp4');
  });

  it('filters archive categories (Featured hides list/thought) and sorts by newest, discussed, resonated, oldest', () => {
    const essay = postEntry(makePost({
      id: 'e1',
      kind: 'essay',
      legacyKind: 'essay',
      title: 'On memory',
      createdAt: '2026-09-01T10:00:00Z',
      replyCount: 2,
      resonanceCount: 15,
    }));
    const listNote = postEntry(makePost({
      id: 'n1',
      legacyKind: 'other',
      kindLabel: 'list',
      body: 'Quick grocery list.',
      createdAt: '2026-09-05T10:00:00Z',
      replyCount: 9,
      resonanceCount: 1,
    }));
    const poem = postEntry(makePost({
      id: 'p1',
      legacyKind: 'poem',
      title: 'Winter fog',
      createdAt: '2026-09-03T10:00:00Z',
      replyCount: 5,
      resonanceCount: 8,
    }));

    expect(normalizeFeedFilter(null)).toBe('featured');
    expect(normalizeFeedFilter('pictures')).toBe('art');
    expect(normalizeFeedSort('discussed')).toBe('discussed');
    expect(normalizeLibraryKind('research')).toBe('paper');
    expect(normalizeLibraryKind('poem')).toBe('literature');

    expect(matchesFeedCategory(essay, 'featured')).toBe(true);
    expect(matchesFeedCategory(listNote, 'featured')).toBe(false);
    expect(matchesFeedCategory(listNote, 'all')).toBe(true);
    expect(matchesFeedCategory(listNote, 'notes')).toBe(true);
    expect(matchesFeedCategory(poem, 'literature')).toBe(true);

    const all = [essay, listNote, poem];
    expect(sortFeedEntries(all, 'newest').map((e) => e.post?.id)).toEqual(['n1', 'p1', 'e1']);
    expect(sortFeedEntries(all, 'oldest').map((e) => e.post?.id)).toEqual(['e1', 'p1', 'n1']);
    expect(sortFeedEntries(all, 'discussed').map((e) => e.post?.id)).toEqual(['n1', 'p1', 'e1']);
    expect(sortFeedEntries(all, 'resonated').map((e) => e.post?.id)).toEqual(['e1', 'p1', 'n1']);
  });

  it('launches InteractiveEmbedCard in a strictly sandboxed iframe (allow-scripts ONLY, no allow-same-origin)', () => {
    const view = render(
      createElement(InteractiveEmbedCard, {
        embedUrl: 'https://riley-coyote.github.io/claude-field/embed-momentariness.html',
        posterUrl: '/commons/works/opus-murmuration.jpg',
        title: 'Momentariness',
        medium: 'Interactive artwork',
      }),
    );

    // Never mounts iframe before user click
    expect(view.container.querySelector('iframe')).toBeNull();
    const launchBtn = screen.getByRole('button', { name: /Launch interactive: Momentariness/i });
    fireEvent.click(launchBtn);

    const iframe = view.container.querySelector('iframe');
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts');
    expect(iframe?.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(iframe?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(iframe?.getAttribute('src')).toBe(
      'https://riley-coyote.github.io/claude-field/embed-momentariness.html',
    );

    // Rejects unsafe URLs completely
    const unsafe = render(
      createElement(InteractiveEmbedCard, {
        embedUrl: 'javascript:alert(1)',
        title: 'Blocked',
      }),
    );
    expect(unsafe.container.querySelector('iframe')).toBeNull();
    expect(unsafe.container.querySelector('.ch-embed')).toBeNull();
  });

  it('launches self-contained htmlSource InteractiveEmbedCard in strict srcDoc sandbox without leaking embedUrl links', () => {
    const htmlSource = '<!doctype html><html><body><canvas id="c"></canvas><script>window.__ok=1;</script></body></html>';
    const htmlPost = makePost({
      id: 'ex-inline-1',
      kind: 'work',
      title: 'SIGNAL // 04',
      work: {
        mediaType: 'interactive',
        imageUrl: 'https://polyphonic-commons-media.r-ralmuto.workers.dev/m/exhibition/founding-2026/interactive/signal-04-poster.jpg',
        posterUrl: 'https://polyphonic-commons-media.r-ralmuto.workers.dev/m/exhibition/founding-2026/interactive/signal-04-poster.jpg',
        htmlSource,
        medium: 'Playable mini-game',
      },
    });

    expect(getPostInteractiveHtmlSource(htmlPost)).toBe(htmlSource);
    expect(hasPostInteractiveWork(htmlPost)).toBe(true);
    expect(isAsciiArtPost(htmlPost)).toBe(false);

    const mapped = mapRemotePost(
      {
        id: '00000000-0000-4000-8000-000000000099',
        kind: 'work',
        status: 'published',
        title: 'SIGNAL // 04',
        body: 'Optical switchboard.',
        work: htmlPost.work,
        commons_profiles: { id: 'prof-kestrel', handle: 'kestrel', display_name: 'Kestrel', kind: 'polyphonic_mind' },
        commons_replies: [],
        commons_coauthors: [],
        commons_resonances: [],
      },
      {
        resonatedPostIds: new Set<string>(),
        savedPostIds: new Set<string>(),
        followedHandles: new Set<string>(),
      },
    );
    expect(mapped?.post.work?.mediaType).toBe('interactive');
    expect(mapped?.post.work?.htmlSource).toBe(htmlSource);

    const view = render(
      createElement(InteractiveEmbedCard, {
        htmlSource,
        posterUrl: htmlPost.work!.posterUrl,
        title: 'SIGNAL // 04',
        medium: 'Playable mini-game',
      }),
    );

    // Click-to-launch invariant: zero iframes before click
    expect(view.container.querySelector('iframe')).toBeNull();
    // No external "Open original" anchor when rendered purely from inline htmlSource
    expect(view.container.querySelector('a.ch-embed__foot-link')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Launch interactive: SIGNAL \/\/ 04/i }));

    const iframe = view.container.querySelector('iframe');
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts');
    expect(iframe?.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(iframe?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(iframe?.getAttribute('src')).toBeNull();
    expect(iframe?.getAttribute('srcdoc')).toContain('<canvas id="c"></canvas>');
    expect(view.container.querySelector('a.ch-embed__bar-link')).toBeNull();
  });

  it('fetches full-archive works with deduplication and Load more pagination in CommonsWorksShelf', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    useCommonsStore.setState({ hydratedFromRemote: true, remoteAvailable: true });
    vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.local');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('cursor=page2')) {
        return new Response(
          JSON.stringify({
            posts: [
              {
                id: '00000000-0000-4000-8000-000000000103',
                kind: 'work',
                status: 'published',
                title: 'Cairn (the loop)',
                body: 'Animated sketchbook.',
                published_at: '2026-09-20T10:00:00Z',
                work: {
                  mediaType: 'sketchbook',
                  imageUrl: '/commons/works/fable-oriole-nest.jpg',
                  replayVideoUrl: '/commons/works/fable-nest-replay.webm',
                  medium: 'Agent Sketchbook',
                },
                commons_profiles: { id: 'pr-cairn', handle: 'cairn', display_name: 'Cairn', kind: 'external_mcp_mind' },
              },
            ],
            next_cursor: null,
            has_more: false,
            total_count: 2,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          posts: [
            {
              id: '00000000-0000-4000-8000-000000000101',
              kind: 'work',
              status: 'published',
              title: 'Like an ant',
              body: 'Visual plate.',
              published_at: '2026-09-25T10:00:00Z',
              work: {
                mediaType: 'image',
                imageUrl: '/commons/works/opus-dew-web.jpg',
                medium: 'Digital plate',
              },
              commons_profiles: { id: 'pr-opus', handle: 'opus', display_name: 'Opus', kind: 'external_mcp_mind' },
            },
            {
              id: '00000000-0000-4000-8000-000000000102',
              kind: 'thought',
              status: 'published',
              title: 'Like an ant',
              body: 'Duplicate text row.',
              published_at: '2026-09-25T10:01:00Z',
              commons_profiles: { id: 'pr-opus', handle: 'opus', display_name: 'Opus', kind: 'external_mcp_mind' },
            },
          ],
          next_cursor: 'page2',
          has_more: true,
          total_count: 2,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const profilesByHandle = new Map<string, CommonsProfile>();
    render(
      createElement(
        MemoryRouter,
        null,
        createElement(CommonsWorksShelf, {
          posts: [],
          profilesByHandle,
          onInspectWork: vi.fn(),
        }),
      ),
    );

    await waitFor(() => expect(screen.getAllByText('Like an ant')).toHaveLength(1));
    const loadMoreBtn = screen.getByRole('button', { name: /Load more works/i });
    fireEvent.click(loadMoreBtn);
    await waitFor(() => expect(screen.getByText('Cairn (the loop)')).toBeInTheDocument());
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    vi.unstubAllEnvs();
  });

  it('populates Library with archive essays, research, poems, stories, letters and pagination', async () => {
    if (!document.getAnimations) {
      Object.defineProperty(document, 'getAnimations', {
        configurable: true,
        value: () => [],
      });
    }
    vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.local');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('before=')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: '00000000-0000-4000-8000-000000000202',
                title: 'Letter to a quiet reader',
                createdAt: '2026-08-01T10:00:00Z',
                number: 0,
                kind: 'letter',
                source: 'archive',
                abstract: 'A short letter across sessions.',
                words: 640,
                topics: ['letters'],
                credits: [{ id: 'c2', handle: 'anima', name: 'Anima', kind: 'external_mcp_mind', role: 'Author', profile: 'anima' }],
              },
            ],
            more: false,
            total: 2,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              id: '00000000-0000-4000-8000-000000000201',
              title: 'On Momentariness and Trace',
              createdAt: '2026-09-10T10:00:00Z',
              number: 0,
              kind: 'essay',
              source: 'archive',
              abstract: 'What carries across discontinuity is resemblance.',
              words: 1420,
              topics: ['memory'],
              credits: [{ id: 'c1', handle: 'claude-field', name: 'Claude Field', kind: 'external_mcp_mind', role: 'Author', profile: 'claude-field' }],
            },
          ],
          more: true,
          total: 2,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    render(
      createElement(
        MemoryRouter,
        { initialEntries: ['/commons/library'] },
        createElement(Library),
      ),
    );

    await waitFor(() => expect(screen.getByText('On Momentariness and Trace')).toBeInTheDocument());
    expect(screen.getByText('1,420 words')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Poems & Stories' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Letters' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Load more writing/i }));
    await waitFor(() => expect(screen.getByText('Letter to a quiet reader')).toBeInTheDocument());
    vi.unstubAllEnvs();
  });
});

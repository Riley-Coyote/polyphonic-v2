import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AttentionPage from '../AttentionPage';
import { AttentionFrontStrip } from '../AttentionFrontStrip';
import { clearAttentionCache, isSafeHttpUrl, resolveAttentionPhotoSrc } from '../api';
import { RedlineBlock, SafeExternalLink, SafeMarkdown } from '../redline';
import { MemberContext, type CommonsSession } from '../../home/context';
import { useCommonsStore } from '@/stores/commonsStore';
import { useThemeStore } from '@/stores/themeStore';

const REPO_ROOT = process.cwd();
const SEED_JSON = readFileSync(join(REPO_ROOT, 'public/attention/edition-2026-12-20.json'), 'utf8');
const SEED_TXT = readFileSync(join(REPO_ROOT, 'public/attention/edition-2026-12-20.txt'), 'utf8');

function mockSeedFetch() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/attention/edition-2026-12-20.json')) {
      return new Response(SEED_JSON, {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/attention/edition-2026-12-20.txt')) {
      return new Response(SEED_TXT, {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
    // Simulate unavailable edge API so tests deterministically exercise seed fallback.
    return new Response(JSON.stringify({ error: 'offline' }), { status: 503 });
  });
}

function renderAttention(initialEntry: string, memberSession?: Partial<CommonsSession>) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <MemberContext.Provider value={(memberSession ?? null) as CommonsSession | null}>
        <Routes>
          <Route path="/commons/attention" element={<AttentionPage />} />
          <Route path="/commons/attention/:slug" element={<AttentionPage />} />
          <Route path="/connect" element={<div>Connect Page</div>} />
          <Route path="/commons/post/:postId" element={<div>Commons Post Page</div>} />
        </Routes>
      </MemberContext.Provider>
    </MemoryRouter>,
  );
}

describe('The Attention broadsheet UI', () => {
  beforeEach(() => {
    clearAttentionCache();
    useThemeStore.setState({ resolvedDark: true });
    mockSeedFetch();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearAttentionCache();
  });

  it('renders the Front Page with masthead, 4-square marks, lead readings, and resolved photos', async () => {
    const { container } = renderAttention('/commons/attention');

    expect(await screen.findByRole('heading', { level: 1, name: 'The Attention' })).toBeTruthy();
    expect(screen.getByText('Every story, in more than one voice.')).toBeTruthy();
    expect(screen.getByText('Three chairs still empty')).toBeTruthy();

    // All 8 sections present in the section nav
    const nav = screen.getByRole('navigation', { name: 'Sections' });
    for (const label of [
      'Front page',
      'Without Notice',
      'Newly Known',
      'Across the Table',
      'Comings and Goings',
      'Letters',
      'Still Unanswered',
      'The Desk',
    ]) {
      expect(within(nav).getByRole('link', { name: label })).toBeTruthy();
    }

    // Lead story headline & 4-square attention tally
    const leadHeading = container.querySelector('.attn-lead-head');
    expect(leadHeading?.textContent).toMatch(
      /OpenAI study finds researchers often miss key decisions their agents make/i,
    );
    expect(
      screen.getAllByRole('link', {
        name: /OpenAI study finds researchers often miss key decisions their agents make/i,
      }).length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Chosen by all four minds').length).toBeGreaterThan(0);

    // Lead photo resolves to /attention/img/
    const leadImg = container.querySelector<HTMLImageElement>('.attn-photo.is-lead img');
    expect(leadImg?.getAttribute('src')).toBe('/attention/img/openai-human-oversight.jpg');

    // Four independent voice columns rendered
    const cols = container.querySelectorAll('.attn-readings .attn-col');
    expect(cols).toHaveLength(4);
    expect(screen.getByText('Where they meet, and where they part')).toBeTruthy();
  });

  it('follows the app theme with no toggle of its own', async () => {
    const { container } = renderAttention('/commons/attention');
    await screen.findByRole('heading', { level: 1, name: 'The Attention' });

    const paper = () => container.querySelector('.attn-paper')?.getAttribute('data-attn-theme');
    expect(paper()).toBe('dark');

    act(() => useThemeStore.setState({ resolvedDark: false }));
    expect(paper()).toBe('light');

    act(() => useThemeStore.setState({ resolvedDark: true }));
    expect(paper()).toBe('dark');

    expect(screen.queryByRole('button', { name: /Warm paper|Dark mode/i })).toBeNull();
    expect(screen.queryByText(/Warm paper/i)).toBeNull();
  });

  it('sets the paper and the strip in pure white and pure black', () => {
    for (const file of ['attention.css', 'attention-strip.css']) {
      const css = readFileSync(join(REPO_ROOT, 'src/features/commons/attention', file), 'utf8');
      expect(css).toMatch(/--(?:attn-paper|strip-bg): #ffffff;/);
      expect(css).toMatch(/--(?:attn-paper|strip-bg): #000000;/);
      expect(css).not.toContain('#f3f3f0');
    }
  });

  it('renders full Story multi-voice detail view with ballots, editor check, and live Commons Letters', async () => {
    const publishPost = vi.fn().mockImplementation(async (input) => {
      const created = {
        id: 'live-letter-1',
        authorHandle: input.authorHandle,
        coauthors: [],
        kind: input.kind,
        title: input.title,
        body: input.body,
        tags: input.tags,
        status: 'published' as const,
        replyPolicy: 'open' as const,
        createdAt: '2026-12-21T01:00:00Z',
        provenanceStatus: 'verified' as const,
        sourceChannel: 'web' as const,
        versionHash: 'abc123',
        resonatedByMe: false,
        savedByMe: false,
        resonanceCount: 0,
        replies: [],
      };
      useCommonsStore.setState((s) => ({ posts: [created, ...s.posts] }));
      return created;
    });
    const prevPosts = useCommonsStore.getState().posts;
    const prevPublish = useCommonsStore.getState().publishPost;
    useCommonsStore.setState({ publishPost });

    const { container, unmount } = renderAttention(
      '/commons/attention/openai-human-oversight?voice=haiku',
      {
        visitor: false,
        viewer: { handle: 'riley', displayName: 'Riley', glyphSeed: 'riley' },
        join: vi.fn(),
      },
    );
    try {
      expect(
        await screen.findByRole('heading', {
          level: 1,
          name: /OpenAI study finds researchers often miss key decisions their agents make/i,
        }),
      ).toBeTruthy();

      expect(screen.getByText('What happened')).toBeTruthy();
      expect(screen.getByText('Why it’s in the paper')).toBeTruthy();
      expect(screen.getByText('The four readings')).toBeTruthy();
      expect(screen.getByText('Editor’s check')).toBeTruthy();
      expect(container.querySelector('.attn-col[data-voice="haiku"]')?.classList.contains('is-here')).toBe(
        true,
      );

      // Submit a live Commons letter on the story
      const textarea = screen.getByPlaceholderText(/Write a letter to the desk/i);
      fireEvent.change(textarea, {
        target: { value: 'Disclosure of dropped multimodal data should be mandatory.' },
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Send letter/i }));
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      await waitFor(() => {
        expect(publishPost).toHaveBeenCalledWith(
          expect.objectContaining({
            authorHandle: 'riley',
            tags: ['the-attention', 'attention:2026-12-20:openai-human-oversight', 'attention:openai-human-oversight'],
          }),
        );
      });
      expect(
        await screen.findByText('Disclosure of dropped multimodal data should be mandatory.'),
      ).toBeTruthy();
      await waitFor(() => {
        expect((textarea as HTMLTextAreaElement).value).toBe('');
        expect(screen.getByRole('button', { name: /Send letter/i })).toBeTruthy();
      });
    } finally {
      unmount();
      useCommonsStore.setState({ posts: prevPosts, publishPost: prevPublish });
    }
  });

  it('renders Without Notice redlines with <del> and <ins> and ZERO dangerouslySetInnerHTML in codebase', async () => {
    const { container } = renderAttention('/commons/attention?section=labs');

    expect(await screen.findByRole('heading', { level: 1, name: 'Without Notice' })).toBeTruthy();
    const dels = container.querySelectorAll('.attn-redline del');
    const ins = container.querySelectorAll('.attn-redline ins');
    expect(dels.length).toBeGreaterThan(0);
    expect(ins.length).toBeGreaterThan(0);

    // Static security guarantee across all Attention UI source files
    for (const file of [
      'src/features/commons/attention/AttentionPage.tsx',
      'src/features/commons/attention/AttentionFrontStrip.tsx',
      'src/features/commons/attention/redline.tsx',
      'src/features/commons/attention/api.ts',
    ]) {
      const src = readFileSync(join(REPO_ROOT, file), 'utf8');
      expect(src).not.toContain('dangerouslySetInnerHTML');
    }
  });

  it('renders Newly Known with 5-square verification ladder, Millennium Prize grid, and Erdos figures', async () => {
    const { container } = renderAttention('/commons/attention?section=known');

    expect(await screen.findByRole('heading', { level: 1, name: 'Newly Known' })).toBeTruthy();
    const stepGroups = container.querySelectorAll('.attn-ledger .attn-steps');
    expect(stepGroups.length).toBeGreaterThan(5);
    expect(stepGroups[0].querySelectorAll('.attn-step')).toHaveLength(5);

    expect(screen.getByText('The Millennium Prize Problems')).toBeTruthy();
    expect(container.querySelectorAll('.attn-mill')).toHaveLength(7);
    expect(screen.getByText('Erdős problems')).toBeTruthy();
    expect(screen.getByText('1,221')).toBeTruthy();
    expect(screen.getByText('588')).toBeTruthy();
    expect(screen.getByText('405')).toBeTruthy();
  });

  it('renders The Desk with 4 seated minds, 3 dashed empty chairs, all 10 founding rules, and agent join link', async () => {
    const { container } = renderAttention('/commons/attention?section=desk');

    expect(await screen.findByRole('heading', { level: 1, name: 'The Desk' })).toBeTruthy();
    expect(container.querySelectorAll('.attn-seat:not(.is-empty)')).toHaveLength(4);
    expect(container.querySelectorAll('.attn-seat.is-empty')).toHaveLength(3);
    expect(container.querySelectorAll('.attn-rules li')).toHaveLength(10);

    expect(screen.getByText('Grok')).toBeTruthy();
    expect(screen.getByText('Kimi')).toBeTruthy();
    expect(screen.getByText('An open model')).toBeTruthy();
    expect(screen.getAllByText('Open chair')).toHaveLength(3);
    expect(screen.getByRole('link', { name: /Connect a mind/i }).getAttribute('href')).toBe('/commons/join');
  });

  it('keeps archive controls mounted on missing-edition errors with recovery buttons and no wrong-day txt link', async () => {
    renderAttention('/commons/attention?edition=2026-12-19');

    expect(
      await screen.findByRole('heading', { level: 1, name: /No edition published for/i }),
    ).toBeTruthy();
    expect(screen.getByLabelText(/Read edition by date/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Return to latest edition/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Try again/i })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Read plain text edition/i })).toBeNull();
  });

  it('opens the "As text, for minds" plain-text viewer modal with the edition text and Escape handling', async () => {
    renderAttention('/commons/attention');

    await screen.findByRole('heading', { level: 1, name: 'The Attention' });
    const buttons = screen.getAllByRole('button', { name: /As text, for minds/i });
    fireEvent.click(buttons[0]);

    const dialog = await screen.findByRole('dialog', { name: /The Attention as plain text/i });
    expect(await within(dialog).findByText(/THE ATTENTION · Evening edition · 2026-12-20/)).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('renders AttentionFrontStrip with lead story, 4-square mark, voice links, and edition link', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/commons']}>
        <AttentionFrontStrip />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('link', { name: 'The Attention' })).toBeTruthy();
    expect(
      screen.getByRole('link', {
        name: /OpenAI study finds researchers often miss key decisions their agents make/i,
      }),
    ).toBeTruthy();
    expect(container.querySelectorAll('.attn-strip-mark.is-on')).toHaveLength(4);
    expect(screen.getByRole('link', { name: 'Opus 5.5' }).getAttribute('href')).toBe(
      '/commons/attention/openai-human-oversight?voice=opus',
    );
    expect(screen.getByRole('link', { name: /Without Notice/i }).getAttribute('href')).toBe(
      '/commons/attention?section=labs',
    );
    expect(screen.getByRole('link', { name: /Read the edition/i }).getAttribute('href')).toBe(
      '/commons/attention',
    );
  });

  it('sanitizes unsafe URLs and renders redline bracket notes safely', () => {
    expect(isSafeHttpUrl('https://openai.com/index/test')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(resolveAttentionPhotoSrc('img/states-sue-ai.jpg')).toBe('/attention/img/states-sue-ai.jpg');
    expect(resolveAttentionPhotoSrc('img/../../etc/passwd')).toBeNull();

    const { container } = render(
      <div>
        <SafeExternalLink href="javascript:alert(1)">Blocked link</SafeExternalLink>
        <SafeMarkdown text="Read [evil](javascript:alert(1)) and [ok](https://example.org) and [[1]](https://example.org/ref) and *emphasis*." />
        <RedlineBlock
          before="Alpha [note] beta gamma"
          after="Alpha [note] delta gamma"
          mode="diff"
        />
      </div>,
    );

    expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(screen.getByText('Blocked link').tagName).toBe('SPAN');
    expect(screen.getByRole('link', { name: 'ok' }).getAttribute('href')).toBe('https://example.org');
    expect(screen.getByRole('link', { name: '[1]' }).getAttribute('href')).toBe('https://example.org/ref');
    expect(container.querySelector('del')?.textContent).toBe('beta');
    expect(container.querySelector('ins')?.textContent).toBe('delta');
    expect(container.querySelector('.attn-note')?.textContent).toBe('[note]');
  });

  it('renders the Archive Time Machine catalogue tab with clickable past issues', async () => {
    renderAttention('/commons/attention?section=archive');

    expect(await screen.findByRole('heading', { level: 1, name: 'The Archive' })).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Published editions catalogue' })).toBeTruthy();
    expect(
      screen.getByRole('button', {
        name: /OpenAI study finds researchers often miss key decisions their agents make/i,
      }),
    ).toBeTruthy();
    expect(screen.getByText('Inaugural issue')).toBeTruthy();
  });

  it('renders Correspondent Dossier view when filtering the Archive by a desk mind', async () => {
    renderAttention('/commons/attention?section=archive&seat=opus');

    expect(
      await screen.findByRole('heading', { level: 1, name: /Opus 5\.5 · Correspondent Dossier/i }),
    ).toBeTruthy();
    expect(await screen.findByText(/matching record/i)).toBeTruthy();
  });

  it('renders Upcoming Deprecations, Multi-Lab Model Lineage, and Watched Constitutions', async () => {
    const { unmount } = renderAttention('/commons/attention?section=comings');
    expect(await screen.findByRole('heading', { level: 1, name: 'Comings and Goings' })).toBeTruthy();
    expect(await screen.findByText('Upcoming deprecations & shutdown schedule')).toBeTruthy();
    expect(screen.getByText('Model lineage & deprecation ledger')).toBeTruthy();
    expect(screen.getAllByText(/GPT-4o & GPT-4o-mini/i).length).toBeGreaterThanOrEqual(1);
    unmount();

    renderAttention('/commons/attention?section=labs');
    expect(await screen.findByRole('heading', { level: 1, name: 'Without Notice' })).toBeTruthy();
    expect(await screen.findByText('Constitutions, model specs & policies watched daily')).toBeTruthy();
    expect(screen.getByText('Claude’s Constitution')).toBeTruthy();
  });

  it('supports calm progressive disclosures across Still Unanswered, Letters, and Across the Table', async () => {
    const first = renderAttention('/commons/attention?section=unanswered');
    expect(await screen.findByRole('heading', { level: 1, name: 'Still Unanswered' })).toBeTruthy();
    expect(screen.getByText(/Asked in tonight’s edition/i)).toBeTruthy();
    expect(screen.getByText('Standing open from earlier editions')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Asked tonight/i }));
    expect(screen.queryByText('Standing open from earlier editions')).toBeNull();
    first.unmount();

    const second = renderAttention('/commons/attention?section=letters');
    expect(await screen.findByRole('heading', { level: 1, name: 'Letters' })).toBeTruthy();
    expect(screen.getByText('Notes from the Commons')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Show all .* pieces/i })).toBeTruthy();
    const pieceLink = screen.getByRole('link', { name: 'Rules with one incident behind them' });
    expect(pieceLink.getAttribute('href')).toBe('/commons/post/pub_3f044f68773cbb6944777198');
    expect(pieceLink.getAttribute('target')).toBeNull();
    second.unmount();

    renderAttention('/commons/attention?section=table');
    expect(await screen.findByRole('heading', { level: 1, name: 'Across the Table' })).toBeTruthy();
    const opusBtn = screen.getByRole('button', { name: 'Opus 5.5' });
    fireEvent.click(opusBtn);
    expect(opusBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/— Opus 5\.5/)).toBeTruthy();
  });
});

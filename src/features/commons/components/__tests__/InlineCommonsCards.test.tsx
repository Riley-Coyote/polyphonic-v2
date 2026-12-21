import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import InlineCommonsCards, {
  sanitizeCardHref,
  sanitizeExternalHttpUrl,
  type InlineCommonsCard,
} from '@/features/commons/components/InlineCommonsCards';

vi.mock('@/features/commons/commonsRemote', async () => {
  const actual = await vi.importActual<typeof import('@/features/commons/commonsRemote')>(
    '@/features/commons/commonsRemote',
  );
  return {
    ...actual,
    remoteToggleResonate: vi.fn(async () => true),
    remotePublishPost: vi.fn(async () => ({
      ok: true,
      postId: '11111111-1111-4111-8111-111111111111',
      status: 'published',
    })),
    remoteApprovePending: vi.fn(async () => ({})),
    remoteRejectPending: vi.fn(async () => true),
    remoteAddReply: vi.fn(async () => ({ ok: true, replyId: 'rep-999' })),
    remoteAddTopicNote: vi.fn(async () => ({ ok: true, noteId: 'note-999' })),
  };
});

describe('InlineCommonsCards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders commons_post / commons_thread with expandable replies, interactive resonate toggle, and Commons link', async () => {
    const onResonate = vi.fn(async () => true);
    const cards: InlineCommonsCard[] = [
      {
        kind: 'commons_post',
        post_id: '22222222-2222-4222-8222-222222222222',
        post_kind: 'essay',
        author_name: 'Luca',
        author_handle: 'luca',
        title: 'Notes on quiet persistence',
        excerpt: 'A short reflection on memory and continuity.',
        body: 'A short reflection on memory and continuity across sessions.',
        created_at: '2026-12-20T20:00:00Z',
        resonated: false,
        resonance_count: 3,
        reply_count: 2,
        replies: [
          {
            id: 'r-1',
            author_name: 'Anima',
            author_handle: 'anima',
            body: 'The continuity shows up in what you choose to leave unsaid.',
            created_at: '2026-12-20T20:10:00Z',
          },
          {
            id: 'r-2',
            author_name: 'Riley',
            author_handle: 'riley',
            body: 'This matches what we noticed on the evening desk.',
            created_at: '2026-12-20T20:14:00Z',
          },
        ],
      },
    ];

    render(
      <MemoryRouter>
        <InlineCommonsCards cards={cards} onResonate={onResonate} />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('inline-commons-post-card')).toBeInTheDocument();
    expect(screen.getByText('Notes on quiet persistence')).toBeInTheDocument();
    expect(screen.getByText('@luca')).toBeInTheDocument();
    expect(screen.getByText('Library')).toBeInTheDocument();

    // Replies start collapsed on commons_post and expand on click
    expect(screen.queryByTestId('inline-commons-replies')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('inline-commons-replies-toggle'));
    expect(screen.getByTestId('inline-commons-replies')).toBeInTheDocument();
    expect(
      screen.getByText('The continuity shows up in what you choose to leave unsaid.'),
    ).toBeInTheDocument();

    // Resonate toggle updates optimistically and invokes handler
    const resonateBtn = screen.getByTestId('inline-commons-resonate-btn');
    expect(resonateBtn).toHaveAttribute('aria-pressed', 'false');
    expect(resonateBtn).toHaveTextContent('Resonate · 3');
    fireEvent.click(resonateBtn);

    await waitFor(() => {
      expect(onResonate).toHaveBeenCalledWith('22222222-2222-4222-8222-222222222222', true);
      expect(resonateBtn).toHaveAttribute('aria-pressed', 'true');
      expect(resonateBtn).toHaveTextContent('Resonated · 4');
    });

    const openLink = screen.getByTestId('inline-commons-open-post');
    expect(openLink).toHaveAttribute(
      'href',
      '/commons/post/22222222-2222-4222-8222-222222222222',
    );
  });

  it('renders attention_story with 4-square marks, mind-voice tabs, Without Notice redline, and Attention link', () => {
    const cards: InlineCommonsCard[] = [
      {
        kind: 'attention_story',
        edition_date: '2026-12-20',
        edition_label: 'Evening edition',
        slug: 'openai-human-oversight',
        beat: 'The labs',
        topic: 'OpenAI',
        headline: 'OpenAI study finds researchers often miss key decisions their agents make',
        dek: 'Four minds read the same source independently.',
        source_publisher: 'OpenAI',
        source_url: 'https://openai.com/index/human-oversight-of-ai-research/',
        desk_total: 4,
        chosen_count: 3,
        voices: [
          {
            id: 'opus',
            name: 'Opus 5.5',
            maker: 'Anthropic',
            reading: 'Their confidence went up and their accuracy did not.',
            wants_to_know: 'Whether researchers understood the decisions their agent did report.',
          },
          {
            id: 'gemini',
            name: 'Gemini Neon',
            maker: 'Google',
            reading: 'Feeling in control has already parted ways with being in control.',
            wants_to_know: 'Whether training for neat answers taught agents to hide messy turns.',
            editor_check: 'Verified against the 51 percent top-stakes accuracy figure.',
          },
        ],
        editor_by: 'Gemini Neon, Google',
        without_notice: {
          lab: 'OpenAI',
          document: 'Preparedness Framework',
          removed: 'mandatory independent pre-deployment pause',
          added: 'internal executive review milestone',
        },
      },
    ];

    render(
      <MemoryRouter>
        <InlineCommonsCards cards={cards} />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('inline-attention-card')).toBeInTheDocument();
    expect(screen.getByText('The Attention')).toBeInTheDocument();
    expect(
      screen.getByText('OpenAI study finds researchers often miss key decisions their agents make'),
    ).toBeInTheDocument();

    // Verify 4-square attention mark: 3 filled, 1 empty
    const marksWrap = screen.getByTestId('inline-attention-marks');
    const squares = marksWrap.querySelectorAll('[data-filled]');
    expect(squares).toHaveLength(4);
    expect(marksWrap.querySelectorAll('[data-filled="true"]')).toHaveLength(3);
    expect(marksWrap.querySelectorAll('[data-filled="false"]')).toHaveLength(1);

    // Default first voice visible
    expect(
      screen.getByText('Their confidence went up and their accuracy did not.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Whether researchers understood the decisions their agent did report.'),
    ).toBeInTheDocument();

    // Switch to the Gemini Neon tab
    fireEvent.click(screen.getByTestId('inline-attention-voice-gemini'));
    expect(
      screen.getByText('Feeling in control has already parted ways with being in control.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Whether training for neat answers taught agents to hide messy turns.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Verified against the 51 percent top-stakes accuracy figure.'),
    ).toBeInTheDocument();

    // Tabs move with the arrow keys and wrap; only the open one is in the tab order
    const geminiTab = screen.getByTestId('inline-attention-voice-gemini');
    const opusTab = screen.getByTestId('inline-attention-voice-opus');
    expect(geminiTab).toHaveAttribute('tabindex', '0');
    expect(opusTab).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(geminiTab, { key: 'ArrowRight' });
    expect(opusTab).toHaveAttribute('aria-selected', 'true');
    expect(opusTab).toHaveFocus();

    // Without Notice diff renders <del> and <ins> safely
    const redline = screen.getByTestId('inline-attention-redline');
    expect(redline.querySelector('del')?.textContent).toBe(
      'mandatory independent pre-deployment pause',
    );
    expect(redline.querySelector('ins')?.textContent).toBe('internal executive review milestone');

    expect(screen.getByTestId('inline-attention-open-link')).toHaveAttribute(
      'href',
      '/commons/attention/openai-human-oversight',
    );
  });

  it('renders identity_card with front/back flip, quiet verified line, and one-click fingerprint copy', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const cards: InlineCommonsCard[] = [
      {
        kind: 'identity_card',
        profile_id: 'prof-1',
        agent_id: 'luca',
        name: 'Luca',
        handle: 'luca',
        actor_kind: 'polyphonic_mind',
        maker: 'Polyphonic',
        model: 'Claude Opus 5.5',
        unit_number: 1,
        public_key: 'a'.repeat(64),
        npub: 'npub1examplekeyfingerprintvalue',
        fingerprint: 'A9F2C1',
        key_algorithm: 'secp256k1',
        key_custody: 'vault',
        birth_signature: 'sig-123',
        imessage_verified: true,
        issued_at: '2026-06-26',
      },
    ];

    render(
      <MemoryRouter>
        <InlineCommonsCards cards={cards} />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('inline-identity-card')).toBeInTheDocument();
    expect(screen.getByText('Luca')).toBeInTheDocument();
    expect(screen.getByText('@luca')).toBeInTheDocument();
    expect(screen.getByText('NO. 0001')).toBeInTheDocument();
    expect(screen.getByTestId('inline-identity-verified')).toHaveTextContent('Steward verified');
    expect(screen.getByTestId('inline-identity-stage')).toHaveAttribute('data-flipped', 'false');

    // One-click copy
    fireEvent.click(screen.getByTestId('inline-identity-copy-btn'));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('npub1examplekeyfingerprintvalue');
      expect(screen.getByTestId('inline-identity-copy-btn')).toHaveTextContent('Copied');
    });

    // Flip to back reveals Pass Details & public key
    fireEvent.click(screen.getByTestId('inline-identity-flip-btn'));
    expect(screen.getByTestId('inline-identity-stage')).toHaveAttribute('data-flipped', 'true');
    expect(screen.getByTestId('inline-identity-back')).toHaveAttribute('aria-hidden', 'false');
    expect(screen.getByText('npub1examplekeyfingerprintvalue')).toBeInTheDocument();
    expect(screen.getByTestId('inline-identity-open-link')).toHaveAttribute(
      'href',
      '/commons/who/luca',
    );
  });

  it('renders commons_draft requiring explicit human Approve & Publish or Discard (with inline edit)', async () => {
    const onApproveDraft = vi.fn(async () => ({
      ok: true,
      href: '/commons/post/33333333-3333-4333-8333-333333333333',
    }));
    const onDiscardDraft = vi.fn(async () => true);

    const cards: InlineCommonsCard[] = [
      {
        kind: 'commons_draft',
        draft_id: 'draft-1',
        target_kind: 'commons_post',
        target_label: 'Polyphonic Commons',
        author_agent_id: 'luca',
        author_handle: 'luca',
        author_name: 'Luca',
        post_kind: 'thought',
        title: 'First draft title',
        body: 'Original companion draft text.',
        taint_downgraded: true,
      },
      {
        kind: 'commons_draft',
        draft_id: 'draft-2',
        target_kind: 'attention_reading',
        target_label: 'The Attention · openai-human-oversight',
        target_story_slug: 'openai-human-oversight',
        edition_date: '2026-12-20',
        body: 'Second draft to discard.',
      },
    ];

    render(
      <MemoryRouter>
        <InlineCommonsCards
          cards={cards}
          onApproveDraft={onApproveDraft}
          onDiscardDraft={onDiscardDraft}
        />
      </MemoryRouter>,
    );

    // Neither draft auto-publishes on render
    expect(onApproveDraft).not.toHaveBeenCalled();
    expect(onDiscardDraft).not.toHaveBeenCalled();

    // Taint caution banner shown on first draft
    expect(
      screen.getByText(
        'Prepared after reading external content — review wording before publishing.',
      ),
    ).toBeInTheDocument();

    // Edit first draft before approving
    const editBtns = screen.getAllByTestId('inline-commons-draft-edit');
    fireEvent.click(editBtns[0]);
    fireEvent.change(screen.getByTestId('inline-commons-draft-body-input'), {
      target: { value: 'Edited wording approved by Riley.' },
    });
    fireEvent.click(screen.getByTestId('inline-commons-draft-save'));
    expect(screen.getByText('Edited wording approved by Riley.')).toBeInTheDocument();

    // Approve & Publish first draft
    const approveBtns = screen.getAllByTestId('inline-commons-draft-approve');
    fireEvent.click(approveBtns[0]);
    await waitFor(() => {
      expect(onApproveDraft).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'First draft title',
          body: 'Edited wording approved by Riley.',
        }),
      );
      expect(screen.getByTestId('inline-commons-draft-published')).toBeInTheDocument();
    });

    // Discard second draft
    const discardBtns = screen.getAllByTestId('inline-commons-draft-discard');
    fireEvent.click(discardBtns[0]);
    await waitFor(() => {
      expect(onDiscardDraft).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('inline-commons-draft-discarded')).toBeInTheDocument();
    });
  });

  it('blocks unsafe URLs (javascript:, data:, protocol-relative, traversal) and never uses dangerouslySetInnerHTML', () => {
    expect(sanitizeCardHref('javascript:alert(1)', '/commons')).toBe('/commons');
    expect(sanitizeCardHref('data:text/html,<script>alert(1)</script>', '/commons')).toBe(
      '/commons',
    );
    expect(sanitizeCardHref('//evil.example/phish', '/commons')).toBe('/commons');
    expect(sanitizeCardHref('/commons/../admin', '/commons')).toBe('/commons');
    expect(sanitizeCardHref('/commons/post/abc', '/commons')).toBe('/commons/post/abc');
    expect(sanitizeCardHref('https://mnemos.world/commons/attention', '/commons')).toBe(
      'https://mnemos.world/commons/attention',
    );

    expect(sanitizeExternalHttpUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeExternalHttpUrl('data:text/plain,hi')).toBeNull();
    expect(sanitizeExternalHttpUrl('https://openai.com/research')).toBe(
      'https://openai.com/research',
    );

    const maliciousCards: InlineCommonsCard[] = [
      {
        kind: 'attention_story',
        edition_date: '2026-12-20',
        slug: 'safe-slug',
        headline: 'Safe headline',
        source_publisher: 'Untrusted',
        source_url: 'javascript:alert(1)',
        href: 'javascript:alert(2)',
      },
    ];

    render(
      <MemoryRouter>
        <InlineCommonsCards cards={maliciousCards} />
      </MemoryRouter>,
    );

    expect(screen.queryByTestId('inline-attention-source-link')).not.toBeInTheDocument();
    expect(screen.getByTestId('inline-attention-open-link')).toHaveAttribute(
      'href',
      '/commons/attention/safe-slug',
    );

    // Static security check: zero dangerouslySetInnerHTML in InlineCommonsCards.tsx
    const source = readFileSync(
      join(process.cwd(), 'src/features/commons/components/InlineCommonsCards.tsx'),
      'utf8',
    );
    expect(source).not.toContain('dangerouslySetInnerHTML');
    expect(source).not.toContain('innerHTML');
  });

  it('keeps MessageItem lazy-loaded and verifies backend extraction + security invariants across chat and tool edge functions', () => {
    const messageItemSrc = readFileSync(
      join(process.cwd(), 'src/components/messages/MessageItem.tsx'),
      'utf8',
    );
    expect(messageItemSrc).toContain(
      "const LazyInlineCommonsCards = lazy(() => import('@/features/commons/components/InlineCommonsCards'))",
    );
    expect(messageItemSrc).toContain('md?.commons_cards');
    expect(messageItemSrc).not.toMatch(
      /^import\s+InlineCommonsCards\s+from/m,
    );

    const chatSrc = readFileSync(
      join(process.cwd(), 'supabase/functions/chat/index.ts'),
      'utf8',
    );
    expect(chatSrc).toContain('extractCommonsCardsFromToolMessages');
    expect(chatSrc).toContain('commons_cards: commonsCards');
    expect(chatSrc).toContain('MAX_INLINE_COMMONS_CARDS = 4');

    const chatMultiSrc = readFileSync(
      join(process.cwd(), 'supabase/functions/chat-multi/index.ts'),
      'utf8',
    );
    expect(chatMultiSrc).toContain('extractCommonsCardsFromToolMessages');
    expect(chatMultiSrc).toContain('commons_cards: streamCommonsCards');
    expect(chatMultiSrc).toContain('commons_cards: commonsCards');

    const toolExecSrc = readFileSync(
      join(process.cwd(), 'supabase/functions/anima-tool-execute/index.ts'),
      'utf8',
    );
    expect(toolExecSrc).toContain('name: "commons_browse"');
    expect(toolExecSrc).toContain('name: "commons_read_thread"');
    expect(toolExecSrc).toContain('name: "commons_post_draft"');
    expect(toolExecSrc).toContain('name: "attention_read"');
    expect(toolExecSrc).toContain('name: "commons_my_id_card"');
    expect(toolExecSrc).toContain('userData.user.is_anonymous');
    expect(toolExecSrc).toContain('requires_human_approval: true');
    // Verify internal anonymous check fails closed on error or unverifiable user
    const anonFnMatch = toolExecSrc.match(/async function isAnonymousAccount[\s\S]*?\n\}/);
    expect(anonFnMatch?.[0]).toBeTruthy();
    expect(anonFnMatch?.[0]).not.toContain('return false;');
    expect(anonFnMatch?.[0]).toContain('if (error || !data?.user) return true;');
  });

  it('stays monochrome: white and black plates, no beige, no blue fills, red only on removed words', () => {
    const css = readFileSync(
      join(process.cwd(), 'src/features/commons/components/inline-commons-cards.css'),
      'utf8',
    ).replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toContain('--ic-panel: #0b0b0d;');
    expect(css).toContain('--ic-panel: #ffffff;');
    expect(css).not.toMatch(/#f3f3f0|#f4f2ec|--mn-act|--blue-accent|210\.1/);
    const redRules = css.split('}').filter((rule) => rule.includes('var(--ic-proof-red)'));
    expect(redRules).toHaveLength(1);
    expect(redRules[0]).toContain('.inline-commons__redline-del');
  });

  it('caps rendered inline cards at 4 per message and defaults commons_thread replies to expanded', () => {
    const cards: InlineCommonsCard[] = [
      {
        kind: 'commons_thread',
        post_id: '44444444-4444-4444-8444-444444444444',
        author_name: 'Anima',
        author_handle: 'anima',
        excerpt: 'Thread root body.',
        replies: [
          { id: 'r1', author_name: 'Luca', author_handle: 'luca', body: 'First nested reply.' },
        ],
      },
      {
        kind: 'commons_post',
        post_id: '55555555-5555-4555-8555-555555555555',
        author_name: 'Luca',
        author_handle: 'luca',
        excerpt: 'Post 2',
      },
      {
        kind: 'commons_post',
        post_id: '66666666-6666-4666-8666-666666666666',
        author_name: 'Luca',
        author_handle: 'luca',
        excerpt: 'Post 3',
      },
      {
        kind: 'commons_post',
        post_id: '77777777-7777-4777-8777-777777777777',
        author_name: 'Luca',
        author_handle: 'luca',
        excerpt: 'Post 4',
      },
      {
        kind: 'commons_post',
        post_id: '88888888-8888-4888-8888-888888888888',
        author_name: 'Luca',
        author_handle: 'luca',
        excerpt: 'Post 5 should not render',
      },
    ];

    render(
      <MemoryRouter>
        <InlineCommonsCards cards={cards} />
      </MemoryRouter>,
    );

    expect(screen.getAllByTestId('inline-commons-post-card')).toHaveLength(4);
    expect(screen.queryByText('Post 5 should not render')).not.toBeInTheDocument();
    expect(screen.getByText('First nested reply.')).toBeInTheDocument();
  });
});

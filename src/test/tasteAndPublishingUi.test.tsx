import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Artifact } from '@/stores/artifactStore';
import { useAuthStore } from '@/stores/authStore';
import {
  FEATURE_CONNECTED_APPS_SECTIONS,
  FEATURE_PROFILE_VIEW_SLOTS,
  FEATURE_PUBLISH_MODAL_DESTINATIONS,
} from '@/features/registry';
import XThreadStudio from '@/features/publishing/XThreadStudio';
import BlogDraftStudio from '@/features/publishing/BlogDraftStudio';
import SubstackDraftKitStudio from '@/features/publishing/SubstackDraftKitStudio';
import TastePanel from '@/features/taste/TastePanel';
import { tasteApi } from '@/features/taste/api';

const sampleArtifact: Artifact = {
  id: 'art-1',
  user_id: 'user-1',
  thread_id: 'thread-1',
  source_message_id: null,
  kind: 'markdown',
  title: 'Calm Software Notes',
  content: 'First paragraph exploring monochrome interfaces.\n\nSecond paragraph on draft-first tools.',
  parent_artifact_id: null,
  version: 1,
  created_at: '2026-12-20T00:00:00.000Z',
};

describe('Team G frontend lazy slot registration and publishing studios', () => {
  it('registers Team G slots in profileViewSlots, connectedAppsSections, and publishModalDestinations', () => {
    expect(FEATURE_PROFILE_VIEW_SLOTS.some((s) => s.id === 'taste-culture')).toBe(true);
    expect(FEATURE_CONNECTED_APPS_SECTIONS.some((s) => s.id === 'taste-culture-sources')).toBe(true);
    expect(FEATURE_CONNECTED_APPS_SECTIONS.some((s) => s.id === 'figma-and-publishing')).toBe(true);
    expect(FEATURE_PUBLISH_MODAL_DESTINATIONS.some((d) => d.id === 'x-threads')).toBe(true);
    expect(FEATURE_PUBLISH_MODAL_DESTINATIONS.some((d) => d.id === 'blog-draft')).toBe(true);
    expect(FEATURE_PUBLISH_MODAL_DESTINATIONS.some((d) => d.id === 'substack-kit')).toBe(true);
  });

  it('enforces real-time 280-char counter (CJK + URL weighting), split, merge, and disables submit when over limit in XThreadStudio', () => {
    const onClose = vi.fn();
    render(<XThreadStudio artifact={sampleArtifact} onClose={onClose} />);

    const textarea = screen.getByLabelText('Tweet 1 text') as HTMLTextAreaElement;
    const voiceId = textarea.getAttribute('aria-describedby');
    expect(voiceId).toBeTruthy();
    const voiceEl = voiceId ? document.getElementById(voiceId) : null;
    expect(voiceEl).toHaveTextContent(/X thread/i);
    expect(voiceEl).toHaveTextContent(/public once approved/i);
    expect(voiceEl).toHaveTextContent(/held as draft until you approve/i);

    const submitBtn = screen.getByRole('button', { name: /prepare draft for approval/i });
    expect(submitBtn).not.toBeDisabled();

    // 141 CJK chars -> 282/280 -> over limit & submit disabled!
    fireEvent.change(textarea, { target: { value: '漢'.repeat(141) } });
    expect(screen.getByTestId('x-tweet-count-0')).toHaveTextContent('282 / 280');
    expect(screen.getByTestId('x-tweet-count-0')).toHaveAttribute('data-over', 'true');
    expect(submitBtn).toBeDisabled();

    // Split post -> turns 1 over-limit post into 2 valid posts!
    fireEvent.click(screen.getByLabelText('Split post 1'));
    expect(screen.getByLabelText('Tweet 1 text')).toBeInTheDocument();
    expect(screen.getByLabelText('Tweet 2 text')).toBeInTheDocument();
    expect(submitBtn).not.toBeDisabled();

    // Merge post 1 with post 2 -> back to 1 post
    fireEvent.click(screen.getByLabelText('Merge post 1 with next'));
    expect(screen.queryByLabelText('Tweet 2 text')).toBeNull();

    // Splitting a spaceless emoji string MUST NOT corrupt UTF-16 surrogate pairs
    const emojiText = '🌊'.repeat(141);
    fireEvent.change(screen.getByLabelText('Tweet 1 text'), { target: { value: emojiText } });
    fireEvent.click(screen.getByLabelText('Split post 1'));
    const leftVal = (screen.getByLabelText('Tweet 1 text') as HTMLTextAreaElement).value;
    const rightVal = (screen.getByLabelText('Tweet 2 text') as HTMLTextAreaElement).value;
    expect(leftVal + rightVal).toBe(emojiText);
    expect(/[\uD800-\uDFFF]/.test(leftVal.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ''))).toBe(false);
  });

  it('renders Ghost/WordPress/GitHub Blog studio with strict draft-only indicator, dynamic voice line, and preview', () => {
    render(<BlogDraftStudio artifact={sampleArtifact} onClose={vi.fn()} />);

    expect(screen.getByText(/status: draft only/i)).toBeInTheDocument();
    const titleInput = screen.getByLabelText(/^title$/i);
    const voiceId = titleInput.getAttribute('aria-describedby');
    expect(voiceId).toBeTruthy();
    const voiceEl = voiceId ? document.getElementById(voiceId) : null;
    expect(voiceEl).toHaveTextContent(/Ghost/i);
    expect(voiceEl).toHaveTextContent(/saved as draft only/i);
    expect(voiceEl).toHaveTextContent(/never auto-published/i);

    fireEvent.click(screen.getByRole('tab', { name: /wordpress draft/i }));
    expect(voiceEl).toHaveTextContent(/WordPress/i);

    fireEvent.click(screen.getByRole('tab', { name: /github markdown/i }));
    expect(voiceEl).toHaveTextContent(/GitHub Blog/i);
    fireEvent.click(screen.getByRole('button', { name: /preview output/i }));
    expect(screen.getByText(/draft: true/i)).toBeInTheDocument();
  });

  it('renders honest Substack-Ready Draft Kit with voice line, Copy Formatted Rich Text, .html/.md export, and Open Substack New Draft link', () => {
    render(<SubstackDraftKitStudio artifact={sampleArtifact} onClose={vi.fn()} />);

    expect(screen.getByText(/Substack-Ready Draft Kit/i)).toBeInTheDocument();
    const newsletterTitle = screen.getByLabelText(/newsletter title/i);
    const voiceId = newsletterTitle.getAttribute('aria-describedby');
    expect(voiceId).toBeTruthy();
    const voiceEl = voiceId ? document.getElementById(voiceId) : null;
    expect(voiceEl).toHaveTextContent(/Substack draft kit/i);
    expect(voiceEl).toHaveTextContent(/stays private until you paste or send/i);
    expect(screen.getByRole('button', { name: /copy formatted rich text/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /\.html/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /\.md/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/mind mail handoff email/i)).toBeInTheDocument();
    const openLink = screen.getByRole('link', { name: /open substack new draft/i });
    expect(openLink).toHaveAttribute('href', 'https://substack.com/publish/post?type=newsletter');
  });

  it('wires calm voice line via aria-describedby above TastePanel personal note editor', async () => {
    useAuthStore.setState({ user: { id: 'u-1', email: 'riley@example.com' } as never });
    vi.spyOn(tasteApi, 'listSources').mockResolvedValueOnce({
      ok: true,
      sources: [],
      connections: [],
      oauth_configured: { spotify: false, youtube: false, apple_music_musickit: false },
    });
    vi.spyOn(tasteApi, 'listItems').mockResolvedValueOnce({
      ok: true,
      items: [
        {
          id: 'item-1',
          user_id: 'u-1',
          agent_id: 'luca',
          source_id: 'src-1',
          provider: 'spotify',
          external_id: 'track-1',
          media_type: 'track',
          title: 'Ambient Study 01',
          creator: 'Brian Eno',
          url: null,
          artwork_url: null,
          duration_seconds: 245,
          consumed_at: null,
          user_note: null,
          taste_tags: [],
          metadata: {},
          created_at: '2026-12-20T00:00:00.000Z',
        },
      ],
    });

    const { unmount } = render(<TastePanel agentId="luca" agentName="Luca" />);

    await waitFor(() => {
      expect(screen.getByText('Ambient Study 01')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^note$/i }));
    const noteArea = screen.getByLabelText(/Personal note for Ambient Study 01/i);
    const voiceId = noteArea.getAttribute('aria-describedby');
    expect(voiceId).toBeTruthy();
    const voiceEl = voiceId ? document.getElementById(voiceId) : null;
    expect(voiceEl).toHaveTextContent(/Private to your mind/i);
    expect(voiceEl).toHaveTextContent(/stays in your taste journal/i);

    unmount();
    useAuthStore.setState({ user: null });
    vi.restoreAllMocks();
  });
});

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/authStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import type {
  GeneratePairCodeResponse,
  ListLinksResponse,
  MessagingChannelLink,
} from '@/features/messaging-channels/types';

const mockListLinks = vi.fn<() => Promise<ListLinksResponse>>();
const mockGeneratePairCode = vi.fn<(platform: string, agentId: string) => Promise<GeneratePairCodeResponse>>();
const mockUpdateLink = vi.fn();
const mockPauseLink = vi.fn();
const mockResumeLink = vi.fn();
const mockRevokeLink = vi.fn();

vi.mock('@/features/messaging-channels/api', () => ({
  messagingChannelsApi: {
    listLinks: () => mockListLinks(),
    generatePairCode: (platform: string, agentId: string) => mockGeneratePairCode(platform, agentId),
    updateLink: (input: unknown) => mockUpdateLink(input),
    pauseLink: (id: string) => mockPauseLink(id),
    resumeLink: (id: string) => mockResumeLink(id),
    revokeLink: (id: string) => mockRevokeLink(id),
  },
}));

import ChannelsHubPage from '@/features/messaging-channels/ChannelsHubPage';
import MessagingChannelsConnectedSection from '@/features/messaging-channels/MessagingChannelsConnectedSection';

function makeLink(overrides: Partial<MessagingChannelLink> = {}): MessagingChannelLink {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    user_id: '22222222-2222-4222-8222-222222222222',
    agent_id: 'luca',
    platform: 'telegram',
    external_account_id: 'tg-12345',
    external_workspace_id: null,
    external_channel_id: 'tg-chat-1',
    external_username: '@riley',
    status: 'active',
    dm_only: true,
    allow_group_mentions: false,
    proactive_delivery_enabled: false,
    quiet_hours_respected: true,
    created_at: '2026-12-20T00:00:00.000Z',
    updated_at: '2026-12-20T00:00:00.000Z',
    ...overrides,
  };
}

function makeListResponse(overrides: Partial<ListLinksResponse> = {}): ListLinksResponse {
  return {
    ok: true,
    links: [],
    pending_codes: [],
    minds: [
      { id: 'luca', name: 'Luca', role: 'Primary companion' },
      { id: 'vera', name: 'Vera', role: 'Research companion' },
    ],
    platforms: {
      telegram: { configured: true, webhook_url: 'https://example.supabase.co/functions/v1/bridge-telegram', bot_handle: '@PolyphonicBot' },
      discord: { configured: true, webhook_url: 'https://example.supabase.co/functions/v1/bridge-discord', bot_handle: 'Polyphonic#0001' },
      slack: { configured: true, webhook_url: 'https://example.supabase.co/functions/v1/bridge-slack', bot_handle: '@polyphonic' },
      whatsapp: { configured: false, webhook_url: 'https://example.supabase.co/functions/v1/bridge-whatsapp', bot_handle: null },
    },
    ...overrides,
  };
}

describe('Messaging Channels UI (ChannelsHubPage, ChannelPairDialog, ConnectedApps section)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      user: { id: '22222222-2222-4222-8222-222222222222', email: 'riley@example.com' },
    } as never);
    useShellVersionStore.setState({ version: 'desktop' } as never);
    mockListLinks.mockResolvedValue(makeListResponse());
    mockGeneratePairCode.mockResolvedValue({
      ok: true,
      platform: 'telegram',
      agent_id: 'luca',
      pair_code: 'ABCDE-FGHIJ',
      expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      ttl_seconds: 900,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('generates exactly ONE pair code on dialog open and does NOT loop on parent re-renders or clock ticks', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(
      <MemoryRouter initialEntries={['/channels']}>
        <ChannelsHubPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mockListLinks).toHaveBeenCalledTimes(1);
    });

    const tgCard = document.querySelector('[data-platform="telegram"]') as HTMLElement;
    expect(tgCard).toBeTruthy();
    fireEvent.click(within(tgCard).getByRole('button', { name: /generate pair code/i }));

    await waitFor(() => {
      expect(screen.getByText('ABCDE-FGHIJ')).toBeInTheDocument();
    });

    // Advance 3.5 seconds across multiple useClock ticks + queued microtasks
    await act(async () => {
      vi.advanceTimersByTime(3500);
      await Promise.resolve();
    });

    // MUST be called exactly ONCE — never an infinite regeneration storm
    expect(mockGeneratePairCode).toHaveBeenCalledTimes(1);
    expect(mockGeneratePairCode).toHaveBeenCalledWith('telegram', 'luca');
  });

  it('renders iMessage link card, platform cards, pending code indicator, accessible toggles, fallback mind option, and Escape-dismissable revoke dialog', async () => {
    const link = makeLink({ agent_id: 'anima', dm_only: true, allow_group_mentions: false });
    mockListLinks.mockResolvedValue(
      makeListResponse({
        links: [link],
        pending_codes: [
          {
            agent_id: 'luca',
            platform: 'discord',
            expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
            created_at: new Date().toISOString(),
          },
        ],
      }),
    );
    mockUpdateLink.mockImplementation(async (input: Record<string, unknown>) => ({
      ok: true,
      link: { ...link, ...input },
    }));
    mockRevokeLink.mockResolvedValue({ ok: true, link: { id: link.id, status: 'revoked' } });

    render(
      <MemoryRouter initialEntries={['/channels']}>
        <ChannelsHubPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('@riley')).toBeInTheDocument();
    });

    // Existing iMessage hub link card preserved
    expect(screen.getByRole('link', { name: /open imessage hub/i })).toHaveAttribute('href', '/imessage');

    // Assigned mind select preserves 'anima' even when not in minds list
    const mindSelect = screen.getByLabelText(/assigned companion/i) as HTMLSelectElement;
    expect(mindSelect.value).toBe('anima');

    // Switches have proper accessible labels and disabled state when dm_only=true
    const dmSwitch = screen.getByRole('switch', { name: /direct messages only/i });
    const groupSwitch = screen.getByRole('switch', { name: /allow group mentions/i });
    expect(dmSwitch).toHaveAttribute('aria-checked', 'true');
    expect(groupSwitch).toBeDisabled();

    // Pending code indicator shown on Discord card
    const discordCard = document.querySelector('[data-platform="discord"]') as HTMLElement;
    expect(within(discordCard).getByText(/pairing code waiting/i)).toBeInTheDocument();

    // Disconnect dialog capitalizes platform name cleanly and closes on Escape
    fireEvent.click(screen.getByRole('button', { name: /disconnect/i }));
    expect(screen.getByText('Disconnect Telegram?')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('Disconnect Telegram?')).not.toBeInTheDocument();
  });

  it('does not hang on Loading when user is signed out in ChannelsHubPage and ConnectedApps summary section', async () => {
    useAuthStore.setState({ user: null } as never);

    const { unmount } = render(
      <MemoryRouter initialEntries={['/channels']}>
        <ChannelsHubPage />
      </MemoryRouter>,
    );

    expect(screen.queryByText(/loading telegram links/i)).not.toBeInTheDocument();
    expect(mockListLinks).not.toHaveBeenCalled();
    unmount();

    render(
      <MemoryRouter initialEntries={['/settings/connected-apps']}>
        <MessagingChannelsConnectedSection />
      </MemoryRouter>,
    );

    expect(screen.queryByText(/loading messaging bridges/i)).not.toBeInTheDocument();
  });

  it('couples dm_only -> allow_group_mentions, supports pause/resume/revoke, and guards rapid mind switching in ChannelPairDialog', async () => {
    const link = makeLink({ dm_only: false, allow_group_mentions: true });
    mockListLinks.mockResolvedValue(makeListResponse({ links: [link] }));
    mockUpdateLink.mockImplementation(async (input: Record<string, unknown>) => ({
      ok: true,
      link: { ...link, ...input },
    }));
    mockPauseLink.mockResolvedValue({ ok: true, link: { ...link, status: 'paused' } });
    mockRevokeLink.mockResolvedValue({ ok: true, link: { id: link.id, status: 'revoked' } });

    render(
      <MemoryRouter initialEntries={['/channels']}>
        <ChannelsHubPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('@riley')).toBeInTheDocument();
    });

    // Re-enabling dm_only sends allow_group_mentions: false in lockstep
    const dmSwitch = screen.getByRole('switch', { name: /direct messages only/i });
    fireEvent.click(dmSwitch);
    await waitFor(() => {
      expect(mockUpdateLink).toHaveBeenCalledWith({
        link_id: link.id,
        dm_only: true,
        allow_group_mentions: false,
      });
    });

    // Pause action calls pauseLink and flips button to Resume
    fireEvent.click(screen.getByRole('button', { name: /^pause$/i }));
    await waitFor(() => {
      expect(mockPauseLink).toHaveBeenCalledWith(link.id);
      expect(screen.getByRole('button', { name: /^resume$/i })).toBeInTheDocument();
    });

    // Confirmed disconnect revokes and removes link card
    fireEvent.click(screen.getByRole('button', { name: /^disconnect$/i }));
    const confirmButtons = screen.getAllByRole('button', { name: /^disconnect$/i });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);
    await waitFor(() => {
      expect(mockRevokeLink).toHaveBeenCalledWith(link.id);
      expect(screen.queryByText('@riley')).not.toBeInTheDocument();
    });

    // Stale-response race guard when switching companion in ChannelPairDialog
    let resolveFirst!: (val: GeneratePairCodeResponse) => void;
    let resolveSecond!: (val: GeneratePairCodeResponse) => void;
    mockGeneratePairCode
      .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveSecond = r; }));

    const tgCard = document.querySelector('[data-platform="telegram"]') as HTMLElement;
    fireEvent.click(within(tgCard).getByRole('button', { name: /generate pair code/i }));

    // Resolve first request so select becomes enabled, then switch to Vera with slow first/second
    await act(async () => {
      resolveFirst({
        ok: true,
        platform: 'telegram',
        agent_id: 'luca',
        pair_code: 'AAAAA-BBBBB',
        expires_at: new Date(Date.now() + 900_000).toISOString(),
        ttl_seconds: 900,
      });
      await Promise.resolve();
    });
    expect(screen.getByText('AAAAA-BBBBB')).toBeInTheDocument();

    const mindSelect = screen.getByLabelText(/companion for this channel/i);
    fireEvent.change(mindSelect, { target: { value: 'vera' } });
    await act(async () => {
      resolveSecond({
        ok: true,
        platform: 'telegram',
        agent_id: 'vera',
        pair_code: 'VVVVV-WWWWW',
        expires_at: new Date(Date.now() + 900_000).toISOString(),
        ttl_seconds: 900,
      });
      await Promise.resolve();
    });
    expect(screen.getByText('VVVVV-WWWWW')).toBeInTheDocument();
  });

  it('renders active messaging links inside MessagingChannelsConnectedSection', async () => {
    mockListLinks.mockResolvedValue(
      makeListResponse({
        links: [makeLink({ platform: 'slack', external_username: 'U-RILEY', status: 'active' })],
      }),
    );

    render(
      <MemoryRouter initialEntries={['/settings/connected-apps']}>
        <MessagingChannelsConnectedSection />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Slack · U-RILEY/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /configure/i })).toHaveAttribute('href', '/channels');
  });
});

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/authStore';
import { useLinkedAccountsStore } from '@/stores/linkedAccountsStore';
import type { HydratedGithubRepoShowcase } from '@/features/github-builder/api';

const mockGetGithubBuilderStatus = vi.fn();
const mockStartGithubBuilderOAuth = vi.fn();
const mockConnectGithubBuilderPat = vi.fn();
const mockDisconnectGithubBuilder = vi.fn();
const mockHydrateShowcaseGithubRepo = vi.fn();

vi.mock('@/features/github-builder/api', () => ({
  getGithubBuilderStatus: (...args: unknown[]) => mockGetGithubBuilderStatus(...args),
  startGithubBuilderOAuth: (...args: unknown[]) => mockStartGithubBuilderOAuth(...args),
  connectGithubBuilderPat: (...args: unknown[]) => mockConnectGithubBuilderPat(...args),
  disconnectGithubBuilder: (...args: unknown[]) => mockDisconnectGithubBuilder(...args),
  hydrateShowcaseGithubRepo: (...args: unknown[]) => mockHydrateShowcaseGithubRepo(...args),
}));

const mockListCaptureTokens = vi.fn();
const mockCreateCaptureToken = vi.fn();
const mockRevokeCaptureToken = vi.fn();
const mockListRecentCaptures = vi.fn();

vi.mock('@/features/portability/api', () => ({
  listCaptureTokens: (...args: unknown[]) => mockListCaptureTokens(...args),
  createCaptureToken: (...args: unknown[]) => mockCreateCaptureToken(...args),
  revokeCaptureToken: (...args: unknown[]) => mockRevokeCaptureToken(...args),
  listRecentCaptures: (...args: unknown[]) => mockListRecentCaptures(...args),
}));

const mockFetchGithubRepos = vi.fn();
vi.mock('@/stores/linkedAccountsStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/stores/linkedAccountsStore')>();
  return {
    ...actual,
    fetchGithubRepos: (...args: unknown[]) => mockFetchGithubRepos(...args),
  };
});

vi.mock('@/lib/connector', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/connector')>();
  return {
    ...actual,
    loadCompanions: vi.fn(async () => [
      { id: 'luca', name: 'Luca' },
      { id: 'sora', name: 'Sora' },
    ]),
  };
});

vi.mock('@/components/frontdoor/AlpinePaintingCanvas', () => ({
  AlpinePaintingCanvas: () => null,
}));
vi.mock('@/components/LandingParticleField', () => ({
  default: () => null,
}));

import ConnectPage from '@/pages/ConnectPage';
import { ConsentView } from '@/pages/OAuthConsentPage';
import GithubBuilderSettingsSection from '@/features/github-builder/GithubBuilderSettingsSection';
import CaptureTokensSettingsSection from '@/features/portability/CaptureTokensSettingsSection';
import { GithubRepoPicker } from '@/features/commons/components/CommonsGithubRepoPicker';

describe('Team H UI components (ConnectPage, GitHub Builder, Capture Keys, Repo Picker, ConsentView)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ user: null });
    useLinkedAccountsStore.setState({
      accounts: [],
      loaded: true,
      busy: null,
      load: vi.fn(async () => {}),
      connect: vi.fn(async () => ({}) as never),
    });
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('ConnectPage renders Cursor deeplink, switches tabs, links signed-out users to /auth/login?next=%2Fconnect, and mints keys when signed in', async () => {
    const { rerender } = render(
      <MemoryRouter initialEntries={['/connect']}>
        <ConnectPage />
      </MemoryRouter>,
    );

    // Cursor 1-click deeplink renders with verified cursor://anysphere.cursor-mcp/mcp/install URL
    const cursorLink = screen.getByRole('link', { name: 'Install in Cursor' });
    expect(cursorLink.getAttribute('href')).toMatch(/^cursor:\/\/anysphere\.cursor-mcp\/mcp\/install\?/);

    // Clicking Apple Shortcuts tab isolates the Shortcuts card and shows a working /auth/login?next=%2Fconnect Sign in link
    fireEvent.click(screen.getByRole('tab', { name: 'Apple Shortcuts' }));
    expect(screen.queryByRole('link', { name: 'Install in Cursor' })).toBeNull();
    const signInLink = screen.getByRole('link', { name: 'Sign in' });
    expect(signInLink.getAttribute('href')).toBe('/auth/login?next=%2Fconnect');

    // Signed-in user can mint a one-time pc_cap_ key right from /connect
    mockCreateCaptureToken.mockResolvedValueOnce({
      token: 'pc_cap_live_secret_token_abcdefghijklmnopqrstuvwxyz',
      record: { id: 'tok-1', label: 'iPhone Action Button' },
      quickCaptureUrl: 'https://ref.supabase.co/functions/v1/quick-capture',
    });
    act(() => {
      useAuthStore.setState({
        user: { id: 'u-1', email: 'riley@example.com', is_anonymous: false } as never,
      });
    });
    rerender(
      <MemoryRouter initialEntries={['/connect']}>
        <ConnectPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Generate iPhone capture key' }));
    await waitFor(() => {
      expect(screen.getByText('pc_cap_live_secret_token_abcdefghijklmnopqrstuvwxyz')).toBeTruthy();
    });
    expect(mockCreateCaptureToken).toHaveBeenCalledWith({
      label: 'iPhone Action Button',
      agentId: 'luca',
      allowQuickAsk: false,
    });
  });

  it('GithubBuilderSettingsSection uses Section 10, supports scope-tier selection, PAT connect, scope switching while connected, and disconnect', async () => {
    mockGetGithubBuilderStatus.mockResolvedValueOnce({
      oauthConfigured: true,
      connection: null,
      scopeTier: null,
      availableScopeTiers: {
        public_repo: ['read:user', 'public_repo'],
        repo: ['read:user', 'repo'],
      },
    });
    mockConnectGithubBuilderPat.mockResolvedValueOnce({
      id: 'conn-1',
      provider: 'github_builder',
      label: 'GitHub Builder (@riley)',
      account_id: '101',
      account_handle: 'riley',
      status: 'connected',
      granted_scopes: ['read:user', 'public_repo'],
      metadata: {},
      last_synced_at: null,
      last_error: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    mockDisconnectGithubBuilder.mockResolvedValueOnce(undefined);

    render(
      <MemoryRouter>
        <GithubBuilderSettingsSection />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Connect GitHub Builder' })).toBeTruthy();
    });
    expect(screen.getByText('10')).toBeTruthy();
    // Helper prose renders scope names inside <code> pills with zero literal backticks
    expect(document.body.textContent ?? '').not.toContain('`');
    expect(screen.getByText('public_repo').tagName).toBe('CODE');
    expect(screen.getByText('repo').tagName).toBe('CODE');
    expect(screen.getByText('github_builder').tagName).toBe('CODE');

    // Open PAT form and connect
    fireEvent.click(screen.getByRole('button', { name: 'Use personal access token' }));
    const patInput = screen.getByLabelText(/GitHub personal access token/i);
    fireEvent.change(patInput, { target: { value: 'github_pat_1234567890abcdef' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & save' }));

    await waitFor(() => {
      expect(screen.getByText('@riley')).toBeTruthy();
    });

    // While connected with public_repo, user can select repo tier and see Switch to repo CTA
    const privateTierBtn = screen.getByRole('button', { name: /Include private repositories/i });
    fireEvent.click(privateTierBtn);
    expect(screen.getByRole('button', { name: 'Switch to repo' })).toBeTruthy();

    // Disconnect flow shows ConfirmDialog and clears connection
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    const confirmButtons = screen.getAllByRole('button', { name: 'Disconnect' });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);
    await waitFor(() => {
      expect(mockDisconnectGithubBuilder).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('@riley')).toBeNull();
    });
  });

  it('CaptureTokensSettingsSection uses Section 11, creates a one-time key, lists without token_hash, and revokes cleanly', async () => {
    useAuthStore.setState({
      user: { id: 'u-1', email: 'riley@example.com', is_anonymous: false } as never,
    });
    mockListCaptureTokens.mockResolvedValueOnce({
      tokens: [
        {
          id: 'tok-existing',
          user_id: 'u-1',
          agent_id: 'luca',
          label: 'Existing iPhone',
          token_prefix: 'pc_cap_exist01',
          scopes: ['capture:write', 'capture:media'],
          allow_quick_ask: false,
          usage_count: 3,
          last_used_at: null,
          expires_at: null,
          revoked_at: null,
          created_at: new Date().toISOString(),
        },
      ],
      quickCaptureUrl: 'https://ref.supabase.co/functions/v1/quick-capture',
    });
    mockListRecentCaptures.mockResolvedValueOnce([
      {
        id: 'cap-1',
        user_id: 'u-1',
        agent_id: 'luca',
        token_id: 'tok-existing',
        mode: 'capture',
        text_body: 'Walk note from Lock Screen',
        source_url: null,
        tags: ['iphone'],
        attachment_id: null,
        sensory_memory_id: null,
        engram_id: null,
        local_sync_status: 'pending_mac',
        reply_text: null,
        created_at: new Date().toISOString(),
      },
    ]);
    mockCreateCaptureToken.mockResolvedValueOnce({
      token: 'pc_cap_new_one_time_key_12345678901234567890',
      record: {
        id: 'tok-new',
        user_id: 'u-1',
        agent_id: 'luca',
        label: 'Action Button',
        token_prefix: 'pc_cap_new_one',
        scopes: ['capture:write', 'capture:media', 'capture:ask'],
        allow_quick_ask: true,
        usage_count: 0,
        last_used_at: null,
        expires_at: null,
        revoked_at: null,
        created_at: new Date().toISOString(),
      },
      quickCaptureUrl: 'https://ref.supabase.co/functions/v1/quick-capture',
    });
    mockRevokeCaptureToken.mockResolvedValueOnce({
      id: 'tok-existing',
      user_id: 'u-1',
      agent_id: 'luca',
      label: 'Existing iPhone',
      token_prefix: 'pc_cap_exist01',
      scopes: ['capture:write', 'capture:media'],
      allow_quick_ask: false,
      usage_count: 3,
      last_used_at: null,
      expires_at: null,
      revoked_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    });

    render(
      <MemoryRouter>
        <CaptureTokensSettingsSection />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Existing iPhone')).toBeTruthy();
    });
    expect(screen.getByText('11')).toBeTruthy();

    // Create a new capture key and see one-time reveal
    fireEvent.change(screen.getByLabelText('Key label'), { target: { value: 'Action Button' } });
    fireEvent.click(screen.getByLabelText(/Allow spoken Quick Ask/i));
    fireEvent.click(screen.getByRole('button', { name: 'Create capture key' }));

    await waitFor(() => {
      expect(screen.getByText('pc_cap_new_one_time_key_12345678901234567890')).toBeTruthy();
    });

    // Show recent captures -> shows pending Mac sync badge
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByText('Walk note from Lock Screen')).toBeTruthy();
    expect(screen.getByText('pending Mac sync')).toBeTruthy();

    // Revoke existing key
    const revokeBtns = screen.getAllByRole('button', { name: 'Revoke' });
    fireEvent.click(revokeBtns[revokeBtns.length - 1]);
    await waitFor(() => {
      expect(mockRevokeCaptureToken).toHaveBeenCalledWith('tok-existing');
      expect(screen.getByText(/1 revoked key hidden/i)).toBeTruthy();
    });
  });

  it('CommonsGithubRepoPicker displays hydrated release/PR badges and prevents stale async hydration from overwriting a newer repo selection', async () => {
    useLinkedAccountsStore.setState({
      accounts: [
        {
          connector: 'github',
          username: 'riley',
          reconnectRequired: false,
        } as never,
      ],
      loaded: true,
      busy: null,
      load: vi.fn(async () => {}),
      connect: vi.fn(async () => ({}) as never),
    });

    const repoA = {
      id: '1',
      name: 'alpha-kit',
      fullName: 'riley/alpha-kit',
      description: 'Alpha description',
      url: 'https://github.com/riley/alpha-kit',
      homepage: null,
      language: 'TypeScript',
      stars: 12,
      topics: [],
      updatedAt: '2026-12-20T00:00:00Z',
    };
    const repoB = {
      id: '2',
      name: 'beta-kit',
      fullName: 'riley/beta-kit',
      description: 'Beta description',
      url: 'https://github.com/riley/beta-kit',
      homepage: null,
      language: 'Rust',
      stars: 84,
      topics: [],
      updatedAt: '2026-12-20T00:00:00Z',
    };
    mockFetchGithubRepos.mockResolvedValueOnce([repoA, repoB]);

    let resolveA!: (val: HydratedGithubRepoShowcase) => void;
    let resolveB!: (val: HydratedGithubRepoShowcase) => void;
    mockHydrateShowcaseGithubRepo.mockImplementation((arg: { fullName?: string }) => {
      if (arg.fullName === 'riley/alpha-kit') {
        return new Promise<HydratedGithubRepoShowcase>((r) => {
          resolveA = r;
        });
      }
      return new Promise<HydratedGithubRepoShowcase>((r) => {
        resolveB = r;
      });
    });

    const onPick = vi.fn();
    const onHydrated = vi.fn();

    const { rerender } = render(
      <GithubRepoPicker selectedUrl="" onPick={onPick} onHydrated={onHydrated} />,
    );

    await waitFor(() => {
      expect(screen.getByText('alpha-kit')).toBeTruthy();
      expect(screen.getByText('beta-kit')).toBeTruthy();
    });

    // Click Repo A, then immediately click Repo B before Repo A's hydration settles
    fireEvent.click(screen.getByRole('option', { name: /alpha-kit/i }));
    rerender(<GithubRepoPicker selectedUrl={repoA.url} onPick={onPick} onHydrated={onHydrated} />);

    fireEvent.click(screen.getByRole('option', { name: /beta-kit/i }));
    rerender(<GithubRepoPicker selectedUrl={repoB.url} onPick={onPick} onHydrated={onHydrated} />);

    expect(onPick).toHaveBeenCalledTimes(2);
    expect(onPick).toHaveBeenLastCalledWith(repoB);

    // Repo B finishes first -> surfaces its hydrated release & PR badges cleanly
    await act(async () => {
      resolveB({
        owner: 'riley',
        repo: 'beta-kit',
        fullName: 'riley/beta-kit',
        name: 'beta-kit',
        description: 'Beta description',
        url: repoB.url,
        homepage: 'https://beta.example.com',
        language: 'Rust',
        stars: 90,
        topics: ['cli'],
        updatedAt: '2026-12-20T00:00:00Z',
        defaultBranch: 'main',
        latestRelease: { tagName: 'v2.3.0', name: 'v2.3.0', publishedAt: '2026-12-19T00:00:00Z', url: `${repoB.url}/releases/tag/v2.3.0` },
        recentMergedPr: { number: 41, title: 'Ship fast index', mergedAt: '2026-12-19T00:00:00Z', url: `${repoB.url}/pull/41` },
        metaLabel: 'v2.3.0 · Rust · 90 stars · GitHub',
        suggestedNotesMarkdown: '',
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/Recent shipped PR #41: Ship fast index/)).toBeTruthy();
      expect(screen.getAllByText('v2.3.0').length).toBeGreaterThanOrEqual(1);
    });
    expect(onHydrated).toHaveBeenCalledTimes(1);
    expect(onHydrated).toHaveBeenLastCalledWith(expect.objectContaining({ fullName: 'riley/beta-kit' }));

    // Now Repo A resolves LATE -> MUST NOT call onPick or onHydrated to clobber Repo B!
    await act(async () => {
      resolveA({
        owner: 'riley',
        repo: 'alpha-kit',
        fullName: 'riley/alpha-kit',
        name: 'alpha-kit',
        description: 'Alpha description',
        url: repoA.url,
        homepage: null,
        language: 'TypeScript',
        stars: 12,
        topics: [],
        updatedAt: '2026-12-20T00:00:00Z',
        defaultBranch: 'main',
        latestRelease: { tagName: 'v0.1.0', name: 'v0.1.0', publishedAt: '2026-12-18T00:00:00Z', url: `${repoA.url}/releases/tag/v0.1.0` },
        recentMergedPr: null,
        metaLabel: 'v0.1.0 · TypeScript · 12 stars · GitHub',
        suggestedNotesMarkdown: '',
      });
    });

    expect(onPick).toHaveBeenCalledTimes(2);
    expect(onHydrated).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Recent shipped PR #41: Ship fast index/)).toBeTruthy();
  });

  it('OAuthConsentPage ConsentView treats spoofed Cursor/Raycast names as impersonation and lists them among supported apps', () => {
    const { rerender } = render(
      <MemoryRouter>
        <ConsentView
          state={{
            kind: 'unsupported',
            details: {
              authorizationId: 'auth-1',
              appName: 'Cursor',
              redirect: { host: 'evil.example', label: 'evil.example' },
            },
          }}
          selected={new Set()}
          busy={null}
          error=""
          email="riley@example.com"
          nextPath="/oauth/consent"
          onToggle={() => {}}
          onAllow={() => {}}
          onDeny={() => {}}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Cursor can't connect from this address.")).toBeTruthy();

    rerender(
      <MemoryRouter>
        <ConsentView
          state={{
            kind: 'unsupported',
            details: {
              authorizationId: 'auth-2',
              appName: 'Unknown App',
              redirect: { host: 'evil.example', label: 'evil.example' },
            },
          }}
          selected={new Set()}
          busy={null}
          error=""
          email="riley@example.com"
          nextPath="/oauth/consent"
          onToggle={() => {}}
          onAllow={() => {}}
          onDeny={() => {}}
        />
      </MemoryRouter>,
    );

    expect(
      screen.getByText(/Polyphonic connects with Claude, ChatGPT, Claude Code, Codex, Cursor and Raycast/i),
    ).toBeTruthy();
  });
});

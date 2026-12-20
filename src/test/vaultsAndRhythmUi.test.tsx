import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/authStore';
import { vaultsApi } from '@/features/vaults/api';
import KnowledgeVaultsPanel from '@/features/vaults/KnowledgeVaultsPanel';
import { rhythmApi } from '@/features/rhythm/api';
import DailyRhythmPanel from '@/features/rhythm/DailyRhythmPanel';

describe('Team F frontend panels (KnowledgeVaultsPanel & DailyRhythmPanel)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      user: { id: '11111111-1111-4111-8111-111111111111', email: 'riley@example.com' } as never,
    });
  });

  afterEach(() => {
    useAuthStore.setState({ user: null });
  });

  it('renders KnowledgeVaultsPanel, lists synced vaults, and confirms forget-on-disconnect', async () => {
    vi.spyOn(vaultsApi, 'listVaults').mockResolvedValue({
      ok: true,
      max_docs_per_sync: 25,
      paired_mac_devices: [],
      vaults: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          user_id: '11111111-1111-4111-8111-111111111111',
          agent_id: 'luca',
          connection_id: null,
          provider: 'obsidian',
          label: 'Studio Obsidian',
          external_vault_id: null,
          sync_mode: 'manual',
          scope_config: {},
          status: 'connected',
          last_synced_at: new Date().toISOString(),
          last_sync_cursor: '2026-12-20T08:00:00Z',
          doc_count: 14,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    });
    vi.spyOn(vaultsApi, 'listExternalConnections').mockResolvedValue({
      ok: true,
      connections: [],
      oauth_configured: { notion: false },
    });
    const disconnectSpy = vi.spyOn(vaultsApi, 'disconnectVault').mockResolvedValue({
      ok: true,
      vault_id: '22222222-2222-4222-8222-222222222222',
      forgotten_engrams: 14,
      cleared_documents: 14,
      status: 'disconnected',
    });

    render(
      <MemoryRouter>
        <KnowledgeVaultsPanel agentId="luca" />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Studio Obsidian')).toBeTruthy();
    expect(screen.getByText('14 docs')).toBeTruthy();
    expect(screen.getByText('OAuth setup pending')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Disconnect & forget memories/i }));
    expect(screen.getByRole('region', { name: /Confirm forget vault memories/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Confirm forget & disconnect/i }));
    await waitFor(() => {
      expect(disconnectSpy).toHaveBeenCalledWith('22222222-2222-4222-8222-222222222222', true);
    });
    expect(await screen.findByText(/forgot 14 linked memories/i)).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Refresh/i })).not.toHaveProperty('disabled', true);
    });
  });

  it('surfaces load errors cleanly in KnowledgeVaultsPanel instead of silently swallowing them', async () => {
    vi.spyOn(vaultsApi, 'listVaults').mockRejectedValue(new Error('Vault service unavailable'));
    vi.spyOn(vaultsApi, 'listExternalConnections').mockResolvedValue({
      ok: true,
      connections: [],
      oauth_configured: { notion: false },
    });

    render(
      <MemoryRouter>
        <KnowledgeVaultsPanel agentId="luca" />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('Vault service unavailable');
  });

  it('renders DailyRhythmPanel with all 7 providers, .ics feed controls, saved UTC timezone preservation, and ExternalDraftCard review queue', async () => {
    vi.spyOn(rhythmApi, 'getPreferences').mockResolvedValue({
      ok: true,
      preferences: {
        agent_id: 'luca',
        morning_enabled: true,
        morning_hour: 8,
        evening_enabled: false,
        evening_hour: 18,
        timezone: 'UTC',
        ics_feed_urls: ['https://calendar.example.com/public.ics'],
        include_calendar: true,
        include_mail: true,
        include_tasks: true,
        updated_at: '2026-12-20T01:00:00Z',
      },
      connections: [],
      oauth_configured: {
        google_calendar: true,
        gmail: false,
        microsoft_graph: false,
        linear: true,
        todoist: false,
      },
      paired_mac_devices: [],
    });

    vi.spyOn(rhythmApi, 'listDrafts').mockResolvedValue({
      ok: true,
      drafts: [
        {
          id: '77777777-7777-4777-8777-777777777777',
          provider: 'gmail',
          action_kind: 'create_draft',
          title: 'Email draft: Re: Studio schedule',
          summary: 'Save draft to Gmail Drafts folder for alex@example.com',
          payload: { to: 'alex@example.com', subject: 'Re: Studio schedule', body: 'See you at 10am.' },
          version_hash: 'c'.repeat(64),
          untrusted_origin: true,
          status: 'pending',
        },
      ],
    });

    const saveSpy = vi.spyOn(rhythmApi, 'savePreferences').mockResolvedValue({
      ok: true,
      preferences: {
        agent_id: 'luca',
        morning_enabled: true,
        morning_hour: 8,
        evening_enabled: false,
        evening_hour: 18,
        timezone: 'UTC',
        ics_feed_urls: ['https://calendar.example.com/public.ics'],
        include_calendar: true,
        include_mail: true,
        include_tasks: true,
        updated_at: '2026-12-20T02:00:00Z',
      },
    });

    render(
      <MemoryRouter>
        <DailyRhythmPanel agentId="luca" agentName="Luca" />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Google Calendar')).toBeTruthy();
    expect(screen.getByText('Gmail')).toBeTruthy();
    expect(screen.getByText('Microsoft Outlook & Calendar')).toBeTruthy();
    expect(screen.getByText('Linear')).toBeTruthy();
    expect(screen.getByText('Todoist')).toBeTruthy();
    expect(screen.getByText('Apple Calendar')).toBeTruthy();
    expect(screen.getByText('Apple Reminders')).toBeTruthy();
    expect(screen.getByText('https://calendar.example.com/public.ics')).toBeTruthy();

    // Explicitly saved UTC timezone must NOT be overwritten with browser timezone
    const tzInput = screen.getByLabelText(/Timezone/i) as HTMLInputElement;
    expect(tzInput.value).toBe('UTC');

    // Renders Wave 0 ExternalDraftCard inside live review queue
    expect(screen.getByTestId('external-draft-card')).toBeTruthy();
    expect(screen.getByText('Email draft: Re: Studio schedule')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Approve & Execute/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Save schedule/i }));
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Daily Rhythm schedule saved/i)).toBeTruthy();
  });
});

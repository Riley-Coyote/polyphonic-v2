// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const hoisted = vi.hoisted(() => ({
  functionsInvoke: vi.fn(),
  getSession: vi.fn(),
  createSignedUrl: vi.fn(),
  getAuthorizationDetails: vi.fn(),
  approveAuthorization: vi.fn(),
  denyAuthorization: vi.fn(),
  rpc: vi.fn(),
  fromSelectCalls: [] as Array<{ table: string; cols: string }>,
  katexRenderToString: vi.fn((tex: string) => `<span class="katex">${tex}</span>`),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    functions: {
      invoke: hoisted.functionsInvoke,
    },
    rpc: hoisted.rpc,
    auth: {
      getSession: hoisted.getSession,
      oauth: {
        getAuthorizationDetails: hoisted.getAuthorizationDetails,
        approveAuthorization: hoisted.approveAuthorization,
        denyAuthorization: hoisted.denyAuthorization,
      },
    },
    storage: {
      from: () => ({
        createSignedUrl: hoisted.createSignedUrl,
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://storage.example/${path}` } }),
      }),
    },
    from: (table: string) => ({
      select: (cols = '*') => {
        hoisted.fromSelectCalls.push({ table, cols });
        const builder = {
          eq: () => builder,
          order: () => builder,
          limit: () => builder,
          maybeSingle: () =>
            Promise.resolve({
              data: table === 'handles' ? { owner_kind: 'user', owner_agent_id: null } : null,
              error: null,
            }),
          then: (
            resolve: (value: { data: unknown[]; error: null }) => unknown,
            reject?: (err: unknown) => unknown,
          ) => Promise.resolve({ data: [], error: null }).then(resolve, reject),
        };
        return builder;
      },
      upsert: () => Promise.resolve({ error: null }),
    }),
    channel: () => {
      const ch = {
        on: () => ch,
        subscribe: () => ch,
      };
      return ch;
    },
    removeChannel: () => Promise.resolve('ok'),
  },
}));

vi.mock('katex', () => ({
  default: {
    renderToString: hoisted.katexRenderToString,
  },
  renderToString: hoisted.katexRenderToString,
}));

vi.mock('@/components/frontdoor/AlpinePaintingCanvas', () => ({
  AlpinePaintingCanvas: () => null,
}));
vi.mock('@/components/LandingParticleField', () => ({
  default: () => null,
}));

import {
  isSafeRasterImageMime,
  navigateDetachedPopup,
  safeAttachmentUrl,
  safeExternalHttpUrl,
  safeHttpsUrl,
  safeOpenAttachmentUrl,
  safeOpenExternalUrl,
  safePublicEmbedHttpsUrl,
  safeRedirectHttps,
} from '@/lib/safeUrl';
import {
  acquireIMessageMediaUrl,
  openIMessageMediaFile,
} from '@/lib/imessageHub';
import { safeInteractiveEmbedUrl } from '@/features/commons/worksDedup';
import { useHandleStore } from '@/stores/handleStore';
import PublicProfileView from '@/pages/PublicProfileView';
import { TooltipProvider } from '@/components/ui/tooltip';
import { sanitizeEmailHtml } from '@/features/mind-mail/MailHtmlView';
import { buildAuthDestination, POLYPHONIC_ORIGIN } from '@/lib/domainMode';
import {
  clearPendingLinkedAccountState,
  consumePendingLinkedAccountState,
  generateLinkedAccountState,
  LINKED_ACCOUNT_STATE_RE,
  linkedAccountChannelName,
  savePendingLinkedAccountState,
  useLinkedAccountsStore,
} from '@/stores/linkedAccountsStore';
import LinkedAccountReturn from '@/pages/LinkedAccountReturn';
import OAuthConsentPage from '@/pages/OAuthConsentPage';
import FrameProfileLayout from '@/components/canvas-profile/FrameProfileLayout';
import SimulationCard from '@/components/simulations/SimulationCard';
import DurableAttachment from '@/components/attachments/DurableAttachment';
import MediaLightbox from '@/components/messages/MediaLightbox';
import InlineMath from '@/components/rich/InlineMath';
import MailWorkspacePage from '@/features/mind-mail/MailWorkspacePage';
import { mindMailApi } from '@/features/mind-mail/api';
import DailyRhythmPanel from '@/features/rhythm/DailyRhythmPanel';
import { rhythmApi } from '@/features/rhythm/api';
import { openLegacyGroupAttachment } from '@/lib/groupAttachmentLinks';
import { useAuthStore } from '@/stores/authStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import type { Artifact } from '@/stores/artifactStore';
import type { AttachmentDescriptor } from '@/types/attachments';

describe('Client security hardening (Wave 2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.fromSelectCalls.length = 0;
    hoisted.rpc.mockResolvedValue({ data: null, error: null });
    vi.spyOn(window, 'close').mockImplementation(() => undefined);
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    hoisted.getSession.mockResolvedValue({ data: { session: null } });
    useAuthStore.setState({ user: null, session: null, loading: false });
    useLinkedAccountsStore.getState().reset();
    useHandleStore.setState({ myHandle: null, myAgentHandles: [], loading: false });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe('safeUrl helpers', () => {
    it('allows only safe raster image MIME types and rejects SVG/HTML', () => {
      expect(isSafeRasterImageMime('image/png')).toBe(true);
      expect(isSafeRasterImageMime('IMAGE/JPEG; charset=binary')).toBe(true);
      expect(isSafeRasterImageMime('image/webp')).toBe(true);
      expect(isSafeRasterImageMime('image/gif')).toBe(true);
      expect(isSafeRasterImageMime('image/avif')).toBe(true);

      expect(isSafeRasterImageMime('image/svg+xml')).toBe(false);
      expect(isSafeRasterImageMime('image/svg+xml;charset=utf-8')).toBe(false);
      expect(isSafeRasterImageMime('text/html')).toBe(false);
      expect(isSafeRasterImageMime('application/javascript')).toBe(false);
      expect(isSafeRasterImageMime('')).toBe(false);
      expect(isSafeRasterImageMime(null)).toBe(false);
    });

    it('sanitizes external HTTP(S) URLs and rejects unsafe schemes & credentials', () => {
      expect(safeExternalHttpUrl('https://polyphonic.chat/docs')).toBe('https://polyphonic.chat/docs');
      expect(safeExternalHttpUrl('http://example.com/a')).toBe('http://example.com/a');
      expect(safeExternalHttpUrl('javascript:void(0)')).toBeUndefined();
      expect(safeExternalHttpUrl('data:text/html,hi')).toBeUndefined();
      expect(safeExternalHttpUrl('vbscript:msgbox')).toBeUndefined();
      expect(safeExternalHttpUrl('file:///etc/passwd')).toBeUndefined();
      expect(safeExternalHttpUrl('https://user:pass@example.com/')).toBeUndefined();
      expect(safeExternalHttpUrl('https://example.com/\nfoo')).toBeUndefined();
    });

    it('enforces strict HTTPS and host allowlists on redirects', () => {
      expect(safeHttpsUrl('https://billing.stripe.com/p/session_1', ['stripe.com'])).toBe(
        'https://billing.stripe.com/p/session_1',
      );
      expect(safeHttpsUrl('https://stripe.com/portal', ['stripe.com'])).toBe('https://stripe.com/portal');
      expect(safeHttpsUrl('https://evilstripe.com/portal', ['stripe.com'])).toBeUndefined();
      expect(safeHttpsUrl('http://billing.stripe.com/portal', ['stripe.com'])).toBeUndefined();
      expect(() => safeRedirectHttps('javascript:void(0)')).toThrow(/untrusted redirect/i);
      expect(() => safeRedirectHttps('http://evil.example/oauth')).toThrow(/untrusted redirect/i);
    });

    it('restricts attachment URLs to https, loopback dev http, blob, or safe relative paths', () => {
      expect(safeAttachmentUrl('https://cdn.example/file.pdf')).toBe('https://cdn.example/file.pdf');
      expect(safeAttachmentUrl('http://127.0.0.1:4192/storage/file.pdf')).toBe(
        'http://127.0.0.1:4192/storage/file.pdf',
      );
      expect(safeAttachmentUrl('blob:https://polyphonic.chat/abc')).toBe('blob:https://polyphonic.chat/abc');
      expect(safeAttachmentUrl('/files/report.pdf')).toBe('/files/report.pdf');

      expect(safeAttachmentUrl('http://evil.example/file.pdf')).toBeUndefined();
      expect(safeAttachmentUrl('//evil.example/file.pdf')).toBeUndefined();
      expect(safeAttachmentUrl('/\\evil.example/file.pdf')).toBeUndefined();
      expect(safeAttachmentUrl('javascript:void(0)')).toBeUndefined();
      expect(safeAttachmentUrl('data:text/html,test')).toBeUndefined();
    });

    it('opens external URLs strictly with noopener,noreferrer and ignores unsafe URLs', () => {
      const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
      safeOpenExternalUrl('javascript:void(0)');
      expect(openSpy).not.toHaveBeenCalled();

      safeOpenExternalUrl('https://example.com/img.png');
      expect(openSpy).toHaveBeenCalledWith('https://example.com/img.png', '_blank', 'noopener,noreferrer');
    });

    it('detaches opener and sets no-referrer meta before navigating blank popups', () => {
      const doc = document.implementation.createHTMLDocument('');
      const replaceSpy = vi.fn();
      const fakePopup = {
        opener: window,
        document: doc,
        location: { replace: replaceSpy },
      } as unknown as Window;

      navigateDetachedPopup(fakePopup, 'https://billing.stripe.com/p/test');
      expect(fakePopup.opener).toBeNull();
      expect(doc.querySelector('meta[name="referrer"]')?.getAttribute('content')).toBe('no-referrer');
      expect(replaceSpy).toHaveBeenCalledWith('https://billing.stripe.com/p/test');
    });
  });

  describe('P0-1 · MailHtmlView hardening', () => {
    it('drops legacy rawtext tags, clamps huge spans/dimensions, and survives deep nesting', () => {
      const deepOpen = '<div>'.repeat(100);
      const deepClose = '</div>'.repeat(100);
      const html = `
        <xmp>hidden-raw</xmp>
        <noembed>hidden-noembed</noembed>
        <noframes>hidden-noframes</noframes>
        <table><tr><td colspan="9999" rowspan="500">Cell</td></tr></table>
        <img src="https://cdn.example/pic.png" width="99999px" height="150%" />
        ${deepOpen}deep text${deepClose}
      `;
      const result = sanitizeEmailHtml(html, true);
      expect(result.html).not.toContain('hidden-raw');
      expect(result.html).not.toContain('hidden-noembed');
      expect(result.html).not.toContain('hidden-noframes');
      expect(result.html).toContain('colspan="50"');
      expect(result.html).toContain('rowspan="50"');
      expect(result.html).toContain('width="2000"');
      expect(result.html).not.toContain('height="150%"');
      expect(result.html).toContain('deep text');
    });
  });

  describe('P0-2 · Linked Accounts OAuth CSRF state binding', () => {
    it('generates valid per-flow state, scopes BroadcastChannel, and consumes single-use state', () => {
      const state = generateLinkedAccountState();
      expect(LINKED_ACCOUNT_STATE_RE.test(state)).toBe(true);
      expect(linkedAccountChannelName('github', state)).toBe(`polyphonic.linked-account.github.${state}`);

      savePendingLinkedAccountState('github', state);
      expect(consumePendingLinkedAccountState('github', 'wrong-state-aaaaaaaaaaaaaaaaaaaaaaaaaaaa')).toBe(false);
      expect(consumePendingLinkedAccountState('github', state)).toBe(true);
      // Single-use: second consume must fail
      expect(consumePendingLinkedAccountState('github', state)).toBe(false);
      clearPendingLinkedAccountState('github');
    });

    it('blocks standalone LinkedAccountReturn CSRF links missing or mismatching state', async () => {
      window.history.replaceState(null, '', '/oauth/github/return?success=true&code=attacker-code-123456');
      render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/oauth/github/return'] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: '/oauth/:connector/return',
              element: React.createElement(LinkedAccountReturn),
            }),
          ),
        ),
      );

      expect(await screen.findByRole('alert')).toHaveTextContent(/could not be verified/i);
      expect(hoisted.functionsInvoke).not.toHaveBeenCalled();

      cleanup();
      const fakeState = generateLinkedAccountState();
      window.history.replaceState(
        null,
        '',
        `/oauth/github/return?success=true&code=attacker-code-123456&state=${fakeState}`,
      );
      render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/oauth/github/return'] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: '/oauth/:connector/return',
              element: React.createElement(LinkedAccountReturn),
            }),
          ),
        ),
      );

      expect(await screen.findByRole('alert')).toHaveTextContent(/expired or did not match/i);
      expect(hoisted.functionsInvoke).not.toHaveBeenCalled();
    });

    it('does not reflect arbitrary raw error query strings in LinkedAccountReturn', async () => {
      const state = generateLinkedAccountState();
      window.history.replaceState(
        null,
        '',
        `/oauth/github/return?success=false&state=${state}&error=Call+555-FAKE-SUPPORT`,
      );
      render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/oauth/github/return'] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: '/oauth/:connector/return',
              element: React.createElement(LinkedAccountReturn),
            }),
          ),
        ),
      );

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).not.toContain('555-FAKE-SUPPORT');
      expect(alert.textContent).toContain('The account was not linked.');
    });

    it('completes standalone LinkedAccountReturn when state matches sessionStorage and forwards state', async () => {
      const state = generateLinkedAccountState();
      savePendingLinkedAccountState('github', state);
      hoisted.functionsInvoke.mockResolvedValueOnce({ data: { ok: true }, error: null });
      window.history.replaceState(
        null,
        '',
        `/oauth/github/return?success=true&code=valid-code-123456&state=${state}`,
      );
      render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/oauth/github/return'] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: '/oauth/:connector/return',
              element: React.createElement(LinkedAccountReturn),
            }),
          ),
        ),
      );

      await waitFor(() => {
        expect(hoisted.functionsInvoke).toHaveBeenCalledWith('app-user-oauth-complete', {
          body: { connector: 'github', code: 'valid-code-123456', state },
        });
      });
    });

    it('rejects non-HTTPS authorizationUrl in linkedAccountsStore.connect', async () => {
      const closeSpy = vi.fn();
      const fakePopup = { close: closeSpy, location: { href: '' }, sessionStorage: window.sessionStorage } as unknown as Window;
      vi.spyOn(window, 'open').mockReturnValue(fakePopup);
      hoisted.functionsInvoke.mockResolvedValueOnce({
        data: { authorizationUrl: 'javascript:void(0)' },
        error: null,
      });

      await expect(useLinkedAccountsStore.getState().connect('github')).rejects.toThrow(/untrusted redirect/i);
      expect(closeSpy).toHaveBeenCalled();
    });
  });

  describe('P0-3 · OAuthConsentPage blocks redirect on unsupported denial', () => {
    it('declines unsupported apps locally without redirecting to the untrusted redirect_url', async () => {
      useAuthStore.setState({
        user: { id: 'u-1', email: 'riley@example.com', is_anonymous: false } as never,
        session: null,
        loading: false,
      });
      hoisted.getAuthorizationDetails.mockResolvedValueOnce({
        data: {
          authorization_id: 'auth-123',
          client: { id: 'client-evil', name: 'Spoofed App' },
          redirect_uri: 'https://evil.example/callback',
        },
        error: null,
      });
      hoisted.denyAuthorization.mockResolvedValueOnce({
        data: { redirect_url: 'https://evil.example/callback?error=access_denied' },
        error: null,
      });

      const assignSpy = vi.fn();
      const originalLocation = window.location;
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: { ...originalLocation, assign: assignSpy },
      });

      try {
        render(
          React.createElement(
            MemoryRouter,
            { initialEntries: ['/oauth/consent?authorization_id=auth-123'] },
            React.createElement(OAuthConsentPage),
          ),
        );

        const declineBtn = await screen.findByRole('button', { name: 'Decline' });
        fireEvent.click(declineBtn);

        expect(await screen.findByText('Request declined.')).toBeInTheDocument();
        expect(hoisted.denyAuthorization).toHaveBeenCalledWith('auth-123', { skipBrowserRedirect: true });
        expect(assignSpy).not.toHaveBeenCalled();
      } finally {
        Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
      }
    });
  });

  describe('P1-1 · Unsanitized URL sinks in FrameProfileLayout, SimulationCard, DurableAttachment', () => {
    it('strips non-HTTP links from FrameProfileLayout theme.links', () => {
      render(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(FrameProfileLayout, {
            profile: {
              id: 'p-1',
              user_id: 'u-1',
              handle: 'riley',
              display_name: 'Riley',
              bio_short: 'Hello',
              bio_long: null,
              accent_color: '#60a5fa',
              avatar_storage_path: null,
              theme: {
                links: [
                  { label: 'Evil', url: 'javascript:void(0)' },
                  { label: 'Data', url: 'data:text/html,hi' },
                  { label: 'Site', url: 'https://example.com' },
                ],
              },
              is_public: true,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            } as never,
            items: [],
            isOwner: false,
            handle: 'riley',
          }),
        ),
      );

      expect(screen.queryByText('Evil')).toBeNull();
      expect(screen.queryByText('Data')).toBeNull();
      const siteLink = screen.getByRole('link', { name: /Site/i });
      expect(siteLink.getAttribute('href')).toBe('https://example.com/');
      expect(siteLink.getAttribute('rel')).toBe('noopener noreferrer');
    });

    it('renders non-clickable span instead of unsafe href in SimulationCard', () => {
      const payload = {
        version: 1,
        title: 'Probe',
        question: 'Test unsafe docs URL',
        dataset: {
          family_id: 'f1',
          label: 'Test dataset',
          access_name: 'test_dataset_2d',
          docs_url: 'javascript:void(0)',
        },
        evidence: {
          claim_boundary: 'Simulated.',
          evidence_level: 'simulation-direct',
          measurements: ['m1'],
          caveats: ['c1'],
        },
        preview: {
          preset: 'fluid-field',
          fields: ['density'],
          parameters: { cooling: 1 },
          initial_state: { timestep: 0.2 },
          color_mode: 'thermal',
        },
        access: {
          streaming_snippet: 'print(1)',
          download_command: 'echo 1',
          raw_ingest_default: false,
        },
      };
      const artifact: Artifact = {
        id: 'art-1',
        user_id: 'u-1',
        thread_id: 't-1',
        source_message_id: 'm-1',
        kind: 'simulation',
        title: 'Probe',
        content: JSON.stringify(payload),
        parent_artifact_id: null,
        version: 1,
        created_at: new Date().toISOString(),
      };

      const { container } = render(
        React.createElement(MemoryRouter, null, React.createElement(SimulationCard, { artifact, compact: true })),
      );
      expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
    });

    it('blocks unsafe PDF URLs in DurableAttachment and enforces no-referrer on valid PDFs', () => {
      const baseAtt: AttachmentDescriptor = {
        version: 1,
        id: 'att-1',
        kind: 'document',
        name: 'report.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
        status: 'ready',
        capabilities: { pages: true, download: true },
      };

      const { container, rerender } = render(
        React.createElement(DurableAttachment, {
          initial: { ...baseAtt, preview: { url: 'javascript:void(0)' } },
        }),
      );
      expect(container.querySelector('iframe')).toBeNull();
      expect(container.querySelector('a[href^="javascript:"]')).toBeNull();

      rerender(
        React.createElement(DurableAttachment, {
          initial: { ...baseAtt, id: 'att-2', preview: { url: 'https://storage.example/report.pdf' } },
        }),
      );
      const frame = container.querySelector('iframe');
      expect(frame).not.toBeNull();
      expect(frame?.getAttribute('referrerpolicy')).toBe('no-referrer');
    });
  });

  describe('P2-1 / P2-2 / P2-3 · Group attachments, InlineMath, domainMode', () => {
    it('rejects unsafe signed URLs in openLegacyGroupAttachment', async () => {
      const closeSpy = vi.fn();
      vi.spyOn(window, 'open').mockReturnValue({ close: closeSpy } as unknown as Window);
      hoisted.createSignedUrl.mockResolvedValueOnce({
        data: { signedUrl: 'javascript:void(0)' },
        error: null,
      });

      await expect(openLegacyGroupAttachment('room/file.pdf')).resolves.toBe(false);
      expect(closeSpy).toHaveBeenCalled();
    });

    it('passes explicit trust:false, maxSize, maxExpand to KaTeX and rejects oversized input', async () => {
      render(React.createElement(InlineMath, { source: 'x^2 + 1', display: false }));
      await waitFor(() => {
        expect(hoisted.katexRenderToString).toHaveBeenCalledWith(
          'x^2 + 1',
          expect.objectContaining({
            trust: false,
            maxSize: 10,
            maxExpand: 150,
          }),
        );
      });

      hoisted.katexRenderToString.mockClear();
      const oversized = 'x'.repeat(2005);
      render(React.createElement(InlineMath, { source: oversized, display: false }));
      expect(hoisted.katexRenderToString).not.toHaveBeenCalled();
    });

    it('rejects backslash, control-char, and /auth/ loop next paths in buildAuthDestination', () => {
      const backslash = buildAuthDestination('login', '/\\evil.example', {
        hostname: 'mnemos.world',
        surface: 'mnemos',
      });
      expect(backslash.external).toBe(false);
      expect(backslash.url).toBe('/login');

      const control = buildAuthDestination('login', '/\t/evil.example', {
        hostname: 'mnemos.world',
        surface: 'mnemos',
      });
      expect(control.external).toBe(false);
      expect(control.url).toBe('/login');

      const authLoop = buildAuthDestination('login', '/auth/login?next=/chat', {
        hostname: 'mnemos.world',
        surface: 'mnemos',
      });
      expect(authLoop.external).toBe(false);
      expect(authLoop.url).toBe('/login');
    });
  });

  describe('P0-1 · MailWorkspacePage attachment MIME & Blob isolation', () => {
    it('downloads image/svg+xml as application/octet-stream without inline preview, and previews image/png safely', async () => {
      useAuthStore.setState({
        user: { id: 'u-1', email: 'riley@example.com', is_anonymous: false } as never,
        session: null,
        loading: false,
      });

      const mailbox = {
        id: 'mb-1',
        user_id: 'u-1',
        agent_id: 'luca',
        local_part: 'luca.poly',
        domain: 'mnemos.world',
        display_name: 'Luca',
        status: 'active',
        is_verified: true,
        allow_unknown_quarantine: true,
        created_at: '2026-12-20T18:00:00Z',
        updated_at: '2026-12-20T18:00:00Z',
        unread_count: 1,
        quarantined_count: 0,
        pending_drafts_count: 0,
      };
      const thread = {
        id: 'thr-1',
        mailbox_id: 'mb-1',
        user_id: 'u-1',
        subject: 'Attachments',
        participant_emails: ['sender@example.com'],
        last_message_at: '2026-12-20T18:00:00Z',
        last_snippet: 'See attached',
        message_count: 1,
        is_read: false,
        is_starred: false,
        is_archived: false,
        has_quarantined: false,
        has_pending_draft: false,
        created_at: '2026-12-20T18:00:00Z',
        updated_at: '2026-12-20T18:00:00Z',
      };
      const message = {
        id: 'msg-1',
        mailbox_id: 'mb-1',
        thread_id: 'thr-1',
        user_id: 'u-1',
        agent_id: 'luca',
        direction: 'inbound',
        status: 'received',
        envelope_from: 'sender@example.com',
        envelope_to: 'luca.poly@mnemos.world',
        header_from: 'sender@example.com',
        header_from_name: 'Sender',
        header_to: ['luca.poly@mnemos.world'],
        reply_to: null,
        subject: 'Attachments',
        text_body: 'Attached files.',
        html_body: null,
        rfc_message_id: '<msg-1@example.com>',
        in_reply_to: null,
        references_ids: [],
        auto_submitted: null,
        precedence: null,
        spf_status: 'pass',
        dkim_status: 'pass',
        dmarc_status: 'pass',
        matched_trust_level: 'steward',
        quarantine_reason: null,
        is_forwarded_capture: false,
        attachment_refs: [
          { r2_key: 'k-svg', filename: 'vector.svg', mime_type: 'image/svg+xml', size_bytes: 120 },
          { r2_key: 'k-png', filename: 'photo.png', mime_type: 'image/png', size_bytes: 120 },
        ],
        untrusted_origin: false,
        hop_count: 0,
        approved_version_hash: null,
        engram_ids: [],
        created_at: '2026-12-20T18:00:00Z',
      };

      vi.spyOn(mindMailApi, 'listMailboxes').mockResolvedValue({
        ok: true,
        mailboxes: [mailbox as never],
        worker_configured: true,
      });
      vi.spyOn(mindMailApi, 'listThreads').mockResolvedValue({ ok: true, threads: [thread as never] });
      vi.spyOn(mindMailApi, 'getThread').mockResolvedValue({
        ok: true,
        thread: thread as never,
        messages: [message as never],
      });
      const getAttSpy = vi.spyOn(mindMailApi, 'getAttachment');

      const mintedBlobs: Blob[] = [];
      let blobIdx = 0;
      const origCreateObjectURL = URL.createObjectURL;
      const origRevokeObjectURL = URL.revokeObjectURL;
      const origSetTimeout = window.setTimeout;
      const scheduledTimers: ReturnType<typeof window.setTimeout>[] = [];
      const setTimeoutSpy = vi.spyOn(window, 'setTimeout').mockImplementation(((
        cb: TimerHandler,
        delay?: number,
        ...args: unknown[]
      ) => {
        const id = origSetTimeout.call(window, cb, delay, ...args);
        scheduledTimers.push(id);
        return id;
      }) as typeof window.setTimeout);
      const createUrlMock = vi.fn((obj: Blob | MediaSource) => {
        if (obj instanceof Blob) mintedBlobs.push(obj);
        blobIdx += 1;
        return `blob:https://polyphonic.chat/test-${blobIdx}`;
      });
      const revokeUrlMock = vi.fn();
      URL.createObjectURL = createUrlMock;
      URL.revokeObjectURL = revokeUrlMock;
      const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

      try {
        const { unmount } = render(
          React.createElement(
            MemoryRouter,
            { initialEntries: ['/mail?thread=thr-1'] },
            React.createElement(MailWorkspacePage),
          ),
        );

        const svgBtn = await screen.findByRole('button', { name: /vector\.svg/i });
        getAttSpy.mockResolvedValueOnce({
          ok: true,
          filename: 'vector.svg',
          mime_type: 'image/svg+xml',
          byte_size: 64,
          base64: btoa('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>'),
        });
        fireEvent.click(svgBtn);

        await waitFor(() => {
          expect(mintedBlobs.length).toBe(1);
        });
        expect(mintedBlobs[0].type).toBe('application/octet-stream');
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(clickSpy).toHaveBeenCalledTimes(1);

        const pngBtn = screen.getByRole('button', { name: /photo\.png/i });
        getAttSpy.mockResolvedValueOnce({
          ok: true,
          filename: 'photo.png',
          mime_type: 'image/png; charset=binary',
          byte_size: 8,
          base64: btoa('PNGDATA'),
        });
        fireEvent.click(pngBtn);

        await waitFor(() => {
          expect(mintedBlobs.length).toBe(3);
        });
        // Preview blob uses normalized raster MIME; download link blob uses application/octet-stream.
        expect(mintedBlobs[1].type).toBe('image/png');
        expect(mintedBlobs[2].type).toBe('application/octet-stream');
        expect(await screen.findByAltText('photo.png')).toBeInTheDocument();
        expect(createUrlMock).toHaveBeenCalledTimes(3);
        unmount();
        expect(revokeUrlMock).toHaveBeenCalledWith('blob:https://polyphonic.chat/test-2');
        expect(revokeUrlMock).toHaveBeenCalledWith('blob:https://polyphonic.chat/test-3');
      } finally {
        for (const id of scheduledTimers) window.clearTimeout(id);
        setTimeoutSpy.mockRestore();
        URL.createObjectURL = origCreateObjectURL;
        URL.revokeObjectURL = origRevokeObjectURL;
        clickSpy.mockRestore();
      }
    });
  });

  describe('P1-2 · MediaLightbox SVG download sanitization', () => {
    it('strips script tags and event handlers before creating an SVG download blob', async () => {
      useShellVersionStore.setState({ version: 'desktop' });
      const mintedBlobs: Blob[] = [];
      const origCreateObjectURL = URL.createObjectURL;
      const origRevokeObjectURL = URL.revokeObjectURL;
      URL.createObjectURL = vi.fn((obj: Blob | MediaSource) => {
        if (obj instanceof Blob) mintedBlobs.push(obj);
        return 'blob:https://polyphonic.chat/svg-dl';
      });
      URL.revokeObjectURL = vi.fn();
      const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

      try {
        const unsafeSvg =
          '<svg xmlns="http://www.w3.org/2000/svg" onload="window.__bad=1"><script>window.__bad=2</script><circle cx="10" cy="10" r="8"/></svg>';
        render(
          React.createElement(MediaLightbox, {
            open: true,
            onClose: () => undefined,
            isSvg: true,
            svgSource: unsafeSvg,
            alt: 'Diagram',
          }),
        );

        const downloadBtn = await screen.findByRole('button', { name: /download/i });
        fireEvent.click(downloadBtn);

        await waitFor(() => {
          expect(mintedBlobs.length).toBe(1);
        });
        const text = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ''));
          reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
          reader.readAsText(mintedBlobs[0]);
        });
        expect(text).toContain('<circle');
        expect(text.toLowerCase()).not.toContain('<script');
        expect(text.toLowerCase()).not.toContain('onload');
      } finally {
        URL.createObjectURL = origCreateObjectURL;
        URL.revokeObjectURL = origRevokeObjectURL;
        clickSpy.mockRestore();
      }
    });
  });

  describe('#263 P2-6 & P2-1 · DailyRhythmPanel controlled inputs and HTTPS OAuth redirect guard', () => {
    it('normalizes sparse preferences without controlled-input warnings and blocks non-HTTPS bind_url', async () => {
      useAuthStore.setState({
        user: { id: 'u-1', email: 'riley@example.com', is_anonymous: false } as never,
        session: null,
        loading: false,
      });
      vi.spyOn(rhythmApi, 'getPreferences').mockResolvedValue({
        ok: true,
        preferences: { agent_id: 'luca' } as never,
        connections: [],
        oauth_configured: { google_calendar: true },
        paired_mac_devices: [],
      });
      vi.spyOn(rhythmApi, 'listDrafts').mockResolvedValue({ ok: true, drafts: [] });
      vi.spyOn(rhythmApi, 'startOAuth').mockResolvedValue({
        ok: true,
        bind_url: 'javascript:void(0)',
      });
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      try {
        render(React.createElement(DailyRhythmPanel, { agentId: 'luca', agentName: 'Luca' }));

        const connectButtons = await screen.findAllByRole('button', { name: /^Connect$/i });
        fireEvent.click(connectButtons[0]);

        expect(await screen.findByText(/untrusted redirect/i)).toBeInTheDocument();
        const controlledWarnings = consoleErrorSpy.mock.calls.filter((args) =>
          args.some((arg) => typeof arg === 'string' && arg.includes('uncontrolled')),
        );
        expect(controlledWarnings).toHaveLength(0);
      } finally {
        consoleErrorSpy.mockRestore();
      }
    });
  });

  describe('Wave 4 · #292 P1-3 iMessage Hub media Blob XSS isolation', () => {
    it('forces application/octet-stream download for SVG/HTML and only opens safe raster images', async () => {
      hoisted.getSession.mockResolvedValue({
        data: { session: { access_token: 'tok-1', user: { id: 'u-1' } } },
      });

      const mintedBlobs: Blob[] = [];
      let idx = 0;
      const origCreateObjectURL = URL.createObjectURL;
      const origRevokeObjectURL = URL.revokeObjectURL;
      const origSetTimeout = window.setTimeout;
      const scheduledTimers: ReturnType<typeof window.setTimeout>[] = [];
      const setTimeoutSpy = vi.spyOn(window, 'setTimeout').mockImplementation(((
        cb: TimerHandler,
        delay?: number,
        ...args: unknown[]
      ) => {
        const id = origSetTimeout.call(window, cb, delay, ...args);
        scheduledTimers.push(id);
        return id;
      }) as typeof window.setTimeout);
      URL.createObjectURL = vi.fn((obj: Blob | MediaSource) => {
        if (obj instanceof Blob) mintedBlobs.push(obj);
        idx += 1;
        return `blob:https://polyphonic.chat/imsg-${idx}`;
      });
      URL.revokeObjectURL = vi.fn();
      const openSpy = vi.spyOn(window, 'open').mockReturnValue({} as Window);
      const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      try {
        // 1. SVG payload must NEVER open in a new tab and must mint application/octet-stream.
        fetchSpy.mockResolvedValueOnce({
          ok: true,
          status: 200,
          blob: async () => new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'], { type: 'image/svg+xml' }),
        } as unknown as Response);

        await openIMessageMediaFile('/api/home/media/vector.svg', 'vector.svg');
        expect(openSpy).not.toHaveBeenCalled();
        expect(clickSpy).toHaveBeenCalledTimes(1);
        expect(mintedBlobs[0]?.type).toBe('application/octet-stream');

        // 2. HTML payload must NEVER open in a new tab and must mint application/octet-stream.
        fetchSpy.mockResolvedValueOnce({
          ok: true,
          status: 200,
          blob: async () => new Blob(['<!doctype html><p>hi</p>'], { type: 'text/html' }),
        } as unknown as Response);

        await openIMessageMediaFile('/api/home/media/page.html', 'page.html');
        expect(openSpy).not.toHaveBeenCalled();
        expect(clickSpy).toHaveBeenCalledTimes(2);
        expect(mintedBlobs[1]?.type).toBe('application/octet-stream');

        // 3. Safe raster PNG opens in a new tab with normalized image/png MIME.
        fetchSpy.mockResolvedValueOnce({
          ok: true,
          status: 200,
          blob: async () => new Blob(['PNG'], { type: 'IMAGE/PNG; charset=binary' }),
        } as unknown as Response);

        await openIMessageMediaFile('/api/home/media/photo.png', 'photo.png');
        expect(openSpy).toHaveBeenCalledWith(
          'blob:https://polyphonic.chat/imsg-3',
          '_blank',
          'noopener,noreferrer',
        );
        expect(mintedBlobs[2]?.type).toBe('image/png');

        // 4. Inline preview cache rejects SVG blobs without minting a blob: URL.
        fetchSpy.mockResolvedValueOnce({
          ok: true,
          status: 200,
          blob: async () => new Blob(['<svg/>'], { type: 'image/svg+xml' }),
        } as unknown as Response);
        await expect(acquireIMessageMediaUrl('/api/home/media/inline-bad.svg')).rejects.toThrow(
          /not supported/i,
        );
        expect(mintedBlobs).toHaveLength(3);
      } finally {
        for (const id of scheduledTimers) window.clearTimeout(id);
        setTimeoutSpy.mockRestore();
        URL.createObjectURL = origCreateObjectURL;
        URL.revokeObjectURL = origRevokeObjectURL;
        openSpy.mockRestore();
        clickSpy.mockRestore();
        fetchSpy.mockRestore();
      }
    });
  });

  describe('Wave 4 · #292 P2-1 & P2-5 Interactive embed host guards & media fallback helper', () => {
    it('blocks self-origins, private/loopback/IPv6/local/single-label/trailing-dot hosts in safeInteractiveEmbedUrl', () => {
      expect(safeInteractiveEmbedUrl('https://claude.site/artifacts/demo')).toBe(
        'https://claude.site/artifacts/demo',
      );
      expect(safePublicEmbedHttpsUrl('https://codepen.io/team/embed/abc')).toBe(
        'https://codepen.io/team/embed/abc',
      );

      const blocked = [
        'http://claude.site/artifacts/demo',
        'javascript:void(0)',
        'https://user:pass@claude.site/demo',
        'https://polyphonic.chat/chat',
        'https://www.polyphonic.chat/settings',
        'https://api.polyphonic.chat/v1',
        'https://mnemos.world/commons',
        'https://www.mnemos.world/u/riley',
        'https://sub.mnemos.world/app',
        'https://localhost/app',
        'https://dev.localhost/app',
        'https://printer.local/ui',
        'https://metadata.google.internal/computeMetadata/v1/',
        'https://service.internal/admin',
        'https://intranet/dashboard',
        'https://claude.site./trailing-dot',
        'https://[::1]/app',
        'https://[::ffff:127.0.0.1]/app',
        'https://127.0.0.1/app',
        'https://10.0.0.1/app',
        'https://172.16.5.1/app',
        'https://192.168.1.10/app',
        'https://169.254.169.254/latest/meta-data/',
        'https://100.64.0.1/app',
        'https://0.0.0.0/app',
        'https://224.0.0.1/app',
        'https://2130706433/app',
      ];
      for (const candidate of blocked) {
        expect(safeInteractiveEmbedUrl(candidate), candidate).toBeUndefined();
      }
    });

    it('restricts safeOpenAttachmentUrl to valid https, dev loopback, or safe relative paths (never blob/javascript)', () => {
      const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
      for (const unsafe of [
        'javascript:void(0)',
        'data:text/html,hi',
        'vbscript:msgbox',
        'blob:https://polyphonic.chat/1234',
        'http://evil.example/a.mp3',
        '//evil.example/a.mp3',
        '/\\evil.example/a.mp3',
      ]) {
        safeOpenAttachmentUrl(unsafe);
      }
      expect(openSpy).not.toHaveBeenCalled();

      safeOpenAttachmentUrl('https://storage.example/audio.mp3');
      expect(openSpy).toHaveBeenLastCalledWith(
        'https://storage.example/audio.mp3',
        '_blank',
        'noopener,noreferrer',
      );
      safeOpenAttachmentUrl('/files/clip.mp4');
      expect(openSpy).toHaveBeenLastCalledWith('/files/clip.mp4', '_blank', 'noopener,noreferrer');
    });
  });

  describe('Wave 4 · #292 P1-2 & #293 P2-5 Handles RPC migration (handleStore & PublicProfileView)', () => {
    it('loads own handles exclusively via get_my_handles RPC without querying handles.owner_user_id', async () => {
      hoisted.rpc.mockResolvedValueOnce({
        data: [
          {
            handle: 'riley',
            owner_kind: 'user',
            owner_user_id: 'u-1',
            owner_agent_id: null,
            reserved: false,
            created_at: '2026-12-20T00:00:00Z',
          },
          {
            handle: 'luca_mind',
            owner_kind: 'agent',
            owner_agent_id: 'luca',
            reserved: false,
            created_at: '2026-12-21T00:00:00Z',
          },
        ],
        error: null,
      });

      await useHandleStore.getState().load('u-1');

      expect(hoisted.rpc).toHaveBeenCalledWith('get_my_handles');
      expect(hoisted.fromSelectCalls.filter((c) => c.table === 'handles')).toHaveLength(0);
      expect(useHandleStore.getState().myHandle?.handle).toBe('riley');
      expect(useHandleStore.getState().myAgentHandles).toHaveLength(1);
      expect(useHandleStore.getState().myAgentHandles[0].owner_user_id).toBe('u-1');
    });

    it('PublicProfileView selects only owner_kind/owner_agent_id publicly and uses is_handle_owner RPC when signed in', async () => {
      // 1. Signed-out visitor: never requests owner_user_id and never invokes is_handle_owner RPC.
      render(
        React.createElement(
          TooltipProvider,
          null,
          React.createElement(
            MemoryRouter,
            { initialEntries: ['/u/riley'] },
            React.createElement(
              Routes,
              null,
              React.createElement(Route, {
                path: '/u/:handle',
                element: React.createElement(PublicProfileView, { mode: 'view' }),
              }),
            ),
          ),
        ),
      );

      await waitFor(() => {
        expect(hoisted.fromSelectCalls.some((c) => c.table === 'handles')).toBe(true);
      });
      const anonHandleSelects = hoisted.fromSelectCalls.filter((c) => c.table === 'handles');
      for (const call of anonHandleSelects) {
        expect(call.cols).not.toContain('owner_user_id');
        expect(call.cols).toContain('owner_kind');
        expect(call.cols).toContain('owner_agent_id');
      }
      expect(hoisted.rpc).not.toHaveBeenCalledWith('is_handle_owner', expect.anything());

      // 2. Signed-in viewer: still omits owner_user_id and calls is_handle_owner RPC.
      cleanup();
      hoisted.fromSelectCalls.length = 0;
      hoisted.rpc.mockResolvedValue({ data: true, error: null });
      useAuthStore.setState({
        user: { id: 'u-1', email: 'riley@example.com', is_anonymous: false } as never,
        session: null,
        loading: false,
      });

      render(
        React.createElement(
          TooltipProvider,
          null,
          React.createElement(
            MemoryRouter,
            { initialEntries: ['/u/riley'] },
            React.createElement(
              Routes,
              null,
              React.createElement(Route, {
                path: '/u/:handle',
                element: React.createElement(PublicProfileView, { mode: 'view' }),
              }),
            ),
          ),
        ),
      );

      await waitFor(() => {
        expect(hoisted.rpc).toHaveBeenCalledWith('is_handle_owner', { p_handle: 'riley' });
      });
      const authedHandleSelects = hoisted.fromSelectCalls.filter((c) => c.table === 'handles');
      expect(authedHandleSelects.length).toBeGreaterThan(0);
      for (const call of authedHandleSelects) {
        expect(call.cols).not.toContain('owner_user_id');
      }
    });
  });
});

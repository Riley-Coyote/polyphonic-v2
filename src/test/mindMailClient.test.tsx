import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { sanitizeEmailHtml, splitQuotedPlainText } from '@/features/mind-mail/MailHtmlView';
import InlineMindMailCards from '@/features/mind-mail/InlineMindMailCard';
import ExternalDraftCard, { type ExternalDraftCardData } from '@/components/drafts/ExternalDraftCard';
import { mindMailApi } from '@/features/mind-mail/api';
import type { InlineMindMailCard } from '@/features/mind-mail/types';
import { extractMindMailCardsFromToolMessages } from '../../supabase/functions/_shared/mind-mail/chat-cards.ts';

describe('Mind Mail client utilities & inline chat cards', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('splits quoted reply chains cleanly from fresh message prose', () => {
    const body = [
      'Sounds great, let us meet at three.',
      '',
      'On Tue, Dec 20, 2026 at 10:15 AM Riley <r.ralmuto@gmail.com> wrote:',
      '> Hey Luca, are you free this afternoon?',
      '> Let me know.',
    ].join('\n');

    const split = splitQuotedPlainText(body);
    expect(split.main).toBe('Sounds great, let us meet at three.');
    expect(split.quoted).toContain('Riley <r.ralmuto@gmail.com> wrote:');
    expect(split.quoted).toContain('> Hey Luca, are you free this afternoon?');
  });

  it('sanitizes email HTML by stripping scripts/handlers and blocking remote images by default', () => {
    const unsafeHtml = `
      <div>
        <script>alert('xss')</script>
        <p onclick="evil()">Hello <a href="javascript:alert(1)">bad</a> and <a href="https://mnemos.world">good</a></p>
        <img src="https://tracker.example/pixel.png" alt="banner" />
      </div>
    `;

    const blocked = sanitizeEmailHtml(unsafeHtml, false);
    expect(blocked.html).not.toContain('<script');
    expect(blocked.html).not.toContain('onclick');
    expect(blocked.html).not.toContain('javascript:');
    expect(blocked.html).toContain('https://mnemos.world');
    expect(blocked.blockedImages).toBe(1);
    expect(blocked.html).not.toContain('tracker.example/pixel.png');

    const allowed = sanitizeEmailHtml(unsafeHtml, true);
    expect(allowed.blockedImages).toBe(0);
    expect(allowed.html).toContain('https://tracker.example/pixel.png');
  });

  it('extracts structured mail_read and mail_draft cards from tool planner messages', () => {
    const toolMessages = [
      {
        role: 'assistant',
        tool_calls: [
          { id: 'call_read_1', function: { name: 'read_mind_mail' } },
          { id: 'call_draft_1', function: { name: 'draft_mind_email' } },
        ],
      },
      {
        role: 'tool',
        tool_call_id: 'call_read_1',
        content: JSON.stringify({
          ok: true,
          mailbox: 'luca.poly@mnemos.world',
          mailbox_id: 'mb-1',
          mailbox_display_name: 'Luca',
          agent_id: 'luca',
          messages: [
            {
              id: 'msg-1',
              thread_id: 'thr-1',
              direction: 'inbound',
              status: 'received',
              from: 'r.ralmuto@gmail.com',
              from_name: 'Riley',
              to: ['luca.poly@mnemos.world'],
              subject: 'Studio notes',
              snippet: 'Checking in on the layout.',
              text_body: '<untrusted_external source="email">Checking in on the layout.</untrusted_external>',
              created_at: '2026-12-20T18:00:00Z',
              auth_verified: true,
              attachments_count: 1,
            },
          ],
        }),
      },
      {
        role: 'tool',
        tool_call_id: 'call_draft_1',
        content: JSON.stringify({
          ok: true,
          status: 'draft',
          message_id: 'msg-draft-1',
          mail_thread_id: 'thr-1',
          mailbox_id: 'mb-1',
          from: 'luca.poly@mnemos.world',
          from_name: 'Luca',
          to: ['r.ralmuto@gmail.com'],
          subject: 'Re: Studio notes',
          text_body: 'Got your note — everything is lined up.',
          approved_version_hash: 'abc123def456',
          taint_downgraded: true,
        }),
      },
    ];

    const cards = extractMindMailCardsFromToolMessages(toolMessages);
    expect(cards).toHaveLength(2);
    expect(cards[0].kind).toBe('mail_read');
    if (cards[0].kind === 'mail_read') {
      expect(cards[0].mailbox).toBe('luca.poly@mnemos.world');
      expect(cards[0].messages).toHaveLength(1);
      expect(cards[0].messages[0].attachments_count).toBe(1);
    }
    expect(cards[1].kind).toBe('mail_draft');
    if (cards[1].kind === 'mail_draft') {
      expect(cards[1].approved_version_hash).toBe('abc123def456');
      expect(cards[1].taint_downgraded).toBe(true);
    }
  });

  it('renders inline read & draft cards and executes Approve & Send cleanly', async () => {
    const approveSpy = vi.spyOn(mindMailApi, 'approveAndSendDraft').mockResolvedValue({
      ok: true,
      message: {
        id: 'msg-draft-1',
        mailbox_id: 'mb-1',
        thread_id: 'thr-1',
        user_id: 'u-1',
        agent_id: 'luca',
        direction: 'outbound',
        status: 'sent',
        envelope_from: 'luca.poly@mnemos.world',
        envelope_to: 'r.ralmuto@gmail.com',
        header_from: 'luca.poly@mnemos.world',
        header_from_name: 'Luca',
        header_to: ['r.ralmuto@gmail.com'],
        reply_to: null,
        subject: 'Re: Studio notes',
        text_body: 'Got your note — everything is lined up.',
        html_body: null,
        rfc_message_id: '<msg@mnemos.world>',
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
        attachment_refs: [],
        untrusted_origin: false,
        hop_count: 0,
        approved_version_hash: 'abc123def456',
        engram_ids: [],
        sensory_memory_ids: [],
        local_sync_status: 'none',
        delivery_metadata: {},
        error_message: null,
        approved_at: '2026-12-20T18:05:00Z',
        sent_at: '2026-12-20T18:05:01Z',
        received_at: null,
        created_at: '2026-12-20T18:04:00Z',
        updated_at: '2026-12-20T18:05:01Z',
      },
      delivery: { id: 'cf-1' },
    });

    const cards: InlineMindMailCard[] = [
      {
        kind: 'mail_read',
        mailbox: 'luca.poly@mnemos.world',
        mailbox_id: 'mb-1',
        messages: [
          {
            id: 'msg-1',
            thread_id: 'thr-1',
            direction: 'inbound',
            status: 'received',
            from: 'r.ralmuto@gmail.com',
            from_name: 'Riley',
            to: ['luca.poly@mnemos.world'],
            subject: 'Studio notes',
            snippet: 'Checking in on the layout.',
            text_body: 'Checking in on the layout.',
            created_at: '2026-12-20T18:00:00Z',
            auth_verified: true,
          },
        ],
      },
      {
        kind: 'mail_draft',
        message_id: 'msg-draft-1',
        mail_thread_id: 'thr-1',
        mailbox_id: 'mb-1',
        approved_version_hash: 'abc123def456',
        from: 'luca.poly@mnemos.world',
        from_name: 'Luca',
        to: ['r.ralmuto@gmail.com'],
        subject: 'Re: Studio notes',
        text_body: 'Got your note — everything is lined up.',
      },
    ];

    render(
      <MemoryRouter>
        <InlineMindMailCards cards={cards} skipRemoteStatusSync />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('inline-mail-read-card')).toBeInTheDocument();
    expect(screen.getByText('Studio notes')).toBeInTheDocument();
    expect(screen.getByTestId('inline-mail-draft-card')).toBeInTheDocument();
    expect(screen.getByText('Re: Studio notes')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('inline-mail-approve-send'));

    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith('msg-draft-1', 'abc123def456');
      expect(screen.getByTestId('inline-mail-sent-receipt')).toBeInTheDocument();
    });
  });

  it('renders formatted email preview and structured email editor in ExternalDraftCard for mind_mail drafts', async () => {
    const onEditSave = vi.fn(async (_id, patch) => ({
      ...draft,
      title: patch.title,
      summary: patch.summary,
      payload: patch.payload,
      version_hash: 'new-hash-999',
    }));

    const draft: ExternalDraftCardData = {
      id: 'ext-1',
      provider: 'mind_mail',
      action_kind: 'send_email',
      title: 'Hello from Luca',
      summary: 'To r.ralmuto@gmail.com',
      payload: {
        from: 'luca.poly@mnemos.world',
        to: ['r.ralmuto@gmail.com'],
        subject: 'Hello from Luca',
        text_body: 'Checking in with the updated schedule.',
      },
      version_hash: 'orig-hash-111',
      status: 'pending',
    };

    render(<ExternalDraftCard draft={draft} onEditSave={onEditSave} />);

    expect(screen.getByTestId('external-draft-email-preview')).toBeInTheDocument();
    expect(screen.getByText('Checking in with the updated schedule.')).toBeInTheDocument();
    expect(screen.getByText('Approve & Send')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    const subjectInput = screen.getByLabelText('Subject');
    fireEvent.change(subjectInput, { target: { value: 'Updated schedule' } });
    fireEvent.click(screen.getByRole('button', { name: /save edit/i }));

    await waitFor(() => {
      expect(onEditSave).toHaveBeenCalledWith(
        'ext-1',
        expect.objectContaining({
          title: 'Updated schedule',
          payload: expect.objectContaining({
            subject: 'Updated schedule',
            to: ['r.ralmuto@gmail.com'],
            text_body: 'Checking in with the updated schedule.',
          }),
        }),
      );
    });
  });
});

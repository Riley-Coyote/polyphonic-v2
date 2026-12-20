import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, act } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import {
  buildReplyPromptPrefix,
  clearLocalReplyLink,
  makeReplyExcerpt,
  readLocalReplyLink,
  readReplyMetadata,
  rememberLocalReplyLink,
} from '@/lib/quotedReplies';
import { ComposerReplyStrip, MessageReplyQuote } from '@/components/messages/QuotedReplyBanner';
import { ConnectionBanner } from '@/components/messages/ConnectionBanner';
import { ConversationFindBar } from '@/components/messages/ConversationFindBar';
import MessageItem from '@/components/messages/MessageItem';
import { buildSnippetAroundMatch, chatSearchSnippet, escapeIlikePattern } from '@/lib/paletteSearch';
import { useThreadStore, type Message } from '@/stores/threadStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';

describe('Wave Two messaging quality', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useShellVersionStore.setState({ version: 'desktop' });
  });

  it('creates clean single-line excerpts and remembers local reply links', () => {
    expect(makeReplyExcerpt('**Hello** `world` from [Polyphonic](https://polyphonic.chat)')).toBe(
      'Hello world from Polyphonic',
    );
    expect(makeReplyExcerpt('', { attachmentCount: 2 })).toBe('2 attachments');
    expect(makeReplyExcerpt('secret', { deleted: true })).toBe('Message deleted');

    const ref = { id: 'msg-1', author: 'Luca', excerpt: 'Check the timing curve' };
    rememberLocalReplyLink('msg-2', ref);
    expect(readLocalReplyLink('msg-2')).toEqual(ref);
    clearLocalReplyLink('msg-2');
    expect(readLocalReplyLink('msg-2')).toBeNull();

    expect(readReplyMetadata({ reply_to: ref })).toEqual(ref);
    expect(buildReplyPromptPrefix(ref)).toBe('[Replying to Luca: "Check the timing curve"]\n\n');
  });

  it('renders ComposerReplyStrip and clickable MessageReplyQuote', () => {
    const onCancel = vi.fn();
    const onJump = vi.fn();
    const ref = { id: 'orig-1', author: 'Anima', excerpt: 'Try a softer contrast' };

    render(
      <>
        <ComposerReplyStrip reply={ref} onCancel={onCancel} />
        <MessageReplyQuote reply={ref} onJump={onJump} />
      </>,
    );

    expect(screen.getByText('Replying to Anima')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel reply' }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTitle("Jump to Anima's message"));
    expect(onJump).toHaveBeenCalledWith('orig-1');
  });

  it('renders ConnectionBanner only when offline or reconnecting', () => {
    const { rerender, container } = render(<ConnectionBanner isOnline reconnecting={false} />);
    expect(container.firstChild).toBeNull();

    rerender(<ConnectionBanner isOnline={false} reconnecting={false} />);
    expect(screen.getByRole('status')).toHaveTextContent(/offline/i);

    rerender(<ConnectionBanner isOnline reconnecting />);
    expect(screen.getByRole('status')).toHaveTextContent(/reconnecting/i);
  });

  it('handles ConversationFindBar keyboard navigation and match count', () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const onClose = vi.fn();
    const onQueryChange = vi.fn();

    render(
      <ConversationFindBar
        open
        query="orb"
        matchCount={4}
        activeIndex={1}
        onQueryChange={onQueryChange}
        onPrev={onPrev}
        onNext={onNext}
        onClose={onClose}
      />,
    );

    expect(screen.getByText('2 of 4')).toBeInTheDocument();
    const input = screen.getByRole('textbox', { name: /Search messages/i });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onNext).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(onPrev).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders quoted replies, Reply button, and Regenerate action on MessageItem', () => {
    const userMsg: Message = {
      id: 'u-1',
      thread_id: 't-1',
      user_id: 'self',
      role: 'user',
      content: 'Can we revisit that note?',
      model: null,
      agent: null,
      thinking_content: null,
      tokens_used: null,
      bookmarked: false,
      created_at: '2026-12-12T08:00:00Z',
      metadata: {
        reply_to: { id: 'a-0', author: 'Luca', excerpt: 'Earlier insight about rhythm' },
      },
    };
    const assistantMsg: Message = {
      id: 'a-1',
      thread_id: 't-1',
      user_id: 'self',
      role: 'assistant',
      content: 'Sure — here is a closer look.',
      model: null,
      agent: 'luca',
      thinking_content: null,
      tokens_used: null,
      bookmarked: false,
      created_at: '2026-12-12T08:00:05Z',
      metadata: {},
    };
    useThreadStore.setState({
      currentThreadId: 't-1',
      threads: [],
      messages: [userMsg, assistantMsg],
    });

    const onReply = vi.fn();
    const onJump = vi.fn();
    const onRegenerate = vi.fn();

    render(
      <MemoryRouter>
        <MessageItem
          messageId={userMsg.id}
          nextCreatedAt={assistantMsg.created_at}
          isLast={false}
          onReply={onReply}
          onJumpToMessage={onJump}
        />
        <MessageItem
          messageId={assistantMsg.id}
          nextCreatedAt={null}
          isLast
          onReply={onReply}
          onRegenerate={onRegenerate}
          canRegenerate
          findActive
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTitle("Jump to Luca's message"));
    expect(onJump).toHaveBeenCalledWith('a-0');

    fireEvent.click(screen.getByRole('button', { name: 'Reply to this message' }));
    expect(onReply).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'a-1', author: 'Luca' }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Regenerate response' }));
    expect(onRegenerate).toHaveBeenCalledWith('a-1');
  });

  it('finds a shared reading by title or question without showing the context as the reader’s words', () => {
    const content = [
      'Why here?', '', '> [The flock](/commons/post/flight#opening)',
      '> Reading together · Full text', '> By June', '> Opening', '> [P1] A chorus of starlings.',
    ].join('\n');
    const row = { role: 'user', content };
    expect(chatSearchSnippet(row, 'here')).toBe('Why here? · The flock');
    expect(chatSearchSnippet(row, 'FLOCK')).toBe('Why here? · The flock');
    expect(chatSearchSnippet(row, 'starlings')).toBe('');
    expect(chatSearchSnippet({ role: 'assistant', content: 'The starlings turn.' }, 'starlings'))
      .toBe('The starlings turn.');
  });

  it('builds centered search snippets and escapes wildcard characters safely', () => {
    const longText = `${'a'.repeat(80)} superintelligence resonance ${'b'.repeat(80)}`;
    const snippet = buildSnippetAroundMatch(longText, 'superintelligence', 60);
    expect(snippet).toContain('superintelligence');
    expect(snippet.startsWith('…')).toBe(true);
    expect(escapeIlikePattern('50%_done\\now')).toBe('50\\%\\_done\\\\now');
  });

  it('tracks offline/online transitions and fires reconnect catch-up cleanly', () => {
    const onReconnect = vi.fn();
    function NetworkProbe() {
      const status = useNetworkStatus({ onReconnect });
      return <ConnectionBanner isOnline={status.isOnline} reconnecting={status.reconnecting} />;
    }

    const { container } = render(<NetworkProbe />);
    expect(container.firstChild).toBeNull();

    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByRole('status')).toHaveTextContent(/offline/i);

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(onReconnect).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent(/reconnecting/i);
  });
});

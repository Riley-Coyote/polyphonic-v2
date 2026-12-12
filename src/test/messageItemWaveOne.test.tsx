import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MessageItem from '@/components/messages/MessageItem';
import { useThreadStore, type Message } from '@/stores/threadStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';

describe('MessageItem Wave One UX states', () => {
  const failedUserMessage: Message = {
    id: 'msg-failed-1',
    thread_id: 'thread-1',
    user_id: 'user-1',
    role: 'user',
    content: 'Did this go through?',
    model: null,
    agent: null,
    thinking_content: null,
    tokens_used: null,
    bookmarked: false,
    created_at: '2026-12-12T08:00:00Z',
    metadata: {
      send_failed: true,
      send_error: 'Network offline',
    },
  };

  beforeEach(() => {
    useShellVersionStore.setState({ version: 'desktop' });
    useThreadStore.setState({
      currentThreadId: 'thread-1',
      threads: [],
      messages: [failedUserMessage],
    });
  });

  it('shows Not delivered + Retry on a failed user message and triggers onRetryFailed', () => {
    const onRetryFailed = vi.fn();
    render(
      <MemoryRouter>
        <MessageItem
          messageId={failedUserMessage.id}
          nextCreatedAt={null}
          isLast
          onRetryFailed={onRetryFailed}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(/Not delivered/i);
    expect(screen.getByRole('alert')).toHaveTextContent(/Network offline/i);

    const retryBtn = screen.getByRole('button', { name: /Retry/i });
    fireEvent.click(retryBtn);
    expect(onRetryFailed).toHaveBeenCalledTimes(1);
    expect(onRetryFailed).toHaveBeenCalledWith(failedUserMessage);
  });

  it('exposes a Copy button on the user own message bubble', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(
      <MemoryRouter>
        <MessageItem
          messageId={failedUserMessage.id}
          nextCreatedAt={null}
          isLast
        />
      </MemoryRouter>,
    );

    const copyBtn = screen.getByRole('button', { name: 'Copy message' });
    fireEvent.click(copyBtn);
    expect(writeText).toHaveBeenCalledWith('Did this go through?');
  });
});

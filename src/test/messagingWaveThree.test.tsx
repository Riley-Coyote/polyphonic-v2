import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TapbackBadges, TapbackPicker } from '@/components/messages/TapbackControls';
import { chatScrollKey, groupScrollKey, readConversationScroll, saveConversationScroll } from '@/lib/scrollMemory';
import { claimActiveMedia, pauseActiveMedia } from '@/lib/mediaCoordinator';
import { looksLikeInlineMath } from '@/lib/remarkMathInline';
import { calculateRoomUnreadSummary, type GroupMessage, type GroupRoomMember } from '@/lib/groupRooms';
import MessageItem from '@/components/messages/MessageItem';
import { useThreadStore, type Message } from '@/stores/threadStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';

describe('Wave Three messaging craft & accessibility', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    useShellVersionStore.setState({ version: 'desktop' });
    pauseActiveMedia();
  });

  it('supports arrow-key navigation inside TapbackPicker and opens Who reacted dialog on TapbackBadges', () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <TapbackPicker open align="left" selectedKind={null} onSelect={onSelect} onClose={onClose} />,
    );

    const toolbar = screen.getByRole('toolbar', { name: 'Tapback reactions' });
    const loveBtn = screen.getByRole('button', { name: 'Love' });
    const likeBtn = screen.getByRole('button', { name: 'Like' });
    const questionBtn = screen.getByRole('button', { name: 'Question' });

    loveBtn.focus();
    fireEvent.keyDown(toolbar, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(likeBtn);

    fireEvent.keyDown(toolbar, { key: 'End' });
    expect(document.activeElement).toBe(questionBtn);

    fireEvent.keyDown(toolbar, { key: 'Home' });
    expect(document.activeElement).toBe(loveBtn);

    const onToggle = vi.fn();
    render(
      <TapbackBadges
        placement="inline"
        align="left"
        summaries={[
          {
            kind: 'heart',
            emoji: '❤️',
            label: 'Love',
            count: 2,
            reactedBySelf: true,
            actors: ['You', 'Alex'],
            tooltip: 'You and Alex loved this',
          },
        ]}
        onToggleKind={onToggle}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'See who reacted' }));
    const dialog = screen.getByRole('dialog', { name: 'Who reacted' });
    expect(dialog).toHaveTextContent('You, Alex');
    expect(dialog).toHaveTextContent('Love');
  });

  it('persists and isolates scroll memory per conversation', () => {
    saveConversationScroll(chatScrollKey('t-1'), { top: 420, atBottom: false });
    saveConversationScroll(groupScrollKey('r-1'), { top: 0, atBottom: true });

    expect(readConversationScroll(chatScrollKey('t-1'))).toMatchObject({ top: 420, atBottom: false });
    expect(readConversationScroll(groupScrollKey('r-1'))).toMatchObject({ top: 0, atBottom: true });
    expect(readConversationScroll(chatScrollKey('t-unknown'))).toBeNull();
  });

  it('pauses the previously playing clip when a second media clip starts', () => {
    const firstPause = vi.fn();
    const secondPause = vi.fn();
    const first = { muted: false, paused: false, pause: firstPause } as unknown as HTMLMediaElement;
    const second = { muted: false, paused: false, pause: secondPause } as unknown as HTMLMediaElement;

    claimActiveMedia(first);
    expect(firstPause).not.toHaveBeenCalled();

    claimActiveMedia(second);
    expect(firstPause).toHaveBeenCalledTimes(1);
    expect(secondPause).not.toHaveBeenCalled();
  });

  it('distinguishes genuine inline math from everyday currency strings', () => {
    expect(looksLikeInlineMath('E = mc^2')).toBe(true);
    expect(looksLikeInlineMath('\\frac{a}{b}')).toBe(true);
    expect(looksLikeInlineMath('x')).toBe(true);
    expect(looksLikeInlineMath('100')).toBe(false);
    expect(looksLikeInlineMath('4.99')).toBe(false);
    expect(looksLikeInlineMath('50 and 100')).toBe(false);
  });

  it('tracks unread summaries excluding self messages, respecting mute, and flagging human mentions', () => {
    const member: GroupRoomMember = {
      id: 'm1',
      room_id: 'r1',
      user_id: 'u-self',
      role: 'member',
      state: 'active',
      joined_at: '2026-07-01T10:00:00Z',
      left_at: null,
      last_read_message_id: 'msg-1',
      muted: true,
      can_see_history_before_join: true,
      display_snapshot: { display_name: 'Riley', handle: 'riley' },
      notification_prefs: {},
      created_at: '2026-07-01T10:00:00Z',
      updated_at: '2026-07-01T10:00:00Z',
    };
    const mk = (id: string, sender: string, content: string, createdAt: string): GroupMessage => ({
      id,
      room_id: 'r1',
      sender_user_id: sender,
      sender_agent_owner_user_id: null,
      sender_agent_id: null,
      role: 'user',
      content,
      attachments: [],
      metadata: {},
      reply_to_id: null,
      state: 'visible',
      deleted_at: null,
      created_at: createdAt,
      updated_at: createdAt,
    });

    const summary = calculateRoomUnreadSummary(member, [
      mk('msg-1', 'u-other', 'older read', '2026-07-01T10:01:00Z'),
      mk('msg-2', 'u-self', 'my own message', '2026-07-01T10:02:00Z'),
      mk('msg-3', 'u-other', 'hey @riley check this', '2026-07-01T10:03:00Z'),
    ]);

    expect(summary).toEqual({
      unreadCount: 1,
      muted: true,
      hasUnreadMention: true,
    });
  });

  it('renders Edit action and edited indicator on user MessageItem', () => {
    const editedMsg: Message = {
      id: 'u-edit-1',
      thread_id: 't-1',
      user_id: 'self',
      role: 'user',
      content: 'Updated wording',
      model: null,
      agent: null,
      thinking_content: null,
      tokens_used: null,
      bookmarked: false,
      created_at: '2026-12-12T08:00:00Z',
      metadata: { edited_at: '2026-12-12T08:01:00Z' },
    };
    useThreadStore.setState({ currentThreadId: 't-1', threads: [], messages: [editedMsg] });

    const onEdit = vi.fn();
    render(
      <MemoryRouter>
        <MessageItem messageId={editedMsg.id} nextCreatedAt={null} isLast onEdit={onEdit} />
      </MemoryRouter>,
    );

    expect(screen.getByText(/edited/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit message' }));
    expect(onEdit).toHaveBeenCalledWith(editedMsg);
  });
});

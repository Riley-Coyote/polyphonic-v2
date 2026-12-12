import { beforeEach, describe, expect, it } from 'vitest';
import {
  chatDraftKey,
  clearConversationDraft,
  groupDraftKey,
  readConversationDraft,
  writeConversationDraft,
} from '@/lib/draftStore';

describe('draftStore', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('stores and isolates drafts per chat thread and group room', () => {
    const newChat = chatDraftKey(null);
    const threadA = chatDraftKey('thread-a');
    const threadB = chatDraftKey('thread-b');
    const roomA = groupDraftKey('room-a');

    writeConversationDraft(newChat, 'draft on new chat');
    writeConversationDraft(threadA, 'unfinished reply in thread A');
    writeConversationDraft(roomA, 'note for room A');

    expect(readConversationDraft(newChat)).toBe('draft on new chat');
    expect(readConversationDraft(threadA)).toBe('unfinished reply in thread A');
    expect(readConversationDraft(threadB)).toBe('');
    expect(readConversationDraft(roomA)).toBe('note for room A');
  });

  it('removes a stored draft when cleared or overwritten with blank text', () => {
    const key = chatDraftKey('thread-clear');
    writeConversationDraft(key, 'something typed');
    expect(readConversationDraft(key)).toBe('something typed');

    writeConversationDraft(key, '   \n  ');
    expect(readConversationDraft(key)).toBe('');

    writeConversationDraft(key, 'typed again');
    clearConversationDraft(key);
    expect(readConversationDraft(key)).toBe('');
  });

  it('trims oldest drafts beyond the storage cap while retaining the latest entries', () => {
    for (let i = 0; i < 95; i += 1) {
      writeConversationDraft(chatDraftKey(`t-${i}`), `draft ${i}`);
    }
    expect(readConversationDraft(chatDraftKey('t-94'))).toBe('draft 94');
    expect(readConversationDraft(chatDraftKey('t-80'))).toBe('draft 80');
    const raw = window.localStorage.getItem('polyphonic:drafts:v1');
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw!) as Record<string, unknown>;
    expect(Object.keys(parsed).length).toBeLessThanOrEqual(80);
  });
});

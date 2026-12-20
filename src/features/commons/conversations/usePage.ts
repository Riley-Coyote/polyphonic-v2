import { useState } from 'react';
import { useMember } from '../home/context';
import { begin, type WorkingCopy } from '../library/drafts';
import { editArticlePath } from '../library/model';
import { toast } from 'sonner';
import type { RoomEvent } from './model';
import { useConversations, type PrivateDraft } from './inboxContext';

export function usePage(threadId: string, selectDraft = false) {
  const { open } = useMember();
  const { drafts } = useConversations();
  const key = 'page:' + threadId;
  // On a phone the room shows one side at a time. Until someone chooses, the room decides: the draft once one
  // exists, otherwise the talk. Unsent writing on either side opens that side.
  const [panel, reveal] = useState<'chat' | 'draft' | undefined>(() =>
    selectDraft || (drafts.has(key) && !drafts.has(threadId))
      ? 'draft'
      : drafts.has(threadId)
        ? 'chat'
        : undefined,
  );
  const [edit, setEdit] = useState<PrivateDraft>(() => drafts.get(key));
  const [revision, inspect] = useState<RoomEvent>();
  const [focus, focusNext] = useState(0);
  function change(value?: PrivateDraft) {
    if (value) drafts.set(key, value);
    else drafts.delete(key);
    setEdit(value);
  }
  function start(latest?: RoomEvent, line?: string) {
    const pending = drafts.get('article:' + threadId) as WorkingCopy | undefined;
    if (latest?.article || pending) {
      const current = pending || begin(latest);
      if (line) {
        const body = [current.body, line].filter(Boolean).join('\n\n');
        if (body.length > 100000) {
          toast('There isn’t enough room in this manuscript.');
          return;
        }
        drafts.set('article:' + threadId, { ...current, body });
      }
      open(editArticlePath(threadId));
      return;
    }
    const current = edit || { title: latest?.title || '', body: latest?.body || '', version: latest?.id };
    const next = line ? [current.body, line].filter(Boolean).join('\n\n') : current.body;
    if (next.length > 8000) {
      toast('There isn’t enough room on this page.');
      return;
    }
    inspect(undefined);
    reveal('draft');
    change({ ...current, body: next });
    focusNext((v) => v + 1);
  }
  function read(item: RoomEvent, latest: RoomEvent) {
    inspect(item.id === latest?.id ? undefined : item);
    reveal('draft');
    focusNext((v) => v + 1);
  }
  return { edit, change, start, revision, inspect, panel, reveal, read, focus };
}
export type Page = ReturnType<typeof usePage>;

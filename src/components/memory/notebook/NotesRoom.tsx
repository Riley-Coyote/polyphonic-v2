import { useEffect, useMemo, useRef } from 'react';
import {
  isUnreadNote,
  modelName,
  personName,
  sameModel,
  threads,
  waitingOnYou,
  whenWords,
  type NoteThread,
  type NotebookBundle,
} from '@/lib/mnemos';
import { useVisibleMinute } from './useVisibleMinute';

export interface NotesRoomProps {
  bundle: NotebookBundle;
  selectedItemId?: string | null;
}

/**
 * Notes room: two-way thread layout separated by placement and heading
 * (never a left border rule!). Replies sit on a quiet tonal plate with
 * `-12px` bleed under the opening note. Shows an honest Cloud read-only note
 * since no web reply endpoint exists yet.
 */
export function NotesRoom({ bundle, selectedItemId }: NotesRoomProps) {
  const { life } = bundle;
  const now = useVisibleMinute();
  const threadRefs = useRef<Map<string, HTMLElement>>(new Map());

  const allThreads = useMemo(() => threads(life.notes), [life.notes]);
  const waitingList = useMemo(() => waitingOnYou(allThreads), [allThreads]);
  const waitingIds = useMemo(
    () => new Set(waitingList.map((t) => t.id)),
    [waitingList],
  );
  const restThreads = useMemo(
    () => allThreads.filter((t) => !waitingIds.has(t.id)),
    [allThreads, waitingIds],
  );

  useEffect(() => {
    if (!selectedItemId) return;
    const match = allThreads.find(
      (t) =>
        t.id === selectedItemId || t.notes.some((n) => n.id === selectedItemId),
    );
    const node = match ? threadRefs.current.get(match.id) : null;
    if (node) node.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [allThreads, selectedItemId]);

  const owner = personName(life.identity);
  const agentLabel = life.identity.name || 'The mind';

  const renderThread = (thread: NoteThread) => {
    const highlighted =
      selectedItemId === thread.id ||
      thread.notes.some((n) => n.id === selectedItemId);

    return (
      <article
        key={thread.id}
        ref={(node) => {
          if (node) threadRefs.current.set(thread.id, node);
          else threadRefs.current.delete(thread.id);
        }}
        className="poly-mnemos-thread"
        data-highlighted={highlighted ? 'true' : undefined}
        data-testid={`mnemos-note-thread-${thread.id}`}
      >
        {thread.notes.map((note, idx) => {
          const isAgent = note.author === 'agent';
          const unread = isUnreadNote(note);
          const colleague =
            isAgent &&
            note.model &&
            life.identity.model &&
            !sameModel(note.model, life.identity.model)
              ? modelName(note.model)
              : null;
          const speaker = isAgent
            ? colleague
              ? `${colleague}, a colleague`
              : agentLabel
            : owner === 'you'
              ? 'You'
              : owner;

          const body = (
            <>
              <div className="poly-mnemos-row-meta" style={{ alignItems: 'center' }}>
                <span className="tag" style={{ color: 'var(--ink-1)', fontWeight: 500 }}>
                  {unread ? (
                    <span className="poly-mnemos-unread-dot" aria-label="Unread" />
                  ) : null}
                  {speaker}
                </span>
                {note.at ? <span>{whenWords(note.at, now)}</span> : null}
                {note.kind && note.kind !== 'note' ? <span>{note.kind}</span> : null}
                {note.pinned ? <span>pinned</span> : null}
              </div>
              <p
                className="poly-mnemos-jentry-body"
                style={{
                  marginTop: 6,
                  color: isAgent ? 'var(--ink-1)' : 'var(--ink-2)',
                }}
              >
                {note.text}
              </p>
            </>
          );

          if (idx === 0) {
            return <div key={note.id}>{body}</div>;
          }
          return (
            <div key={note.id} className="poly-mnemos-turn-later">
              {body}
            </div>
          );
        })}
      </article>
    );
  };

  return (
    <div data-testid="mnemos-notes">
      <p className="poly-mnemos-note-k">
        Notes left between conversations.
        {bundle.source !== 'mac'
          ? ' Cloud notes are read-only on the web; two-way replies run inside local Mnemos on your Mac.'
          : ''}
      </p>

      {allThreads.length === 0 ? (
        <p className="poly-mnemos-empty">
          No notes yet. When {agentLabel} leaves a note for you between conversations,
          it appears here.
        </p>
      ) : (
        <>
          {waitingList.length > 0 ? (
            <section style={{ marginBottom: 40 }} aria-label="Waiting on you">
              <h2 className="poly-mnemos-group-label" style={{ marginBottom: 16 }}>
                <span className="poly-mnemos-unread-dot" style={{ marginRight: 0 }} />
                <span>Waiting on you</span>
                <span className="poly-mnemos-group-count">
                  {waitingList.length.toLocaleString('en-US')}
                </span>
              </h2>
              {waitingList.map(renderThread)}
            </section>
          ) : null}

          {restThreads.length > 0 ? (
            <section aria-label={waitingList.length > 0 ? 'Earlier notes' : 'Notes'}>
              {waitingList.length > 0 ? (
                <h2 className="poly-mnemos-group-label" style={{ marginBottom: 16 }}>
                  <span>Earlier</span>
                  <span className="poly-mnemos-group-count">
                    {restThreads.length.toLocaleString('en-US')}
                  </span>
                </h2>
              ) : null}
              {restThreads.map(renderThread)}
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

export default NotesRoom;

import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Edit3, LockKeyhole } from 'lucide-react';
import { Sheet } from '../home/Controls';
import { useMember } from '../home/context';
import { ArticleBody, ArticleTitle } from '../library/Article';
import { categoryNames, editArticlePath, readingTime, wordCount, summary } from '../library/model';
import { formatCommonsTime } from '../format';
import { useAction, useConversations } from './inboxContext';
import { PublicationAction } from '../editions/PublicationAction';
import type { Publication, RoomEvent, Thread } from './model';
import type { Page } from './usePage';
import { WorkLink } from './People';

const RoomMindControls = lazy(() => import('../collaborations/RoomMindControls'));

function Version({ item }: { item: RoomEvent }) {
  const [reading, read] = useState(false);
  return (
    <article aria-live="polite">
      <h3>{item.title}</h3>
      <small>
        {item.by?.name || 'Former member'} ·{' '}
        <time dateTime={item.at} title={new Date(item.at).toLocaleString()}>
          {formatCommonsTime(item.at)}
        </time>
      </small>
      {item.article ? (
        <>
          <p className="cl-room-abstract">{summary(item.article, item.body)}</p>
          <button className="ci-text cl-open-room-article" onClick={() => read(true)}>
            Read draft · {readingTime(wordCount(item.body))}
          </button>
          {reading && (
            <Sheet
              title={categoryNames[item.article.kind] + ' · Room draft'}
              close={() => read(false)}
              className="cl-draft-reader"
              focusInput={false}
            >
              <article className="cl-proof-reading" tabIndex={0}>
                <ArticleTitle title={item.title} article={item.article} />
                <ArticleBody article={item.article} body={item.body} preview />
                <p className="cl-proof-topics">{item.article.topics.join(' · ')}</p>
              </article>
            </Sheet>
          )}
        </>
      ) : (
        <p>{item.body}</p>
      )}
    </article>
  );
}

export function SharedDraft({
  thread,
  latest,
  page,
  publishing,
  review,
}: {
  thread: Thread;
  latest: RoomEvent;
  page: Page;
  publishing?: Publication;
  review: () => void;
}) {
  const { act, busy: sending, error, clear } = useAction();
  const { change, revision, inspect, start, focus } = page;
  const heading = useRef<HTMLInputElement>(null);
  const writing = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLElement>(null);
  // The write resolves before the room refresh. Keep the submitted text
  // in place until the room has a new version that can safely be edited.
  const [saved, markSaved] = useState<Page['edit']>();
  const [slow, showRefresh] = useState(false);
  const [discarding, confirmDiscard] = useState(false);
  const refreshing = !!saved && saved.version === latest?.id;
  const edit = refreshing ? saved : page.edit;
  const busy = sending || refreshing;
  useEffect(() => {
    if (!refreshing) {
      markSaved(undefined);
      showRefresh(false);
      return;
    }
    const timer = window.setTimeout(() => showRefresh(true), 900);
    return () => window.clearTimeout(timer);
  }, [refreshing, saved]);
  const conflict = edit && edit.version !== latest?.id;
  const changed =
    edit && ((latest?.body ?? '') !== edit.body.trim() || (latest?.title ?? '') !== edit.title?.trim());
  const ready = edit?.title?.trim() && edit.body.trim() && !conflict && changed;
  const discard = () => {
    confirmDiscard(false);
    change(undefined);
    clear();
  };
  const { refresh, drafts } = useConversations();
  const { open } = useMember();
  const hasChanges = drafts.has('article:' + thread.id);
  const manuscript = () => open(editArticlePath(thread.id));
  useEffect(() => {
    if (!focus) return;
    confirmDiscard(false);
    if (scroll.current) scroll.current.scrollTop = 0;
    const target = heading.current?.value ? writing.current : heading.current;
    target?.focus({ preventScroll: true });
    if (target) target.setSelectionRange(target.value.length, target.value.length);
  }, [focus]);
  return (
    <aside className="ci-paper" ref={scroll} aria-label="Shared draft">
      <header>
        <h2>Shared draft</h2>
        {latest && !revision && !edit && (
          <button className="ci-text" onClick={() => start(latest)}>
            <Edit3 size={15} />
            {hasChanges
              ? 'Resume writing'
              : publishing?.proposal?.stage === 'published'
                ? 'New edition'
                : latest.article
                  ? 'Edit manuscript'
                  : 'Edit draft'}
          </button>
        )}
      </header>
      {revision ? (
        <>
          <button className="ci-text" onClick={() => inspect(undefined)}>
            <ArrowLeft size={14} />
            Return to current draft
          </button>
          <Version item={revision} />
          <p className="ci-help">Earlier version · Read only</p>
        </>
      ) : edit ? (
        <form
          aria-busy={busy && !slow}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && discarding) {
              confirmDiscard(false);
              writing.current?.focus();
            }
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!ready || busy || discarding) return;
            void act(
              {
                op: 'draft',
                threadId: thread.id,
                title: edit.title.trim(),
                body: edit.body.trim(),
                version: edit.version,
              },
              () => {
                markSaved(edit);
                change(undefined);
              },
            );
          }}
        >
          <input
            ref={heading}
            placeholder="Untitled"
            aria-label="Draft title"
            required
            maxLength={120}
            value={edit.title}
            disabled={busy}
            onFocus={() => confirmDiscard(false)}
            onChange={(e) => change({ ...edit, title: e.target.value })}
          />
          <textarea
            ref={writing}
            placeholder="Begin with a line, an idea, a question…"
            aria-label="Draft text"
            required
            value={edit.body}
            maxLength={8000}
            disabled={busy}
            onFocus={() => confirmDiscard(false)}
            onChange={(e) => change({ ...edit, body: e.target.value })}
          />
          {edit.body.length >= 7800 && (
            <p className="ci-help ci-draft-limit" data-limit={edit.body.length === 8000 || undefined}>
              {8000 - edit.body.length} characters left
            </p>
          )}
          {conflict && (
            <div className="ci-compare">
              <p role="alert">A newer draft was saved. Compare it with your writing above.</p>
              <Version item={latest} />
              <button
                className="ci-text"
                type="button"
                onClick={() => {
                  change({ ...edit, version: latest.id });
                  clear();
                }}
              >
                I’ve compared both. Keep my edits.
              </button>
            </div>
          )}
          {error && !conflict && (
            <p role="alert">
              {error}{' '}
              <button type="button" className="ci-text" onClick={refresh}>
                Check latest
              </button>
            </p>
          )}
          {refreshing && slow ? (
            <footer key="saved" role="status">
              <span className="ci-help">Draft saved.</span>
              <button type="button" className="ci-text" onClick={refresh}>
                Refresh draft
              </button>
            </footer>
          ) : discarding ? (
            <footer className="ci-discard">
              <button type="button" className="ci-text" onClick={() => writing.current?.focus()}>
                Keep editing
              </button>
              <button type="button" className="ch-secondary" onClick={discard}>
                Discard edits
              </button>
            </footer>
          ) : (
            <footer>
              <button
                type="button"
                className="ci-text ci-subdued"
                disabled={busy}
                onClick={() => (changed ? confirmDiscard(true) : discard())}
              >
                {changed ? 'Discard edits' : 'Cancel'}
              </button>
              <button className="ch-primary" disabled={!ready || busy}>
                {busy ? 'Saving…' : 'Save draft'}
              </button>
            </footer>
          )}
        </form>
      ) : latest ? (
        <>
          <Version key={latest.id} item={latest} />
          {!latest.article && (
            <button className="ci-text cl-open-room-article" onClick={manuscript}>
              Turn into an article
            </button>
          )}
        </>
      ) : (
        <div className="ci-blank-page">
          <h3>A first line</h3>
          <p>Start a story, sketch out a project, or leave a question for the next person.</p>
          <button className="ch-secondary" onClick={() => start(latest)}>
            Start a draft
          </button>
          <button className="ci-text cl-open-room-article" onClick={manuscript}>
            {hasChanges ? 'Resume writing' : 'Write for the Library'}
          </button>
        </div>
      )}
      {!edit &&
        !revision &&
        latest &&
        publishing &&
        (latest.article && latest.article.kind !== 'essay' && !latest.article.abstract ? (
          <p className="ci-help">
            Add {latest.article.kind === 'paper' ? 'an abstract' : 'a hypothesis'} before starting a review.
          </p>
        ) : (
          <PublicationAction publishing={publishing} openReview={review} thread={thread} />
        ))}
      {edit && publishing?.proposal?.stage === 'review' && (
        <p className="ci-help">
          Saving changes ends this review. Everyone will need to approve the new version.
        </p>
      )}
      {edit && publishing?.proposal?.stage === 'published' && (
        <p className="ci-help">This starts a new private draft. The published edition stays as it is.</p>
      )}
      {!revision &&
        (!publishing ||
          (!edit && !latest) ||
          (edit && !['review', 'published'].includes(publishing?.proposal?.stage))) && (
          <p className="ci-help ci-lock">
            <LockKeyhole size={13} />
            Only room members can read and edit this draft.
          </p>
        )}
      {!edit && !revision && thread.state === 'active' && (
        <Suspense fallback={null}>
          <RoomMindControls thread={thread} surface="draft" latestDraft={latest} />
        </Suspense>
      )}
      {thread.source && (
        <div className="ci-origin">
          <h3>Started from</h3>
          <WorkLink source={thread.source} large={!edit && !latest} />
        </div>
      )}
    </aside>
  );
}

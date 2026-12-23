import { ArrowUpRight, BookOpen, CircleCheck, FileCheck2, LockKeyhole } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { Publication, RoomEvent, Thread } from '../conversations/model';
import { useConversations } from '../conversations/inboxContext';
import { usePublicSelection } from './usePublicSelection';
import { arrivalFrom } from './PublishedEdition';
import { Go } from '../links';

export function EditionEvent({
  event,
  current,
  review,
  withdrawn,
  thread,
}: {
  event: RoomEvent;
  current: boolean;
  review: () => void;
  withdrawn: boolean;
  thread: Thread;
}) {
  const navigate = useNavigate();
  const { data } = useConversations();
  const who = event.by?.id === data.me.id ? 'You' : event.by?.name || 'A member';
  const published = event.source?.post;
  if (withdrawn) return <p className="ci-milestone">“{event.title}” is no longer public.</p>;
  if (event.body === 'declined publication of')
    return <p className="ci-milestone">Review closed. “{event.title}” stays private.</p>;
  if (!published && !current)
    return (
      <p className="ci-milestone">
        {who} {event.body} “{event.title}”
      </p>
    );
  return (
    <button
      type="button"
      className="ci-revision ce-event"
      onClick={
        published
          ? () => navigate('/commons/post/' + published, { state: arrivalFrom(thread) })
          : review
      }
    >
      {published ? <BookOpen size={17} /> : <FileCheck2 size={17} />}
      <span>
        <strong>{event.title}</strong>
        <small>
          {who} {event.body} · {published ? 'Read' : 'Review'}
        </small>
      </span>
      <ArrowUpRight size={16} />
    </button>
  );
}

export function PublicationAction({
  publishing,
  openReview,
  thread,
}: {
  publishing: Publication;
  openReview: () => void;
  thread: Thread;
}) {
  const navigate = useNavigate();
  const { proposal: p, previous } = publishing;
  const { data } = useConversations();
  const published = p?.stage === 'published';
  const review = p?.stage === 'review';
  usePublicSelection(published && p.available ? p.id : previous?.post);
  const ready = review && p.credits.length === p.approved.length;
  const mine = review && p.publisherId === data.me.id;
  const canSign = review && p.credits.some((c) => c.id === data.me.id) && !p.approved.includes(data.me.id);
  if (published)
    return (
      <div className="ce-release" aria-live="polite">
        {p.available ? (
          <>
            <p>
              <CircleCheck size={15} />
              Edition {p.number} published
            </p>
            <Go
              className="ch-secondary"
              to={'/commons/post/' + p.id}
              go={() => navigate('/commons/post/' + p.id, { state: arrivalFrom(thread) })}
            >
              View published work <ArrowUpRight size={15} />
            </Go>
          </>
        ) : (
          <p>Edition {p.number} is no longer public.</p>
        )}
      </div>
    );
  return (
    <div className="ce-release">
      {review ? (
        <>
          <p role="status">
            <FileCheck2 size={15} />
            {ready ? 'Everyone approved' : p.approved.length + ' of ' + p.credits.length + ' approved'}
          </p>
          <button
            type="button"
            className={canSign || (ready && mine) ? 'ch-primary' : 'ch-secondary'}
            onClick={openReview}
          >
            {ready && mine ? 'Review & publish' : canSign ? 'Review edition' : 'View review'}
          </button>
        </>
      ) : (
        <>
          {publishing.absent ? (
            <p className="ch-consent">
              <LockKeyhole size={13} />
              This draft stays private. An editor is no longer available to approve it.
            </p>
          ) : (
            <>
              <p className="ch-consent">
                <LockKeyhole size={13} />
                {p?.stage === 'changes'
                  ? 'Changes requested. Revise the draft or the credits.'
                  : p?.stage === 'declined'
                    ? 'Publication declined. This version stays private. Revise the writing to start a new review.'
                    : p?.stage === 'cancelled'
                      ? 'Review cancelled. The draft is private.'
                      : 'Private until everyone on the byline approves.'}
              </p>
              {p?.stage !== 'declined' && (
                <button type="button" className="ch-primary" onClick={openReview}>
                  Prepare to publish
                </button>
              )}
            </>
          )}
        </>
      )}
      {previous && (
        <Go className="ci-text ce-previous" to={'/commons/post/' + previous.post}>
          Read edition {previous.number}
          <ArrowUpRight size={14} />
        </Go>
      )}
    </div>
  );
}

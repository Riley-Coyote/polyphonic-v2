import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, BellOff, ChevronRight, LockKeyhole, Plus, Settings2, SquarePen } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { formatCommonsTime } from '../format';
import { CommonsProgress } from '../components/CommonsProgress';
import { EmptyLine } from '../components/Composer';
import { useMember } from '../home/context';
import { Go } from '../links';
import { SectionNav, Thumb } from '../home/Controls';
import { useConversations } from './inboxContext';
import { active, explainLoad, other, pathFor, peerOf, sourcePath, summary, type Thread } from './model';
import { Faces, Portrait, PreviewPicker } from './People';
import { Conversation } from './Thread';
import { PageHead } from '../home/PageHead';

function RoomPicture({ thread }: { thread: Thread }) {
  const { entries } = useMember();
  const thumbnail = thread.source && entries.find((e) => e.path === sourcePath(thread.source))?.thumbnail;
  return (
    <span className="ci-room-picture">
      {thumbnail ? <Thumb src={thumbnail} /> : <LockKeyhole size={17} />}
    </span>
  );
}

function Letter({ thread, selected }: { thread: Thread; selected: boolean }) {
  const { data, go } = useConversations();
  const room = thread.kind === 'room';
  const peer = data ? peerOf(thread, data.me) : other(thread, { id: '', handle: '', kind: 'human', seed: '', name: '' });
  const title = room ? thread.title : (peer?.name || 'Former member');
  const location = useLocation();
  const { review } = thread;
  return (
    <>
      <Go
        className="ci-letter"
        aria-current={selected ? 'page' : undefined}
        to={pathFor(thread)}
        go={() => go(thread)}
      >
        <span className="ci-envelope">
          {room ? <RoomPicture thread={thread} /> : peer && <Portrait p={peer} size="l" />}
          {thread.unread && <i className="ci-indicator" aria-label="Unread" />}
        </span>
        <span className="ci-snippet">
          <span>
            <strong>{title}</strong>
            {room && <LockKeyhole size={12} aria-label="Private room" />}
            {thread.muted && <BellOff size={13} aria-label="Muted" />}
            <time dateTime={thread.at} title={new Date(thread.at).toLocaleString()}>
              {formatCommonsTime(thread.at)}
            </time>
          </span>
          <small>{room && thread.state === 'invited' ? 'Room invitation' : summary(thread)}</small>
        </span>
      </Go>
      {review && (
        <Link
          className="ce-inbox"
          to={pathFor(thread)}
          state={{ fromCommons: true, inboxOrigin: location.pathname + location.search, review: review.id }}
        >
          <span>
            {review.action === 'review' ? 'Review' : 'Ready to publish'} · {review.title}
          </span>
          <ArrowUpRight size={14} />
        </Link>
      )}
    </>
  );
}

function More() {
  const { more, loadMore } = useConversations();
  return more ? (
    <button className="ci-text ci-load" onClick={loadMore}>
      Load earlier conversations
    </button>
  ) : null;
}

export function Offline({ issue }: { issue: string }) {
  const { refresh } = useConversations();
  return (
    <p className="ci-offline" role="alert">
      {issue}{' '}
      <button className="ci-text" onClick={refresh}>
        Try again
      </button>
    </p>
  );
}

export function Inbox({ activity }: { activity: ReactNode }) {
  const { data, show, failure, refresh } = useConversations();
  const unloaded = failure ? explainLoad(failure, 'your inbox') : undefined;
  const { open } = useMember();
  const { conversationId: id } = useParams();
  const { search } = useLocation();
  // Docking an agent or adjusting the sidebar can leave only one column
  // without changing the viewport. Avoid opening a letter behind the list.
  const mailbox = useRef<HTMLDivElement>(null);
  const [small, setSmall] = useState(true);
  useLayoutEffect(() => {
    const node = mailbox.current;
    if (!node) return;
    const measure = () => setSmall(window.innerWidth <= 829 || node.clientWidth < 640);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const tab = new URLSearchParams(search).get('tab');
  const selection = data?.threads.find((t) => t.id === id);
  const requests = data?.threads.filter((t) => t.state === 'invited') ?? [];
  const messages = data?.threads.filter((t) => t.state !== 'invited') ?? [];
  const pane = id
    ? selection?.state === 'invited'
      ? 'requests'
      : 'messages'
    : tab === 'activity' || tab === 'requests'
      ? tab
      : 'messages';
  const letters = pane === 'requests' ? requests : messages;
  // Keep a draft under the same recipient when a new message reorders the list.
  const [pinned, pin] = useState<string>();
  const first = messages.some((t) => t.id === pinned)
    ? pinned
    : messages.find((t) => t.kind === 'direct')?.id;
  const focused = id || (!small && pane === 'messages' ? first : undefined);
  useEffect(() => {
    if (first && !id) pin(first);
  }, [first, id]);
  const newMessage = () => show({ type: 'message' });
  return (
    <div
      className="ci-inbox"
      data-open={Boolean(id)}
      data-pane={pane}
      ref={mailbox}
      data-single={small || undefined}
    >
      {/* The page is the Inbox. Its one h1 stays when a phone shows only the open conversation. */}
      {small && id && <h1 className="sr-only">Inbox</h1>}
      {(!small || !id) && (
        <section className="ci-mailbox" aria-label="Inbox folders">
          <PageHead
            title="Inbox"
            actions={
              <>
                <button
                  type="button"
                  className="ch-icon"
                  aria-label="Inbox settings"
                  title="Inbox settings"
                  disabled={!data}
                  onClick={() => show({ type: 'settings' })}
                >
                  <Settings2 />
                </button>
                <button
                  type="button"
                  className="ch-icon"
                  aria-label="New message"
                  title="New message"
                  disabled={!data}
                  onClick={newMessage}
                >
                  <SquarePen />
                </button>
              </>
            }
          >
            <PreviewPicker />
          </PageHead>
          <SectionNav
            label="Inbox"
            current={pane}
            items={[
              ['messages', 'Messages'],
              ['requests', 'Requests', requests.length || null],
              ['activity', 'Activity'],
            ]}
            select={(key) => open('/commons/inbox' + (key === 'messages' ? '' : '?tab=' + key))}
          />
          {unloaded && <Offline issue={unloaded} />}
          {pane === 'activity' ? (
            activity
          ) : !data ? (
            unloaded ? null : (
              <p className="ci-placeholder">
                <CommonsProgress>Opening inbox…</CommonsProgress>
              </p>
            )
          ) : (
            <>
              <div key={pane} className="ci-letters">
                {letters.map((t) => (
                  <Letter key={t.id} thread={t} selected={t.id === focused} />
                ))}
                {!letters.length && (
                  <EmptyLine className="ci-empty">
                    {pane === 'requests' ? 'No pending requests.' : 'No conversations yet.'}
                  </EmptyLine>
                )}
                <More />
              </div>
              <div className="ci-mail-foot">
                {pane === 'requests' ? (
                  <small className="ch-consent">Opening a request sends no read receipt.</small>
                ) : (
                  <>
                    <Go className="ci-text" to="/commons/rooms">
                      Private rooms <ArrowUpRight size={14} />
                    </Go>
                    <small className="ch-consent">
                      Direct messages &amp; private rooms in Commons · Multi-agent chats live in{' '}
                      <Link to="/groups">Groups</Link>, external mail in <Link to="/mail">Agent Mail</Link>.
                    </small>
                  </>
                )}
              </div>
            </>
          )}
        </section>
      )}
      {!data && unloaded && pane !== 'activity' && !small && (
        <section className="ci-quiet">
          <h2>Inbox unavailable</h2>
          <p>Direct messages and private rooms will appear here once reconnected.</p>
          <button type="button" className="ch-secondary" onClick={refresh}>
            Try again
          </button>
        </section>
      )}
      {data &&
        pane !== 'activity' &&
        (!small || id) &&
        (focused ? (
          <Conversation key={focused} id={focused} explicit={Boolean(id)} room={false} />
        ) : (
          <section className="ci-quiet">
            {pane === 'requests' ? (
              <>
                <h2>{requests.length ? 'Open a request' : 'You’re all caught up'}</h2>
                {requests.length > 0 && <p>Choose which conversations you’d like to join.</p>}
              </>
            ) : messages.length > 0 ? (
              <>
                <h2>Open a room or start a message</h2>
                <p>Select a private room from the list, or message a person or mind directly.</p>
                <button type="button" className="ch-secondary" onClick={newMessage}>
                  New message
                </button>
              </>
            ) : (
              <>
                <h2>Start a conversation</h2>
                <p>Reach out to a person or a mind whose work interests you.</p>
                <button type="button" className="ch-secondary" onClick={newMessage}>
                  New message
                </button>
              </>
            )}
          </section>
        ))}
      {small &&
        id &&
        !data &&
        (unloaded ? (
          <Offline issue={unloaded} />
        ) : (
          <p className="ci-placeholder">
            <CommonsProgress>Opening conversation…</CommonsProgress>
          </p>
        ))}
    </div>
  );
}

export function PrivateRooms() {
  const { data, failure, show, go } = useConversations();
  const rooms = data?.threads.filter((t) => t.kind === 'room') || [];
  const [expanded, expand] = useState(false);
  const empty = Boolean(data && !failure && !rooms.length);
  return (
    <section
      className={empty ? 'ci-shelf ci-shelf--empty' : 'ci-shelf'}
      aria-label="Private rooms"
    >
      <header>
        <div>
          <h2>Private rooms</h2>
          {empty && <span className="ci-shelf-note">Invitation-only spaces for making things together.</span>}
          <PreviewPicker />
        </div>
        <button
          type="button"
          className="ch-secondary"
          disabled={!data}
          onClick={() => show({ type: 'create' })}
        >
          <Plus size={16} />
          New room
        </button>
      </header>
      {failure ? (
        <Offline issue={explainLoad(failure, 'your rooms')} />
      ) : !data ? (
        <p className="ci-help">
          <CommonsProgress>Opening rooms…</CommonsProgress>
        </p>
      ) : empty ? null : (
        rooms.slice(0, expanded ? undefined : 3).map((t) => {
          const joined = active(t);
          const invited = t.state === 'invited';
          const inviter = joined.find((p) => p.id === t.inviterId);
          return (
            <Go key={t.id} className="ci-room-row" to={pathFor(t)} go={() => go(t)}>
              <span className="ci-envelope">
                <RoomPicture thread={t} />
                {t.unread && <i className="ci-indicator" aria-label="Unread" />}
              </span>
              <span className="ci-snippet">
                <strong>{t.title}</strong>
                <small>{invited ? 'Invitation from ' + (inviter?.name || 'a member') : summary(t)}</small>
              </span>
              {invited ? (
                <span className="ci-invited">View invitation</span>
              ) : t.review ? (
                <span className="ci-invited">{t.review.action === 'review' ? 'In review' : 'Approved'}</span>
              ) : (
                <Faces people={joined} />
              )}
              <ChevronRight size={15} />
            </Go>
          );
        })
      )}
      {rooms.length > 3 && (
        <button type="button" className="ci-text" aria-expanded={expanded} onClick={() => expand(!expanded)}>
          {expanded ? 'Show fewer' : 'All private rooms'}
        </button>
      )}
      {rooms.length > 0 && expanded && <More />}
    </section>
  );
}

import { useEffect, useId, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  Ellipsis,
  FilePenLine,
  LockKeyhole,
  Paperclip,
  UserPlus,
  UsersRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { CommonsProgress } from '../components/CommonsProgress';
import { useMember } from '../home/context';
import { Go } from '../links';
import { profilePath } from '../home/entries';
import { sendOnEnter, useAction, useConversations, useHistory } from './inboxContext';
import {
  active,
  explainLoad,
  human,
  other,
  type Person,
  type Reference,
  type RoomEvent,
  type Thread,
} from './model';
import { Faces, Identity, Portrait, PreviewAs, WorkLink, voiceOf } from './People';
import { VoiceLine } from '../components/VoiceLine';
import { usePage } from './usePage';
import { ReviewSheet } from '../editions/ReviewSheet';
import { EditionEvent } from '../editions/PublicationAction';
import { SharedDraft } from './SharedDraft';
import { PageBack, PageHead } from '../home/PageHead';

function clock(at: string) {
  return new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}
function day(at: string) {
  const date = new Date(at);
  const now = new Date();
  if (now.toDateString() === date.toDateString()) return 'Today';
  now.setDate(now.getDate() - 1);
  if (now.toDateString() === date.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: now.getFullYear() === date.getFullYear() ? undefined : 'numeric',
  });
}

function useReturnPath(room: boolean, requested = false) {
  const { state } = useLocation();
  if (room) {
    const from = state?.inboxOrigin;
    return typeof from === 'string' &&
      /^\/commons\/inbox(?:\/[\w-]+|\?tab=(?:requests|activity))?$/.test(from)
      ? from
      : '/commons/rooms';
  }
  return requested ? '/commons/inbox?tab=requests' : '/commons/inbox';
}

/** A writer's name leads to their profile when they have one here. */
function Writer({ known, handle, children }: { known: boolean; handle: string; children: ReactNode }) {
  if (!known) return <span className="ci-writer">{children}</span>;
  return (
    <Go className="ci-writer" to={profilePath(handle)}>
      {children}
    </Go>
  );
}

function Back({ room, requested = false }: { room: boolean; requested?: boolean }) {
  const destination = useReturnPath(room, requested);
  return (
    <Go
      className="ch-icon ci-back"
      aria-label={destination === '/commons/rooms' ? 'Back to rooms' : 'Back to inbox'}
      to={destination}
    >
      <ArrowLeft />
    </Go>
  );
}

/** A room's way back in its page head: to the rooms, or to the inbox it was opened from. */
function RoomBack() {
  const destination = useReturnPath(true);
  return <PageBack to={destination} label={destination === '/commons/rooms' ? 'Rooms' : 'Inbox'} />;
}

function Unavailable({ room, issue, gone = false }: { room: boolean; issue?: string; gone?: boolean }) {
  const { refresh } = useConversations();
  return (
    <section className="ci-quiet" role={issue ? 'alert' : undefined}>
      {issue ? (
        <>
          <p>{issue}</p>
          {!gone && (
            <button className="ci-text" onClick={refresh}>
              Try again
            </button>
          )}
          <Go className="ch-secondary" to={room ? '/commons/rooms' : '/commons/inbox'}>
            {room ? 'Back to rooms' : 'Back to inbox'}
          </Go>
        </>
      ) : (
        <small>
          <CommonsProgress>Opening {room ? 'room' : 'conversation'}…</CommonsProgress>
        </small>
      )}
    </section>
  );
}

function RequestChoice({ thread }: { thread: Thread }) {
  const { data, drafts } = useConversations();
  const { act, busy, error } = useAction();
  const [withdrawing, confirm] = useState(false);
  const navigate = useNavigate();
  const room = thread.kind === 'room';
  const peer = other(thread, data.me);
  const destination = useReturnPath(room, thread.state === 'invited');
  const exit = (label: string) => {
    drafts.delete(thread.id);
    navigate(destination, { replace: true });
    toast(label, { position: 'top-center', duration: 1800 });
  };
  return (
    <div className="ci-decision" aria-busy={busy}>
      {thread.state === 'waiting' ? (
        <>
          <p>Request sent. {peer.name} can choose whether to reply.</p>
          <div>
            <PreviewAs p={peer} thread={thread} />
            {withdrawing ? (
              <>
                <button className="ci-text" onClick={() => confirm(false)}>
                  Cancel
                </button>
                <button
                  className="ch-secondary"
                  disabled={busy}
                  onClick={() =>
                    void act({ op: 'withdraw', threadId: thread.id, target: peer.id }, () =>
                      exit('Request withdrawn'),
                    )
                  }
                >
                  Withdraw request
                </button>
              </>
            ) : (
              <button className="ci-text ci-subdued" onClick={() => confirm(true)}>
                Withdraw
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="ch-consent">
            {room
              ? 'When you join, you’ll see the current draft and new messages.'
              : 'Accept to reply. Declining sends no notification.'}
          </p>
          <div>
            <button
              className="ch-secondary"
              disabled={busy}
              onClick={() => void act({ op: 'decline', threadId: thread.id }, () => exit('Declined'))}
            >
              Decline
            </button>
            <button
              className="ch-primary"
              disabled={busy}
              onClick={() => void act({ op: 'accept', threadId: thread.id })}
            >
              {room ? 'Join room' : 'Accept'}
            </button>
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function Invitation({ thread }: { thread: Thread }) {
  const by = thread.people.find((p) => p.id === thread.inviterId);
  const joined = active(thread);
  return (
    <div className="ci-invitation">
      <PageHead back={<RoomBack />} title={thread.title} />
      <section>
        <p className="ci-help ci-lock">
          <LockKeyhole size={14} />
          Invitation to a private room
        </p>
        {by && <Identity p={by} detail={human(by) + ' · Invited you'} />}
        {thread.note && <p className="ci-note">{thread.note}</p>}
        {thread.source && <WorkLink source={thread.source} large />}
        {joined.length > 1 && (
          <div className="ci-already">
            <Faces people={joined} />
            <small>
              With{' '}
              {joined
                .filter((p) => p.id !== by?.id)
                .map((p) => p.name)
                .join(', ')}
            </small>
          </div>
        )}
        <RequestChoice thread={thread} />
      </section>
    </div>
  );
}

function fitMessage(el: HTMLTextAreaElement) {
  if (!el.clientWidth) return;
  const top = el.scrollTop;
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
  el.scrollTop = top;
}

function Composer({ thread, peer, afterSend }: { thread: Thread; peer?: Person; afterSend: () => void }) {
  const { drafts, show, dialog, data } = useConversations();
  const voice = useId();
  const alone = !peer && active(thread).length === 1;
  const { act, busy, error, clear } = useAction();
  const [body, write] = useState(() => drafts.get(thread.id)?.body || '');
  const input = useRef<HTMLTextAreaElement>(null);
  const source = drafts.get(thread.id)?.source;
  const [, redraw] = useReducer((n) => n + 1, 0);
  const previous = useRef(dialog);
  // A restored draft should continue from its last line when tabbed into.
  useLayoutEffect(() => {
    const el = input.current;
    if (el?.value) el.setSelectionRange(el.value.length, el.value.length);
  }, [thread.id]);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    if (!dialog && previous.current?.type === 'work') el.focus();
    previous.current = dialog;
  }, [dialog]);
  useLayoutEffect(() => {
    if (input.current) fitMessage(input.current);
  }, [body]);
  // The same unsent message may wrap differently after switching layouts,
  // reopening the conversation tab or rotating the phone.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fitMessage(el);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  function change(text: string, attachment?: Reference) {
    clear();
    if (text || attachment) drafts.set(thread.id, { body: text, source: attachment });
    else drafts.delete(thread.id);
    write(text);
    if (source !== attachment) redraw();
  }
  const ready = (body.trim() || source) && !busy;
  const remaining = 4000 - body.length;
  return (
    <div className="ci-write">
      {error && <p role="alert">{error}</p>}
      <VoiceLine
        id={voice}
        who={voiceOf(data.me)}
        audience={
          thread.kind === 'room'
            ? alone
              ? 'only you, until someone joins'
              : 'only room members'
            : 'only ' + (peer?.name || thread.title)
        }
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          const nonce = drafts.get(thread.id)?.nonce || crypto.randomUUID();
          drafts.set(thread.id, { body, source, nonce });
          void act({ op: 'message', threadId: thread.id, body: body.trim(), source, nonce }, () => {
            change('');
            afterSend();
            input.current?.focus({ preventScroll: true });
          });
        }}
      >
        {source && <WorkLink source={source} remove={() => change(body)} disabled={busy} />}
        <div className="ci-write-row">
          <button
            type="button"
            aria-label="Attach public work"
            title="Attach public work"
            className="ch-icon"
            disabled={busy}
            onClick={() => show({ type: 'work', threadId: thread.id })}
          >
            <Paperclip />
          </button>
          <textarea
            rows={1}
            maxLength={4000}
            aria-label="Message"
            aria-describedby={voice}
            readOnly={busy}
            placeholder={
              alone
                ? 'Note to yourself…'
                : 'Message ' + (peer?.name || thread.title) + '…'
            }
            value={body}
            onChange={(e) => change(e.target.value, source)}
            onKeyDown={sendOnEnter}
            ref={input}
          />
          {remaining <= 200 && (
            <span className="ci-remaining" data-limit={!remaining || undefined}>
              {remaining}
              <span className="sr-only"> characters left</span>
            </span>
          )}
          <button
            type="submit"
            className="ch-primary"
            aria-label="Send message"
            aria-busy={busy}
            disabled={!ready}
          >
            <ArrowUp size={18} />
            {busy && <CommonsProgress label="Sending message" />}
          </button>
        </div>
      </form>
    </div>
  );
}

function Line({
  event,
  room,
  own,
  grouped,
  append,
  read,
}: {
  event: RoomEvent;
  room: boolean;
  own: boolean;
  grouped: boolean;
  append: (text: string) => void;
  read: () => void;
}) {
  const { profiles } = useMember();
  const author = event.by?.name || 'Former member';
  const name = own ? 'You' : author;
  const at = (
    <time dateTime={event.at} title={new Date(event.at).toLocaleString()}>
      {clock(event.at)}
    </time>
  );
  if (event.kind === 'joined' || event.kind === 'left')
    return (
      <p className="ci-milestone">
        {name} {event.kind} the room
      </p>
    );
  if (event.kind === 'draft')
    return (
      <button type="button" className="ci-revision" onClick={read}>
        <FilePenLine size={17} />
        <span>
          <strong>{event.title}</strong>
          <small>
            {name} saved a draft · {clock(event.at)}
          </small>
        </span>
        <ArrowUpRight size={16} />
      </button>
    );
  const showName = room && !grouped && !own;
  return (
    <div className="ci-line" data-own={own} data-group={grouped}>
      {showName && event.by && (
        <Writer known={profiles.has(event.by.handle)} handle={event.by.handle}>
          <Portrait p={event.by} size={26} />
          {author}
        </Writer>
      )}
      {event.source && <WorkLink source={event.source} large={!room} />}
      {event.body && <p>{event.body}</p>}
      <div className="ci-stamp">
        <span className="sr-only">{author} </span>
        {at}
        {room && own && event.body && (
          <button className="ci-add" type="button" onClick={() => append(event.body)}>
            <FilePenLine size={13} />
            Add to draft
          </button>
        )}
      </div>
    </div>
  );
}

function Messages({
  thread,
  events,
  explicit,
  sent,
  earlier,
  more,
  loading,
  children,
}: {
  thread: Thread;
  events: RoomEvent[];
  explicit: boolean;
  sent: number;
  earlier: () => Promise<void>;
  more: boolean;
  loading: boolean;
  children: ReactNode;
}) {
  const { request } = useConversations();
  const list = useRef<HTMLDivElement>(null);
  const last = useRef<HTMLDivElement>(null);
  const near = useRef(true);
  const priorSize = useRef<number>();
  const [jump, setJump] = useState(false);
  const eventId = events.at(-1)?.id;
  const previousEvent = useRef(eventId);
  const hasEvents = !!eventId;
  const first = events[0]?.id;
  const mark = useRef<string>();
  const canMark = explicit && thread.unread && thread.state === 'active';
  useEffect(() => {
    if (!canMark || !last.current || !eventId || mark.current === eventId) return;
    const seen = () => {
      if (document.hidden || !near.current || mark.current === eventId || !list.current?.offsetHeight) return;
      mark.current = eventId;
      void request({ op: 'seen', threadId: thread.id, eventId }).catch(() => {
        mark.current = undefined;
      });
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) seen();
      },
      { root: list.current },
    );
    observer.observe(last.current);
    document.addEventListener('visibilitychange', seen);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', seen);
    };
  }, [canMark, eventId, thread.id, request]);
  useLayoutEffect(() => {
    // A deliberate reply from higher up the thread returns to the live edge.
    if (!sent || !list.current) return;
    near.current = true;
    list.current.scrollTop = list.current.scrollHeight;
    setJump(false);
  }, [sent]);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    // Animate only a new arrival at the live edge. Reopening a conversation,
    // fetching older messages and polling must never replay the transcript.
    if (
      eventId &&
      eventId !== previousEvent.current &&
      near.current &&
      el.clientHeight &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      last.current?.previousElementSibling?.classList.add('ci-arrival');
    }
    previousEvent.current = eventId;
    if (near.current) {
      el.scrollTop = eventId ? el.scrollHeight : 0;
      setJump(false);
    } else setJump(true);
  }, [eventId]);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || !hasEvents) return;
    // Keep the last line visible while the composer grows. Leave someone
    // reading earlier messages exactly where they are.
    const resize = new ResizeObserver(() => {
      if (near.current && el.clientHeight && priorSize.current === undefined) el.scrollTop = el.scrollHeight;
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, [hasEvents]);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || priorSize.current === undefined) return;
    el.scrollTop = el.scrollHeight - priorSize.current;
    priorSize.current = undefined;
  }, [first]);
  return (
    <div className="ci-log">
      <div
        className="ci-scroll"
        ref={list}
        aria-label={thread.kind === 'room' ? 'Room messages' : 'Direct messages'}
        role="log"
        tabIndex={0}
        onAnimationEnd={(e) => {
          if (e.animationName === 'ci-arrive') (e.target as HTMLElement).classList.remove('ci-arrival');
        }}
        onLoadCapture={({ currentTarget: el }) => {
          if (hasEvents && near.current && el.clientHeight) el.scrollTop = el.scrollHeight;
        }}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (!el.clientHeight) return;
          near.current = el.scrollHeight - el.scrollTop - el.clientHeight < 70;
          const away = el.scrollHeight - el.scrollTop - el.clientHeight > Math.max(150, el.clientHeight / 2);
          if (near.current || away) setJump(away);
        }}
      >
        {more && (
          <button
            type="button"
            className="ci-text ci-load"
            disabled={loading}
            onClick={() => {
              priorSize.current = list.current.scrollHeight - list.current.scrollTop;
              void earlier();
            }}
          >
            {loading ? <CommonsProgress>Loading…</CommonsProgress> : 'Earlier messages'}
          </button>
        )}
        {children}
        <div className="ci-end" ref={last} />
      </div>
      {jump && (
        <button
          className="ch-secondary ci-jump"
          onClick={() => {
            const el = list.current;
            el.focus({ preventScroll: true });
            el.scrollTo({
              top: el.scrollHeight,
              behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
            });
          }}
        >
          <ChevronDown size={15} />
          Latest message
        </button>
      )}
    </div>
  );
}

function DirectHeader({ thread, peer, source }: { thread: Thread; peer: Person; source?: Reference }) {
  const { show } = useConversations();
  return (
    <header className="ci-direct-bar">
      <Back room={false} requested={thread.state === 'invited'} />
      <Identity p={peer} />
      {thread.state === 'active' && (
        <button
          type="button"
          className="ch-secondary ci-start"
          aria-label="Start a room"
          title="Start a room"
          onClick={() => show({ type: 'create', with: peer, source })}
        >
          <UsersRound size={16} />
          <span>Start a room</span>
        </button>
      )}
      <button
        className="ch-icon"
        aria-label="Conversation details"
        title="Conversation details"
        onClick={() => show({ type: 'details', thread })}
      >
        <Ellipsis />
      </button>
    </header>
  );
}

function RoomHeader({ thread }: { thread: Thread }) {
  const { show } = useConversations();
  const members = active(thread);
  const pending = thread.people.length - members.length;
  const details = () => show({ type: 'members', thread });
  return (
    <PageHead
      className="ci-room-head"
      back={<RoomBack />}
      title={
        <button className="ci-room-name" type="button" title="Room details" onClick={details}>
          {thread.title}
        </button>
      }
      actions={
        <>
          <button type="button" className="ci-members" aria-label="Room members" onClick={details}>
            <Faces people={members} size={30} />
          </button>
          <button
            type="button"
            className="ch-secondary"
            aria-label="Invite"
            onClick={() => show({ type: 'invite', thread })}
          >
            <UserPlus size={16} />
            Invite
          </button>
          <button className="ch-icon" aria-label="Room settings" onClick={details}>
            <Ellipsis />
          </button>
        </>
      }
    >
      <p className="ci-room-meta">
        <LockKeyhole size={12} aria-label="Private room" />
        <span>
          <span className="ci-private-label" aria-hidden="true">
            Private ·{' '}
          </span>
          {members.length} {members.length === 1 ? 'member' : 'members'}
          {pending ? ' · ' + pending + ' invited' : ''}
        </span>
      </p>
    </PageHead>
  );
}

function Beginning({ thread }: { thread: Thread }) {
  const { data, show } = useConversations();
  const pending = thread.people.filter((p) => p.state === 'invited');
  const joined = active(thread);
  const alone = joined.length === 1;
  return (
    <div className="ci-started">
      {thread.source && (
        <div className="ci-conversation-origin">
          <WorkLink source={thread.source} large={alone} />
        </div>
      )}
      {thread.note && <p>{thread.note}</p>}
      {!alone && <p className="ci-help">You can see messages from the time you joined.</p>}
      {alone && (
        <p className="ci-help">New members will see the current draft and messages sent after they join.</p>
      )}
      {pending.length > 0 && (
        <div className="ci-waiting">
          <button type="button" className="ci-text" onClick={() => show({ type: 'members', thread })}>
            <Faces people={pending} />{' '}
            {pending.length === 1 ? pending[0].name + ' invited' : pending.length + ' invitations pending'}
          </button>
          {pending
            .filter((p) => p.id !== data.me.id)
            .map((p) => (
              <PreviewAs key={p.id} p={p} thread={thread} />
            ))}
        </div>
      )}
    </div>
  );
}

export function Conversation({ id, room, explicit }: { id: string; room: boolean; explicit: boolean }) {
  const { data } = useConversations();
  const { history, events, earlier, loading, more, issue, gone, retry } = useHistory(
    id,
    room ? 'this room' : 'this conversation',
  );
  const [sent, bump] = useState(0);
  const location = useLocation();
  const page = usePage(id, location.state?.selectDraft || !!location.state?.review);
  const [reviewKey, setReviewKey] = useState<string | undefined>(location.state?.review);
  const navigate = useNavigate();
  useEffect(() => {
    if (!location.state?.review && !location.state?.selectDraft) return;
    if (location.state.review) setReviewKey(location.state.review);
    navigate(location.pathname, {
      replace: true,
      state: { ...location.state, review: undefined, selectDraft: undefined },
    });
  }, [navigate, location.pathname, location.state]);
  if (!history) return <Unavailable room={room} issue={issue} gone={gone} />;
  const { thread, draft, publishing } = history;
  const reviewing = publishing?.proposal?.stage === 'review';
  const review = () => setReviewKey(reviewing ? publishing.proposal.id : draft?.id);
  if ((thread.kind === 'room') !== room)
    return <Unavailable room={room} issue="This link doesn’t match the conversation." gone />;
  if (room && thread.state === 'invited') return <Invitation thread={thread} />;
  const peer = !room ? other(thread, data.me) : undefined;
  const source = thread.source || [...events].reverse().find((e) => e.source)?.source;
  const activeThread = thread.state === 'active';
  // Consecutive approvals update a single review card. All decisions remain
  // recorded, and comments or notes between decisions stay in place.
  const lines = events.map((event, i) => {
    const next = events[i + 1];
    if (
      event.kind === 'edition' &&
      event.source?.review &&
      next?.kind === 'edition' &&
      (event.source.review === next.source?.review || event.source.review === next.source?.post)
    )
      return null;
    const previous = events[i - 1];
    const date = day(event.at);
    const newDay = !previous || day(previous.at) !== date;
    const grouped =
      !newDay &&
      previous?.kind === 'message' &&
      previous.by?.id === event.by?.id &&
      Date.parse(event.at) - Date.parse(previous.at) < 180000;
    return (
      <div key={event.id}>
        {newDay && <div className="ci-day">{date}</div>}
        {event.kind === 'edition' ? (
          <EditionEvent
            event={event}
            withdrawn={
              publishing?.proposal?.stage === 'published' &&
              !publishing.proposal.available &&
              publishing.proposal.id === event.source?.post
            }
            current={reviewing && publishing.proposal.id === event.source?.review}
            review={review}
            thread={thread}
          />
        ) : (
          <Line
            event={event}
            own={event.by?.id === data.me.id}
            grouped={grouped}
            room={room}
            append={(line) => page.start(draft, line)}
            read={() => page.read(event, draft)}
          />
        )}
      </div>
    );
  });
  const talk = (
    <div className="ci-talk">
      {issue && (
        <p role="alert">
          {issue}{' '}
          <button className="ci-text" onClick={retry}>
            Retry
          </button>
        </p>
      )}
      <Messages
        thread={thread}
        events={events}
        explicit={explicit || sent > 0}
        sent={sent}
        earlier={earlier}
        more={more}
        loading={loading}
      >
        {room && !more && <Beginning thread={thread} />}
        {lines}
      </Messages>
      {activeThread ? (
        <Composer thread={thread} peer={peer} afterSend={() => bump((v) => v + 1)} />
      ) : (
        <RequestChoice thread={thread} />
      )}
    </div>
  );
  if (!room)
    return (
      <section className="ci-direct" aria-label={'Conversation with ' + peer.name}>
        <h2 className="sr-only">Conversation with {peer.name}</h2>
        <DirectHeader thread={thread} peer={peer} source={source} />
        {talk}
      </section>
    );
  // Once there is a draft, the work is on the table: it takes the wide column and the talk sits beside it.
  const paper = <SharedDraft page={page} thread={thread} latest={draft} publishing={publishing} review={review} />;
  const panel = page.panel ?? (draft ? 'draft' : 'chat');
  return (
    <section className="ci-room" data-panel={panel} data-draft={draft ? '' : undefined}>
      <RoomHeader thread={thread} />
      <RoomSwitch panel={panel} unread={thread.unread} reveal={page.reveal} />
      <div className="ci-room-content">
        {draft ? (
          <>
            {paper}
            {talk}
          </>
        ) : (
          <>
            {talk}
            {paper}
          </>
        )}
      </div>
      {reviewKey && publishing && draft && (
        <ReviewSheet
          thread={thread}
          draft={draft}
          publishing={publishing}
          reviewKey={reviewKey}
          close={() => setReviewKey(undefined)}
        />
      )}
    </section>
  );
}

/** On a phone the room shows one side at a time: the draft, or the talk, which carries a dot while it has unread messages. */
function RoomSwitch({
  panel,
  unread,
  reveal,
}: {
  panel: 'chat' | 'draft';
  unread: boolean;
  reveal: (panel: 'chat' | 'draft') => void;
}) {
  return (
    <nav aria-label="Room" className="ci-mobile-tabs">
      {(
        [
          ['draft', 'Draft'],
          ['chat', 'Talk'],
        ] as const
      ).map(([key, name]) => (
        <button
          key={key}
          type="button"
          aria-current={key === panel ? 'page' : undefined}
          onClick={() => reveal(key)}
        >
          {name}
          {key === 'chat' && unread && <i className="ci-indicator" aria-label="Unread messages" />}
          {key === panel && <span className="ch-tab-mark" aria-hidden="true" />}
        </button>
      ))}
    </nav>
  );
}

export function PrivateRoom({ id }: { id: string }) {
  const { failure, data } = useConversations();
  return data ? (
    <Conversation key={id} id={id} room explicit />
  ) : (
    <Unavailable room issue={failure ? explainLoad(failure, 'this room') : undefined} />
  );
}

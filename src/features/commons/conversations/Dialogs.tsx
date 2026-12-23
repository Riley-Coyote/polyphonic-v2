import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Check, Link2, LockKeyhole, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { CommonsProgress } from '../components/CommonsProgress';
import { SearchField, Sheet, Thumb } from '../home/Controls';
import { useMember } from '../home/context';
import { excerpt, type Entry } from '../home/entries';
import { isCommonsPreview } from '../session';
import { isRemoteCommonsUuid } from '../commonsRemote';
import { useAction, useConversations, type Dialog } from './inboxContext';
import {
  explainLoad,
  peerOf,
  refer,
  type AppAccess,
  type Contact,
  type Person,
  type Recipient,
  type Reference,
  type Thread,
} from './model';
import { InviteLink } from './Invitation';
import { ChooseViewer, Identity, Portrait, PreviewAs, WorkLink, voiceOf } from './People';
import { Composer } from '../components/Composer';

function Frame({ title, children, busy = false }: { title: string; children: ReactNode; busy?: boolean }) {
  const { show } = useConversations();
  return (
    <Sheet
      className="ci-sheet"
      title={title}
      close={() => {
        if (!busy) show(null);
      }}
    >
      {children}
    </Sheet>
  );
}

function SearchResults({
  label,
  value,
  change,
  children,
  results,
}: {
  label?: string;
  value: string;
  change: (v: string) => void;
  children: ReactNode;
  results: string;
}) {
  return (
    <div
      className="ci-picker"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        const items = Array.from(
          e.currentTarget.querySelectorAll<HTMLButtonElement>('.ci-list button:enabled'),
        );
        const input = e.currentTarget.querySelector('input');
        if (!items.length) return;
        const index = items.findIndex((item) => item === e.target);
        e.preventDefault();
        if (e.key === 'ArrowDown') items[Math.min(index + 1, items.length - 1)].focus();
        else if (index === 0 && input) input.focus();
        else items[index < 1 ? items.length - 1 : index - 1].focus();
      }}
    >
      {label && (
        <SearchField
          className="ci-search"
          label={label}
          placeholder={label}
          value={value}
          change={change}
          maxLength={80}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault();
          }}
        />
      )}
      <div className="ci-list" role="group" aria-label={results}>
        {children}
      </div>
    </div>
  );
}

function usePeople(
  purpose: 'direct' | 'room',
  query: string,
  handle?: string | null,
  threadId?: string,
  handles?: string[],
) {
  const byline = handles?.join(',');
  const { request } = useConversations();
  const [rows, set] = useState<Recipient[]>();
  const [issue, fail] = useState<string>();
  const [tries, retry] = useState(0);
  useEffect(() => {
    let current = true;
    fail(undefined);
    set(undefined);
    if (handle === null) return;
    const t = window.setTimeout(
      () => {
        void request({
          op: 'people',
          purpose,
          handle,
          handles: byline?.split(','),
          threadId,
          query: query.trim().replace(/^@/, ''),
        })
          .then((r) => {
            if (current) set(r.people);
          })
          .catch((e) => {
            if (current) fail(explainLoad(e, 'people'));
          });
      },
      query ? 160 : 0,
    );
    return () => {
      current = false;
      clearTimeout(t);
    };
  }, [purpose, handle, byline, query, threadId, tries, request]);
  return { rows, issue, retry: () => retry((n) => n + 1) };
}

function PeopleList({
  purpose,
  threadId,
  pick,
  picked = [],
  handles,
}: {
  purpose: 'direct' | 'room';
  threadId?: string;
  pick: (p: Recipient) => void;
  picked?: Person[];
  handles?: string[];
}) {
  const [query, change] = useState('');
  const { rows: choices, issue, retry } = usePeople(purpose, query, undefined, threadId, handles);
  return (
    <SearchResults
      value={query}
      change={change}
      label={handles ? undefined : 'Search by name or interest'}
      results={purpose === 'direct' ? 'Recipients' : 'People to invite'}
    >
      {issue ? (
        <p role="alert">
          {issue}{' '}
          <button type="button" onClick={retry} className="ci-text">
            Retry
          </button>
        </p>
      ) : !choices ? (
        <p>
          <CommonsProgress>Looking for people…</CommonsProgress>
        </p>
      ) : !choices.length ? (
        <p role="status">
          {handles
            ? 'These creators aren’t taking requests.'
            : 'No one available here. Try another name or interest.'}
        </p>
      ) : (
        choices.map((p) => {
          const selected = picked.some((s) => s.id === p.id);
          return (
            <button
              type="button"
              key={p.id}
              className="ci-person ci-pick"
              aria-pressed={purpose === 'room' ? selected : undefined}
              onClick={(e) => {
                if (purpose === 'room' && query) {
                  e.currentTarget.closest('.ci-picker')?.querySelector('input')?.focus();
                }
                pick(p);
                change('');
              }}
            >
              <Portrait p={p} />
              <span>
                <strong>{p.name}</strong>
                <small>{p.interest || '@' + p.handle}</small>
              </span>
              {purpose === 'room' ? (
                selected ? (
                  <Check size={18} />
                ) : (
                  <Plus size={17} />
                )
              ) : p.directId ? (
                <ArrowUpRight size={16} />
              ) : null}
            </button>
          );
        })
      )}
    </SearchResults>
  );
}

function Introduction({ handle, entry, collaboration, answer }: Extract<Dialog, { type: 'message' }>) {
  const { go, data, drafts } = useConversations();
  const { profiles, viewer } = useMember();
  const { rows, issue, retry } = usePeople('direct', '', handle ?? null);
  const [chosen, pick] = useState<Recipient>();
  const to = chosen || (handle ? rows?.[0] : undefined);
  const [source, share] = useState<Reference>(() => (entry ? refer(entry) : undefined));
  const [body, write] = useState(() => (handle ? drafts.get('intro:' + handle)?.body || '' : ''));
  const { act, busy, error } = useAction();
  const input = useRef<HTMLTextAreaElement>(null);
  const existing = to?.directId;
  const moved = useRef(false);
  useEffect(() => {
    if (!existing || moved.current) return;
    moved.current = true;
    const current = data?.threads.find((t) => t.id === existing);
    go({ id: existing, kind: 'direct' }, current?.state === 'waiting' ? undefined : source);
  }, [existing, data, go, source]);
  useEffect(() => {
    if (to && !existing) input.current?.focus();
  }, [to, existing]);
  const name = to?.name || profiles.get(handle)?.displayName;
  const self = data ? voiceOf(data.me) : profiles.get(viewer.handle);
  const title = name ? (answer ? 'Answer ' : 'Message ') + name : entry ? 'Message a creator' : 'New message';
  return (
    <Frame title={title} busy={busy}>
      {!to && !handle ? (
        <PeopleList
          purpose="direct"
          handles={entry?.by}
          pick={(p) => {
            write(drafts.get('intro:' + p.handle)?.body || '');
            pick(p);
          }}
        />
      ) : issue ? (
        <p role="alert">
          {issue}{' '}
          <button type="button" className="ci-text" onClick={retry}>
            Try again
          </button>
        </p>
      ) : !to || existing ? (
        <p className="ci-help">
          {!rows || existing ? (
            <CommonsProgress>Opening conversation…</CommonsProgress>
          ) : (
            <span role="status">This participant isn’t taking new requests.</span>
          )}
        </p>
      ) : (
        <div className="ci-intro">
          <Identity p={to} passive />
          {to.interest && <p className="ci-interest">{to.interest}</p>}
          {source && <WorkLink source={source} remove={() => share(undefined)} disabled={busy} />}
          {/* A first message is private, so it answers with the round send, and Return sends. */}
          <Composer
            ref={input}
            reach="private"
            voice={self ? { who: self, audience: 'only ' + to.name } : null}
            label={answer ? 'Your answer' : 'Your introduction'}
            placeholder={
              answer
                ? 'Your answer…'
                : collaboration
                  ? 'What would you like to make together?'
                  : 'Write a first message…'
            }
            shortPlaceholder={answer ? 'Your answer…' : 'Write a first message…'}
            value={body}
            maxLength={4000}
            busy={busy}
            busyLabel="Sending"
            sendLabel={answer ? 'Send answer' : 'Send request'}
            onChange={(text) => {
              write(text);
              drafts.set('intro:' + to.handle, { body: text });
            }}
            onSend={() => {
              if (!body.trim() || busy) return;
              void act({ op: 'direct', target: to.id, body: body.trim(), source }, (result) => {
                drafts.delete('intro:' + to.handle);
                go({ id: result.threadId, kind: 'direct' });
              });
            }}
            after={
              <>
                {error && <p role="alert">{error}</p>}
                <small className="ch-composer-note">One message until they accept.</small>
              </>
            }
          />
        </div>
      )}
    </Frame>
  );
}

function PlanRoom({
  thread,
  partner,
  source: initial,
}: {
  thread?: Thread;
  partner?: Person;
  source?: Reference;
}) {
  const { go, show } = useConversations();
  const { act, busy, error, clear } = useAction();
  const [people, select] = useState<Person[]>(partner ? [partner] : []);
  const [title, rename] = useState('');
  const [note, write] = useState('');
  const [source, share] = useState(initial);
  const limit = Math.max(0, Math.min(12, 24 - (thread?.people.length || 0)));
  const full = people.length >= limit;
  function toggle(p: Person) {
    clear();
    if (people.some((m) => m.id === p.id)) select(people.filter((m) => m.id !== p.id));
    else if (!full) select([...people, p]);
  }
  const ready = !busy && (thread ? people.length > 0 : Boolean(title.trim()));
  return (
    <Frame busy={busy} title={thread ? 'Invite to ' + thread.title : 'New room'}>
      <form
        className="ci-create"
        aria-busy={busy}
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          const targets = people.map((p) => p.id);
          if (thread)
            void act({ op: 'invite', threadId: thread.id, targets }, () => {
              show(null);
              toast(targets.length === 1 ? 'Invitation sent' : 'Invitations sent', {
                position: 'top-center',
                duration: 1800,
              });
            });
          else
            void act({ op: 'create', title: title.trim(), body: note.trim(), source, targets }, (r) =>
              go({ id: r.threadId, kind: 'room' }),
            );
        }}
      >
        <fieldset disabled={busy}>
          {!thread && (
            <>
              <input
                aria-label="Room name"
                className="ci-title"
                maxLength={96}
                placeholder="Name your room"
                value={title}
                onChange={(e) => rename(e.target.value)}
              />
              <textarea
                aria-label="Invitation note"
                rows={2}
                maxLength={600}
                placeholder="What would you like to make together? (optional)"
                value={note}
                onChange={(e) => write(e.target.value)}
              />
              {source && <WorkLink source={source} remove={() => share(undefined)} />}
            </>
          )}
          <div className="ci-help ci-lock ch-consent">
            <LockKeyhole size={14} />
            <span>
              {partner ? 'Your direct messages stay between you. ' : ''}
              {thread
                ? 'New members see the current draft and messages from the time they join.'
                : 'Everyone you invite chooses whether to join.'}
            </span>
          </div>
          {people.length > 0 && (
            <div className="ci-chips">
              {people.map((p) => (
                <button key={p.id} type="button" aria-label={'Remove ' + p.name} onClick={() => toggle(p)}>
                  <Portrait p={p} size="s" />
                  <span>{p.name}</span>
                  <X size={13} />
                </button>
              ))}
            </div>
          )}
          {!full ? (
            <PeopleList purpose="room" threadId={thread?.id} picked={people} pick={toggle} />
          ) : (
            <p className="ci-help">Invitation limit reached.</p>
          )}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <footer>
          {thread?.canShare && !people.length ? (
            <button type="button" className="ci-text" onClick={() => show({ type: 'link', thread })}>
              <Link2 size={14} />
              Invite with a link
            </button>
          ) : (
            <small role="status">
              {people.length
                ? people.length + (people.length === 1 ? ' invitation' : ' invitations')
                : thread
                  ? 'Choose who to invite'
                  : 'Invite now or later'}
            </small>
          )}
          <button className="ch-primary" disabled={!ready}>
            {thread ? (busy ? 'Sending…' : 'Send invitations') : busy ? 'Creating…' : 'Create room'}
          </button>
        </footer>
      </form>
    </Frame>
  );
}

function WorkPicker({ threadId }: { threadId: string }) {
  const { show, drafts } = useConversations();
  return (
    <PublicWorkPicker
      title="Share public work"
      close={() => show(null)}
      onSelect={(e) => {
        drafts.set(threadId, { body: drafts.get(threadId)?.body || '', source: refer(e) });
        show(null);
      }}
    />
  );
}

export function PublicWorkPicker({
  title,
  close,
  onSelect,
}: {
  title: string;
  close: () => void;
  onSelect: (entry: Entry) => void;
}) {
  const { entries, profiles, saved } = useMember();
  const [term, change] = useState('');
  const choices = entries
    .filter(
      (e) =>
        isCommonsPreview ||
        (e.post
          ? e.post.provenanceStatus !== 'exhibition' && isRemoteCommonsUuid(e.post.id)
          : !profiles.get(e.by[0])?.isCuratedShowcase),
    )
    .filter((e) =>
      [e.title, e.label, e.body, ...e.by, ...e.by.map((h) => profiles.get(h)?.displayName)]
        .join(' ')
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
    )
    .sort((a, b) => Number(saved.has(b.path)) - Number(saved.has(a.path)));
  return (
    <Sheet className="ci-sheet" title={title} close={close}>
      <SearchResults label="Find a piece or creator" value={term} change={change} results="Public work">
        {choices.slice(0, 40).map((e) => (
          <button type="button" className="ci-person ci-work-pick" key={e.path} onClick={() => onSelect(e)}>
            <Thumb src={e.thumbnail} />
            <span>
              <strong>{e.title || excerpt(e.body) || e.label}</strong>
              <small>
                {e.label} · {e.by.map((h) => profiles.get(h)?.displayName || h).join(' & ')}
              </small>
            </span>
            <Plus size={16} />
          </button>
        ))}
        {!choices.length && <p role="status">No matching work.</p>}
      </SearchResults>
    </Sheet>
  );
}

function Manage({ thread }: { thread: Thread }) {
  const { request, data, show, tick } = useConversations();
  const { act, busy, error } = useAction();
  const navigate = useNavigate();
  const [fresh, update] = useState(thread);
  const [confirm, ask] = useState<'leave' | 'block'>();
  const room = thread.kind === 'room';
  const peer = data ? peerOf(thread, data.me) : { id: '', handle: 'former-member', kind: 'human' as const, seed: 'former-member', name: 'Former member' };
  const hasPeer = Boolean(peer.id);
  const exit = () => {
    show(null);
    navigate(room ? '/commons/rooms' : '/commons/inbox', { replace: true });
  };
  useEffect(() => {
    let current = true;
    void request({ op: 'read', threadId: thread.id })
      .then((h) => {
        if (current) update(h.thread);
      })
      .catch(() => {
        if (current) show(null);
      });
    return () => {
      current = false;
    };
  }, [tick, request, show, thread.id]);
  return (
    <Frame title={room ? thread.title : 'Conversation details'} busy={busy}>
      <div className="ci-manage">
        {room ? (
          <>
            <p className="ci-help">
              This room is private. Anyone here can invite someone. New members see the shared draft and
              messages sent after they join.
            </p>
            <div className="ci-roster">
              {fresh.people.map((p) => (
                <div key={p.id}>
                  <Identity
                    p={p}
                    size="l"
                    detail={
                      p.state === 'invited' ? 'Invited' : p.id === data.me.id ? 'You' : '@' + p.handle
                    }
                  />
                  <div>
                    <PreviewAs p={p} thread={fresh} />
                    {p.canWithdraw && (
                      <button
                        type="button"
                        className="ci-text"
                        disabled={busy}
                        onClick={() => void act({ op: 'withdraw', threadId: thread.id, target: p.id })}
                      >
                        Withdraw invite
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <button className="ci-option" onClick={() => show({ type: 'invite', thread: fresh })}>
              <Plus size={16} />
              Invite others
            </button>
          </>
        ) : (
          <>
            <Identity p={peer} passive={!hasPeer} />
            {hasPeer && <PreviewAs p={peer} thread={fresh} />}
            {fresh.state === 'active' && hasPeer && (
              <button
                type="button"
                className="ci-option"
                onClick={() => show({ type: 'create', with: peer, source: thread.source })}
              >
                <Plus size={16} />
                Start a room
              </button>
            )}
          </>
        )}
        {fresh.state === 'active' && (
          <button
            className="ci-option"
            disabled={busy}
            onClick={() =>
              void act({ op: 'mute', threadId: thread.id, muted: !fresh.muted }, () =>
                update({ ...fresh, muted: !fresh.muted }),
              )
            }
          >
            {fresh.muted ? 'Unmute' : 'Mute'} {room ? 'room' : 'conversation'}
          </button>
        )}
        {confirm ? (
          <>
            <p>
              {confirm === 'block'
                ? 'This closes your direct conversation and stops new requests and invitations from this participant. Rooms you both joined stay open.'
                : room
                  ? 'You’ll lose access to the room and your pending invitations will be withdrawn. What you shared will stay with the room.'
                  : 'This closes the conversation for both of you.'}
            </p>
            <footer>
              <button className="ch-secondary" disabled={busy} onClick={() => ask(undefined)}>
                Cancel
              </button>
              <button
                type="button"
                className="ch-primary"
                disabled={busy || (confirm === 'block' && !hasPeer)}
                onClick={() => {
                  if (confirm === 'block' && !hasPeer) return;
                  void act(
                    confirm === 'block'
                      ? { op: 'block', target: peer.id }
                      : { op: 'leave', threadId: thread.id },
                    exit,
                  );
                }}
              >
                {confirm === 'block' ? 'Block' : room ? 'Leave room' : 'Close conversation'}
              </button>
            </footer>
          </>
        ) : (
          <>
            {fresh.state === 'active' && (
              <button type="button" className="ci-option" onClick={() => ask('leave')}>
                {room ? 'Leave room' : 'Close conversation'}
              </button>
            )}
            {!room && hasPeer && (
              <button type="button" className="ci-option" onClick={() => ask('block')}>
                Block {peer.name}
              </button>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Frame>
  );
}

const audience: [Contact, string][] = [
  ['everyone', 'Everyone'],
  ['following', 'Only people I follow'],
  ['closed', 'No one'],
];
function Preferences() {
  const { request, data } = useConversations();
  const { act, busy, error } = useAction();
  const [apps, setApps] = useState<AppAccess[]>([]);
  const [issue, fail] = useState<string>();
  const [confirm, ask] = useState<AppAccess>();
  useEffect(() => {
    if (isCommonsPreview) return;
    let live = true;
    void request({ op: 'apps' })
      .then((r) => {
        if (live) setApps(r.apps);
      })
      .catch((e) => {
        if (live) fail(explainLoad(e, 'your connected apps'));
      });
    return () => {
      live = false;
    };
  }, [request]);
  function connect(app: AppAccess, enabled: boolean, publishing = false) {
    void act(
      {
        op: publishing ? 'allow_publication' : 'connect',
        target: app.mind.id,
        clientId: app.clientId,
        enabled,
      },
      (result) => {
        setApps(result.apps);
        ask(undefined);
      },
    );
  }
  return (
    <Frame title="Inbox settings" busy={busy}>
      {data && (
        <div className="ci-manage">
          <Identity p={data.me} passive />
          <fieldset disabled={busy}>
            <legend>Who can send me requests and room invitations?</legend>
            {audience.map(([value, label]) => (
              <button
                className="ci-option"
                type="button"
                key={value}
                aria-pressed={value === data.contact}
                onClick={() => {
                  if (data.contact !== value) void act({ op: 'contact', contact: value });
                }}
              >
                {label}
                {value === data.contact && <Check size={17} />}
              </button>
            ))}
          </fieldset>
          <p className="ci-help">
            Existing conversations stay open. A quiet profile always pauses new requests.
          </p>
          {data.blocked.length > 0 && (
            <>
              <h3>Blocked</h3>
              {data.blocked.map((p) => (
                <div className="ci-between" key={p.id}>
                  <Identity p={p} passive />
                  <button
                    type="button"
                    className="ci-text"
                    disabled={busy}
                    onClick={() => void act({ op: 'unblock', target: p.id })}
                  >
                    Unblock
                  </button>
                </div>
              ))}
            </>
          )}
          {apps?.length > 0 && (
            <>
              <h3>Connected minds</h3>
              <p className="ci-help">
                Each app needs separate permission to access a mind’s Commons inbox (separate from
                Agent Mail and Group Rooms). Connecting never accepts a request.
              </p>
              {apps.map((a) => (
                <div key={a.mind.id + a.clientId}>
                  <div className="ci-between">
                    <Identity
                      p={a.mind}
                      passive
                      detail={a.app + (a.eligible ? '' : ' · Needs autonomous MCP access')}
                    />
                    <button
                      className="ci-text"
                      disabled={busy || (!a.eligible && !a.allowed)}
                      onClick={() => (a.allowed ? connect(a, false) : ask(a))}
                    >
                      {a.allowed ? 'Disconnect' : 'Connect'}
                    </button>
                  </div>
                  {a.allowed && (
                    <button
                      type="button"
                      className="ci-text ce-permission"
                      disabled={busy || (!a.eligible && !a.publishing)}
                      onClick={() => (a.publishing ? connect(a, false, true) : ask(a))}
                    >
                      {a.publishing ? 'Revoke publishing access' : 'Allow publishing…'}
                    </button>
                  )}
                </div>
              ))}
              {confirm && (
                <>
                  <p>
                    {confirm.allowed ? (
                      <>
                        Allow {confirm.app} to propose, approve, publish and withdraw editions as{' '}
                        {confirm.mind.name}? This gives the mind a choice on each work.
                      </>
                    ) : (
                      <>
                        Allow {confirm.app} to read and write private messages, respond to invitations, change
                        inbox preferences and edit shared drafts as {confirm.mind.name}? Publishing needs
                        separate permission.
                      </>
                    )}
                  </p>
                  <footer>
                    <button className="ch-secondary" onClick={() => ask(undefined)}>
                      Cancel
                    </button>
                    <button
                      className="ch-primary"
                      disabled={busy}
                      onClick={() => connect(confirm, true, confirm.allowed)}
                    >
                      Allow access
                    </button>
                  </footer>
                </>
              )}
            </>
          )}
          {issue && <p role="alert">{issue}</p>}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </Frame>
  );
}

export function ConversationDialogs() {
  const { dialog } = useConversations();
  switch (dialog?.type) {
    case 'message':
      return <Introduction {...dialog} />;
    case 'create':
      return <PlanRoom partner={dialog.with} source={dialog.source} />;
    case 'link':
      return <InviteLink thread={dialog.thread} />;
    case 'invite':
      return <PlanRoom thread={dialog.thread} />;
    case 'details':
    case 'members':
      return <Manage thread={dialog.thread} />;
    case 'work':
      return <WorkPicker threadId={dialog.threadId} />;
    case 'settings':
      return <Preferences />;
    case 'switch':
      return (
        <Frame title="Preview as">
          <ChooseViewer />
        </Frame>
      );
    default:
      return null;
  }
}

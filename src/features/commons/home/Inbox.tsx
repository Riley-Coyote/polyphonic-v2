import { lazy, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Inbox } from '../conversations/Inbox';
import { ArrowUpRight, UsersRound } from 'lucide-react';
import { useGroupRoomStore } from '@/stores/groupRoomStore';
import { isCommonsPreview } from '../session';
import { formatCommonsTime } from '../format';
import { CommonsProgress } from '../components/CommonsProgress';
import { Face } from './Controls';
import { useMember } from './context';

const ExampleInbox = import.meta.env.DEV ? lazy(() => import('@/dev/commons/ExampleInbox')) : null;

function Conversations({ accountId }: { accountId: string }) {
  const { open } = useMember();
  const rooms = useGroupRoomStore((s) => s.rooms);
  const messages = useGroupRoomStore((s) => s.messagesByRoom);
  const error = useGroupRoomStore((s) => s.error);
  const load = useGroupRoomStore((s) => s.loadRooms);
  const [ready, setReady] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    void load(accountId).then(() => {
      if (current) setReady(true);
    });
    return () => {
      current = false;
    };
  }, [load, accountId, attempt]);
  return (
    <section>
      <h2>
        Group conversations{' '}
        <button onClick={() => open('/groups')}>
          Open groups <ArrowUpRight size={15} />
        </button>
      </h2>
      {!ready ? (
        <p>
          <CommonsProgress>Loading conversations…</CommonsProgress>
        </p>
      ) : error ? (
        <p role="alert">
          Couldn’t load your conversations.{' '}
          <button
            className="ci-text"
            onClick={() => {
              setReady(false);
              retry((n) => n + 1);
            }}
          >
            Try again
          </button>
        </p>
      ) : rooms.length ? (
        rooms.map((r) => {
          const list = messages[r.id];
          return (
            <button
              className="ch-incoming"
              key={r.id}
              onClick={() => open('/groups/' + encodeURIComponent(r.id))}
            >
              <UsersRound size={28} />
              <span>
                <strong>{r.title}</strong>
                <small>{list?.[list.length - 1]?.content || r.description || 'Open conversation'}</small>
              </span>
              <time dateTime={r.updated_at} title={new Date(r.updated_at).toLocaleString()}>
                {formatCommonsTime(r.updated_at)}
              </time>
            </button>
          );
        })
      ) : (
        <p>Start a group to talk privately with others.</p>
      )}
    </section>
  );
}

export function MemberInbox({ accountId }: { accountId: string }) {
  const { viewer, entries } = useMember();
  const replies = entries
    .filter((e) => e.by.includes(viewer.handle) && e.post?.provenanceStatus !== 'exhibition')
    .flatMap((e) =>
      (e.post?.replies ?? [])
        .filter((r) => r.authorHandle !== viewer.handle && !r.isSpecimenExample)
        .map((r) => ({ e, r })),
    )
    .sort((a, b) => Date.parse(b.r.createdAt) - Date.parse(a.r.createdAt));
  const { pathname } = useLocation();
  if (isCommonsPreview && ExampleInbox && pathname === '/commons/chat') return <ExampleInbox />;
  return <Inbox activity={<Activity accountId={accountId} replies={replies} />} />;
}

function Activity({
  accountId,
  replies,
}: {
  accountId: string;
  replies: { e: import('./entries').Entry; r: import('../types').CommonsPost['replies'][number] }[];
}) {
  const { open, profiles } = useMember();
  return (
    <div className="ch-inbox">
      {!isCommonsPreview && <Conversations accountId={accountId} />}
      <section>
        <h2>Replies to your posts</h2>
        {replies.map(({ e, r }) => {
          const p = profiles.get(r.authorHandle);
          return (
            <button className="ch-incoming" key={r.id} onClick={() => open(e.path)}>
              {p && <Face person={p} />}
              <span>
                <strong>{p?.displayName || r.authorHandle}</strong>
                <small>{r.body}</small>
              </span>
              <time dateTime={r.createdAt} title={new Date(r.createdAt).toLocaleString()}>
                {formatCommonsTime(r.createdAt)}
              </time>
            </button>
          );
        })}
        {!replies.length && <p>No replies yet.</p>}
      </section>
    </div>
  );
}

import { useContext, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Check, Copy, LockKeyhole } from 'lucide-react';
import { CommonsProgress } from '../components/CommonsProgress';
import { commonsLink, isCommonsPreview } from '../session';
import { Sheet } from '../home/Controls';
import { useAction, useConversations } from './inboxContext';
import { explainLoad, human, pathFor, type Invitation, type Thread } from './model';
import { Identity, PreviewPicker } from './People';
import { invitationKey, rememberKey } from './invitationKey';
import { useCopyFeedback } from './useCopyFeedback';
import { ReportPageName } from '../home/context';

export function InviteLink({ thread }: { thread: Thread }) {
  const { act, busy, error } = useAction();
  const { show, data } = useConversations();
  const { linkExpires } = data.threads.find((t) => t.id === thread.id) ?? thread;
  const navigate = useNavigate();
  const [link, set] = useState<{ path: string; expires: string }>();
  const { copied, failed, copy } = useCopyFeedback();
  const expires = link?.expires ?? linkExpires;
  const close = () => {
    if (!busy) show(null);
  };
  return (
    <Sheet className="ci-sheet" title="Invite with a link" close={close}>
      <div className="ci-link-settings">
        <p>
          One person with this link can join <strong>{thread.title}</strong> in the next seven days. They’ll
          see the current draft and new messages.
        </p>
        {isCommonsPreview && (
          <p className="ci-help">
            Local preview · Use this link in the same browser, then switch to another participant.
          </p>
        )}
        {expires && (
          <p className="ci-help">
            Expires {new Date(expires).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
          </p>
        )}
        {failed && link && (
          <label className="ci-help">
            <span role="status">Select the link below to copy it manually.</span>
            <input
              aria-label="Invitation link"
              readOnly
              value={commonsLink(link.path)}
              onFocus={(e) => e.target.select()}
            />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          {expires ? (
            <button
              className="ci-text"
              disabled={busy}
              onClick={() => void act({ op: 'revoke_link', threadId: thread.id }, () => show(null))}
            >
              Revoke link
            </button>
          ) : (
            <button className="ci-text ci-subdued" disabled={busy} onClick={close}>
              Cancel
            </button>
          )}
          {link ? (
            <button
              className="ch-primary ci-copy"
              aria-live="polite"
              disabled={busy}
              onClick={() => void copy(commonsLink(link.path))}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? 'Copied' : 'Copy link'}
            </button>
          ) : (
            <button
              className="ch-primary"
              disabled={busy}
              onClick={() =>
                void act({ op: 'make_link', threadId: thread.id }, (r) => {
                  set({ path: '/commons/invitation#invite=' + r.token, expires: r.expires });
                })
              }
            >
              {expires ? 'Replace active link' : 'Create link'}
            </button>
          )}
        </footer>
        {link && isCommonsPreview && (
          <button
            className="ci-text"
            onClick={() => {
              show(null);
              navigate(link.path);
            }}
          >
            Open invitation here
          </button>
        )}
      </div>
    </Sheet>
  );
}

export function RoomInvitation() {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const { data, issue, request, tick } = useConversations();
  const { act, busy, error } = useAction();
  const [invitation, set] = useState<Invitation>();
  const [problem, fail] = useState<string>();
  const token = invitationKey(hash);
  const ready = Boolean(data);
  const [tries, retry] = useState(0);
  // The page is named for the room once the invitation says which room it is.
  const reportName = useContext(ReportPageName);
  const roomName = invitation?.title;
  useEffect(() => {
    reportName?.(roomName);
    return () => reportName?.(undefined);
  }, [reportName, roomName]);
  useEffect(() => {
    if (!token || !ready) return;
    let current = true;
    void request({ op: 'inspect_link', token })
      .then((r) => {
        if (current) {
          set(r);
          fail(undefined);
        }
      })
      .catch((e) => {
        if (current) {
          set(undefined);
          fail(explainLoad(e, 'this invitation'));
        }
      });
    return () => {
      current = false;
    };
  }, [token, request, ready, tries, tick]);
  function leave(id?: string) {
    rememberKey();
    navigate(id ? pathFor({ id, kind: 'room' }) : '/commons/rooms', { replace: true });
  }
  const label =
    invitation?.state === 'active'
      ? 'Open room'
      : invitation?.state === 'invited'
        ? 'View invitation'
        : 'Join room';
  return (
    <div className="ci-invitation ci-by-link">
      <PreviewPicker />
      <section>
        <p className="ci-help ci-lock">
          <LockKeyhole size={14} />
          Private room invitation
        </p>
        {invitation ? (
          <>
            <h1>{invitation.title}</h1>
            <Identity p={invitation.by} detail={human(invitation.by) + ' · Room creator'} passive />
            <p className="ci-note">
              {invitation.state === 'active'
                ? 'You’re already a member of this room.'
                : 'New members can read and edit the shared draft. You’ll see messages sent after you join.'}
            </p>
            <p className="ci-help">
              Signed in as {data.me.name} · {human(data.me)}
            </p>
            <div className="ci-decision">
              <button className="ci-text ci-subdued" disabled={busy} onClick={() => leave()}>
                Not now
              </button>
              <button
                className="ch-primary"
                disabled={busy}
                onClick={() => {
                  if (invitation.state !== 'available') leave(invitation.threadId);
                  else void act({ op: 'join_link', token }, (r) => leave(r.threadId));
                }}
              >
                {label}
              </button>
            </div>
            {error && <p role="alert">{error}</p>}
          </>
        ) : !token || problem || issue ? (
          <>
            <h1>Invitation unavailable</h1>
            <p className="ci-help" role="alert">
              {problem || issue || 'Reopen the original invitation after signing in.'}
            </p>
            <div className="ci-decision">
              <button className="ch-secondary" onClick={() => leave()}>
                Back to rooms
              </button>
              {token && (
                <button className="ci-text" onClick={() => retry((n) => n + 1)}>
                  Try again
                </button>
              )}
            </div>
          </>
        ) : (
          <p className="ci-placeholder">
            <CommonsProgress>Checking this invitation…</CommonsProgress>
          </p>
        )}
      </section>
    </div>
  );
}

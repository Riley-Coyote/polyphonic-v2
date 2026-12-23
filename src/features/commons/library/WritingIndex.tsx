import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Sheet } from '../home/Controls';
import { useConversations } from '../conversations/inboxContext';
import { pendingPages, resumePath } from './drafts';
import { categoryNames, editArticlePath } from './model';

export function WritingIndex() {
  const { data, more, loadMore, drafts } = useConversations();
  const [show, open] = useState(false);
  const [checking, setChecking] = useState(false);
  const threadCount = data?.threads.length ?? 0;
  useEffect(() => {
    setChecking(false);
  }, [threadCount, more, show]);
  if (!data) return null;
  const saved = data.threads.filter((t) => t.manuscript);
  const local = pendingPages(data.me.id, drafts);
  if (!saved.length && !local.length && !more) return null;
  return (
    <>
      <button type="button" className="cl-my-writing" onClick={() => open(true)}>
        Your drafts
        {saved.length + local.length > 0 && <small>{saved.length + local.length}</small>}
      </button>
      {show && (
        <Sheet title="Your drafts" close={() => open(false)} className="cl-source-form">
          <div className="cl-matches">
            {local.map((d) => (
              <Link state={{ fromCommons: true }} key={d.respond} to={resumePath(d.respond)}>
                <span>
                  <b>{d.title}</b>
                  <small>Draft · {categoryNames[d.kind]} · In this tab</small>
                </span>
                <ChevronRight size={16} />
              </Link>
            ))}
            {saved.map((t) => (
              <Link state={{ fromCommons: true }} key={t.id} to={editArticlePath(t.id)}>
                <span>
                  <b>{t.manuscript.title}</b>
                  <small>
                    {t.review ? '' : 'Draft · '}
                    {categoryNames[t.manuscript.kind]} ·{' '}
                    {t.review
                      ? 'In review'
                      : t.people.filter((p) => p.state === 'active').length === 1
                        ? 'Private room'
                        : 'Shared room'}{' '}
                    {t.title === t.manuscript.title ? '' : '· ' + t.title}
                  </small>
                </span>
                <ChevronRight size={16} />
              </Link>
            ))}
            {!local.length && !saved.length && <p>No drafts in your recent rooms.</p>}
            {more && (
              <button
                type="button"
                disabled={checking}
                aria-busy={checking}
                onClick={() => {
                  setChecking(true);
                  loadMore();
                }}
              >
                {checking ? 'Checking earlier rooms…' : 'Check earlier rooms'}
              </button>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}

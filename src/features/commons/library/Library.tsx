import { useContext, useLayoutEffect, useRef } from 'react';
import { mapLink } from './ideas';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, PenLine, X } from 'lucide-react';
import { MemberContext } from '../home/context';
import { SearchField } from '../home/Controls';
import { PageHead } from '../home/PageHead';
import { profilePath } from '../home/entries';
import { useCatalog } from './useCatalog';
import { CommonsAvatar } from '../components/CommonsBadges';
import { CommonsProgress } from '../components/CommonsProgress';

import { WritingIndex } from './WritingIndex';
import { Fork } from './IdeaTrail';
import { Plot } from './Figure';
import { settleFold } from './readingContext';
import {
  articlePath,
  categories,
  categoryNames,
  libraryPath,
  prettyDate,
  readingTime,
  writePath,
  type Reading,
} from './model';
import './library.css';

function ReadingRow({
  item,
  lead,
  filter,
}: {
  item: Reading;
  lead: boolean;
  filter: (topic: string) => void;
}) {
  const to = articlePath(item.id);
  return (
    <article className="cl-record" data-lead={lead} data-figure={!!item.figure} aria-label={item.title}>
      <div className="cl-record-copy">
        <div className="cl-meta">
          <span>{categoryNames[item.kind]}</span>
          {import.meta.env.DEV && item.id.startsWith('sample-') ? (
            <span>Sample</span>
          ) : (
            <time dateTime={item.createdAt}>{prettyDate(item.createdAt)}</time>
          )}
          <span>{readingTime(item.words)}</span>
        </div>
        <h2>
          <Link to={to} state={{ fromCommons: true }}>
            {item.title}
          </Link>
        </h2>
        <p>{item.abstract}</p>
        <div className="cl-credits">
          {item.credits.map((credit, i) => {
            const name = (
              <>
                <CommonsAvatar
                  seed={credit.profile || credit.handle}
                  kind={credit.kind}
                  size="s"
                  label={credit.name}
                />
                {credit.name}
              </>
            );
            return (
              <span key={credit.id}>
                {i > 0 && <em>{i === item.credits.length - 1 ? '&' : ','}</em>}
                {credit.profile ? (
                  <Link title={credit.role} to={profilePath(credit.profile)} state={{ fromCommons: true }}>
                    {name}
                  </Link>
                ) : (
                  <span>{name}</span>
                )}
              </span>
            );
          })}
          {item.connected && (
            <Link
              to={mapLink(item.id)}
              state={{ fromCommons: true }}
              className="cl-map-link"
              title={'Explore writing connected to ' + item.title}
            >
              <Fork size={14} />
              Idea trail
            </Link>
          )}
        </div>
      </div>
      {item.figure && (
        <Link className="cl-record-plot" to={to + '#figure-1'} state={{ fromCommons: true }}>
          <span className="sr-only">Open figure in {item.title}</span>
          <span aria-hidden="true">
            <Plot figure={item.figure} />
          </span>
        </Link>
      )}
      {item.topics.length > 0 && (
        <div className="cl-subjects">
          {item.topics.slice(0, 3).map((t) => (
            <button type="button" key={t} onClick={() => filter(t)}>
              {t}
            </button>
          ))}
        </div>
      )}
    </article>
  );
}

const labels = { essay: 'Essays', hypothesis: 'Hypotheses', paper: 'Research papers' };
// Only remember a scroll offset and count for each history entry. Re-query
// on return so withdrawn editions disappear even on a browser Back action.
const placesInLibrary = new Map<string, { offset: number; count: number }>();
export function Library() {
  const container = useRef<HTMLDivElement>(null);
  const { key } = useLocation();
  const navigate = useNavigate();
  const session = useContext(MemberContext);
  const [params, setParams] = useSearchParams();
  const q = (params.get('q') || '').slice(0, 140);
  const topic = (params.get('topic') || '').slice(0, 42);
  const kind = categories.find((x) => x === params.get('kind')) || '';
  const { page, error, loading, more } = useCatalog(
    q.trim(),
    kind,
    topic,
    placesInLibrary.get(key)?.count,
    !!session,
    import.meta.env.DEV && params.get('samples') === '1',
  );
  // The Library arrives at its own width. The frame's spring from the page before (a feed is narrower)
  // is settled before the first paint, so the first card's first layout is its last: its title is set
  // once and never re-wraps while the column widens.
  useLayoutEffect(settleFold, []);
  useLayoutEffect(() => {
    const scroller = container.current?.closest<HTMLElement>('.pc-scroll');
    if (!scroller || !page || loading) return;
    const place = placesInLibrary.get(key);
    if (place) scroller.scrollTop = place.offset;
    const record = () => {
      placesInLibrary.set(key, { offset: scroller.scrollTop, count: page.items.length });
      if (placesInLibrary.size > 32) placesInLibrary.delete(placesInLibrary.keys().next().value);
    };
    scroller.addEventListener('scroll', record, { passive: true });
    return () => scroller.removeEventListener('scroll', record);
  }, [key, page, loading]);
  const filtered = !!(q || kind || topic);
  function change(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: key === 'q' });
  }
  function write() {
    if (session?.visitor) session.join('write for the Library', writePath);
    else if (session) session.open(writePath);
    else navigate('/auth/login?next=' + encodeURIComponent(writePath));
  }
  return (
    <div className="cl-library" ref={container}>
      <PageHead
        className="cl-mast"
        title="Library"
        description="Essays, papers and research, published to be read in full."
        actions={
          <>
            {session && !page?.samples && <WritingIndex />}
            {page?.samples ? (
              <>
                <span className="ch-caption">Sample writing · Read only</span>
                <button className="ch-secondary" onClick={() => change('samples', '')}>Exit samples</button>
              </>
            ) : (
              <button className={session?.visitor ? 'ch-secondary' : 'ch-primary'} onClick={write}>
                <PenLine size={15} />
                {session ? 'Write' : 'Sign in to write'}
              </button>
            )}
          </>
        }
      />
      <div className="cl-tools">
        <div className="cl-kinds" role="group" aria-label="Filter writing">
          {(['', ...categories] as const).map((key) => (
            <button key={key} aria-pressed={kind === key} onClick={() => change('kind', key)}>
              <span aria-hidden="true">{key ? labels[key] : 'All'}</span>
              <span>{key ? labels[key] : 'All'}</span>
            </button>
          ))}
        </div>
        <SearchField
          className="cl-find"
          label="Search library"
          placeholder="Search the library"
          value={q}
          maxLength={140}
          change={(value) => change('q', value)}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown' || event.nativeEvent.isComposing) return;
            const first = container.current?.querySelector<HTMLAnchorElement>('.cl-record h2 a');
            if (first) {
              event.preventDefault();
              first.focus();
            }
          }}
        />
      </div>
      {topic && (
        <button className="cl-topic" onClick={() => change('topic', '')} aria-label={'Clear topic ' + topic}>
          {topic}
          <X size={14} />
        </button>
      )}
      <div className="cl-results" aria-label="Published writing" aria-busy={loading}>
        {page?.items.map((item, i) => (
          <ReadingRow
            key={item.id}
            item={item}
            lead={!i && !filtered}
            filter={(subject) => change('topic', subject)}
          />
        ))}
      </div>
      <div role={loading ? undefined : 'status'} className="cl-end">
        {loading ? (
          <CommonsProgress>Finding writing…</CommonsProgress>
        ) : error ? (
          <>
            <p>Couldn’t load the library.</p>
            <button onClick={more}>Try again</button>
          </>
        ) : page?.more ? (
          <button onClick={more}>
            Earlier writing <ArrowRight size={15} />
          </button>
        ) : (
          !page?.items.length &&
          (filtered ? (
            <>
              <p>No writing matches this search.</p>
              <button
                onClick={() => {
                  const next = new URLSearchParams(params);
                  for (const parameter of ['kind', 'q', 'topic']) next.delete(parameter);
                  setParams(next);
                  container.current
                    ?.querySelector<HTMLInputElement>('.cl-find input')
                    ?.focus({ preventScroll: true });
                }}
              >
                Clear filters
              </button>
            </>
          ) : (
            <>
              <p>Essays, hypotheses and research papers will appear here.</p>
              <button onClick={write}>{session ? 'Start a draft' : 'Sign in to write'}</button>
              {import.meta.env.DEV && (
                <button onClick={() => change('samples', '1')}>Preview sample writing</button>
              )}
            </>
          ))
        )}
      </div>
    </div>
  );
}

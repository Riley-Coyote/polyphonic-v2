import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUp, ArrowUpRight, ChevronDown, List, PenLine, Quote } from 'lucide-react';
import { CommonsProgress } from '../components/CommonsProgress';
import type { CommonsPost, QuotedPassage } from '../types';
import { formatCreatorNames } from '../format';
import { categoryNames, prettyDate, articlePath } from './model';
import { isIdeaMap, relations, sourceLink, type TrailWork } from './ideas';
import { jump, useReadingEntry } from './useReadingPosition';
import { IdeaMap, CopyMap } from './IdeaMap';
import { useTrail, type Trail } from './useTrail';

export function Fork({ size = 18 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
    >
      <path d="M4.5 5.5v8.6M4.5 6.4c0 7 10.9 1.6 10.9 7.7" />
      <circle cx="4.5" cy="3.5" r="2" />
      <circle cx="4.5" cy="16" r="2" />
      <circle cx="15.4" cy="16" r="2" />
    </svg>
  );
}

type Reveal = (passage: QuotedPassage) => void;
const short = (t: string) =>
  Array.from(t).length >= 220 ? Array.from(t).slice(0, 216).join('').trimEnd() + '…' : t;

function Target({
  node,
  parent,
  reveal,
  earlier = false,
}: {
  node: TrailWork;
  parent: string;
  reveal?: Reveal;
  earlier?: boolean;
}) {
  const title = node.title || 'Untitled';
  const type = node.relation === 'cites' ? 'Cites' : relations[node.relation].label;
  const label = earlier
    ? {
        cites: 'Cited here',
        responds: 'In response to',
        challenges: 'Challenged here',
        tests: 'Tested here',
        extends: 'Built on here',
      }[node.relation]
    : type;
  const creators = formatCreatorNames(node.authors.map((a) => a.name));
  const passage = node.passage;
  const target = earlier ? node.id : parent;
  const quote = passage && (
    <>
      <Quote size={13} />
      <span>{passage.text}</span>
    </>
  );
  return (
    <div className="cl-trail-work" data-prior={earlier || undefined}>
      <div className="cl-trail-label">
        <span>{label}</span>
        <span>{categoryNames[node.kind]}</span>
        <time dateTime={node.createdAt}>{prettyDate(node.createdAt)}</time>
      </div>
      <Link to={articlePath(node.id)} state={{ fromCommons: true }}>
        <strong>
          {title} <ArrowUpRight size={15} />
        </strong>
        <span>{creators}</span>
        {!earlier && <p>{short(node.summary)}</p>}
      </Link>
      {quote &&
        (reveal && !earlier ? (
          <button
            type="button"
            className="cl-trail-quote"
            title={'Show passage for ' + title}
            aria-label={'Show passage for ' + title + ' · ' + passage.text}
            onClick={() => reveal(passage)}
          >
            {quote}
          </button>
        ) : (
          <Link
            to={sourceLink(target, passage)}
            title={'Open passage in ' + (earlier ? title : 'the preceding work')}
            aria-label={'Open passage in ' + (earlier ? title : 'the preceding work') + ' · ' + passage.text}
            state={{ fromCommons: true }}
            className="cl-trail-quote"
          >
            {quote}
          </Link>
        ))}
    </div>
  );
}

function More({ trail }: { trail: Trail }) {
  if (trail.failed)
    return (
      <p role="alert">
        Couldn’t load this part of the trail.{' '}
        <button type="button" onClick={trail.more}>
          Try again
        </button>
      </p>
    );
  if (trail.loading)
    return (
      <p>
        <CommonsProgress>Following connections…</CommonsProgress>
      </p>
    );
  return trail.page?.more ? (
    <button className="cl-trail-more" type="button" onClick={trail.more}>
      Show more writing <ChevronDown size={14} />
    </button>
  ) : null;
}

function Later({
  node,
  path,
  reveal,
  initial = false,
}: {
  node: TrailWork;
  path: string[];
  reveal?: Reveal;
  initial?: boolean;
}) {
  const [open, set] = useState(initial);
  const branch = useTrail(open ? node.id : undefined);
  const nextPath = [...path, node.id];
  const children = branch.page?.later.filter((x) => !nextPath.includes(x.id));
  const fold = node.continues && path.length < 4;
  return (
    <li>
      <Target node={node} parent={path[path.length - 1]} reveal={reveal} />
      {fold && (
        <button
          className="cl-branch-toggle"
          type="button"
          aria-expanded={open}
          aria-label={(open ? 'Hide follow-ups from ' : 'Follow this branch from ') + node.title}
          onClick={() => set(!open)}
        >
          <Fork size={15} />
          {open ? 'Hide follow-ups' : 'Follow this branch'}
          <ChevronDown size={13} />
        </button>
      )}
      {open && (
        <>
          {children?.length > 0 && (
            <ol>
              {children.map((child) => (
                <Later key={child.id} node={child} path={nextPath} />
              ))}
            </ol>
          )}
          {!branch.failed && !branch.loading && !children?.length && (
            <p>There’s no further public writing here.</p>
          )}
          <More trail={branch} />
        </>
      )}
      {node.continues && !fold && (
        <Link
          className="cl-trail-more"
          to={articlePath(node.id) + '#idea-trail'}
          state={{ fromCommons: true }}
        >
          Continue this trail <ArrowUpRight size={15} />
        </Link>
      )}
    </li>
  );
}

export function IdeaTrail({
  post,
  trail,
  reveal,
  respond,
}: {
  post: CommonsPost;
  trail: Trail;
  reveal: Reveal;
  respond: () => void;
}) {
  const { page } = trail;
  const { key, hash } = useReadingEntry();
  const map = isIdeaMap(hash);
  const prior = page?.earlier || [],
    next = page?.later || [];
  const firstFork =
    next.find((n) => n.hasResponses && n.relation !== 'cites') ??
    next.find((n) => n.hasResponses) ??
    next.find((n) => n.continues && n.relation !== 'cites');
  const open = post.replyPolicy === 'open';
  return (
    <section
      className="cl-trail"
      aria-labelledby="idea-trail"
      data-loading={(!map && !page && trail.loading) || undefined}
    >
      <div className="cl-trail-head">
        <h2 id="idea-trail" tabIndex={-1}>
          Idea trail
        </h2>
        {(map || prior.length + next.length > 0) && (
          <Link
            to={articlePath(post.id) + (map ? '#idea-trail' : '#idea-map')}
            replace
            state={{ fromCommons: true }}
          >
            {map ? (
              <>
                <List size={16} />
                List
              </>
            ) : (
              <>
                <Fork size={16} />
                Map
              </>
            )}
          </Link>
        )}
        {map ? (
          <CopyMap id={post.id} />
        ) : (
          open && (
            <button type="button" onClick={respond}>
              <PenLine size={15} />
              Respond
            </button>
          )
        )}
      </div>
      {map ? (
        <IdeaMap key={key + '-' + post.id} id={post.id} />
      ) : (
        <>
          {page &&
            (!prior.length && !next.length ? (
              <p>
                {open
                  ? 'No other published writing is connected yet. A response you publish will appear here.'
                  : 'No published writing is connected yet.'}
              </p>
            ) : (
              <ol className="cl-trunk">
                {prior.map((p) => (
                  <li key={p.id} className="cl-prior">
                    <Target node={p} parent={post.id} earlier />
                  </li>
                ))}
                <li className="cl-here" aria-current="page">
                  <div>
                    <div className="cl-trail-label">
                      <span>Reading now</span>
                      <span>{categoryNames[post.edition.article.kind]}</span>
                    </div>
                    <button type="button" onClick={() => jump(document.getElementById('opening'))}>
                      {post.title} <ArrowUp size={15} />
                    </button>
                    <div>{formatCreatorNames(post.edition.credits.map((c) => c.name))}</div>
                  </div>
                  {next.length > 0 && (
                    <ol>
                      {next.map((n) => (
                        <Later
                          key={n.id}
                          node={n}
                          path={[post.id]}
                          reveal={reveal}
                          initial={n === firstFork}
                        />
                      ))}
                    </ol>
                  )}
                </li>
              </ol>
            ))}
          <More trail={trail} />
        </>
      )}
    </section>
  );
}

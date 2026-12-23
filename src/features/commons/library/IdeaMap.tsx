import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowRight, ArrowUp, ArrowUpRight, Link2, LocateFixed, Quote } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { fetchIdeaMap } from '../commonsRemote';
import { CommonsProgress } from '../components/CommonsProgress';
import { formatCreatorNames } from '../format';
import { isCommonsPreview, commonsLink } from '../session';
import { layoutIdeas } from './ideaLayout';
import { mapLink, relations, sourceLink, type IdeaNetwork, type IdeaNode } from './ideas';
import { articlePath, categoryNames, prettyDate } from './model';
import { jump, useReadingEntry } from './useReadingPosition';

const inbound = {
  cites: 'Cited by',
  responds: 'Response from',
  challenges: 'Challenged by',
  tests: 'Tested by',
  extends: 'Built on by',
};
const label = (node: IdeaNode) => formatCreatorNames(node.authors);
const branch = {
  cites: 'Citation',
  responds: 'Response',
  challenges: 'Challenge',
  tests: 'Test',
  extends: 'Extension',
};
const prior = {
  cites: 'Cited here',
  responds: 'Responds to',
  challenges: 'Challenged here',
  tests: 'Tested here',
  extends: 'Built on here',
};

// Like the reading position, keep only an ID per history entry. Validate it
// against the latest public map before restoring a selection on Back.
const selections = new Map<string, string>();

export function CopyMap({ id }: { id: string }) {
  const { key } = useReadingEntry();
  return (
    <button type="button" onClick={() => void copyMap(id, key)}>
      <Link2 size={16} />
      Copy map link
    </button>
  );
}

async function copyMap(id: string, locationKey: string) {
  const chosen = selections.get(locationKey + '/' + id);
  try {
    await navigator.clipboard.writeText(commonsLink(mapLink(id, chosen)));
    toast(isCommonsPreview ? 'Local map link copied' : 'Map link copied');
  } catch {
    toast.error('Couldn’t copy the map link.');
  }
}

function Diagram({ network, id }: { network: IdeaNetwork; id: string }) {
  const panel = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(0);
  const { key, hash } = useReadingEntry();
  const place = key + '/' + id;
  const [active, select] = useState(() => {
    const raw = hash.startsWith('#idea-map/') ? hash.slice('#idea-map/'.length) : '';
    let decoded = raw;
    if (raw) {
      try {
        decoded = decodeURIComponent(raw);
      } catch {
        decoded = raw;
      }
    }
    const saved = selections.get(place) ?? decoded;
    return network.nodes.some((n) => n.id === saved) ? saved : id;
  });
  useLayoutEffect(() => {
    selections.set(place, active);
    if (selections.size > 64) selections.delete(selections.keys().next().value);
  }, [place, active]);
  const current = active === id;
  useLayoutEffect(() => {
    const root = panel.current;
    const sync = () => resize(root.clientWidth);
    const tracker = new ResizeObserver(sync);
    tracker.observe(root);
    sync();
    return () => tracker.disconnect();
  }, []);
  const diagram = useMemo(() => layoutIdeas(network, width), [network, width]);
  const { points, lines, vertical, slot } = diagram;
  const node = points.get(active);
  const links = lines.filter((e) => e.origin === active || e.target === active);
  const basis = links.find((e) => e.target === active && e.passage);
  const caption = (n: IdeaNode) => {
    const link = links.find((edge) => n.id !== active && (edge.origin === n.id || edge.target === n.id));
    if (link) return (link.origin === n.id ? prior : branch)[link.relation];
    return n.kind === 'paper' ? 'Paper' : categoryNames[n.kind];
  };
  const area = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  function visit(id: string) {
    select(id);
    const button = buttons.current.get(id);
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  // Read the same diagram horizontally or vertically. An arrow first follows
  // the next lane in that direction, then the closest point on that lane.
  function navigate(event: KeyboardEvent, from: string) {
    const origin = points.get(from);
    if (!origin || event.altKey || event.metaKey || event.ctrlKey) return;
    const direction = event.key;
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(direction)) return;
    event.preventDefault();
    const horizontal = direction === 'ArrowLeft' || direction === 'ArrowRight';
    const sign = direction === 'ArrowUp' || direction === 'ArrowLeft' ? -1 : 1;
    let best = Infinity;
    let next: string;
    for (const candidate of points.values()) {
      const dx = candidate.x - origin.x;
      const dy = candidate.y - origin.y;
      const distance = sign * (horizontal ? dx : dy);
      const offset = Math.abs(horizontal ? dy : dx);
      if (distance <= 0 || distance + offset >= best) continue;
      next = candidate.id;
      best = distance + offset;
    }
    if (next) visit(next);
  }
  useLayoutEffect(() => {
    const scroll = area.current;
    const pressed = scroll?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (pressed && scroll.scrollWidth > scroll.clientWidth)
      scroll.scrollLeft = pressed.offsetLeft + pressed.offsetWidth / 2 - scroll.clientWidth / 2;
  }, [width, active]);
  if (!node) return <p role="status">This work is no longer available.</p>;
  return (
    <div className="cl-map" ref={panel}>
      <div className="cl-map-view" ref={area}>
        <div
          role="group"
          aria-label="Explore connected writing"
          aria-description="Use the arrow keys to move between works."
          data-vertical={vertical || undefined}
          className="cl-network"
          style={{ width: diagram.width, height: diagram.height }}
        >
          <svg aria-hidden="true" width={diagram.width} height={diagram.height}>
            {lines.map((line) => (
              <path
                key={`${line.origin}-${line.target}-${line.relation}`}
                d={line.d}
                strokeDasharray={line.relation === 'cites' ? '4 5' : undefined}
                data-linked={links.includes(line) || undefined}
              />
            ))}
          </svg>
          {[...points.values()].map((n) => (
            <button
              type="button"
              key={n.id}
              ref={(button) => {
                if (button) buttons.current.set(n.id, button);
                else buttons.current.delete(n.id);
              }}
              title={n.title}
              aria-pressed={active === n.id}
              tabIndex={active === n.id ? 0 : -1}
              aria-current={n.id === id ? 'page' : undefined}
              onClick={() => select(n.id)}
              onKeyDown={(event) => navigate(event, n.id)}
              style={{
                left: n.x - (vertical ? 15 : slot / 2),
                top: n.y - (vertical ? 29 : 19),
                width: slot - (vertical ? 6 : 0),
              }}
            >
              <i aria-hidden="true" />
              <span>{label(n)}</span>
              <small>{caption(n)}</small>
              <span className="sr-only">{n.title}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="cl-map-key">
        <span>Response</span>
        <span>Citation</span>
        <span>
          Earlier{' '}
          <ArrowRight
            aria-label="to"
            size={14}
            style={{ transform: vertical ? 'rotate(90deg)' : undefined }}
          />{' '}
          Later
        </span>
      </div>
      <section className="cl-map-detail" aria-label="Selected work" aria-live="polite" aria-atomic="true">
        <div className="cl-trail-label">
          {current && <span>Reading now</span>}
          <span>{categoryNames[node.kind]}</span>
          <time dateTime={node.createdAt}>{prettyDate(node.createdAt)}</time>
        </div>
        <h3>
          {current ? (
            <button type="button" onClick={() => jump(document.getElementById('opening'))}>
              {node.title} <ArrowUp size={16} />
            </button>
          ) : (
            <Link to={articlePath(node.id)} state={{ fromCommons: true }}>
              {node.title} <ArrowUpRight size={16} />
            </Link>
          )}
        </h3>
        <p>{label(node)}</p>
        {node.summary && <p>{node.summary}</p>}
        {basis && (
          <Link
            className="cl-trail-quote"
            to={sourceLink(basis.origin, basis.passage)}
            title={'Read the passage in ' + points.get(basis.origin).title}
            state={{ fromCommons: true }}
          >
            <Quote size={14} />
            <span>{basis.passage.text}</span>
          </Link>
        )}
        <div className="cl-map-links">
          {links.map((edge) => {
            const earlier = edge.target === active;
            const work = points.get(earlier ? edge.origin : edge.target);
            if (!work) return null;
            const relation = earlier
              ? edge.relation === 'cites'
                ? 'Cites'
                : relations[edge.relation].label
              : inbound[edge.relation];
            return (
              <button
                type="button"
                key={`${edge.origin}-${edge.target}-${edge.relation}`}
                onClick={() => visit(work.id)}
              >
                <span>{relation}</span>
                <span>{work.title}</span>
              </button>
            );
          })}
        </div>
        {!current && (
          <Link className="cl-refocus" to={mapLink(node.id)} state={{ fromCommons: true }}>
            <LocateFixed size={15} />
            Center map on this work
          </Link>
        )}
      </section>
    </div>
  );
}

export function IdeaMap({ id }: { id: string }) {
  const [network, set] = useState<IdeaNetwork>();
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      fail(false);
      try {
        const map =
          import.meta.env.DEV && isCommonsPreview
            ? await (await import('@/dev/commons/inbox')).previewIdeaMap(id)
            : await fetchIdeaMap(id, signal);
        if (!signal.aborted) set(map);
      } catch {
        if (!signal.aborted) fail(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt, id]);
  if (failed)
    return (
      <p role="alert">
        Couldn’t load the map.{' '}
        <button type="button" onClick={() => retry(attempt + 1)}>
          Try again
        </button>
      </p>
    );
  if (!network)
    return (
      <p className="cl-map-loading">
        <CommonsProgress>Finding connected writing…</CommonsProgress>
      </p>
    );
  if (!network.edges.length) return <p>There’s no other public writing connected to this work.</p>;
  return <Diagram network={network} id={id} />;
}

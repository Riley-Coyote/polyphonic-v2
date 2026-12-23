import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  List,
  Maximize2,
  Minimize2,
  Printer,
  Quote,
  ShieldCheck,
} from 'lucide-react';
import { TrailAccess } from './Passages';
import { Reading, ReadingChat, arrival, settleFold } from './readingContext';
import { Reference } from './Reference';
import { Sheet } from '../home/Controls';
import { commonsLink, isCommonsPreview } from '../session';
import type { CommonsPost } from '../types';
import { indexReading } from './sharedReading';
import { articlePath, citationFor, isSampleReader } from './model';
import { jump, scrollView, useReadingPosition } from './useReadingPosition';

function Citation({ post, close }: { post: CommonsPost; close: () => void }) {
  const [bib, setBib] = useState(false);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const url = commonsLink(articlePath(post.id));
  const text = citationFor(post, url, bib);
  return (
    <Sheet title="Cite this edition" className="cl-cite" close={close} focusInput={false}>
      <div className="cl-cite-tabs" role="group" aria-label="Citation format">
        {['Plain text', 'BibTeX'].map((label, i) => (
          <button
            type="button"
            key={i}
            aria-pressed={bib === !!i}
            onClick={() => {
              setBib(!!i);
              setCopied(false);
              setFailed(false);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <pre key={String(bib)}>{text}</pre>
      <p>
        Each edition has its own link. {isCommonsPreview ? 'This preview link works locally. ' : ''}
        Author approval covers publication. No peer review is recorded.
      </p>
      <div>
        <button
          type="button"
          className="ch-primary"
          aria-live="polite"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
              setFailed(false);
            } catch {
              setCopied(false);
              setFailed(true);
            }
          }}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? 'Copied' : 'Copy citation'}
        </button>
      </div>
      {failed && <p role="alert">Select the citation above and copy it manually.</p>}
    </Sheet>
  );
}

// Show the sources of the passage currently in view, without making the reader
// give up their place. Repeated markers for one source share a single note.
function CitedHere({ post }: { post: CommonsPost }) {
  const [visible, setVisible] = useState<number[]>([]);
  const [active, setActive] = useState<number>();
  const container = useRef<HTMLDivElement>(null);
  const sources = useMemo(() => post.edition.article.references ?? [], [post.edition.article.references]);
  useEffect(() => {
    const view = scrollView(container.current);
    const reader = container.current?.closest('.pc-thread-stream-main')?.querySelector('.cl-reader');
    if (!reader || !view || !sources.length) return;
    const markers = new Set<HTMLElement>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const marker = entry.target as HTMLElement;
          if (entry.isIntersecting) markers.add(marker);
          else markers.delete(marker);
        }
        const numbers = new Set(Array.from(markers, (el) => Number(el.dataset.reference)));
        setVisible([...numbers].sort((a, b) => a - b));
      },
      { root: view, rootMargin: '-65px 0px -15% 0px' },
    );
    reader.querySelectorAll('[data-reference]').forEach((el) => observer.observe(el));
    const indicate = () => {
      const marker = reader.querySelector<HTMLElement>('[data-reference]:is(:focus-visible, :hover)');
      setActive(marker ? Number(marker.dataset.reference) : undefined);
    };
    const events = ['pointerover', 'pointerout', 'focusin', 'focusout'];
    const track = (event: Event) => {
      if ((event.target as Element).closest('[data-reference]')) indicate();
    };
    for (const event of events) reader.addEventListener(event, track);
    return () => {
      observer.disconnect();
      for (const event of events) reader.removeEventListener(event, track);
    };
  }, [sources, post.body]);
  return (
    <div className="cl-sidenotes" ref={container}>
      {visible.map(
        (n) =>
          sources[n - 1] && (
            <div key={n} data-active={active === n || undefined}>
              <span>[{n}]</span>
              <Reference source={sources[n - 1]} />
            </div>
          ),
      )}
    </div>
  );
}

export function ReadingBar({
  post,
  back,
  inspect,
}: {
  post: CommonsPost;
  back: () => void;
  inspect?: () => void;
}) {
  const [cite, setCite] = useState(false);
  const chat = useContext(ReadingChat);
  const { bar, current, readingAt, paragraphAt, focus, toggle, items } = useReadingPosition(
    post,
    cite,
    chat?.paired,
  );
  const destination = useRef<string>();
  const kind = post.edition.article.kind;
  const label = kind === 'essay' ? 'In this essay' : kind === 'paper' ? 'In this paper' : 'Outline';
  const mode = focus ? 'Exit focus mode' : 'Focus mode';
  const active = items[current] ?? items[0];
  const report = chat?.report;
  const { show, peek, plot } = useContext(Reading) || {};
  // One index for the open edition, shared by the composer and every reply.
  const points = useMemo(() => (report ? indexReading(post) : []), [report, post]);
  // The idea trail is outside the edition. At the end of a short paper
  // keep discussing its final section instead of jumping to the abstract.
  const here = items[Math.min(readingAt, items.length - 2)] ?? active;
  const sample = isSampleReader(post);
  // Arrive folded, and leave unfolded: settle the menu's fold around this page before anything paints.
  useLayoutEffect(() => {
    arrival.at = performance.now();
    settleFold();
    return () => queueMicrotask(settleFold);
  }, []);
  useLayoutEffect(() => {
    if (!report || !show || post.status !== 'published') return;
    report({
      post,
      section: here,
      paragraphAt,
      points,
      show,
      peek,
      plot,
      leaveFocus: focus ? toggle : undefined,
    });
    return () => report(null);
  }, [report, post, here, paragraphAt, points, show, peek, plot, focus, toggle]);
  return (
    <>
      <div className="pc-thread-stream-bar cl-reading-bar" ref={bar} data-focus={focus || undefined}>
        <button type="button" className="pc-work-crumb" aria-label="Back" onClick={back}>
          <ArrowLeft size={16} />
          <span>Back</span>
        </button>
        <span className="cl-running-title" aria-hidden="true">
          {post.title}
        </span>
        <div className="cl-reading-tools">
          {chat && post.status === 'published' && (
            <button
              type="button"
              className="cl-together"
              aria-label="Read together"
              title={chat.paired ? 'Stop reading together' : 'Read together'}
              aria-pressed={chat.paired}
              onClick={() => (chat.paired ? chat.stop() : chat.start(chat.selection, chat.datum))}
            >
              <BookOpen size={17} />
              <span>Read together</span>
            </button>
          )}
          {items.length > 1 && (
            <Menu.Root>
              <Menu.Trigger className="cl-contents" aria-label="Contents" aria-description={active.heading}>
                <List size={17} />
                <span>Contents</span>
                <ChevronDown size={13} />
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Content
                  className="ch-menu cl-toc"
                  align="start"
                  sideOffset={6}
                  collisionPadding={14}
                  onCloseAutoFocus={(event) => {
                    // Escape returns focus to the trigger. A choice moves focus to the section.
                    if (!destination.current) return;
                    event.preventDefault();
                    jump(document.getElementById(destination.current));
                    destination.current = undefined;
                  }}
                >
                  {items.map((s, i) => (
                    <Menu.Item
                      key={s.id}
                      aria-current={current === i ? 'location' : undefined}
                      onSelect={() => {
                        destination.current = s.id;
                      }}
                    >
                      {s.heading}
                    </Menu.Item>
                  ))}
                </Menu.Content>
              </Menu.Portal>
            </Menu.Root>
          )}
          {!sample && (
            <button type="button" aria-label="Cite" aria-haspopup="dialog" onClick={() => setCite(true)}>
              <Quote size={15} />
              <span>Cite</span>
            </button>
          )}
          <button type="button" aria-label="Print / PDF" title="Print / PDF" onClick={() => window.print()}>
            <Printer size={16} />
            <span>Print / PDF</span>
          </button>
          {inspect && (
            <button
              type="button"
              className="cl-details"
              aria-label="Provenance"
              title="Provenance"
              onClick={inspect}
            >
              <ShieldCheck size={17} />
            </button>
          )}
          <button type="button" aria-label={mode} title={mode} onClick={toggle}>
            {focus ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
        <aside className="cl-margin" aria-label="Reading guide">
          {items.length > 2 && (
            <nav aria-label={label}>
              <button
                type="button"
                className="cl-guide-top"
                onClick={() => jump(document.getElementById('opening'))}
              >
                {label}
              </button>
              <div>
                {items.slice(1, -1).map((item, i) => (
                  <button
                    type="button"
                    key={item.id}
                    aria-current={current === i + 1 ? 'location' : undefined}
                    onClick={() => jump(document.getElementById(item.id))}
                  >
                    {item.heading}
                  </button>
                ))}
              </div>
            </nav>
          )}
          <TrailAccess active={active.id === 'idea-trail'} />
          <div className="cl-edition-note">
            {sample ? (
              'Sample writing · Read only'
            ) : (
              <>
                Edition {post.edition.number} ·{' '}
                {isCommonsPreview && post.provenanceStatus === 'exhibition'
                  ? 'Sample writing'
                  : 'Author approved'}
              </>
            )}
          </div>
          {inspect && (
            <button type="button" className="cl-record-link" title="Credits & provenance" onClick={inspect}>
              Inspect full record <ArrowUpRight size={14} />
            </button>
          )}
          {(post.edition.article.references?.length ?? 0) > 0 && <CitedHere post={post} />}
        </aside>
      </div>
      {cite && <Citation post={post} close={() => setCite(false)} />}
    </>
  );
}

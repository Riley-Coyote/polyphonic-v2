import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Link2, MessageCircle, PenLine, X } from 'lucide-react';
import { toast } from 'sonner';
import { useCommonsStore } from '@/stores/commonsStore';
import { CommonsProgress } from '../components/CommonsProgress';
import { Sheet } from '../home/Controls';
import { commonsLink, isCommonsPreview } from '../session';
import type {
  CommonsPost,
  CommonsProfile,
  CommonsReply,
  CommonsReplyAnchor,
  IdeaRelation,
  QuotedPassage,
} from '../types';
import { articlePath, isSampleReader, locatePassage, type Passage } from './model';
import {
  anchoredNote,
  directions,
  locator,
  placement,
  quote,
  relations,
  resolveRange,
  sourceLink,
  writingLink,
  type TrailWork,
} from './ideas';
import { useTrail } from './useTrail';
import { Reading, ReadingChat, type Thread, createPlot } from './readingContext';
import { Fork, IdeaTrail } from './IdeaTrail';
import { Quotation } from './ResponseOrigin';
import { hasReadingPosition, jump, revealCitation, useReadingEntry } from './useReadingPosition';
import './ideas.css';

export type SubmitNote = (
  postId: string,
  body: string,
  anchor?: CommonsReplyAnchor,
) => Promise<{ reply?: CommonsReply; pendingDraft?: CommonsPost; blockedReason?: string }>;

function groupByPassage(post: CommonsPost, later: TrailWork[] = [], linked?: QuotedPassage) {
  const groups = new Map<string, Thread>();
  function add(passage: QuotedPassage, placed?: Passage) {
    const key = locator(passage);
    if (!groups.has(key)) {
      const location = placed || placement(post, passage);
      if (!location) return;
      groups.set(key, { passage, location, notes: [], works: [] });
    }
    return groups.get(key);
  }
  // A shared link stays actionable after its transient highlight fades.
  if (linked && post.replyPolicy === 'open') add(linked);
  for (const work of later) if (work.passage) add(work.passage)?.works.push(work);
  for (const note of post.replies) {
    const loc = anchoredNote(post, note.anchor);
    const saved = loc && quote(post, loc);
    if (saved) add(saved, loc)?.notes.push(note);
  }
  return [...groups.values()].sort((a, b) => a.location.start - b.location.start);
}

async function copyLink(post: CommonsPost, p: QuotedPassage) {
  try {
    await navigator.clipboard.writeText(commonsLink(sourceLink(post.id, p)));
    toast(isCommonsPreview ? 'Local link to passage copied' : 'Link to passage copied');
  } catch {
    toast.error('Couldn’t copy this link.');
  }
}

const actions: Record<IdeaRelation, [string, string]> = {
  responds: ['Write a response', 'Offer another reading'],
  challenges: ['Challenge the claim', 'Propose a different explanation'],
  tests: ['Test the idea', 'Describe a method and what you found'],
  extends: ['Build on it', 'Take this work in a new direction'],
};

type Access = {
  member: boolean;
  login: (next?: string) => void;
  submit: SubmitNote;
  profiles: Map<string, CommonsProfile>;
  viewer?: Pick<CommonsProfile, 'displayName' | 'handle'>;
};
function Respond({
  member,
  login,
  submit,
  profiles,
  viewer,
  close,
  passage,
  choices,
  drafts,
  change,
}: Access & {
  close: () => void;
  passage?: QuotedPassage;
  choices?: QuotedPassage[];
  change: (passage: QuotedPassage) => void;
  drafts: Map<string, string>;
}) {
  const { post, threads } = useContext(Reading);
  const navigate = useNavigate();
  const dial = useCommonsStore((s) => s.policies.find((policy) => policy.handle === viewer?.handle)?.dial);
  const review = dial === 'ask_first' && profiles.get(viewer?.handle)?.kind !== 'human';
  const key = passage ? locator(passage) : 'whole';
  const current = threads.find((t) => locator(t.passage) === key);
  const [note, type] = useState(drafts.get(key) || '');
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [sent, confirm] = useState('');
  const open = post.replyPolicy === 'open';
  const pending = useRef(false);
  function write(kind: IdeaRelation) {
    const to = writingLink(post.id, kind, passage);
    if (!member) {
      close();
      login(to);
      return;
    }
    navigate(to, { state: { fromCommons: true } });
  }
  async function send() {
    if (!member) {
      close();
      login();
      return;
    }
    if (!note.trim() || pending.current || !open) return;
    const position = passage && placement(post, passage);
    if (passage && !position) {
      fail('This passage has changed. Select it again.');
      return;
    }
    pending.current = true;
    wait(true);
    fail('');
    try {
      const result = await submit(
        post.id,
        note.trim(),
        position
          ? {
              kind: 'passage',
              passageText: position.text,
              passageField: position.field,
              passageStart: position.start,
              passageEnd: position.end,
              sourceVersion: post.versionHash,
            }
          : undefined,
      );
      if (result?.blockedReason || (!result?.reply && !result?.pendingDraft)) {
        fail(result?.blockedReason || 'Couldn’t save your note. Please try again.');
        return;
      }
      if (drafts.get(key) === note) drafts.delete(key);
      type('');
      confirm(
        result.pendingDraft
          ? 'review'
          : passage
            ? 'Note added to this passage.'
            : 'Note added to the discussion.',
      );
    } catch {
      fail('Couldn’t save your note. Please try again.');
    } finally {
      pending.current = false;
      wait(false);
    }
  }
  const claim =
    post.edition.article.kind === 'hypothesis' &&
    (!passage || (passage.field === 'abstract' && passage.text === post.edition.article.abstract));
  return (
    <Sheet
      className="cl-respond"
      title={claim ? 'Respond to the hypothesis' : passage ? 'On this passage' : 'Respond to this work'}
      close={close}
      focusInput={false}
    >
      <div className="cl-reply-context">
        {choices?.length > 1 && (
          <label className="cl-pick">
            <select
              aria-label="Passage in this paragraph"
              disabled={busy}
              value={key}
              onChange={(e) => change(choices.find((p) => locator(p) === e.target.value))}
            >
              {choices.map((p, i) => (
                <option key={locator(p)} value={locator(p)}>
                  Passage {i + 1} of {choices.length} · {shortQuote(p.text, 38)}
                </option>
              ))}
            </select>
          </label>
        )}
        <blockquote>
          {passage ? <Quotation passage={passage} /> : claim ? post.edition.article.abstract : post.title}
        </blockquote>
        {!passage && <p>Select text as you read to respond to a specific passage.</p>}
        {passage && (
          <button className="cl-copy-passage" onClick={() => copyLink(post, passage)}>
            <Link2 size={14} />
            Copy passage link
          </button>
        )}
      </div>
      {current && (current.works.length > 0 || current.notes.length > 0) && (
        <div className="cl-linked">
          {current.works.map((work) => (
            <Link key={work.id} state={{ fromCommons: true }} to={articlePath(work.id)}>
              <small>
                {relations[work.relation]?.label || 'Cites'} this passage ·{' '}
                {work.authors.map((c) => c.name).join(', ')}
              </small>
              <strong>
                {work.title} <ArrowUpRight size={15} />
              </strong>
            </Link>
          ))}
          {current.notes.map((reply) => (
            <div key={reply.id}>
              <small>{profiles.get(reply.authorHandle)?.displayName || reply.authorHandle}</small>
              <p>{reply.body}</p>
            </div>
          ))}
        </div>
      )}
      {open &&
        (member ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <textarea
              rows={2}
              aria-label={review ? 'Note for review' : 'Public note'}
              placeholder={passage ? 'Leave a note on this passage…' : 'Leave a note…'}
              value={note}
              maxLength={3000}
              readOnly={busy}
              onChange={(e) => {
                const value = e.target.value;
                if (value) drafts.set(key, value);
                else drafts.delete(key);
                type(value);
                fail('');
                confirm('');
              }}
            />
            <div>
              <span className="ch-consent">
                {sent ? (
                  <span role="status">
                    {sent === 'review' ? (
                      <>
                        In{' '}
                        <Link to="/commons/review" state={{ fromCommons: true }}>
                          Drafts
                        </Link>{' '}
                        for approval
                      </>
                    ) : (
                      sent
                    )}
                  </span>
                ) : (
                  (review ? 'Private · ' : 'Public · ') + (viewer?.displayName || 'Your profile')
                )}
              </span>
              <button className="ch-primary" type="submit" aria-busy={busy} disabled={!note.trim() || busy}>
                <span aria-hidden={busy}>{review ? 'Send for review' : 'Post note'}</span>
                {busy && <CommonsProgress label="Saving…" />}
              </button>
            </div>
            {error && <p role="alert">{error}</p>}
          </form>
        ) : (
          <button
            className="cl-login"
            onClick={() => {
              close();
              login(articlePath(post.id) + '#note-' + key);
            }}
          >
            Sign in to leave a note
          </button>
        ))}
      {open ? (
        <div className="cl-write-reply">
          <h3>Start a private draft</h3>
          {directions.map((k) => (
            <button type="button" disabled={busy} key={k} onClick={() => write(k)}>
              <span>
                <strong>{actions[k][0]}</strong>
                <small>{actions[k][1]}</small>
              </span>
              <ArrowRight size={16} />
            </button>
          ))}
        </div>
      ) : (
        <p>Replies are closed on this edition.</p>
      )}
    </Sheet>
  );
}

function shortQuote(t: string, limit = 70) {
  const characters = Array.from(t);
  return characters.length > limit ? characters.slice(0, limit - 1).join('') + '…' : t;
}

export function PassageMarker({
  start,
  end,
  field = 'body',
  formula,
}: {
  start: number;
  end: number;
  field?: QuotedPassage['field'];
  formula?: string;
}) {
  const reading = useContext(Reading);
  if (!reading) return null;
  const matches = reading.threads.filter(
    (group) => group.passage.field === field && group.location.start >= start && group.location.start < end,
  );
  const selected =
    matches.find(
      (t) =>
        reading.lit?.field === field &&
        t.location.start === reading.lit.start &&
        t.location.end === reading.lit.end,
    ) || matches[0];
  // Typesetting changes the visible character stream. Quote the approved
  // equation verbatim instead of attempting to reverse-engineer its DOM.
  const chosen =
    selected?.passage ||
    (formula &&
      reading.post.replyPolicy === 'open' &&
      quote(reading.post, { field, start, end, text: formula }));
  if (!chosen) return null;
  const any = matches.some((t) => t.works.length || t.notes.length);
  const title =
    matches.length > 1
      ? 'Responses to ' + matches.length + ' passages'
      : (any ? 'Responses to ' : 'Respond to ') +
        (formula ? 'this equation' : '“' + shortQuote(chosen.text) + '”');
  return (
    <span className="cl-passage-pins">
      <button
        type="button"
        data-empty={!any || undefined}
        aria-label={title}
        title={title}
        onClick={() =>
          reading.respond(
            chosen,
            matches.map((t) => t.passage),
          )
        }
      >
        {matches.some((t) => t.works.length) ? (
          <Fork size={16} />
        ) : any ? (
          <MessageCircle size={15} />
        ) : (
          <PenLine size={15} />
        )}
      </button>
    </span>
  );
}

export function AbstractText({ text, deck = false }: { text: string; deck?: boolean }) {
  const reading = useContext(Reading);
  const lit = reading?.lit;
  return (
    <p className={deck ? 'cl-deck' : undefined} data-passage={reading ? 0 : undefined} data-field="abstract">
      {lit?.field === 'abstract' ? (
        <>
          {text.slice(0, lit.start)}
          <mark>{lit.text}</mark>
          {text.slice(lit.end)}
        </>
      ) : (
        text
      )}
      <PassageMarker start={0} end={text.length} field="abstract" />
    </p>
  );
}

export function TrailAccess({ compact = false, active = false }: { compact?: boolean; active?: boolean }) {
  const info = useContext(Reading);
  if (!info || isSampleReader(info.post)) return null;
  const { post, respond } = info;
  const claim = post.edition.article.kind === 'hypothesis';
  const open = post.replyPolicy === 'open';
  return (
    <div className={compact ? 'cl-trail-compact' : 'cl-trail-access'}>
      <button
        type="button"
        aria-current={active ? 'location' : undefined}
        onClick={() => jump(document.getElementById('idea-trail'))}
      >
        <Fork size={16} />
        Idea trail
      </button>
      {open && (
        <button type="button" onClick={() => respond()}>
          {claim ? 'Respond to hypothesis' : 'Respond'} <ArrowUpRight size={14} />
        </button>
      )}
    </div>
  );
}

export function ConnectedWriting() {
  const { post, trail, show, respond } = useContext(Reading);
  return <IdeaTrail post={post} trail={trail} reveal={show} respond={() => respond()} />;
}

// The default toolbar sits beside the lower-right chat. When a reader moves
// that window, use the clear side of the page without moving their selection.
function useSelectionBar(open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = ref.current;
    const stage = bar?.closest<HTMLElement>('.ch-workspace');
    const panel = stage?.querySelector<HTMLElement>('#commons-agent-chat');
    if (!open || !panel) return;
    const place = () => {
      bar.style.removeProperty('translate');
      delete bar.dataset.needsSpace;
      if (panel.hidden || !panel.hasAttribute('data-placed') || stage.clientWidth < 732) return;
      const a = bar.getBoundingClientRect();
      const b = panel.getBoundingClientRect();
      const page = stage.getBoundingClientRect();
      const gap = 10;
      if (a.right + gap <= b.left || a.left >= b.right + gap || a.top >= b.bottom + gap) return;
      if (b.right + a.width + gap * 2 <= page.right) {
        bar.style.translate = b.right + gap - a.left + 'px';
      } else if (b.left - a.width - gap * 2 >= page.left) {
        bar.style.translate = b.left - gap - a.right + 'px';
      } else if (b.top - a.height - gap * 2 > page.top) {
        const selection = window.getSelection();
        const quote = selection?.rangeCount && selection.getRangeAt(0).getBoundingClientRect();
        let bottom = b.top - gap;
        if (quote && quote.bottom > bottom - a.height && quote.top < bottom) bottom = quote.top - gap;
        if (bottom - a.height > page.top) bar.style.translate = '0 ' + (bottom - a.bottom) + 'px';
        else bar.dataset.needsSpace = '';
      } else bar.dataset.needsSpace = '';
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(bar);
    panel.addEventListener('guidewindowchange', place);
    return () => {
      observer.disconnect();
      panel.removeEventListener('guidewindowchange', place);
    };
  }, [open]);
  return ref;
}

export function ReadingDiscussion({
  post,
  children,
  lit,
  ...access
}: Access & { post: CommonsPost; children: ReactNode; lit?: Passage }) {
  const { hash, key } = useReadingEntry();
  const chat = useContext(ReadingChat);
  const plot = useMemo(createPlot, [post.id]);
  const trail = useTrail(isSampleReader(post) ? undefined : post.id);
  const linked = useMemo(() => {
    if (hash.startsWith('#passage-')) return resolveRange(post, hash.slice(9));
    if (hash.startsWith('#note-')) return resolveRange(post, hash.slice(6));
  }, [post, hash]);
  const threads = useMemo(
    () => groupByPassage(post, trail.page?.later, linked),
    [post, trail.page?.later, linked],
  );
  const draftNotes = useRef(new Map<string, string>());
  const [sheet, setSheet] = useState<{ passage?: QuotedPassage; choices?: QuotedPassage[] }>();
  const [selection, select] = useState<QuotedPassage>();
  const [issue, warn] = useState('');
  const selectionBar = useSelectionBar(Boolean(selection || issue));
  const [light, highlight] = useState<Passage & { onObscured?: () => void }>();
  // A reply can point at a sentence without moving the document, focus or
  // current selection. Only following the link scrolls the page.
  const [hint, setHint] = useState<Passage>();
  const peek = useCallback(
    (passage?: QuotedPassage) => {
      setHint(passage && placement(post, passage));
    },
    [post],
  );
  useEffect(() => {
    if (!chat?.paired) setHint(undefined);
  }, [chat?.paired, post]);
  const close = () => {
    select(undefined);
    warn('');
  };
  function respond(passage?: QuotedPassage, choices?: QuotedPassage[]) {
    close();
    window.getSelection()?.removeAllRanges();
    const { kind, abstract: text } = post.edition.article;
    const claim =
      kind === 'hypothesis' && text
        ? quote(post, { field: 'abstract', text, start: 0, end: text.length })
        : undefined;
    setSheet({ passage: passage || claim, choices });
  }
  const show = useCallback(
    (passage: QuotedPassage, onObscured?: () => void) => {
      const saved = placement(post, passage);
      if (saved) highlight({ ...saved, onObscured });
      else toast.error('This passage is unavailable.');
    },
    [post],
  );
  const followed = useRef<string>();
  useLayoutEffect(() => {
    if (followed.current === key) return;
    followed.current = key;
    setHint(undefined);
    setSheet(undefined);
    highlight(undefined);
    close();
    if (hasReadingPosition(key, post.id) && !key.startsWith('default#passage-')) return;
    // Auth redirects carry only the work ID and a range, never note contents.
    const note = hash.startsWith('#note-') && access.member && post.replyPolicy === 'open';
    if (note && hash === '#note-whole') {
      setSheet({});
      return;
    }
    if (!note && !hash.startsWith('#passage-')) return;
    const saved = linked;
    const position = saved && placement(post, saved);
    if (!position) {
      toast.error('This passage is unavailable.');
      return;
    }
    highlight(position);
    if (note) setSheet({ passage: saved });
  }, [key, hash, post, access.member, linked]);
  useEffect(() => {
    if (lit) highlight(lit);
  }, [lit]);
  useEffect(() => {
    if (!light) return;
    const frame = requestAnimationFrame(() => {
      const marker = document.querySelector<HTMLElement>(
        '.pc-focal-post--stream :is(mark,[data-lit-equation])',
      );
      if (marker) {
        marker.tabIndex = -1;
        if (!document.querySelector('.cl-respond')) marker.focus({ preventScroll: true });
        marker.scrollIntoView({ block: 'center' });
        if (light.onObscured) revealCitation(marker, light.onObscured);
      }
    });
    const timer = window.setTimeout(() => highlight(undefined), 6500);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [light]);
  useEffect(() => {
    if (sheet) return;
    const read = () => {
      const selected = window.getSelection();
      if (!selected || selected.isCollapsed || !selected.rangeCount) {
        if (!document.activeElement?.closest('.cl-selection')) close();
        return;
      }
      const range = selected.getRangeAt(0);
      const node = range.startContainer;
      const block = (node instanceof HTMLElement ? node : node.parentElement)?.closest<HTMLElement>(
        '[data-passage]',
      );
      if (!block?.closest('.pc-focal-post--stream')) return close();
      const text = range.toString().trim();
      if (!text) return close();
      const field = block.dataset.field === 'abstract' ? 'abstract' : 'body';
      const exact = locatePassage(
        range,
        text,
        field === 'abstract' ? post.edition.article.abstract : post.body,
      );
      const passage = exact && quote(post, { ...exact, field });
      select(passage);
      warn(
        passage
          ? ''
          : Array.from(exact?.text || text).length > 600
            ? 'Select up to 600 characters.'
            : 'Select text within a single section.',
      );
    };
    const clear = (event: PointerEvent) => {
      const target = event.target as Element;
      if (target.closest('.pc-passage-bar')) return;
      // Moving straight from a highlight to typing in the floating chat is
      // already an unambiguous way to point. Capture the validated range
      // before focusing the input collapses the browser's selection.
      if (
        selection &&
        chat?.paired &&
        target.closest('#commons-agent-chat :is(textarea, .ch-chat-send, .ch-reading-prompts button)')
      ) {
        chat.start(selection);
        highlight(undefined);
      }
      close();
    };
    document.addEventListener('selectionchange', read);
    document.addEventListener('pointerdown', clear);
    return () => {
      document.removeEventListener('selectionchange', read);
      document.removeEventListener('pointerdown', clear);
    };
  }, [post, sheet, chat, selection]);
  useEffect(() => {
    if (!selection && !issue) return;
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === 'Tab' &&
        !event.shiftKey &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        selection &&
        !document.activeElement?.closest('.cl-selection')
      ) {
        const first = document.querySelector<HTMLButtonElement>('.cl-selection button');
        if (first) {
          event.preventDefault();
          first.focus({ preventScroll: true });
        }
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
        window.getSelection()?.removeAllRanges();
      }
    };
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, [selection, issue]);
  return (
    <Reading.Provider
      value={{
        post,
        trail,
        threads,
        lit: hint ?? light ?? (chat?.selection && placement(post, chat.selection)),
        peek,
        respond,
        show,
        plot,
      }}
    >
      {children}
      {(selection || issue) && (
        <div
          ref={selectionBar}
          className="pc-passage-bar cl-selection"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) close();
          }}
          role="group"
          aria-label="Selected passage"
          onMouseDown={(e) => e.preventDefault()}
        >
          {selection ? (
            <>
              <span className="pc-passage-bar__quote">“{selection.text}”</span>
              {chat && post.status === 'published' && (
                <button
                  type="button"
                  onClick={() => {
                    close();
                    window.getSelection()?.removeAllRanges();
                    chat.start(selection);
                    highlight(undefined);
                  }}
                >
                  Ask in chat
                </button>
              )}
              {post.replyPolicy === 'open' && (
                <button type="button" onClick={() => respond(selection)}>
                  Respond to passage
                </button>
              )}
              <button
                type="button"
                aria-label="Copy passage link"
                title="Copy passage link"
                onClick={() => void copyLink(post, selection)}
              >
                <Link2 size={17} />
              </button>
            </>
          ) : (
            <span role="status">{issue}</span>
          )}
          <button
            type="button"
            aria-label="Dismiss passage"
            onClick={() => {
              close();
              window.getSelection()?.removeAllRanges();
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {sheet && (
        <Respond
          key={sheet.passage ? locator(sheet.passage) : 'work'}
          {...access}
          {...sheet}
          drafts={draftNotes.current}
          change={(passage) => setSheet({ ...sheet, passage })}
          close={() => setSheet(undefined)}
        />
      )}
    </Reading.Provider>
  );
}

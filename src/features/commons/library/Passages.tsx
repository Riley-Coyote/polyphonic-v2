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
import * as Dialog from '@radix-ui/react-dialog';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, ChevronDown, Link2, MessageCircle, PenLine, X } from 'lucide-react';
import { toast } from 'sonner';
import { useCommonsStore } from '@/stores/commonsStore';
import { Composer } from '../components/Composer';
import { markText } from './marks';
import { commonsLink, isCommonsPreview } from '../session';
import type {
  CommonsPost,
  CommonsProfile,
  CommonsReply,
  CommonsReplyAnchor,
  CommonsReplyAttachment,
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
import { Reading, ReadingChat, type Thread, createPlot, marginPanel } from './readingContext';
import { Fork, IdeaTrail } from './IdeaTrail';
import { Quotation } from './ResponseOrigin';
import { hasReadingPosition, jump, revealCitation, scrollView, useReadingEntry } from './useReadingPosition';
import './ideas.css';
import type { RequireJoin } from '../home/join';

export type SubmitNote = (
  postId: string,
  body: string,
  anchor?: CommonsReplyAnchor,
  parentReplyId?: string,
  attachment?: CommonsReplyAttachment,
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
  login: RequireJoin;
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
  posted,
}: Access & {
  close: () => void;
  passage?: QuotedPassage;
  choices?: QuotedPassage[];
  change: (passage: QuotedPassage) => void;
  drafts: Map<string, string>;
  posted: () => void;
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
  // Whose reply this is and who will see it, from the profile and the mind's own review setting.
  const me = viewer && profiles.get(viewer.handle);
  const steward = me?.stewardHandle ? profiles.get(me.stewardHandle)?.displayName : undefined;
  const reviewer = steward ?? me?.stewardName;
  const voice =
    me && (!review || reviewer)
      ? {
          who: me,
          audience: passage ? 'public, on this passage' : 'public, on this work',
          review: review ? reviewer + ' reviews it before it’s public' : undefined,
        }
      : null;
  function write(kind: IdeaRelation) {
    const to = writingLink(post.id, kind, passage);
    if (!member) {
      close();
      login('respond in writing', to);
      return;
    }
    navigate(to, { state: { fromCommons: true } });
  }
  async function send() {
    if (!member) {
      login('reply', articlePath(post.id) + '#note-' + key);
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
        fail(result?.blockedReason || 'Couldn’t save your reply. Please try again.');
        return;
      }
      if (drafts.get(key) === note) drafts.delete(key);
      type('');
      posted();
      confirm(
        result.pendingDraft
          ? 'review'
          : passage
            ? 'Reply added to this passage.'
            : 'Reply added to the discussion.',
      );
    } catch {
      fail('Couldn’t save your reply. Please try again.');
    } finally {
      pending.current = false;
      wait(false);
    }
  }
  const claim =
    post.edition.article.kind === 'hypothesis' &&
    (!passage || (passage.field === 'abstract' && passage.text === post.edition.article.abstract));
  return (
    <PassagePanel
      title={claim ? 'Respond to the hypothesis' : passage ? 'On this passage' : 'Respond to this work'}
      close={close}
      busy={busy}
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
            <ChevronDown size={14} aria-hidden="true" />
          </label>
        )}
        <blockquote>
          {passage ? <Quotation passage={passage} /> : claim ? post.edition.article.abstract : post.title}
        </blockquote>
        {!passage && <p>Select text as you read to respond to a specific passage.</p>}
        {passage && (
          <button type="button" className="cl-copy-passage" onClick={() => copyLink(post, passage)}>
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
      {/* A visitor sees the same field; replying asks them to join. */}
      {open && (
        <Composer
          reach="public"
          voice={voice}
          label={review ? 'Reply for review' : 'Public reply'}
          placeholder={passage ? 'Reply to this passage…' : 'Leave a reply…'}
          value={note}
          maxLength={3000}
          busy={busy}
          busyLabel="Saving…"
          onChange={(value) => {
            if (value) drafts.set(key, value);
            else drafts.delete(key);
            type(value);
            fail('');
            confirm('');
          }}
          onSend={() => void send()}
          after={
            <>
              {sent && (
                <p className="ch-consent" role="status">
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
                </p>
              )}
              {error && <p role="alert">{error}</p>}
            </>
          }
        />
      )}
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
    </PassagePanel>
  );
}

// A reply panel opens beside what it quotes: in the margin, level with the paragraph, on a wide page;
// along the bottom, with the paragraph kept in view above it, where the margin is too narrow. It never
// covers its paragraph, and closing it returns focus to the quoted sentence.
function PassagePanel({
  title,
  close,
  busy,
  children,
}: {
  title: string;
  close: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next && !busy) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Content
          className="ch-dialog cl-respond"
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const sentence = document.querySelector<HTMLElement>('[data-quoted="first"]');
            const back = sentence ?? (opener.current?.isConnected ? opener.current : null);
            back?.focus({ preventScroll: true });
          }}
        >
          <PanelPlacement />
          <header>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close aria-label="Close" className="ch-icon" disabled={busy}>
              <X />
            </Dialog.Close>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const panelEdge = 16;
const panelGap = 32;
const marginWidth = { least: 320, most: 420 };
/** The narrowest the card may be where it takes the place of "In this paper": a 236px field inside its sides. */
const columnLeast = 288;

function PanelPlacement() {
  const probe = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const panel = probe.current?.closest<HTMLElement>('.cl-respond');
    if (!panel) return;
    const style = panel.style;
    function set(values: Record<string, number>) {
      for (const [name, value] of Object.entries(values)) style.setProperty('--cl-panel-' + name, value + 'px');
    }
    // Taller than its space, the card scrolls inside, and its foot fades while more waits below.
    function edge() {
      const more = panel.scrollHeight - panel.scrollTop - panel.clientHeight > 1;
      panel.toggleAttribute('data-more', more);
    }
    function place() {
      const sentence = document.querySelector<HTMLElement>('[data-quoted="first"]');
      const paragraph = sentence?.closest<HTMLElement>('[data-passage], .cl-formula') ?? sentence;
      const view = paragraph && scrollView(paragraph);
      if (!paragraph || !view) {
        delete panel.dataset.place;
        return;
      }
      const frame = view.getBoundingClientRect();
      const ceiling = (view.querySelector('.cl-reading-bar')?.getBoundingClientRect().bottom ?? frame.top) + 12;
      const words = paragraph.getBoundingClientRect();
      // Where "In this paper" stands beside the text, the card takes its place: top and left with the list,
      // which steps aside while the card is open (ideas.css) and returns when it closes.
      const list = view.querySelector<HTMLElement>('.cl-reading-bar .cl-margin');
      const column = list && getComputedStyle(list).display !== 'none' ? list.getBoundingClientRect() : null;
      const columnRoom = column && column.width ? Math.min(frame.right, innerWidth) - panelEdge - column.left : 0;
      if (innerWidth >= 768 && column && columnRoom >= columnLeast) {
        panel.dataset.place = 'column';
        set({
          left: column.left,
          top: column.top,
          width: Math.min(marginWidth.most, columnRoom),
          height: innerHeight - panelEdge - column.top,
        });
        return;
      }
      const room = Math.min(frame.right, innerWidth) - panelEdge - (words.right + panelGap);
      if (innerWidth >= 768 && room >= marginWidth.least) {
        // Level with the paragraph's top, held on screen.
        const top = Math.max(ceiling, Math.min(words.top, innerHeight - panelEdge - 420));
        panel.dataset.place = 'margin';
        set({
          left: words.right + panelGap,
          top,
          width: Math.min(marginWidth.most, room),
          height: innerHeight - panelEdge - top,
        });
        return;
      }
      // Along the bottom: across the screen on a phone, under the reading column otherwise.
      const phone = innerWidth < 768;
      const height = Math.max(innerHeight * 0.4, Math.min(innerHeight * 0.6, innerHeight - (words.height + ceiling + 24)));
      panel.dataset.place = 'sheet';
      set({
        left: phone ? 0 : words.left,
        top: 0,
        width: phone ? innerWidth : words.width,
        height,
      });
      const sheetTop = innerHeight - panel.getBoundingClientRect().height;
      const lift = words.bottom - (sheetTop - 12);
      const reach = words.top - ceiling;
      if (lift > 0) view.scrollTop += Math.min(lift, Math.max(0, reach));
      else if (reach < 0) view.scrollTop += reach;
    }
    place();
    edge();
    const observer = new ResizeObserver(() => {
      if (panel.dataset.place === 'sheet') place();
      edge();
    });
    observer.observe(panel);
    // The card's words change height as a reply is written or a choice opens.
    for (const child of panel.children) observer.observe(child);
    window.addEventListener('resize', place);
    panel.addEventListener('scroll', edge, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      panel.removeEventListener('scroll', edge);
    };
  }, []);
  return <span ref={probe} hidden />;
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
  const lit = reading?.lit?.field === 'abstract' ? reading.lit : undefined;
  const quoted = reading?.quoted?.field === 'abstract' ? reading.quoted : undefined;
  return (
    <p className={deck ? 'cl-deck' : undefined} data-passage={reading ? 0 : undefined} data-field="abstract">
      {markText(
        text,
        0,
        lit && { start: lit.start, end: lit.start + lit.text.length },
        quoted,
        { first: true },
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

// A visitor's join sheet hands focus back to the paragraph they quoted, not to a bar that has gone.
function joinFromPassage(join: () => void) {
  const node = window.getSelection()?.rangeCount ? window.getSelection()?.getRangeAt(0).startContainer : null;
  const block = (node instanceof HTMLElement ? node : node?.parentElement)?.closest<HTMLElement>('[data-passage]');
  if (block) {
    if (!block.hasAttribute('tabindex')) block.tabIndex = -1;
    block.focus({ preventScroll: true });
  }
  join();
}

// A selection's actions float just above the selected words, centred on them, and turn below when the
// reading bar leaves no room. On a touch screen they sit below, clear of the system's own callout and
// the selection handles. They follow the words as the page scrolls.
const selectionGap = 8;
const touchGap = 28;
let lastPointer = '';
function useSelectionBar(open: boolean, words: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const note = (event: PointerEvent) => {
      lastPointer = event.pointerType;
    };
    document.addEventListener('pointerdown', note, true);
    return () => document.removeEventListener('pointerdown', note, true);
  }, []);
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!open || !bar) return;
    const view = scrollView(bar);
    const touch = lastPointer === 'touch' || window.matchMedia('(pointer: coarse)').matches;
    const style = bar.style;
    const place = () => {
      const selection = window.getSelection();
      const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
      const box = range && !range.collapsed ? range.getBoundingClientRect() : null;
      if (!box || (!box.width && !box.height)) {
        for (const side of ['left', 'top', 'right', 'bottom', 'transform', 'visibility', 'pointer-events'])
          style.removeProperty(side);
        delete bar.dataset.side;
        return;
      }
      const frame = view?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
      const ceiling = view?.querySelector('.cl-reading-bar')?.getBoundingClientRect().bottom ?? frame.top;
      const viewBottom = Math.min(frame.bottom, innerHeight);
      if (box.bottom <= ceiling || box.top >= viewBottom) {
        style.visibility = 'hidden';
        style.pointerEvents = 'none';
        return;
      }
      style.removeProperty('visibility');
      style.removeProperty('pointer-events');
      const { width, height } = bar.getBoundingClientRect();
      let rightBound = Math.min(frame.right, innerWidth);
      let bottomBound = viewBottom;
      const panel = document.getElementById('commons-agent-chat');
      if (panel && !panel.hidden && !panel.inert && getComputedStyle(panel).visibility !== 'hidden') {
        const chatRect = panel.getBoundingClientRect();
        if (chatRect.width > 0 && chatRect.height > 0) {
          if (panel.dataset.docked === 'sheet' || (chatRect.width > innerWidth * 0.5 && chatRect.top > ceiling)) {
            bottomBound = Math.min(bottomBound, chatRect.top);
          } else if (
            chatRect.left > frame.left + width + 2 * selectionGap &&
            chatRect.top < bottomBound &&
            chatRect.bottom > ceiling
          ) {
            rightBound = Math.min(rightBound, chatRect.left);
          }
        }
      }
      const safeBottom = touch ? Math.min(bottomBound, innerHeight - 16) : bottomBound;
      const minTop = ceiling + selectionGap;
      const maxTop = Math.max(minTop, safeBottom - height - selectionGap);
      const gap = touch ? touchGap : selectionGap;
      const above = box.top - gap - height;
      const below = box.bottom + gap;
      let side: 'above' | 'below';
      let preferredTop: number;
      if (touch) {
        if (below <= maxTop) {
          side = 'below';
          preferredTop = below;
        } else if (above >= minTop) {
          side = 'above';
          preferredTop = above;
        } else {
          side = 'below';
          preferredTop = maxTop;
        }
      } else if (above >= minTop) {
        side = 'above';
        preferredTop = above;
      } else {
        side = 'below';
        preferredTop = below;
      }
      const top = Math.max(minTop, Math.min(preferredTop, maxTop));
      const maxLeft = Math.max(frame.left + selectionGap, rightBound - selectionGap - width);
      const left = Math.max(frame.left + selectionGap, Math.min(box.left + box.width / 2 - width / 2, maxLeft));
      bar.dataset.side = side;
      style.right = 'auto';
      style.bottom = 'auto';
      style.transform = 'none';
      style.left = left + 'px';
      style.top = top + 'px';
      // The bar is fixed; a containing block between it and the screen shifts it by a constant.
      const placed = bar.getBoundingClientRect();
      if (Math.abs(placed.left - left) > 0.5) style.left = 2 * left - placed.left + 'px';
      if (Math.abs(placed.top - top) > 0.5) style.top = 2 * top - placed.top + 'px';
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(bar);
    const panel = document.getElementById('commons-agent-chat');
    if (panel) observer.observe(panel);
    panel?.addEventListener('guidewindowchange', place);
    view?.addEventListener('scroll', place, { passive: true });
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      panel?.removeEventListener('guidewindowchange', place);
      view?.removeEventListener('scroll', place);
      window.removeEventListener('resize', place);
    };
  }, [open, words]);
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
  const selectionRef = useRef<QuotedPassage>();
  selectionRef.current = selection;
  const [issue, warn] = useState('');
  const selectionBar = useSelectionBar(Boolean(selection || issue), selection ?? issue);
  // The sentence a reply panel quotes: marked while the panel is open, and kept after a reply is posted.
  const [quoted, setQuoted] = useState<{ at: Passage; posted: boolean }>();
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
    const target = passage || claim;
    const at = target && placement(post, target);
    setQuoted(at ? { at, posted: false } : undefined);
    setSheet({ passage: target, choices });
  }
  // The panel takes the margin; a docked chat steps aside while it is open (AgentChat.tsx).
  const panelOpen = Boolean(sheet);
  useLayoutEffect(() => {
    if (!panelOpen) return;
    marginPanel.setState({ post: post.id });
    return () => marginPanel.setState({ post: null });
  }, [panelOpen, post.id]);
  // Without a reply, the mark lasts only until the reader moves on from it.
  useEffect(() => {
    if (sheet || !quoted || quoted.posted) return;
    const sentence = document.querySelector<HTMLElement>('[data-quoted="first"]');
    const release = () => setQuoted((current) => (current === quoted ? undefined : current));
    sentence?.addEventListener('blur', release);
    document.addEventListener('pointerdown', release);
    return () => {
      sentence?.removeEventListener('blur', release);
      document.removeEventListener('pointerdown', release);
    };
  }, [sheet, quoted]);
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
    setQuoted(undefined);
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
    if (note) {
      setQuoted({ at: position, posted: false });
      setSheet({ passage: saved });
    }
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
        selectionRef.current &&
        chat?.paired &&
        target.closest('#commons-agent-chat :is(textarea, .ch-composer-send, .ch-reading-prompts button)')
      ) {
        chat.start(selectionRef.current);
        highlight(undefined);
        close();
        return;
      }
      // On touch screens, grabbing native selection handles fires pointerdown inside the article
      // before selectionchange updates or collapses the range. Let selectionchange dismiss it.
      if (event.pointerType === 'touch' && target.closest('.pc-focal-post--stream')) return;
      close();
    };
    document.addEventListener('selectionchange', read);
    document.addEventListener('pointerdown', clear);
    return () => {
      document.removeEventListener('selectionchange', read);
      document.removeEventListener('pointerdown', clear);
    };
  }, [post, sheet, chat]);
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
        quoted: quoted?.at,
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
                <button
                  type="button"
                  onClick={() =>
                    access.member
                      ? respond(selection)
                      : joinFromPassage(() =>
                          access.login('reply', articlePath(post.id) + '#note-' + locator(selection)),
                        )
                  }
                >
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
          change={(passage) => {
            const at = placement(post, passage);
            setQuoted(at && { at, posted: false });
            setSheet({ ...sheet, passage });
          }}
          posted={() => setQuoted((current) => current && { ...current, posted: true })}
          close={() => setSheet(undefined)}
        />
      )}
    </Reading.Provider>
  );
}

import { Children, createContext, useContext, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import type { Components } from 'react-markdown';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { ArrowUpRight, BookOpen, Check, FileText, Pause, X } from 'lucide-react';
import { type SharedReading } from '@/components/chat/compactChat';
import RichBody from '@/components/rich/RichBody';
import {
  ReadingChat,
  ReadingDock,
  sheetShare,
  useFigureCursor,
  type FigurePoint,
  type ReadingPage,
  type usePaper,
} from '../library/readingContext';
import type { QuotedPassage } from '../types';
import { articlePath } from '../library/model';
import { resolveRange } from '../library/ideas';
import { bringFigure, jump, lightFigure, revealCitation } from '../library/useReadingPosition';
import {
  chartValue,
  citedPoint,
  pointPassage,
  replyPoints,
  type ReadingPoint,
} from '../library/sharedReading';
import { useMember } from './context';

export type Paper = ReturnType<typeof usePaper>;

// The window arrives with its words in place. Only a later change (a new section, new prompts)
// settles in; whatever was there in the first frame is simply there.
function useFirstPaint(key: string) {
  const first = useRef<string | null>(key);
  if (first.current !== key) first.current = null;
  return first.current === key || undefined;
}

// The byline follows the same section and live chart as the document.
// An explicit selection takes precedence until that question is saved.
export function ReadingPresence({ paper, agent }: { paper: Paper; agent: string }) {
  const { room, page, full, setFull } = paper;
  const cursor = useFigureCursor(page);
  const { selection, datum } = room;
  const point = selection ? undefined : (datum ?? cursor);
  const value = chartValue(page.post, point);
  const figure = value && page.post.edition.article.figure;
  const where = selection
    ? 'Selected passage'
    : figure
      ? figure.columns[point.column] + ' · ' + figure.columns[0] + ' ' + figure.rows[point.row][0]
      : page.section.id === 'opening'
        ? 'Reading together'
        : page.section.heading;
  const settled = useFirstPaint(figure ? 'plot' : where);
  const description = full
    ? 'the published text and your place in it'
    : selection
      ? 'this passage'
      : figure
        ? 'this point and its data row'
        : 'the section in view';
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        className="ch-reading-presence"
        aria-label={where === 'Reading together' ? where : 'Reading together, ' + where}
        title={
          where === 'Reading together'
            ? 'Reading with ' + agent + ' · Reading options'
            : where + ' · Reading options'
        }
      >
        <BookOpen aria-hidden="true" />
        {/* Settle once on a new section. Scrubbing the plot can change
            the round every frame and must stay perfectly still. */}
        <span key={figure ? 'plot' : where} data-still={settled}>
          {where === 'Opening paragraphs' ? 'Opening' : where}
        </span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          className="ch-menu ch-chat-menu ch-reading-options"
          align="start"
          collisionPadding={12}
          sideOffset={6}
        >
          <Menu.Label>
            <strong>{page.post.title}</strong>
            {(selection || value) && <span>{selection ? '“' + selection.text + '”' : value}</span>}
            When you send a message, {agent} can read {description}. That context stays in this chat. Long
            sections may be shortened.
          </Menu.Label>
          {(selection || datum) && (
            <Menu.Item onSelect={room.clear}>
              <X /> {selection ? 'Clear selected passage' : 'Clear figure point'}
            </Menu.Item>
          )}
          <Menu.CheckboxItem checked={full} onCheckedChange={setFull}>
            Include full text when it fits
            <span className="ch-reading-check" aria-hidden="true">
              <Menu.ItemIndicator>
                <Check />
              </Menu.ItemIndicator>
            </span>
          </Menu.CheckboxItem>
          <Menu.Separator />
          <Menu.Item onSelect={room.stop}>
            <Pause /> Stop reading together
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

// What the reader asked about, in the paper's own words: the passage they chose, the figure's label and
// caption, or the opening words of the section in view.
function askedAbout(page: NonNullable<ReadingPage>, selection?: QuotedPassage, datum?: FigurePoint) {
  const figure = page.post.edition.article.figure;
  if (selection) return { text: '“' + selection.text + '”' };
  if (figure && (datum || page.section.id === 'figure-1')) return { label: 'Figure 1.', text: figure.caption };
  const points = page.points ?? [];
  const point = points.find((p) => p.section === page.section.id && p.key !== 'F') ?? points.find((p) => p.key !== 'F');
  if (!point) return;
  return { label: point.heading || (point.key === 'A' ? 'Abstract' : undefined), text: point.text };
}

export function ReadingPrompts({ edit }: { edit: (text: string) => void }) {
  const { page, selection, datum } = useContext(ReadingChat);
  const article = page.post.edition.article;
  const prompts = selection
    ? ['How do you read this passage?', 'What would you push back on?']
    : datum || page.section.id === 'figure-1'
      ? ['What do you notice here?', 'Does the data support the claim?']
      : article.kind === 'essay'
        ? ['Which line stays with you?', 'Where would you take this idea?']
        : ['What stands out to you?', 'How could we test this together?'];
  const asked = askedAbout(page, selection, datum);
  const settled = useFirstPaint(prompts[0]);
  return (
    <>
      {asked && (
        <div className="ch-reading-asked" key={asked.text} data-still={settled}>
          {asked.label && <b>{asked.label}</b>} {asked.text}
        </div>
      )}
      <div className="ch-reading-prompts" key={prompts[0]} data-still={settled}>
        {prompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => {
              // The starter becomes the reader's own words, ready to finish: the caret waits at the end.
              edit(prompt);
              const field = document.querySelector<HTMLTextAreaElement>('#commons-agent-chat textarea');
              field?.focus({ preventScroll: true });
              requestAnimationFrame(() => field?.setSelectionRange(field.value.length, field.value.length));
            }}
          >
            {prompt}
          </button>
        ))}
      </div>
    </>
  );
}

// Work on the text children of parsed prose only. Code, links, math and the
// transcript keep their original contents. Keep these components stable when
// hovering a source updates the paper so the focused button stays mounted.
const Citation = createContext<(marker: string) => ReactNode>(() => null);
function CitedText({ children }: { children?: ReactNode }) {
  const cite = useContext(Citation);
  return Children.map(children, (child) => {
    if (typeof child !== 'string' || !child.includes('[')) return child;
    return child.split(/( ?\[[A-Z]\d{0,6}\])/g).map((part, i) => {
      if (!(i % 2)) return part;
      const link = cite(part.trimStart());
      if (!link) return part;
      // Keep the citation with the last word on narrow screens.
      return (
        <span className="ch-reading-links" key={i}>
          {part.startsWith(' ') && '\u00a0'}
          {link}
        </span>
      );
    });
  });
}
const readingProse: Pick<Components, 'p' | 'li'> = {
  p: ({ node: _node, children, ...props }) => (
    <p {...props}>
      <CitedText>{children}</CitedText>
    </p>
  ),
  li: ({ node: _node, children, ...props }) => (
    <li {...props}>
      <CitedText>{children}</CitedText>
    </li>
  ),
};

// Keep the article under the conversation in place. A cited marker leads
// back to the reader's own edition, never to a model-supplied destination.
export function ReadingTurn({
  shared,
  reply,
  messageId,
  minimize,
}: {
  shared: SharedReading;
  reply?: string;
  messageId?: string;
  minimize: () => void;
}) {
  const { open } = useMember();
  const { pathname } = useLocation();
  const { page, paired } = useContext(ReadingChat) || {};
  const dock = useContext(ReadingDock);
  const same = page && shared.path === articlePath(page.post.id);
  const points = same && reply ? replyPoints(reply, shared, page.points ?? []) : [];
  function passageFor(point?: ReadingPoint) {
    if (!same) return;
    return (!point || shared.description.startsWith('Reading together · Selected passage')) &&
      shared.hash.startsWith('#passage-')
      ? resolveRange(page.post, shared.hash.slice(9))
      : point && pointPassage(page.post, point);
  }
  function preview(point?: ReadingPoint) {
    if (!same || !paired) return;
    page.peek?.(point && passageFor(point));
  }
  function reveal(point?: ReadingPoint) {
    // Reading together on a phone, the sheet lowers so the source shows above it and the chat stays
    // open. A floating window on a phone still steps aside. A wide reader keeps the conversation in
    // view as it jumps to the source.
    const sheet = dock?.mode === 'sheet';
    const phone = !sheet && window.matchMedia('(max-width: 767px)').matches;
    if (phone) minimize();
    if (!same) return open(shared.path + shared.hash);
    if (sheet) dock.setSheet('low');
    preview();
    const passage = passageFor(point);
    if (passage) return page.show(passage, phone || sheet ? undefined : minimize);
    if (!point || point.key === 'F') {
      const datum = citedPoint(shared, page.post);
      if (datum) page.plot.getState()?.show(datum);
    }
    const target =
      point?.section || (shared.hash.startsWith('#figure-1-') ? 'figure-1' : shared.hash.slice(1));
    const destination = document.getElementById(target) ?? document.getElementById('opening');
    if (!destination) return;
    // Measure against where the sheet is going, not where it is in its motion.
    const room = sheet && document.getElementById('commons-agent-chat')?.parentElement?.getBoundingClientRect();
    const sheetTop = room ? room.bottom - innerHeight * sheetShare.low : undefined;
    if (destination.querySelector('.cl-figure')) bringFigure(destination, sheetTop);
    else jump(destination);
    if (sheet) {
      if (sheetTop !== undefined) revealCitation(destination, () => undefined, sheetTop);
    } else if (!phone) revealCitation(destination, minimize);
    lightFigure(destination);
  }
  if (reply === undefined) {
    const isCommonsWork = shared.description.startsWith('Reading together · Commons work · ');
    if (isCommonsWork) {
      if (pathname.replace(/\/+$/, '') === shared.path.replace(/\/+$/, '')) return null;
      return (
        <button type="button" className="ch-chat-link" onClick={() => reveal()}>
          <FileText />
          {shared.title}
        </button>
      );
    }
    if (same || (!import.meta.env.DEV && shared.path.includes('?sample='))) return null;
    return (
      <button type="button" className="ch-chat-link" onClick={() => reveal()}>
        <BookOpen />
        {shared.title}
      </button>
    );
  }
  if (!points.length) return <RichBody source={reply} messageId={messageId} />;
  function citation(marker: string) {
    const point = points.find((p) => p.key === marker.slice(1, -1));
    if (!point) return null;
    const paragraph = point.key.startsWith('P') && 'Paragraph ' + point.key.slice(1);
    const label = paragraph || point.label;
    return (
      <button
        type="button"
        className="ch-chat-link"
        aria-label={paragraph && paragraph !== point.label ? paragraph + ', ' + point.label : label}
        title={point.text.slice(0, 180)}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') preview(point);
        }}
        onPointerLeave={() => preview()}
        onFocus={() => preview(point)}
        onBlur={() => preview()}
        onClick={() => reveal(point)}
      >
        {label}
        <ArrowUpRight aria-hidden="true" />
      </button>
    );
  }
  return (
    <Citation.Provider value={citation}>
      <RichBody source={reply} messageId={messageId} proseComponents={readingProse} />
    </Citation.Provider>
  );
}

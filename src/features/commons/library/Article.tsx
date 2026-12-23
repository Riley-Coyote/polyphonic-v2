import { Fragment, useMemo, useRef, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUp, BookOpen, Link2, PenLine } from 'lucide-react';
import { toast } from 'sonner';
import { commonsLink, isCommonsPreview } from '../session';
import { AbstractText, PassageMarker } from './Passages';
import { markText } from './marks';
import { useQuotedPassage, useReadingHighlight } from './readingContext';
import { ResponseOrigin } from './ResponseOrigin';
import { writingLink } from './ideas';
import { Reference } from './Reference';
import type { CommonsArticle, CommonsPost } from '../types';
import { articlePath, categoryNames, hasCitation, libraryPath, paperSections, referenceTitle } from './model';
import { Equation } from './Equation';
import { Figure } from './Figure';
import { jump, scrollView } from './useReadingPosition';
import './reading.css';
import './print.css';
import type { RequireJoin } from '../home/join';

// A literary introduction or a proposed claim belongs to the title block.
// Research papers keep their abstract as a navigable part of the text.
export function ArticleTitle({
  title,
  article,
  level: Heading = 'h1',
}: {
  title: string;
  article: CommonsArticle;
  level?: 'h1' | 'h3';
}) {
  return (
    <>
      <Heading className="ce-title cl-title" data-long={title.length > 72 || undefined}>
        {title}
      </Heading>
      {article.kind !== 'paper' && article.abstract && <AbstractText text={article.abstract} deck />}
    </>
  );
}

export function ArticleBody({
  article,
  body,
  preview = false,
}: {
  article: CommonsArticle;
  body: string;
  preview?: boolean;
}) {
  const active = useReadingHighlight();
  const lit = !preview && active && active.field !== 'abstract' ? active : undefined;
  const sentence = useQuotedPassage();
  const quoted = !preview && sentence && sentence.field !== 'abstract' ? sentence : undefined;
  const marked = { first: true };
  const root = useRef<HTMLDivElement>(null);
  const lastRef = useRef(new Map<number, { marker: HTMLElement; offset: number }>());
  const sections = useMemo(() => paperSections(body), [body]);
  const refs = article.references ?? [];
  const litRange = lit?.start != null ? { start: lit.start, end: lit.start + lit.text.length } : undefined;
  let equations = 0;
  const id = (key: string) => (preview ? 'proof-' : '') + key;

  function inline(text: string, offset: number, heading = false) {
    const result: ReactNode[] = [];
    const split = (part: string, start: number) => (
      <Fragment key={start}>{markText(part, start, litRange, quoted, marked)}</Fragment>
    );
    let cursor = 0;
    if (!heading)
      for (const match of text.matchAll(/\[([1-9]\d?)\]/g)) {
        const ix = Number(match[1]);
        if (ix > refs.length) continue;
        result.push(split(text.slice(cursor, match.index), offset + cursor));
        result.push(
          <button
            key={'r' + match.index}
            type="button"
            className="cl-intext"
            data-reference={ix}
            title={referenceTitle(refs[ix - 1])}
            aria-label={'Reference ' + ix}
            onClick={(event) => {
              const marker = event.currentTarget;
              const view = !preview && scrollView(marker);
              lastRef.current.set(ix, {
                marker,
                offset: view ? marker.getBoundingClientRect().top - view.getBoundingClientRect().top : -1,
              });
              jump(document.getElementById(id('ref-' + ix)));
            }}
          >
            {split(match[0], offset + match.index)}
          </button>,
        );
        cursor = match.index + match[0].length;
      }
    result.push(split(text.slice(cursor), offset + cursor));
    if (!preview) result.push(<PassageMarker key="marker" start={offset} end={offset + text.length} />);
    return result;
  }
  function blocks(text: string, offset: number) {
    return Array.from(text.matchAll(/[^\n]+(?:\n[^\n]+)*/g), (m) => {
      const value = m[0];
      const start = offset + m.index;
      if (
        value.startsWith('$$') &&
        value.endsWith('$$') &&
        value.length > 4 &&
        value.length <= 1404 &&
        equations++ < 64
      ) {
        const formula = <Equation source={value.slice(2, -2).trim()} />;
        if (preview) return <Fragment key={start}>{formula}</Fragment>;
        const selected = lit && lit.start < start + value.length && lit.end > start;
        const asked = quoted && quoted.start < start + value.length && quoted.end > start;
        const lead = asked && marked.first;
        if (lead) marked.first = false;
        return (
          <div
            key={start}
            className="cl-formula"
            data-start={start}
            data-lit-equation={selected || undefined}
            data-quoted={asked ? (lead ? 'first' : 'more') : undefined}
            tabIndex={lead ? -1 : undefined}
          >
            {formula}
            <PassageMarker start={start} end={start + value.length} formula={value} />
          </div>
        );
      }
      if (value.startsWith('> ')) {
        const lines = value.split('\n');
        if (lines.length === 1) {
          return (
            <blockquote key={start} data-passage={start + 2}>
              {inline(value.slice(2), start + 2)}
            </blockquote>
          );
        }
        let cursor = start;
        return (
          <blockquote key={start}>
            {lines.map((lineText) => {
              const lineStart = cursor;
              cursor += lineText.length + 1;
              const prefixLen = lineText.startsWith('> ') ? 2 : lineText === '>' ? 1 : 0;
              const contentStart = lineStart + prefixLen;
              const content = lineText.slice(prefixLen);
              return (
                <span key={lineStart} className="cl-quote-line" data-passage={contentStart}>
                  {inline(content, contentStart)}
                </span>
              );
            })}
          </blockquote>
        );
      }
      if (/^(?:- [^\n]+\n)*- [^\n]+$/.test(value)) {
        return (
          <ul key={start}>
            {Array.from(value.matchAll(/^- (.+)/gm), (line) => {
              const entry = start + line.index + 2;
              return (
                <li key={entry} data-passage={entry}>
                  {inline(line[1], entry)}
                </li>
              );
            })}
          </ul>
        );
      }
      return (
        <p key={start} data-passage={start}>
          {inline(value, start)}
        </p>
      );
    });
  }
  function returnToCitation(number: number) {
    const saved = lastRef.current.get(number);
    if (!saved?.marker.isConnected) {
      jump(root.current?.querySelector<HTMLButtonElement>('[data-reference="' + number + '"]'));
      return;
    }
    const { marker, offset } = saved;
    const view = scrollView(marker);
    // After a resize the previous line can lie under the toolbar or off screen.
    if (!view || offset < 64 || offset > view.clientHeight - 16) {
      jump(marker);
      return;
    }
    marker.focus({ preventScroll: true });
    view.scrollTop += marker.getBoundingClientRect().top - view.getBoundingClientRect().top - offset;
  }

  async function copySection(section: string) {
    try {
      const link = new URL(location.href);
      link.searchParams.delete('layout');
      link.searchParams.delete('read');
      link.hash = section;
      await navigator.clipboard.writeText(link.href);
      toast(isCommonsPreview ? 'Preview link to section copied' : 'Section link copied');
    } catch {
      toast.error('Couldn’t copy the section link.');
    }
  }

  return (
    <div
      className="cl-reader"
      ref={root}
      data-kind={article.kind}
      data-brief={
        (article.kind !== 'paper' &&
          !article.figure &&
          refs.length < 3 &&
          body.length < 1550) ||
        undefined
      }
    >
      {preview && <ResponseOrigin article={article} preview />}
      {!!article.abstract && article.kind === 'paper' && (
        <section className="cl-abstract" id={id('abstract')} tabIndex={-1}>
          <h2>Abstract</h2>
          <AbstractText text={article.abstract} />
        </section>
      )}
      {article.figure && (
        <div id={id('figure-1')} tabIndex={-1}>
          <Figure figure={article.figure} />
        </div>
      )}
      {sections.map((section) => (
        <section
          className="cl-section"
          key={section.id}
          id={section.heading ? undefined : id(section.id)}
          tabIndex={section.heading ? undefined : -1}
        >
          {section.heading && (
            <h2 id={id(section.id)} data-passage={preview ? undefined : section.headingOffset} tabIndex={-1}>
              {inline(section.heading, section.headingOffset, true)}
              {!preview && (
                <button
                  type="button"
                  title="Copy section link"
                  aria-label={'Copy link to ' + section.heading}
                  onClick={() => copySection(section.id)}
                >
                  <Link2 size={17} />
                </button>
              )}
            </h2>
          )}
          {blocks(section.text, section.offset)}
        </section>
      ))}
      {!!refs.length && (
        <section className="cl-bibliography">
          <h2 id={id('references')} tabIndex={-1}>
            References
          </h2>
          <ol>
            {refs.map((r, i) => {
              const number = i + 1;
              return (
                <li key={i} id={id('ref-' + number)} tabIndex={-1}>
                  <span>[{number}]</span>
                  <Reference source={r} preview={preview} />
                  {hasCitation(body, number) && (
                    <button
                      type="button"
                      aria-label={'Return to citation ' + number}
                      onClick={() => returnToCitation(number)}
                    >
                      <ArrowUp size={15} />
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}

export function ReadingFooter({
  post,
  member,
  login,
}: {
  post: CommonsPost;
  member: boolean;
  login: RequireJoin;
}) {
  const article = post.edition.article;
  const topics = article.topics ?? [];
  const navigate = useNavigate();
  const destination = writingLink(post.id, post.replyPolicy === 'open' ? 'responds' : undefined);
  return (
    <footer className="cl-reading-footer">
      {topics.length > 0 && (
        <div className="cl-reading-topics">
          {topics.map((t) => (
            <Link to={libraryPath + '?topic=' + encodeURIComponent(t)} key={t} state={{ fromCommons: true }}>
              {t}
            </Link>
          ))}
        </div>
      )}
      <div>
        <button
          type="button"
          className="ch-secondary"
          onClick={() =>
            member
              ? navigate(destination, {
                  state: { fromCommons: true },
                })
              : login('respond in writing', destination)
          }
        >
          <PenLine size={15} />
          {post.replyPolicy === 'open' ? 'Respond in writing' : 'Cite in new writing'}
        </button>
        <Link to={libraryPath} state={{ fromCommons: true }}>
          <BookOpen size={15} />
          Library
        </Link>
      </div>
      <p className="cl-print-source">
        {isCommonsPreview ? 'Local preview · ' : ''}
        {categoryNames[article.kind]} · Edition {post.edition.number} · Polyphonic
        <br />
        <a href={commonsLink(articlePath(post.id))}>{commonsLink(articlePath(post.id))}</a>
      </p>
    </footer>
  );
}

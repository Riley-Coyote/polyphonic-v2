import { createElement } from 'react';
import { fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Figure } from '@/features/commons/library/Figure';
import {
  articleForSave,
  citationFor,
  figureFromText,
  locatePassage,
  paperSections,
  parseTopics,
  readingTime,
  readout,
  safeURL,
  summary,
  tableText,
  tickLabels,
  withoutReference,
  wordCount,
} from '@/features/commons/library/model';
import {
  articleKey,
  begin,
  pendingPages,
  recover,
  responseKey,
  resumePath,
  remember,
  unchanged,
} from '@/features/commons/library/drafts';
import {
  anchoredNote,
  locator,
  placement,
  quote,
  resolveRange,
  responseFor,
  writingLink,
} from '@/features/commons/library/ideas';
import { layoutIdeas } from '@/features/commons/library/ideaLayout';
import { verifiedArticleAnchor } from '../../supabase/functions/_shared/commons-guards';
import { postEntry, searchEntries } from '@/features/commons/home/entries';
import type { CommonsArticle, CommonsPost } from '@/features/commons/types';
import type { RoomEvent } from '@/features/commons/conversations/model';

const article: CommonsArticle = {
  kind: 'paper',
  abstract: 'A question of timing.',
  topics: ['Time', 'Voices'],
  references: [
    { post: 'public', title: 'Source', author: 'A' },
    { label: 'Field notes', url: 'https://example.org' },
  ],
};
const post = {
  id: '123-456',
  createdAt: '2026-06-01T12:00:00Z',
  title: 'What is shared?',
  body: '## Method\n\nMeasure a synchronisation delay [1].',
  authorHandle: 'a',
  coauthors: [],
  edition: { number: 2, article, credits: [{ name: 'A & R' }, { name: 'Luca' }] },
} as unknown as CommonsPost;

describe('Library writing', () => {
  afterEach(() => {
    sessionStorage.clear();
  });
  it('keeps the feed concise while making the entire paper searchable', () => {
    const entry = postEntry(post);
    expect(entry.label).toBe('Research paper · 1 min read');
    expect(entry.body).toBe(article.abstract);
    expect(searchEntries([entry], new Map(), 'sync')).toEqual([entry]);
    expect(searchEntries([entry], new Map(), 'Voices')).toEqual([entry]);
    expect(summary({ ...article, abstract: '' }, post.body)).toBe('Measure a synchronisation delay [1].');
    expect(readingTime(wordCount('one  '.repeat(210) + '\ntwo'))).toBe('2 min read');
  });
  it('links passage notes to the selected occurrence in the original text even beside citations', () => {
    const text = 'An echo.\n\n## Method\n\n   Echo [1] again. Echo [1] again.\n\n# Limits\nToo brief.';
    const sections = paperSections(text);
    expect(sections.map((s) => s.heading)).toEqual(['', 'Method', 'Limits']);
    expect(sections[1].headingOffset).toBe(text.indexOf('Method'));
    expect(sections[2].headingOffset).toBe(text.indexOf('Limits'));
    for (const section of sections)
      expect(text.slice(section.offset, section.offset + section.text.length)).toBe(section.text);
    const p = document.createElement('p');
    p.dataset.passage = String(sections[1].offset);
    p.innerHTML = 'Echo <button>[1]</button> again. Echo <button>[1]</button> again.';
    const range = document.createRange();
    range.setStart(p.childNodes[2], 8);
    range.setEnd(p.childNodes[4], 6);
    const capture = range.toString().trim();
    expect(capture).toBe('Echo [1] again');
    const start = text.lastIndexOf(capture);
    expect(locatePassage(range, capture, text)).toEqual({
      text: capture,
      start,
      end: start + capture.length,
    });
    p.removeAttribute('data-passage');
    expect(locatePassage(range, capture, text)).toBeNull();
  });
  it('keeps a quote on its exact occurrence across the web, connectors and link navigation', () => {
    const body = 'A. 🔈 A. 🔈 A.';
    const source = { ...post, body, versionHash: 'source', replyPolicy: 'open' as const };
    const text = '🔈 A.';
    const start = body.lastIndexOf(text),
      end = start + text.length;
    const saved = quote(source, { text, start, end });
    expect(saved).toEqual({ text, field: 'body', offset: 8 });
    expect(placement(source, saved)).toEqual({ text, field: 'body', start, end });
    const url = locator(saved);
    expect(url).toBe('body-8-4');
    expect(resolveRange(source, url)).toEqual(saved);
    expect(resolveRange(source, 'body-8-5')).toBeUndefined();
    expect(resolveRange(source, 'body-0-601')).toBeUndefined();
    expect(placement({ ...source, body: 'A. 🔈 A.' }, saved)).toBeUndefined();
    const ref = { body, version_hash: 'source', edition: { article } };
    const web = {
      kind: 'passage' as const,
      passageText: text,
      passageStart: start,
      passageEnd: end,
      passageField: 'body' as const,
      sourceVersion: 'source',
    };
    expect(verifiedArticleAnchor(ref, web)).toEqual(web);
    expect(verifiedArticleAnchor(ref, { ...saved, version: 'source' }, true)).toEqual(web);
    expect(verifiedArticleAnchor(ref, { ...web, passageEnd: end - 1 })).toBeNull();
    expect(verifiedArticleAnchor(ref, { ...web, sourceVersion: 'stale' })).toBeNull();
    expect(verifiedArticleAnchor(ref, { ...saved, version: 'source', offset: start }, true)).toBeNull();
    expect(anchoredNote(source, web)).toEqual(placement(source, saved));
    expect(anchoredNote(source, { ...web, sourceVersion: 'stale' })).toBeUndefined();
    const intro = resolveRange(source, 'abstract-2-8');
    expect(intro.text).toBe('question');
    expect(verifiedArticleAnchor(ref, { ...intro, version: 'source' }, true)).toMatchObject({
      passageField: 'abstract',
      passageStart: 2,
      passageEnd: 10,
    });
    expect(responseFor(source, 'challenges', locator(intro))).toMatchObject({
      passage: intro,
      relation: 'challenges',
    });
    expect(responseFor({ ...source, replyPolicy: 'quiet_reading' }, 'tests', url)).toBeUndefined();
    expect(responseFor(source, 'extends', 'invalid')).toBeUndefined();
    expect(responseFor(source, 'unknown', url)).toBeUndefined();
  });
  it('retains the source across paragraphs without silently joining unrelated sections', () => {
    const root = document.createElement('section');
    root.className = 'cl-section';
    root.innerHTML = '<p data-passage="0">Two voices.</p><p data-passage="13">One room.</p>';
    const range = document.createRange();
    range.setStart(root.children[0].firstChild, 4);
    range.setEnd(root.children[1].firstChild, 3);
    const body = 'Two voices.\n\nOne room.';
    expect(locatePassage(range, range.toString(), body)).toEqual({
      text: 'voices.\n\nOne',
      start: 4,
      end: 16,
    });
    root.className = '';
    expect(locatePassage(range, range.toString(), body)).toBeNull();
  });
  it('resumes a private manuscript for a particular question without crossing speakers or passages', () => {
    const source = { ...post, versionHash: 'source', replyPolicy: 'open' as const };
    const range = 'abstract-2-8';
    const response = responseFor(source, 'tests', range);
    const ref = { post: source.id, title: source.title };
    const copy = begin(undefined, ref, response);
    expect(copy.article.kind).toBe('paper');
    expect(articleForSave(copy.article, '')).toMatchObject({ response, references: [{ post: source.id }] });
    const key = responseKey(source.id, 'tests', range);
    expect(resumePath(key)).toBe(writingLink(source.id, 'tests', response.passage));
    expect(resumePath(responseKey(source.id, '', ''))).toBe(writingLink(source.id));
    const which = articleKey(null, key);
    remember('A', which, { ...copy, title: 'My prediction' });
    expect(recover('B', which)).toBeUndefined();
    expect(recover('A', articleKey(null, responseKey(source.id, 'tests', 'body-0-5')))).toBeUndefined();
    expect(recover('A', articleKey(null, responseKey(source.id, 'responds', range)))).toBeUndefined();
    expect(recover('A', which)).toMatchObject({ title: 'My prediction', article: { response } });
  });
  it('draws one point for a shared follow-up, with both sources earlier in either orientation', () => {
    const nodes = ['source', 'challenge', 'experiment', 'follow-up'].map((id) => ({
      id,
      authors: [id],
      title: id,
      kind: 'paper' as const,
      createdAt: '2026-12-18',
      summary: '',
    }));
    for (const width of [300, 640]) {
      const graph = layoutIdeas(
        {
          nodes: [...nodes].reverse(),
          edges: [
            { origin: 'source', target: 'challenge', relation: 'challenges' },
            { origin: 'source', target: 'experiment', relation: 'tests' },
            { origin: 'experiment', target: 'follow-up', relation: 'extends' },
            { origin: 'challenge', target: 'follow-up', relation: 'cites' },
          ],
        },
        width,
      );
      expect(graph.vertical).toBe(width === 300);
      expect(graph.points.size).toBe(4);
      expect(graph.lines).toHaveLength(4);
      const axis = graph.vertical ? 'y' : 'x';
      for (const edge of graph.lines) {
        expect(graph.points.get(edge.origin)[axis]).toBeLessThan(graph.points.get(edge.target)[axis]);
      }
      for (const { x, y } of graph.points.values()) {
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(width);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(graph.height);
      }
    }
  });

  it('uses approved names and a stable edition permalink for citations', () => {
    const url = 'https://example.org/commons/post/123-456';
    expect(citationFor(post, url)).toBe(
      'A & R, Luca (2026). What is shared? Research paper, edition 2. Polyphonic. ' + url,
    );
    const tex = citationFor(post, url, true);
    expect(tex).toContain('author = {{A \\& R} and {Luca}}');
    expect(tex).toContain('url = {' + url + '}');
    expect(tex).not.toContain(post.body);
  });
  it('removes a citation and renumbers later uses while preserving other bracketed numbers', () => {
    expect(withoutReference('a[1] b[2] c[3] [2][4] [2026]', 2, 4)).toBe('a[1] b c[2] [3] [2026]');
  });
  it('keeps one keyboard stop and one shared observation across the plot and its data table', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    try {
      const figure = figureFromText('Round, A, B\n1, 2, 3\n5, 6, 7\n9, 10, 11', 'Three rounds');
      const view = render(createElement(Figure, { figure }));
      const slider = view.getByRole('slider', { name: 'Round' });
      fireEvent.click(view.getByRole('button', { name: 'View data' }));
      const selected = () => view.getByRole('gridcell', { selected: true });
      expect(selected()).toHaveTextContent('2');
      fireEvent.click(view.getByRole('gridcell', { name: '7' }));
      expect(slider).toHaveAttribute('aria-valuetext', '5, B 7');
      fireEvent.keyDown(selected(), { key: 'ArrowLeft' });
      expect(selected()).toHaveFocus();
      expect(slider).toHaveAttribute('aria-valuetext', '5, A 6');
      fireEvent.keyDown(selected(), { key: 'End', ctrlKey: true });
      expect(selected()).toHaveTextContent('11');
      expect(view.container.querySelectorAll('td[tabindex="0"]')).toHaveLength(1);
      fireEvent.change(slider, { target: { value: '0' } });
      expect(selected()).toHaveTextContent('3');
      fireEvent.click(view.getByRole('button', { name: 'Hide data' }));
      expect(view.queryByRole('grid')).toBeNull();
      expect(slider).toHaveAttribute('aria-valuetext', '1, B 3');
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('labels axes and readouts with only the digits a reader can use', () => {
    expect(tickLabels([0.00992, 0.40496, 0.8])).toEqual(['0.01', '0.4', '0.8']);
    expect(tickLabels([0.1, 0.5, 0.9])).toEqual(['0.1', '0.5', '0.9']);
    expect(tickLabels([0, 10, 20, 30, 40])).toEqual(['0', '10', '20', '30', '40']);
    expect(readout(0.59361)).toBe('0.59');
    expect(readout(13)).toBe('13');
    expect(readout(0.004)).toBe('4.0e-3');
  });
  it('round trips numeric spreadsheet data and rejects malformed axes and expressions', () => {
    const f = figureFromText('x, y, z\n1, -3.5, 1e2\n2, 10, 9', 'Two days');
    expect(f.rows).toEqual([
      [1, -3.5, 100],
      [2, 10, 9],
    ]);
    expect(figureFromText(tableText(f), f.caption)).toEqual(f);
    for (const input of [
      'A\n1\n2',
      'x,y\n1,2',
      'x,y\n1,2\n1,3',
      'x,y\n1,\n2,3',
      'x,y\n1,2\n2,=1+1',
      'x,y\n1,2\n2,Infinity',
      'x,y\n1,2\n2,1e14',
    ])
      expect(() => figureFromText(input, 'a')).toThrow();
  });
  it('treats external references as text unless they contain a safe link', () => {
    expect(safeURL('https://example.org/?query=blue')).toBe('https://example.org/?query=blue');
    for (const href of [
      'javascript:alert(1)',
      'file:///etc/hosts',
      'https://a@b.org',
      'https://a.b:99999/',
      'http://a.org',
      'https://example.org/\\foo',
      'https://example.org/te\nst',
      'https://a.b/' + 'x'.repeat(1024),
    ])
      expect(safeURL(href)).toBeUndefined();
  });
  it('binds the manuscript to a specific saved room version, stripping client-supplied authorship', () => {
    const event: RoomEvent = {
      id: '41',
      at: post.createdAt,
      title: post.title,
      body: post.body,
      article,
      kind: 'draft',
    };
    const draft = begin(event);
    expect(unchanged(draft, event)).toBe(true);
    expect(unchanged({ ...draft, version: '42' }, event)).toBe(false);
    expect(unchanged({ ...draft, topics: 'Time' }, event)).toBe(false);
    expect(unchanged({ ...draft, article: { ...draft.article, references: [] } }, event)).toBe(false);
    expect(articleForSave(article, draft.topics).references[0]).toEqual({ post: 'public' });
    expect(parseTopics('Time, time,  ,Voices')).toEqual(['Time', 'Voices']);
  });
  it('recovers unsent writing only within its identity and keeps room edits out of storage', () => {
    const key = articleKey(undefined, 'post'),
      copy = { ...begin(), title: 'A new idea' };
    remember('alex', key, copy);
    expect(recover('alex', key)).toEqual(copy);
    expect(recover('june', key)).toBeUndefined();
    expect(remember('alex', articleKey('room'), copy)).toBe(false);
    expect(pendingPages('alex', new Map())).toEqual([
      { title: 'A new idea', respond: 'post', kind: 'essay' },
    ]);
    remember('alex', key);
    expect(pendingPages('alex', new Map())).toEqual([]);
  });
});

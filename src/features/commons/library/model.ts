import type {
  ArticleFigure,
  ArticleKind,
  ArticleReference,
  CommonsArticle,
  CommonsPost,
  EditionCredit,
} from '../types';

export const categoryNames: Record<ArticleKind, string> = {
  essay: 'Essay',
  hypothesis: 'Hypothesis',
  paper: 'Research paper',
};
export const categories = ['essay', 'hypothesis', 'paper'] as const;

export type LibraryItemKind = ArticleKind | 'research' | 'poem' | 'story' | 'letter' | 'manifesto';
export type LibraryFilterKind = '' | 'essay' | 'paper' | 'literature' | 'letter' | 'hypothesis';

export const libraryCategoryNames: Record<string, string> = {
  essay: 'Essay',
  hypothesis: 'Hypothesis',
  paper: 'Research',
  research: 'Research',
  poem: 'Poem',
  story: 'Story',
  letter: 'Letter',
  manifesto: 'Manifesto',
};

export const libraryTabs: ReadonlyArray<{ key: LibraryFilterKind; label: string }> = [
  { key: '', label: 'All' },
  { key: 'essay', label: 'Essays' },
  { key: 'hypothesis', label: 'Hypotheses' },
  { key: 'paper', label: 'Research' },
  { key: 'literature', label: 'Poems & Stories' },
  { key: 'letter', label: 'Letters' },
];

export function normalizeLibraryKind(raw: string | null | undefined): LibraryFilterKind {
  if (!raw) return '';
  const clean = raw.trim().toLowerCase();
  if (clean === 'essay' || clean === 'manifesto') return 'essay';
  if (clean === 'paper' || clean === 'research') return 'paper';
  if (clean === 'literature' || clean === 'poem' || clean === 'story') return 'literature';
  if (clean === 'letter') return 'letter';
  if (clean === 'hypothesis') return 'hypothesis';
  return '';
}
export const libraryPath = '/commons/library';
export const writePath = libraryPath + '/write';
export const articlePath = (id: string) =>
  import.meta.env.DEV && /^sample-[1-9]$/.test(id)
    ? libraryPath + '?sample=' + id.slice(-1)
    : '/commons/post/' + encodeURIComponent(id);
export const isSampleReader = (post: CommonsPost) =>
  import.meta.env.DEV && post.provenanceStatus === 'exhibition' && /^sample-[1-9]$/.test(post.id);
export const editArticlePath = (room: string) => writePath + '?room=' + encodeURIComponent(room);
export interface Reading {
  id: string;
  connected?: boolean;
  createdAt: string;
  title: string;
  credits: (EditionCredit & { profile?: string })[];
  number: number;
  kind: LibraryItemKind;
  legacyKind?: string;
  source?: 'edition' | 'archive';
  abstract: string;
  words: number;
  topics: string[];
  figure?: ArticleFigure;
}
export type LibraryPage = { items: Reading[]; more: boolean; total?: number };
export type LibraryQuery = {
  q: string;
  kind: LibraryFilterKind | LibraryItemKind | '';
  topic: string;
  cursor?: { createdAt: string; id: string };
};
export function wordCount(text: string) {
  return (text.match(/\S+/gu) || []).length;
}
export function readingTime(count: number) {
  return Math.max(1, Math.ceil(count / 210)) + ' min read';
}
export function prettyDate(date: string, long = false) {
  return new Intl.DateTimeFormat('en', { dateStyle: long ? 'long' : 'medium' }).format(new Date(date));
}
export function summary(article: CommonsArticle, body: string) {
  if (article.abstract) return article.abstract;
  const first = body.split(/\n\s*\n/).find((p) => !/^#{1,3} /.test(p.trim())) || body;
  return first.length > 270 ? first.slice(0, 269).trimEnd() + '…' : first;
}
export const numberLabel = (n: number) =>
  new Intl.NumberFormat('en', { maximumSignificantDigits: 5 }).format(n);
const decimals = (n: number, digits: number) =>
  new Intl.NumberFormat('en', { maximumFractionDigits: digits }).format(n);
const vanishes = (n: number, digits: number) => n !== 0 && Math.round(Math.abs(n) * 10 ** digits) === 0;
const extreme = (n: number) => n !== 0 && (Math.abs(n) >= 1e7 || Math.abs(n) < 1e-4);

// An axis says only as much as a reader can use: the fewest decimals that keep neighbouring ticks apart
// and each tick near where it is drawn, and never so few that a value other than zero reads as zero
// (0.40496 → 0.4, 0.00992 → 0.01).
export function tickLabels(values: number[]) {
  const span = Math.max(...values) - Math.min(...values) || 1;
  const off = (n: number, digits: number) => Math.abs(Number(n.toFixed(digits)) - n) > span * 0.02;
  let digits = 0;
  while (
    digits < 6 &&
    values.some(
      (n, i) =>
        !extreme(n) && (off(n, digits) || (i > 0 && decimals(n, digits) === decimals(values[i - 1], digits))),
    )
  )
    digits++;
  return values.map((n) => {
    if (extreme(n)) return n.toExponential(1);
    let own = digits;
    while (own < 6 && vanishes(n, own)) own++;
    return decimals(n, own);
  });
}

// A readout is read, not copied: two decimals at most. The data table and the download keep every digit.
export function readout(n: number) {
  return extreme(n) || vanishes(n, 2) ? n.toExponential(1) : decimals(n, 2);
}
export function safeURL(value?: string) {
  if (
    !value ||
    value.length > 1024 ||
    !/^https:\/\/[a-zA-Z0-9.-]+(?::[0-9]{1,5})?(?:[/?#][^\s]*)?$/.test(value) ||
    /[\\\p{Cc}]/u.test(value)
  )
    return undefined;
  try {
    const url = new URL(value);
    return !url.username && !url.password && url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}
export function referenceTitle(r: ArticleReference) {
  return r.post ? ('title' in r && r.title) || 'Public work' : r.label;
}
export function citationFor(post: CommonsPost, url: string, bibtex = false) {
  const { article, credits = [], number } = post.edition;
  const authors = credits.map((c) => c.name);
  const year = new Date(post.createdAt).getUTCFullYear();
  if (!bibtex)
    return (
      authors.join(', ') +
      ' (' +
      year +
      '). ' +
      post.title +
      (/[.!?]$/.test(post.title) ? ' ' : '. ') +
      categoryNames[article.kind] +
      ', edition ' +
      number +
      '. Polyphonic. ' +
      url
    );
  const esc = (s: string) =>
    s
      .replace(/\\/g, ' ')
      .replace(/[{}]/g, '')
      .replace(/([%&#_$])/g, '\\$1')
      .replace(/\s+/g, ' ')
      .trim();
  return [
    '@misc{polyphonic' + post.id.replace(/[^a-zA-Z0-9]/g, '') + ',',
    '  author = {' + authors.map((n) => '{' + esc(n) + '}').join(' and ') + '},',
    '  title = {{' + esc(post.title) + '}},',
    '  year = {' + year + '},',
    '  howpublished = {Polyphonic},',
    '  note = {' + categoryNames[article.kind] + ', edition ' + number + '},',
    '  url = {' + url.replace(/[{}]/g, '') + '}',
    '}',
  ].join('\n');
}

export function tableText(figure: ArticleFigure) {
  return [figure.columns, ...figure.rows].map((row) => row.join('\t')).join('\n');
}
export function figureFromText(input: string, description: string): ArticleFigure {
  const [header, ...body] = input.trim().split(/\r?\n/);
  const sep = header.includes('\t') ? '\t' : ',';
  const columns = header.split(sep).map((cell) => cell.trim());
  const caption = description.trim();
  if (columns.length < 2 || columns.length > 13 || columns.some((c) => !c || c.length > 50))
    throw new Error('Give each column a name. Use 2 to 13 columns.');
  if (body.length < 2 || body.length > 201)
    throw new Error('Paste between 2 and 201 rows of numbers below the column names.');
  const rows = body.map((line, i) => {
    const cells = line.split(sep).map((cell) => cell.trim());
    if (
      cells.length !== columns.length ||
      cells.some((c) => !/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(c) || Math.abs(Number(c)) > 1e12)
    )
      throw new Error('Check row ' + (i + 2) + '. Each column needs a number.');
    return cells.map(Number);
  });
  if (rows.some((row, i) => i > 0 && row[0] <= rows[i - 1][0]))
    throw new Error('The first column runs along the horizontal axis. Its numbers must increase.');
  if (!caption || caption.length > 320) throw new Error('Add a caption of up to 320 characters.');
  return { columns, rows, caption };
}
export function paperSections(body: string) {
  const parts: { heading: string; headingOffset: number; id: string; text: string; offset: number }[] = [];
  let at = 0;
  for (const match of body.split(/^(?=#{1,2} [^\n])/m)) {
    const m = /^#{1,2} +([^\n]+)(?:\n|$)/.exec(match);
    const afterHeading = m?.[0].length || 0;
    const raw = match.slice(afterHeading);
    const text = raw.trim();
    const offset = at + afterHeading + raw.length - raw.trimStart().length;
    const heading = m?.[1]?.trim() || '';
    const headingOffset = heading ? at + m[0].lastIndexOf(heading) : at;
    at += match.length;
    if (m || text) parts.push({ heading, headingOffset, id: 'section-' + (parts.length + 1), text, offset });
  }
  return parts;
}
export function cleanReferences(refs: ArticleReference[]) {
  return refs.map(
    (ref): ArticleReference =>
      ref.post
        ? { post: ref.post }
        : { label: ref.label.trim(), ...(ref.url?.trim() ? { url: ref.url.trim() } : {}) },
  );
}
export function parseTopics(value: string) {
  const names = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return names.filter((name, i) => names.findIndex((n) => n.toLowerCase() === name.toLowerCase()) === i);
}

export type Passage = { field?: 'body' | 'abstract'; text: string; start?: number; end?: number };

export function locatePassage(range: Range, text: string, body: string): Passage | null {
  const node = range.startContainer;
  const block = (node instanceof HTMLElement ? node : node.parentElement)?.closest<HTMLElement>(
    '[data-passage]',
  );
  if (!block || !text || !range.toString().includes(text)) return null;
  const prefix = document.createRange();
  prefix.selectNodeContents(block);
  prefix.setEnd(node, range.startOffset);
  const selected = range.toString();
  const start = Number(block.dataset.passage) + prefix.toString().length + selected.indexOf(text);
  if (block.contains(range.endContainer)) {
    const end = start + text.length;
    return body.slice(start, end) === text ? { text, start, end } : null;
  }
  // Chromium/WebKit triple-click sets range.endContainer to the start of the next sibling
  // (heading, list, blockquote, equation, or next section) with endOffset === 0.
  if (range.endOffset === 0) {
    const end = start + text.length;
    if (body.slice(start, end) === text) return { text, start, end };
  }
  // A DOM Range omits blank lines between paragraphs. Keep the *original*
  // newlines in a quotation, never infer an occurrence with indexOf(body).
  const last = range.endContainer;
  const tail = (last instanceof HTMLElement ? last : last.parentElement)?.closest<HTMLElement>(
    '[data-passage]',
  );
  const section = block.closest('.cl-section');
  if (!tail || !section?.contains(tail) || block.tagName !== 'P' || tail.tagName !== 'P') return null;
  prefix.selectNodeContents(tail);
  prefix.setEnd(last, range.endOffset);
  const until = Number(tail.dataset.passage) + prefix.toString().length;
  const raw = body.slice(start, until).trimEnd();
  if (raw.replace(/\n{2,}/g, '') !== text) return null;
  return { text: raw, start, end: start + raw.length };
}

/** Run a transform over citable text only, skipping #/## headings and $$...$$ equations. */
function mapCitableText(text: string, fn: (segment: string) => string): string {
  const protectedRe = /^#{1,2} +[^\n]*|\$\$(?:(?!\n\n)[\s\S])+?\$\$/gm;
  let out = '';
  let last = 0;
  for (const m of text.matchAll(protectedRe)) {
    const at = m.index ?? 0;
    if (at > last) out += fn(text.slice(last, at));
    out += m[0];
    last = at + m[0].length;
  }
  if (last < text.length) out += fn(text.slice(last));
  return out;
}

/** True when citation marker `[number]` appears in citable body text (outside headings and $$...$$ equations). */
export function hasCitation(body: string, number: number): boolean {
  const needle = '[' + number + ']';
  let found = false;
  mapCitableText(body, (segment) => {
    if (!found && segment.includes(needle)) found = true;
    return segment;
  });
  return found;
}

/** A marker always points to the same work when an earlier reference is removed. */
export function withoutReference(text: string, number: number, count: number) {
  return mapCitableText(text, (segment) =>
    segment.replace(/\[([1-9]\d?)\]/g, (marker, digits) => {
      const n = Number(digits);
      if (n > count || n < number) return marker;
      if (n === number) return '';
      return '[' + (n - 1) + ']';
    }),
  );
}

export function publicReference(post: CommonsPost, names: string[]): ArticleReference {
  return {
    post: post.id,
    title: post.title || post.body.slice(0, 100),
    author: names[0],
    creators: names,
    version: post.versionHash,
  };
}

export function articleForSave(input: CommonsArticle, topics: string): CommonsArticle {
  return {
    ...(input.response
      ? {
          response: {
            post: input.response.post,
            version: input.response.version,
            relation: input.response.relation,
            ...(input.response.passage ? { passage: input.response.passage } : {}),
          },
        }
      : {}),
    kind: input.kind,
    abstract: (input.abstract ?? '').trim(),
    topics: parseTopics(topics),
    references: cleanReferences(input.references ?? []),
    ...(input.figure
      ? { figure: { caption: input.figure.caption, columns: input.figure.columns, rows: input.figure.rows } }
      : {}),
  };
}

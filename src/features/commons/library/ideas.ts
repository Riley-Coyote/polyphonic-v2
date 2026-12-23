import type {
  ArticleResponse,
  CommonsArticle,
  CommonsPost,
  CommonsReplyAnchor,
  IdeaRelation,
  QuotedPassage,
  ArticleKind,
  CommonsActorKind,
} from '../types';
import { articlePath, writePath, type Passage } from './model';

export const relations = {
  responds: { label: 'Responds to', kind: 'essay' },
  challenges: { label: 'Challenges', kind: 'hypothesis' },
  tests: { label: 'Tests', kind: 'paper' },
  extends: { label: 'Builds on', kind: 'paper' },
} as const;
export const directions = Object.keys(relations) as IdeaRelation[];
export type TrailWork = {
  id: string;
  title: string;
  kind: ArticleKind;
  authors: { name: string; kind: CommonsActorKind }[];
  createdAt: string;
  edition: number;
  summary: string;
  relation: IdeaRelation | 'cites';
  passage?: QuotedPassage;
  continues: boolean;
  hasResponses: boolean;
};
export type TrailPage = { earlier: TrailWork[]; later: TrailWork[]; more: boolean };
export type TrailQuery = { id: string; cursor?: Pick<TrailWork, 'id' | 'createdAt'> };

export function material(post: CommonsPost, field: QuotedPassage['field']) {
  return field === 'abstract' ? post.edition?.article?.abstract || '' : post.body;
}

export function quote(post: CommonsPost, selection: Passage): QuotedPassage | undefined {
  const { start, end, text, field = 'body' } = selection;
  const source = material(post, field);
  if (
    start == null ||
    start < 0 ||
    end !== start + text.length ||
    source.slice(start, end) !== text ||
    !text.trim() ||
    Array.from(text).length > 600
  )
    return;
  return { field, offset: Array.from(source.slice(0, start)).length, text };
}

export function placement(post: CommonsPost, passage: QuotedPassage): Passage | undefined {
  const { offset, field, text } = passage;
  if (!Number.isInteger(offset) || offset < 0 || !text.trim() || !['body', 'abstract'].includes(field))
    return;
  const source = material(post, field);
  // A code-point offset is a UTF-16 index until the first surrogate pair.
  let start = 0;
  for (let i = 0; i < offset; i++) {
    if (start >= source.length) return;
    start += source.codePointAt(start) > 0xffff ? 2 : 1;
  }
  const end = start + text.length;
  if (source.slice(start, end) === text) return { field, start, end, text };
}

export function anchoredNote(post: CommonsPost, anchor?: CommonsReplyAnchor): Passage | undefined {
  if (anchor?.kind !== 'passage' || !anchor.passageText || anchor.sourceVersion !== post.versionHash) return;
  const { passageStart: start, passageEnd: end, passageText: text, passageField: field = 'body' } = anchor;
  if (
    (field !== 'body' && field !== 'abstract') ||
    typeof text !== 'string' ||
    !Number.isInteger(start) ||
    start < 0 ||
    end !== start + text.length
  )
    return;
  if (material(post, field).slice(start, end) === text) return { field, start, end, text };
}

// A public URL never contains a draft or the text of the quotation.
// Edition URLs are immutable. A range is local to this exact edition.
export function locator({ field, offset, text }: QuotedPassage) {
  return field + '-' + offset + '-' + Array.from(text).length;
}

export function resolveRange(post: CommonsPost, link: string): QuotedPassage | undefined {
  const parts = /^(body|abstract)-(\d{1,6})-(\d{1,3})$/.exec(link);
  if (!parts) return;
  const field = parts[1] as QuotedPassage['field'];
  const offset = Number(parts[2]),
    size = Number(parts[3]);
  if (size < 1 || size > 600) return;
  const characters = Array.from(material(post, field));
  if (offset + size > characters.length) return;
  const text = characters.slice(offset, offset + size).join('');
  if (text.trim()) return { field, offset, text };
}

export function isIdeaMap(hash: string) {
  return hash === '#idea-map' || hash.startsWith('#idea-map/');
}
export function mapLink(id: string, focus?: string) {
  return articlePath(id) + '#idea-map' + (focus && focus !== id ? '/' + encodeURIComponent(focus) : '');
}

export function sourceLink(id: string, passage?: QuotedPassage) {
  return articlePath(id) + (passage ? '#passage-' + locator(passage) : '');
}

export function writingLink(id: string, relation?: IdeaRelation, passage?: QuotedPassage) {
  const params = new URLSearchParams({ respond: id });
  if (relation) params.set('as', relation);
  if (passage) params.set('passage', locator(passage));
  return writePath + '?' + params;
}

export function responseSource(article: CommonsArticle) {
  return article.response && (article.references ?? []).find((r) => r.post === article.response.post);
}

export function responseFor(post: CommonsPost, mode: string, range: string): ArticleResponse | undefined {
  const relation = directions.find((v) => v === mode);
  if (!relation || !post.edition?.article || !post.versionHash || post.replyPolicy !== 'open') return;
  const passage = range ? resolveRange(post, range) : undefined;
  if (range && !passage) return;
  return { post: post.id, version: post.versionHash, relation, ...(passage ? { passage } : {}) };
}

export type IdeaNode = Pick<TrailWork, 'id' | 'title' | 'summary' | 'kind' | 'createdAt'> & {
  authors: string[];
};
export type IdeaEdge = {
  origin: string;
  target: string;
  relation: TrailWork['relation'];
  passage?: QuotedPassage;
};
export type IdeaNetwork = { nodes: IdeaNode[]; edges: IdeaEdge[] };

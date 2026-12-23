import type { PrivateDraft } from '../conversations/inboxContext';
import type { RoomEvent } from '../conversations/model';
import type { ArticleReference, ArticleResponse, CommonsArticle } from '../types';
import { directions, relations } from './ideas';
import { articleForSave, writePath } from './model';

export type WorkingCopy = PrivateDraft & { title: string; article: CommonsArticle; topics: string };

export function begin(
  draft?: RoomEvent,
  respond?: ArticleReference,
  response?: ArticleResponse,
): WorkingCopy {
  const article: CommonsArticle = draft?.article
    ? {
        ...draft.article,
        abstract: draft.article.abstract ?? '',
        topics: draft.article.topics ?? [],
        references: draft.article.references ?? [],
      }
    : {
        kind: response ? relations[response.relation].kind : 'essay',
        ...(response ? { response } : {}),
        abstract: '',
        topics: [],
        references: respond ? [respond] : [],
      };
  return {
    title: draft?.title || '',
    body: draft?.body || '',
    version: draft?.id,
    article,
    topics: article.topics.join(', '),
  };
}

export function unchanged(copy: WorkingCopy, draft?: RoomEvent) {
  if (
    !draft?.article ||
    copy.version !== draft.id ||
    copy.title.trim() !== draft.title ||
    copy.body.trim() !== draft.body
  )
    return false;
  const original = articleForSave(draft.article, (draft.article.topics ?? []).join(','));
  return JSON.stringify(original) === JSON.stringify(articleForSave(copy.article, copy.topics));
}

// Only a writer's own unsent pages are kept for refresh. Copies of a room
// draft live in the conversation provider and disappear on identity change.
const prefix = (actor: string) => 'polyphonic:writing:' + actor + ':';
export const articleKey = (room?: string, respond?: string) =>
  room ? 'article:' + room : 'unsent:' + (respond || '');
// Two unrelated passages of the same work can each have an unsent response.
export function responseKey(id: string, mode: string, range: string) {
  return mode ? [id, mode, range].join('~') : id;
}
export function resumePath(key: string) {
  if (!key) return writePath;
  const [id, mode, range] = key.split('~');
  const params = new URLSearchParams({ respond: id });
  if (directions.some((kind) => kind === mode)) params.set('as', mode);
  if (range) params.set('passage', range);
  return writePath + '?' + params;
}
export function recover(actor: string, key: string): WorkingCopy | undefined {
  if (!key.startsWith('unsent:')) return;
  try {
    const copy = JSON.parse(sessionStorage.getItem(prefix(actor) + key));
    if (
      copy &&
      typeof copy.title === 'string' &&
      typeof copy.body === 'string' &&
      typeof copy.topics === 'string' &&
      Array.isArray(copy.article?.references)
    )
      return copy;
  } catch {
    /* Storage may be disabled. */
  }
}
export function remember(actor: string, key: string, copy?: WorkingCopy) {
  if (!key.startsWith('unsent:')) return false;
  try {
    if (copy) sessionStorage.setItem(prefix(actor) + key, JSON.stringify(copy));
    else sessionStorage.removeItem(prefix(actor) + key);
    return true;
  } catch {
    return false;
  }
}
export function pendingPages(actor: string, drafts: Map<string, PrivateDraft>) {
  const pending = new Map<string, PrivateDraft>();
  try {
    const start = prefix(actor);
    for (let i = 0; i < sessionStorage.length; i++) {
      const name = sessionStorage.key(i);
      if (name?.startsWith(start + 'unsent:')) {
        const key = name.slice(start.length);
        const copy = recover(actor, key);
        if (copy) pending.set(key, copy);
      }
    }
  } catch {
    /* In-memory drafts remain available. */
  }
  drafts.forEach((copy, key) => {
    if (key.startsWith('unsent:')) pending.set(key, copy);
  });
  return Array.from(pending, ([key, draft]) => ({
    respond: key.slice('unsent:'.length),
    title: draft.title || 'Untitled',
    kind: draft.article?.kind || 'essay',
  }));
}

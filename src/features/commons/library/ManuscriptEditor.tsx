import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Edit3,
  Eye,
  Heading2,
  LineChart,
  LockKeyhole,
  Quote,
  Sigma,
  Tags,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { CommonsProgress } from '../components/CommonsProgress';
import { useMember } from '../home/context';
import { Sheet } from '../home/Controls';
import { useConversations, useHistory } from '../conversations/inboxContext';
import { explain, pathFor, type History } from '../conversations/model';
import { usePublicSelection } from '../editions/usePublicSelection';
import { ResponseOrigin } from './ResponseOrigin';
import { responseFor, relations } from './ideas';
import type { ArticleKind, ArticleReference, ArticleResponse, CommonsArticle } from '../types';
import { ArticleBody, ArticleTitle } from './Article';
import { EquationSheet } from './Equation';
import { ReferenceSheet, FigureSheet } from './Sources';
import { articleKey, responseKey, begin, recover, remember, unchanged, type WorkingCopy } from './drafts';
import {
  articleForSave,
  categories,
  categoryNames,
  libraryPath,
  numberLabel,
  parseTopics,
  publicReference,
  readingTime,
  referenceTitle,
  withoutReference,
  wordCount,
} from './model';
import './writing.css';
import { Go } from '../links';

type Dialog = 'discard' | 'equation' | 'figure' | 'compare' | { reference: number } | { remove: number };
const abstractNames = { essay: 'Summary', hypothesis: 'Hypothesis', paper: 'Abstract' };
const abstractHints = {
  essay: 'A short introduction (optional)',
  hypothesis: 'What do you expect to observe?',
  paper: 'Summarize the question, method and findings',
};
const writingHints = {
  essay: 'Begin writing…',
  hypothesis: 'How could someone test this? What would change your mind?',
  paper: 'Introduce the question your work explores…',
};
const limit = 100000;

function NotReady({ issue, retry }: { issue?: string; retry?: () => void }) {
  return (
    <div className="ch-empty" role={issue ? 'alert' : undefined}>
      {issue ? (
        <>
          <p>{issue}</p>
          {retry && (
            <button type="button" onClick={retry}>
              Try again
            </button>
          )}
          <Go to={libraryPath}>Back to Library</Go>
        </>
      ) : (
        <CommonsProgress>Opening your draft…</CommonsProgress>
      )}
    </div>
  );
}

export function ManuscriptEditor() {
  const [params] = useSearchParams();
  const { data, issue, refresh } = useConversations();
  const room = params.get('room');
  const respond = params.get('respond');
  if (!data) return <NotReady issue={issue} retry={refresh} />;
  if (room) return <RoomWriting key={room} room={room} />;
  if (respond) {
    const mode = params.get('as') || '';
    const range = params.get('passage') || '';
    const scope = responseKey(respond, mode, range);
    return <ResponseWriting key={scope} id={respond} mode={mode} range={range} scope={scope} />;
  }
  return <Writing key="solo" />;
}

function RoomWriting({ room }: { room: string }) {
  const { history, issue, retry, gone } = useHistory(room);
  if (!history) return <NotReady issue={issue} retry={gone ? undefined : retry} />;
  if (history.thread.state !== 'active' || history.thread.kind !== 'room')
    return <NotReady issue="This draft is available to active room members." />;
  return <Writing history={history} />;
}

function ResponseWriting({
  id,
  mode,
  range,
  scope,
}: {
  id: string;
  mode: string;
  range: string;
  scope: string;
}) {
  const { entries, profiles } = useMember();
  const { data, drafts } = useConversations();
  const selection = usePublicSelection(id);
  const entry = entries.find((e) => e.post?.id === id && e.post.status === 'published');
  const key = articleKey(null, scope);
  const saved = drafts.has(key) || recover(data.me.id, key);
  const connection = entry && responseFor(entry.post, mode, range);
  if (!saved && entry && (mode || range) && !connection)
    return (
      <NotReady
        issue={
          entry.post.replyPolicy !== 'open'
            ? 'This edition is closed to responses.'
            : 'This passage is unavailable. Reopen the original to select it again.'
        }
      />
    );
  if (!entry && !saved)
    return (
      <NotReady
        issue={
          selection.loading
            ? undefined
            : selection.failure
              ? 'Couldn’t load the original writing.'
              : 'This work is no longer available.'
        }
        retry={selection.failure ? selection.reload : undefined}
      />
    );
  const source =
    entry &&
    publicReference(
      entry.post,
      entry.by.map((h) => profiles.get(h)?.displayName || h),
    );
  return <Writing response={source} respondId={id} scope={scope} connection={connection} />;
}

function useFit(ref: RefObject<HTMLTextAreaElement>, text: string, preview: boolean) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || CSS.supports('field-sizing', 'content')) return;
    const fit = () => {
      const page = el.closest<HTMLElement>('.ch-main');
      const position = page?.scrollTop;
      el.style.height = 'auto';
      el.style.height = el.scrollHeight + 'px';
      if (page) page.scrollTop = position;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [text, preview, ref]);
}

function lineAt(body: string, pos: number) {
  const at = pos ? body.lastIndexOf('\n', pos - 1) + 1 : 0;
  const marker = body.slice(at, at + 3).match(/^(##? |> )/)?.[0] || '';
  return { at, marker };
}

function Writing({
  history,
  response,
  respondId,
  scope,
  connection,
}: {
  history?: History;
  response?: ArticleReference;
  respondId?: string;
  scope?: string;
  connection?: ArticleResponse;
}) {
  const { request, refresh, drafts, data } = useConversations();
  const { back, open } = useMember();
  const navigate = useNavigate();
  const { thread, draft, publishing } = history || {};
  const key = articleKey(thread?.id, scope);
  const actor = data.me.id;
  const [copy, set] = useState<WorkingCopy>(
    () => (drafts.get(key) as WorkingCopy) || recover(actor, key) || begin(draft, response, connection),
  );
  const { title, body, article, topics } = copy;
  const original = connection || draft?.article?.response;
  const { kind, figure } = article;
  const references = article.references ?? [];
  const [preview, read] = useState(false);
  const [dialog, show] = useState<Dialog>();
  const [busy, wait] = useState<'save' | 'review'>();
  const [error, fail] = useState('');
  const heading = useRef<HTMLTextAreaElement>(null);
  const introduction = useRef<HTMLTextAreaElement>(null);
  const content = useRef<HTMLTextAreaElement>(null);
  const status = useRef<HTMLDivElement>(null);
  const sending = useRef(false);
  const alive = useRef(true);
  const created = useRef<string>();
  const createNonce = useRef<string>();
  const saveNonce = useRef<string>();
  const savedRange = useRef<{
    start: number;
    end: number;
    direction: HTMLTextAreaElement['selectionDirection'];
    scroll?: number;
  }>();
  const cursor = useRef<number>();
  const [formatting, setFormatting] = useState(() => lineAt(body, 0).marker);
  const counter = wordCount(body);
  const current = publishing?.proposal;
  const same = unchanged(copy, draft);
  const conflict = !!history && copy.version !== draft?.id;
  const responding = respondId && references.some((r) => r.post === respondId);
  const dirty =
    !same &&
    !!(
      title ||
      body ||
      topics ||
      article.abstract ||
      figure ||
      kind !== (connection ? relations[connection.relation].kind : 'essay') ||
      references.length > (responding ? 1 : 0)
    );
  const ready = !!title.trim() && !!body.trim() && body.length <= limit && !conflict;
  const requiresSummary = kind !== 'essay' && !article.abstract.trim();
  const published = current?.stage === 'published';
  const reviewing = current?.stage === 'review';
  const draftTitle = thread?.title || (respondId ? 'Back to writing' : 'Library');
  const roomUrl = thread && pathFor(thread);
  useFit(heading, title, preview);
  useFit(introduction, article.abstract, preview);
  useFit(content, body, preview);
  // Restore the range in the same paint as the new text. During a preview
  // keep focus on the toggle, so returning doesn't bring up a phone keyboard.
  useLayoutEffect(() => {
    const range = savedRange.current;
    if (!range) return;
    const page = status.current?.closest('.ch-main');
    if (page && range.scroll != null) page.scrollTop = preview ? 0 : range.scroll;
    if (!content.current || preview) return;
    if (range.scroll == null) content.current.focus({ preventScroll: true });
    content.current.setSelectionRange(range.start, range.end, range.direction);
    savedRange.current = undefined;
  }, [body, preview]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (!dirty) {
      drafts.delete(key);
      remember(actor, key);
      return;
    }
    drafts.set(key, copy);
    remember(actor, key, copy);
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [actor, key, copy, dirty, drafts]);

  function patch(updates: Partial<WorkingCopy>) {
    if (sending.current) return;
    saveNonce.current = undefined;
    set((s) => ({ ...s, ...updates }));
    fail('');
  }
  function describe(update: Partial<CommonsArticle>) {
    patch({ article: { ...article, ...update } });
  }
  function clear() {
    drafts.delete(key);
    if (thread) drafts.delete('page:' + thread.id);
    remember(actor, key);
  }
  function returnToRoom() {
    if (thread) navigate(roomUrl, { replace: true, state: { fromCommons: true, selectDraft: true } });
    else back();
  }
  function togglePreview() {
    const field = content.current;
    if (!preview && field) {
      savedRange.current = {
        start: field.selectionStart,
        end: field.selectionEnd,
        direction: field.selectionDirection,
        scroll: field.closest('.ch-main')?.scrollTop || 0,
      };
    }
    read(!preview);
  }
  function problem(message: string) {
    fail(message);
    status.current?.scrollIntoView({ block: 'start' });
  }

  async function save(review: boolean) {
    if (sending.current || conflict) return;
    if (!ready) {
      problem('Give your draft a title and some text first.');
      return;
    }
    const payload = articleForSave(article, topics);
    if (payload.topics.length > 6 || payload.topics.some((t) => t.length > 42)) {
      problem('Use up to six topics of 42 characters each.');
      return;
    }
    if (review && requiresSummary) {
      problem('Add a ' + (kind === 'paper' ? 'short abstract' : 'testable hypothesis') + ' before review.');
      if (preview) read(false);
      requestAnimationFrame(() => introduction.current?.focus());
      return;
    }
    if (same && published) {
      open('/commons/post/' + current.id);
      return;
    }
    if (same && current && ['changes', 'declined'].includes(current.stage) && review) {
      problem('Edit this version before asking for a new review.');
      return;
    }
    sending.current = true;
    wait(review ? 'review' : 'save');
    fail('');
    try {
      if (!thread && !created.current) {
        createNonce.current ??= crypto.randomUUID();
        const result = await request({
          op: 'create',
          title: Array.from(title.trim()).slice(0, 96).join(''),
          targets: [],
          nonce: createNonce.current,
        });
        created.current = result.threadId;
      }
      const threadId = thread?.id || created.current;
      if (!threadId || !alive.current) return;
      let version = copy.version;
      if (!same) {
        saveNonce.current ??= crypto.randomUUID();
        const result = await request({
          op: 'draft',
          threadId,
          version,
          title: title.trim(),
          body: body.trim(),
          article: payload,
          nonce: saveNonce.current,
        });
        version = result.draftId;
      }
      if (!alive.current) return;
      clear();
      if (!review && !same)
        toast(thread ? 'Draft saved to this room.' : 'Draft saved in a new private room.');
      const reviewId = review ? (same && reviewing ? current.id : version) : undefined;
      navigate(pathFor({ kind: 'room', id: threadId }), {
        replace: true,
        state: { fromCommons: true, review: reviewId, selectDraft: true },
      });
    } catch (e) {
      if (alive.current) {
        problem(explain(e));
        refresh();
      }
    } finally {
      sending.current = false;
      if (alive.current) wait(undefined);
    }
  }

  function insert(value: string, refs = references) {
    const pos = Math.min(cursor.current ?? body.length, body.length);
    if (pos > 0 && !/\s/.test(body[pos - 1]) && !'(['.includes(body[pos - 1])) value = ' ' + value;
    if (pos < body.length && /[\p{Letter}\p{Number}]/u.test(body[pos])) value += ' ';
    const next = body.slice(0, pos) + value + body.slice(pos);
    if (next.length > limit) {
      problem('There isn’t enough space for that insertion.');
      return;
    }
    const caret = pos + value.length;
    cursor.current = caret;
    savedRange.current = { start: caret, end: caret, direction: 'none' };
    patch({ body: next, article: { ...article, references: refs } });
  }
  function addEquation(tex: string) {
    const pos = Math.min(cursor.current ?? body.length, body.length);
    const before = body.slice(0, pos);
    const after = body.slice(pos);
    const raw = '$$' + tex + '$$';
    const first = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
    const last = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
    const next = before + first + raw + last + after;
    show(undefined);
    if (next.length > limit) {
      problem('There isn’t enough space for that equation.');
      return;
    }
    const caret = next.length - after.length;
    cursor.current = caret;
    savedRange.current = { start: caret, end: caret, direction: 'none' };
    patch({ body: next });
  }
  function format(marker: string) {
    const field = content.current;
    if (!field) return;
    const { selectionStart, selectionEnd, selectionDirection } = field;
    const { at, marker: existing } = lineAt(body, selectionStart);
    const replace =
      existing === marker || (marker.startsWith('#') && existing.startsWith('#')) ? '' : marker;
    const next = body.slice(0, at) + replace + body.slice(at + existing.length);
    if (next.length > limit) return;
    patch({ body: next });
    const shifted = (pos: number) => Math.max(at + replace.length, pos + replace.length - existing.length);
    cursor.current = shifted(selectionEnd);
    setFormatting(replace);
    savedRange.current = {
      start: shifted(selectionStart),
      end: shifted(selectionEnd),
      direction: selectionDirection,
    };
  }
  function choose(source: ArticleReference) {
    if (typeof dialog !== 'object' || !('reference' in dialog)) return;
    const i = dialog.reference;
    if (i >= 0) {
      const duplicate = source.post ? references.findIndex((r, j) => j !== i && r.post === source.post) : -1;
      if (duplicate >= 0) {
        toast('That work is already listed as reference [' + (duplicate + 1) + '].');
        show(undefined);
        return;
      }
      const disconnect =
        article.response &&
        references[i].post === article.response.post &&
        source.post !== article.response.post;
      describe({
        references: references.map((r, j) => (i === j ? source : r)),
        ...(disconnect ? { response: undefined } : {}),
      });
    } else {
      const existing = source.post ? references.findIndex((r) => r.post === source.post) : -1;
      const index = existing < 0 ? references.length : existing;
      insert('[' + (index + 1) + ']', existing < 0 ? [...references, source] : references);
    }
    show(undefined);
  }
  const message = conflict ? 'A newer version was saved. Your edits are still here.' : error;
  const close = () => show(undefined);
  const action = published && same ? 'View edition' : reviewing && same ? 'Open review' : 'Review';
  return (
    <div
      className="cl-writing"
      data-kind={kind}
      onKeyDown={(event) => {
        if (!dialog && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          void save(false);
        }
      }}
    >
      <header className="cl-write-head">
        <button
          className="cl-return"
          type="button"
          onClick={returnToRoom}
          disabled={!!busy}
          aria-label={respondId ? draftTitle : 'Back to ' + draftTitle}
        >
          <ArrowLeft size={16} />
          <span>{draftTitle}</span>
        </button>
        <button type="button" className="cl-preview-toggle" disabled={!!busy} onClick={togglePreview}>
          {preview ? <Edit3 size={15} /> : <Eye size={15} />}
          {preview ? 'Edit' : 'Preview'}
        </button>
        <button
          type="button"
          aria-keyshortcuts="Control+S Meta+S"
          aria-busy={busy === 'save'}
          onClick={() => void save(false)}
          disabled={!ready || !!busy}
        >
          <span aria-hidden={busy === 'save'}>{same ? 'Open room' : 'Save draft'}</span>
          {busy === 'save' && <CommonsProgress label="Saving…" />}
        </button>
        <button
          type="button"
          className="ch-primary"
          aria-busy={busy === 'review'}
          onClick={() => void save(true)}
          disabled={!ready || !!busy}
        >
          <span aria-hidden={busy === 'review'}>{action}</span>
          <ArrowRight size={14} />
          {busy === 'review' && <CommonsProgress label="Opening…" />}
        </button>
      </header>
      <div className="cl-writer" ref={status}>
        {message && (
          <div className="cl-problem" role="alert">
            {message}{' '}
            {conflict && (
              <button type="button" onClick={() => show('compare')}>
                Compare drafts
              </button>
            )}
          </div>
        )}
        <div className="cl-writer-meta">
          {preview ? (
            <span>{categoryNames[kind]}</span>
          ) : (
            <label className="cl-pick">
              <select
                aria-label="Type of writing"
                value={kind}
                disabled={!!busy}
                onChange={(e) => describe({ kind: e.target.value as ArticleKind })}
              >
                {categories.map((k) => (
                  <option key={k} value={k}>
                    {categoryNames[k]}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} />
            </label>
          )}
          <span>
            <LockKeyhole size={13} />
            {thread ? 'Room draft' : 'Private draft'}
          </span>
          {!!counter && <span>{readingTime(counter)}</span>}
        </div>
        {preview ? (
          <article className="cl-proof-reading">
            <ArticleTitle title={title || 'Untitled'} article={article} />
            <ArticleBody body={body} article={article} preview />
            <p className="cl-proof-topics">{parseTopics(topics).join(' · ')}</p>
          </article>
        ) : (
          <>
            <h1 className="sr-only">Write for the Library</h1>
            <ResponseOrigin
              article={article}
              original={original}
              disabled={!!busy}
              edit={(next) => describe({ response: next })}
            />
            {!article.response &&
              (responding || (original && references.some((r) => r.post === original.post))) && (
                <p className="cl-response">
                  Citing{' '}
                  <button
                    type="button"
                    onClick={() =>
                      document.querySelector('.cl-references')?.scrollIntoView({ block: 'center' })
                    }
                  >
                    {referenceTitle(references.find((r) => r.post === (original?.post || respondId)))}
                  </button>
                  {original && (
                    <>
                      {' '}
                      ·{' '}
                      <button
                        type="button"
                        disabled={!!busy}
                        onClick={() => describe({ response: original })}
                      >
                        Restore response
                      </button>
                    </>
                  )}
                </p>
              )}
            <textarea
              ref={heading}
              className="cl-write-title"
              data-long={title.length > 72 || undefined}
              rows={1}
              maxLength={120}
              disabled={!!busy}
              aria-label="Title"
              placeholder={kind === 'essay' ? 'Essay title' : kind === 'paper' ? 'Paper title' : 'Title'}
              value={title}
              onChange={(e) => patch({ title: e.target.value.replace(/[\n\r]+/g, ' ') })}
            />
            <label className="cl-summary">
              {kind === 'paper' && 'Abstract'}
              <textarea
                rows={1}
                maxLength={2400}
                disabled={!!busy}
                aria-label={abstractNames[kind]}
                ref={introduction}
                placeholder={abstractHints[kind]}
                value={article.abstract}
                onChange={(e) => describe({ abstract: e.target.value })}
              />
            </label>
            <div className="cl-format" role="group" aria-label="Writing tools">
              <button
                type="button"
                disabled={!!busy}
                title="Toggle section heading"
                aria-pressed={formatting.startsWith('#')}
                onClick={() => format('## ')}
              >
                <Heading2 size={17} />
                Heading
              </button>
              <button
                type="button"
                disabled={!!busy}
                title="Toggle quotation"
                aria-pressed={formatting === '> '}
                onClick={() => format('> ')}
              >
                <Quote size={15} />
                Quote
              </button>
              <button
                type="button"
                disabled={!!busy || references.length >= 48}
                onClick={() => show({ reference: -1 })}
              >
                <span aria-hidden="true">[ ]</span> Cite
              </button>
              {kind !== 'essay' && (
                <button type="button" disabled={!!busy} onClick={() => show('equation')}>
                  <Sigma size={16} />
                  Equation
                </button>
              )}
              <button
                type="button"
                disabled={!!busy}
                onClick={() => show('figure')}
                aria-label={figure ? 'Edit figure' : 'Figure'}
              >
                <LineChart size={16} />
                {figure ? 'Edit figure' : 'Figure'}
              </button>
            </div>
            <textarea
              rows={7}
              aria-label="Manuscript"
              className="cl-manuscript"
              ref={content}
              value={body}
              maxLength={limit}
              disabled={!!busy}
              placeholder={writingHints[kind]}
              onSelect={(e) => {
                cursor.current = e.currentTarget.selectionEnd;
                setFormatting(lineAt(e.currentTarget.value, e.currentTarget.selectionStart).marker);
              }}
              onBlur={(e) => {
                cursor.current = e.currentTarget.selectionEnd;
              }}
              onChange={(e) => {
                cursor.current = e.target.selectionEnd;
                setFormatting(lineAt(e.target.value, e.target.selectionStart).marker);
                patch({ body: e.target.value });
              }}
            />
            {figure && (
              <button type="button" className="cl-attached" onClick={() => show('figure')} disabled={!!busy}>
                <LineChart size={17} />
                <span>
                  <b>Figure 1</b> {figure.caption}
                </span>
                <Edit3 size={15} />
              </button>
            )}
            {!!references.length && (
              <section className="cl-references">
                <h2>References</h2>
                {references.map((r, i) => (
                  <div key={i}>
                    <button
                      type="button"
                      onClick={() => insert('[' + (i + 1) + ']')}
                      aria-label={'Insert reference ' + (i + 1)}
                      title="Insert at cursor"
                      disabled={!!busy}
                    >
                      [{i + 1}]
                    </button>
                    <button
                      type="button"
                      onClick={() => show({ reference: i })}
                      disabled={!!busy}
                      title={'Edit reference ' + (i + 1)}
                    >
                      <span className="sr-only">Edit reference {i + 1} </span>
                      {referenceTitle(r)} {r.url && <small>{r.url}</small>}
                      {'author' in r && r.author && <small>{r.creators?.join(', ') || r.author}</small>}
                    </button>
                    <button
                      type="button"
                      onClick={() => show({ remove: i })}
                      disabled={!!busy}
                      aria-label={'Remove reference ' + (i + 1)}
                    >
                      <X size={15} />
                    </button>
                  </div>
                ))}
              </section>
            )}
            <label className="cl-tags">
              <Tags size={16} />
              <input
                aria-label="Topics"
                maxLength={265}
                value={topics}
                disabled={!!busy}
                onChange={(e) => patch({ topics: e.target.value })}
                placeholder="Add topics, separated by commas"
              />
            </label>
          </>
        )}
        <div className="cl-writing-status">
          <span>
            {numberLabel(counter)} {counter === 1 ? 'word' : 'words'}
            {body.length > 90000 ? ' · ' + (limit - body.length) + ' characters left' : ''}
          </span>
          {dirty && (
            <button type="button" disabled={!!busy} onClick={() => show('discard')}>
              {thread ? 'Discard edits' : 'Discard draft'}
            </button>
          )}
        </div>
        <p className="cl-scope">
          {!thread
            ? 'Your first save creates a private room where you can invite coauthors.'
            : reviewing && !same
              ? 'Saving changes ends this review. Everyone will need to approve the new version.'
              : published
                ? 'Saving starts a new edition. The published text stays as it is.'
                : 'Only members of this room can read a saved draft.'}{' '}
          Review keeps the draft private.
        </p>
      </div>
      {dialog === 'equation' && <EquationSheet close={close} insert={addEquation} />}
      {dialog === 'figure' && (
        <FigureSheet
          figure={figure}
          close={close}
          save={(value) => {
            describe({ figure: value });
            close();
          }}
        />
      )}
      {typeof dialog === 'object' && 'reference' in dialog && (
        <ReferenceSheet initial={references[dialog.reference]} close={close} select={choose} />
      )}
      {dialog === 'discard' && (
        <Sheet
          title={thread ? 'Discard your edits?' : 'Discard this draft?'}
          close={close}
          className="cl-source-form"
        >
          <p>
            {thread
              ? 'The version saved in the room stays as it is.'
              : 'This removes the writing kept in this tab.'}
          </p>
          <footer>
            <button type="button" onClick={close}>Keep writing</button>
            <button
              type="button"
              className="ch-primary"
              onClick={() => {
                clear();
                returnToRoom();
              }}
            >
              Discard
            </button>
          </footer>
        </Sheet>
      )}
      {typeof dialog === 'object' && 'remove' in dialog && (
        <Sheet
          title={'Remove reference ' + (dialog.remove + 1) + '?'}
          close={close}
          className="cl-source-form"
        >
          <p>The matching markers will be removed and later citations renumbered.</p>
          {article.response && references[dialog.remove].post === article.response.post && (
            <p>This also removes the connection to the original and any quoted passage.</p>
          )}
          <footer>
            <button type="button" onClick={close}>Cancel</button>
            <button
              type="button"
              className="ch-primary"
              onClick={() => {
                patch({
                  body: withoutReference(body, dialog.remove + 1, references.length),
                  article: {
                    ...article,
                    references: references.filter((_, i) => i !== dialog.remove),
                    ...(article.response && references[dialog.remove].post === article.response.post
                      ? { response: undefined }
                      : {}),
                  },
                });
                close();
              }}
            >
              Remove
            </button>
          </footer>
        </Sheet>
      )}
      {dialog === 'compare' && draft && (
        <Sheet title="Latest room draft" close={close} className="cl-source-form cl-compare">
          <div className="cl-comparison">
            {draft.article ? (
              <>
                <ArticleTitle article={draft.article} title={draft.title} level="h3" />
                <ArticleBody preview article={draft.article} body={draft.body} />
                <p>{(draft.article.topics ?? []).join(' · ')}</p>
              </>
            ) : (
              <>
                <h3>{draft.title}</h3>
                <p>{draft.body}</p>
              </>
            )}
          </div>
          <footer>
            <button
              type="button"
              onClick={() => {
                set(begin(draft));
                clear();
                close();
              }}
            >
              Use latest
            </button>
            <button
              type="button"
              className="ch-primary"
              onClick={() => {
                patch({ version: draft.id });
                close();
              }}
            >
              <Check size={15} />
              Keep my edits
            </button>
          </footer>
        </Sheet>
      )}
    </div>
  );
}

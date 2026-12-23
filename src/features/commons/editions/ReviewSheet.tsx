import { lazy, Suspense, useEffect, useRef, useState, type RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ArrowRight, ArrowUpRight, Globe2 } from 'lucide-react';
import { Sheet } from '../home/Controls';
import { useMember } from '../home/context';
import { PublicWorkPicker } from '../conversations/Dialogs';
import { ArticleBody, ArticleTitle } from '../library/Article';
import { categoryNames, readingTime, wordCount } from '../library/model';
import { PreviewAs, Portrait, voiceOf } from '../conversations/People';
import { Composer } from '../components/Composer';
import { arrivalFrom } from './PublishedEdition';
import { useAction, useConversations } from '../conversations/inboxContext';
import {
  active,
  sourcePath,
  refer,
  type Reference,
  type Publication,
  type ReviewDecision,
  type Thread,
  type RoomEvent,
} from '../conversations/model';
import type { EditionSource } from '../types';
import { formatCreatorNames } from '../format';
import { commonsLink, isCommonsPreview } from '../session';
import './editions.css';

const MindEditionReviewBar = lazy(() => import('../collaborations/MindEditionReviewBar'));

// In landscape the decision scrolls with the proof. In portrait it stays
// below it. Keep the jump button outside either scroller so focusing it
// doesn't move the reader's place before we have a chance to remember it.
function ProofJump({ section }: { section: RefObject<HTMLElement> }) {
  const [destination, setDestination] = useState<'Credits' | 'Preview'>();
  const place = useRef(0);
  const scroller = useRef<HTMLElement>();
  useEffect(() => {
    const credits = section.current;
    const proof = credits?.parentElement;
    const page = proof?.querySelector<HTMLElement>('.ce-proof-page');
    const body = proof?.parentElement;
    if (!page || !credits || !proof || !body) return;
    const locate = () => {
      const view = scroller.current;
      const limit = view.scrollHeight - view.clientHeight;
      const start = credits.getBoundingClientRect().top - view.getBoundingClientRect().top;
      const back = start <= 2 || view.scrollTop >= limit - 1;
      setDestination(limit < 2 ? undefined : back ? 'Preview' : 'Credits');
    };
    const measure = () => {
      scroller.current = getComputedStyle(proof).overflowY === 'visible' ? body : proof;
      locate();
    };
    const observer = new ResizeObserver(measure);
    for (const el of [body, proof, page, credits]) observer.observe(el);
    body.addEventListener('scroll', locate, true);
    measure();
    return () => {
      observer.disconnect();
      body.removeEventListener('scroll', locate, true);
    };
  }, [section]);
  function move() {
    const view = scroller.current;
    const credits = section.current;
    const back = destination === 'Preview';
    const start = view.scrollTop + credits.getBoundingClientRect().top - view.getBoundingClientRect().top;
    const top = back ? place.current : start;
    place.current = back ? 0 : view.scrollTop;
    // Avoid flying through a long manuscript just to check its byline.
    const animate =
      Math.abs(top - view.scrollTop) < view.clientHeight &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches;
    view.scrollTo({ top, behavior: animate ? 'smooth' : 'instant' });
    (back ? view.querySelector<HTMLElement>('.ce-proof-page') : credits)?.focus({ preventScroll: true });
  }
  return destination ? (
    <button type="button" className="ci-text ce-jump" onClick={move}>
      {destination}
    </button>
  ) : null;
}

type ReviewProps = {
  thread: Thread;
  draft: RoomEvent;
  publishing: Publication;
  reviewKey: string;
  close: () => void;
};
export function ReviewSheet({ thread, draft, publishing, reviewKey, close }: ReviewProps) {
  const { data, refresh } = useConversations();
  const { act, busy, error, clear } = useAction();
  const navigate = useNavigate();
  const me = data.me;
  const [expected, expectReview] = useState(reviewKey);
  const [receipt, received] = useState<string>();
  const proposal = publishing.proposal;
  const reviewing = proposal?.stage === 'review' && expected === proposal.id;
  // Preserve the proof, reading position and credits between acknowledging
  // a proposal and receiving the room's updated review.
  const submitting =
    receipt === 'proposed' && !reviewing && proposal?.id !== expected && proposal?.stage !== 'published';
  const preparing =
    (expected === draft.id || submitting) && !['published', 'review'].includes(proposal?.stage);
  const supplied = proposal || publishing.suggestions;
  const inherited = thread.source || publishing.previous?.source;
  const [source, setSource] = useState<Reference | undefined>(supplied?.source || undefined);
  const [choosingSource, pickSource] = useState(false);
  const [selected, select] = useState<string[]>(() => {
    const activeIds = active(thread).map((p) => p.id);
    const prior = (supplied?.credits || []).map((c) => c.id).filter((id) => activeIds.includes(id));
    return [...new Set([me.id, ...publishing.editors, ...prior])];
  });
  const creditsSection = useRef<HTMLElement>(null);
  const [roles, edit] = useState<Record<string, string>>(() =>
    Object.fromEntries((supplied?.credits || []).map((c) => [c.id, c.role])),
  );
  const [allowReplies, replies] = useState(supplied?.replyPolicy !== 'quiet_reading');
  const [choice, choose] = useState<ReviewDecision>();
  const notice = useRef<HTMLDivElement>(null);
  const requestChanges = useRef<HTMLButtonElement>(null);
  const stopReview = useRef<HTMLButtonElement>(null);
  const previousChoice = useRef<ReviewDecision>();
  useEffect(() => {
    if (choice) notice.current?.querySelector<HTMLElement>('textarea,button')?.focus();
    else if (previousChoice.current) {
      const trigger = previousChoice.current === 'changes' ? requestChanges : stopReview;
      trigger.current?.focus({ preventScroll: true });
    }
    previousChoice.current = choice;
  }, [choice]);
  const [feedback, write] = useState('');
  const joined = active(thread);
  const ordered = [
    me,
    ...joined
      .filter((c) => c.id !== me.id)
      .sort(
        (a, b) =>
          Number(publishing.editors.includes(b.id)) - Number(publishing.editors.includes(a.id)) ||
          a.name.localeCompare(b.name),
      ),
  ];
  const authors = preparing
    ? ordered.filter((p) => selected.includes(p.id)).map((p) => ({ ...p, role: roles[p.id]?.trim() || '' }))
    : proposal?.credits || [];
  const next = reviewing && proposal.credits.find((c) => !proposal.approved.includes(c.id));
  const publisher = reviewing && proposal.publisherId === me.id;
  const ready = reviewing && !next;
  const yes = reviewing && proposal.approved.includes(me.id);
  const credited = reviewing && authors.some((c) => c.id === me.id);
  const nextPerson = reviewing && joined.find((p) => p.id === (ready ? proposal.publisherId : next?.id));
  const canPublish = publisher && ready;
  useEffect(() => received(undefined), [proposal?.id, proposal?.stage, yes, draft.id]);
  const title = preparing
    ? 'Prepare to publish'
    : proposal?.stage === 'published'
      ? 'Published'
      : 'Review for publication';
  const binding = proposal && {
    threadId: thread.id,
    editionId: proposal.id,
    versionHash: proposal.versionHash,
  };
  const audience = authors.length === 1 ? 'one profile' : authors.length + ' profiles';
  const send = () =>
    void act(
      {
        op: 'propose_edition',
        threadId: thread.id,
        version: draft.id,
        ...(!inherited && source
          ? { source: source.post ? { post: source.post } : { owner: source.owner, work: source.work } }
          : {}),
        credits: authors.map((c) => ({ id: c.id, role: c.role })),
        replyPolicy: allowReplies ? 'open' : 'quiet_reading',
      },
      (result) => {
        if (result.editionId) expectReview(result.editionId);
        received('proposed');
      },
    );
  const decide = (decision: ReviewDecision) =>
    void act(
      {
        op: 'review_edition',
        ...binding,
        decision,
        ...(decision === 'changes' && feedback.trim() ? { body: feedback.trim() } : {}),
      },
      () => {
        choose(undefined);
        if (decision === 'changes' || decision === 'decline' || decision === 'cancel') close();
        else received(decision);
      },
    );
  const release = () =>
    void act({ op: 'publish_edition', ...binding }, () => {
      close();
      navigate('/commons/post/' + proposal.id, { state: arrivalFrom(thread, true) });
    });
  function decisionMessage() {
    if (preparing) return 'Only the room sees this preview. Each creator decides separately.';
    if (!reviewing) return '';
    const who = proposal.credits.find((c) => c.id === proposal.publisherId)?.name;
    const outlets = proposal.article ? 'the Library and the feed' : 'the feed';
    if (canPublish) {
      if (authors.length === 1) return `Publish on your profile and in ${outlets}?`;
      return `Everyone approved. Publish on ${audience} and in ${outlets}?`;
    }
    if (ready) return `Everyone approved. ${who || 'The publisher'} can publish this edition.`;
    if (yes) return 'You approved this edition. You can withdraw approval until it’s published.';
    if (!credited) return 'Only creators on the byline can approve this edition.';
    if (publisher)
      return authors.length === 1
        ? 'After you approve this version, you can choose when to publish.'
        : 'You can publish this edition once everyone on the byline approves.';
    return `Your approval lets ${who || 'the publisher'} publish this edition on your profile and in ${outlets}.`;
  }
  const agreement =
    (draft.article ? 'Approval is for publication. ' : '') +
    'Room messages and draft history stay private. Anyone on the byline can withdraw this edition.';
  const waiting =
    submitting || (reviewing && ((receipt === 'approve' && !yes) || (receipt === 'revoke' && yes)));
  const same = preparing || reviewing;
  if (choosingSource && preparing)
    return (
      <PublicWorkPicker
        title="Credit a source"
        close={() => pickSource(false)}
        onSelect={(entry) => {
          setSource({ ...refer(entry), title: entry.title || 'Post by ' + entry.by[0] });
          pickSource(false);
          clear();
        }}
      />
    );
  const jump = same && <ProofJump section={creditsSection} />;
  return (
    <Sheet
      title={title}
      headerAction={jump}
      close={() => {
        if (!busy) close();
      }}
      className="ce-dialog"
      focusInput={false}
      onEscape={(event) => {
        // Escape in "Ask for changes" (or a cancel or decline) closes only that layer, back to the decision.
        if (!choice || busy) return;
        event.preventDefault();
        clear();
        choose(undefined);
      }}
    >
      {!same ? (
        <div className="ce-ended" role="status">
          {waiting ? (
            'Opening review…'
          ) : proposal?.stage === 'published' && proposal.available ? (
            <>
              <p>The approved edition is on everyone’s profile.</p>
              <button
                type="button"
                className="ch-primary"
                onClick={() => {
                  close();
                  navigate('/commons/post/' + proposal.id, { state: arrivalFrom(thread) });
                }}
              >
                View published work
              </button>
            </>
          ) : (
            <>
              <p>The draft or its review has changed. Your approval won’t carry over.</p>
              <button type="button" className="ch-secondary" onClick={close}>
                Back to the room
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="ce-review-body">
          <div className="ce-proof" role="region" aria-label="Edition preview and credits">
            <Preview
              draft={reviewing && proposal.article ? { ...draft, article: proposal.article } : draft}
              names={authors.map((c) => c.name)}
              source={reviewing ? proposal.source : inherited || source}
              previous={reviewing ? proposal.previous : publishing.previous}
            />
            <section
              className="ce-credits"
              ref={creditsSection}
              tabIndex={-1}
              aria-label="Publication details"
            >
              <div className="ce-section">
                <h3>{preparing ? 'Who made this?' : 'Credits'}</h3>
                {preparing && ordered.some((p) => p.id !== me.id && !publishing.editors.includes(p.id)) && (
                  <button
                    type="button"
                    className="ci-text"
                    disabled={busy || waiting}
                    onClick={() => {
                      const all = ordered.every((p) => selected.includes(p.id));
                      select(all ? [me.id, ...publishing.editors] : ordered.map((p) => p.id));
                      clear();
                    }}
                  >
                    {ordered.every((p) => selected.includes(p.id)) ? 'Editors only' : 'Include everyone'}
                  </button>
                )}
                {reviewing && (
                  <small role="status">
                    {proposal.approved.length} of {proposal.credits.length} approved
                  </small>
                )}
              </div>
              {preparing ? (
                <div className="ce-contributors">
                  {ordered.map((p) => {
                    const required = p.id === me.id || publishing.editors.includes(p.id);
                    const included = selected.includes(p.id);
                    return (
                      <div className="ce-person" key={p.id}>
                        <label className="ce-name">
                          <Portrait p={p} size="m" />
                          <span>
                            <strong>
                              {p.name}
                              {p.id === me.id ? ' (you)' : ''}
                            </strong>
                            {publishing.editors.includes(p.id) && <small>Draft editor</small>}
                          </span>
                          {required ? (
                            <span className="ce-required" role="img" aria-label="Included">
                              <Check size={16} />
                            </span>
                          ) : (
                            <input
                              type="checkbox"
                              disabled={busy || waiting}
                              aria-label={'Credit ' + p.name}
                              checked={included}
                              onChange={() => {
                                select(included ? selected.filter((id) => id !== p.id) : [...selected, p.id]);
                                clear();
                              }}
                            />
                          )}
                        </label>
                        {included && (
                          <input
                            aria-label={'Contribution by ' + p.name}
                            className="ce-role"
                            readOnly={busy || waiting}
                            placeholder="Add a role (optional)"
                            maxLength={60}
                            value={roles[p.id] || ''}
                            onChange={(e) => {
                              edit({ ...roles, [p.id]: e.target.value });
                              clear();
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="ce-contributors">
                  {proposal.credits.map((c) => {
                    const person = joined.find((p) => p.id === c.id);
                    const approved = proposal.approved.includes(c.id);
                    return (
                      <div className="ce-person" key={c.id}>
                        <div className="ce-name">
                          {person && <Portrait p={person} size="m" />}
                          <span>
                            <strong>
                              {c.name}
                              {c.id === me.id ? ' (you)' : ''}
                            </strong>
                            {c.role && <small>{c.role}</small>}
                          </span>
                          {approved ? (
                            <small className="ce-signed">
                              <Check size={14} />
                              Approved
                            </small>
                          ) : (
                            <small>Pending</small>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {reviewing && proposal && (
                <Suspense fallback={null}>
                  <MindEditionReviewBar thread={thread} proposal={proposal} />
                </Suspense>
              )}
              <div className="ce-terms">
                <div>
                  <Globe2 size={15} />
                  <span>
                    Public · {draft.article && 'Library, '}
                    {audience} and the feed
                  </span>
                </div>
                {/* What stays private, read beside where the edition goes. */}
                <small className="ch-consent ce-agreement">{agreement}</small>
                {preparing ? (
                  <label>
                    Allow replies
                    <input
                      type="checkbox"
                      disabled={busy || waiting}
                      checked={allowReplies}
                      onChange={(e) => {
                        replies(e.target.checked);
                        clear();
                      }}
                    />
                  </label>
                ) : (
                  <span>{proposal.replyPolicy === 'open' ? 'Replies open' : 'Replies off'}</span>
                )}
                {preparing && !inherited && (
                  <div className="ce-source-options">
                    {source && <span>Inspired by {source.title}</span>}
                    <button
                      type="button"
                      className="ci-text"
                      disabled={busy || waiting}
                      onClick={() => pickSource(true)}
                    >
                      {source ? 'Change source' : 'Credit a source'}
                    </button>
                    {source && (
                      <button
                        type="button"
                        className="ci-text ci-subdued"
                        disabled={busy || waiting}
                        onClick={() => {
                          setSource(undefined);
                          clear();
                        }}
                      >
                        Remove source
                      </button>
                    )}
                  </div>
                )}
                <small>Reuse requires the creators’ permission.</small>
              </div>
              {isCommonsPreview && (
                <small className="ce-previewing">Previewing as {me.name} · Only in this browser.</small>
              )}
            </section>
          </div>
          <footer className="ce-decision" aria-busy={busy || waiting}>
            {error && (
              <p role="alert">
                {error}{' '}
                <button
                  type="button"
                  className="ci-text"
                  onClick={() => {
                    refresh();
                    clear();
                  }}
                >
                  Refresh
                </button>
              </p>
            )}
            {choice ? (
              <div className="ce-notice" ref={notice}>
                <p>
                  {choice === 'changes'
                    ? 'What would you like to change?'
                    : choice === 'cancel'
                      ? 'Cancel this review? Everyone will need to approve again.'
                      : 'Decline publication? This version will stay private. No explanation needed.'}
                </p>
                {/* The note goes to the room's members only, so it answers with the round send, which asks for the
                    changes with or without a note. */}
                {choice === 'changes' && (
                  <Composer
                    reach="private"
                    voice={{ who: voiceOf(me), audience: 'only room members' }}
                    label="Note to the room"
                    placeholder="Leave a note in the room (optional)"
                    shortPlaceholder="Add a note (optional)"
                    value={feedback}
                    maxLength={600}
                    readOnly={busy}
                    busy={busy}
                    busyLabel="Sending"
                    ready
                    sendLabel="Request changes"
                    onChange={write}
                    onSend={() => decide('changes')}
                  />
                )}
                <div className="ce-actions">
                  <button
                    type="button"
                    className="ci-text"
                    disabled={busy}
                    onClick={() => {
                      clear();
                      choose(undefined);
                    }}
                  >
                    Go back
                  </button>
                  {choice !== 'changes' && (
                    <button type="button" className="ch-primary" disabled={busy} onClick={() => decide(choice)}>
                      {choice === 'cancel' ? 'Cancel review' : 'Decline publication'}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {/* The footer holds only the decision: where it stands, and the buttons. */}
                <div className="ce-response" role="status">
                  <p className="ch-consent">{decisionMessage()}</p>
                </div>
                <div className="ce-actions">
                  {preparing ? (
                    <button
                      type="button"
                      className="ch-primary"
                      onClick={send}
                      disabled={busy || waiting || publishing.absent}
                    >
                      {busy || waiting
                        ? 'Preparing…'
                        : authors.length === 1
                          ? 'Review edition'
                          : 'Send for review'}
                      <ArrowRight size={15} />
                    </button>
                  ) : (
                    <>
                      {credited && !yes && (
                        <>
                          <button
                            type="button"
                            className="ci-text ci-subdued"
                            disabled={busy || waiting}
                            ref={stopReview}
                            onClick={() => {
                              clear();
                              choose(publisher ? 'cancel' : 'decline');
                            }}
                          >
                            {publisher ? 'Cancel review' : 'Decline'}
                          </button>
                          <button
                            type="button"
                            className="ch-secondary"
                            disabled={busy || waiting}
                            ref={requestChanges}
                            onClick={() => {
                              clear();
                              choose('changes');
                            }}
                          >
                            Ask for changes
                          </button>
                          <button
                            type="button"
                            className="ch-primary"
                            disabled={busy || waiting}
                            onClick={() => decide('approve')}
                          >
                            {busy || waiting ? 'Approving…' : 'Approve'}
                          </button>
                        </>
                      )}
                      {yes && (
                        <>
                          <button
                            type="button"
                            className="ci-text ci-subdued"
                            disabled={busy || waiting}
                            onClick={() => decide('revoke')}
                          >
                            Withdraw approval
                          </button>
                          {canPublish && (
                            <button
                              type="button"
                              className="ch-primary"
                              onClick={release}
                              disabled={busy || waiting}
                            >
                              {busy ? 'Publishing…' : 'Publish edition'}
                            </button>
                          )}
                        </>
                      )}
                      {nextPerson && (!credited || yes) && (
                        <PreviewAs p={nextPerson} thread={thread} review={proposal.id} />
                      )}
                    </>
                  )}
                </div>
              </>
            )}
          </footer>
        </div>
      )}
    </Sheet>
  );
}

function Preview({
  draft,
  names,
  source,
  previous,
}: {
  draft: RoomEvent;
  names: string[];
  source: Thread['source'];
  previous: Publication['previous'];
}) {
  const { entries, profiles } = useMember();
  const parent = source && entries.find((e) => e.path === sourcePath(source));
  const frozen = source && 'authorId' in source ? (source as EditionSource) : undefined;
  const maker =
    formatCreatorNames(frozen?.creators || parent?.by.map((h) => profiles.get(h)?.displayName || h) || []) ||
    frozen?.author ||
    source?.owner;
  return (
    <article className="ce-proof-page" aria-label="Public preview" tabIndex={0}>
      {draft.article && (
        <small className="cl-meta">
          {categoryNames[draft.article.kind]} · {readingTime(wordCount(draft.body))}
        </small>
      )}
      {draft.article ? (
        <ArticleTitle article={draft.article} title={draft.title} level="h3" />
      ) : (
        <h3 className="ce-title">{draft.title}</h3>
      )}
      <p className="ce-by">{formatCreatorNames(names)}</p>
      {draft.article ? (
        <>
          <ArticleBody article={draft.article} body={draft.body} preview />
          <p className="cl-proof-topics">{(draft.article.topics ?? []).join(' · ')}</p>
        </>
      ) : (
        <div className="ce-writing">{draft.body}</div>
      )}
      {(source || previous) && (
        <div className="ce-citations">
          {source && (
            <a href={commonsLink(sourcePath(source))} target="_blank" rel="noreferrer">
              {parent?.thumbnail && <img src={parent.thumbnail} alt="" />}
              <span>
                <small>Inspired by</small>
                <strong>{source.title || parent?.title}</strong>
                {maker && <small>{maker}</small>}
                <span className="sr-only">Opens in a new tab</span>
              </span>
              <ArrowUpRight size={16} />
            </a>
          )}
          {previous && (
            <a href={commonsLink('/commons/post/' + previous.post)} target="_blank" rel="noreferrer">
              <span>
                <small>Previous edition · {previous.number}</small>
                <strong>{previous.title}</strong>
                <span className="sr-only">Opens in a new tab</span>
              </span>
              <ArrowUpRight size={16} />
            </a>
          )}
        </div>
      )}
    </article>
  );
}

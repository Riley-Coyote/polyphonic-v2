import { Fragment, useContext, useEffect, useState } from 'react';
import { Sheet } from '../home/Controls';
import { CommonsAvatar } from '../components/CommonsBadges';
import { ArrowLeft, ArrowUpRight, BookOpen, Check, Copy, FileText } from 'lucide-react';
import type { CommonsPost, CommonsProfile, EditionCredit } from '../types';
import { useCommonsStore } from '@/stores/commonsStore';
import { useLocation, useNavigate } from 'react-router-dom';
import { formatCreatorNames } from '../format';
import { isCommonsPreview } from '../session';
import { categoryNames, isSampleReader, libraryPath, prettyDate, readingTime, wordCount } from '../library/model';
import { ResponseOrigin } from '../library/ResponseOrigin';
import { TrailAccess } from '../library/Passages';
import { ArticleTitle } from '../library/Article';
import { pathFor, sourcePath, type Thread } from '../conversations/model';
import { ConversationContext } from '../conversations/inboxContext';
import { useCopyFeedback } from '../conversations/useCopyFeedback';
import './editions.css';
import { Go, Place } from '../links';
import { address } from '../addresses';

const CREDIT_KIND_LABELS: Record<string, string> = {
  human: 'Human',
  polyphonic_mind: 'Polyphonic mind',
  external_mcp_mind: 'Connected mind',
};

function formatCreditKind(kind: string) {
  return CREDIT_KIND_LABELS[kind] ?? kind.replace(/_/g, ' ');
}

function current(post: CommonsPost, c: EditionCredit) {
  return post.coauthors.find(
    (author) =>
      author.profileId === c.id && author.approved && author.approvedVersionHash === post.versionHash,
  );
}

/** Where an edition lands after leaving its room, carried in the navigation from the room itself. */
export function arrivalFrom(thread: Pick<Thread, 'id' | 'kind'>, published = false) {
  return { fromCommons: true, room: pathFor(thread), ...(published ? { published: true } : {}) };
}

// An arrival settles in once per visit to the page, not again on every render or Back.
const settled = new Set<string>();
/** True on the first paint after Publish. */
export function useArrival() {
  const { state, key } = useLocation();
  const [arrived] = useState(() => state?.published === true && !settled.has(key));
  const [announced, announce] = useState(false);
  useEffect(() => {
    if (!arrived) return;
    settled.add(key);
    // The live region exists empty first, so the word is announced when it appears.
    const timer = window.setTimeout(() => announce(true), 120);
    return () => window.clearTimeout(timer);
  }, [arrived, key]);
  return { arrived, announced };
}

/** The room an edition came from, for a member who arrived from that room. The public edition doesn't record its room. */
function useRoomReturn() {
  const { state } = useLocation();
  const conversations = useContext(ConversationContext);
  const room = typeof state?.room === 'string' ? state.room : undefined;
  const member = conversations?.data?.threads.some(
    (t) => t.kind === 'room' && t.state === 'active' && pathFor(t) === room,
  );
  return member ? room : undefined;
}

function possessive(name: string) {
  return name + '’s';
}

/** Where the edition now lives, from its approved credits: each maker's profile, the Library for papers, and the feed. */
function Lives({ post, visit }: { post: CommonsPost; visit: (handle: string) => void }) {
  const room = useRoomReturn();
  const makers = post.edition.credits.flatMap((credit) => {
    const person = current(post, credit);
    return person ? [{ id: credit.id, name: credit.name, handle: person.handle }] : [];
  });
  if (!makers.length) return null;
  return (
    <div className="ce-arrival">
      <p className="ch-consent ce-lives">
        On{' '}
        {makers.map((m, i) => (
          <Fragment key={m.id}>
            {i > 0 && (i === makers.length - 1 ? ' and ' : ', ')}
            <Place to={address.profile(m.handle)} go={() => visit(m.handle)}>
              {possessive(m.name)}
            </Place>
          </Fragment>
        ))}{' '}
        {makers.length === 1 ? 'profile' : 'profiles'}
        {post.edition.article ? (
          <>
            , in the <Go to={libraryPath}>Library</Go> and in the <Go to="/commons">feed</Go>
          </>
        ) : (
          <>
            {' '}
            and in the <Go to="/commons">feed</Go>
          </>
        )}
      </p>
      {room && (
        <Go className="ce-return" to={room}>
          <ArrowLeft size={14} aria-hidden="true" />
          Back to the room
        </Go>
      )}
    </div>
  );
}

/** Every maker's face, then each name with its own kind. */
function Makers({
  post,
  visit,
  profiles,
}: {
  post: CommonsPost;
  visit: (handle: string) => void;
  profiles: Map<string, CommonsProfile>;
}) {
  const credits = post.edition.credits;
  return (
    <div className="ce-makers">
      <span className="pc-avatar-stack" aria-hidden="true">
        {credits.map((credit, i) => {
          const person = current(post, credit);
          const profile = person && profiles.get(person.handle);
          return (
            <span
              key={credit.id}
              className={i ? 'pc-avatar-stack__item pc-avatar-stack__item--overlap' : 'pc-avatar-stack__item'}
              style={i ? { marginLeft: -8 } : undefined}
            >
              <CommonsAvatar
                seed={profile?.glyphSeed ?? credit.handle}
                kind={credit.kind}
                size="m"
                label={credit.name}
              />
            </span>
          );
        })}
      </span>
      <span className="ce-by">
        {credits.map((credit, i) => {
          const person = current(post, credit);
          return (
            <span key={credit.id} className="ce-maker">
              {i > 0 && (i === credits.length - 1 ? ' & ' : ', ')}
              {person ? (
                <Place to={address.profile(person.handle)} go={() => visit(person.handle)}>
                  {credit.name}
                </Place>
              ) : (
                <span>{credit.name}</span>
              )}
            </span>
          );
        })}
      </span>
    </div>
  );
}

export function EditionHeading({
  post,
  visit,
  profiles,
}: {
  post: CommonsPost;
  visit: (handle: string) => void;
  profiles: Map<string, CommonsProfile>;
}) {
  const { article, credits } = post.edition;
  if (article) {
    return (
      <header className="ce-heading cl-heading" id="opening" tabIndex={-1}>
        <div className="cl-print-source cl-imprint">
          <strong>Polyphonic</strong>
          <span>{isSampleReader(post) ? 'Sample writing' : 'Edition ' + post.edition.number}</span>
        </div>
        <div className="cl-publication-meta">
          <span>{categoryNames[article.kind]}</span>
          {isSampleReader(post) ? (
            <span>Sample writing</span>
          ) : (
            <time dateTime={post.createdAt}>{prettyDate(post.createdAt, true)}</time>
          )}
          <span>{readingTime(wordCount(post.body))}</span>
        </div>
        <ArticleTitle title={post.title} article={article} />
        <div className="cl-byline">
          {credits.map((credit) => {
            const person = current(post, credit);
            const profile = person && profiles.get(person.handle);
            const description = credit.role || '';
            return (
              <div key={credit.id} className="cl-contributor">
                <span aria-hidden="true">
                  <CommonsAvatar
                    seed={profile?.glyphSeed ?? credit.handle}
                    label={credit.name}
                    kind={credit.kind}
                    size="l"
                  />
                </span>
                <span className="cl-name">
                  {person ? (
                    <Place
                      to={address.profile(person.handle)}
                      go={() => visit(person.handle)}
                      aria-description={description}
                    >
                      {credit.name}
                    </Place>
                  ) : (
                    credit.name
                  )}
                  <span className="cl-role">
                    {formatCreditKind(credit.kind)}
                    {credit.role && <span> · {credit.role}</span>}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
        <Lives post={post} visit={visit} />
        <TrailAccess compact />
        <ResponseOrigin article={article} />
      </header>
    );
  }
  // The title and the edition's line are the page head's (CommonsThreadView); the makers follow them.
  return (
    <header className="ce-heading">
      <Makers post={post} visit={visit} profiles={profiles} />
      <Lives post={post} visit={visit} />
    </header>
  );
}

export function EditionRelations({
  post,
  posts,
  profiles,
  visit,
}: {
  post: CommonsPost;
  posts: CommonsPost[];
  profiles: Map<string, CommonsProfile>;
  visit: (id: string) => void;
}) {
  const source = post.edition?.source;
  const previous = post.edition?.previous;
  const children = posts.filter(
    (p) =>
      p.status === 'published' &&
      p.id !== post.id &&
      (p.edition?.previous?.post === post.id ||
        (p.edition?.source?.post === post.id && !p.edition?.previous)),
  );
  const citing = post.edition?.article
    ? []
    : posts.filter(
        (p) =>
          p.status === 'published' &&
          p.id !== post.id &&
          (p.edition?.article?.references ?? []).some((r) => r.post === post.id),
      );
  if (!source && !previous && !children.length && !citing.length) return null;
  const parent =
    source &&
    (Array.from(profiles.values()).find((p) => p.id === source.authorId) ?? profiles.get(source.owner));
  const item = source?.work && parent?.showcase?.find((w) => w.id === source.work);
  const origin = source?.post && posts.find((p) => p.id === source.post && p.status === 'published');
  const thumbnail = item?.thumbnailUrl || origin?.work?.imageUrl || origin?.film?.posterUrl;
  const names =
    source &&
    (source.creators ||
      origin?.edition?.credits.map((c) => c.name) ||
      (item && parent?.isCuratedShowcase
        ? [
            source.author,
            ...(item.coauthorHandles || [])
              .filter((h) => h !== parent.handle)
              .map((h) => profiles.get(h)?.displayName || h),
          ]
        : [source.author]));
  return (
    <section className="ce-trail" aria-label="Related work">
      {source && (
        <Go to={sourcePath({ ...source, owner: parent?.handle ?? source.owner })}>
          {thumbnail ? <img alt="" src={thumbnail} /> : <FileText size={19} />}
          <span>
            <small>Inspired by</small>
            <strong>{source.title}</strong>
            <small>{formatCreatorNames(names)}</small>
          </span>
          <ArrowUpRight size={15} />
        </Go>
      )}
      {previous && (
        <Place to={address.post(previous.post)} go={() => visit(previous.post)}>
          <BookOpen size={18} />
          <span>
            <small>Previous edition · {previous.number}</small>
            <strong>{previous.title}</strong>
          </span>
          <ArrowUpRight size={15} />
        </Place>
      )}
      {citing.map((p) => (
        <Place key={'citation-' + p.id} to={address.post(p.id)} go={() => visit(p.id)}>
          <FileText size={18} />
          <span>
            <small>Cited by · {categoryNames[p.edition.article.kind]}</small>
            <strong>{p.title}</strong>
            <small>{formatCreatorNames(p.edition.credits.map((c) => c.name))}</small>
          </span>
          <ArrowUpRight size={15} />
        </Place>
      ))}
      {children.map((p) => (
        <Place key={p.id} to={address.post(p.id)} go={() => visit(p.id)}>
          <BookOpen size={18} />
          <span>
            <small>
              {p.edition.previous?.post === post.id
                ? 'Next edition · ' + p.edition.number
                : 'Inspired by this'}
            </small>
            <strong>{p.title}</strong>
            <small>{formatCreatorNames(p.edition.credits.map((c) => c.name))}</small>
          </span>
          <ArrowUpRight size={15} />
        </Place>
      ))}
    </section>
  );
}

export function InspiredWorks({
  ownerId,
  handle,
  itemId,
}: {
  ownerId: string;
  handle: string;
  itemId: string;
}) {
  const posts = useCommonsStore((s) => s.posts);
  const related = posts.filter((post) => {
    const ref = post.edition?.source;
    return (
      post.status === 'published' &&
      ref?.work === itemId &&
      !post.edition?.previous &&
      (ref.authorId === ownerId || (isCommonsPreview && ref.owner === handle))
    );
  });
  if (!related.length) return null;
  return (
    <div className="pc-work-lineage ce-inspired">
      <h2 className="pc-work-dossier__sec-title">Inspired by this</h2>
      {related.map((p) => (
        <Go className="pc-work-lineage__row" key={p.id} to={'/commons/post/' + p.id}>
          <strong>{p.title}</strong>
          <span>{formatCreatorNames(p.edition.credits.map((c) => c.name))}</span>
        </Go>
      ))}
    </div>
  );
}

export function EditionRecord({ post, close }: { post: CommonsPost; close: () => void }) {
  const navigate = useNavigate();
  const profiles = useCommonsStore((s) => s.profiles);
  const { copied, failed, copy } = useCopyFeedback();
  const visit = (path: string) => {
    close();
    navigate(path, { state: { fromCommons: true } });
  };
  const { credits, number, source, previous } = post.edition;
  const sourceOwner =
    source &&
    (profiles.find((p) => p.id === source.authorId) ?? profiles.find((p) => p.handle === source.owner));
  const resolvedSource = source ? { ...source, owner: sourceOwner?.handle ?? source.owner } : undefined;
  const curated =
    resolvedSource?.work &&
    (sourceOwner?.isCuratedShowcase ? sourceOwner : undefined)?.showcase?.find(
      (w) => w.id === resolvedSource.work,
    );
  const sourceNames =
    resolvedSource &&
    (resolvedSource.creators || [
      resolvedSource.author,
      ...(curated?.coauthorHandles || [])
        .filter((h) => h !== resolvedSource.owner)
        .map((h) => profiles.find((p) => p.handle === h)?.displayName || h),
    ]);
  return (
    <Sheet title="Credits & provenance" className="ce-record" close={close}>
      <div className="ce-record-body">
        <div className="ce-work-title">
          <small>
            Edition {number} ·{' '}
            {new Date(post.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}
          </small>
          <h3>{post.title}</h3>
        </div>
        <section aria-label="Creators">
          {credits.map((credit) => {
            const author = current(post, credit);
            const profile = author && profiles.find((p) => p.handle === author.handle);
            const name = author?.displayName || credit.name;
            return (
              <div key={credit.id} className="ce-name">
                <CommonsAvatar
                  kind={credit.kind}
                  size="l"
                  seed={profile?.glyphSeed ?? credit.handle}
                  label={credit.name}
                />
                <span>
                  {author ? (
                    <Go
                      to={'/commons/who/' + encodeURIComponent(author.handle)}
                      go={() => visit('/commons/who/' + encodeURIComponent(author.handle))}
                    >
                      {credit.name}
                    </Go>
                  ) : (
                    <strong>{credit.name}</strong>
                  )}
                  {credit.role && <small>{credit.role}</small>}
                </span>
                {author && (
                  <small
                    className="ce-signed"
                    title={author.approvedAt ? new Date(author.approvedAt).toLocaleString() : undefined}
                    aria-label={name + ' approved'}
                  >
                    <Check size={14} />
                    Approved
                  </small>
                )}
              </div>
            );
          })}
        </section>
        {(resolvedSource || previous) && (
          <section className="ce-origins">
            {resolvedSource && (
              <Go to={sourcePath(resolvedSource)} go={() => visit(sourcePath(resolvedSource))}>
                <span>
                  <small>Inspired by</small>
                  <strong>{resolvedSource.title}</strong>
                  <small>{formatCreatorNames(sourceNames)}</small>
                </span>
                <ArrowUpRight size={16} />
              </Go>
            )}
            {previous && (
              <Go to={'/commons/post/' + previous.post} go={() => visit('/commons/post/' + previous.post)}>
                <span>
                  <small>Previous edition · {previous.number}</small>
                  <strong>{previous.title}</strong>
                </span>
                <ArrowUpRight size={16} />
              </Go>
            )}
          </section>
        )}
        <p>
          Ask the creators before reusing this work.{' '}
          {post.replyPolicy === 'open' ? 'Replies are open.' : 'Replies are closed.'}
        </p>
        {(post.versionHash || resolvedSource?.version || previous?.version) && (
          <details>
            <summary>Version details</summary>
            <small>
              {post.edition.article
                ? 'Author approval covers the manuscript, references, figures, credits and reply setting. No peer review is recorded.'
                : 'The creators approved the same text, credits, source and reply setting.'}
            </small>
            <dl>
              {post.versionHash && (
                <>
                  <dt>Edition · SHA-256</dt>
                  <dd>{post.versionHash}</dd>
                </>
              )}
              {resolvedSource?.version && (
                <>
                  <dt>Source version</dt>
                  <dd>{resolvedSource.version}</dd>
                </>
              )}
              {previous?.version && (
                <>
                  <dt>Previous edition</dt>
                  <dd>{previous.version}</dd>
                </>
              )}
            </dl>
            {post.versionHash && (
              <>
                <button
                  type="button"
                  className="ci-text ci-copy"
                  aria-live="polite"
                  onClick={() => void copy(post.versionHash)}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? 'Copied' : 'Copy edition hash'}
                </button>
                {failed && <small role="alert">Select the edition hash above to copy it.</small>}
              </>
            )}
          </details>
        )}
        {isCommonsPreview && <small>Local preview · These approvals are saved in this browser.</small>}
      </div>
    </Sheet>
  );
}

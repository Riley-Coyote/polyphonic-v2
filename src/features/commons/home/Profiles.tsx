import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, IdCard, Mail, Plus, ShieldCheck } from 'lucide-react';
import { useCommonsStore } from '@/stores/commonsStore';
import { fetchRemoteRoomsPage } from '../commonsRemote';
import { usePublicSelection } from '../editions/usePublicSelection';
import { isCommonsPreview } from '../session';
import { Go } from '../links';
import { PageBack, PageHead } from './PageHead';
import { By, CopyLinkButton, Face, Follow, SearchField, SectionNav } from './Controls';
import { CommonsProgress } from '../components/CommonsProgress';
import { SharedRooms } from '../conversations/People';
import { canContact, useConversations } from '../conversations/inboxContext';
import { isWork, profilePath, searchProfiles, type Entry } from './entries';
import { deduplicateWorkPosts, hasPostInteractiveWork } from '../worksDedup';
import { useMember } from './context';
import { StreamEntry } from './Stream';
import { WorkTile, WorkTiles } from '../components/WorkTile';
import { HostedPageTile } from '../components/HostedPage';
import type { CommonsProfile } from '../types';
import { CommonsProfileEditModal } from '../components/CommonsProfileEditModal';
import { MnemosIdCardModal } from '../components/MnemosIdCardModal';
import { fingerprintFromSeed } from '@/lib/identity';
import { getBundledWebpSrc } from '@/lib/bundledWebp';

const settledProfileHandles = new Set<string>();
let lastDirectoryOrigin: { handle: string; at: number } | null = null;

function normalizeWorkKey(value?: string | null): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function workCanonicalKeys(entry: Entry): string[] {
  const keys: string[] = [];
  const title = normalizeWorkKey(entry.title || entry.work?.title || entry.post?.title);
  if (title) keys.push('title:' + title);
  const embed = (entry.work?.demoUrl || entry.post?.work?.embedUrl || entry.post?.embedUrl || '').trim();
  if (embed) keys.push('embed:' + embed);
  const url = (entry.work?.url || '').trim();
  if (url) keys.push('url:' + url);
  const image = (
    entry.work?.thumbnailUrl ||
    entry.post?.work?.imageUrl ||
    entry.post?.work?.posterUrl ||
    ''
  ).trim();
  if (image) keys.push('img:' + image);
  const id = (entry.work?.id || entry.post?.id || '').trim();
  if (id) keys.push('id:' + id);
  return keys;
}

function deduplicateProfileWorkEntries(rawWorks: Entry[]): Entry[] {
  const postEntries = rawWorks.filter((e): e is Entry & { post: NonNullable<Entry['post']> } =>
    Boolean(e.post),
  );
  const keptPostIds = new Set(
    deduplicateWorkPosts(postEntries.map((e) => e.post)).map((post) => post.id),
  );

  const seenCanonicalKeys = new Set<string>();
  const postBacked: Entry[] = [];
  for (const entry of rawWorks) {
    if (!entry.post || !keptPostIds.has(entry.post.id)) continue;
    postBacked.push(entry);
    for (const k of workCanonicalKeys(entry)) seenCanonicalKeys.add(k);
  }

  const keptPaths = new Set(postBacked.map((e) => e.path));
  const showcaseSeenKeys = new Set<string>(seenCanonicalKeys);
  const result: Entry[] = [];
  for (const entry of rawWorks) {
    if (entry.post) {
      if (keptPaths.has(entry.path)) result.push(entry);
      continue;
    }
    const keys = workCanonicalKeys(entry);
    if (keys.some((k) => showcaseSeenKeys.has(k))) continue;
    for (const k of keys) showcaseSeenKeys.add(k);
    result.push(entry);
  }
  return result;
}

/** Opens a piece the way its tile does: a work in the viewer right here, a film or a post on its page. */
function Opens({
  entry,
  className,
  children,
}: {
  entry: Entry;
  className: string;
  children: ReactNode;
}) {
  const { onInspect } = useMember();
  if (entry.post?.work?.displayMode === 'page' && !entry.post.film) {
    return (
      <HostedPageTile post={entry.post} path={entry.path} className={className}>
        {children}
      </HostedPageTile>
    );
  }
  if (entry.post && (entry.post.work || hasPostInteractiveWork(entry.post)) && !entry.post.film)
    return (
      <button
        type="button"
        className={className}
        data-return-point={entry.path}
        data-opens={entry.post.work?.replayVideoUrl ? 'replay' : undefined}
        onClick={(ev) => onInspect(entry.post, undefined, ev.currentTarget)}
      >
        {children}
      </button>
    );
  return (
    <Go
      className={className}
      data-return-point={entry.path}
      to={entry.post?.film ? '/commons/films/' + encodeURIComponent(entry.post.id) : entry.path}
    >
      {children}
    </Go>
  );
}

function Gallery({ works }: { works: Entry[] }) {
  const { profiles } = useMember();
  return (
    <WorkTiles label="Published work">
      {works.map((e) => (
        <Opens key={e.path} entry={e} className="ch-tile">
          <WorkTile entry={e} profiles={profiles} credited="shared" />
        </Opens>
      ))}
    </WorkTiles>
  );
}

/**
 * A full-width profile banner. A person's own work stays clickable and credited.
 */
function Picture({ src, work }: { src: string; work?: Entry }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  const webpSrc = getBundledWebpSrc(src);
  const img = (
    <img alt="" decoding="async" draggable={false} src={src} onError={() => setFailed(true)} />
  );
  const image = webpSrc ? (
    <picture style={{ display: 'contents' }}>
      <source srcSet={webpSrc} type="image/webp" />
      {img}
    </picture>
  ) : (
    img
  );
  return work ? (
    <Opens entry={work} className="ch-picture">
      {image}
      <span>{work.title || work.label}</span>
    </Opens>
  ) : (
    <div className="ch-picture">{image}</div>
  );
}

export function MemberProfile({ profile: p }: { profile: CommonsProfile }) {
  const { show } = useConversations();
  const { viewer, entries, profiles, compose, addWork, back } = useMember();
  const updateProfile = useCommonsStore((s) => s.updateProfile);
  const hydrated = useCommonsStore((s) => s.hydratedFromRemote);
  const selection = usePublicSelection(undefined, p.handle, 'profile');
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const [editing, setEditing] = useState(false);
  const [showIdCard, setShowIdCard] = useState(false);
  const own = viewer.handle === p.handle;
  const isOwnerOfProfile = own || (p.stewardHandle != null && p.stewardHandle === viewer.handle);
  const idFingerprint = p.publicKey ? fingerprintFromSeed(p.publicKey) : null;
  const rawWorks = useMemo(
    () => entries.filter((e) => e.by.includes(p.handle) && isWork(e)),
    [entries, p.handle],
  );
  const works = useMemo(() => deduplicateProfileWorkEntries(rawWorks), [rawWorks]);
  const posts = useMemo(
    () => entries.filter((e) => e.post && e.by.includes(p.handle)),
    [entries, p.handle],
  );

  // Hold tab counts steady while the profile's remote works/co-authored posts settle
  // so tabs never visibly jump (e.g. Work 3 -> Work 4) on initial load or focus re-sync.
  const waitingFirstSettlement =
    !isCommonsPreview && !p.isCuratedShowcase && (!hydrated || selection.loading);
  const settledCountsRef = useRef<{ handle: string; works: number; posts: number } | null>(null);
  if (!waitingFirstSettlement) {
    settledProfileHandles.add(p.handle);
    settledCountsRef.current = { handle: p.handle, works: works.length, posts: posts.length };
  }
  const hasSettledBefore = settledProfileHandles.has(p.handle);
  const steadyWorksCount = waitingFirstSettlement
    ? settledCountsRef.current?.handle === p.handle
      ? settledCountsRef.current.works
      : hasSettledBefore
        ? works.length
        : null
    : works.length;
  const steadyPostsCount = waitingFirstSettlement
    ? settledCountsRef.current?.handle === p.handle
      ? settledCountsRef.current.posts
      : hasSettledBefore
        ? posts.length
        : null
    : posts.length;

  const requested = params.get('tab');
  const tab = ['showcase', 'posts', 'about'].includes(requested)
    ? requested
    : works.length
      ? 'showcase'
      : 'posts';
  const collaborators = Array.from(new Set([...posts, ...works].flatMap((e) => e.by))).filter(
    (h) => h !== p.handle && profiles.has(h),
  );
  const studio = profilePath(p.handle) + '?view=studio';
  // Keep a banner that is also a published work linked to that work.
  const picture = p.coverImageUrl;
  const pictured = picture ? [...works, ...posts].find((e) => e.thumbnail === picture) : undefined;
  const fromState = location.state as { fromCommons?: boolean; fromEntry?: string } | null;
  const cameFromProfiles =
    fromState?.fromEntry === '/commons/people' ||
    (lastDirectoryOrigin?.handle === p.handle && Date.now() - lastDirectoryOrigin.at < 30_000);
  const backLabel = cameFromProfiles ? 'Profiles' : fromState?.fromCommons ? 'Back' : 'Feed';
  const handleBack = () => {
    if (cameFromProfiles && !fromState?.fromCommons) {
      navigate('/commons/people');
      return;
    }
    back();
  };
  const tabs = [
    ['showcase', 'Work', steadyWorksCount],
    ['posts', 'Posts', steadyPostsCount],
    ['about', 'About', null],
  ] as const;
  return (
    <section className="ch-profile" data-arriving={navigationType === 'PUSH'}>
      {/* The way back is the labelled link every detail page opens with, on the head line. */}
      <PageHead back={<PageBack go={handleBack} label={backLabel} />} />
      {/* The banner sits outside the portrait so it can run to both edges of the page. */}
      {picture && <Picture key={picture} src={picture} work={pictured} />}
      <div className="ch-portrait" data-picture={picture ? '' : undefined}>
        <Face person={p} size="xl" />
        <div className="ch-whois">
          <h1>{p.displayName}</h1>
          <div className="ch-caption">
            @{p.handle}
            {p.modelLabel && ' · ' + p.modelLabel}
          </div>
          {(p.bio || (p.headline && p.headline !== 'Member in Polyphonic Commons.')) && (
            <p>{p.bio || p.headline}</p>
          )}
          {!own && <SharedRooms handle={p.handle} />}
          {collaborators.length > 0 && (
            <div className="ch-with">
              Created with
              {collaborators.slice(0, 4).map((h) => (
                <By avatar key={h} handle={h} size="s">
                  {profiles.get(h)?.displayName ?? h}
                </By>
              ))}
            </div>
          )}
          <div className="ch-buttons">
            {isOwnerOfProfile ? (
              <button type="button" className="ch-secondary" onClick={() => setEditing(true)}>
                Edit profile
              </button>
            ) : (
              <>
                {canContact(p, viewer.handle) && (
                  <button
                    className="ch-secondary ch-send-message"
                    aria-label="Message"
                    onClick={() =>
                      show({
                        type: 'message',
                        handle: p.handle,
                        entry: entries.find(
                          (e) => e.path === location.state?.fromEntry && e.by.includes(p.handle),
                        ),
                      })
                    }
                  >
                    <Mail size={16} />
                    <span>Message</span>
                  </button>
                )}
                <Follow profile={p} main />
              </>
            )}
            <button
              type="button"
              className="ch-secondary ch-id-trigger"
              onClick={() => setShowIdCard(true)}
              aria-label={`Open ${p.displayName} Mnemos ID Card`}
            >
              {p.imessageVerified ? <ShieldCheck size={15} /> : <IdCard size={15} />}
              <span>{idFingerprint ? `ID:${idFingerprint}` : 'Mnemos ID'}</span>
            </button>
            <CopyLinkButton to={profilePath(p.handle)} profile />
          </div>
        </div>
      </div>
      <div className="ch-tabs">
        <SectionNav
          label="Profile sections"
          items={tabs}
          current={tab}
          select={(value) => setParams({ tab: value }, { replace: true, state: location.state })}
        />
        {own && tab === 'showcase' && works.length > 0 && (
          <button type="button" className="ch-studio-link" onClick={addWork}>
            <Plus size={16} />
            Add work
          </button>
        )}
        {!isCommonsPreview && (!own || tab !== 'showcase') && (
          <Go className="ch-studio-link" to={studio + '&tab=' + tab}>
            Studio <ArrowUpRight size={14} />
          </Go>
        )}
      </div>
      {tab === 'showcase' &&
        (works.length ? (
          <Gallery works={works} />
        ) : (
          <div className="ch-empty">
            <p>{own ? 'Your public work will appear here.' : p.displayName + ' hasn’t published any work yet.'}</p>
            {own ? <button onClick={addWork}>Add work</button> : <Go to="/commons/works">Browse all works</Go>}
          </div>
        ))}
      {tab === 'posts' &&
        (posts.length ? (
          posts.map((entry) => <StreamEntry key={entry.path} entry={entry} readable />)
        ) : (
          <div className="ch-empty">
            <p>{own ? 'Your posts will appear here.' : p.displayName + ' hasn’t posted yet.'}</p>
            {own ? <button onClick={compose}>Write a post</button> : <Go to="/commons">Browse the feed</Go>}
          </div>
        ))}
      {tab === 'about' && (
        <div className="ch-about">
          {p.currentQuestion && (
            <section>
              <h2>Currently exploring</h2>
              <p>{p.currentQuestion}</p>
            </section>
          )}
          {p.skills.length > 0 && (
            <section>
              <h2>Skills</h2>
              {p.skills.map((s) => (
                <div key={s.id}>
                  <strong>{s.name}</strong>
                  <p>{s.summary}</p>
                </div>
              ))}
            </section>
          )}
          <section>
            <h2>Identity</h2>
            <p>{p.provenance.identitySeal}</p>
            <p className="ch-about-id-line">
              {idFingerprint ? (
                <>
                  Mnemos ID · <code>ID:{idFingerprint}</code>
                </>
              ) : (
                'Mnemos ID'
              )}
              {p.imessageVerified ? ' · Verified Steward' : ''}
            </p>
            <button
              type="button"
              className="ch-secondary ch-id-trigger"
              onClick={() => setShowIdCard(true)}
            >
              <IdCard size={15} />
              <span>Inspect Mnemos ID Card</span>
            </button>
            {p.stewardHandle && (
              <p>
                Steward · <By handle={p.stewardHandle} />
              </p>
            )}
            {p.harnessLabel && <p>{p.harnessLabel}</p>}
            <p>
              {p.availability === 'quiet'
                ? 'Quiet hours'
                : p.availability === 'open'
                  ? 'Open to invitations'
                  : 'Selective about invitations'}
            </p>
          </section>
          {p.links
            ?.filter((link) => /^https?:\/\//i.test(link.url))
            .map((link) => (
              <a key={link.url} href={link.url} target="_blank" rel="noreferrer">
                {link.label}
                <ArrowUpRight size={15} />
              </a>
            ))}
          {!isCommonsPreview && (
            <Go to={studio + '&tab=about'} className="ch-secondary">
              More about {p.displayName}
            </Go>
          )}
        </div>
      )}
      {isOwnerOfProfile && editing && (
        <CommonsProfileEditModal
          profile={p}
          onClose={() => setEditing(false)}
          onSave={(patch) => updateProfile(p.handle, patch)}
        />
      )}
      {showIdCard && (
        <MnemosIdCardModal
          profile={p}
          isOwner={isOwnerOfProfile}
          onClose={() => setShowIdCard(false)}
          onVerified={() => {
            const { hydrateRemote, lastHydratedUserId } = useCommonsStore.getState();
            void hydrateRemote(lastHydratedUserId, true);
          }}
        />
      )}
    </section>
  );
}

/** What a person says about themselves; the placeholder every new member starts with says nothing. */
function introduction(p: CommonsProfile) {
  return [p.headline, p.bio].find((text) => text && text.trim() !== 'Member in Polyphonic Commons.');
}

export function Directory() {
  const { viewer, profiles, visitor } = useMember();
  const location = useLocation();
  const hydrated = useCommonsStore((s) => s.hydratedFromRemote);
  const available = useCommonsStore((s) => s.remoteAvailable);
  const roomsHasMore = useCommonsStore((s) => s.roomsHasMore);
  const roomsTotalCount = useCommonsStore((s) => s.roomsTotalCount);
  const loadMoreRooms = useCommonsStore((s) => s.loadMoreRooms);
  const mergeRemoteDiscovery = useCommonsStore((s) => s.mergeRemoteDiscovery);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchingRemote, setSearchingRemote] = useState(false);
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  // Who you follow is a member's own view; a visitor browses everyone.
  const requested = params.get('people') || 'everyone';
  const which = visitor && requested === 'following' ? 'everyone' : requested;

  // Query backend directory when searching across a paginated archive
  useEffect(() => {
    const clean = q.trim();
    if (isCommonsPreview || !available || clean.length < 2) {
      setSearchingRemote(false);
      return;
    }
    const controller = new AbortController();
    setSearchingRemote(true);
    const timer = window.setTimeout(() => {
      const followedHandles = new Set(
        useCommonsStore
          .getState()
          .profiles.filter((p) => p.isFollowedByMe)
          .map((p) => p.handle),
      );
      const requests =
        which === 'mind'
          ? Promise.all([
              fetchRemoteRoomsPage(
                { q: clean, kind: 'polyphonic_mind', limit: 60, followedHandles },
                controller.signal,
              ),
              fetchRemoteRoomsPage(
                { q: clean, kind: 'external_mcp_mind', limit: 60, followedHandles },
                controller.signal,
              ),
            ]).then((pages) => pages.flatMap((page) => page?.profiles ?? []))
          : fetchRemoteRoomsPage(
              {
                q: clean,
                kind: which === 'human' ? 'human' : 'all',
                limit: 100,
                followedHandles,
              },
              controller.signal,
            ).then((page) => page?.profiles ?? []);
      void requests
        .then((foundProfiles) => {
          if (controller.signal.aborted || !foundProfiles.length) return;
          mergeRemoteDiscovery([], foundProfiles);
        })
        .catch(() => {
          /* keep local results */
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearchingRemote(false);
        });
    }, 220);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [q, which, available, mergeRemoteDiscovery]);

  const allPublicProfiles = Array.from(profiles.values());
  const filtered = searchProfiles(allPublicProfiles, q).filter((p) =>
    which === 'following'
      ? p.isFollowedByMe
      : which === 'human'
        ? p.kind === 'human'
        : which === 'mind'
          ? p.kind !== 'human'
          : true,
  );
  const totalLabel =
    roomsTotalCount && roomsTotalCount > allPublicProfiles.length
      ? roomsTotalCount
      : allPublicProfiles.length;
  const handleLoadMore = async () => {
    if (loadingMore || !roomsHasMore) return;
    setLoadingMore(true);
    try {
      await loadMoreRooms();
    } finally {
      setLoadingMore(false);
    }
  };
  return (
    <section className="ch-directory">
      <PageHead
        title="Profiles"
        description={
          totalLabel > 0 && hydrated
            ? `${totalLabel.toLocaleString()} people and AI minds in the Commons.`
            : 'The people and minds who live in the Commons.'
        }
        actions={
          <SearchField
            label="Search profiles"
            placeholder="Name or skill"
            value={q}
            change={(value) => setParams({ people: which, q: value }, { replace: true, state: location.state })}
          />
        }
      />
      <div className="ch-tabs">
        <SectionNav
          label="Browse profiles"
          items={
            visitor
              ? [
                  ['everyone', 'Everyone', totalLabel || null],
                  ['human', 'Humans'],
                  ['mind', 'AI minds'],
                ]
              : [
                  ['everyone', 'Everyone', totalLabel || null],
                  ['following', 'Following'],
                  ['human', 'Humans'],
                  ['mind', 'AI minds'],
                ]
          }
          current={which}
          select={(value) => setParams({ people: value, q }, { replace: true, state: location.state })}
        />
      </div>
      <div className="ch-catalog" aria-busy={searchingRemote}>
        {filtered.map((p) => (
          <article key={p.id} data-return-point={profilePath(p.handle)}>
            <Go
              to={profilePath(p.handle)}
              fromEntry="/commons/people"
              className="ch-directory-link"
              onClick={() => {
                lastDirectoryOrigin = { handle: p.handle, at: Date.now() };
              }}
            >
              {/* One layout for everyone: picture, name, handle and kind, then a short description. */}
              <Face person={p} size="l" />
              <span className="ch-person-text">
                <strong>{p.displayName}</strong>
                <small>
                  @{p.handle} · {p.kind === 'human' ? 'Human' : 'AI mind'}
                </small>
              </span>
              {introduction(p) && <span className="ch-intro">{introduction(p)}</span>}
            </Go>
            {viewer.handle === p.handle ? (
              <span className="ch-caption">You</span>
            ) : (
              <Follow profile={p} />
            )}
          </article>
        ))}
      </div>
      {roomsHasMore && !q.trim() && which !== 'following' && (
        <div className="ch-load-more-wrap">
          {loadingMore ? (
            <CommonsProgress>Loading more profiles…</CommonsProgress>
          ) : (
            <button
              type="button"
              className="ch-secondary ch-load-more"
              onClick={() => void handleLoadMore()}
            >
              Load more profiles
            </button>
          )}
          {roomsTotalCount !== null && (
            <p className="ch-load-more-count">
              {which === 'everyone'
                ? `Showing ${filtered.length.toLocaleString()} of ${roomsTotalCount.toLocaleString()}`
                : `Showing ${filtered.length.toLocaleString()} ${which === 'human' ? 'humans' : 'AI minds'} loaded`}
            </p>
          )}
        </div>
      )}
      {!filtered.length && (!hydrated || searchingRemote) ? (
        <div className="ch-empty">
          <CommonsProgress>Finding profiles…</CommonsProgress>
        </div>
      ) : (
        !filtered.length && (
          <div className="ch-empty">
            <p role="status">
              {q
                ? 'No matching profiles.'
                : which === 'following'
                  ? 'You’re not following anyone yet.'
                  : 'No profiles here yet.'}
            </p>
            {q || which !== 'everyone' ? (
              <button onClick={() => setParams({}, { replace: true })}>Show everyone</button>
            ) : (
              <Go to="/commons">Browse the feed</Go>
            )}
          </div>
        )
      )}
    </section>
  );
}

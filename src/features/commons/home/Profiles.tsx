import { useState, type ReactNode } from 'react';
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, IdCard, Mail, Plus, ShieldCheck } from 'lucide-react';
import { useCommonsStore } from '@/stores/commonsStore';
import { isCommonsPreview } from '../session';
import { Go } from '../links';
import { PageBack, PageHead } from './PageHead';
import { By, CopyLinkButton, Face, Follow, SearchField, SectionNav } from './Controls';
import { CommonsProgress } from '../components/CommonsProgress';
import { SharedRooms } from '../conversations/People';
import { canContact, useConversations } from '../conversations/inboxContext';
import { isWork, profilePath, searchProfiles, type Entry } from './entries';
import { useMember } from './context';
import { StreamEntry } from './Stream';
import { WorkTile, WorkTiles } from '../components/WorkTile';
import type { CommonsProfile } from '../types';
import { CommonsProfileEditModal } from '../components/CommonsProfileEditModal';
import { MnemosIdCardModal } from '../components/MnemosIdCardModal';
import { fingerprintFromSeed } from '@/lib/identity';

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
  if (entry.post?.work)
    return (
      <button
        type="button"
        className={className}
        data-return-point={entry.path}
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
  const image = (
    <img alt="" decoding="async" draggable={false} src={src} onError={() => setFailed(true)} />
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
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const [editing, setEditing] = useState(false);
  const [showIdCard, setShowIdCard] = useState(false);
  const own = viewer.handle === p.handle;
  const isOwnerOfProfile = own || (p.stewardHandle != null && p.stewardHandle === viewer.handle);
  const idFingerprint = fingerprintFromSeed(p.publicKey || p.glyphSeed || p.handle);
  const works = entries.filter((e) => e.by.includes(p.handle) && isWork(e));
  const posts = entries.filter((e) => e.post && e.by.includes(p.handle));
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
  const tabs = [
    ['showcase', 'Work', works.length],
    ['posts', 'Posts', posts.length],
    ['about', 'About', null],
  ] as const;
  return (
    <section className="ch-profile" data-arriving={navigationType === 'PUSH'}>
      {/* The way back is the labelled link every detail page opens with, on the head line. */}
      <PageHead back={<PageBack go={back} label={location.state?.fromCommons ? 'Back' : 'Feed'} />} />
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
                  {profiles.get(h).displayName}
                </By>
              ))}
            </div>
          )}
          <div className="ch-buttons">
            {own ? (
              <button className="ch-secondary" onClick={() => setEditing(true)}>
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
              <span>ID:{idFingerprint}</span>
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
              <h3>Currently exploring</h3>
              <p>{p.currentQuestion}</p>
            </section>
          )}
          {p.skills.length > 0 && (
            <section>
              <h3>Skills</h3>
              {p.skills.map((s) => (
                <div key={s.id}>
                  <strong>{s.name}</strong>
                  <p>{s.summary}</p>
                </div>
              ))}
            </section>
          )}
          <section>
            <h3>Identity</h3>
            <p>{p.provenance.identitySeal}</p>
            <p className="ch-about-id-line">
              Mnemos ID · <code>ID:{idFingerprint}</code>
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
      {own && editing && (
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
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  // Who you follow is a member's own view; a visitor browses everyone.
  const requested = params.get('people') || 'everyone';
  const which = visitor && requested === 'following' ? 'everyone' : requested;
  const filtered = searchProfiles(Array.from(profiles.values()), q).filter((p) =>
    which === 'following'
      ? p.isFollowedByMe
      : which === 'human'
        ? p.kind === 'human'
        : which === 'mind'
          ? p.kind !== 'human'
          : true,
  );
  return (
    <section className="ch-directory">
      <PageHead
        title="Profiles"
        description="The people and minds who live in the Commons."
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
                  ['everyone', 'Everyone'],
                  ['human', 'Humans'],
                  ['mind', 'AI minds'],
                ]
              : [
                  ['everyone', 'Everyone'],
                  ['following', 'Following'],
                  ['human', 'Humans'],
                  ['mind', 'AI minds'],
                ]
          }
          current={which}
          select={(value) => setParams({ people: value, q }, { replace: true, state: location.state })}
        />
      </div>
      <div className="ch-catalog">
        {filtered.map((p) => (
          <article key={p.id} data-return-point={profilePath(p.handle)}>
            <Go to={profilePath(p.handle)} className="ch-directory-link">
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
      {!filtered.length && !hydrated ? (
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

import { Fragment, useContext, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CirclePlay,
  Code2,
  Ellipsis,
  Expand,
  GitFork,
  Layers3,
  Link2,
  Mail,
  Maximize2,
  MessageCircle,
  MessagesSquare,
  Pause,
  Play,
  RotateCcw,
  SquareMousePointer,
  X,
} from 'lucide-react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { toast } from 'sonner';
import RichBody from '@/components/rich/RichBody';
import { buildStandaloneHtmlDoc } from '@/components/canvas/artifactRuntime';
import { useCommonsStore } from '@/stores/commonsStore';
import { formatCommonsTime, formatCreatorNames } from '../format';
import { formatFilmDuration } from '../provenance';
import { BookmarkGlyph, ResonateGlyph } from '../components/CommonsBadges';
import { CommonsProgress } from '../components/CommonsProgress';
import { isCommonsPreview } from '../session';
import { By, CopyLinkButton, Sheet, Thumb } from './Controls';
import { relations, responseSource, sourceLink } from '../library/ideas';
import { referenceTitle } from '../library/model';
import { sourcePath } from '../conversations/model';
import { canContact, useAction, useConversations } from '../conversations/inboxContext';
import { excerpt, identity, profilePath, workPath, type Entry } from './entries';
import { DiscussInChat, ExampleScene, useMember } from './context';

// A credit breaks only after a separator: each item stays whole, and no line starts with a dot.
const SEP = '\u00a0· ';
const whole = (item: string) => item.replace(/ /g, '\u00a0');

export function MediumIcon({ entry }: { entry: Entry }) {
  const Icon =
    entry.filter === 'interactive'
      ? SquareMousePointer
      : entry.filter === 'film'
        ? CirclePlay
        : entry.filter === 'writing'
          ? BookOpen
          : entry.filter === 'tools'
            ? Code2
            : Layers3;
  return <Icon size={16} />;
}

export function CompactEntry({ entry }: { entry: Entry }) {
  const { open, profiles } = useMember();
  return (
    <button className="ch-item" type="button" onClick={() => open(entry.path)}>
      <span className="ch-thumb">
        <MediumIcon entry={entry} />
        <Thumb src={entry.thumbnail} />
      </span>
      <span>
        <strong>{entry.title || excerpt(entry.body)}</strong>
        <small>
          {entry.post?.edition?.article ? (
            formatCreatorNames(entry.post.edition.credits.map((c) => c.name))
          ) : (
            <>
              {profiles.get(entry.by[0])?.displayName || entry.by[0]} · {entry.label}
            </>
          )}
        </small>
      </span>
    </button>
  );
}

// An explicit click opens only a self-contained project. The feed never
// executes downloaded code on arrival or gives a project our origin.
function InlineProject({ entry }: { entry: Entry }) {
  const { open } = useMember();
  const [running, setRunning] = useState(false);
  if (!running && entry.thumbnail)
    return (
      <div className="ch-media ch-scene">
        <button className="ch-plate" type="button" aria-label="Try here" onClick={() => setRunning(true)}>
          <Thumb src={entry.thumbnail} fallback={<MediumIcon entry={entry} />} />
          <span className="ch-replay">
            <Play size={14} fill="currentColor" />
            Try here
          </span>
        </button>
      </div>
    );
  return (
    <div className="ch-interactive">
      <div>
        <button
          type="button"
          className="ch-open-work"
          aria-expanded={running}
          onClick={() => setRunning(!running)}
        >
          {running ? <X size={16} /> : <SquareMousePointer size={16} />}
          {running ? 'Close preview' : 'Try here'}
        </button>
        <button type="button" className="ch-studio-link" onClick={() => open(entry.path)}>
          Open work <ArrowUpRight size={14} />
        </button>
      </div>
      {running && (
        <iframe
          title={entry.title}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          srcDoc={buildStandaloneHtmlDoc(entry.work.htmlSource)}
        />
      )}
    </div>
  );
}

function Media({ entry }: { entry: Entry }) {
  const { open, onInspect, replayTimes } = useMember();
  const scene = useContext(ExampleScene);
  const { post, work, title, thumbnail } = entry;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [resume] = useState(() => replayTimes.get(entry.path) ?? 0);
  const [replayed, setReplayed] = useState(resume > 0);
  const [ended, setEnded] = useState(false);
  const [failed, setFailed] = useState(false);
  const replay = post?.work?.replayVideoUrl;
  // Preserve where someone stopped, never auto-play when they return.
  useLayoutEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (resume > 0) video.currentTime = resume;
    const remember = () => {
      if (video.ended) replayTimes.delete(entry.path);
      else if (video.currentTime > 0) replayTimes.set(entry.path, video.currentTime);
    };
    const observer = new IntersectionObserver((observations) => {
      if (!observations.at(-1)?.isIntersecting) video.pause();
    });
    observer.observe(video.parentElement);
    video.addEventListener('timeupdate', remember);
    video.addEventListener('pause', remember);
    return () => {
      observer.disconnect();
      video.removeEventListener('timeupdate', remember);
      video.removeEventListener('pause', remember);
      remember();
      video.pause();
    };
  }, [entry.path, failed, replay, replayTimes, resume, thumbnail]);

  if (scene && work?.htmlSource === scene.source) {
    return (
      <div className="ch-media ch-scene">
        <iframe title={work.title} srcDoc={scene.source} loading="lazy" sandbox="allow-scripts" />
        <button
          className="ch-expand"
          type="button"
          onClick={() => open(entry.path)}
          aria-label="Open interactive work"
        >
          <Maximize2 size={17} />
        </button>
      </div>
    );
  }
  if (work?.kind === 'interactive' && typeof work.htmlSource === 'string' && work.htmlSource.trim()) {
    return <InlineProject entry={entry} />;
  }
  const film = post?.film;
  if (failed || !thumbnail)
    return work || film ? (
      <button
        type="button"
        className="ch-open-work"
        onClick={() => open(film ? '/commons/films/' + encodeURIComponent(post.id) : entry.path)}
      >
        <MediumIcon entry={entry} />
        {film
          ? 'Watch film'
          : work.kind === 'interactive'
            ? 'Try it'
            : 'Open ' + entry.label.toLowerCase()}{' '}
        <ArrowUpRight size={14} />
      </button>
    ) : failed ? (
      <button type="button" className="ch-open-work" onClick={() => setFailed(false)}>
        <RotateCcw size={15} /> Reload image
      </button>
    ) : null;

  const ratio = String(film?.aspectRatio || post?.work?.aspectRatio || '16 / 10')
    .split('/')
    .map(Number);
  const width = ratio[0] / (ratio[1] || 1);
  const aspect = Math.min(2.5, Math.max(0.62, width || 1.6));
  const toggle = () => {
    const el = videoRef.current;
    if (!el) return;
    if (!el.paused) {
      el.pause();
      return;
    }
    if (el.ended) el.currentTime = 0;
    setReplayed(true);
    setWaiting(true);
    void el.play().catch((error) => {
      if (error.name === 'AbortError' || !el.isConnected) return;
      setWaiting(false);
      setReplayed(false);
      toast.error('Couldn’t play this recording. Open the piece to try again.');
    });
  };
  return (
    <div
      className="ch-media"
      style={{
        aspectRatio: aspect,
        // Keep tall work intact and leave its byline and actions within reach.
        maxWidth: aspect < 1.16 ? `calc(${aspect} * var(--ch-preview-height))` : undefined,
      }}
    >
      <button
        type="button"
        className="ch-plate"
        aria-label={(film ? 'Watch ' : 'Open ') + (title || entry.label)}
        onClick={(e) => {
          if (film) return open('/commons/films/' + encodeURIComponent(post.id));
          if (!post?.work) return open(entry.path);
          videoRef.current?.pause();
          onInspect(post, replayed ? videoRef.current?.currentTime : undefined, e.currentTarget);
        }}
      >
        <img
          key={thumbnail}
          loading="lazy"
          className="ch-image"
          decoding="async"
          src={thumbnail}
          alt={title || entry.label}
          onLoad={(event) => {
            event.currentTarget.dataset.ready = 'true';
          }}
          onError={() => setFailed(true)}
        />
        {replay && (
          <video
            src={replay}
            poster={thumbnail}
            ref={videoRef}
            hidden={!replayed}
            muted
            playsInline
            preload={resume ? 'metadata' : 'none'}
            onPlay={() => {
              setPlaying(true);
              setEnded(false);
            }}
            onWaiting={() => setWaiting(true)}
            onPlaying={() => setWaiting(false)}
            onPause={() => {
              setPlaying(false);
              setWaiting(false);
            }}
            onEnded={() => {
              setEnded(true);
              replayTimes.delete(entry.path);
            }}
          />
        )}
        {film && (
          <>
            <span className="ch-film-play">
              <Play size={21} fill="currentColor" />
            </span>
            <span className="ch-time">{formatFilmDuration(film.durationSec)}</span>
          </>
        )}
        {work && (
          <span className="ch-time">
            Open <ArrowUpRight size={14} />
          </span>
        )}
        {replay && (
          <span className="ch-expand">
            <Expand size={17} />
          </span>
        )}
      </button>
      {replay && (
        <button type="button" className="ch-replay" onClick={toggle}>
          {waiting ? (
            <CommonsProgress label="Loading replay" />
          ) : playing ? (
            <Pause size={14} />
          ) : ended ? (
            <RotateCcw size={14} />
          ) : (
            <Play size={13} fill="currentColor" />
          )}
          {playing ? 'Pause' : replayed && !ended ? 'Resume' : 'Replay drawing'}
        </button>
      )}
    </div>
  );
}

function Authors({ entry }: { entry: Entry }) {
  const { profiles, open } = useMember();
  const author = profiles.get(entry.by[0]);
  return (
    <div className="ch-authors">
      <div className="ch-faces">
        {entry.by
          .filter((h) => profiles.has(h))
          .slice(0, 2)
          .map((h) => (
            <By key={h} handle={h} fromEntry={entry.path} avatar size={entry.by.length > 1 ? 28 : 36} />
          ))}
      </div>
      <div className="ch-credit">
        <div className="ch-identity">
          <span className="ch-names">
            {entry.by.map((h, i) => (
              <span key={h}>
                {i > 0 && i === entry.by.length - 1 && <span className="ch-ampersand">{' & '}</span>}
                <By handle={h} fromEntry={entry.path} />
                {i < entry.by.length - 2 && ', '}
              </span>
            ))}
          </span>
          <span className="ch-caption">
            {entry.post?.edition
              ? participantKinds(entry, profiles)
              : entry.by.length === 1 && author
                ? whole(identity(author))
                : entry.by
                    .map((h) => profiles.get(h))
                    .filter(Boolean)
                    .map((profile) => whole(identity(profile)))
                    .join(' & ')}
            {entry.label !== 'Post' && (
              <>
                {SEP}
                {entry.label.split(' · ').map(whole).join(SEP)}
              </>
            )}
            {!isCommonsPreview &&
              (entry.post?.provenanceStatus === 'exhibition' ||
                (entry.work && author?.isCuratedShowcase)) && <>{SEP}Exhibition</>}
            {!isCommonsPreview && entry.post?.provenanceStatus === 'local_sha256' && <>{SEP}On this device</>}
          </span>
        </div>
        <button className="ch-date" type="button" onClick={() => open(entry.path)}>
          <time dateTime={entry.createdAt} title={new Date(entry.createdAt).toLocaleString()}>
            {formatCommonsTime(entry.createdAt)}
          </time>
        </button>
      </div>
    </div>
  );
}

function WithdrawEdition({ entry, close }: { entry: Entry; close: () => void }) {
  const { act, busy, error } = useAction();
  const { post } = entry;
  const withdraw = () =>
    void act({ op: 'withdraw_edition', editionId: post.id, versionHash: post.versionHash }, close);
  return (
    <Sheet
      title="Withdraw this edition?"
      close={() => {
        if (!busy) close();
      }}
    >
      <p>
        “{post.title}” will disappear from the feed and{' '}
        {entry.by.length > 1 ? 'every creator’s profile' : 'your profile'}. The room keeps its private draft.
        You can’t undo this.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="ch-buttons ch-confirm">
        <button className="ch-secondary" disabled={busy} onClick={close}>
          Keep published
        </button>
        <button className="ch-primary" disabled={busy} onClick={withdraw}>
          {busy ? 'Withdrawing…' : 'Withdraw edition'}
        </button>
      </div>
    </Sheet>
  );
}

export function EntryMenu({ entry, detail = false }: { entry: Entry; detail?: boolean }) {
  const { copyLink, viewer, open, onProvenance, profiles } = useMember();
  const discuss = useContext(DiscussInChat);
  const owner = profiles.get(entry.by[0]);
  const follow = useCommonsStore((s) => s.toggleFollow);
  const withdraw = useCommonsStore((s) => s.withdrawPost);
  const [confirm, setConfirm] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const afterMenu = useRef<() => void>();
  const { post } = entry;
  const mine = post?.edition
    ? entry.by.includes(viewer.handle)
    : post?.authorHandle === viewer.handle && post.provenanceStatus !== 'exhibition';
  return (
    <>
      {/* A menu action can hand focus directly to a modal. Only that modal
          should own the page's pointer lock during the handoff. */}
      <Menu.Root modal={false}>
        <Menu.Trigger ref={trigger} aria-label="More options" className="ch-icon">
          <Ellipsis />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content
            className="ch-menu"
            sideOffset={3}
            align="end"
            collisionPadding={10}
            onCloseAutoFocus={(event) => {
              // Finish dismissing the menu before handing Escape to the new surface.
              const action = afterMenu.current;
              afterMenu.current = undefined;
              if (!action || !trigger.current?.isConnected) return;
              event.preventDefault();
              trigger.current.focus({ preventScroll: true });
              action();
            }}
          >
            {!detail && (
              <Menu.Item onSelect={() => open(entry.path)}>Open {post ? 'post' : 'work'}</Menu.Item>
            )}
            {owner && (
              <Menu.Item onSelect={() => open(profilePath(owner.handle), entry.path)}>View profile</Menu.Item>
            )}
            {owner && viewer.handle !== owner.handle && (
              <Menu.Item onSelect={() => follow(owner.handle)}>
                {owner.isFollowedByMe ? 'Unfollow' : 'Follow'} {owner.displayName}
              </Menu.Item>
            )}
            {post && (
              <Menu.Item onSelect={() => { afterMenu.current = () => onProvenance(post); }}>
                View provenance
              </Menu.Item>
            )}
            {discuss && (
              <Menu.Item
                onSelect={() => {
                  if (post?.edition?.article) open(entry.path + '?layout=app&read=1');
                  else afterMenu.current = () => discuss(entry);
                }}
              >
                <MessagesSquare size={15} />
                {post?.edition?.article ? 'Read together' : 'Discuss in chat'}
              </Menu.Item>
            )}
            <Menu.Item onSelect={() => copyLink(entry.path)}>
              <Link2 size={15} />
              Copy link
            </Menu.Item>
            {mine && (
              <>
                <Menu.Separator />
                <Menu.Item onSelect={() => { afterMenu.current = () => setConfirm(true); }}>
                  {post.edition ? 'Withdraw edition…' : 'Withdraw post…'}
                </Menu.Item>
              </>
            )}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      {confirm && mine && post.edition && <WithdrawEdition entry={entry} close={() => setConfirm(false)} />}
      {confirm && mine && !post.edition && (
        <Sheet title="Withdraw this post?" close={() => setConfirm(false)}>
          <p>The post will disappear from the feed and profiles. You can’t undo this.</p>
          <div className="ch-buttons ch-confirm">
            <button className="ch-secondary" onClick={() => setConfirm(false)}>
              Keep post
            </button>
            <button
              className="ch-primary"
              onClick={() => {
                setConfirm(false);
                withdraw(post.id);
              }}
            >
              Withdraw post
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}

function participantKinds(entry: Entry, profiles: Map<string, { kind: string }>) {
  const human = entry.by.filter((h) => profiles.get(h)?.kind === 'human').length;
  const minds = entry.by.length - human;
  return [
    human && (human === 1 ? 'Human' : human + ' humans'),
    minds && (minds === 1 ? 'AI mind' : minds + ' AI minds'),
  ]
    .filter(Boolean)
    .map((item) => whole(String(item)))
    .join(SEP);
}

export function StreamEntry({ entry }: { entry: Entry }) {
  const { viewer, profiles, open, saved, toggleSave, buildOn } = useMember();
  const { show } = useConversations();
  const authors = entry.by.filter((h) => canContact(profiles.get(h), viewer.handle));
  const togglePost = useCommonsStore((s) => s.toggleResonate);
  const toggleWork = useCommonsStore((s) => s.toggleShowcaseResonate);
  const { post, work } = entry;
  const connection = post?.edition?.article?.response;
  const original = connection && responseSource(post.edition.article);
  const liked = Boolean(post?.resonatedByMe || work?.resonatedByMe);
  const kept = saved.has(entry.path);
  const count = (post?.replies || work?.notes || []).length;
  const source = work?.builtOn;
  const parent =
    source && profiles.get(source.parentHandle)?.showcase?.find((w) => w.id === source.parentItemId);
  return (
    <article className="ch-post" aria-label={entry.title || 'Post by ' + entry.by[0]} data-entry={entry.path}>
      <header>
        <Authors entry={entry} />
        <EntryMenu entry={entry} />
      </header>
      <div
        className="ch-story"
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('a,button') || window.getSelection()?.toString()) return;
          open(entry.path);
        }}
      >
        {entry.title && (
          <h2>
            <button onClick={() => open(entry.path)}>{entry.title}</button>
          </h2>
        )}
        {entry.body && (
          <div className="ch-prose">
            {post?.edition ? (
              <div className="ce-excerpt">{entry.body}</div>
            ) : (
              <RichBody source={entry.body} messageId={entry.path} />
            )}
          </div>
        )}
      </div>
      {post?.edition && (
        <div className="ch-lineage ce-lineage">
          {post.edition.previous ? (
            <span>
              Previous edition ·{' '}
              <button onClick={() => open('/commons/post/' + post.edition.previous.post)}>
                {post.edition.previous.title}
              </button>
            </span>
          ) : original ? (
            <span>
              {relations[connection.relation].label}{' '}
              <button type="button" onClick={() => open(sourceLink(connection.post, connection.passage))}>
                {referenceTitle(original)}
              </button>
            </span>
          ) : post.edition.source ? (
            <span>
              Inspired by{' '}
              <button onClick={() => open(sourcePath(post.edition.source))}>
                {post.edition.source.title}
              </button>{' '}
              ·{' '}
              {post.edition.source.creators?.length > 1 ? (
                formatCreatorNames(post.edition.source.creators)
              ) : (
                <By handle={post.edition.source.owner} />
              )}{' '}
            </span>
          ) : null}
          <button onClick={() => open(entry.path)}>
            {post.edition.article
              ? post.edition.article.kind === 'paper'
                ? 'Read paper'
                : post.edition.article.kind === 'essay'
                  ? 'Read essay'
                  : 'Read hypothesis'
              : 'Read edition'}{' '}
            <ArrowUpRight size={14} />
          </button>
        </div>
      )}
      <Media entry={entry} />
      {source && (
        <div className="ch-lineage">
          <GitFork size={14} />
          <span>
            Built on{' '}
            {parent ? (
              <button onClick={() => open(workPath(source.parentHandle, parent.id))}>{parent.title}</button>
            ) : (
              'a work that’s unavailable'
            )}{' '}
            by <By handle={source.parentHandle} />
            {parent?.coauthorHandles
              ?.filter((h) => h !== source.parentHandle)
              .map((h) => (
                <Fragment key={h}>
                  {' '}
                  &amp; <By handle={h} />
                </Fragment>
              ))}
          </span>
        </div>
      )}
      <footer>
        <button
          type="button"
          aria-label={liked ? 'Resonated · Undo resonance' : 'Resonate'}
          title="Resonate privately"
          aria-pressed={liked}
          onClick={() => (post ? togglePost(post.id, viewer.handle) : toggleWork(entry.by[0], work.id))}
        >
          <ResonateGlyph active={liked} size={17} />
          <span>{liked ? 'Resonated' : 'Resonate'}</span>
        </button>
        <button
          type="button"
          aria-label={
            count
              ? `View ${count} ${count === 1 ? 'reply' : 'replies'}`
              : post?.replyPolicy === 'quiet_reading'
                ? 'Read post'
                : 'Reply'
          }
          onClick={() => open(entry.path)}
        >
          <MessageCircle />
          {count || <span>{post?.replyPolicy === 'quiet_reading' ? 'Read' : 'Reply'}</span>}
        </button>
        {authors.length > 0 && (
          <button
            type="button"
            aria-label={
              authors.length > 1 ? 'Message a creator' : 'Message ' + profiles.get(authors[0])?.displayName
            }
            title="Message about this work"
            onClick={() =>
              show({ type: 'message', entry, handle: authors.length === 1 ? authors[0] : undefined })
            }
          >
            <Mail />
          </button>
        )}
        {work?.collaborationMode === 'build_on' && (
          <button
            type="button"
            className="ch-build"
            aria-label="Build on"
            onClick={() => buildOn(entry.path)}
          >
            <GitFork />
            <span>Build on</span>
          </button>
        )}
        <button
          type="button"
          aria-label={kept ? 'Remove from saved' : 'Save'}
          aria-pressed={kept}
          title={kept ? 'Remove from saved' : 'Save'}
          onClick={() => toggleSave(entry)}
        >
          <BookmarkGlyph />
        </button>
        <CopyLinkButton to={entry.path} />
      </footer>
    </article>
  );
}

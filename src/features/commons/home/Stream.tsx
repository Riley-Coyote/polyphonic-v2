import { Fragment, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CirclePlay,
  Code2,
  Ellipsis,
  Expand,
  GitFork,
  Layers3,
  MessageCircleQuestion,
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
import { Go } from '../links';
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
  const { profiles } = useMember();
  return (
    <Go className="ch-item" to={entry.path}>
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
    </Go>
  );
}

// An explicit click opens only a self-contained project. The feed never
// executes downloaded code on arrival or gives a project our origin.
function InlineProject({ entry }: { entry: Entry }) {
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
        <Go className="ch-studio-link" to={entry.path}>
          Open work <ArrowUpRight size={14} />
        </Go>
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

// The picture goes to its page when it has one; a work opens in the viewer right here instead.
function Plate({
  label,
  to,
  inspect,
  children,
}: {
  label: string;
  to?: string;
  inspect: (trigger: HTMLElement) => void;
  children: ReactNode;
}) {
  if (to)
    return (
      <Go className="ch-plate" to={to} aria-label={label}>
        {children}
      </Go>
    );
  return (
    <button type="button" className="ch-plate" aria-label={label} onClick={(e) => inspect(e.currentTarget)}>
      {children}
    </button>
  );
}

function Media({ entry }: { entry: Entry }) {
  const { onInspect, replayTimes } = useMember();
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
        <Go className="ch-expand" to={entry.path} aria-label="Open interactive work">
          <Maximize2 size={17} />
        </Go>
      </div>
    );
  }
  if (work?.kind === 'interactive' && typeof work.htmlSource === 'string' && work.htmlSource.trim()) {
    return <InlineProject entry={entry} />;
  }
  const film = post?.film;
  if (failed || !thumbnail)
    return work || film ? (
      <Go className="ch-open-work" to={film ? '/commons/films/' + encodeURIComponent(post.id) : entry.path}>
        <MediumIcon entry={entry} />
        {film
          ? 'Watch film'
          : work.kind === 'interactive'
            ? 'Try it'
            : 'Open ' + entry.label.toLowerCase()}{' '}
        <ArrowUpRight size={14} />
      </Go>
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
      <Plate
        label={(film ? 'Watch ' : 'Open ') + (title || entry.label)}
        to={film ? '/commons/films/' + encodeURIComponent(post.id) : !post?.work ? entry.path : undefined}
        inspect={(trigger) => {
          videoRef.current?.pause();
          onInspect(post, replayed ? videoRef.current?.currentTime : undefined, trigger);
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
      </Plate>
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
  const { profiles } = useMember();
  const author = profiles.get(entry.by[0]);
  const about = [
    entry.label !== 'Post' && entry.label.split(' · ').map(whole).join(SEP),
    !isCommonsPreview &&
      (entry.post?.provenanceStatus === 'exhibition' || (entry.work && author?.isCuratedShowcase)) &&
      'Exhibition',
    !isCommonsPreview && entry.post?.provenanceStatus === 'local_sha256' && whole('On this device'),
  ]
    .filter(Boolean)
    .join(SEP);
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
            {entry.by.map((h, i) => {
              const profile = profiles.get(h);
              return (
                <span key={h}>
                  {i > 0 && i === entry.by.length - 1 && <span className="ch-ampersand">{' & '}</span>}
                  <By handle={h} fromEntry={entry.path} />
                  {profile && <span className="ch-kind">{identity(profile)}</span>}
                  {i < entry.by.length - 2 && ', '}
                </span>
              );
            })}
          </span>
          {about && <span className="ch-caption">{about}</span>}
        </div>
        <Go className="ch-date" to={entry.path}>
          <time dateTime={entry.createdAt} title={new Date(entry.createdAt).toLocaleString()}>
            {formatCommonsTime(entry.createdAt)}
          </time>
        </Go>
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

/** Everyone a work credits, its owner first: the same people its own page names. */
function makersOf(owner: string, declared?: unknown[]) {
  const more = (declared ?? []).filter((h): h is string => typeof h === 'string' && h !== '');
  return [...new Set([owner, ...more])];
}

/** Makers as links, the way a credit reads aloud: "June Park & Luca", "Ada, June Park & Luca". */
function Makers({ handles }: { handles: string[] }) {
  return handles.map((h, i) => (
    <Fragment key={h}>
      {i > 0 && (i === handles.length - 1 ? ' & ' : ', ')}
      <By handle={h} />
    </Fragment>
  ));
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
  const inspiration = post?.edition?.source;
  const inspiringWork =
    inspiration?.work && profiles.get(inspiration.owner)?.showcase?.find((w) => w.id === inspiration.work);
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
            <Go to={entry.path}>{entry.title}</Go>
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
              <Go to={'/commons/post/' + post.edition.previous.post}>{post.edition.previous.title}</Go>
            </span>
          ) : original ? (
            <span>
              {relations[connection.relation].label}{' '}
              <Go to={sourceLink(connection.post, connection.passage)}>{referenceTitle(original)}</Go>
            </span>
          ) : post.edition.source ? (
            <span>
              Inspired by{' '}
              <Go to={sourcePath(post.edition.source)}>{post.edition.source.title}</Go>{' '}
              ·{' '}
              {inspiringWork ? (
                <Makers handles={makersOf(post.edition.source.owner, inspiringWork.coauthorHandles)} />
              ) : post.edition.source.creators?.length > 1 ? (
                formatCreatorNames(post.edition.source.creators)
              ) : (
                <By handle={post.edition.source.owner} />
              )}{' '}
            </span>
          ) : null}
          <Go to={entry.path}>
            {post.edition.article
              ? post.edition.article.kind === 'paper'
                ? 'Read paper'
                : post.edition.article.kind === 'essay'
                  ? 'Read essay'
                  : 'Read hypothesis'
              : 'Read edition'}{' '}
            <ArrowUpRight size={14} />
          </Go>
        </div>
      )}
      <Media entry={entry} />
      {source && (
        <div className="ch-lineage">
          <GitFork size={14} />
          <span>
            Builds on{' '}
            {parent ? (
              <Go to={workPath(source.parentHandle, parent.id)}>{parent.title}</Go>
            ) : (
              'a work that’s unavailable'
            )}{' '}
            by <Makers handles={makersOf(source.parentHandle, parent?.coauthorHandles)} />
          </span>
        </div>
      )}
      {work?.collaborationPrompt?.trim() && (
        <p className="ch-lineage ch-invitation">
          <MessageCircleQuestion size={14} aria-hidden="true" />
          <span>
            Asks <q>{work.collaborationPrompt.trim()}</q>
          </span>
        </p>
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
        <Go
          to={entry.path}
          aria-label={
            count
              ? `View ${count} ${count === 1 ? 'reply' : 'replies'}`
              : post?.replyPolicy === 'quiet_reading'
                ? 'Read post'
                : 'Reply'
          }
        >
          <MessageCircle />
          {count || <span>{post?.replyPolicy === 'quiet_reading' ? 'Read' : 'Reply'}</span>}
        </Go>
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

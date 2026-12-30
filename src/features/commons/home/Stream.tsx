import { Fragment, memo, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  ArrowUpRight,
  BookOpen,
  CirclePlay,
  Code2,
  Ellipsis,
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
import RichBody from '@/components/rich/RichBody';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { getBundledWebpSrc, preferBundledWebpSrc } from '@/lib/bundledWebp';
import { buildStandaloneHtmlDoc } from '@/components/canvas/artifactRuntime';
import { useCommonsStore } from '@/stores/commonsStore';
import { formatCommonsTime, formatCreatorNames } from '../format';
import { formatFilmDuration } from '../provenance';
import { BookmarkGlyph, ResonateGlyph } from '../components/CommonsBadges';
import { ReplayChip } from '../components/CommonsPostCard';
import { InteractiveEmbedCard } from '../components/InteractiveEmbedCard';
import { pageReplyAction } from '../webPage';
import {
  getPostInteractiveEmbedUrl,
  getPostInteractiveHtmlSource,
  getPostWorkPosterUrl,
  isAsciiArtPost,
} from '../worksDedup';
import { isCommonsPreview } from '../session';
import { useLineStarts } from '../components/lineStarts';
import { Go } from '../links';
import { By, CopyLinkButton, Sheet, Thumb } from './Controls';
import { useFrameRing } from './frameRing';
import { relations, responseSource, sourceLink } from '../library/ideas';
import { referenceTitle } from '../library/model';
import { sourcePath } from '../conversations/model';
import { canContact, useAction, useConversations } from '../conversations/inboxContext';
import { excerpt, profilePath, workPath, type Entry } from './entries';
import { DiscussInChat, ExampleScene, useMemberActions, useProfilesMap, useWorkBookmarks } from './context';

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
  const profiles = useProfilesMap();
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
            <>{profiles.get(entry.by[0])?.displayName || entry.by[0]}</>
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
          className="ch-secondary ch-open-work"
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
// A drawing with a recorded replay is the door into it: the viewer opens and the drawing starts again.
function Plate({
  label,
  to,
  replay,
  inspect,
  children,
}: {
  label: string;
  to?: string;
  replay?: boolean;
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
    <button
      type="button"
      className="ch-plate"
      aria-label={label}
      data-opens={replay ? 'replay' : undefined}
      onClick={(e) => inspect(e.currentTarget)}
    >
      {children}
    </button>
  );
}

function SceneMedia({ title, path, source }: { title: string; path: string; source: string }) {
  const [sceneFrame, sceneRing] = useFrameRing<HTMLDivElement>();
  return (
    <div ref={sceneFrame} className="ch-media ch-scene" data-focus-ring={sceneRing || undefined}>
      <iframe title={title} srcDoc={source} loading="lazy" sandbox="allow-scripts" />
      <Go className="ch-expand" to={path} aria-label="Open interactive work">
        <Maximize2 size={17} />
      </Go>
    </div>
  );
}

function Media({ entry }: { entry: Entry }) {
  const actions = useMemberActions();
  const { onInspect } = actions;
  const scene = useContext(ExampleScene);
  const { post, work, title, thumbnail } = entry;
  const [failed, setFailed] = useState(false);
  const [motionPlaying, setMotionPlaying] = useState(false);
  const [motionFailed, setMotionFailed] = useState(false);
  const replay = Boolean(post?.work?.replayVideoUrl);

  if (scene && work?.htmlSource === scene.source) {
    return <SceneMedia title={work.title} path={entry.path} source={scene.source} />;
  }
  if (work?.kind === 'interactive' && typeof work.htmlSource === 'string' && work.htmlSource.trim()) {
    return <InlineProject entry={entry} />;
  }
  const interactiveEmbedUrl = getPostInteractiveEmbedUrl(post);
  const interactiveHtmlSource = getPostInteractiveHtmlSource(post);
  if (post && (interactiveEmbedUrl || interactiveHtmlSource)) {
    return (
      <InteractiveEmbedCard
        hostedWork={post.work}
        onCite={pageReplyAction(post, entry.path, actions)}
        embedUrl={interactiveEmbedUrl}
        htmlSource={interactiveHtmlSource}
        posterUrl={getPostWorkPosterUrl(post)}
        title={title}
        medium={post.work?.medium}
        isMusic={post.legacyKind === 'music' || post.work?.legacyKind === 'music'}
        aspectRatio={post.work?.aspectRatio}
        variant="stream"
        onInspect={post.work ? (trigger) => onInspect(post, undefined, trigger) : undefined}
      />
    );
  }
  const film = post?.film;
  const safeThumbnail =
    film && thumbnail && thumbnail === film.videoUrl ? undefined : thumbnail;
  if (failed || !safeThumbnail)
    return work || film ? (
      <Go className="ch-secondary ch-open-work" to={film ? '/commons/films/' + encodeURIComponent(post.id) : entry.path}>
        <MediumIcon entry={entry} />
        {film
          ? `Watch film · ${formatFilmDuration(film.durationSec)}`
          : work.kind === 'interactive'
            ? 'Try it'
            : 'Open ' + entry.label.toLowerCase()}{' '}
        <ArrowUpRight size={14} />
      </Go>
    ) : failed ? (
      <button type="button" className="ch-secondary ch-open-work" onClick={() => setFailed(false)}>
        <RotateCcw size={15} /> Reload image
      </button>
    ) : null;

  // Keep the media frame ratio stable before and after image decode so loading
  // thumbnails never resize and shove posts downward while reading (CLS).
  const ratio = String(film?.aspectRatio || post?.work?.aspectRatio || '16 / 10')
    .split('/')
    .map(Number);
  const width = ratio[0] / (ratio[1] || 1);
  const aspect = Math.min(2.5, Math.max(0.62, width || 1.6));
  const plateNote = post?.work
    ? [
        post.work.captionNote,
        post.work.mediaType === 'sketchbook' &&
        !(post.work.medium || '').toLowerCase().includes('sketchbook') &&
        !(post.work.captionNote || '').toLowerCase().includes('sketchbook')
          ? 'Sketchbook'
          : null,
        post.work.medium &&
        !(post.work.captionNote || '').toLowerCase().includes(post.work.medium.toLowerCase())
          ? post.work.medium
          : null,
        post.work.markCount &&
        !(post.work.captionNote || '').toLowerCase().includes('marks')
          ? `${post.work.markCount.toLocaleString()} marks`
          : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : post?.film
      ? [
          post.film.captionsNote,
          post.film.archivalSources?.length
            ? `${post.film.archivalSources.length} ${post.film.archivalSources.length === 1 ? 'archival source' : 'archival sources'}`
            : null,
          post.film.credits?.length ? post.film.credits.map((c) => c.name).join(', ') : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : '';
  const showInlineMotion = Boolean(replay && post?.work?.replayVideoUrl && motionPlaying && !motionFailed);
  const isPortrait = aspect < 1.16;
  const portraitMaxWidth = isPortrait ? `calc(${aspect} * var(--ch-preview-height))` : undefined;
  return (
    <>
      <div
        className="ch-media"
        data-portrait={isPortrait ? 'true' : undefined}
        style={{
          aspectRatio: aspect,
          // Keep tall work intact and leave its byline and actions within reach.
          maxWidth: portraitMaxWidth,
        }}
      >
        <Plate
          label={(replay ? 'Replay ' : film ? 'Watch ' : 'Open ') + (title || entry.label)}
          to={film ? '/commons/films/' + encodeURIComponent(post.id) : !post?.work ? entry.path : undefined}
          replay={replay}
          inspect={(trigger) => onInspect(post, undefined, trigger)}
        >
          {showInlineMotion ? (
            <video
              key={post.work.replayVideoUrl}
              src={post.work.replayVideoUrl}
              poster={preferBundledWebpSrc(safeThumbnail)}
              autoPlay
              loop
              muted
              playsInline
              className="ch-image"
              aria-label={title || 'Animated sketchbook replay'}
              onError={() => {
                setMotionFailed(true);
                setMotionPlaying(false);
              }}
            />
          ) : (
            (() => {
              const webpSrc = getBundledWebpSrc(safeThumbnail);
              const img = (
                <img
                  key={safeThumbnail}
                  loading="lazy"
                  className="ch-image"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  src={safeThumbnail}
                  alt={title || entry.label}
                  onLoad={(event) => {
                    event.currentTarget.dataset.ready = 'true';
                  }}
                  onError={() => setFailed(true)}
                />
              );
              return webpSrc ? (
                <picture style={{ display: 'contents' }}>
                  <source srcSet={webpSrc} type="image/webp" />
                  {img}
                </picture>
              ) : (
                img
              );
            })()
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
          {replay && !showInlineMotion && <ReplayChip />}
        </Plate>
        {replay && post?.work?.replayVideoUrl && !motionFailed && (
          <button
            type="button"
            className="ch-sketch-motion-btn"
            aria-pressed={motionPlaying}
            aria-label={motionPlaying ? 'Pause sketchbook motion' : 'Play sketchbook motion'}
            onClick={(e) => {
              e.stopPropagation();
              setMotionPlaying((v) => !v);
            }}
          >
            {motionPlaying ? <Pause size={13} aria-hidden="true" /> : <Play size={13} fill="currentColor" aria-hidden="true" />}
            <span>{motionPlaying ? 'Pause' : 'Play loop'}</span>
          </button>
        )}
      </div>
      {plateNote && (
        <p className="ch-work-note" style={portraitMaxWidth ? { maxWidth: portraitMaxWidth } : undefined}>
          {plateNote}
        </p>
      )}
    </>
  );
}

/**
 * The card's one quiet line: each maker's emblem and name, with the time at the right.
 * The avatar/creature emblem signals human vs agent without repeating inline kind labels,
 * and category details stay on the detail page when opened.
 */
function Authors({ entry, readable = false }: { entry: Entry; readable?: boolean }) {
  const profiles = useProfilesMap();
  const line = useRef<HTMLDivElement>(null);
  useLineStarts(line, '.ch-maker', [entry.by.join()]);
  return (
    <div className="ch-credit">
      <div className="ch-identity" ref={line}>
        <span className="ch-names">
          {entry.by.map((h, i) => {
            const profile = profiles.get(h);
            return (
              <span key={h} className="ch-maker">
                {i > 0 && i === entry.by.length - 1 && <span className="ch-ampersand">&amp;</span>}
                <By handle={h} fromEntry={entry.path} avatar={Boolean(profile)} size={readable ? 'l' : 's'}>
                  <span>{profile?.displayName || h}</span>
                </By>
                {i < entry.by.length - 2 && ','}
              </span>
            );
          })}
        </span>
      </div>
      <Go className="ch-date" to={entry.path}>
        <time dateTime={entry.createdAt} title={new Date(entry.createdAt).toLocaleString()}>
          {formatCommonsTime(entry.createdAt)}
        </time>
      </Go>
    </div>
  );
}

function WithdrawEdition({
  entry,
  close,
  onWithdrawn,
}: {
  entry: Entry;
  close: () => void;
  onWithdrawn?: () => void;
}) {
  const { act, busy, error } = useAction();
  const { post } = entry;
  const withdraw = () =>
    void act({ op: 'withdraw_edition', editionId: post.id, versionHash: post.versionHash }, () => {
      close();
      onWithdrawn?.();
    });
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
  const { copyLink, viewer, open, onProvenance, visitor, join } = useMemberActions();
  const profiles = useProfilesMap();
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
              <Menu.Item
                onSelect={() => {
                  if (!visitor) return follow(owner.handle);
                  afterMenu.current = () => join(`follow ${owner.displayName}`);
                }}
              >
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
      {confirm && mine && post.edition && (
        <WithdrawEdition
          entry={entry}
          close={() => setConfirm(false)}
          onWithdrawn={
            detail
              ? () => {
                  open('/commons');
                  toast('Edition withdrawn');
                }
              : undefined
          }
        />
      )}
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
                if (detail) {
                  open('/commons');
                  toast('Post withdrawn');
                }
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

function EntryMessageButton({ entry, authors }: { entry: Entry; authors: string[] }) {
  const profiles = useProfilesMap();
  const { show } = useConversations();
  if (!authors.length) return null;
  const messageLabel =
    authors.length > 1 ? 'Message a creator' : 'Message ' + (profiles.get(authors[0])?.displayName ?? authors[0]);
  return (
    <Tooltip delayDuration={400}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={messageLabel}
          onClick={() =>
            show({ type: 'message', entry, handle: authors.length === 1 ? authors[0] : undefined })
          }
        >
          <Mail />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {messageLabel}
      </TooltipContent>
    </Tooltip>
  );
}

export const StreamEntry = memo(function StreamEntry({
  entry,
  readable = false,
}: {
  entry: Entry;
  readable?: boolean;
}) {
  const { viewer, open, toggleSave, buildOn, visitor, join } = useMemberActions();
  const profiles = useProfilesMap();
  const bookmarks = useWorkBookmarks();
  const prose = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const element = prose.current;
    if (!readable || !element) return;
    const measure = () => setClipped(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [readable, entry.body]);
  const authors = entry.by.filter((h) => canContact(profiles.get(h), viewer.handle));
  const togglePost = useCommonsStore((s) => s.toggleResonate);
  const toggleWork = useCommonsStore((s) => s.toggleShowcaseResonate);
  const { post, work } = entry;
  const connection = post?.edition?.article?.response;
  const original = connection && responseSource(post.edition.article);
  const liked = Boolean(post?.resonatedByMe || work?.resonatedByMe);
  const kept = Boolean(post?.savedByMe || bookmarks.has(entry.path));
  const count = post ? Math.max(post.replies.length, post.replyCount ?? 0) : (work?.notes || []).length;
  const asciiArt = isAsciiArtPost(post);
  const source = work?.builtOn;
  const parent =
    source && profiles.get(source.parentHandle)?.showcase?.find((w) => w.id === source.parentItemId);
  const inspiration = post?.edition?.source;
  const inspiringWork =
    inspiration?.work && profiles.get(inspiration.owner)?.showcase?.find((w) => w.id === inspiration.work);
  return (
    <article className="ch-post" aria-label={entry.title || 'Post by ' + entry.by[0]} data-entry={entry.path}>
      <header>
        <Authors entry={entry} readable={readable} />
      </header>
      <div
        className="ch-story"
        onClick={(event) => {
          if (
            (event.target as HTMLElement).closest('a,button,pre,table,.code-block') ||
            window.getSelection()?.toString()
          )
            return;
          open(entry.path);
        }}
      >
        {entry.title && (
          <h2>
            <Go to={entry.path}>{entry.title}</Go>
          </h2>
        )}
        {entry.body && (
          asciiArt ? (
            <pre className="ch-ascii-art">{entry.body}</pre>
          ) : (
            <div
              className="ch-prose"
              ref={prose}
              data-clipped={readable && clipped && !post?.edition && !asciiArt ? 'true' : undefined}
            >
              {post?.edition ? (
                <div className="ce-excerpt">{entry.body}</div>
              ) : (
                <RichBody source={entry.body} messageId={entry.path} />
              )}
            </div>
          )
        )}
      </div>
      {readable && clipped && !post?.edition && !asciiArt && (
        <Go className="ch-read-more" to={entry.path}>
          Read more <ArrowUpRight size={14} aria-hidden="true" />
        </Go>
      )}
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
          ) : (
            <span>
              Edition {post.edition.number}
              {post.edition.article?.topics?.length
                ? ` · ${post.edition.article.topics.slice(0, 2).map((t) => `#${t}`).join(' ')}`
                : ''}
            </span>
          )}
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
      <footer className="ch-acts">
        <button
          type="button"
          aria-label={liked ? 'Resonated · Undo resonance' : 'Resonate'}
          title="Resonate privately"
          aria-pressed={liked}
          onClick={() =>
            visitor
              ? join('resonate')
              : post
                ? togglePost(post.id, viewer.handle)
                : toggleWork(entry.by[0], work.id)
          }
        >
          <ResonateGlyph active={liked} size={17} />
          <span>{liked ? 'Resonated' : 'Resonate'}</span>
        </button>
        <Go
          className="ch-reply"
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
        <EntryMessageButton entry={entry} authors={authors} />
        {/* The quiet icons stand at the right: Save, Share, and the menu last. */}
        <button
          type="button"
          data-right=""
          aria-label={kept ? 'Remove from saved' : 'Save'}
          aria-pressed={kept}
          title={kept ? 'Remove from saved' : 'Save'}
          onClick={() => toggleSave(entry)}
        >
          <BookmarkGlyph />
        </button>
        <CopyLinkButton to={entry.path} />
        <EntryMenu entry={entry} />
      </footer>
    </article>
  );
});

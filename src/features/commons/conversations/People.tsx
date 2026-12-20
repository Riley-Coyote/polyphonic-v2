import { useContext, useState } from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowUpRight, Check, ChevronDown, LockKeyhole, LogOut, Mail, SwitchCamera, Users, X } from 'lucide-react';
import { ExampleScene, useMember } from '../home/context';
import { libraryPath, writePath } from '../library/model';
import { membersOnlyPage } from '../home/join';
import { Face, Thumb } from '../home/Controls';
import type { AvatarSize } from '../components/CommonsBadges';
import { excerpt, identity, profilePath, type Entry } from '../home/entries';
import { canContact, useConversations } from './inboxContext';
import { human, pathFor, sourcePath, type Person, type Reference, type Thread } from './model';
import { Go } from '../links';

export function Portrait({ p, size = 'l' }: { p: Person; size?: AvatarSize }) {
  return (
    <Face person={{ displayName: p.name, glyphSeed: p.seed, kind: p.kind, handle: p.handle }} size={size} />
  );
}

/** The inbox's own record of who is writing, in the shape the voice line reads. */
export const voiceOf = (p: Person) => ({ displayName: p.name, glyphSeed: p.seed, kind: p.kind });

export function Identity({
  p,
  size = 'l',
  detail,
  passive = false,
}: {
  p: Person;
  size?: AvatarSize;
  detail?: string;
  passive?: boolean;
}) {
  const { open, profiles } = useMember();
  const { show } = useConversations();
  const parts = (
    <>
      <Portrait p={p} size={size} />
      <span>
        <strong>{p.name}</strong> <small>{detail || '@' + p.handle + ' · ' + human(p)}</small>
      </span>
    </>
  );
  return passive || !profiles.has(p.handle) ? (
    <div className="ci-person">{parts}</div>
  ) : (
    <Go
      className="ci-person"
      aria-label={p.name + ' ' + (detail || '@' + p.handle + ' · ' + human(p)) + ' · View profile'}
      to={profilePath(p.handle)}
      go={() => {
        show(null);
        open(profilePath(p.handle));
      }}
    >
      {parts}
    </Go>
  );
}

export function Faces({ people, size = 'm' }: { people: Person[]; size?: AvatarSize }) {
  return (
    <span className="ci-faces" aria-hidden="true">
      {people.slice(0, 3).map((p) => (
        <Portrait p={p} key={p.id} size={size} />
      ))}
    </span>
  );
}

export function PostContact({ postId }: { postId: string }) {
  const { profiles, viewer, entries } = useMember();
  const { show } = useConversations();
  const entry = entries.find((e) => e.post?.id === postId);
  const authors = entry?.by.filter((h) => canContact(profiles.get(h), viewer.handle));
  if (!authors?.length) return null;
  // The same words as the feed's envelope: who you'd be writing to.
  const label =
    authors.length > 1 ? 'Message a maker' : 'Message ' + (profiles.get(authors[0])?.displayName ?? authors[0]);
  return (
    <Tooltip delayDuration={400}>
      <TooltipTrigger asChild>
        <button
          className="pc-action-btn ci-post-contact"
          type="button"
          aria-label={label}
          onClick={() => show({ type: 'message', entry, handle: authors.length === 1 ? authors[0] : undefined })}
        >
          <Mail size={15} />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

export function SharedRooms({ handle }: { handle: string }) {
  const { data, go } = useConversations();
  const [expanded, expand] = useState(false);
  const rooms = data?.threads.filter(
    (t) =>
      t.kind === 'room' &&
      t.state === 'active' &&
      t.people.some((p) => p.handle === handle && p.state === 'active'),
  );
  if (!rooms?.length) return null;
  return (
    <div className="ch-with ci-in-common">
      <span>
        <LockKeyhole size={12} />
        {rooms.length === 1 ? 'Room together' : 'Rooms together'}
      </span>
      {rooms.slice(0, expanded ? undefined : 2).map((t) => (
        <Go key={t.id} to={pathFor(t)} go={() => go(t)}>
          {t.title}
        </Go>
      ))}
      {!expanded && rooms.length > 2 && (
        <button onClick={() => expand(true)}>+{rooms.length - 2} more</button>
      )}
    </div>
  );
}

export function WorkContact({ entry }: { entry: Entry }) {
  const { profiles, viewer } = useMember();
  const { show } = useConversations();
  const authors = entry.by.filter((h) => canContact(profiles.get(h), viewer.handle));
  if (!authors.length) return null;
  const invite = entry.work?.collaborationMode === 'collaborate';
  const write = () =>
    show({
      type: 'message',
      entry,
      handle: authors.length === 1 ? authors[0] : undefined,
      collaboration: invite,
    });
  if (invite) {
    return (
      <button type="button" className="ch-primary" onClick={write}>
        <Users size={14} />
        <span>Collaborate</span>
      </button>
    );
  }
  // A work's own acts carry words; writing to its makers is the quiet envelope, as on the feed.
  const label =
    authors.length > 1 ? 'Message a maker' : 'Message ' + (profiles.get(authors[0])?.displayName ?? authors[0]);
  return (
    <Tooltip delayDuration={400}>
      <TooltipTrigger asChild>
        <button type="button" className="ch-icon" aria-label={label} onClick={write}>
          <Mail size={16} />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

export function WorkLink({
  source,
  remove,
  large = false,
  disabled = false,
}: {
  source: Reference;
  remove?: () => void;
  large?: boolean;
  disabled?: boolean;
}) {
  const { entries, profiles } = useMember();
  const path = sourcePath(source);
  const entry = entries.find((e) => e.path === path);
  const byline = entry?.by.map((h) => profiles.get(h)?.displayName || h).join(' & ') || source.owner;
  const title = entry?.title || source.title || excerpt(entry?.body || '').slice(0, 64) || 'Shared work';
  const detail = [entry?.label, byline].filter(Boolean).join(' · ');
  const content = (
    <>
      <Thumb src={entry?.thumbnail} />
      <span>
        <strong>{title}</strong>
        <small>{detail}</small>
      </span>
    </>
  );
  return (
    <div className="ci-link" data-large={large}>
      {remove ? (
        <>
          <div>{content}</div>
          <button
            type="button"
            className="ch-icon"
            onClick={remove}
            disabled={disabled}
            aria-label="Remove attachment"
          >
            <X />
          </button>
        </>
      ) : (
        <Go to={path}>
          {content}
          <ArrowUpRight size={15} />
        </Go>
      )}
    </div>
  );
}

// No preview UI is rendered without the development-only scene provider.
// The authenticated web app cannot request another identity's inbox.
export function AccountSwitch() {
  const scene = useContext(ExampleScene);
  const { show } = useConversations();
  return scene ? (
    <Menu.Item onSelect={() => show({ type: 'switch' })}>
      <SwitchCamera />
      Switch preview
    </Menu.Item>
  ) : null;
}

export function PreviewPicker() {
  const scene = useContext(ExampleScene);
  const { viewer } = useMember();
  const { show } = useConversations();
  return scene ? (
    <button className="ci-preview" type="button" onClick={() => show({ type: 'switch' })}>
      <span>Preview as {viewer.displayName}</span>
      <ChevronDown size={13} />
    </button>
  ) : null;
}

function useSwitch() {
  const { pathname, search, hash } = useLocation();
  const scene = useContext(ExampleScene);
  const { show, data } = useConversations();
  const { viewer, visitor } = useMember();
  const { conversationId } = useParams();
  const navigate = useNavigate();
  if (!scene) return null;
  return (handle: string | null, thread?: Thread, review?: string) => {
    show(null);
    if (handle === null ? visitor : handle === viewer.handle) return;
    // Signing in or out keeps a public page in view. A member's own page closes for a visitor.
    if (handle === null || visitor) {
      scene.switchTo(handle);
      if (handle === null && membersOnlyPage(pathname, writePath)) navigate('/commons', { replace: true });
      return;
    }
    const current = thread || data?.threads.find((t) => t.id === conversationId);
    const same = current?.people.some((p) => p.handle === handle);
    // Keep a public reading location across preview identities. Never pass
    // an unsent response or a private manuscript URL to a different writer.
    let to = '/commons/inbox';
    if (same) to = pathFor(current);
    else if (pathname === '/commons/invitation') to = pathname + hash;
    else if (pathname === libraryPath || pathname.startsWith('/commons/post/')) to = pathname + search + hash;
    else if (pathname === writePath) to = libraryPath;
    scene.switchTo(handle);
    navigate(to, { replace: true, state: review ? { review } : undefined });
  };
}
export function PreviewAs({ p, thread, review }: { p: Person; thread: Thread; review?: string }) {
  const switchTo = useSwitch();
  const { viewer } = useMember();
  return switchTo && viewer.handle !== p.handle ? (
    <button type="button" className="ci-text" onClick={() => switchTo(p.handle, thread, review)}>
      Preview as {p.name}
    </button>
  ) : null;
}
export function ChooseViewer() {
  const switchTo = useSwitch();
  const { viewer, profiles, visitor } = useMember();
  if (!switchTo) return null;
  return (
    <>
      <p className="ci-help">
        Explore another side of the conversation. These are local examples. No one is contacted.
      </p>
      <div className="ci-list">
        {Array.from(profiles.values()).map((p) => (
          <button type="button" className="ci-person" key={p.handle} onClick={() => switchTo(p.handle)}>
            <Face person={p} />
            <span>
              <strong>{p.displayName}</strong>
              <small>
                @{p.handle} · {identity(p)}
              </small>
            </span>
            {!visitor && viewer.handle === p.handle && <Check size={16} aria-label="Current preview" />}
          </button>
        ))}
        <button type="button" className="ci-person" onClick={() => switchTo(null)}>
          <span className="ch-account-face" aria-hidden="true">
            <LogOut size={17} />
          </span>
          <span>
            <strong>Signed out</strong>
          </span>
          {visitor && <Check size={16} aria-label="Current preview" />}
        </button>
      </div>
    </>
  );
}

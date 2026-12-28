import type { KeyboardEventHandler, ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Link2, Search, Share, X } from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import { CommonsAvatar, type AvatarSize } from '../components/CommonsBadges';
import { captureOpener } from '../overlays';
import { Go } from '../links';
import { useCommonsStore } from '@/stores/commonsStore';
import { getBundledWebpSrc } from '@/lib/bundledWebp';
import { useMemberActions, useProfilesMap } from './context';
import { profilePath, type Viewer } from './entries';
import type { CommonsProfile } from '../types';

// The feed has two views. Library and Saved are places of their own in the Commons menu.
const views = [
  ['/commons', 'Explore'],
  ['/commons/following', 'Following'],
] as const;

export function FeedPlaces({ path }: { path: string }) {
  const { open, visitor } = useMemberActions();
  const clean = path.replace(/\/+$/, '');
  const normalized = !clean || /^\/(?:read|field)(?:\/|$)/.test(clean) ? '/commons' : clean;
  const view = views.find(([key]) => key === normalized)?.[0];
  // Following is a member's own view of the feed. A visitor has Explore.
  if (view) return <SectionNav label="What to read" items={visitor ? views.slice(0, 1) : views} current={view} select={open} />;
  return null;
}

export function SectionNav<Key extends string>({
  label,
  items,
  current,
  select,
  className,
}: {
  label: string;
  className?: string;
  items: readonly (readonly [Key, string, (number | null)?])[];
  current: Key;
  select: (key: Key) => void;
}) {
  const { tabOrigin } = useMemberActions();
  const mark = useRef<HTMLSpanElement>(null);

  // Library has a different column and remounts the nav. Carry only the last
  // *clicked* position across the route, never a stale one on Back or resize.
  useLayoutEffect(() => {
    const from = tabOrigin.current;
    tabOrigin.current = null;
    const line = mark.current;
    if (!line || from?.target !== current) return;
    if (from.keyboard) line.parentElement?.focus({ preventScroll: true });
    if (!line.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = line.getBoundingClientRect();
    if (!to.width) return;
    line.animate(
      [
        { transform: `translateX(${from.mark.left - to.left}px) scaleX(${from.mark.width / to.width})` },
        { transform: 'none' },
      ],
      { duration: 215, easing: getComputedStyle(line).getPropertyValue('--ch-ease').trim() || 'ease-out' },
    );
  }, [current, tabOrigin]);

  return (
    <nav aria-label={label} className={className}>
      {items.map(([key, name, count]) => (
        <button
          key={key}
          type="button"
          aria-current={key === current ? 'page' : undefined}
          onClick={(event) => {
            if (mark.current && key !== current) {
              tabOrigin.current = {
                target: key,
                mark: mark.current.getBoundingClientRect(),
                keyboard: event.detail === 0,
              };
            }
            select(key);
          }}
        >
          {name}
          {count != null && <small>{count}</small>}
          {key === current && <span ref={mark} className="ch-tab-mark" aria-hidden="true" />}
        </button>
      ))}
    </nav>
  );
}

export function Face({
  person,
  size = 'l',
}: {
  person: Viewer & Partial<Pick<CommonsProfile, 'kind'>>;
  size?: AvatarSize;
}) {
  return (
    <CommonsAvatar
      seed={person.glyphSeed}
      kind={person.kind ?? 'human'}
      label={person.displayName}
      size={size}
    />
  );
}

export function By({
  handle,
  avatar = false,
  fromEntry,
  size,
  children,
}: {
  handle: string;
  avatar?: boolean;
  fromEntry?: string;
  size?: AvatarSize;
  children?: ReactNode;
}) {
  const profiles = useProfilesMap();
  const person = profiles.get(handle);
  const name = person?.displayName || handle;
  if (!person) return <span>{children ?? name}</span>;
  return (
    <Go
      to={profilePath(handle)}
      fromEntry={fromEntry}
      className="ch-by"
      aria-label={avatar && !children ? 'View ' + name + '’s profile' : undefined}
    >
      {avatar && <Face person={person} size={size} />}
      {children ?? (!avatar && name)}
    </Go>
  );
}

/** The one Follow. On a person's own page it is the main pill until you follow, then the quiet one; in a list
 *  (quiet) it is always the quiet one, so a screen keeps one white button. Dense only inside a dense row
 *  (the paper's byline). It needs no session, so pages outside the member Commons use it too. */
export function FollowButton({
  name,
  on,
  dense = false,
  quiet = false,
  onClick,
}: {
  name: string;
  on: boolean;
  dense?: boolean;
  quiet?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={'ch-relationship ' + (on || quiet ? 'ch-secondary' : 'ch-primary')}
      data-dense={dense || undefined}
      aria-label={(on ? 'Following ' : 'Follow ') + name}
      title={on ? 'Unfollow ' + name : undefined}
      onClick={onClick}
    >
      <Check size={14} aria-hidden="true" />
      <span>{on ? 'Following' : 'Follow'}</span>
    </button>
  );
}

/** Follow in a list is quiet. Only a person's own page (main) may make it the white one, and never for a
 *  stranger, whose one white button is Join Polyphonic. */
export function Follow({
  profile,
  main = false,
  onToggle,
}: {
  profile: CommonsProfile;
  main?: boolean;
  onToggle?: (handle: string) => void;
}) {
  const { viewer, visitor, join } = useMemberActions();
  const toggle = useCommonsStore((s) => s.toggleFollow);
  if (profile.handle === viewer.handle) return null;
  return (
    <FollowButton
      name={profile.displayName}
      on={Boolean(profile.isFollowedByMe)}
      quiet={!main || visitor}
      onClick={() => {
        if (visitor) return join(`follow ${profile.displayName}`);
        onToggle?.(profile.handle);
        toggle(profile.handle);
      }}
    />
  );
}

export function SearchField({
  label,
  placeholder,
  value,
  change,
  onKeyDown,
  className = '',
  maxLength,
}: {
  label: string;
  placeholder: string;
  value: string;
  change: (value: string) => void;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  className?: string;
  maxLength?: number;
}) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <div className={'ch-field ' + className}>
      <Search size={17} aria-hidden="true" />
      <input
        ref={field}
        type="search"
        aria-label={label}
        placeholder={placeholder}
        maxLength={maxLength}
        value={value}
        onChange={(e) => change(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {value && (
        <button
          type="button"
          className="ch-icon ch-clear"
          aria-label="Clear search"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            change('');
            field.current?.focus({ preventScroll: true });
          }}
        >
          <X />
        </button>
      )}
    </div>
  );
}

export function CopyLinkButton({ to, profile = false }: { to: string; profile?: boolean }) {
  const { copyLink } = useMemberActions();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const label = copied ? 'Link copied' : profile ? 'Copy profile link' : 'Copy link';
  const Icon = profile ? Link2 : Share;
  return (
    <button
      type="button"
      className={profile ? 'ch-copy ch-icon' : 'ch-copy'}
      aria-label={label}
      title={label}
      data-copied={copied}
      onClick={async () => setCopied(await copyLink(to, true))}
    >
      {copied ? <Check aria-hidden="true" /> : <Icon aria-hidden="true" />}
      <span className="sr-only" role="status">
        {copied ? label : ''}
      </span>
    </button>
  );
}

export function Thumb({ src, fallback = null }: { src?: string; fallback?: ReactNode }) {
  const [failed, fail] = useState<string>();
  if (!src || src === failed) return fallback;
  const webpSrc = getBundledWebpSrc(src);
  const img = (
    <img
      key={src}
      alt=""
      className="ch-image"
      decoding="async"
      loading="lazy"
      draggable={false}
      src={src}
      onLoad={(e) => {
        e.currentTarget.dataset.ready = 'true';
      }}
      onError={() => fail(src)}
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
}

// A sheet can open another one and then disappear (New post → Share work).
// Keep the original return path without keeping dismissed windows in memory.
type SheetOpener = ReturnType<typeof captureOpener>;
const sheetOpeners = new WeakMap<HTMLElement, SheetOpener>();

export function Sheet({
  title,
  close,
  open = true,
  busy = false,
  children,
  className = '',
  focusInput = true,
  headerAction,
  onEscape,
}: {
  title: string;
  close: () => void;
  open?: boolean;
  busy?: boolean;
  children: ReactNode;
  className?: string;
  focusInput?: boolean;
  headerAction?: ReactNode;
  /** A layer inside the sheet can take Escape for itself (call preventDefault) so only it closes. */
  onEscape?: (event: KeyboardEvent) => void;
}) {
  const opener = useRef<SheetOpener>(null);
  const previousOpener = useRef<SheetOpener>(null);
  const lazyFocusObserver = useRef<MutationObserver | null>(null);
  useEffect(() => {
    if (!open) {
      lazyFocusObserver.current?.disconnect();
      lazyFocusObserver.current = null;
    }
    return () => {
      lazyFocusObserver.current?.disconnect();
      lazyFocusObserver.current = null;
    };
  }, [open]);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="ch-dimmer" />
        <Dialog.Content
          className={'ch-dialog ' + className}
          aria-describedby={undefined}
          onEscapeKeyDown={onEscape}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            lazyFocusObserver.current?.disconnect();
            lazyFocusObserver.current = null;
            // A search result may have opened a different view or another sheet.
            // Never take focus back from its field.
            const trigger = opener.current?.element;
            const target =
              trigger?.isConnected && !trigger.closest('[data-state="closed"][role="dialog"]')
                ? opener.current
                : previousOpener.current;
            target?.restore();
          }}
          onOpenAutoFocus={(event) => {
            const dialog = event.currentTarget as HTMLElement;
            opener.current = captureOpener();
            const parent = opener.current?.element.closest<HTMLElement>('.ch-dialog');
            previousOpener.current = (parent && sheetOpeners.get(parent)) || null;
            const origin = previousOpener.current || opener.current;
            if (origin) sheetOpeners.set(dialog, origin);
            if (!focusInput) return;
            const selector =
              'input:not([type=hidden],[type=file],[type=radio],[type=checkbox],:disabled),textarea:not(:disabled)';
            const input = dialog.querySelector<HTMLElement>(selector);
            if (input) {
              event.preventDefault();
              input.focus();
              return;
            }
            // Lazy-loaded sheet bodies (e.g. CommonsComposer inside Suspense) mount after
            // Radix runs onOpenAutoFocus; hand focus to the first field as soon as it arrives.
            lazyFocusObserver.current?.disconnect();
            const observer = new MutationObserver(() => {
              const deferred = dialog.querySelector<HTMLElement>(selector);
              if (!deferred) return;
              observer.disconnect();
              if (lazyFocusObserver.current === observer) lazyFocusObserver.current = null;
              const active = document.activeElement as HTMLElement | null;
              if (!active || active === document.body || active === dialog || active.closest('.ch-dialog') === dialog) {
                deferred.focus();
              }
            });
            observer.observe(dialog, { childList: true, subtree: true });
            lazyFocusObserver.current = observer;
          }}
        >
          <header>
            <Dialog.Title>{title}</Dialog.Title>
            {headerAction}
            <Dialog.Close aria-label="Close" className="ch-icon" disabled={busy}>
              <X />
            </Dialog.Close>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

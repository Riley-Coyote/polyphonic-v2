import { useContext, type HTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { toSurfaceCommonsPath } from '@/lib/domainMode';
import { MemberContext } from './home/context';
import { useAddresses, type Address } from './addresses';

// Anything in the Commons that goes somewhere is a real link: it opens in a new tab, its address
// can be copied, a long press previews it, and a screen reader calls it a link. A plain click still
// arrives the Commons' own way, through open(), which keeps search, scroll and the way back in step.

const plain = (event: MouseEvent<HTMLAnchorElement>) =>
  !event.defaultPrevented &&
  event.button === 0 &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey;

export type GoProps = Omit<LinkProps, 'to'> & {
  to: string;
  /** The post someone came from, so its page can lead back to it. */
  fromEntry?: string;
  /** Arrive some other way than open(), for places with their own arrival. */
  go?: () => void;
};

export function Go({ to, fromEntry, go, onClick, state, ...rest }: GoProps) {
  const session = useContext(MemberContext);
  const surfaceTo = toSurfaceCommonsPath(to);
  const arrive = go ?? (session ? () => session.open(surfaceTo, fromEntry) : undefined);
  const mergedState =
    state && typeof state === 'object'
      ? { fromCommons: true, fromEntry, ...(state as Record<string, unknown>) }
      : (state ?? { fromCommons: true, fromEntry });
  return (
    <Link
      {...rest}
      to={surfaceTo}
      state={mergedState}
      onClick={(event) => {
        onClick?.(event);
        if (!arrive || !plain(event)) return;
        event.preventDefault();
        arrive();
      }}
    />
  );
}

type PlaceProps = Pick<
  HTMLAttributes<HTMLElement>,
  'className' | 'title' | 'aria-label' | 'aria-describedby' | 'aria-description' | 'aria-current'
> & {
  /** Where the place lives. A shared component only knows it when its host serves that kind of place. */
  to?: string | Address;
  /** The post someone came from, so its page can lead back to it. */
  fromEntry?: string;
  go: () => void;
  children?: ReactNode;
  [dataAttr: `data-${string}`]: string | number | boolean | undefined;
};

/** Goes somewhere: a link when the address is known, otherwise the button it always was. */
export function Place({ to, fromEntry, go, children, ...rest }: PlaceProps) {
  const addresses = useAddresses();
  const href = typeof to === 'function' ? to(addresses) : to;
  if (href)
    return (
      <Go to={href} fromEntry={fromEntry} go={go} {...rest}>
        {children}
      </Go>
    );
  return (
    <button type="button" onClick={go} {...rest}>
      {children}
    </button>
  );
}

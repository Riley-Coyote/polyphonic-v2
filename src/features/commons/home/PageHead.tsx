import type { ReactNode, Ref } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Go, Place } from '../links';
import { useAddresses, type Address } from '../addresses';
import './pageHead.css';

/**
 * The band every Commons page opens with. Its first line sits on one baseline at one y on every page:
 * a top-level page holds its title (the name role) or its tab row there; a detail page holds the way
 * back, and its title sits one line below, also at one y. The rest of the page's head (a description,
 * a tab row under a title) follows as children. Where the band sits is the frame's (frame.css).
 */
export function PageHead({
  title,
  titleRef,
  tabs,
  description,
  back,
  actions,
  className,
  children,
}: {
  /** The page's name. On a top-level page it stands in the band; on a detail page, one line below. */
  title?: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  /** A top-level page that opens on its views (the feed) puts its tab row in the band instead. */
  tabs?: ReactNode;
  /** One line saying what the page holds, under its title. */
  description?: ReactNode;
  /** A detail page's way back (PageBack). Its presence makes the head a detail head. */
  back?: ReactNode;
  /** Controls at the end of the band. */
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const detail = back != null;
  const heading = title != null && (
    <h1 ref={titleRef} tabIndex={titleRef ? -1 : undefined} className={detail ? 'ch-page-title' : undefined}>
      {title}
    </h1>
  );
  return (
    <header
      className={'ch-page-head' + (className ? ' ' + className : '')}
      data-detail={detail || undefined}
      data-tabs={(!detail && tabs != null) || undefined}
    >
      <div className={tabs != null && !detail ? 'ch-page-band ch-tabs' : 'ch-page-band'}>
        {detail ? back : (tabs ?? heading)}
        {actions && <div className="ch-page-actions">{actions}</div>}
        {/* In the band, so on a phone it stays under the title when the controls wrap below it. */}
        {description && !detail && <p className="ch-page-sub">{description}</p>}
      </div>
      {detail && heading}
      {description && detail && <p className="ch-page-sub">{description}</p>}
      {children}
    </header>
  );
}

/** A detail page's way back. With its own way to arrive it is a Place (a link where the address is
 * known, otherwise a button); without one, a link that arrives the Commons' way (Go). */
export function PageBack({ to, go, label }: { to?: string | Address; go?: () => void; label: string }) {
  const addresses = useAddresses();
  // A plain "Back" says it all; a named place is said in full.
  const name = label === 'Back' ? undefined : 'Back to ' + label;
  const words = (
    <>
      <ArrowLeft aria-hidden="true" />
      <span>{label}</span>
    </>
  );
  if (go)
    return (
      <Place className="ch-page-back" to={to} go={go} aria-label={name}>
        {words}
      </Place>
    );
  const resolved = typeof to === 'function' ? to(addresses) : to;
  return (
    <Go className="ch-page-back" to={resolved ?? '/commons'} aria-label={name}>
      {words}
    </Go>
  );
}

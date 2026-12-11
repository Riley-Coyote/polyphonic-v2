import { Children, useEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';

/** How long a folding group stays on screen while it folds away (shell-motion.css). */
const FOLD_EXIT_MS = 220;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

interface RailFoldProps extends HTMLAttributes<HTMLDivElement> {
  open: boolean;
  /** One child per 28 px row; the fold travels exactly their height. */
  children: ReactNode;
}

/**
 * A sidebar group's rows: a project's threads, an agent's sessions. When the
 * group is opened it unfolds like a curtain, revealed from the top while the
 * rows below move down in step; when it's closed it folds back up the same
 * way (shell-motion.css, `data-fold`). Only a real open or close moves: rows
 * that arrive with the data, or a group already open on load, just appear.
 */
export function RailFold({ open, children, style, ...rest }: RailFoldProps) {
  const rows = Children.toArray(children).length;
  const lastChildren = useRef<ReactNode>(children);
  if (open) lastChildren.current = children;

  // Decided during render, so the frame in which `open` changes already shows
  // the fold moving; an effect would let one wrong frame paint first.
  const [prev, setPrev] = useState({ open, rows });
  const [closing, setClosing] = useState(false);
  const [unfolds, setUnfolds] = useState(false);
  if (open !== prev.open || rows !== prev.rows) {
    setPrev({ open, rows });
    if (open !== prev.open) {
      // A click moves the fold; rows arriving or leaving with the data don't.
      const toggled = prev.rows > 0 && rows > 0 && !prefersReducedMotion();
      setClosing(!open && toggled);
      setUnfolds(open && toggled);
    }
  }
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => setClosing(false), FOLD_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [closing]);

  if (!open && !closing) return null;
  const shown = open ? children : lastChildren.current;
  return (
    <div
      {...rest}
      data-fold={open ? (unfolds ? 'opening' : 'open') : 'closing'}
      aria-hidden={open ? rest['aria-hidden'] : true}
      style={{ ...style, '--fold-rows': Children.toArray(shown).length } as CSSProperties}
    >
      {shown}
    </div>
  );
}

export default RailFold;

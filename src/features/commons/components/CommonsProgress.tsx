import type { ReactNode } from 'react';
import './progress.css';

/** Reserve the final line while we wait. Fast responses never flash an indicator. */
export function CommonsProgress({ children, label }: { children?: ReactNode; label?: string }) {
  return (
    <span className="ch-progress" role="status">
      <span aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
      </span>
      {children ?? <span className="sr-only">{label ?? 'Loading'}</span>}
    </span>
  );
}

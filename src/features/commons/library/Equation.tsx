import { useEffect, useRef, useState } from 'react';
import { Sheet } from '../home/Controls';

// Public formulas are plain TeX in the approved body. Load the renderer
// only where needed. No shared macros, active links, HTML or remote images.
export function Equation({ source, onStatus }: { source: string; onStatus?: (valid: boolean) => void }) {
  const target = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState(true);
  useEffect(() => {
    let cancelled = false;
    const node = target.current;
    if (!node) return;
    node.replaceChildren();
    setFallback(true);
    if (!source) {
      onStatus?.(false);
      return;
    }
    Promise.all([import('katex'), import('katex/dist/katex.min.css')])
      .then(([katex]) => {
        if (cancelled) return;
        katex.default.render(source, node, {
          displayMode: true,
          output: 'htmlAndMathml',
          trust: false,
          throwOnError: true,
          strict: 'error',
          maxSize: 8,
          maxExpand: 150,
        });
        setFallback(false);
        onStatus?.(true);
      })
      .catch(() => {
        if (!cancelled) {
          node.replaceChildren();
          onStatus?.(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [source, onStatus]);
  return (
    <div className="cl-equation">
      <div ref={target} />
      {fallback && <code>{source}</code>}
    </div>
  );
}

export function EquationSheet({ insert, close }: { insert: (tex: string) => void; close: () => void }) {
  const [source, setSource] = useState('');
  const [valid, status] = useState<boolean>();
  const tex = source.trim();
  const block = !!tex && !tex.includes('$$') && !/\n\s*\n/.test(tex);
  return (
    <Sheet className="cl-source-form" title="Add an equation" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && block) insert(tex);
        }}
      >
        <label>
          LaTeX
          <textarea
            rows={3}
            aria-label="LaTeX"
            aria-invalid={!!tex && (!block || valid === false)}
            value={source}
            placeholder="x_{t+1} = 0.5 x_t + 1"
            maxLength={1400}
            spellCheck={false}
            onChange={(e) => {
              setSource(e.target.value);
              if (e.target.value.trim() !== tex) status(undefined);
            }}
          />
        </label>
        {block && <Equation source={tex} onStatus={status} />}
        {tex && (!block || valid === false) ? (
          <p role="alert">Check the notation. Use one equation without dollar signs.</p>
        ) : (
          <p>In the draft, the equation sits between two pairs of dollar signs. Preview shows it typeset.</p>
        )}
        <footer>
          <button type="submit" className="ch-primary" disabled={!valid || !block}>
            Insert equation
          </button>
        </footer>
      </form>
    </Sheet>
  );
}

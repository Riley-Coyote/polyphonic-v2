import React, { useEffect, useId, useState } from 'react';
import { useThemeStore } from '@/stores/themeStore';
import '@/styles/shell-messaging-wave2.css';

export default function InlineMermaid({ source }: { source: string }) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [showCode, setShowCode] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    const trimmed = source.trim();
    if (!trimmed) {
      setFailed(true);
      return undefined;
    }

    void (async () => {
      try {
        const mermaid = (await import('mermaid')).default;
        mermaid.initialize({
          startOnLoad: false,
          theme: resolvedDark ? 'dark' : 'neutral',
          securityLevel: 'strict',
          suppressErrorRendering: true,
          fontFamily: 'Inter, system-ui, sans-serif',
        });
        const renderId = `poly-mmd-${reactId}-${Date.now().toString(36)}`;
        const result = await mermaid.render(renderId, trimmed);
        if (!cancelled && result?.svg) {
          setSvg(result.svg);
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [reactId, source, resolvedDark]);

  return (
    <div className="poly-inline-mermaid">
      <div className="poly-inline-mermaid__head">
        <span>Diagram</span>
        {!failed && svg ? (
          <button
            type="button"
            className="poly-inline-mermaid__toggle"
            onClick={() => setShowCode((v) => !v)}
          >
            {showCode ? 'Diagram' : 'Code'}
          </button>
        ) : null}
      </div>
      {failed || showCode || !svg ? (
        <pre className="poly-inline-mermaid__code">
          <code>{source}</code>
        </pre>
      ) : (
        <div
          className="poly-inline-mermaid__canvas"
          role="img"
          aria-label="Diagram"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      )}
    </div>
  );
}

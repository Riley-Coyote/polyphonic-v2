import React, { useEffect, useState } from 'react';
import '@/styles/shell-messaging-wave2.css';

type KatexModule = {
  renderToString: (
    tex: string,
    options?: {
      displayMode?: boolean;
      throwOnError?: boolean;
      strict?: string;
      trust?: boolean;
      maxSize?: number;
      maxExpand?: number;
    },
  ) => string;
};

const MAX_INLINE_MATH_LENGTH = 2000;
const KATEX_SAFE_OPTIONS = {
  throwOnError: false,
  strict: 'ignore',
  trust: false,
  maxSize: 10,
  maxExpand: 150,
} as const;

let katexLoader: Promise<KatexModule> | null = null;
let cachedKatex: KatexModule | null = null;

function loadKatex(): Promise<KatexModule> {
  if (cachedKatex) return Promise.resolve(cachedKatex);
  if (!katexLoader) {
    katexLoader = Promise.all([
      import('katex'),
      import('katex/dist/katex.min.css'),
    ]).then(([mod]) => {
      const api = (mod.default ?? mod) as unknown as KatexModule;
      cachedKatex = api;
      return api;
    }).catch((err) => {
      katexLoader = null;
      throw err;
    });
  }
  return katexLoader;
}

export default function InlineMath({
  source,
  display = false,
}: {
  source: string;
  display?: boolean;
}) {
  const withinLimit = source.length <= MAX_INLINE_MATH_LENGTH;
  const [html, setHtml] = useState<string | null>(() => {
    if (!withinLimit || !cachedKatex) return null;
    try {
      return cachedKatex.renderToString(source, {
        displayMode: display,
        ...KATEX_SAFE_OPTIONS,
      });
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (!withinLimit) {
      setHtml(null);
      return undefined;
    }
    let cancelled = false;
    void loadKatex()
      .then((api) => {
        if (cancelled) return;
        const rendered = api.renderToString(source, {
          displayMode: display,
          ...KATEX_SAFE_OPTIONS,
        });
        setHtml(rendered);
      })
      .catch(() => {
        // Keep clean plain-text fallback on failure.
      });
    return () => {
      cancelled = true;
    };
  }, [display, source, withinLimit]);

  if (!html) {
    return display ? (
      <div className="poly-math-block">
        <code>{source}</code>
      </div>
    ) : (
      <span className="poly-math-inline">
        <code>{source}</code>
      </span>
    );
  }

  return display ? (
    <div
      className="poly-math-block"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  ) : (
    <span
      className="poly-math-inline"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

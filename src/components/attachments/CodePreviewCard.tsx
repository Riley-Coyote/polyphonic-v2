import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { highlight } from '@/components/rich/syntaxHighlight';

interface Props {
  code: string;
  lang?: string;
  label?: string;
}

export default function CodePreviewCard({ code, lang = '', label }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const html = useMemo(() => highlight(code, lang), [code, lang]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopied(false);
      }, 1400);
    } catch {
      /* ignore clipboard error */
    }
  };

  return (
    <div className="code-prev" data-expanded={expanded ? 'true' : undefined}>
      <div
        className="code-prev-header"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
      >
        <span>{label || lang || 'code'}</span>
        <button
          type="button"
          className={`code-icon-btn code-copy${copied ? ' is-copied' : ''}`}
          onClick={() => void handleCopy()}
          aria-label={copied ? 'Copied code' : 'Copy code'}
          title={copied ? 'Copied' : 'Copy'}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            background: 'transparent',
            border: 'none',
            color: 'inherit',
            cursor: 'pointer',
            padding: '2px 4px',
            borderRadius: 6,
          }}
        >
          {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <div className="code-prev-lines">
        <pre>
          <code dangerouslySetInnerHTML={{ __html: html }} />
        </pre>
      </div>
      <button
        type="button"
        className="code-prev-expand"
        onClick={() => setExpanded((v) => !v)}
      >
        {expanded ? 'Collapse' : 'Expand'}
      </button>
    </div>
  );
}

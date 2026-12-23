import React from 'react';

interface Props {
  name: string;
  size?: number;
  mime?: string;
  url?: string;
}

function formatSize(bytes?: number): string {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

function sanitizeHttpUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export default function MessageAttachment({ name, size, mime, url }: Props) {
  const meta = [mime, size ? formatSize(size) : null].filter(Boolean).join(' · ');
  const safeHref = sanitizeHttpUrl(url);
  const body = (
    <>
      <span className="msg-att-icon" aria-hidden="true">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 2h6l3 3v9H4V2z" />
          <path d="M10 2v3h3" />
        </svg>
      </span>
      <span className="msg-att-info">
        <span className="msg-att-name">{name}</span>
        {meta && <span className="msg-att-meta">{meta}</span>}
      </span>
    </>
  );

  if (safeHref) {
    return <a className="msg-att" href={safeHref} target="_blank" rel="noopener noreferrer">{body}</a>;
  }
  return <span className="msg-att">{body}</span>;
}

import React, { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import '@/styles/shell-messaging-wave2.css';

export function ConversationFindBar({
  open,
  query,
  matchCount,
  activeIndex,
  placeholder = 'Find in conversation…',
  onQueryChange,
  onPrev,
  onNext,
  onClose,
}: {
  open: boolean;
  query: string;
  matchCount: number;
  activeIndex: number;
  placeholder?: string;
  onQueryChange: (next: string) => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  if (!open) return null;

  const trimmed = query.trim();
  const countLabel = !trimmed
    ? ''
    : matchCount === 0
      ? 'No matches'
      : `${activeIndex + 1} of ${matchCount}`;

  return (
    <div className="poly-find-bar" role="search" aria-label="Find in conversation">
      <Search size={13} strokeWidth={1.8} className="poly-find-bar__icon" aria-hidden="true" />
      <input
        ref={inputRef}
        type="text"
        className="poly-find-bar__input"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        placeholder={placeholder}
        aria-label="Search messages in this conversation"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (e.shiftKey) onPrev();
            else onNext();
          }
        }}
      />
      {countLabel ? (
        <span className="poly-find-bar__count" aria-live="polite">
          {countLabel}
        </span>
      ) : null}
      <button
        type="button"
        className="poly-find-bar__btn"
        onClick={onPrev}
        disabled={matchCount === 0}
        aria-label="Previous match"
        title="Previous match (Shift+Enter)"
      >
        <ChevronUp size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="poly-find-bar__btn"
        onClick={onNext}
        disabled={matchCount === 0}
        aria-label="Next match"
        title="Next match (Enter)"
      >
        <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="poly-find-bar__btn"
        onClick={onClose}
        aria-label="Close find"
        title="Close (Esc)"
      >
        <X size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  );
}

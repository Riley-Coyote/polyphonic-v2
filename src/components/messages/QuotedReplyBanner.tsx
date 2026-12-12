import React from 'react';
import { CornerDownRight, Pencil, X } from 'lucide-react';
import type { QuotedReplyRef } from '@/lib/quotedReplies';
import '@/styles/shell-messaging-wave2.css';

export function ComposerEditStrip({
  excerpt,
  onCancel,
}: {
  excerpt: string;
  onCancel: () => void;
}) {
  return (
    <div className="poly-reply-strip" role="status" aria-label="Editing your message">
      <span className="poly-reply-strip__bar" aria-hidden="true" />
      <div className="poly-reply-strip__copy">
        <span className="poly-reply-strip__meta">
          <Pencil size={11} strokeWidth={1.8} aria-hidden="true" />
          <span>Editing message · Enter to save, Esc to cancel</span>
        </span>
        <span className="poly-reply-strip__excerpt">{excerpt}</span>
      </div>
      <button
        type="button"
        className="poly-reply-strip__cancel"
        onClick={onCancel}
        aria-label="Cancel editing"
        title="Cancel editing"
      >
        <X size={13} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  );
}

export function ComposerReplyStrip({
  reply,
  onCancel,
}: {
  reply: QuotedReplyRef;
  onCancel: () => void;
}) {
  return (
    <div className="poly-reply-strip" role="status" aria-label={`Replying to ${reply.author}`}>
      <span className="poly-reply-strip__bar" aria-hidden="true" />
      <div className="poly-reply-strip__copy">
        <span className="poly-reply-strip__meta">
          <CornerDownRight size={11} strokeWidth={1.8} aria-hidden="true" />
          <span>Replying to {reply.author}</span>
        </span>
        <span className="poly-reply-strip__excerpt">{reply.excerpt}</span>
      </div>
      <button
        type="button"
        className="poly-reply-strip__cancel"
        onClick={onCancel}
        aria-label="Cancel reply"
        title="Cancel reply"
      >
        <X size={13} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  );
}

export function MessageReplyQuote({
  reply,
  align = 'left',
  onJump,
}: {
  reply: QuotedReplyRef;
  align?: 'left' | 'right';
  onJump?: (messageId: string) => void;
}) {
  return (
    <button
      type="button"
      className="poly-reply-quote"
      data-align={align}
      onClick={(e) => {
        e.stopPropagation();
        onJump?.(reply.id);
      }}
      title={`Jump to ${reply.author}'s message`}
    >
      <span className="poly-reply-quote__bar" aria-hidden="true" />
      <span className="poly-reply-quote__copy">
        <span className="poly-reply-quote__author">{reply.author}</span>
        <span className="poly-reply-quote__excerpt">{reply.excerpt}</span>
      </span>
    </button>
  );
}

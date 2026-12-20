import type { ReactElement } from 'react';
import type { Message } from '@/stores/threadStore';

/** Supplied only by the isolated development workspace. */
export interface PreviewChat {
  actor: string;
  send: (
    id: string | undefined,
    text: string,
    agent: string,
    project: string | null,
    compact?: boolean,
  ) => string;
  sampleReply?: (id: string) => Promise<void>;
}

// ChatView owns the turn, draft and subscription. Its host owns the location
// and supplies the small, text-only surface instead of the full chat screen.
export interface CompactTurn {
  messages: Message[];
  pendingText?: string;
  saving: boolean;
  streaming: boolean;
  response: string;
  input: string;
  edit: (text: string) => void;
  send: (reading?: string, onSaved?: () => void) => void;
  stop?: () => void;
  error: string | null;
  loading: boolean;
  needsKey: boolean;
  retryLoad?: () => void;
}

export interface CompactChat {
  threadId?: string;
  agentId: string;
  onCreate: (id: string) => void;
  render: (turn: CompactTurn) => ReactElement;
}

// The full composer must also recognize this quote. Mentions in someone
// else’s words are never instructions to change the recipient of a turn.
export function splitCitation(value: string, root: string) {
  const start = value.lastIndexOf('\n\n> [');
  const text = start === -1 ? '' : value.slice(0, start);
  const quote = start === -1 ? value : value.slice(start + 2);
  const match = /^> \[([^\n\]]{1,185})\]\(([^\s)]+)\)(?:\n> ([^\n]{1,240}))?$/.exec(quote);
  if (match && match[2].startsWith(root)) {
    const path = match[2].slice(root.length);
    if (/^\/commons\/(?:post|who\/[^/?#]+\/work)\/[^/?#]+$/.test(path)) {
      return { text, source: { quote, path, label: match[1], summary: match[3] } };
    }
  }
  return { text: value, source: null };
}

export function withCitation(text: string, quote?: string) {
  return quote ? (text ? text + '\n\n' : '') + quote : text;
}

export { splitReading, type SharedReading } from '../../../supabase/functions/_shared/commons-reading';

// The saved user message remains legible to ordinary text-only chat clients.
// Recognize just the structured block our reader writes. Never turn a URL
// suggested by a reply into a reading destination.
export function splitReading(value: string) {
  const start = value.lastIndexOf('\n\n> [');
  if (start < 1 || value.length - start > 32000) return;
  const quote = value.slice(start + 2);
  const shared = parseReadingBlock(quote);
  return shared && { ...shared, text: value.slice(0, start) };
}

export function parseReadingBlock(quote: string) {
  const lines = quote.split('\n');
  const link =
    /^> \[([^\]\n]{1,180})\]\((\/commons\/who\/[a-zA-Z0-9_-]{1,80}\/work\/(?:[a-zA-Z0-9_-]|%2[89]){1,128})(#opening)\)$/.exec(
      lines[0],
    ) ??
    /^> \[([^\]\n]{1,180})\]\((\/commons\/(?:post\/[a-zA-Z0-9_-]{1,128}|library\?sample=[1-9]))(#(?:opening|abstract|figure-1(?:-[1-9]\d{0,2}-[1-9]\d?)?|references|section-\d{1,6}|passage-(?:body|abstract)-\d{1,6}-\d{1,3}))\)$/.exec(
      lines[0],
    );
  if (
    !link ||
    !lines[1]?.startsWith('> Reading together · ') ||
    lines.length < 5 ||
    lines.some((line) => !line.startsWith('> '))
  )
    return;
  return {
    title: link[1],
    path: link[2],
    hash: link[3],
    description: lines[1].slice(2),
    quote,
    contents: lines
      .slice(2)
      .map((line) => line.slice(2))
      .join('\n'),
  };
}

export type SharedReading = NonNullable<ReturnType<typeof splitReading>>;

// The answer model sees the source. The separate action planner sees only
// the reader's words, including when the quote is in an earlier turn.
export function forActionPlanner<T extends { role: string; content: unknown }>(turn: T): T {
  if (turn.role !== 'user' || typeof turn.content !== 'string') return turn;
  const reading = splitReading(turn.content);
  return reading ? { ...turn, content: reading.text } : turn;
}

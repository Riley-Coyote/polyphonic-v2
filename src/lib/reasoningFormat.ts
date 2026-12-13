export interface ParsedReasoning {
  /** True only when there is real reasoning prose or meaningful tool/activity steps. */
  hasContent: boolean;
  /** Cleaned tool / runtime activity lines (startup boilerplate stripped). */
  steps: string[];
  /** Cleaned reasoning prose paragraphs. */
  prose: string;
  /** Quiet human-readable collapsed label ("Thought", "Activity", etc.). */
  defaultLabel: string;
}

const BOILERPLATE_LINE_RE = /^(?:preparing\s+.+\.|agent\s+(?:started|starting|updated)\.?)$/i;
const ACTIVITY_HEADER_RE = /^—\s*Agent activity\s*—$/i;

function normalizeLine(line: string): string {
  return line.replace(/\r/g, '').trim();
}

/**
 * Parses persisted or live `thinking_content` into clean activity steps and
 * reasoning prose, stripping empty startup boilerplate ("— Agent activity —\nPreparing Luca.")
 * so turns with no real reasoning or tool calls never render hollow thought boxes.
 */
export function parseReasoningContent(raw: string | null | undefined): ParsedReasoning {
  if (!raw || typeof raw !== 'string') {
    return { hasContent: false, steps: [], prose: '', defaultLabel: 'Thought' };
  }

  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return { hasContent: false, steps: [], prose: '', defaultLabel: 'Thought' };
  }

  const blocks = normalized.split(/\n{2,}/);
  const steps: string[] = [];
  const proseBlocks: string[] = [];

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;

    const lines = trimmed.split('\n').map(normalizeLine).filter(Boolean);
    if (lines.length === 0) continue;

    if (ACTIVITY_HEADER_RE.test(lines[0])) {
      for (const stepLine of lines.slice(1)) {
        if (!BOILERPLATE_LINE_RE.test(stepLine)) {
          steps.push(stepLine);
        }
      }
      continue;
    }

    // Filter single-line startup boilerplate that arrived during live streaming
    const meaningfulLines = lines.filter((line) => !BOILERPLATE_LINE_RE.test(line));
    if (meaningfulLines.length === 0) continue;

    proseBlocks.push(block.trim());
  }

  const prose = proseBlocks.join('\n\n').trim();
  const hasContent = prose.length > 0 || steps.length > 0;

  let defaultLabel = 'Thought';
  if (!prose && steps.length > 0) {
    defaultLabel = steps.length === 1 ? '1 step' : `${steps.length} steps`;
  }

  return { hasContent, steps, prose, defaultLabel };
}

/**
 * Extracts a short tail snippet for the live streaming marginal preview.
 */
export function extractReasoningPeek(raw: string | null | undefined, maxChars = 190): string {
  const parsed = parseReasoningContent(raw);
  const source = parsed.prose || parsed.steps[parsed.steps.length - 1] || '';
  if (!source) return '';
  const flat = source.replace(/\s+/g, ' ').trim();
  if (flat.length <= maxChars) return flat;
  const tail = flat.slice(-maxChars);
  const wordBreak = tail.indexOf(' ');
  const clean = wordBreak > 0 && wordBreak < 24 ? tail.slice(wordBreak + 1) : tail;
  return `…${clean}`;
}

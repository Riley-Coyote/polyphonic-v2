/**
 * Lightweight remark plugin that turns `$$...$$` display math and strict
 * `$...$` inline math into synthetic code/inlineCode nodes rendered by
 * `<InlineMath>` via lazy-loaded KaTeX.
 *
 * Strictly ignores currency (`$100`, `$4.99`, `$5–$10`), shell variables
 * (`$HOME`), and whitespace-padded dollar signs so everyday prose never
 * turns into math accidentally.
 */

interface MdastNode {
  type: string;
  value?: string;
  lang?: string;
  data?: { hProperties?: Record<string, unknown> };
  children?: MdastNode[];
}

// Strict inline math: non-space inside delimiters, never starts with a currency
// pattern like "$100 and $200" (requires at least one math signal or single
// identifier/operator and no digit immediately after closing `$`).
const MATH_TOKEN_RE =
  /(?<!\\)\$\$([\s\S]+?)(?<!\\)\$\$|(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)(?<!\\)\$(?!\d)/g;

export function looksLikeInlineMath(body: string): boolean {
  const trimmed = body.trim();
  if (!trimmed) return false;
  // Pure numbers or money fragments ("100", "4.50", "50 to 100") are currency.
  if (/^\d+(?:[.,]\d+)?(?:\s*(?:to|–|-|or|and)\s*\d+(?:[.,]\d+)?)?$/i.test(trimmed)) {
    return false;
  }
  // Common prose spans between two dollar amounts ("50 and 100" or "5 per month")
  if (/^\d[\d.,]*\s+[a-z]/i.test(trimmed)) {
    return false;
  }
  // Must contain a LaTeX command, operator, superscript/subscript, or short math variable.
  return /[\\^_=+\-*/<>|{}()]/.test(trimmed) || /^[a-zA-Z]$/.test(trimmed);
}

function splitTextIntoMathNodes(value: string): MdastNode[] | null {
  if (!value.includes('$')) return null;
  MATH_TOKEN_RE.lastIndex = 0;
  const out: MdastNode[] = [];
  let lastIndex = 0;
  let matched = false;
  let match: RegExpExecArray | null;

  while ((match = MATH_TOKEN_RE.exec(value)) !== null) {
    const isDisplay = match[1] !== undefined;
    const rawBody = (isDisplay ? match[1] : match[2]) ?? '';
    const trimmed = rawBody.trim();
    if (!trimmed || (!isDisplay && !looksLikeInlineMath(trimmed))) {
      continue;
    }
    if (match.index > lastIndex) {
      out.push({ type: 'text', value: value.slice(lastIndex, match.index) });
    }
    matched = true;
    out.push({
      type: 'inlineCode',
      value: trimmed,
      data: {
        hProperties: {
          className: [isDisplay ? 'language-math-block' : 'language-math-inline'],
        },
      },
    });
    lastIndex = match.index + match[0].length;
  }

  if (!matched) return null;
  if (lastIndex < value.length) {
    out.push({ type: 'text', value: value.slice(lastIndex) });
  }
  return out;
}

function transformChildren(node: MdastNode): void {
  if (!Array.isArray(node.children)) return;
  if (node.type === 'code' || node.type === 'inlineCode') return;

  // Handle standalone display math paragraph: `$$\n...\n$$`
  const nextChildren: MdastNode[] = [];
  for (const child of node.children) {
    if (child.type === 'text' && typeof child.value === 'string') {
      const pieces = splitTextIntoMathNodes(child.value);
      if (pieces) {
        nextChildren.push(...pieces);
        continue;
      }
    } else {
      transformChildren(child);
    }
    nextChildren.push(child);
  }
  node.children = nextChildren;
}

export function remarkInlineMath() {
  return (tree: MdastNode) => {
    transformChildren(tree);
  };
}

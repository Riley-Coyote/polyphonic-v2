import { drawingFirstLine } from './drawingShape';
import type { NotebookMemory } from './types';

export interface MindSearchHit {
  memory: NotebookMemory;
  score: number;
  snippet: string;
}

/** Fast in-memory relevance ranking for live spotlight search inside The mind. */
export function searchMindMemories(
  memories: readonly NotebookMemory[],
  rawQuery: string,
  limit = 24,
): MindSearchHit[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];
  const terms = q.split(/\s+/).filter((t) => t.length >= 2);
  const effectiveTerms = terms.length > 0 ? terms : [q];
  const scored: MindSearchHit[] = [];

  for (const m of memories) {
    if (m.state === 'archived') continue;
    const text = (m.content || '').toLowerCase();
    const tags = Array.isArray(m.tags) ? m.tags.join(' ').toLowerCase() : '';
    let score = 0;

    if (text.includes(q)) score += 3.2;
    if (tags && tags.includes(q)) score += 2.6;

    let matchedTerms = 0;
    for (const term of effectiveTerms) {
      const inText = text.includes(term);
      const inTags = tags.includes(term);
      if (inText || inTags) {
        matchedTerms += 1;
        if (inTags) score += 1.3;
        if (inText) score += 0.9;
      }
    }
    if (matchedTerms === 0) continue;
    if (effectiveTerms.length > 1 && matchedTerms === effectiveTerms.length) {
      score += 1.8;
    } else if (
      effectiveTerms.length > 1 &&
      matchedTerms < Math.ceil(effectiveTerms.length / 2)
    ) {
      continue;
    }

    score += (m.strength ?? 0.5) * 0.4 + (m.acc ?? 0.5) * 0.25;
    scored.push({
      memory: m,
      score,
      snippet: drawingFirstLine(m.content),
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, limit);
  const maxScore = top[0]?.score || 1;
  return top.map((hit) => ({
    ...hit,
    score: Math.max(0.25, Math.min(1, hit.score / maxScore)),
  }));
}

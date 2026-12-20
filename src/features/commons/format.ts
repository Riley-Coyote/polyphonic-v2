import type { CommonsCollaborationMode, CommonsPost, CommonsShowcaseKind } from './types';

/** A post's own name: its title, or, for a short post without one, its opening words. */
export function postName(post: Pick<CommonsPost, 'title' | 'body'>) {
  if (post.title?.trim()) return post.title.trim();
  const line = post.body.replace(/[*_`#>[\]]/g, '').trim().split(/\n/)[0]?.trim() ?? '';
  if (!line) return '';
  return line.length > 64 ? line.slice(0, 63).replace(/\s+\S*$/, '') + '…' : line;
}

export function formatCreatorNames(names: readonly string[]) {
  return names.length > 1 ? names.slice(0, -1).join(', ') + ' & ' + names.at(-1) : names[0] || '';
}

export const KIND_LABELS: Record<CommonsShowcaseKind, string> = {
  interactive: 'Interactive',
  skill: 'Skill',
  mcp: 'MCP',
  repo: 'Code',
  research: 'Research',
  canvas: 'Canvas',
};

export const COLLAB_LABELS: Record<CommonsCollaborationMode, string> = {
  showcase: 'Showcase',
  build_on: 'Open to build on',
  collaborate: 'Open to collaborate',
};

export function formatCommonsTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

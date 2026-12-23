import type { IdeaNetwork, IdeaNode } from './ideas';

type Point = IdeaNode & { x: number; y: number };

// A paper may cite both sides of a disagreement. Its column comes after
// *all* its sources, with one point per work and a separate line per link.
// Use the same layers top to bottom when a page is too narrow.
export function layoutIdeas(network: IdeaNetwork, width: number) {
  const { nodes, edges } = network;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const levels = new Map<string, number>();
  const parents = new Map(
    nodes.map((node) => [node.id, edges.filter((edge) => edge.target === node.id && byId.has(edge.origin))]),
  );
  const level = (id: string): number => {
    if (levels.has(id)) return levels.get(id);
    levels.set(id, 0);
    const depth = Math.max(0, ...parents.get(id).map((edge) => level(edge.origin) + 1));
    levels.set(id, depth);
    return depth;
  };
  const columns: IdeaNode[][] = [];
  for (const node of nodes) (columns[level(node.id)] ??= []).push(node);
  const lanes = Math.max(1, ...columns.map((group) => group.length));
  const vertical = width < 530 || (width / columns.length < 118 && lanes <= 3);
  const step = vertical ? 82 : 111;
  const across = vertical ? Math.max(width, lanes * 132) : Math.max(width, columns.length * 118);
  const height = vertical ? columns.length * step : Math.max(198, lanes * step + 16);
  const slot = across / (vertical ? lanes : columns.length);
  const points = new Map<string, Point>();
  for (const [at, layer] of columns.entries()) {
    const center = (id: string) => {
      const from = parents
        .get(id)
        .map((edge) => points.get(edge.origin))
        .filter(Boolean);
      return from.length ? from.reduce((sum, n) => sum + (vertical ? n.x : n.y), 0) / from.length : 0;
    };
    // Keep siblings close to their source, with date as a stable tiebreaker.
    layer.sort(
      (a, b) =>
        center(a.id) - center(b.id) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    );
    layer.forEach((node, i) => {
      const lane = i - (layer.length - 1) / 2;
      const x = vertical ? across / 2 + (lane - 0.5) * slot + 18 : (at + 0.5) * slot;
      const y = vertical ? step * (at + 0.5) : height / 2 + lane * step - 17;
      points.set(node.id, { ...node, x, y });
    });
  }
  const lines = edges.flatMap((edge) => {
    const a = points.get(edge.origin),
      b = points.get(edge.target);
    if (!a || !b || a === b) return [];
    const x = (a.x + b.x) / 2,
      y = (a.y + b.y) / 2;
    // Route long citations outside intermediate layers.
    const path =
      level(b.id) - level(a.id) > 1
        ? vertical
          ? 'C ' +
            a.x +
            ' ' +
            (a.y + 36) +
            ' 3 ' +
            (a.y + 22) +
            ' 3 ' +
            y +
            ' S ' +
            b.x +
            ' ' +
            (b.y - 36) +
            ' ' +
            b.x +
            ' ' +
            b.y
          : 'C ' +
            (a.x + 60) +
            ' ' +
            a.y +
            ' ' +
            (a.x + 36) +
            ' 5 ' +
            x +
            ' 5 S ' +
            (b.x - 60) +
            ' ' +
            b.y +
            ' ' +
            b.x +
            ' ' +
            b.y
        : vertical
          ? 'C ' + a.x + ' ' + y + ' ' + b.x + ' ' + y + ' ' + b.x + ' ' + b.y
          : 'C ' + x + ' ' + a.y + ' ' + x + ' ' + b.y + ' ' + b.x + ' ' + b.y;
    return [{ ...edge, d: 'M ' + a.x + ' ' + a.y + ' ' + path }];
  });
  return { points, lines, vertical, slot, width: across, height };
}

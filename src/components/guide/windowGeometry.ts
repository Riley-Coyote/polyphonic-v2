export const resizeEdges = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
export type WindowAction = (typeof resizeEdges)[number] | 'move';
export type Box = { x: number; y: number; width: number; height: number };
export const corners = ['nw', 'ne', 'sw', 'se'] as const;
export type Corner = (typeof corners)[number];
type Size = Pick<Box, 'width' | 'height'>;
export type Placement = { corner: Corner; size?: Size };
export const minimumSize = { width: 272, height: 232 };

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));

// Keep the opposite edge stationary, even when pulling past a size limit.
export function adjustBox(start: Box, area: Box, action: WindowAction, dx: number, dy: number): Box {
  const { x, y, width, height } = start;
  const right = x + width;
  const bottom = y + height;
  const maxX = area.x + area.width;
  const maxY = area.y + area.height;
  if (action === 'move') {
    return {
      x: clamp(x + dx, area.x, maxX - width),
      y: clamp(y + dy, area.y, maxY - height),
      width,
      height,
    };
  }
  // A short landscape viewport can start smaller than the usual minimum.
  const minW = Math.min(minimumSize.width, width);
  const minH = Math.min(minimumSize.height, height);
  const left = action.includes('w') ? clamp(x + dx, area.x, right - minW) : x;
  const top = action.includes('n') ? clamp(y + dy, area.y, bottom - minH) : y;
  return {
    x: left,
    y: top,
    width: (action.includes('e') ? clamp(right + dx, x + minW, maxX) : right) - left,
    height: (action.includes('s') ? clamp(bottom + dy, y + minH, maxY) : bottom) - top,
  };
}

// A width-only drag with the phone keyboard open shouldn't save the
// temporarily reduced height. Apply the same rule to narrow viewports.
export function resizedPlacement(saved: Placement | undefined, start: Size, next: Size): Required<Placement> {
  const width = start.width === next.width ? (saved?.size?.width ?? start.width) : next.width;
  const height = start.height === next.height ? (saved?.size?.height ?? start.height) : next.height;
  return {
    corner: saved?.corner ?? 'se',
    size: { width: Math.max(width, minimumSize.width), height: Math.max(height, minimumSize.height) },
  };
}

// No movement on an axis keeps that side. This also resolves ties at the
// midpoint and preserves the chosen corner when a window fills the viewport.
export function cornerToward(from: Corner, dx: number, dy: number): Corner {
  const left = dx === 0 ? from.endsWith('w') : dx < 0;
  const top = dy === 0 ? from.startsWith('n') : dy < 0;
  return top ? (left ? 'nw' : 'ne') : left ? 'sw' : 'se';
}

// Compare the window's center, not the pointer. The header is near the top
// even when the user is holding a tall window in the bottom corner.
export function nearestCorner(box: Box, area: Box, from: Corner): Corner {
  const dx = box.x - area.x - (area.width - box.width) / 2;
  const dy = box.y - area.y - (area.height - box.height) / 2;
  return cornerToward(from, Math.abs(dx) < 0.5 ? 0 : dx, Math.abs(dy) < 0.5 ? 0 : dy);
}

// Only clamp the displayed size. Restore the preferred size when the
// keyboard closes or the viewport grows again.
export function fitBox(corner: Corner, size: Size, area: Box): Box {
  const width = Math.min(size.width, area.width);
  const height = Math.min(size.height, area.height);
  return {
    x: corner.endsWith('w') ? area.x : area.x + area.width - width,
    y: corner.startsWith('n') ? area.y : area.y + area.height - height,
    width,
    height,
  };
}

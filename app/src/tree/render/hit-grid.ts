/**
 * Uniform grid over node positions for hit testing, instead of one event target per sprite.
 */
export interface HitItem {
  readonly x: number;
  readonly y: number;
  /** Radius of the drawn node in tree units. */
  readonly radius: number;
}

export interface HitGrid {
  readonly cell: number;
  readonly minX: number;
  readonly minY: number;
  readonly cols: number;
  readonly rows: number;
  /** Items of cell c are `items[start[c] .. start[c + 1])`. */
  readonly start: Uint32Array;
  readonly items: Uint32Array;
  readonly source: readonly (HitItem | null)[];
  /** Largest item radius. */
  readonly maxRadius: number;
}

/** `null` entries are not hittable (for example nodes that are not drawn). */
export function createHitGrid(source: readonly (HitItem | null)[], cell = 256): HitGrid {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxRadius = 0;
  for (const it of source) {
    if (!it) continue;
    maxRadius = Math.max(maxRadius, it.radius);
    minX = Math.min(minX, it.x);
    minY = Math.min(minY, it.y);
    maxX = Math.max(maxX, it.x);
    maxY = Math.max(maxY, it.y);
  }
  if (minX > maxX) {
    minX = minY = maxX = maxY = 0;
  }
  const cols = Math.floor((maxX - minX) / cell) + 1;
  const rows = Math.floor((maxY - minY) / cell) + 1;
  const cellOf = (it: HitItem) => Math.floor((it.y - minY) / cell) * cols + Math.floor((it.x - minX) / cell);
  const count = new Uint32Array(cols * rows + 1);
  for (const it of source) if (it) count[cellOf(it) + 1] = (count[cellOf(it) + 1] ?? 0) + 1;
  for (let c = 0; c < cols * rows; c++) count[c + 1] = (count[c + 1] ?? 0) + (count[c] ?? 0);
  const fill = count.slice(0, cols * rows);
  const items = new Uint32Array(count[cols * rows] ?? 0);
  source.forEach((it, i) => {
    if (!it) return;
    const c = cellOf(it);
    items[fill[c] as number] = i;
    fill[c] = (fill[c] as number) + 1;
  });
  return { cell, minX, minY, cols, rows, start: count, items, source, maxRadius };
}

/**
 * The item closest to (x, y) whose hit radius covers the point, or -1. The hit radius is the
 * drawn radius, but at least `minRadius` (tree units), so small nodes stay easy to hit.
 */
export function hitTest(grid: HitGrid, x: number, y: number, minRadius: number): number {
  const maxR = Math.max(minRadius, grid.maxRadius);
  const c0 = Math.max(0, Math.floor((x - maxR - grid.minX) / grid.cell));
  const c1 = Math.min(grid.cols - 1, Math.floor((x + maxR - grid.minX) / grid.cell));
  const r0 = Math.max(0, Math.floor((y - maxR - grid.minY) / grid.cell));
  const r1 = Math.min(grid.rows - 1, Math.floor((y + maxR - grid.minY) / grid.cell));
  let best = -1;
  let bestD = Number.POSITIVE_INFINITY;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const cell = r * grid.cols + c;
      const end = grid.start[cell + 1] as number;
      for (let k = grid.start[cell] as number; k < end; k++) {
        const i = grid.items[k] as number;
        const it = grid.source[i];
        if (!it) continue;
        const d = Math.hypot(it.x - x, it.y - y);
        // Normalised by the reach so that a large node does not swallow a nearby small one.
        const reach = Math.max(it.radius, minRadius);
        if (d <= reach && d / reach < bestD) {
          bestD = d / reach;
          best = i;
        }
      }
    }
  }
  return best;
}

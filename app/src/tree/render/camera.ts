/**
 * Camera maths, free of PixiJS. A camera maps tree coordinates to CSS pixels:
 * `screen = world * scale + offset`.
 */
export interface Camera {
  readonly x: number;
  readonly y: number;
  /** CSS pixels per tree unit. */
  readonly scale: number;
}

export interface Viewport {
  readonly width: number;
  readonly height: number;
}

export interface Rect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Closest and farthest zoom. The whole real tree is about 44,000 units wide. */
export const MIN_SCALE = 0.008;
export const MAX_SCALE = 1.5;
/** Zoom used when the camera jumps to a node. */
export const FOCUS_SCALE = 0.22;

export const clampScale = (scale: number): number => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

export function worldToScreen(cam: Camera, wx: number, wy: number): { x: number; y: number } {
  return { x: wx * cam.scale + cam.x, y: wy * cam.scale + cam.y };
}

export function screenToWorld(cam: Camera, sx: number, sy: number): { x: number; y: number } {
  return { x: (sx - cam.x) / cam.scale, y: (sy - cam.y) / cam.scale };
}

/** Puts world point (wx, wy) in the middle of the viewport. */
export function centerOn(view: Viewport, wx: number, wy: number, scale: number): Camera {
  const s = clampScale(scale);
  return { x: view.width / 2 - wx * s, y: view.height / 2 - wy * s, scale: s };
}

/** Shows all of `bounds` with `padding` CSS pixels on each side. */
export function fitBounds(view: Viewport, bounds: Rect, padding = 16): Camera {
  const w = Math.max(1, bounds.maxX - bounds.minX);
  const h = Math.max(1, bounds.maxY - bounds.minY);
  const availW = Math.max(1, view.width - 2 * padding);
  const availH = Math.max(1, view.height - 2 * padding);
  const scale = Math.min(availW / w, availH / h);
  return centerOn(view, (bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2, scale);
}

/**
 * Shows all of `bounds` inside the viewport without the `inset` strips (CSS pixels, covered by panels), at most at
 * `maxScale`; a box that is small is centred instead of enlarged.
 */
export function fitBoundsWithin(
  view: Viewport,
  bounds: Rect,
  maxScale: number,
  inset: { left: number; top: number; bottom: number },
  padding = 48,
): Camera {
  const free = {
    width: Math.max(1, view.width - inset.left),
    height: Math.max(1, view.height - inset.bottom),
  };
  const fitted = fitBounds(free, bounds, padding);
  const cam =
    fitted.scale > maxScale
      ? centerOn(free, (bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2, maxScale)
      : fitted;
  return { x: cam.x + inset.left, y: cam.y + inset.top, scale: cam.scale };
}

export function pan(cam: Camera, dx: number, dy: number): Camera {
  return { x: cam.x + dx, y: cam.y + dy, scale: cam.scale };
}

/** Zooms by `factor` while the world point under screen point (px, py) stays in place. */
export function zoomAt(cam: Camera, px: number, py: number, factor: number): Camera {
  const scale = clampScale(cam.scale * factor);
  const w = screenToWorld(cam, px, py);
  return { x: px - w.x * scale, y: py - w.y * scale, scale };
}

/** Wheel delta (pixels) to zoom factor. */
export const wheelFactor = (deltaY: number): number => Math.exp(-deltaY * 0.0015);

/**
 * One step of a two-finger gesture: the midpoint follows the fingers and the distance between
 * them sets the zoom.
 */
export function pinch(
  cam: Camera,
  before: { ax: number; ay: number; bx: number; by: number },
  after: { ax: number; ay: number; bx: number; by: number },
): Camera {
  const oldMx = (before.ax + before.bx) / 2;
  const oldMy = (before.ay + before.by) / 2;
  const mx = (after.ax + after.bx) / 2;
  const my = (after.ay + after.by) / 2;
  const oldDist = Math.hypot(before.ax - before.bx, before.ay - before.by);
  const dist = Math.hypot(after.ax - after.bx, after.ay - after.by);
  const moved = pan(cam, mx - oldMx, my - oldMy);
  return oldDist > 1 ? zoomAt(moved, mx, my, dist / oldDist) : moved;
}

/** The part of the world that is on screen, grown by `margin` CSS pixels. */
export function visibleWorld(cam: Camera, view: Viewport, margin = 0): Rect {
  const a = screenToWorld(cam, -margin, -margin);
  const b = screenToWorld(cam, view.width + margin, view.height + margin);
  return { minX: a.x, minY: a.y, maxX: b.x, maxY: b.y };
}

export const intersects = (a: Rect, b: Rect): boolean =>
  a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;

export const sameCamera = (a: Camera, b: Camera): boolean =>
  a.x === b.x && a.y === b.y && a.scale === b.scale;

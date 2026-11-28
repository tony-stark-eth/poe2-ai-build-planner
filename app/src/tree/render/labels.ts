/**
 * Which node names are drawn near the nodes at close zoom. Pure: the scene gives the nodes that
 * are on screen, this picks the ones that get a name. Important nodes come first, names never
 * overlap, and the number is capped so the frame time stays low.
 */
import type { Shape } from "./looks";

/** Height of the label text in CSS pixels. */
export const LABEL_FONT_PX = 13;
/** Most names on screen at once; the scene keeps this many text objects. */
export const MAX_LABELS = 70;
/** Space kept free around each label, in CSS pixels. */
const GAP = 3;

/** Lower comes first: keystones, then notables, then the rest. */
export function labelRank(shape: Shape, attribute: boolean): number {
  switch (shape) {
    case "keystone":
      return 0;
    case "notable":
    case "ascNotable":
      return 1;
    case "jewel":
    case "classStart":
    case "ascStart":
      return 2;
    default:
      return attribute ? 4 : 3;
  }
}

/** Rough width of a name in CSS pixels, good enough to keep names apart. */
export function labelWidth(name: string): number {
  return name.length * LABEL_FONT_PX * 0.56 + 4;
}

export interface LabelCandidate {
  readonly index: number;
  /** Node centre on screen, CSS pixels. */
  readonly x: number;
  readonly y: number;
  /** Drawn radius of the node on screen, so the name sits below it. */
  readonly radius: number;
  readonly rank: number;
  readonly width: number;
}

export interface LabelPlacement {
  readonly index: number;
  /** Top centre of the text. */
  readonly x: number;
  readonly y: number;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/**
 * Picks up to `max` names: by rank, and within a rank the nodes nearest to the middle of the
 * view first (so the names stay put while the view moves a little). A name that would overlap
 * one already chosen is skipped.
 */
export function chooseLabels(
  candidates: readonly LabelCandidate[],
  view: { width: number; height: number },
  max = MAX_LABELS,
): LabelPlacement[] {
  const cx = view.width / 2;
  const cy = view.height / 2;
  const order = [...candidates].sort(
    (a, b) =>
      a.rank - b.rank || Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy) || a.index - b.index,
  );
  const placed: LabelPlacement[] = [];
  const boxes: Box[] = [];
  for (const c of order) {
    if (placed.length >= max) break;
    const top = c.y + c.radius + 1;
    const box: Box = {
      left: c.x - c.width / 2 - GAP,
      top: top - GAP,
      right: c.x + c.width / 2 + GAP,
      bottom: top + LABEL_FONT_PX * 1.25 + GAP,
    };
    if (boxes.some((b) => overlaps(b, box))) continue;
    boxes.push(box);
    placed.push({ index: c.index, x: c.x, y: top });
  }
  return placed;
}

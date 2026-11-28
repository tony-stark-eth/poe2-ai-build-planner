import { RADIUS, type Shape } from "./looks";

/**
 * Level of detail by zoom (CSS pixels per tree unit). Far out only node frames are drawn;
 * icons appear from medium zoom and names (see labels.ts) at close zoom.
 */
export const ICON_MIN_SCALE = 0.07;
/** From this zoom on, names are drawn near the nodes. */
export const LABEL_MIN_SCALE = 0.45;

export interface Detail {
  readonly frames: boolean;
  readonly icons: boolean;
  readonly labels: boolean;
}

export function detailFor(scale: number): Detail {
  return { frames: true, icons: scale >= ICON_MIN_SCALE, labels: scale >= LABEL_MIN_SCALE };
}

/**
 * Smallest drawn diameter in CSS pixels per shape. Far out a normal passive shrinks to a frame
 * of one or two pixels and the tree reads as lines; the nodes that matter stay visible as dots.
 */
export const MIN_DIAMETER_PX: Readonly<Record<Shape, number>> = {
  small: 0,
  ascSmall: 0,
  notable: 8,
  ascNotable: 7,
  keystone: 10,
  jewel: 8,
  ascStart: 6,
  classStart: 14,
};
/**
 * How much a node stands out, which sets its smallest drawn diameter: `owned` for allocated and
 * previewed nodes, `marked` for search hits and targets (they have to be found in the overview).
 */
export const Emphasis = { none: 0, owned: 1, marked: 2 } as const;
export type Emphasis = (typeof Emphasis)[keyof typeof Emphasis];
export const EMPHASIS_MIN_DIAMETER_PX: Readonly<Record<Emphasis, number>> = { 0: 0, 1: 6, 2: 9 };

/**
 * Factor (at least 1) by which a node frame is enlarged so that it is drawn at least as large as
 * its minimum, at `scale` CSS pixels per tree unit. `diameter` is the natural size of the frame in
 * tree units (the nominal one of the shape unless the atlas says otherwise). Emphasised nodes get
 * the larger of the minimum of their shape and of their emphasis.
 */
export function sizeBoost(
  shape: Shape,
  emphasis: Emphasis,
  scale: number,
  diameter: number = 2 * RADIUS[shape],
): number {
  const minPx = Math.max(MIN_DIAMETER_PX[shape], EMPHASIS_MIN_DIAMETER_PX[emphasis]);
  if (minPx === 0 || diameter <= 0) return 1;
  return Math.max(1, minPx / (diameter * scale));
}

/** Below this zoom some node can be enlarged; at or above it every frame has its natural size. */
export const BOOST_MAX_SCALE: number = Math.max(
  ...(Object.keys(RADIUS) as Shape[]).map(
    (shape) =>
      Math.max(MIN_DIAMETER_PX[shape], EMPHASIS_MIN_DIAMETER_PX[Emphasis.marked]) / (2 * RADIUS[shape]),
  ),
);

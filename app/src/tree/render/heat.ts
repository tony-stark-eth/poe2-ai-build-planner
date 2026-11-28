// Colour, size and choice of the glows that show how much a node would add (the heat map). No Pixi in here.

/** Nodes with a value below this share of the largest value get no glow. */
export const HEAT_MIN_SHARE = 0.03;
/** Only the strongest nodes keep a minimum size on screen when zoomed out; the others shrink with the zoom. */
export const HEAT_TOP_COUNT = 25;
export const HEAT_TOP_MIN_PX = 16;
/** While its minimum size is in force, the glow of a strongest node is at least this opaque. */
export const HEAT_TOP_MIN_ALPHA = 0.85;
/** A glow of any other node is hidden while it is smaller than this on screen. */
export const HEAT_HIDE_BELOW_PX = 5;

// Green, because the frames and lines of the tree are gold.
const COLD = 0x1f9d55;
const HOT = 0xb4ffd0;

/** Strength of a value between 0 and 1: the square root keeps small gains visible next to a large one. */
export function heatStrength(value: number, max: number): number {
  if (!(max > 0) || !(value > 0)) return 0;
  return Math.sqrt(Math.min(1, value / max));
}

/** Colour of the glow for strength `t`, linear in RGB from green to pale mint. */
export function heatTint(t: number): number {
  const u = Math.min(1, Math.max(0, t));
  const channel = (shift: number) => {
    const a = (COLD >> shift) & 0xff;
    const b = (HOT >> shift) & 0xff;
    return Math.round(a + (b - a) * u);
  };
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

export function heatAlpha(t: number): number {
  return 0.3 + 0.6 * Math.min(1, Math.max(0, t));
}

/** Diameter of the glow in tree units, from the diameter of the node frame. */
export function heatDiameter(frame: number, t: number): number {
  return frame * (1.8 + 1.4 * Math.min(1, Math.max(0, t)));
}

export interface HeatLook {
  /** Diameter in tree units. */
  diameter: number;
  alpha: number;
  visible: boolean;
}

/**
 * How a glow looks at `scale` CSS pixels per tree unit. One of the strongest nodes (`top`) is never smaller on screen
 * than its minimum and is then at least `HEAT_TOP_MIN_ALPHA` opaque; any other glow has its natural size and is hidden
 * while it is smaller than `HEAT_HIDE_BELOW_PX` on screen.
 */
export function heatLook(frame: number, t: number, scale: number, top: boolean): HeatLook {
  const natural = heatDiameter(frame, t);
  const alpha = heatAlpha(t);
  if (top) {
    const forced = natural * scale < HEAT_TOP_MIN_PX;
    return forced
      ? { diameter: HEAT_TOP_MIN_PX / scale, alpha: Math.max(alpha, HEAT_TOP_MIN_ALPHA), visible: true }
      : { diameter: natural, alpha, visible: true };
  }
  return { diameter: natural, alpha, visible: natural * scale >= HEAT_HIDE_BELOW_PX };
}

/** Graph indices that get a glow: a value above the minimum share of `max`, and `eligible` says yes. */
export function heatNodes(values: Float32Array, max: number, eligible: (index: number) => boolean): number[] {
  const out: number[] = [];
  if (!(max > 0)) return out;
  const limit = HEAT_MIN_SHARE * max;
  for (let i = 0; i < values.length; i++) {
    const v = values[i] as number;
    if (v > limit && eligible(i)) out.push(i);
  }
  return out;
}

/** The `count` nodes with the largest values (ties: smaller index first), as a set. */
export function topHeatNodes(
  values: Float32Array,
  nodes: readonly number[],
  count: number = HEAT_TOP_COUNT,
): Set<number> {
  const sorted = [...nodes].sort((a, b) => (values[b] as number) - (values[a] as number) || a - b);
  return new Set(sorted.slice(0, count));
}

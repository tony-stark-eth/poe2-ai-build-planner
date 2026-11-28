// Colour, size and choice of the glows that show how much a node would add (the heat map). No Pixi in here.

/** Nodes with a value below this share of the largest value get no glow. */
export const HEAT_MIN_SHARE = 0.03;
/** Only the strongest nodes keep a minimum size on screen when zoomed out; the others shrink with the zoom. */
export const HEAT_TOP_COUNT = 25;
export const HEAT_TOP_MIN_PX = 14;

const COLD = 0xb5651d;
const HOT = 0xffe08a;

/** Strength of a value between 0 and 1: the square root keeps small gains visible next to a large one. */
export function heatStrength(value: number, max: number): number {
  if (!(max > 0) || !(value > 0)) return 0;
  return Math.sqrt(Math.min(1, value / max));
}

/** Colour of the glow for strength `t`, linear in RGB from brown to pale gold. */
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

/**
 * Diameter of the glow in tree units at `scale` CSS pixels per tree unit: the natural size, except that one of the
 * strongest nodes (`top`) is never smaller on screen than its minimum.
 */
export function heatSize(frame: number, t: number, scale: number, top: boolean): number {
  const natural = heatDiameter(frame, t);
  return top ? Math.max(natural, HEAT_TOP_MIN_PX / scale) : natural;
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

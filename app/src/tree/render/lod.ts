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

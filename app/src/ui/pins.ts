// Nodes the player wants the search to keep ("kept": allocated nodes it must not remove) or to leave alone ("avoided": nodes
// it must not take). Held by skill id, so the marks survive a new export as far as the nodes exist. A node is in at most one.
import { signal } from "@preact/signals";

export interface Pins {
  readonly kept: ReadonlySet<number>;
  readonly avoided: ReadonlySet<number>;
}

export const NO_PINS: Pins = { kept: new Set(), avoided: new Set() };

const without = (set: ReadonlySet<number>, id: number): ReadonlySet<number> => {
  if (!set.has(id)) return set;
  const next = new Set(set);
  next.delete(id);
  return next;
};
const withId = (set: ReadonlySet<number>, id: number): ReadonlySet<number> =>
  set.has(id) ? set : new Set(set).add(id);

/** Marks a node as kept; it is no longer avoided. */
export const keep = (p: Pins, id: number): Pins => ({
  kept: withId(p.kept, id),
  avoided: without(p.avoided, id),
});
/** Marks a node as avoided; it is no longer kept. */
export const avoid = (p: Pins, id: number): Pins => ({
  kept: without(p.kept, id),
  avoided: withId(p.avoided, id),
});
/** Takes a node out of both sets. */
export const release = (p: Pins, id: number): Pins => ({
  kept: without(p.kept, id),
  avoided: without(p.avoided, id),
});

/**
 * What the build on screen leaves of the marks: a kept node that is no longer allocated (removed by hand, undone, gone
 * with a reset) is released, and an avoided node that is allocated (taken by hand) is allowed.
 */
export function prune(p: Pins, allocated: ReadonlySet<number>): Pins {
  const kept = [...p.kept].filter((id) => allocated.has(id));
  const avoided = [...p.avoided].filter((id) => !allocated.has(id));
  return kept.length === p.kept.size && avoided.length === p.avoided.size
    ? p
    : { kept: new Set(kept), avoided: new Set(avoided) };
}

export const pins = signal<Pins>(NO_PINS);

export const isEmpty = (p: Pins): boolean => p.kept.size === 0 && p.avoided.size === 0;

/** `2 nodes kept, 1 avoided`; null when there are none. */
export function pinsText(p: Pins): string | null {
  const parts: string[] = [];
  if (p.kept.size > 0) parts.push(`${p.kept.size} ${p.kept.size === 1 ? "node" : "nodes"} kept`);
  if (p.avoided.size > 0) parts.push(`${p.avoided.size} avoided`);
  return parts.length === 0 ? null : parts.join(", ");
}

/** What the button of a node does: keep or release an allocated one, avoid or allow another. */
export type PinAction = "keep" | "release" | "avoid" | "allow";

export function pinAction(p: Pins, id: number, allocated: boolean): PinAction {
  if (allocated) return p.kept.has(id) ? "release" : "keep";
  return p.avoided.has(id) ? "allow" : "avoid";
}

export const PIN_LABEL: Record<PinAction, string> = {
  keep: "Keep",
  release: "Release",
  avoid: "Avoid",
  allow: "Allow",
};

/** Applies the action to the marks. */
export function applyPin(p: Pins, action: PinAction, id: number): Pins {
  if (action === "keep") return keep(p, id);
  if (action === "avoid") return avoid(p, id);
  return release(p, id);
}

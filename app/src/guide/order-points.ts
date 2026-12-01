/** A node of an order as far as its cost goes: `free` marks a node that costs no point (see `OrderNode`). */
type Costed = { free?: true };

/** How many nodes of a list the given number of points buys: a node that costs nothing comes with the node before it. */
export function nodesForPoints(list: readonly Costed[], points: number): number {
  let paid = 0;
  let i = 0;
  for (; i < list.length; i++) {
    if ((list[i] as Costed).free) continue;
    if (paid >= points) break;
    paid += 1;
  }
  return i;
}

/** The points the first `count` nodes of a list cost. */
export const pointsOfNodes = (list: readonly Costed[], count: number): number =>
  list.slice(0, count).filter((n) => !n.free).length;

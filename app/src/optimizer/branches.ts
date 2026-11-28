/**
 * A proposal as branches: the nodes it adds and the nodes it takes back, each split into connected groups. A branch can be
 * accepted or rejected on its own; `composeState` builds the tree for a choice of switches.
 */
import type { BuildState } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { nodeCost } from "../tree/rules";

export interface ProposalBranch {
  kind: "added" | "removed";
  /** Graph indices, ascending. */
  nodes: readonly number[];
  /** Points the branch costs (added) or frees (removed). */
  points: number;
  /** Names of its notables and keystones, at most two, then "+ N more"; "N small nodes" without any. */
  name: string;
}

/** The key of a branch in a set of rejected branches. */
export const branchKey = (b: Pick<ProposalBranch, "kind" | "nodes">): string => `${b.kind}:${b.nodes[0]}`;

const BIG = new Set(["notable", "keystone"]);

/** Connected groups of `nodes` (tree edges among them), each ascending, ordered by their first node. */
function groups(graph: TreeGraph, nodes: readonly number[]): number[][] {
  const left = new Set(nodes);
  const out: number[][] = [];
  for (const start of [...nodes].sort((a, b) => a - b)) {
    if (!left.has(start)) continue;
    left.delete(start);
    const group = [start];
    for (let k = 0; k < group.length; k++) {
      const u = group[k] as number;
      const end = graph.adjStart[u + 1] as number;
      for (let e = graph.adjStart[u] as number; e < end; e++) {
        const v = graph.adjTo[e] as number;
        if (!left.has(v)) continue;
        left.delete(v);
        group.push(v);
      }
    }
    out.push(group.sort((a, b) => a - b));
  }
  return out;
}

function nameOf(graph: TreeGraph, nodes: readonly number[]): string {
  const big = nodes.filter((i) => BIG.has(graph.nodes[i]?.kind ?? ""));
  if (big.length === 0) return `${nodes.length} small ${nodes.length === 1 ? "node" : "nodes"}`;
  const shown = big.slice(0, 2).map((i) => graph.nodes[i]?.name ?? "Node");
  const more = big.length - shown.length;
  return more > 0 ? `${shown.join(", ")} + ${more} more` : shown.join(" and ");
}

/** The branches of a proposal: added ones first, then removed ones; each side by its first node. */
export function splitBranches(graph: TreeGraph, base: BuildState, proposed: BuildState): ProposalBranch[] {
  const added = [...proposed.allocated].filter((i) => !base.allocated.has(i));
  const removed = [...base.allocated].filter((i) => !proposed.allocated.has(i));
  const make = (kind: ProposalBranch["kind"], nodes: number[]): ProposalBranch => ({
    kind,
    nodes,
    points: nodes.reduce((sum, i) => sum + nodeCost(graph, i), 0),
    name: nameOf(graph, nodes),
  });
  return [
    ...groups(graph, added).map((g) => make("added", g)),
    ...groups(graph, removed).map((g) => make("removed", g)),
  ];
}

/**
 * The tree for a choice of switches: the proposal, without the nodes of rejected added branches, and with the nodes of
 * rejected removed branches kept, carrying the attribute choices the build on screen has.
 */
export function composeState(
  base: BuildState,
  proposed: BuildState,
  branches: readonly ProposalBranch[],
  rejected: ReadonlySet<string>,
): BuildState {
  if (rejected.size === 0) return proposed;
  const allocated = new Set(proposed.allocated);
  const attributes = new Map(proposed.attributes);
  for (const b of branches) {
    if (!rejected.has(branchKey(b))) continue;
    for (const i of b.nodes) {
      if (b.kind === "added") {
        allocated.delete(i);
        attributes.delete(i);
      } else {
        allocated.add(i);
        const choice = base.attributes.get(i);
        if (choice !== undefined) attributes.set(i, choice);
      }
    }
  }
  return { ...proposed, allocated, attributes };
}

/** Points of the composed tree over `limit`; 0 when it fits. */
export const pointsOver = (used: number, limit: number): number => Math.max(0, used - limit);

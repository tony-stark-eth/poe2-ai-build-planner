/** Invented tree and fake evaluator for the optimizer tests. Nothing here is game data. */

import { makeTree, type NodeSpec } from "../../tests/helpers/make-tree";
import { STAT_KEYS, type StatKey, type Stats } from "../engine/protocol";
import type { BuildState } from "../tree/build";
import { buildGraph, type TreeGraph } from "../tree/model";
import type { Candidate, Evaluator } from "./types";

export function statsOf(partial: Partial<Stats>): Stats {
  const out = {} as Stats;
  for (const key of STAT_KEYS as readonly StatKey[]) out[key] = key in partial ? (partial[key] ?? null) : 0;
  return out;
}

/**
 * Class start 1 with arms. Arm k has a small node 100k+1 and a notable 100k+2:
 * A=1, B=2, C=3, D=4, E=5 (cost 2 each), F=6 and G=7 (the base build's), and a long arm 8: 801, 802 small, 803 notable
 * with a second notable 805 behind it (804 small between).
 */
export function makeArms(): TreeGraph {
  const nodes: NodeSpec[] = [{ id: 1, start: [0], name: "START" }];
  const edges: [number, number][] = [];
  for (let k = 1; k <= 7; k++) {
    nodes.push({ id: 100 * k + 1 }, { id: 100 * k + 2, kind: "notable" });
    edges.push([1, 100 * k + 1], [100 * k + 1, 100 * k + 2]);
  }
  nodes.push(
    { id: 801 },
    { id: 802 },
    { id: 803, kind: "notable" },
    { id: 804 },
    { id: 805, kind: "notable" },
  );
  edges.push([1, 801], [801, 802], [802, 803], [803, 804], [804, 805]);
  // A link between two arms so that paths are not unique.
  return buildGraph(makeTree({ nodes, edges }));
}

export function indexOf(graph: TreeGraph, id: number): number {
  const i = graph.indexById.get(id);
  if (i === undefined) throw new Error(`no node ${id}`);
  return i;
}

export interface FakeModel {
  /** Value of each node id for damage. */
  damage: Record<number, number>;
  /** Extra damage when every node of the group is allocated. */
  synergy?: { ids: number[]; bonus: number }[];
  /** Per node id, change of the total effective hit points (100 without nodes). */
  defence?: Record<number, number>;
  /** Per node id, change of Str. */
  strength?: Record<number, number>;
  /** Node ids the engine cannot evaluate. */
  failing?: Set<number>;
}

export class FakeEvaluator implements Evaluator {
  calls: number[] = [];
  constructor(
    private readonly graph: TreeGraph,
    private readonly base: BuildState,
    private readonly model: FakeModel,
    private readonly onCall?: (call: number) => void,
  ) {}

  statsFor(ids: ReadonlySet<number>): Stats | null {
    for (const id of ids) if (this.model.failing?.has(id)) return null;
    let damage = 100;
    for (const id of ids) damage += this.model.damage[id] ?? 0;
    for (const s of this.model.synergy ?? []) if (s.ids.every((id) => ids.has(id))) damage += s.bonus;
    let ehp = 100;
    for (const id of ids) ehp += this.model.defence?.[id] ?? 0;
    let str = 100;
    for (const id of ids) str += this.model.strength?.[id] ?? 0;
    // No requirement figures: the goal takes the ones from its options.
    return statsOf({
      TotalDPS: damage,
      TotalEHP: ehp,
      Str: str,
      Spirit: 10,
      ReqStr: null,
      ReqDex: null,
      ReqInt: null,
      SpiritUnreserved: null,
    });
  }

  async evaluate(
    candidates: readonly Candidate[],
    _signal?: AbortSignal,
  ): Promise<readonly (Stats | null)[]> {
    this.calls.push(candidates.length);
    this.onCall?.(this.calls.length);
    return candidates.map((c) => {
      const set = new Set<number>([...this.base.allocated].map((i) => this.graph.nodes[i]?.id as number));
      for (const i of c.remove) set.delete(this.graph.nodes[i]?.id as number);
      for (const i of c.add) set.add(this.graph.nodes[i]?.id as number);
      return this.statsFor(set);
    });
  }
}

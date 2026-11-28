import { effect, type ReadonlySignal, type Signal, signal } from "@preact/signals";
import type { Attribute, Stats } from "../engine/protocol";
import type { TreeGraph } from "../tree/model";
import { type Reach, UNREACHED } from "../tree/path";

export type HeatMode = "off" | "damage" | "defence";
export type HeatStat = "CombinedDPS" | "TotalEHP";

/** The PoB2 number each mode is about. */
export const HEAT_STAT: Readonly<Record<Exclude<HeatMode, "off">, HeatStat>> = {
  damage: "CombinedDPS",
  defence: "TotalEHP",
};

export interface PowerSource {
  /** Nodes that can get a value, as groups of graph indices with the same effect; null when no build is loaded. */
  groups(signal: AbortSignal): Promise<number[][] | null>;
  /** Value of each node added alone; `attributes` only when asked for. Null when aborted. Throws when the build changed. */
  power(
    stat: HeatStat,
    indices: readonly number[],
    withAttributes: boolean,
    signal: AbortSignal,
  ): Promise<{
    base: number | null;
    power: Map<number, number>;
    attributes: Record<Attribute, number | null> | null;
  } | null>;
}

export interface Heat {
  mode: Exclude<HeatMode, "off">;
  /** Value per graph index; NaN where there is none (yet). The same array object is never mutated after it was published. */
  values: Float32Array;
  /** Largest value so far (0 when none is positive). */
  max: number;
  /** The stat of the build itself; a value divided by it is the gain. Null when PoB2 gave none. */
  base: number | null;
  attributes: Record<Attribute, number | null> | null;
  /** Groups calculated and groups in total; done === total means finished. */
  done: number;
  total: number;
}

export interface HeatDeps {
  graph: ReadonlySignal<TreeGraph | null>;
  reach: ReadonlySignal<Reach | null>;
  /** Changes (new object) whenever the engine has new numbers for the build on screen; null without a build. */
  stats: ReadonlySignal<Stats | null>;
  /** True while the engine is calculating a change of the build (the numbers on screen are behind). */
  busy: ReadonlySignal<boolean>;
  source: PowerSource;
  /** Size of the first part and of the following ones (groups). Defaults 12 and 30. */
  firstChunk?: number;
  chunk?: number;
}

interface Group {
  /** Graph indices, ascending. The first one is calculated for all. */
  members: number[];
  /** Smallest cost of a member; Infinity when none can be reached. */
  cost: number;
}

/**
 * The value of every node the build does not hold yet, calculated in parts (nearest nodes first) and published after
 * each part. A run starts when the mode is on, the engine has numbers and is not busy, and is aborted by any change of
 * these. Errors of the source end a run quietly; the next change of the numbers starts a new one.
 */
export function createHeat(deps: HeatDeps): {
  mode: Signal<HeatMode>;
  heat: ReadonlySignal<Heat | null>;
  dispose(): void;
} {
  const firstChunk = Math.max(1, deps.firstChunk ?? 12);
  const chunk = Math.max(1, deps.chunk ?? 30);
  const mode = signal<HeatMode>("off");
  const heat = signal<Heat | null>(null);
  let running: AbortController | null = null;

  async function run(kind: Exclude<HeatMode, "off">, signal: AbortSignal): Promise<void> {
    try {
      const found = await deps.source.groups(signal);
      const g = deps.graph.peek();
      if (signal.aborted || !found || !g) return;
      const cost = deps.reach.peek()?.cost;
      const groups: Group[] = [];
      for (const raw of found) {
        const members = raw.filter((i) => i >= 0 && i < g.nodes.length).sort((a, b) => a - b);
        if (members.length === 0) continue;
        let best = Number.POSITIVE_INFINITY;
        for (const i of members) {
          const c = cost?.[i] ?? UNREACHED;
          if (c !== UNREACHED && c < best) best = c;
        }
        groups.push({ members, cost: best });
      }
      groups.sort((a, b) => a.cost - b.cost || (a.members[0] as number) - (b.members[0] as number));

      let values = new Float32Array(g.nodes.length).fill(Number.NaN);
      let max = 0;
      let base: number | null = null;
      let attributes: Heat["attributes"] = null;
      let done = 0;
      let first = true;
      do {
        const part = groups.slice(done, done + (first ? firstChunk : chunk));
        const answer = await deps.source.power(
          HEAT_STAT[kind],
          part.map((p) => p.members[0] as number),
          first,
          signal,
        );
        if (signal.aborted || !answer) return;
        values = new Float32Array(values);
        for (const p of part) {
          const v = answer.power.get(p.members[0] as number);
          const value = v !== undefined && Number.isFinite(v) && v > 0 ? v : 0;
          for (const i of p.members) values[i] = value;
          if (value > max) max = value;
        }
        if (first) {
          base = answer.base;
          attributes = answer.attributes;
        }
        first = false;
        done += part.length;
        heat.value = { mode: kind, values, max, base, attributes, done, total: groups.length };
      } while (done < groups.length);
    } catch {
      // The build changed or the engine failed: the next change of the numbers starts again.
    }
  }

  const stop = effect(() => {
    const m = mode.value;
    const stats = deps.stats.value;
    const busy = deps.busy.value;
    running?.abort();
    running = null;
    if (m === "off" || stats === null) {
      heat.value = null;
      return;
    }
    if (busy) return;
    const controller = new AbortController();
    running = controller;
    void run(m, controller.signal);
  });

  return {
    mode,
    heat,
    dispose() {
      stop();
      running?.abort();
      running = null;
    },
  };
}

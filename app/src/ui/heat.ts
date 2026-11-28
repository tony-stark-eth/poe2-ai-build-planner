import { effect, type ReadonlySignal, type Signal, signal } from "@preact/signals";
import type { Attribute, Stats } from "../engine/protocol";
import { recordHeat } from "../timings";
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
  /** 1 where the value was calculated for the build on screen, 0 where it is kept from the run before. */
  fresh: Uint8Array;
  /** Largest value, fresh or kept (0 when none is positive). */
  max: number;
  /** The stat of the build itself; a value divided by it is the gain. Null when PoB2 gave none. */
  base: number | null;
  attributes: Record<Attribute, number | null> | null;
  /** Groups calculated by the current run and groups in total; done === total means finished. */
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
  /** Size of the first part (groups). Default 8; later parts are sized to take about `targetMs` each. */
  firstChunk?: number;
  /** How long one part should take, ms. Default 300: on a phone a part blocks the display worker. */
  targetMs?: number;
  /** Time in ms; tests pass a fake. Default `performance.now`. */
  clock?: () => number;
}

const MIN_PART = 4;
const MAX_PART = 64;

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
  /** True from the start of a run until it has finished, was aborted or ended on an error. */
  running: ReadonlySignal<boolean>;
  dispose(): void;
} {
  const firstChunk = Math.max(1, deps.firstChunk ?? 8);
  const targetMs = deps.targetMs ?? 300;
  const clock = deps.clock ?? (() => performance.now());
  const mode = signal<HeatMode>("off");
  const heat = signal<Heat | null>(null);
  const running = signal(false);
  let current: AbortController | null = null;
  /** The tree the published picture belongs to, and the last picture marked as behind the build. */
  let publishedGraph: TreeGraph | null = null;
  /** The engine numbers the values of the published picture were calculated for. */
  let publishedStats: Stats | null = null;
  let marked: Heat | null = null;

  async function run(
    kind: Exclude<HeatMode, "off">,
    controller: AbortController,
    stats: Stats,
    resume: boolean,
  ): Promise<void> {
    const { signal } = controller;
    // for the Debug panel
    const t0 = performance.now();
    let groupCount = 0;
    let nodesDone = 0;
    let finished = false;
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

      // The run before, for the same mode and tree: its values stay until a part replaces them.
      const prev = heat.peek();
      const keep = prev !== null && prev.mode === kind && publishedGraph === g;
      let values = new Float32Array(g.nodes.length).fill(Number.NaN);
      if (keep) {
        values = new Float32Array(prev.values);
        const inGroup = new Uint8Array(g.nodes.length);
        for (const p of groups) for (const i of p.members) inGroup[i] = 1;
        for (let i = 0; i < values.length; i++) if (inGroup[i] === 0) values[i] = Number.NaN;
      }
      let fresh = new Uint8Array(g.nodes.length);
      let base: number | null = null;
      let attributes: Heat["attributes"] = null;
      let first = true;
      // Continuing an unfinished run for the same numbers: only the groups that are still missing are calculated.
      const resumed = resume && prev !== null && keep && publishedStats === stats;
      if (resumed) {
        values = new Float32Array(prev.values);
        fresh = new Uint8Array(prev.fresh);
        base = prev.base;
        attributes = prev.attributes;
        first = false;
      }
      groupCount = groups.length;
      const todo = resumed ? groups.filter((p) => fresh[p.members[0] as number] !== 1) : groups;
      if (resumed && todo.length === 0) return;
      let done = groups.length - todo.length;
      let taken = 0;
      let size = firstChunk;
      do {
        const part = todo.slice(taken, taken + size);
        const startedAt = clock();
        const answer = await deps.source.power(
          HEAT_STAT[kind],
          part.map((p) => p.members[0] as number),
          first,
          signal,
        );
        if (signal.aborted || !answer) return;
        const took = Math.max(1, clock() - startedAt);
        size = Math.min(MAX_PART, Math.max(MIN_PART, Math.round((size * targetMs) / took)));
        values = new Float32Array(values);
        fresh = new Uint8Array(fresh);
        for (const p of part) {
          const v = answer.power.get(p.members[0] as number);
          const value = v !== undefined && Number.isFinite(v) && v > 0 ? v : 0;
          nodesDone += p.members.length;
          for (const i of p.members) {
            values[i] = value;
            fresh[i] = 1;
          }
        }
        let max = 0;
        for (const v of values) if (v > max) max = v;
        if (first) {
          base = answer.base;
          attributes = answer.attributes;
        }
        first = false;
        done += part.length;
        taken += part.length;
        publishedGraph = g;
        publishedStats = stats;
        heat.value = { mode: kind, values, fresh, max, base, attributes, done, total: groups.length };
      } while (taken < todo.length);
      finished = true;
    } catch {
      // The build changed or the engine failed: the next change of the numbers starts again.
    } finally {
      if (current === controller) running.value = false;
      if (groupCount > 0)
        recordHeat({
          value: kind,
          nodes: nodesDone,
          groups: groupCount,
          seconds: (performance.now() - t0) / 1000,
          finished,
        });
    }
  }

  const stop = effect(() => {
    const m = mode.value;
    const stats = deps.stats.value;
    const busy = deps.busy.value;
    current?.abort();
    current = null;
    running.value = false;
    if (m === "off" || stats === null) {
      heat.value = null;
      return;
    }
    const old = heat.peek();
    // The picture was calculated for these very numbers, mode and tree (the engine was only busy with something else,
    // such as a search): it stays, and an unfinished one is continued.
    const same =
      old !== null && old.mode === m && publishedStats === stats && publishedGraph === deps.graph.peek();
    if (!same && old && old !== marked) {
      // The picture on screen is behind the build now: its values stay, but none counts as current.
      marked = { ...old, fresh: new Uint8Array(old.values.length), base: null, attributes: null, done: 0 };
      heat.value = marked;
    }
    if (busy) return;
    if (same && old.done >= old.total) return;
    const controller = new AbortController();
    current = controller;
    running.value = true;
    void run(m, controller, stats, same);
  });

  return {
    mode,
    heat,
    running,
    dispose() {
      stop();
      current?.abort();
      current = null;
      running.value = false;
    },
  };
}

export const HEAT_LABEL: Readonly<Record<Exclude<HeatMode, "off">, string>> = {
  damage: "Damage",
  defence: "Defence",
};

const thousands = (n: number) => Math.round(n).toLocaleString("en-US");

/** `+1.8 %` of the build's own number, or `+1,234` when there is no number to compare with. */
export function gainText(value: number, base: number | null): string {
  if (base === null || !(base > 0)) return `+${thousands(value)}`;
  return `+${((value / base) * 100).toFixed(1)} %`;
}

/** The line for a node's value: `Damage +1.8 %`, `Damage: no change` below 0.05 %. */
export function nodeValueText(mode: Exclude<HeatMode, "off">, value: number, base: number | null): string {
  const label = HEAT_LABEL[mode];
  const small = base !== null && base > 0 ? (value / base) * 100 < 0.05 : Math.round(value) < 1;
  return value > 0 && !small ? `${label} ${gainText(value, base)}` : `${label}: no change`;
}

const ATTRIBUTE_NAMES: readonly [Attribute, string][] = [
  ["strength", "Strength"],
  ["dexterity", "Dexterity"],
  ["intelligence", "Intelligence"],
];

/** The three choices of an attribute node, e.g. `Strength +0.2 %, Dexterity +0.0 %, Intelligence +1.1 %`. */
export function attributeValueText(
  attributes: Record<Attribute, number | null>,
  base: number | null,
): string {
  return ATTRIBUTE_NAMES.map(([key, name]) => {
    const v = attributes[key];
    return `${name} ${v === null ? "n/a" : gainText(Math.max(0, v), base)}`;
  }).join(", ");
}

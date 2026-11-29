/**
 * The background job that calculates the node values (see prior-cache.ts) while the app is idle: after the engine is ready
 * and the tree on screen has been still for a moment it asks `nodePower` in small parts, nearest nodes first, for the two
 * figures the goals need. Every other request to the pool goes ahead (a part is sized to take about `partMs`, and the next
 * one waits for an idle pool), and the job stands still while the page is hidden. No calculation happens here: the numbers
 * come from the engine.
 */
import { type ReadonlySignal, signal } from "@preact/signals";
import type { Attribute, Stats } from "../engine/protocol";
import type { BuildState } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { computeReach, UNREACHED } from "../tree/path";
import { DEFAULT_MAX_TAKE_COST, keyNodesOf } from "./moves";
import type { PriorCache, PriorStat } from "./prior-cache";

/** How far past `maxTakeCost` a key node may be and still get a value (paths get shorter as the tree grows). */
export const PRIOR_REACH_MARGIN = 4;

/** The nodes a search asks for the prior of, nearest first. */
export function priorNodes(graph: TreeGraph, base: BuildState): number[] {
  const reach = computeReach(graph, base);
  const space = { graph, base, fixed: new Set<number>(), locked: new Set<number>(), redistributable: 0 };
  return keyNodesOf(space)
    .filter((i) => {
      const cost = reach.cost[i] as number;
      return (
        !base.allocated.has(i) && cost !== UNREACHED && cost <= DEFAULT_MAX_TAKE_COST + PRIOR_REACH_MARGIN
      );
    })
    .sort((a, b) => (reach.cost[a] as number) - (reach.cost[b] as number) || a - b);
}

export interface PriorStatus {
  /** Nodes with a fresh value for both figures. */
  done: number;
  total: number;
  /** Seconds the job has spent calculating for the tree on screen. */
  seconds: number;
}

export interface PriorJobDeps {
  /** `nodePower` for graph indices; throws when the build changed meanwhile. */
  power(
    stat: PriorStat,
    indices: readonly number[],
    options: { attributes: boolean },
  ): Promise<{
    base: Stats;
    power: Map<number, number>;
    attributes: Record<Attribute, number | null> | null;
  } | null>;
  /** True when no other request waits for the pool. */
  idle(): boolean;
  /** The passive tree; null until it is loaded. */
  graph(): TreeGraph | null;
  /** The tree on screen; null while the engine is not ready or no build is loaded. */
  state(): { build: BuildState; key: string; buildId: string } | null;
  cache: PriorCache;
  /** True while the page is shown. */
  visible?(): boolean;
  now?(): number;
  wait?(ms: number): Promise<void>;
  /** How long the tree must stay as it is before the job starts, in ms. Default 2000. */
  stillMs?: number;
  /** The time one part should take, in ms. Default 150. */
  partMs?: number;
  /** Called after each part. */
  onPart?(): void;
  /** Called when a part failed (the build changed, or the engine failed); the job tries again after a pause. */
  onError?(error: unknown): void;
}

const FIRST_PART = 4;
const MAX_PART = 96;

export function createPriorJob(deps: PriorJobDeps): {
  status: ReadonlySignal<PriorStatus | null>;
  start(): void;
  stop(): void;
} {
  const now = deps.now ?? (() => performance.now());
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const visible =
    deps.visible ?? (() => typeof document === "undefined" || document.visibilityState !== "hidden");
  const stillMs = deps.stillMs ?? 2000;
  const partMs = deps.partMs ?? 150;
  const status = signal<PriorStatus | null>(null);
  let running = false;
  let stopped = true;

  let key = "";
  let nodes: number[] = [];
  let stableSince = 0;
  let spent = 0;
  let attributesAsked = new Set<PriorStat>();
  const sizes = new Map<PriorStat, number>();

  const statsOf = (): PriorStat[] => {
    const b = deps.cache.base("CombinedDPS", key);
    return [b?.fresh && !b.base ? "TotalDPS" : "CombinedDPS", "TotalEHP"];
  };
  const publish = (): void => {
    if (nodes.length === 0) {
      status.value = null;
      return;
    }
    const cover = deps.cache.coverage(key, statsOf(), nodes);
    const next = { done: cover.fresh, total: nodes.length, seconds: spent / 1000 };
    const held = status.peek();
    if (
      !held ||
      held.done !== next.done ||
      held.total !== next.total ||
      Math.abs(held.seconds - next.seconds) >= 0.5
    )
      status.value = next;
  };

  /** One part for the first figure that still lacks fresh values; false when everything is fresh. */
  async function part(): Promise<boolean> {
    for (const stat of statsOf()) {
      const todo = nodes.filter((n) => !deps.cache.settled(stat, n, key));
      if (todo.length === 0) continue;
      const slice = todo.slice(0, sizes.get(stat) ?? FIRST_PART);
      const attributes = !attributesAsked.has(stat);
      attributesAsked.add(stat);
      const started = now();
      const answer = await deps.power(stat, slice, { attributes });
      const took = Math.max(1, now() - started);
      spent += took;
      if (!answer) return true;
      deps.cache.put(
        key,
        stat,
        answer.base[stat],
        answer.power,
        attributes ? answer.attributes : null,
        slice,
      );
      sizes.set(stat, Math.max(FIRST_PART, Math.min(MAX_PART, Math.round(partMs / (took / slice.length)))));
      return true;
    }
    return false;
  }

  async function loop(): Promise<void> {
    while (!stopped) {
      const s = deps.state();
      const g = deps.graph();
      if (!s || !g || !visible()) {
        await wait(500);
        continue;
      }
      if (s.key !== key) {
        key = s.key;
        stableSince = now();
        nodes = [];
        spent = 0;
        attributesAsked = new Set();
        sizes.clear();
        status.value = null;
      }
      if (now() - stableSince < stillMs) {
        await wait(Math.min(250, stillMs));
        continue;
      }
      if (nodes.length === 0) {
        deps.cache.useBuild(s.buildId);
        nodes = priorNodes(g, s.build);
        publish();
      }
      if (!deps.idle()) {
        await wait(100);
        continue;
      }
      try {
        const did = await part();
        publish();
        deps.onPart?.();
        // let other requests and the page in between two parts
        await wait(did ? 0 : 1000);
      } catch (error) {
        // the build changed during a part, or the engine failed: look again after a pause
        deps.onError?.(error);
        await wait(1500);
      }
    }
    running = false;
  }

  return {
    status,
    start() {
      stopped = false;
      if (running) return;
      running = true;
      void loop();
    },
    stop() {
      stopped = true;
    },
  };
}

import { signal } from "@preact/signals";
import { describe, expect, it } from "vitest";
import type { Attribute, Stats } from "../engine/protocol";
import type { TreeGraph } from "../tree/model";
import type { Reach } from "../tree/path";
import {
  attributeValueText,
  createHeat,
  type Heat,
  type HeatStat,
  nodeValueText,
  type PowerSource,
} from "./heat";

const N = 8;
const graph = { nodes: Array.from({ length: N }, (_, i) => ({ index: i })) } as unknown as TreeGraph;
const costs = [0, 5, 1, 3, 2, -1, 4, 1];
const reach = { cost: Int32Array.from(costs) } as unknown as Reach;
const attrs: Record<Attribute, number | null> = { strength: 1, dexterity: 2, intelligence: 3 };

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const stats = (): Stats => ({}) as Stats;

interface Call {
  stat: HeatStat;
  indices: number[];
  withAttributes: boolean;
  signal: AbortSignal;
  answer(value: Map<number, number> | "abort" | Error): void;
}

/** A source that waits for the test to answer each part. */
function manualSource(groups: number[][] | null) {
  const calls: Call[] = [];
  const source: PowerSource = {
    groups: async () => groups,
    power: (stat, indices, withAttributes, signal) =>
      new Promise((resolve, reject) => {
        calls.push({
          stat,
          indices: [...indices],
          withAttributes,
          signal,
          answer(value) {
            if (value === "abort") resolve(null);
            else if (value instanceof Error) reject(value);
            else resolve({ base: 100, power: value, attributes: withAttributes ? attrs : null });
          },
        });
      }),
  };
  return { source, calls };
}

function setup(groups: number[][] | null, options: { firstChunk?: number; chunk?: number } = {}) {
  const m = manualSource(groups);
  const statsSignal = signal<Stats | null>(stats());
  const busy = signal(false);
  const controller = createHeat({
    graph: signal<TreeGraph | null>(graph),
    reach: signal<Reach | null>(reach),
    stats: statsSignal,
    busy,
    source: m.source,
    ...options,
  });
  const seen: Heat[] = [];
  controller.heat.subscribe((h) => {
    if (h) seen.push(h);
  });
  return { ...m, controller, statsSignal, busy, seen };
}

const each = (n: number): number[][] => Array.from({ length: n }, (_, i) => [i]);

describe("createHeat", () => {
  it("does nothing while the mode is off", async () => {
    const t = setup(each(N));
    await flush();
    expect(t.calls).toHaveLength(0);
    expect(t.controller.heat.value).toBeNull();
  });

  it("calculates the nearest nodes first and unreachable ones last", async () => {
    const t = setup(each(N), { firstChunk: 3, chunk: 3 });
    t.controller.mode.value = "damage";
    await flush();
    // cost: 0 -> 0, 2 -> 1, 7 -> 1, 4 -> 2, 3 -> 3, 6 -> 4, 1 -> 5, 5 unreachable
    expect(t.calls[0]?.indices).toEqual([0, 2, 7]);
    expect(t.calls[0]?.stat).toBe("CombinedDPS");
    t.calls[0]?.answer(new Map());
    await flush();
    expect(t.calls[1]?.indices).toEqual([4, 3, 6]);
    t.calls[1]?.answer(new Map());
    await flush();
    expect(t.calls[2]?.indices).toEqual([1, 5]);
  });

  it("asks for the stat of the mode", async () => {
    const t = setup(each(2));
    t.controller.mode.value = "defence";
    await flush();
    expect(t.calls[0]?.stat).toBe("TotalEHP");
  });

  it("gives every member of a group the value of the first one", async () => {
    const t = setup([[4, 3], [6], [1, 2]]);
    t.controller.mode.value = "damage";
    await flush();
    // group costs: [3,4] -> 2, [6] -> 4, [1,2] -> 1
    expect(t.calls[0]?.indices).toEqual([1, 3, 6]);
    t.calls[0]?.answer(
      new Map([
        [1, 8],
        [3, 5],
        [6, 2],
      ]),
    );
    await flush();
    const h = t.controller.heat.value as Heat;
    expect([...h.values].slice(1, 5)).toEqual([8, 8, 5, 5]);
    expect(h.values[6]).toBe(2);
    expect(Number.isNaN(h.values[0])).toBe(true);
    expect(h.max).toBe(8);
    expect(h.base).toBe(100);
    expect(h.done).toBe(3);
    expect(h.total).toBe(3);
  });

  it("asks for the attribute power only in the first part", async () => {
    const t = setup(each(5), { firstChunk: 2, chunk: 2 });
    t.controller.mode.value = "damage";
    await flush();
    t.calls[0]?.answer(new Map());
    await flush();
    t.calls[1]?.answer(new Map());
    await flush();
    expect(t.calls.map((c) => c.withAttributes)).toEqual([true, false, false]);
    expect(t.controller.heat.value?.attributes).toEqual(attrs);
  });

  it("publishes after every part with a new array and counts progress", async () => {
    const t = setup(each(5), { firstChunk: 2, chunk: 2 });
    t.controller.mode.value = "damage";
    await flush();
    t.calls[0]?.answer(new Map([[0, 1]]));
    await flush();
    t.calls[1]?.answer(new Map([[3, 4]]));
    await flush();
    expect(t.seen.map((h) => [h.done, h.total])).toEqual([
      [2, 5],
      [4, 5],
    ]);
    const [a, b] = t.seen as [Heat, Heat];
    expect(a.values).not.toBe(b.values);
    expect(Number.isNaN(a.values[3] as number)).toBe(true);
    expect(b.values[3]).toBe(4);
    expect(b.max).toBe(4);
  });

  it("stores values that are not above 0 or not finite as 0", async () => {
    const t = setup(each(4));
    t.controller.mode.value = "damage";
    await flush();
    t.calls[0]?.answer(
      new Map([
        [0, -3],
        [2, Number.NaN],
        [7, 5],
      ]),
    );
    await flush();
    const h = t.controller.heat.value as Heat;
    expect([...h.values].slice(0, 4)).toEqual([0, 0, 0, 0]);
    expect(Number.isNaN(h.values[4] as number)).toBe(true);
    expect(h.max).toBe(0);
  });

  it("aborts the run on a mode change and drops its answers", async () => {
    const t = setup(each(4));
    t.controller.mode.value = "damage";
    await flush();
    const first = t.calls[0] as Call;
    t.controller.mode.value = "defence";
    await flush();
    expect(first.signal.aborted).toBe(true);
    first.answer(new Map([[0, 9]]));
    await flush();
    expect(t.controller.heat.value).toBeNull();
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1]?.stat).toBe("TotalEHP");
  });

  it("aborts the run on new stats and keeps the old picture until the first new part", async () => {
    const t = setup(each(4));
    t.controller.mode.value = "damage";
    await flush();
    t.calls[0]?.answer(new Map([[0, 7]]));
    await flush();
    const old = t.controller.heat.value as Heat;
    expect(old.max).toBe(7);

    t.statsSignal.value = stats();
    await flush();
    expect(t.controller.heat.value).toBe(old);
    expect(t.calls).toHaveLength(2);
    t.calls[1]?.answer(new Map([[0, 3]]));
    await flush();
    expect(t.controller.heat.value).not.toBe(old);
    expect(t.controller.heat.value?.max).toBe(3);
  });

  it("waits while the engine is busy and aborts when it becomes busy", async () => {
    const t = setup(each(4));
    t.controller.mode.value = "damage";
    await flush();
    const first = t.calls[0] as Call;
    t.busy.value = true;
    await flush();
    expect(first.signal.aborted).toBe(true);
    t.statsSignal.value = stats();
    await flush();
    expect(t.calls).toHaveLength(1);
    t.busy.value = false;
    await flush();
    expect(t.calls).toHaveLength(2);
  });

  it("clears the picture when the mode goes off or the stats go away", async () => {
    const t = setup(each(4));
    t.controller.mode.value = "damage";
    await flush();
    t.calls[0]?.answer(new Map([[0, 7]]));
    await flush();
    expect(t.controller.heat.value).not.toBeNull();
    t.controller.mode.value = "off";
    expect(t.controller.heat.value).toBeNull();
    t.controller.mode.value = "damage";
    await flush();
    t.calls[1]?.answer(new Map([[0, 7]]));
    await flush();
    expect(t.controller.heat.value).not.toBeNull();
    t.statsSignal.value = null;
    expect(t.controller.heat.value).toBeNull();
  });

  it("ends quietly on an error and starts again with the next stats", async () => {
    const t = setup(each(4));
    t.controller.mode.value = "damage";
    await flush();
    t.calls[0]?.answer(new Error("The build changed"));
    await flush();
    expect(t.controller.heat.value).toBeNull();
    expect(t.calls).toHaveLength(1);
    t.statsSignal.value = stats();
    await flush();
    expect(t.calls).toHaveLength(2);
  });

  it("drops an aborted answer (null)", async () => {
    const t = setup(each(4));
    t.controller.mode.value = "damage";
    await flush();
    t.calls[0]?.answer("abort");
    await flush();
    expect(t.controller.heat.value).toBeNull();
  });

  it("drops groups without a member in the graph, and does nothing without groups", async () => {
    const t = setup([[99], [2, 50]]);
    t.controller.mode.value = "damage";
    await flush();
    expect(t.calls[0]?.indices).toEqual([2]);
    const none = setup(null);
    none.controller.mode.value = "damage";
    await flush();
    expect(none.calls).toHaveLength(0);
    expect(none.controller.heat.value).toBeNull();
  });

  it("reports whether a run is going", async () => {
    const t = setup(each(4));
    expect(t.controller.running.value).toBe(false);
    t.controller.mode.value = "damage";
    await flush();
    expect(t.controller.running.value).toBe(true);
    t.calls[0]?.answer(new Map([[0, 1]]));
    await flush();
    expect(t.controller.running.value).toBe(false);
    t.statsSignal.value = stats();
    await flush();
    expect(t.controller.running.value).toBe(true);
    t.calls[1]?.answer(new Error("boom"));
    await flush();
    expect(t.controller.running.value).toBe(false);
    t.controller.mode.value = "defence";
    await flush();
    t.controller.mode.value = "off";
    expect(t.controller.running.value).toBe(false);
  });

  it("stops after dispose", async () => {
    const t = setup(each(4));
    t.controller.mode.value = "damage";
    await flush();
    const first = t.calls[0] as Call;
    t.controller.dispose();
    expect(first.signal.aborted).toBe(true);
    t.statsSignal.value = stats();
    await flush();
    expect(t.calls).toHaveLength(1);
  });
});

describe("texts", () => {
  it("shows the gain as a percentage of the build's number", () => {
    expect(nodeValueText("damage", 1800, 100000)).toBe("Damage +1.8 %");
    expect(nodeValueText("defence", 400, 100000)).toBe("Defence +0.4 %");
  });

  it("says no change below 0.05 %", () => {
    expect(nodeValueText("damage", 40, 100000)).toBe("Damage: no change");
    expect(nodeValueText("damage", 0, 100000)).toBe("Damage: no change");
    expect(nodeValueText("damage", 60, 100000)).toBe("Damage +0.1 %");
  });

  it("shows the absolute number when there is no base", () => {
    expect(nodeValueText("damage", 1234.4, null)).toBe("Damage +1,234");
    expect(nodeValueText("damage", 1234.4, 0)).toBe("Damage +1,234");
    expect(nodeValueText("defence", 0.2, null)).toBe("Defence: no change");
  });

  it("lists the three choices of an attribute node without the no-change wording", () => {
    expect(attributeValueText({ strength: 200, dexterity: 0, intelligence: 1100 }, 100000)).toBe(
      "Strength +0.2 %, Dexterity +0.0 %, Intelligence +1.1 %",
    );
    expect(attributeValueText({ strength: null, dexterity: 5, intelligence: -3 }, null)).toBe(
      "Strength n/a, Dexterity +5, Intelligence +0",
    );
  });
});

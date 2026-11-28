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

const N = 300;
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
  /** Answers after `ms` of the fake clock (default 300, which is the target time of a part). */
  answer(value: Map<number, number> | "abort" | Error, ms?: number): void;
}

/** A source that waits for the test to answer each part. */
function manualSource(groups: number[][] | null) {
  const calls: Call[] = [];
  const clock = { now: 0 };
  const source: PowerSource = {
    groups: async () => groups,
    power: (stat, indices, withAttributes, signal) =>
      new Promise((resolve, reject) => {
        calls.push({
          stat,
          indices: [...indices],
          withAttributes,
          signal,
          answer(value, ms = 300) {
            clock.now += ms;
            if (value === "abort") resolve(null);
            else if (value instanceof Error) reject(value);
            else resolve({ base: 100, power: value, attributes: withAttributes ? attrs : null });
          },
        });
      }),
  };
  return { source, calls, clock };
}

function setup(groups: number[][] | null, options: { firstChunk?: number } = {}) {
  const m = manualSource(groups);
  const statsSignal = signal<Stats | null>(stats());
  const busy = signal(false);
  const controller = createHeat({
    graph: signal<TreeGraph | null>(graph),
    reach: signal<Reach | null>(reach),
    stats: statsSignal,
    busy,
    source: m.source,
    clock: () => m.clock.now,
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
    const t = setup(each(8));
    await flush();
    expect(t.calls).toHaveLength(0);
    expect(t.controller.heat.value).toBeNull();
  });

  it("calculates the nearest nodes first and unreachable ones last", async () => {
    const t = setup(each(8), { firstChunk: 3 });
    t.controller.mode.value = "damage";
    await flush();
    // cost: 0 -> 0, 2 -> 1, 7 -> 1, 4 -> 2, 3 -> 3, 6 -> 4, 1 -> 5, 5 unreachable
    expect(t.calls[0]?.indices).toEqual([0, 2, 7]);
    expect(t.calls[0]?.stat).toBe("CombinedDPS");
    t.calls[0]?.answer(new Map());
    await flush();
    // on time (300 ms for 3 groups) the size stays 3 but not below 4: the next part has 4
    expect(t.calls[1]?.indices).toEqual([4, 3, 6, 1]);
    t.calls[1]?.answer(new Map());
    await flush();
    expect(t.calls[2]?.indices).toEqual([5]);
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
    const t = setup(each(7), { firstChunk: 2 });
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
    const t = setup(each(8), { firstChunk: 2 });
    t.controller.mode.value = "damage";
    await flush();
    t.calls[0]?.answer(new Map([[0, 1]]));
    await flush();
    t.calls[1]?.answer(new Map([[3, 4]]));
    await flush();
    expect(t.seen.map((h) => [h.done, h.total])).toEqual([
      [2, 8],
      [6, 8],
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
    // the values stay, but none of them counts as current
    expect(t.controller.heat.value?.values).toBe(old.values);
    expect(t.controller.heat.value?.fresh.some((f) => f === 1)).toBe(false);
    expect(t.controller.heat.value?.done).toBe(0);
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

  it("keeps a finished picture when the engine was only busy with something else", async () => {
    const t = setup(each(4));
    t.controller.mode.value = "damage";
    await flush();
    t.calls[0]?.answer(new Map([[0, 7]]));
    await flush();
    const done = t.controller.heat.value as Heat;
    expect(done.done).toBe(done.total);

    t.busy.value = true;
    await flush();
    t.busy.value = false;
    await flush();
    expect(t.calls).toHaveLength(1);
    expect(t.controller.heat.value).toBe(done);
    expect(t.controller.running.value).toBe(false);
    expect(t.controller.heat.value?.fresh.some((f) => f === 1)).toBe(true);
  });

  it("continues an unfinished run with the groups that are missing", async () => {
    const t = setup(each(8), { firstChunk: 2 });
    t.controller.mode.value = "damage";
    await flush();
    t.calls[0]?.answer(
      new Map([
        [0, 5],
        [2, 6],
      ]),
    );
    await flush();
    expect(t.calls[1]?.indices).toEqual([7, 4, 3, 6]);
    t.busy.value = true; // the second part is cut off
    await flush();
    expect(t.controller.heat.value?.done).toBe(2);
    expect(t.controller.heat.value?.fresh[0]).toBe(1);
    t.busy.value = false;
    await flush();
    // only what is missing: the first two groups are not asked again
    expect(t.calls).toHaveLength(3);
    expect(t.calls[2]?.indices).toEqual([7, 4]);
    t.calls[2]?.answer(
      new Map([
        [7, 1],
        [4, 2],
      ]),
    );
    await flush();
    t.calls[3]?.answer(
      new Map([
        [3, 1],
        [6, 1],
        [1, 1],
        [5, 1],
      ]),
    );
    await flush();
    const h = t.controller.heat.value as Heat;
    expect([h.done, h.total]).toEqual([8, 8]);
    expect(h.values[0]).toBe(5);
    expect(h.values[2]).toBe(6);
    expect(h.fresh.slice(0, 8).every((f) => f === 1)).toBe(true);
    expect(h.base).toBe(100);
    expect(h.attributes).toEqual(attrs);
  });

  it("recalculates when the numbers changed while the engine was busy", async () => {
    const t = setup(each(4));
    t.controller.mode.value = "damage";
    await flush();
    t.calls[0]?.answer(new Map([[0, 7]]));
    await flush();
    t.busy.value = true;
    t.statsSignal.value = stats();
    await flush();
    expect(t.controller.heat.value?.fresh.some((f) => f === 1)).toBe(false);
    t.busy.value = false;
    await flush();
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1]?.indices).toHaveLength(4);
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
    const t = setup([[999], [2, 500]]);
    t.controller.mode.value = "damage";
    await flush();
    expect(t.calls[0]?.indices).toEqual([2]);
    const none = setup(null);
    none.controller.mode.value = "damage";
    await flush();
    expect(none.calls).toHaveLength(0);
    expect(none.controller.heat.value).toBeNull();
  });

  it("keeps the old values while a new run replaces them part by part", async () => {
    const t = setup(each(8), { firstChunk: 2 });
    t.controller.mode.value = "damage";
    await flush();
    t.calls[0]?.answer(
      new Map([
        [0, 10],
        [2, 20],
      ]),
    );
    await flush();
    t.calls[1]?.answer(
      new Map([
        [7, 5],
        [4, 40],
        [3, 6],
        [6, 3],
      ]),
    );
    await flush();
    t.calls[2]?.answer(
      new Map([
        [1, 8],
        [5, 9],
      ]),
    );
    await flush();
    const before = t.controller.heat.value as Heat;
    expect(before.fresh.slice(0, 8).every((f) => f === 1)).toBe(true);
    expect(before.max).toBe(40);

    t.statsSignal.value = stats();
    await flush();
    // the new run asks again from the nearest group
    expect(t.calls).toHaveLength(4);
    t.calls[3]?.answer(new Map([[0, 1]]));
    await flush();
    const mid = t.controller.heat.value as Heat;
    expect(mid.done).toBe(2);
    expect(mid.fresh[0]).toBe(1);
    expect(mid.values[0]).toBe(1);
    // kept: calculated before, not yet again
    const kept = [...mid.fresh]
      .map((f, i) => (f === 0 && !Number.isNaN(mid.values[i] as number) ? i : -1))
      .filter((i) => i >= 0);
    expect(kept.length).toBeGreaterThan(0);
    expect(mid.values[4]).toBe(40);
    expect(mid.max).toBe(40);
    expect(mid.done).toBeLessThan(mid.total);
  });

  it("drops the value of a node that is in no group of the new run at once, and counts only the new run", async () => {
    const groupsNow: number[][] = [[0], [1], [2], [3]];
    const calls: Call[] = [];
    const clock = { now: 0 };
    const source: PowerSource = {
      groups: async () => groupsNow,
      power: (_stat, indices, withAttributes, signal) =>
        new Promise((resolve) => {
          calls.push({
            stat: "CombinedDPS",
            indices: [...indices],
            withAttributes,
            signal,
            answer: (v) => {
              clock.now += 300;
              resolve({ base: 1, power: v as Map<number, number>, attributes: null });
            },
          });
        }),
    };
    const statsSignal = signal<Stats | null>(stats());
    const c = createHeat({
      graph: signal<TreeGraph | null>(graph),
      reach: signal<Reach | null>(reach),
      stats: statsSignal,
      busy: signal(false),
      source,
      clock: () => clock.now,
      firstChunk: 2,
    });
    c.mode.value = "damage";
    await flush();
    calls[0]?.answer(
      new Map([
        [0, 5],
        [1, 6],
      ]),
    );
    await flush();
    calls[1]?.answer(
      new Map([
        [2, 7],
        [3, 8],
      ]),
    );
    await flush();
    expect(c.heat.value?.max).toBe(8);

    // the build now holds node 3 and node 1
    groupsNow.splice(0, groupsNow.length, [0], [2]);
    statsSignal.value = stats();
    await flush();
    calls[2]?.answer(
      new Map([
        [0, 2],
        [2, 3],
      ]),
    );
    await flush();
    const h = c.heat.value as Heat;
    expect(Number.isNaN(h.values[1] as number)).toBe(true);
    expect(Number.isNaN(h.values[3] as number)).toBe(true);
    expect([h.done, h.total]).toEqual([2, 2]);
    // finished: the maximum is over the fresh values only
    expect(h.max).toBe(3);
  });

  it("starts empty after a change of the mode", async () => {
    const t = setup(each(4));
    t.controller.mode.value = "damage";
    await flush();
    t.calls[0]?.answer(new Map([[0, 9]]));
    await flush();
    t.controller.mode.value = "defence";
    await flush();
    t.calls[1]?.answer(new Map([[1, 2]]));
    await flush();
    const h = t.controller.heat.value as Heat;
    expect(h.mode).toBe("defence");
    expect(h.values[0]).toBe(0);
    expect(h.max).toBe(2);
    expect(Number.isNaN(h.values[5] as number)).toBe(true);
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

  it("shrinks the parts to 4 when the source is slow and grows them to 64 when it is fast", async () => {
    const slow = setup(each(200), { firstChunk: 20 });
    slow.controller.mode.value = "damage";
    await flush();
    slow.calls[0]?.answer(new Map(), 3000); // 20 groups in 3 s: next 2, held at 4
    await flush();
    slow.calls[1]?.answer(new Map(), 3000);
    await flush();
    expect(slow.calls.map((c) => c.indices.length)).toEqual([20, 4, 4]);

    const fast = setup(each(300), { firstChunk: 8 });
    fast.controller.mode.value = "damage";
    await flush();
    for (let k = 0; k < 4; k++) {
      fast.calls[k]?.answer(new Map(), 10);
      await flush();
    }
    // 8, then 8 x 300 / 10 = 240 held at 64
    expect(fast.calls.map((c) => c.indices.length).slice(0, 3)).toEqual([8, 64, 64]);
  });

  it("sizes the next part from the size asked for, so a short last part does not mislead", async () => {
    const t = setup(each(10), { firstChunk: 8 });
    t.controller.mode.value = "damage";
    await flush();
    t.calls[0]?.answer(new Map(), 150); // 8 x 300 / 150 = 16
    await flush();
    expect(t.calls[1]?.indices).toHaveLength(2);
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

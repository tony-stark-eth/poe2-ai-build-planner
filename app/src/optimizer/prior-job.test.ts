import { afterEach, describe, expect, it } from "vitest";
import type { Stats } from "../engine/protocol";
import { createBuild } from "../tree/build";
import { indexOf, makeArms, statsOf } from "./fake";
import { PriorCache } from "./prior-cache";
import { createPriorJob, priorNodes } from "./prior-job";

const graph = makeArms();
const base = createBuild(0, 10);

interface Setup {
  calls: { stat: string; indices: number[]; attributes: boolean }[];
  idle: boolean;
  visible: boolean;
  key: string;
  ready: boolean;
  /** Nodes the fake engine gives no power for. */
  noPower: Set<number>;
  cache: PriorCache;
  job: ReturnType<typeof createPriorJob>;
}

let started: Setup | null = null;
afterEach(() => started?.job.stop());

function setup(): Setup {
  let clock = 0;
  const t: Setup = {
    calls: [],
    idle: true,
    visible: true,
    key: "t1",
    ready: true,
    noPower: new Set(),
    cache: new PriorCache(),
    job: undefined as never,
  };
  t.job = createPriorJob({
    graph: () => graph,
    cache: t.cache,
    idle: () => t.idle,
    visible: () => t.visible,
    now: () => clock,
    wait: (ms) =>
      new Promise((resolve) => {
        clock += Math.max(1, ms);
        setTimeout(resolve, 0);
      }),
    stillMs: 2000,
    state: () => (t.ready ? { build: base, key: t.key, buildId: "b" } : null),
    async power(stat, indices, options) {
      t.calls.push({ stat, indices: [...indices], attributes: options.attributes });
      clock += 20;
      const power = new Map(indices.filter((i) => !t.noPower.has(i)).map((i) => [i, 1]));
      const stats = statsOf({ CombinedDPS: 100, TotalEHP: 200 }) as Stats;
      return {
        base: stats,
        power,
        attributes: options.attributes ? { strength: 1, dexterity: 0, intelligence: 0 } : null,
      };
    },
  });
  started = t;
  return t;
}

const waitFor = async (check: () => boolean, ms = 2000): Promise<void> => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 2));
  }
};

describe("priorNodes", () => {
  it("lists the key nodes in reach, nearest first", () => {
    const nodes = priorNodes(graph, base);
    expect(nodes.length).toBeGreaterThan(5);
    expect(nodes.includes(indexOf(graph, 102))).toBe(true);
    // the long arm's second notable (805) is five points away: after the nearer ones
    expect(nodes.indexOf(indexOf(graph, 805))).toBeGreaterThan(nodes.indexOf(indexOf(graph, 102)));
  });
});

describe("prior job", () => {
  it("waits until the tree has been still, then calculates both figures for every node, nearest first", async () => {
    const t = setup();
    t.job.start();
    await waitFor(() => t.job.status.value !== null && t.job.status.value.done === t.job.status.value.total);
    const nodes = priorNodes(graph, base);
    expect(t.job.status.value).toMatchObject({ done: nodes.length, total: nodes.length });
    const asked = t.calls.filter((c) => c.stat === "CombinedDPS").flatMap((c) => c.indices);
    expect(asked).toEqual(nodes);
    expect(new Set(t.calls.map((c) => c.stat))).toEqual(new Set(["CombinedDPS", "TotalEHP"]));
    // the attribute power is asked once per figure
    expect(t.calls.filter((c) => c.attributes)).toHaveLength(2);
    expect(t.cache.lookup("TotalEHP", nodes[0] as number, "t1")?.fresh).toBe(true);
  });

  it("counts a node the engine gives no power for as done, and does not ask for it again", async () => {
    const t = setup();
    const nodes = priorNodes(graph, base);
    t.noPower = new Set([nodes[0] as number, nodes[3] as number]);
    t.job.start();
    await waitFor(() => t.job.status.value !== null && t.job.status.value.done === t.job.status.value.total);
    const askedFirst = t.calls.filter((c) => c.stat === "CombinedDPS").flatMap((c) => c.indices);
    expect(askedFirst.filter((i) => i === nodes[0])).toHaveLength(1);
    expect(t.cache.lookup("CombinedDPS", nodes[0] as number, "t1")).toBeUndefined();
    expect(t.cache.noPowerFor("CombinedDPS", nodes[0] as number, "t1")).toBe(true);
  });

  it("does nothing while another request waits, while the page is hidden or the engine is not ready", async () => {
    const t = setup();
    t.idle = false;
    t.job.start();
    await new Promise((r) => setTimeout(r, 40));
    expect(t.calls).toHaveLength(0);
    t.idle = true;
    t.visible = false;
    await new Promise((r) => setTimeout(r, 40));
    expect(t.calls).toHaveLength(0);
    t.visible = true;
    t.ready = false;
    await new Promise((r) => setTimeout(r, 40));
    expect(t.calls).toHaveLength(0);
    t.ready = true;
    await waitFor(() => t.calls.length > 0);
  });

  it("goes back to calculating when the other request is done, one part at a time", async () => {
    const t = setup();
    t.job.start();
    await waitFor(() => t.calls.length >= 2);
    t.idle = false;
    await new Promise((r) => setTimeout(r, 20));
    const seen = t.calls.length;
    await new Promise((r) => setTimeout(r, 40));
    expect(t.calls.length).toBe(seen);
    t.idle = true;
    await waitFor(() => t.calls.length > seen);
  });

  it("starts again for a changed tree and keeps the old values as stale ones", async () => {
    const t = setup();
    t.job.start();
    await waitFor(() => t.job.status.value !== null && t.job.status.value.done === t.job.status.value.total);
    const node = priorNodes(graph, base)[0] as number;
    t.key = "t2";
    await waitFor(() => t.cache.lookup("CombinedDPS", node, "t2")?.fresh === true);
    expect(t.cache.coverage("t1", ["CombinedDPS"], [node]).stale).toBe(1);
  });
});

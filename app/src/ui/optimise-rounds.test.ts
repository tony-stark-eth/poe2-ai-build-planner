import { effect, signal } from "@preact/signals";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import type { NodePowerResult, Outcome } from "../engine/pool";
import type { NodeChange, PowerStat, Stats } from "../engine/protocol";
import type { FitAnswer } from "../engine/session";
import { statsOf } from "../optimizer/fake";
import type { EvaluationPool } from "../optimizer/pool-evaluator";
import { timings } from "../timings";
import { type BuildState, createBuild } from "../tree/build";
import { buildGraph } from "../tree/model";
import { createOptimise, MAX_ROUNDS } from "./optimise";

/** Five arms of an attribute node and a notable behind it; the class start has them all. */
const arms = [1, 2, 3, 4, 5];
const graph = buildGraph(
  makeTree({
    nodes: [
      { id: 1, start: [0], name: "START" },
      ...arms.flatMap((k) => [
        { id: 100 * k + 1, attribute: true },
        { id: 100 * k + 2, kind: "notable" as const },
      ]),
    ],
    edges: arms.flatMap((k): [number, number][] => [
      [1, 100 * k + 1],
      [100 * k + 1, 100 * k + 2],
    ]),
  }),
);

/**
 * Nodes are worth their id over ten. Once a fitted build is set as the frame, the node of each frame is worth 500 more: the
 * first frame's build values 202, the second one's 102 as well. That is what a changed fit does to a tree.
 */
class FramedPool implements EvaluationPool {
  size = 3;
  frames: (string | null)[] = [];
  /** While a frame is set, answers wait for this. */
  gateFramed: Promise<void> | null = null;
  private frameNo = 0;

  async evaluateMany(candidates: readonly NodeChange[]): Promise<Outcome<(Stats | null)[]>> {
    if (this.frameNo > 0 && this.gateFramed) await this.gateFramed;
    const bonus = (id: number): number =>
      (this.frameNo >= 1 && id === 202) || (this.frameNo >= 2 && id === 102) ? 500 : 0;
    return {
      status: "ok",
      value: candidates.map((c) => {
        const gain =
          c.add.reduce((a, b) => a + b / 10 + bonus(b), 0) -
          c.remove.reduce((a, b) => a + b / 10 + bonus(b), 0);
        return statsOf({ CombinedDPS: 100 + gain, TotalDPS: 100 + gain, TotalEHP: 100 });
      }),
    };
  }

  async nodePower(_stat: PowerStat, nodeIds?: readonly number[]): Promise<Outcome<NodePowerResult>> {
    const power: Record<string, number | null> = {};
    for (const id of nodeIds ?? []) power[String(id)] = id / 100;
    return {
      status: "ok",
      value: {
        base: statsOf({ CombinedDPS: 100, TotalDPS: 100, TotalEHP: 100 }),
        power,
        attributes: { strength: 1, dexterity: 1, intelligence: 1 },
      },
    };
  }

  async powerGroups(): Promise<Outcome<number[][]>> {
    return { status: "ok", value: [] };
  }

  setFrame = async (code: string | null): Promise<void> => {
    this.frames.push(code);
    if (code !== null) this.frameNo++;
    else this.frameNo = 0;
  };
}

/** Only the first two arms are worth anything: the other nodes change neither figure. */
class TwoArmsPool extends FramedPool {
  override async evaluateMany(candidates: readonly NodeChange[]): Promise<Outcome<(Stats | null)[]>> {
    const worth = (id: number): number => (id < 300 ? id / 10 : 0);
    return {
      status: "ok",
      value: candidates.map((c) => {
        const gain = c.add.reduce((a, b) => a + worth(b), 0) - c.remove.reduce((a, b) => a + worth(b), 0);
        return statsOf({ CombinedDPS: 100 + gain, TotalDPS: 100 + gain, TotalEHP: 100 });
      }),
    };
  }
}

/** The fits in the order they are asked for: the figure the checked tree gets and what the fit chose. */
interface Script {
  value: number;
  choice: string;
}

function setup(
  script: Script[],
  options: {
    screenChoice?: string | null;
    canRound?: boolean;
    setBack?: Promise<void>;
    pool?: FramedPool;
    free?: number;
  } = {},
) {
  const pool = options.pool ?? new FramedPool();
  if (options.setBack) {
    const record = pool.setFrame;
    const held = options.setBack;
    pool.setFrame = async (code: string | null) => {
      await record(code);
      if (code === null) await held;
    };
  }
  const build = signal<BuildState | null>(createBuild(0, 10));
  const applied: BuildState[] = [];
  let asked = 0;
  const fit = vi.fn(async (_state: BuildState): Promise<FitAnswer | null> => {
    const step = script[Math.min(asked, script.length - 1)] as Script;
    asked++;
    return {
      stats: statsOf({ CombinedDPS: step.value, TotalDPS: step.value, TotalEHP: 100 }),
      choice: step.choice,
      code: `fit-${asked}`,
    };
  });
  const optimise = createOptimise({
    graph: signal(graph),
    build,
    pool: () => pool,
    freePoints: signal(options.free ?? 5),
    freeAscendancyPoints: signal(0),
    outside: signal(new Set<number>()),
    fit,
    canRound: () => options.canRound ?? true,
    screenChoice: () => (options.screenChoice === undefined ? "screen" : options.screenChoice),
    setFrame: pool.setFrame,
    apply: (state) => {
      applied.push(state);
      build.value = state;
    },
  });
  return { optimise, pool, fit, build, applied };
}

const BUDGET = {
  evaluations: 300,
  priorNodes: 20,
  fallbackEvaluations: 0,
  secondEvaluations: 0,
  cleanupEvaluations: 60,
  safetyMs: 60_000,
};

const reaches = (o: ReturnType<typeof setup>["optimise"], phase: string) =>
  vi.waitFor(() => expect(o.phase.value).toBe(phase), { timeout: 8000 });

function begin(t: ReturnType<typeof setup>) {
  t.optimise.open();
  // the build has free points, so the player moves none by default; moving the search's own nodes needs the setting
  t.optimise.movable.value = 10;
  t.optimise.start({ budget: BUDGET });
}

describe("optimise in rounds", () => {
  beforeEach(() => {
    // the fake fit and the search differ on purpose: the check says so on the console
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("is one round when the fit chose what the build on screen has", async () => {
    const t = setup([{ value: 150, choice: "screen" }]);
    begin(t);
    expect(t.optimise.round.value).toEqual({ at: 1, of: MAX_ROUNDS });
    await reaches(t.optimise, "proposal");
    expect(t.fit).toHaveBeenCalledTimes(2); // the round's own check and the last pass's: it spends the one point no notable can use
    expect(t.pool.frames).toEqual([]);
    expect(timings.value.search?.rounds?.map((r) => [r.round, r.next, r.shown])).toEqual([
      [1, "fit repeated", true],
    ]);
    expect(t.optimise.proposal.value?.result.stats.TotalDPS).toBe(150);
  });

  it("searches again on the fitted build when the fit chose differently, and stops when the fit repeats", async () => {
    const t = setup([
      { value: 150, choice: "B" },
      { value: 600, choice: "B" },
    ]);
    begin(t);
    await reaches(t.optimise, "proposal");
    // the second round was calculated with the frame of the first fit and ended when its own fit chose the same
    expect(t.pool.frames).toEqual(["fit-1", null]);
    expect(t.fit).toHaveBeenCalledTimes(3);
    expect(timings.value.search?.rounds?.map((r) => [r.round, r.next, r.shown])).toEqual([
      [1, "next round", false],
      [2, "fit repeated", true],
    ]);
    const p = t.optimise.proposal.value;
    expect(p?.result.stats.TotalDPS).toBe(600);
    // from: the build on screen; to: the checked numbers of the shown round
    expect(p?.result.baseStats.TotalDPS).toBe(100);
    expect(p?.base).toBe(t.build.value);
    expect(p?.added.length).toBeGreaterThan(0);
    expect(p?.result.state.allocated.has(graph.indexById.get(202) as number)).toBe(true);
    expect(t.optimise.round.value).toEqual({ at: 2, of: MAX_ROUNDS });
  });

  it("shows the proposal before the helpers are set back", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const t = setup(
      [
        { value: 150, choice: "B" },
        { value: 600, choice: "B" },
      ],
      { setBack: held },
    );
    begin(t);
    await reaches(t.optimise, "proposal");
    // the frame is gone at once, the helpers' set-back is still pending, and the proposal is on screen
    expect(t.pool.frames.at(-1)).toBeNull();
    expect(t.optimise.proposal.value?.result.stats.TotalDPS).toBe(600);
    release();
  });

  it("stops after three rounds", async () => {
    const t = setup([
      { value: 150, choice: "B" },
      { value: 600, choice: "C" },
      { value: 1100, choice: "D" },
      { value: 1000, choice: "E" },
    ]);
    begin(t);
    await reaches(t.optimise, "proposal");
    expect(t.fit).toHaveBeenCalledTimes(4);
    // the last pass (it fills the free points) takes the fit of the third round, the best one
    expect(t.pool.frames).toEqual(["fit-1", "fit-2", "fit-3", null]);
    expect(timings.value.search?.rounds?.map((r) => r.next)).toEqual([
      "next round",
      "next round",
      "three rounds",
    ]);
    expect(t.optimise.proposal.value?.result.stats.TotalDPS).toBe(1100);
  });

  it("spends the points no node with an effect can use in the last pass, also for the goal Both", async () => {
    for (const goal of ["damage", "balanced"] as const) {
      const t = setup([{ value: 150, choice: "screen" }], { pool: new TwoArmsPool(), free: 6 });
      t.optimise.open();
      t.optimise.movable.value = 10;
      t.optimise.goal.value = goal;
      t.optimise.start({ budget: BUDGET });
      await reaches(t.optimise, "proposal");
      const p = t.optimise.proposal.value;
      // the two arms with a value cost four of the six points; the other two go to an arm without an effect in the last pass
      const held = (id: number) => p?.result.state.allocated.has(graph.indexById.get(id) as number);
      expect([101, 102, 201, 202].every(held)).toBe(true);
      expect(p?.result.state.allocated.size).toBe(6);
      expect(p?.result.fill?.spent).toBe(2);
      // Both names no figure the points went to
      expect(p?.filled).toEqual(goal === "balanced" ? null : { points: 2, figure: "defence" });
    }
  });

  it("names the last pass as such: a round never prepares again after its check", async () => {
    const t = setup([{ value: 150, choice: "screen" }], { pool: new TwoArmsPool(), free: 6 });
    t.optimise.open();
    t.optimise.movable.value = 10;
    t.optimise.start({ budget: BUDGET });
    const seen: Array<{ at: number; last: boolean }> = [];
    const stop = effect(() => {
      const r = t.optimise.round.value;
      if (r) seen.push({ at: r.at, last: r.last === true });
    });
    await reaches(t.optimise, "proposal");
    stop();
    expect(seen.some((r) => r.last)).toBe(true);
    // the pass is one stretch: not a round again until the proposal is shown, and then it is the round's value as before
    const first = seen.findIndex((r) => r.last);
    const end = seen.map((r) => r.last).lastIndexOf(true);
    expect(seen.slice(first, end + 1).every((r) => r.last)).toBe(true);
    expect(seen.slice(0, first).every((r) => !r.last)).toBe(true);
  });

  it("shows the round with the best checked figure, and the earlier one on a tie", async () => {
    const worse = setup([
      { value: 300, choice: "B" },
      { value: 200, choice: "C" },
    ]);
    begin(worse);
    await reaches(worse.optimise, "proposal");
    expect(worse.optimise.proposal.value?.result.stats.TotalDPS).toBe(300);
    expect(timings.value.search?.rounds?.map((r) => [r.round, r.next, r.shown])).toEqual([
      [1, "next round", true],
      [2, expect.stringContaining("nothing better"), false],
    ]);
    expect(worse.pool.frames.at(-1)).toBeNull();

    const tie = setup([
      { value: 300, choice: "B" },
      { value: 300, choice: "C" },
    ]);
    begin(tie);
    await reaches(tie.optimise, "proposal");
    expect(timings.value.search?.rounds?.find((r) => r.shown)?.round).toBe(1);
  });

  it("goes in one round when the build cannot be fitted", async () => {
    const t = setup([{ value: 150, choice: "B" }], { canRound: false });
    begin(t);
    expect(t.optimise.round.value).toBeNull();
    await reaches(t.optimise, "proposal");
    expect(t.fit).toHaveBeenCalledTimes(1);
    expect(t.pool.frames).toEqual([]);
    expect(timings.value.search?.rounds).toBeUndefined();
  });

  it("is one round when the caller asks for none, and still checks the tree with the fit", async () => {
    const t = setup([
      { value: 150, choice: "B" },
      { value: 600, choice: "C" },
    ]);
    t.optimise.open();
    t.optimise.movable.value = 10;
    t.optimise.start({ budget: BUDGET, rounds: false });
    expect(t.optimise.round.value).toBeNull();
    await reaches(t.optimise, "proposal");
    expect(t.fit).toHaveBeenCalledTimes(1);
    expect(t.pool.frames).toEqual([]);
    expect(t.optimise.proposal.value?.result.stats.TotalDPS).toBe(150);
  });

  it("treats a screen build whose choice is not known as different", async () => {
    const t = setup(
      [
        { value: 150, choice: "B" },
        { value: 600, choice: "B" },
      ],
      { screenChoice: null },
    );
    begin(t);
    await reaches(t.optimise, "proposal");
    expect(t.fit).toHaveBeenCalledTimes(3);
  });

  it("cancels in a later round: the helpers go back to the build on screen and no proposal shows", async () => {
    const t = setup([
      { value: 150, choice: "B" },
      { value: 600, choice: "C" },
    ]);
    let open: () => void = () => {};
    t.pool.gateFramed = new Promise<void>((r) => {
      open = r;
    });
    begin(t);
    await vi.waitFor(() => expect(t.optimise.round.value?.at).toBe(2), { timeout: 8000 });
    t.optimise.cancel();
    expect(t.optimise.phase.value).toBe("setup");
    await vi.waitFor(() => expect(t.pool.frames.at(-1)).toBeNull());
    open();
    await new Promise((r) => setTimeout(r, 30));
    expect(t.optimise.phase.value).toBe("setup");
    expect(t.optimise.proposal.value).toBeNull();
    expect(t.build.value).toBe(t.build.peek());
  });

  it("stops in a later round and shows the best checked round so far", async () => {
    const t = setup([
      { value: 150, choice: "B" },
      { value: 600, choice: "C" },
    ]);
    t.pool.gateFramed = new Promise<void>(() => {});
    begin(t);
    await vi.waitFor(() => expect(t.optimise.round.value?.at).toBe(2), { timeout: 8000 });
    t.optimise.finish();
    await reaches(t.optimise, "proposal");
    // round 2 was not checked; the proposal is round 1's, checked
    expect(t.fit).toHaveBeenCalledTimes(1);
    expect(t.optimise.proposal.value?.result.stats.TotalDPS).toBe(150);
    expect(t.pool.frames.at(-1)).toBeNull();
    expect(timings.value.search?.rounds?.map((r) => [r.round, r.next, r.shown]).at(0)).toEqual([
      1,
      "next round",
      true,
    ]);
  });

  it("changes nothing on screen before Apply, and Apply takes the shown tree", async () => {
    const t = setup([
      { value: 150, choice: "B" },
      { value: 600, choice: "B" },
    ]);
    const before = t.build.value;
    begin(t);
    await reaches(t.optimise, "proposal");
    expect(t.build.value).toBe(before);
    expect(t.applied).toEqual([]);
    t.optimise.applyProposal();
    expect(t.applied).toHaveLength(1);
    expect(t.applied[0]?.allocated.has(graph.indexById.get(202) as number)).toBe(true);
  });
});

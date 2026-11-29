import { signal } from "@preact/signals";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDS, ix, makeWorld } from "../../tests/helpers/world";
import { createMemoryStore } from "../data/kv";
import { formatTimings, timings } from "../timings";
import { allocate, type BuildState, createBuild } from "../tree/build";
import { createHistory, type History, undo } from "../tree/history";
import type { SaveWays } from "../ui/game-file";
import { decodePobCode, encodePobCode } from "./pob-code";
import type { NewBuildCode, Outcome } from "./pool";
import {
  type BuildInfo,
  type ChosenCompanion,
  type ChosenSupport,
  type CreateBuildRequest,
  type GearTier,
  type PointsInfo,
  type RejectedCompanion,
  type SkillInfo,
  STAT_KEYS,
  type Stats,
  type TreeResult,
  type TreeSpec,
  type UncountedLine,
} from "./protocol";
import { createSession, mapBuildInfo, type NewEntry, type PoolLike, treeSpecOf } from "./session";

const graph = makeWorld();
const statsOf = (dps: number): Stats =>
  Object.fromEntries(STAT_KEYS.map((k) => [k, k === "TotalDPS" ? dps : 0])) as unknown as Stats;

const info = (over: Partial<BuildInfo> = {}): BuildInfo => ({
  className: "Alpha",
  ascendancyName: "",
  level: 50,
  nodes: [10, 11, 13],
  weaponSetNodes: {},
  attributeChoices: {},
  skillGroups: [
    { index: 1, label: "Fireball", enabled: true, skills: ["Fireball"] },
    { index: 2, label: "", enabled: true, skills: ["Frost", "Ice"] },
    { index: 3, label: "Off", enabled: false, skills: ["Nope"] },
  ],
  mainSkillGroup: 1,
  stats: statsOf(1000),
  points: { extra: 0, freeNodes: [] },
  ...over,
});

/** A pool that answers by script; `hold` keeps answers back until `release`. */
class FakePool implements PoolLike {
  loads: string[] = [];
  trees: TreeSpec[] = [];
  mains: number[] = [];
  exports = 0;
  build = info();
  failNext: string | null = null;
  unknown: number[] = [];
  points = { extra: 0, freeNodes: [] as number[] };
  private held: Array<() => void> = [];
  hold = false;
  private gate(): Promise<void> {
    if (!this.hold) return Promise.resolve();
    return new Promise((resolve) => this.held.push(resolve));
  }
  release(): void {
    for (const f of this.held.splice(0)) f();
  }
  async loadBuild(xml: string): Promise<Outcome<BuildInfo>> {
    this.loads.push(xml);
    await this.gate();
    return { status: "ok", value: this.build };
  }
  async setTree(tree: TreeSpec): Promise<Outcome<TreeResult>> {
    this.trees.push(tree);
    const n = this.trees.length;
    await this.gate();
    if (this.failNext) {
      const m = this.failNext;
      this.failNext = null;
      throw new Error(m);
    }
    // an older request is superseded when a newer one came in while it was held
    if (n !== this.trees.length) return { status: "superseded" };
    return {
      status: "ok",
      value: { stats: statsOf(tree.nodes.length * 100), unknownNodes: this.unknown, points: this.points },
    };
  }
  async setMainSkill(index: number): Promise<Outcome<Stats>> {
    this.mains.push(index);
    await this.gate();
    return { status: "ok", value: statsOf(index * 7) };
  }
  gameFiles = 0;
  async exportGameFile() {
    this.gameFiles++;
    return { json: '{"name":"x"}', fileName: "x [0.5].build" };
  }
  async exportBuild(): Promise<string> {
    this.exports++;
    return `<PathOfBuilding2 exported="${this.exports}"/>`;
  }
  skillList: SkillInfo[] = [
    {
      id: "a",
      name: "Alpha Strike",
      gemType: "Attack",
      tags: ["Melee"],
      weaponTypes: [],
      minLevel: 1,
      attribute: "str",
    },
  ];
  created: CreateBuildRequest[] = [];
  newCode: Promise<string> = encodePobCode(`<PathOfBuilding2><Build created="1"/></PathOfBuilding2>`);
  newBuildError: string | null = null;
  skillDisabled: string | null = null;
  skillsError: string | null = null;
  async listSkills(): Promise<SkillInfo[]> {
    if (this.skillsError) throw new Error(this.skillsError);
    return this.skillList;
  }
  usable: string[] = ["a"];
  usableError: string | null = null;
  async usableSkills(): Promise<string[]> {
    if (this.usableError) throw new Error(this.usableError);
    return this.usable;
  }
  uncountedLines: UncountedLine[] = [];
  uncountedError = false;
  async uncounted(): Promise<Outcome<UncountedLine[]>> {
    if (this.uncountedError) throw new Error("no uncounted");
    return { status: "ok", value: this.uncountedLines };
  }
  supports: ChosenSupport[] = [];
  async createBuildCode(request: CreateBuildRequest): Promise<Outcome<NewBuildCode>> {
    this.created.push(request);
    if (this.newBuildError) throw new Error(this.newBuildError);
    return {
      status: "ok",
      value: {
        code: await this.newCode,
        gear: [],
        gearTier:
          request.gear === false
            ? null
            : request.gear === undefined || request.gear === true
              ? "typical"
              : request.gear,
        supports: this.supports,
        ...(request.companions && {
          companions: this.companions,
          companionsRejected: this.rejectedAnswer,
          companionsExcluded: [],
        }),
        skillDisabled: this.skillDisabled,
      },
    };
  }
  excludes: string[][] = [];
  supportsAnswer: ChosenSupport[] = [];
  onlyIfBetter: boolean[] = [];
  changedAnswer: boolean | undefined;
  async setSupportsCode(
    exclude: string[],
    options?: { onlyIfBetter?: boolean },
  ): Promise<Outcome<NewBuildCode>> {
    this.excludes.push(exclude);
    this.onlyIfBetter.push(options?.onlyIfBetter === true);
    if (this.gearTierError) throw new Error(this.gearTierError);
    return {
      status: "ok",
      value: {
        code: await encodePobCode(
          `<PathOfBuilding2><Build created="1" supports="${exclude.join(",")}"/></PathOfBuilding2>`,
        ),
        gear: [],
        gearTier: null,
        level: this.gearLevel,
        supports: this.supportsAnswer,
        ...(this.changedAnswer !== undefined && { changed: this.changedAnswer }),
        skillDisabled: this.skillDisabled,
      },
    };
  }
  companions: ChosenCompanion[] = [];
  companionsAnswer: ChosenCompanion[] = [];
  rejectedAnswer: RejectedCompanion[] = [];
  companionExcludes: string[][] = [];
  async setCompanionsCode(exclude: string[]): Promise<Outcome<NewBuildCode>> {
    this.companionExcludes.push(exclude);
    if (this.gearTierError) throw new Error(this.gearTierError);
    return {
      status: "ok",
      value: {
        code: await encodePobCode(
          `<PathOfBuilding2><Build created="1" companions="${exclude.join(",")}"/></PathOfBuilding2>`,
        ),
        gear: [],
        gearTier: null,
        level: this.gearLevel,
        supports: this.supports,
        companions: this.companionsAnswer,
        companionsRejected: this.rejectedAnswer,
        companionsExcluded: exclude.map((id) => ({ id, name: `name of ${id}` })),
        skillDisabled: this.skillDisabled,
      },
    };
  }
  tiers: GearTier[] = [];
  gearLevel: number | undefined;
  gearTierError: string | null = null;
  async setGearTierCode(tier: GearTier): Promise<Outcome<NewBuildCode>> {
    this.tiers.push(tier);
    if (this.gearTierError) throw new Error(this.gearTierError);
    return {
      status: "ok",
      value: {
        code: await encodePobCode(`<PathOfBuilding2><Build created="1" tier="${tier}"/></PathOfBuilding2>`),
        gear: [],
        gearTier: tier,
        level: this.gearLevel,
        supports: this.supports,
        skillDisabled: this.skillDisabled,
      },
    };
  }
}

/** Where the test harness keeps the engine part (the library keys are the app's business). */
const LAST_IMPORT_KEY = "test:engine-keep";
const XML = "<PathOfBuilding2><Build/></PathOfBuilding2>";

function setup(
  options: { clipboard?: { writeText(t: string): Promise<void> } | undefined; saveWays?: SaveWays } = {},
) {
  const pool = new FakePool();
  const history = signal<History<BuildState> | null>(createHistory(createBuild(0, 100)));
  const weaponSets = signal<readonly ReadonlySet<number>[]>([]);
  const detached = signal<ReadonlySet<number>>(new Set());
  const detachedActive = signal(true);
  const points = signal<PointsInfo | null>(null);
  const store = createMemoryStore();
  const skillNames: Array<string | null | undefined> = [];
  const newEntry = vi.fn(async (_entry: NewEntry) => {});
  const starts: Array<(p: { done: number; total: number } | "start") => void> = [];
  let started = 0;
  const startPool = vi.fn(async (onProgress: (p: { done: number; total: number } | "start") => void) => {
    started++;
    starts.push(onProgress);
    onProgress({ done: 2, total: 5 });
    onProgress("start");
    return pool;
  });
  const session = createSession({
    graph: signal(graph),
    history,
    startPool,
    engineKeep: () => ({
      read: () => store.get(LAST_IMPORT_KEY),
      write: (value, skillName) => {
        skillNames.push(skillName);
        return store.put(LAST_IMPORT_KEY, value);
      },
    }),
    newEntry,
    weaponSets,
    detached,
    detachedActive,
    points,
    clipboard: options.clipboard,
    ...(options.saveWays && { saveWays: options.saveWays }),
    debounceMs: 60,
  });
  return {
    pool,
    history,
    weaponSets,
    detached,
    detachedActive,
    points,
    store,
    skillNames,
    newEntry,
    session,
    startPool,
    started: () => started,
  };
}

const code = () => encodePobCode(XML);
const present = (h: ReturnType<typeof setup>["history"]) => (h.value as History<BuildState>).present;
const edit = (h: ReturnType<typeof setup>["history"], id: number) => {
  const cur = h.value as History<BuildState>;
  h.value = {
    past: [...cur.past, cur.present],
    present: allocate(graph, cur.present, ix(graph, id)),
    future: [],
  };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("states", () => {
  it("is idle and starts nothing until the first import", async () => {
    const t = setup();
    expect(t.session.engine.value.kind).toBe("idle");
    expect(t.startPool).not.toHaveBeenCalled();
    expect(t.session.stats.value).toBeNull();
  });

  it("goes idle, starting, calculating, ready; the numbers are the engine's", async () => {
    const t = setup();
    const seen: string[] = [];
    const stop = t.session.engine.subscribe((s) => {
      if (seen.at(-1) !== s.kind) seen.push(s.kind);
    });
    t.pool.hold = true;
    const result = await t.session.importCode(await code());
    expect(result.error).toBeNull();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.session.engine.value.kind).toBe("calculating");
    t.pool.release();
    await result.done;
    stop();
    expect(seen).toEqual(["idle", "starting", "calculating", "ready"]);
    expect(t.session.stats.value?.TotalDPS).toBe(1000);
    expect(t.pool.loads).toEqual([XML]);
  });

  it("reports the loading of the files and then the start, which keeps the count", async () => {
    const t = setup();
    const kinds: string[] = [];
    t.session.engine.subscribe((s) => {
      if (s.kind === "starting") kinds.push(`${s.stage}:${s.done}/${s.total}`);
    });
    await (await t.session.importCode(await code())).done;
    expect(kinds).toEqual(["download:0/0", "download:2/5", "start:5/5"]);
  });

  it("shows a start failure with a retry that tries again", async () => {
    const t = setup();
    t.startPool.mockRejectedValueOnce(new Error("offline"));
    await (await t.session.importCode(await code())).done;
    expect(t.session.engine.value).toEqual({ kind: "error", message: "offline" });
    expect(t.session.notice.value).toContain("offline");
    t.session.retryLast();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.session.engine.value.kind).toBe("ready");
    expect(t.session.stats.value).not.toBeNull();
  });

  it("returns an error for a damaged code and stays idle", async () => {
    const t = setup();
    const r = await t.session.importCode("not a code!");
    expect(r.error).toMatch(/Base64|code/i);
    expect(t.session.engine.value.kind).toBe("idle");
    expect((await t.session.importCode("   ")).error).toMatch(/Paste/);
    expect(t.startPool).not.toHaveBeenCalled();
  });
});

describe("import mapping", () => {
  it("maps class, level, ids to indices and attribute choices; starts a fresh history", async () => {
    const t = setup();
    edit(t.history, IDS.a);
    t.pool.build = info({ nodes: [10, 11, 13, 14], attributeChoices: { "14": "intelligence" } });
    await (await t.session.importCode(await code())).done;
    const b = present(t.history);
    expect(b.level).toBe(50);
    expect([...b.allocated].map((i) => graph.nodes[i]?.id).sort((x, y) => (x ?? 0) - (y ?? 0))).toEqual([
      10, 11, 13, 14,
    ]);
    expect(b.attributes.get(ix(graph, 14))).toBe("intelligence");
    expect((t.history.value as History<BuildState>).past).toEqual([]);
    expect(t.session.extraNodes.value).toEqual([]);
    expect(t.session.notice.value).toBe("");
  });

  it("keeps detached nodes (shown, read-only) apart from nodes the tree cannot show, with one notice line", async () => {
    const t = setup();
    // 999: not in the tree; 60: mastery (not walkable); 40: ascendancy start (implied); 81: walkable, behind a placeholder
    t.pool.build = info({ nodes: [10, 11, 999, 60, 40, 81] });
    await (await t.session.importCode(await code())).done;
    expect(t.session.detachedNodes.value).toEqual([81]);
    expect(t.session.hiddenNodes.value).toEqual([60, 999]);
    expect(t.session.extraNodes.value).toEqual([81, 60, 999]);
    expect([...t.detached.value]).toEqual([ix(graph, 81)]);
    expect(t.session.notice.value).toBe(
      "1 node is allocated without a connection and cannot be edited yet. 2 nodes of this build are not shown on the tree.",
    );
    expect(t.pool.trees).toEqual([]);
    // the extra tree is not an edit
    expect(t.session.edited.value).toBe(false);
  });

  it("says nothing about hidden nodes when only detached ones exist", async () => {
    const t = setup();
    t.pool.build = info({ nodes: [10, 81, 61] });
    await (await t.session.importCode(await code())).done;
    expect(t.session.hiddenNodes.value).toEqual([]);
    expect(t.session.notice.value).toBe(
      "2 nodes are allocated without a connection and cannot be edited yet.",
    );
  });

  it("sends the extra nodes along with every setTree", async () => {
    const t = setup();
    t.pool.build = info({ nodes: [10, 999, 81] });
    await (await t.session.importCode(await code())).done;
    edit(t.history, IDS.b);
    await vi.advanceTimersByTimeAsync(60);
    await t.session.settled();
    expect(t.pool.trees).toHaveLength(1);
    expect(t.pool.trees[0]?.nodes).toEqual([10, 11, 81, 999]);
  });

  it("sends the weapon sets of the import with every setTree, so that an Undo gives a node its set back", async () => {
    const t = setup();
    t.pool.build = info({ nodes: [10, 11, 81], weaponSetNodes: { "1": [10], "2": [11] } });
    await (await t.session.importCode(await code())).done;
    edit(t.history, IDS.keystone);
    await vi.advanceTimersByTimeAsync(60);
    await t.session.settled();
    expect(t.pool.trees.at(-1)?.weaponSetNodes).toEqual({ "1": [10], "2": [11] });
    t.history.value = undo(t.history.value as History<BuildState>);
    await vi.advanceTimersByTimeAsync(60);
    await t.session.settled();
    expect(t.pool.trees.at(-1)?.weaponSetNodes).toEqual({ "1": [10], "2": [11] });

    // a build that no longer derives from the import (class change, Reset) does not claim the sets
    t.detachedActive.value = false;
    await vi.advanceTimersByTimeAsync(60);
    await t.session.settled();
    expect(t.pool.trees.at(-1)?.weaponSetNodes).toBeUndefined();
  });

  it("sends no weapon sets when the build has none", async () => {
    const t = setup();
    await (await t.session.importCode(await code())).done;
    edit(t.history, IDS.keystone);
    await vi.advanceTimersByTimeAsync(60);
    await t.session.settled();
    expect(t.pool.trees.at(-1)).not.toHaveProperty("weaponSetNodes");
  });

  it("says so when the ascendancy or the class is not in the tree", () => {
    const m = mapBuildInfo(graph, info({ ascendancyName: "Nobody" }));
    expect("error" in m ? [] : m.warnings).toEqual(["The ascendancy Nobody is not available in this tree."]);
    expect(mapBuildInfo(graph, info({ className: "Nobody" }))).toHaveProperty("error");
  });

  it("maps the weapon sets to indices for the point counter and carries the ids unchanged", async () => {
    const t = setup();
    t.pool.build = info({ nodes: [10, 11, 13], weaponSetNodes: { "1": [10, 11], "2": [13, 999] } });
    await (await t.session.importCode(await code())).done;
    expect(t.session.weaponSetNodes.value).toEqual({ "1": [10, 11], "2": [13, 999] });
    expect(t.weaponSets.value.map((s) => [...s].map((i) => graph.nodes[i]?.id))).toEqual([[10, 11], [13]]);
  });
});

describe("points from the engine", () => {
  it("hands over the answer of the import and of every setTree; the last value stays while one is pending", async () => {
    const t = setup();
    expect(t.points.value).toBeNull();
    t.pool.build = info({ points: { extra: 2, freeNodes: [16] } });
    await (await t.session.importCode(await code())).done;
    expect(t.points.value).toEqual({ extra: 2, freeNodes: [16] });
    t.pool.points = { extra: 3, freeNodes: [] };
    t.pool.hold = true;
    edit(t.history, IDS.keystone);
    await vi.advanceTimersByTimeAsync(60);
    expect(t.session.engine.value.kind).toBe("calculating");
    expect(t.points.value).toEqual({ extra: 2, freeNodes: [16] });
    t.pool.hold = false;
    t.pool.release();
    await t.session.settled();
    expect(t.points.value).toEqual({ extra: 3, freeNodes: [] });
  });
});

describe("detached nodes after a class change or Reset", () => {
  it("drop out of the notice and the setTree while inactive, and come back with the undo", async () => {
    const t = setup();
    t.pool.build = info({ nodes: [10, 11, 81, 999] });
    await (await t.session.importCode(await code())).done;
    expect(t.session.notice.value).toContain("1 node is allocated without a connection");
    expect(t.session.extraNodes.value).toEqual([81, 999]);

    t.detachedActive.value = false;
    expect(t.session.notice.value).toBe("");
    expect(t.session.extraNodes.value).toEqual([]);
    await vi.advanceTimersByTimeAsync(60);
    await t.session.settled();
    expect(t.pool.trees.at(-1)?.nodes).toEqual([10, 11]);

    t.detachedActive.value = true;
    await vi.advanceTimersByTimeAsync(60);
    await t.session.settled();
    expect(t.pool.trees.at(-1)?.nodes).toEqual([10, 11, 81, 999]);
    expect(t.session.edited.value).toBe(false);
  });

  it("a restored build of another class does not get the detached nodes", async () => {
    const t = setup();
    await t.store.put(LAST_IMPORT_KEY, { version: 1, xml: XML, code: "c" });
    t.pool.build = info({ nodes: [10, 81] });
    t.history.value = createHistory(allocate(graph, createBuild(1, 50), ix(graph, 20)));
    await t.session.resume();
    await vi.advanceTimersByTimeAsync(60);
    await t.session.settled();
    expect(t.session.extraNodes.value).toEqual([]);
    expect([...t.detached.value]).toEqual([]);
    expect(t.session.notice.value).toBe("");
  });
});

describe("sync", () => {
  it("sends no setTree right after the import", async () => {
    const t = setup();
    await (await t.session.importCode(await code())).done;
    await vi.advanceTimersByTimeAsync(500);
    expect(t.pool.trees).toEqual([]);
    expect(t.session.stats.value?.TotalDPS).toBe(1000);
  });

  it("debounces changes by 60 ms and sends the newest tree only", async () => {
    const t = setup();
    await (await t.session.importCode(await code())).done;
    edit(t.history, IDS.keystone);
    await vi.advanceTimersByTimeAsync(40);
    edit(t.history, IDS.attribute);
    await vi.advanceTimersByTimeAsync(40);
    expect(t.pool.trees).toEqual([]);
    await vi.advanceTimersByTimeAsync(30);
    await t.session.settled();
    expect(t.pool.trees).toHaveLength(1);
    expect(t.pool.trees[0]?.nodes).toEqual([10, 11, 12, 13, 14]);
    expect(t.pool.trees[0]?.className).toBe("Alpha");
    expect(t.session.stats.value?.TotalDPS).toBe(500);
    expect(t.session.engine.value.kind).toBe("ready");
  });

  it("dims (calculating) while the engine works and keeps the old numbers", async () => {
    const t = setup();
    await (await t.session.importCode(await code())).done;
    t.pool.hold = true;
    edit(t.history, IDS.keystone);
    await vi.advanceTimersByTimeAsync(60);
    expect(t.session.engine.value.kind).toBe("calculating");
    expect(t.session.stats.value?.TotalDPS).toBe(1000);
    t.pool.hold = false;
    t.pool.release();
    await t.session.settled();
    expect(t.session.engine.value.kind).toBe("ready");
  });

  it("ignores an answer that a newer request superseded; the newest counts", async () => {
    const t = setup();
    await (await t.session.importCode(await code())).done;
    t.pool.hold = true;
    edit(t.history, IDS.keystone);
    await vi.advanceTimersByTimeAsync(60);
    edit(t.history, IDS.attribute);
    await vi.advanceTimersByTimeAsync(60);
    expect(t.pool.trees).toHaveLength(2);
    t.pool.release();
    await t.session.settled();
    expect(t.session.stats.value?.TotalDPS).toBe(500);
  });

  it("sends the original tree again after undo, and counts unknown nodes in the notice", async () => {
    const t = setup();
    await (await t.session.importCode(await code())).done;
    edit(t.history, IDS.keystone);
    await vi.advanceTimersByTimeAsync(60);
    await t.session.settled();
    t.pool.unknown = [5, 6];
    t.history.value = undo(t.history.value as History<BuildState>);
    await vi.advanceTimersByTimeAsync(60);
    await t.session.settled();
    expect(t.pool.trees).toHaveLength(2);
    expect(t.pool.trees[1]?.nodes).toEqual([10, 11, 13]);
    expect(t.session.notice.value).toBe("2 nodes are unknown to Path of Building 2.");
  });

  it("shows a failed calculation in the notice, keeps the old numbers, and retries", async () => {
    const t = setup();
    await (await t.session.importCode(await code())).done;
    t.pool.failNext = "calculation timed out";
    edit(t.history, IDS.keystone);
    await vi.advanceTimersByTimeAsync(60);
    await t.session.settled();
    expect(t.session.engine.value).toEqual({ kind: "error", message: "calculation timed out" });
    expect(t.session.notice.value).toContain("calculation timed out");
    expect(t.session.stats.value?.TotalDPS).toBe(1000);
    t.session.retryLast();
    await vi.advanceTimersByTimeAsync(0);
    await t.session.settled();
    expect(t.session.engine.value.kind).toBe("ready");
    expect(t.session.stats.value?.TotalDPS).toBe(400);
  });

  it("shows the new main skill at once, dims until the engine answers", async () => {
    const t = setup();
    await (await t.session.importCode(await code())).done;
    t.pool.hold = true;
    const pending = t.session.chooseMainSkill(2);
    expect(t.session.mainSkill.value).toBe(2);
    expect(t.session.engine.value.kind).toBe("calculating");
    expect(t.session.stats.value?.TotalDPS).toBe(1000);
    t.pool.release();
    await pending;
    expect(t.pool.mains).toEqual([2]);
    expect(t.session.stats.value?.TotalDPS).toBe(14);
    expect(t.session.engine.value.kind).toBe("ready");
    expect(t.session.edited.value).toBe(true);
  });

  it("switches the main skill back and says why when the engine fails", async () => {
    const t = setup();
    await (await t.session.importCode(await code())).done;
    t.pool.setMainSkill = async () => {
      throw new Error("no such skill");
    };
    await t.session.chooseMainSkill(2);
    expect(t.session.mainSkill.value).toBe(1);
    expect(t.session.stats.value?.TotalDPS).toBe(1000);
    expect(t.session.notice.value).toContain("no such skill");
    expect(t.session.edited.value).toBe(false);
  });
});

describe("copy code", () => {
  const clip = () => {
    const written: string[] = [];
    return { written, writeText: async (s: string) => void written.push(s) };
  };

  it("copies the code as pasted when nothing was edited", async () => {
    const c = clip();
    const t = setup({ clipboard: c });
    const original = await code();
    await (await t.session.importCode(` ${original}\n`)).done;
    expect(t.session.edited.value).toBe(false);
    await t.session.copyCode();
    expect(c.written).toEqual([original]);
    expect(t.pool.exports).toBe(0);
    expect(t.session.copyState.value).toBe("copied");
    await vi.advanceTimersByTimeAsync(2100);
    expect(t.session.copyState.value).toBe("idle");
  });

  it("copies what the engine exports after an edit, sending a pending change first", async () => {
    const c = clip();
    const t = setup({ clipboard: c });
    await (await t.session.importCode(await code())).done;
    edit(t.history, IDS.keystone);
    expect(t.session.edited.value).toBe(true);
    await t.session.copyCode();
    expect(t.pool.trees).toHaveLength(1);
    expect(t.pool.exports).toBe(1);
    expect(await decodePobCode(c.written[0] as string)).toBe('<PathOfBuilding2 exported="1"/>');
  });

  it("hands the game file to the way the app gives, sending a pending change first", async () => {
    const download = vi.fn();
    const t = setup({ saveWays: { download } });
    await (await t.session.importCode(await code())).done;
    edit(t.history, IDS.keystone);
    await t.session.exportForGame();
    expect(t.pool.trees).toHaveLength(1);
    expect(t.pool.gameFiles).toBe(1);
    expect(download).toHaveBeenCalledWith("x [0.5].build", '{"name":"x"}');
    expect(t.session.gameFileState.value).toBe("saved");
  });

  it("puts the game file on the clipboard when no way to save is left, and says when nothing worked", async () => {
    const c = clip();
    const t = setup({ clipboard: c });
    await (await t.session.importCode(await code())).done;
    await t.session.exportForGame();
    expect(c.written).toEqual(['{"name":"x"}']);
    expect(t.session.gameFileState.value).toBe("copied");
    const none = setup();
    await (await none.session.importCode(await code())).done;
    await none.session.exportForGame();
    expect(none.session.gameFileState.value).toBe("failed");
  });

  it("treats an edit that was undone as unedited", async () => {
    const t = setup({ clipboard: clip() });
    await (await t.session.importCode(await code())).done;
    edit(t.history, IDS.keystone);
    t.history.value = undo(t.history.value as History<BuildState>);
    expect(t.session.edited.value).toBe(false);
  });

  it("shows the code in a read-only box when the clipboard refuses", async () => {
    const t = setup({
      clipboard: {
        writeText: async () => {
          throw new Error("denied");
        },
      },
    });
    const original = await code();
    await (await t.session.importCode(original)).done;
    await t.session.copyCode();
    expect(t.session.copyState.value).toBe("fallback");
    expect(t.session.fallbackCode.value).toBe(original);
    t.session.closeFallback();
    expect(t.session.fallbackCode.value).toBe("");
  });
});

describe("resume", () => {
  it("does nothing without a stored import, so nothing starts", async () => {
    const t = setup();
    await t.session.resume();
    expect(t.startPool).not.toHaveBeenCalled();
  });

  it("remembers the import and loads it on the next start, keeping the saved build", async () => {
    const first = setup();
    const original = await code();
    await (await first.session.importCode(original)).done;
    const stored = await first.store.get<{ xml: string; code: string }>(LAST_IMPORT_KEY);
    expect(stored).toMatchObject({ xml: XML, code: original });

    // next start: the app restored a build that the user edited after the import
    const next = setup();
    await next.store.put(LAST_IMPORT_KEY, stored);
    next.history.value = createHistory(allocate(graph, createBuild(0, 50), ix(graph, IDS.keystone)));
    await next.session.resume();
    await vi.advanceTimersByTimeAsync(60);
    await next.session.settled();
    expect(next.pool.loads).toEqual([XML]);
    expect(next.pool.trees).toHaveLength(1);
    expect(next.pool.trees[0]?.nodes).toEqual([10, 11, 12]);
    expect(next.session.edited.value).toBe(true);
  });

  it("adopts the imported build when nothing is allocated", async () => {
    const t = setup();
    await t.store.put(LAST_IMPORT_KEY, { version: 1, xml: XML, code: "c" });
    await t.session.resume();
    expect(present(t.history).allocated.size).toBe(3);
    expect(t.pool.trees).toEqual([]);
  });
});

describe("tree spec", () => {
  it("lists ids sorted, then extra nodes, with attribute choices by id", () => {
    let b = allocate(graph, createBuild(0, 77), ix(graph, IDS.attribute));
    b = { ...b, attributes: new Map([[ix(graph, IDS.attribute), "dexterity"]]) };
    const spec = treeSpecOf(graph, b, [999]);
    expect(spec).toEqual({
      className: "Alpha",
      ascendancyName: "",
      level: 77,
      nodes: [10, 11, 13, 14, 999],
      attributeChoices: { "14": "dexterity" },
    });
  });
});

describe("new build", () => {
  const request: CreateBuildRequest = { className: "Alpha", level: 42, skill: "a" };

  it("lists the skills, starting the engine; an engine without the method says so", async () => {
    const t = setup();
    expect(await t.session.skills()).toEqual({ skills: t.pool.skillList });
    expect(t.started()).toBe(1);
    expect(t.session.engine.value.kind).toBe("idle");
    const bare = setup();
    (bare.pool as { listSkills?: unknown }).listSkills = undefined;
    expect(await bare.session.skills()).toEqual({ error: "This engine cannot list skills." });
  });

  it("imports the made build, closes the dialog and remembers the assumed gear", async () => {
    const t = setup();
    t.session.newBuildOpen.value = true;
    const result = await t.session.createBuild(request);
    expect(result.error).toBeNull();
    await result.done;
    expect(t.pool.created).toEqual([request]);
    expect(t.pool.loads).toEqual([`<PathOfBuilding2><Build created="1"/></PathOfBuilding2>`]);
    expect(t.session.newBuildOpen.value).toBe(false);
    expect(t.session.hasBuild.value).toBe(true);
    expect(t.session.assumedGear.value).toEqual({ level: 42, tier: "typical", supports: [], excluded: [] });
    expect(await t.store.get(LAST_IMPORT_KEY)).toMatchObject({ assumed: { level: 42 } });
  });

  it("keeps the assumed gear over a resume, and a pasted import clears it", async () => {
    const first = setup();
    first.pool.supports = [{ id: "AlphaId", name: "Alpha Support", tier: 1 }];
    await (await first.session.createBuild(request)).done;
    const stored = await first.store.get(LAST_IMPORT_KEY);
    const next = setup();
    await next.store.put(LAST_IMPORT_KEY, stored);
    await next.session.resume();
    expect(next.session.assumedGear.value).toEqual({
      level: 42,
      tier: "typical",
      supports: [{ id: "AlphaId", name: "Alpha Support", tier: 1 }],
      excluded: [],
    });
    await (await next.session.importCode(await code())).done;
    expect(next.session.assumedGear.value).toBeNull();
    expect(await next.store.get(LAST_IMPORT_KEY)).not.toHaveProperty("assumed");
  });

  it("assumes the tier the request asked for, and keeps it over a resume", async () => {
    const first = setup();
    await (await first.session.createBuild({ ...request, gear: "strong" })).done;
    expect(first.pool.created).toEqual([{ ...request, gear: "strong" }]);
    expect(first.session.assumedGear.value).toMatchObject({ tier: "strong" });
    const next = setup();
    await next.store.put(LAST_IMPORT_KEY, await first.store.get(LAST_IMPORT_KEY));
    await next.session.resume();
    expect(next.session.assumedGear.value).toMatchObject({ tier: "strong" });
  });

  it("reads a build saved before the tiers existed as typical", async () => {
    const t = setup();
    await t.store.put(LAST_IMPORT_KEY, {
      version: 1,
      xml: XML,
      code: await code(),
      assumed: { level: 30, supports: [] },
    });
    await t.session.resume();
    expect(t.session.assumedGear.value).toEqual({ level: 30, tier: "typical", supports: [], excluded: [] });
  });

  it("switches the gear tier: imports the answer, keeps the tree and remembers the tier", async () => {
    const t = setup();
    await (await t.session.createBuild(request)).done;
    edit(t.history, IDS.a);
    const tree = present(t.history);
    const loads = t.pool.loads.length;
    const result = await t.session.setGearTier("strong");
    expect(result).toEqual({ error: null });
    expect(t.pool.tiers).toEqual(["strong"]);
    expect(t.pool.loads).toHaveLength(loads + 1);
    expect(t.pool.loads.at(-1)).toContain('tier="strong"');
    expect(t.session.assumedGear.value).toEqual({ level: 42, tier: "strong", supports: [], excluded: [] });
    expect(await t.store.get(LAST_IMPORT_KEY)).toMatchObject({ assumed: { level: 42, tier: "strong" } });
    // the undo history and the tree on screen stay
    expect(present(t.history)).toBe(tree);
    expect((t.history.value as History<BuildState>).past.length).toBeGreaterThan(0);
    expect(t.session.engine.value.kind).toBe("ready");
    // the tier it already has asks nothing
    await t.session.setGearTier("strong");
    expect(t.pool.tiers).toEqual(["strong"]);
  });

  it("takes the level of the gear from the engine's answer when the level changed after creation", async () => {
    const t = setup();
    await (await t.session.createBuild(request)).done;
    t.pool.gearLevel = 77;
    await t.session.setGearTier("strong");
    expect(t.session.assumedGear.value).toEqual({ level: 77, tier: "strong", supports: [], excluded: [] });
    expect(await t.store.get(LAST_IMPORT_KEY)).toMatchObject({ assumed: { level: 77 } });
  });

  it("leaves a support gem out, chooses again and remembers who was left out", async () => {
    const t = setup();
    t.pool.supports = [
      { id: "A", name: "Alpha Support", tier: 1 },
      { id: "B", name: "Beta Support", tier: 2 },
    ];
    await (await t.session.createBuild(request)).done;
    edit(t.history, IDS.a);
    const tree = present(t.history);
    t.pool.supportsAnswer = [
      { id: "B", name: "Beta Support", tier: 2 },
      { id: "C", name: "Gamma Support", tier: 1 },
    ];
    expect(await t.session.setSupports(["A"])).toEqual({ error: null });
    expect(t.pool.excludes).toEqual([["A"]]);
    expect(t.session.assumedGear.value).toEqual({
      level: 42,
      tier: "typical",
      supports: t.pool.supportsAnswer,
      excluded: [{ id: "A", name: "Alpha Support" }],
    });
    expect(present(t.history)).toBe(tree);
    expect(await t.store.get(LAST_IMPORT_KEY)).toMatchObject({
      assumed: { excluded: [{ id: "A", name: "Alpha Support" }] },
    });
    // taking it back asks again with an empty list; a gear tier switch keeps both lists
    t.pool.supportsAnswer = t.pool.supports;
    await t.session.setGearTier("strong");
    expect(t.session.assumedGear.value).toMatchObject({
      tier: "strong",
      supports: [
        { id: "B", name: "Beta Support", tier: 2 },
        { id: "C", name: "Gamma Support", tier: 1 },
      ],
      excluded: [{ id: "A", name: "Alpha Support" }],
    });
    await t.session.setSupports([]);
    expect(t.pool.excludes.at(-1)).toEqual([]);
    expect(t.session.assumedGear.value).toMatchObject({ excluded: [], supports: t.pool.supports });
  });

  describe("picking the support gems again after an applied proposal", () => {
    const madeBuild = async () => {
      const t = setup();
      t.pool.supports = [
        { id: "A", name: "Alpha Support", tier: 1 },
        { id: "B", name: "Beta Support", tier: 1 },
      ];
      await (await t.session.createBuild(request)).done;
      return t;
    };

    it("asks once with onlyIfBetter and the left-out gems, and shows the marker when the gems changed", async () => {
      const t = await madeBuild();
      await t.session.setSupports(["B"]);
      const tree = present(t.history);
      t.pool.supportsAnswer = [{ id: "C", name: "Gamma Support", tier: 1 }];
      t.pool.changedAnswer = true;
      await t.session.repickSupports();
      expect(t.pool.excludes.at(-1)).toEqual(["B"]);
      expect(t.pool.onlyIfBetter.at(-1)).toBe(true);
      expect(t.session.assumedGear.value).toMatchObject({
        supports: [{ id: "C", name: "Gamma Support", tier: 1 }],
        excluded: [{ id: "B", name: "Beta Support" }],
        repicked: true,
      });
      expect(present(t.history)).toBe(tree);
      expect(t.session.repickError.value).toBe("");
      // a change of the tree takes the marker away, and so does a change of the tier or of the gems
      // the first node of the world that connects to the build and is not in it yet
      const was = present(t.history);
      for (const id of Object.values(IDS)) {
        if (present(t.history) === was) edit(t.history, id);
      }
      expect(present(t.history)).not.toBe(was);
      await vi.advanceTimersByTimeAsync(100);
      expect(t.session.assumedGear.value?.repicked).toBeUndefined();
    });

    it("keeps everything and imports nothing when the engine says the gems did not change", async () => {
      const t = await madeBuild();
      const loads = t.pool.loads.length;
      const before = t.session.assumedGear.value;
      t.pool.changedAnswer = false;
      await t.session.repickSupports();
      expect(t.pool.excludes).toHaveLength(1);
      expect(t.pool.loads).toHaveLength(loads);
      expect(t.session.assumedGear.value).toEqual(before);
      expect(t.session.engine.value.kind).toBe("ready");
    });

    it("clears the marker with a gear tier switch or another support change", async () => {
      const t = await madeBuild();
      t.pool.supportsAnswer = [{ id: "C", name: "Gamma Support", tier: 1 }];
      t.pool.changedAnswer = true;
      await t.session.repickSupports();
      expect(t.session.assumedGear.value?.repicked).toBe(true);
      await t.session.setGearTier("strong");
      expect(t.session.assumedGear.value?.repicked).toBeUndefined();
      await t.session.repickSupports();
      expect(t.session.assumedGear.value?.repicked).toBe(true);
      await t.session.setSupports(["C"]);
      expect(t.session.assumedGear.value?.repicked).toBeUndefined();
    });

    it("does nothing for a build without assumed gear, or with gems that have no ids", async () => {
      const t = setup();
      await (await t.session.importCode(await code())).done;
      await t.session.repickSupports();
      expect(t.pool.excludes).toEqual([]);
      await t.store.put(LAST_IMPORT_KEY, {
        version: 1,
        xml: XML,
        code: await code(),
        assumed: { level: 30, tier: "strong", supports: [{ name: "Old Support", tier: 1 }] },
      });
      const old = setup();
      await old.store.put(LAST_IMPORT_KEY, await t.store.get(LAST_IMPORT_KEY));
      await old.session.resume();
      await old.session.repickSupports();
      expect(old.pool.excludes).toEqual([]);
    });

    it("keeps the tree and the gems and tells the error", async () => {
      const t = await madeBuild();
      edit(t.history, IDS.a);
      const tree = present(t.history);
      const before = t.session.assumedGear.value;
      t.pool.gearTierError = "The support gems could not be chosen again.";
      await t.session.repickSupports();
      expect(t.session.repickError.value).toBe("The support gems could not be chosen again.");
      expect(present(t.history)).toBe(tree);
      expect(t.session.assumedGear.value).toEqual(before);
      expect(t.session.engine.value.kind).toBe("ready");
    });
  });

  it("keeps the names of gems left out earlier, takes the level from the engine and survives a resume", async () => {
    const t = setup();
    t.pool.supports = [
      { id: "A", name: "Alpha Support", tier: 1 },
      { id: "B", name: "Beta Support", tier: 1 },
    ];
    await (await t.session.createBuild(request)).done;
    t.pool.supportsAnswer = [{ id: "B", name: "Beta Support", tier: 1 }];
    await t.session.setSupports(["A"]);
    t.pool.supportsAnswer = [];
    t.pool.gearLevel = 55;
    await t.session.setSupports(["A", "B"]);
    expect(t.session.assumedGear.value).toEqual({
      level: 55,
      tier: "typical",
      supports: [],
      excluded: [
        { id: "A", name: "Alpha Support" },
        { id: "B", name: "Beta Support" },
      ],
    });
    const next = setup();
    await next.store.put(LAST_IMPORT_KEY, await t.store.get(LAST_IMPORT_KEY));
    await next.session.resume();
    expect(next.session.assumedGear.value).toEqual(t.session.assumedGear.value);
  });

  it("reads a build saved without ids or left-out gems", async () => {
    const t = setup();
    await t.store.put(LAST_IMPORT_KEY, {
      version: 1,
      xml: XML,
      code: await code(),
      assumed: { level: 30, tier: "strong", supports: [{ name: "Old Support", tier: 1 }] },
    });
    await t.session.resume();
    expect(t.session.assumedGear.value).toEqual({
      level: 30,
      tier: "strong",
      supports: [{ id: "", name: "Old Support", tier: 1 }],
      excluded: [],
    });
  });

  it("shows the engine's refusal for supports and keeps what is assumed", async () => {
    const t = setup();
    t.pool.supports = [{ id: "A", name: "Alpha Support", tier: 1 }];
    await (await t.session.createBuild(request)).done;
    t.pool.gearTierError =
      "This build has its own items; only the gear that was assumed for a new build can be changed.";
    const result = await t.session.setSupports(["A"]);
    expect(result.error).toMatch(/own items/);
    expect(t.session.assumedGear.value).toMatchObject({ supports: t.pool.supports, excluded: [] });
    expect(t.session.engine.value.kind).toBe("ready");
  });

  it("says what the engine refused and keeps the tier", async () => {
    const t = setup();
    await (await t.session.createBuild(request)).done;
    t.pool.gearTierError =
      "This build has its own items; only the gear that was assumed for a new build can be changed.";
    const result = await t.session.setGearTier("starter");
    expect(result.error).toMatch(/own items/);
    expect(t.session.assumedGear.value).toMatchObject({ tier: "typical" });
    expect(t.session.engine.value.kind).toBe("ready");
  });

  it("changes no gear on a build that was not made by New build", async () => {
    const t = setup();
    await (await t.session.importCode(await code())).done;
    const result = await t.session.setGearTier("strong");
    expect(result.error).toMatch(/no assumed gear/);
    expect(t.pool.tiers).toEqual([]);
  });

  it("reports an engine error and imports nothing", async () => {
    const t = setup();
    t.pool.newBuildError = "no gem\nstack traceback:\n\t[C]: in function 'error'";
    t.session.newBuildOpen.value = true;
    const result = await t.session.createBuild(request);
    expect(result.error).toBe("no gem");
    expect(t.pool.loads).toEqual([]);
    expect(t.session.newBuildOpen.value).toBe(true);
    expect(t.session.assumedGear.value).toBeNull();
  });

  it("reports a skill the engine could not enable and imports nothing", async () => {
    const t = setup();
    t.pool.skillDisabled = "needs a bow";
    const result = await t.session.createBuild(request);
    expect(result.error).toBe("This skill cannot be used: needs a bow");
    expect(t.pool.loads).toEqual([]);
  });
});

describe("uncounted lines", () => {
  const line: UncountedLine = { source: "node", name: "Notable", line: "Frobnicates the quux" };

  it("holds what the engine did not count after an import and after an edit", async () => {
    const t = setup();
    t.pool.uncountedLines = [line];
    expect(t.session.uncounted.value).toEqual([]);
    await (await t.session.importCode(await code())).done;
    await vi.waitFor(() => expect(t.session.uncounted.value).toEqual([line]));
    t.pool.uncountedLines = [];
    edit(t.history, IDS.keystone);
    await vi.advanceTimersByTimeAsync(60);
    await t.session.settled();
    await vi.waitFor(() => expect(t.session.uncounted.value).toEqual([]));
  });

  it("stays empty when the engine cannot say or fails", async () => {
    const t = setup();
    t.pool.uncountedError = true;
    await (await t.session.importCode(await code())).done;
    expect(t.session.uncounted.value).toEqual([]);
    expect(t.session.engine.value.kind).toBe("ready");
    const bare = setup();
    (bare.pool as { uncounted?: unknown }).uncounted = undefined;
    await (await bare.session.importCode(await code())).done;
    expect(bare.session.uncounted.value).toEqual([]);
  });
});

describe("usable skills", () => {
  it("hands out the ids and the time it took, starting the engine", async () => {
    const t = setup();
    t.pool.usable = ["a", "b"];
    const r = await t.session.usableSkills();
    expect("ids" in r && [...r.ids]).toEqual(["a", "b"]);
    expect(t.started()).toBe(1);
    expect(t.session.engine.value.kind).toBe("idle");
  });

  it("shows a sentence for a Lua error of the skills and keeps the raw text for the Debug panel", async () => {
    const t = setup();
    const raw = '[string "api.lua"]:41: attempt to index nil\nstack traceback:\n\t[C]: in ?';
    t.pool.skillsError = raw;
    expect(await t.session.skills()).toEqual({
      error: "The skills of this build could not be read. Try importing it again.",
    });
    expect(timings.value.problem).toEqual({ what: "skills", text: raw });
    expect(
      formatTimings(timings.value, {
        treeData: null,
        device: { userAgent: "", cores: null, memoryGb: null, viewport: "", pixelRatio: 1 },
        engine: null,
      }),
    ).toContain("last problem: skills: ");
  });

  it("gives an error text when the engine fails or cannot say", async () => {
    const t = setup();
    t.pool.usableError = "no calc";
    expect(await t.session.usableSkills()).toEqual({ error: "no calc" });
    const bare = setup();
    (bare.pool as { usableSkills?: unknown }).usableSkills = undefined;
    expect(await bare.session.usableSkills()).toEqual({
      error: "This engine cannot say which skills are usable.",
    });
  });
});

describe("the main skill is stored with the build", () => {
  it("stores the choice and the skill's name, and restores it on the next start", async () => {
    const first = setup();
    await (await first.session.importCode(await code())).done;
    expect(first.skillNames.at(-1)).toBe("Fireball");
    await first.session.chooseMainSkill(2);
    expect(first.session.mainSkill.value).toBe(2);
    expect(await first.store.get(LAST_IMPORT_KEY)).toMatchObject({ xml: XML, mainSkill: 2 });
    expect(first.skillNames.at(-1)).toBe("Frost, Ice");

    const next = setup();
    await next.store.put(LAST_IMPORT_KEY, await first.store.get(LAST_IMPORT_KEY));
    await next.session.resume();
    await vi.advanceTimersByTimeAsync(60);
    await next.session.settled();
    expect(next.pool.mains).toEqual([2]);
    expect(next.session.mainSkill.value).toBe(2);
    expect(next.skillNames.at(-1)).toBe("Frost, Ice");
  });

  it("ignores a main skill the build no longer has", async () => {
    const t = setup();
    await t.store.put(LAST_IMPORT_KEY, { version: 1, xml: XML, code: "c", mainSkill: 9 });
    await t.session.resume();
    expect(t.pool.mains).toEqual([]);
    expect(t.session.mainSkill.value).toBe(1);
  });

  it("writes the choice into the engine part at once", async () => {
    const t = setup();
    await (await t.session.importCode(await code())).done;
    await t.session.chooseMainSkill(2);
    expect(await t.store.get(LAST_IMPORT_KEY)).toMatchObject({ mainSkill: 2 });
  });
});

describe("a new entry for an import and a new build", () => {
  it("is announced before the build replaces the one on screen", async () => {
    const t = setup();
    const before = present(t.history);
    let seen: BuildState | undefined;
    t.newEntry.mockImplementation(async () => {
      seen = present(t.history);
    });
    await (await t.session.importCode(await code())).done;
    expect(t.newEntry).toHaveBeenCalledTimes(1);
    expect(seen).toBe(before);
    expect(present(t.history)).not.toBe(before);
    const entry = t.newEntry.mock.calls[0]?.[0];
    expect(entry).toMatchObject({
      origin: "import",
      skillName: "Fireball",
      engine: { version: 1, xml: XML },
    });
    expect(entry?.state.level).toBe(50);
  });

  it("is not announced for a resume, so the stored build stays in its entry", async () => {
    const t = setup();
    await t.store.put(LAST_IMPORT_KEY, { version: 1, xml: XML, code: "c" });
    await t.session.resume();
    expect(t.newEntry).not.toHaveBeenCalled();
  });

  it("is not announced when the import fails, so it leaves no entry", async () => {
    const t = setup();
    t.pool.build = info({ className: "Nobody" });
    await (await t.session.importCode(await code())).done;
    expect(t.newEntry).not.toHaveBeenCalled();
    expect(t.session.engine.value.kind).toBe("error");
    expect(t.session.hasBuild.value).toBe(false);
  });

  it("is announced as a new build when made from nothing", async () => {
    const t = setup();
    const made = await t.session.createBuild({
      className: "Alpha",
      level: 40,
      skill: "a",
    } as CreateBuildRequest);
    await made.done;
    expect(t.newEntry.mock.calls[0]?.[0]).toMatchObject({ origin: "new-build" });
  });
});

describe("opening another build in place", () => {
  it("loads the engine part of the build and forgets the one before", async () => {
    const t = setup();
    await (await t.session.importCode(await code())).done;
    await t.session.chooseMainSkill(2);
    const other = { version: 1, xml: "<PathOfBuilding2><Other/></PathOfBuilding2>", code: "c2" };
    await t.store.put(LAST_IMPORT_KEY, other);
    t.history.value = createHistory(createBuild(0, 70));
    await t.session.reopen(performance.now());
    await vi.advanceTimersByTimeAsync(60);
    await t.session.settled();
    expect(t.pool.loads.at(-1)).toBe(other.xml);
    expect(t.session.mainSkill.value).toBe(1);
    expect(t.session.hasBuild.value).toBe(true);
    expect(t.newEntry).toHaveBeenCalledTimes(1);
  });

  it("ends as a start without an import when the build has no engine part", async () => {
    const t = setup();
    await (await t.session.importCode(await code())).done;
    expect(t.session.hasBuild.value).toBe(true);
    await t.store.delete(LAST_IMPORT_KEY);
    await t.session.reopen(performance.now());
    expect(t.session.hasBuild.value).toBe(false);
    expect(t.session.stats.value).toBeNull();
    expect(t.session.engine.value.kind).toBe("idle");
    expect(t.session.skillGroups.value).toEqual([]);
    expect(t.session.assumedGear.value).toBeNull();
    // an edit of the tree sends nothing to the engine
    const sent = t.pool.trees.length;
    edit(t.history, IDS.keystone);
    await vi.advanceTimersByTimeAsync(200);
    expect(t.pool.trees).toHaveLength(sent);
    // and an import after it works as on a fresh start
    await (await t.session.importCode(await code())).done;
    expect(t.session.hasBuild.value).toBe(true);
  });
});

describe("helper skills of a made build", () => {
  const request: CreateBuildRequest = { className: "Alpha", level: 42, skill: "a", companions: true };
  const curse: ChosenCompanion = {
    id: "C1",
    name: "Vulnerability",
    role: "curse",
    gemLevel: 5,
    spirit: 0,
    gain: 0.18,
  };
  const buff: ChosenCompanion = {
    id: "B1",
    name: "Herald",
    role: "buff",
    gemLevel: 5,
    spirit: 60,
    gain: 0.07,
  };
  const madeBuild = async () => {
    const t = setup();
    t.pool.companions = [curse, buff];
    await (await t.session.createBuild(request)).done;
    return t;
  };

  it("keeps the chosen, the rejected and the left-out skills of a build made with the option", async () => {
    const t = setup();
    t.pool.companions = [curse];
    t.pool.rejectedAnswer = [{ id: "M1", name: "Mark", role: "mark", gain: 0.1, reason: "limit" }];
    await (await t.session.createBuild(request)).done;
    expect(t.pool.created).toEqual([request]);
    expect(t.session.assumedGear.value).toEqual({
      level: 42,
      tier: "typical",
      supports: [],
      excluded: [],
      companions: [curse],
      companionsRejected: t.pool.rejectedAnswer,
      companionsExcluded: [],
    });
  });

  it("has no helper skills when the engine said nothing of them", async () => {
    const t = setup();
    t.pool.createBuildCode = async (r) => {
      const made = await FakePool.prototype.createBuildCode.call(t.pool, r);
      if (made.status === "ok") delete made.value.companions;
      return made;
    };
    await (await t.session.createBuild(request)).done;
    expect(t.session.assumedGear.value?.companions).toBeUndefined();
  });

  it("has no helper skills for a build made without the option", async () => {
    const t = setup();
    await (await t.session.createBuild({ className: "Alpha", level: 42, skill: "a" })).done;
    expect(t.session.assumedGear.value?.companions).toBeUndefined();
    expect(await t.session.setCompanions(["C1"])).toEqual({
      error: "This build has no helper skills to change.",
    });
    expect(t.pool.companionExcludes).toEqual([]);
  });

  it("chooses again without a skill left out, keeps the gems and the tree, and saves the lists", async () => {
    const t = await madeBuild();
    edit(t.history, IDS.a);
    const tree = present(t.history);
    t.pool.companionsAnswer = [buff];
    t.pool.rejectedAnswer = [{ id: "M1", name: "Mark", role: "mark", gain: 0.1, reason: "spirit" }];
    expect(await t.session.setCompanions(["C1"])).toEqual({ error: null });
    expect(t.pool.companionExcludes).toEqual([["C1"]]);
    expect(t.session.assumedGear.value).toMatchObject({
      supports: [],
      companions: [buff],
      companionsRejected: t.pool.rejectedAnswer,
      companionsExcluded: [{ id: "C1", name: "name of C1" }],
    });
    expect(present(t.history)).toBe(tree);
    expect(await t.store.get(LAST_IMPORT_KEY)).toMatchObject({
      assumed: { companions: [buff], companionsExcluded: [{ id: "C1" }] },
    });
    // a gear tier switch keeps them; taking the skill back asks with an empty list
    await t.session.setGearTier("strong");
    expect(t.session.assumedGear.value).toMatchObject({ companions: [buff], tier: "strong" });
    t.pool.companionsAnswer = [curse, buff];
    await t.session.setCompanions([]);
    expect(t.pool.companionExcludes.at(-1)).toEqual([]);
    expect(t.session.assumedGear.value).toMatchObject({ companions: [curse, buff], companionsExcluded: [] });
  });

  it("brings the lists back after a resume, with the gain as saved", async () => {
    const t = await madeBuild();
    const next = setup();
    await next.store.put(LAST_IMPORT_KEY, await t.store.get(LAST_IMPORT_KEY));
    await next.session.resume();
    expect(next.session.assumedGear.value).toEqual(t.session.assumedGear.value);
    expect(next.session.assumedGear.value?.companions).toEqual([curse, buff]);
  });

  it("shows no helper skills for a build saved before them, and reads damaged lists safely", async () => {
    const old = setup();
    await old.store.put(LAST_IMPORT_KEY, {
      version: 1,
      xml: XML,
      code: await code(),
      assumed: { level: 30, tier: "strong", supports: [{ id: "S", name: "Support", tier: 1 }] },
    });
    await old.session.resume();
    expect(old.session.assumedGear.value).toMatchObject({ level: 30 });
    expect(old.session.assumedGear.value?.companions).toBeUndefined();
    const odd = setup();
    await odd.store.put(LAST_IMPORT_KEY, {
      version: 1,
      xml: XML,
      code: await code(),
      assumed: {
        level: 30,
        companions: [{ id: "X", name: "Kept" }, { id: "", name: "No id" }, 3, null],
        companionsRejected: "nonsense",
        companionsExcluded: [{ id: "Y", name: "Back" }, { name: "No id" }],
      },
    });
    await odd.session.resume();
    expect(odd.session.assumedGear.value).toMatchObject({
      companions: [{ id: "X", name: "Kept", role: "", gemLevel: 0, spirit: 0, gain: null }],
      companionsRejected: [],
      companionsExcluded: [{ id: "Y", name: "Back" }],
    });
  });

  it("chooses again after an applied proposal and says so only when the list changed", async () => {
    const t = await madeBuild();
    t.pool.companionsAnswer = [curse];
    await t.session.setCompanions(["B1"]);
    await t.session.repickCompanions();
    expect(t.pool.companionExcludes.at(-1)).toEqual(["B1"]);
    expect(t.session.assumedGear.value?.companionsRepicked).toBeUndefined();
    t.pool.companionsAnswer = [{ ...curse, id: "C2", name: "Enfeeble" }];
    await t.session.repickCompanions();
    expect(t.session.assumedGear.value).toMatchObject({
      companions: [{ id: "C2" }],
      companionsRepicked: true,
      companionsExcluded: [{ id: "B1" }],
    });
    // a change of the gear tier takes the marker away
    await t.session.setGearTier("strong");
    expect(t.session.assumedGear.value?.companionsRepicked).toBeUndefined();
  });

  it("keeps the gems' marker when both are chosen again", async () => {
    const t = setup();
    t.pool.supports = [{ id: "A", name: "Alpha Support", tier: 1 }];
    t.pool.companions = [curse];
    await (await t.session.createBuild(request)).done;
    t.pool.supportsAnswer = [{ id: "G", name: "Gamma Support", tier: 1 }];
    t.pool.changedAnswer = true;
    await t.session.repickSupports();
    t.pool.companionsAnswer = [buff];
    await t.session.repickCompanions();
    expect(t.session.assumedGear.value).toMatchObject({ repicked: true, companionsRepicked: true });
  });

  it("does nothing for a build without helper skills, and tells an engine error without changing anything", async () => {
    const plain = setup();
    await (await plain.session.importCode(await code())).done;
    await plain.session.repickCompanions();
    expect(plain.pool.companionExcludes).toEqual([]);
    const t = await madeBuild();
    const before = t.session.assumedGear.value;
    t.pool.gearTierError = "The helper skills could not be chosen again.";
    await t.session.repickCompanions();
    expect(t.session.repickCompanionsError.value).toBe("The helper skills could not be chosen again.");
    expect(t.session.assumedGear.value).toEqual(before);
    const asked = await t.session.setCompanions(["C1"]);
    expect(asked.error).toBe("The helper skills could not be chosen again.");
    expect(t.session.engine.value.kind).toBe("ready");
  });
});

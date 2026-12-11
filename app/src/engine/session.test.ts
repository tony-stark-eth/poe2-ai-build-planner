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
  type CheckpointRequest,
  type ChosenCompanion,
  type ChosenSupport,
  type CreateBuildRequest,
  type GearTier,
  type PointsInfo,
  type RejectedCompanion,
  type SkillInfo,
  STAT_KEYS,
  type Stats,
  type TreeConversion,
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
  /** What `convertBuildXml` answers; null: nothing to convert. */
  conversion: TreeConversion | null = null;
  converts: string[] = [];
  convertTo: (string | undefined)[] = [];
  async convertBuildXml(xml: string, to?: string): Promise<TreeConversion> {
    this.converts.push(xml);
    this.convertTo.push(to);
    return (
      this.conversion ?? { converted: false, from: null, to: null, held: 0, dropped: [], names: [], xml }
    );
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
  compared: string[] = [];
  guideBuild = info({ className: "Guide" });
  async compareGuide(xml: string): Promise<BuildInfo> {
    this.compared.push(xml);
    return this.guideBuild;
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
  /** What the last fits asked for, by input. */
  get excludes(): string[][] {
    return this.fitRequests.map((r) => r.exclude);
  }
  get companionExcludes(): string[][] {
    return this.fitRequests.flatMap((r) =>
      r.companions && typeof r.companions === "object" ? [r.companions.exclude] : [],
    );
  }
  get tiers(): GearTier[] {
    return this.fitRequests.map((r) => r.tier);
  }
  /** The Support Gems and helper skills a fit answers with; null: those the build was made with. */
  supportsAnswer: ChosenSupport[] | null = null;
  companionsAnswer: ChosenCompanion[] | null = null;
  companions: ChosenCompanion[] = [];
  rejectedAnswer: RejectedCompanion[] = [];
  gearLevel: number | undefined;
  gearTierError: string | null = null;
  /** The rules text the engine answers with. */
  rulesAnswer = JSON.stringify({ resistancePenalty: { entries: [{ penalty: -10 }, { penalty: -60 }] } });
  async rules(): Promise<string> {
    return this.rulesAnswer;
  }
  /** What a fit says it chose (`choiceKey`). */
  choiceAnswer = "chose-a";
  /** The frames the helpers were told to calculate on, in order (null ends one). */
  frames: (string | null)[] = [];
  async setFrame(code: string | null): Promise<void> {
    this.frames.push(code);
  }
  /** The fits calculated beside the display, for proposals. */
  helperFits: CheckpointRequest[] = [];
  async fitOnHelper(request: CheckpointRequest): Promise<Outcome<NewBuildCode>> {
    this.helperFits.push(request);
    const made = await this.fitCode(request);
    this.fitRequests.pop();
    if (made.status === "ok") made.value.stats = statsOf(1234);
    return made;
  }
  /** The fit requests (the engine's `checkpoint`) in the order asked. */
  fitRequests: CheckpointRequest[] = [];
  async fitCode(request: CheckpointRequest): Promise<Outcome<NewBuildCode>> {
    this.fitRequests.push(request);
    if (this.gearTierError) throw new Error(this.gearTierError);
    const left =
      request.companions && typeof request.companions === "object" ? request.companions.exclude : [];
    return {
      status: "ok",
      value: {
        code: await encodePobCode(
          `<PathOfBuilding2><Build created="1" tier="${request.tier}" supports="${request.exclude.join(",")}" companions="${left.join(",")}"/></PathOfBuilding2>`,
        ),
        gear: [],
        choice: this.choiceAnswer,
        gearTier: request.tier,
        level: this.gearLevel ?? request.level,
        supports: this.supportsAnswer ?? this.supports,
        ...(request.companions && {
          companions: this.companionsAnswer ?? this.companions,
          companionsRejected: this.rejectedAnswer,
          companionsExcluded: left.map((id) => ({ id, name: `name of ${id}` })),
        }),
        ...(request.uniques && {
          uniques: request.uniques.map((u) => ({
            slot: u.slot,
            name: u.name,
            base: "Base",
            levelRequirement: 10,
            worn: request.level >= 10,
            notCalculated: [],
            grantsSkill: null,
            unmetAttributes: [],
          })),
        }),
        skillDisabled: this.skillDisabled,
      },
    };
  }
}

/** Where the test harness keeps the engine part (the library keys are the app's business). */
const LAST_IMPORT_KEY = "test:engine-keep";
const XML = "<PathOfBuilding2><Build/></PathOfBuilding2>";

function setup(
  options: {
    clipboard?: { writeText(t: string): Promise<void> } | undefined;
    saveWays?: SaveWays;
    compareBlocked?: () => string | null;
  } = {},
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
    treeFolder: () => "1_0",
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
    ...(options.compareBlocked && { compareBlocked: options.compareBlocked }),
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

  it("loads the converted build and tells the player what the conversion dropped", async () => {
    const t = setup();
    t.pool.conversion = {
      converted: true,
      from: "0_5",
      to: "1_0",
      dropped: [11, 12],
      held: 40,
      names: ["Old Node", "Other Node"],
      xml: "<PathOfBuilding2 converted/>",
    };
    const old = '<PathOfBuilding2><Build/><Tree><Spec treeVersion="0_5"/></Tree></PathOfBuilding2>';
    await (await t.session.importCode(await encodePobCode(old))).done;
    expect(t.pool.converts).toEqual([old]);
    expect(t.pool.convertTo).toEqual(["1_0"]);
    // the engine holds the converted text, and the library gets it too
    expect(t.pool.loads).toEqual(["<PathOfBuilding2 converted/>"]);
    expect(t.session.notice.value).toBe(
      "This build was saved on passive tree 0_5; it was converted to tree 1_0, the way Path of Building 2 converts a tree. 2 of 40 passive points could not be kept, because they do not exist on that tree (Old Node, Other Node). The numbers differ from the original build.",
    );
  });

  it("asks the engine only when the XML names another tree, and says nothing when there is nothing to convert", async () => {
    const t = setup();
    await (await t.session.importCode(await code())).done;
    const same = '<PathOfBuilding2><Build/><Tree><Spec treeVersion="1_0"/></Tree></PathOfBuilding2>';
    await (await t.session.importCode(await encodePobCode(same))).done;
    expect(t.pool.converts).toEqual([]);
    expect(t.pool.loads).toEqual([XML, same]);
    expect(t.session.notice.value).not.toMatch(/converted/);
  });

  it("loads the build as it is when the conversion fails", async () => {
    const t = setup();
    t.pool.convertBuildXml = async () => {
      throw new Error("boom");
    };
    const old = '<PathOfBuilding2><Build/><Tree><Spec treeVersion="0_5"/></Tree></PathOfBuilding2>';
    await (await t.session.importCode(await encodePobCode(old))).done;
    expect(t.pool.loads).toEqual([old]);
    expect(t.session.notice.value).not.toMatch(/converted/);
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
  it("keeps what the engine says the main skill needs, and forgets it with another main skill", async () => {
    const t = setup();
    const use = {
      castTime: 0.8,
      cooldown: null,
      reach: ["area"],
      needs: ["corpse"],
      description: "Invented.",
    };
    t.pool.build = { ...info({ nodes: [10, 11] }), skillUse: use };
    await (await t.session.importCode(await code())).done;
    expect(t.session.skillUse.value).toEqual(use);
    await t.session.chooseMainSkill(2);
    expect(t.session.skillUse.value).toBeNull();
  });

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

  it("knows the restored tree as the stored build's own: not edited, and fitted when it was", async () => {
    const first = setup();
    const original = await code();
    await (await first.session.importCode(original)).done;

    // next start: the app restored the tree before the engine loaded the stored build, and nothing else changes after
    const next = setup();
    next.history.value = createHistory(present(first.history));
    await next.store.put(LAST_IMPORT_KEY, {
      version: 1,
      xml: XML,
      code: original,
      assumed: { level: 30, tier: "typical", supports: [], fitted: true },
    });
    expect(next.session.edited.value).toBe(false);
    await next.session.resume();
    await vi.advanceTimersByTimeAsync(60);
    await next.session.settled();
    expect(next.session.edited.value).toBe(false);
    expect(next.session.notFitted.value).toBe(false);
    expect(next.pool.trees).toEqual([]);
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
    expect(t.session.making.value).toBe(false);
    const result = await t.session.createBuild(request);
    expect(result.error).toBeNull();
    // in the making until the fit that follows the frame has ended
    expect(t.session.making.value).toBe(true);
    await result.done;
    expect(t.session.making.value).toBe(false);
    // the engine makes the frame only: the fit chooses gear, gems and helper skills once
    expect(t.pool.created).toEqual([{ ...request, resistancePenalty: -60, skeleton: true }]);
    // the engine's build, then the same build with gear, gems and helper skills chosen again on its (empty) tree
    expect(t.pool.loads).toHaveLength(2);
    expect(t.pool.loads[0]).toBe(`<PathOfBuilding2><Build created="1"/></PathOfBuilding2>`);
    expect(t.pool.fitRequests).toHaveLength(1);
    expect(t.session.newBuildOpen.value).toBe(false);
    expect(t.session.hasBuild.value).toBe(true);
    expect(t.session.assumedGear.value).toEqual({
      level: 50,
      tier: "typical",
      supports: [],
      excluded: [],
      fitted: true,
    });
    expect(await t.store.get(LAST_IMPORT_KEY)).toMatchObject({ assumed: { level: 50, fitted: true } });
  });

  it("makes a build with the resistance penalty of the act its level lies in, the endgame penalty after the campaign", async () => {
    const entries = [
      { label: "Act 1 (0%)", penalty: 0 },
      { label: "Act 2 (-10%)", penalty: -10 },
      { label: "Act 3 (-20%)", penalty: -20 },
      { label: "Act 4 (-30%)", penalty: -30 },
      { label: "Endgame (-60%)", penalty: -60 },
    ];
    // level, penalty: act 1 ends at area level 15, act 2 at 31, act 3 at 45, act 4 at 53 (the campaign facts of the tree version)
    for (const [level, penalty] of [
      [10, 0],
      [15, 0],
      [25, -10],
      [32, -20],
      [50, -30],
      [60, -60],
    ] as const) {
      const t = setup();
      t.pool.rulesAnswer = JSON.stringify({
        gameVersion: { latestTreeVersion: "0_5" },
        resistancePenalty: { entries },
      });
      await (await t.session.createBuild({ ...request, level })).done;
      expect(t.pool.created[0], `made at level ${level}`).toMatchObject({ resistancePenalty: penalty });
    }
    // the fit that follows uses the level of the build on screen (50 in this fake): act 4
    const fit = setup();
    fit.pool.rulesAnswer = JSON.stringify({
      gameVersion: { latestTreeVersion: "0_5" },
      resistancePenalty: { entries },
    });
    await (await fit.session.createBuild(request)).done;
    expect(fit.pool.fitRequests.at(-1)).toMatchObject({ level: 50, resistancePenalty: -30 });
    // the gear dialog names the penalty the numbers count
    expect(fit.session.penaltyLabel.value).toBe("Act 4 (-30%)");
    // an opened build that is fitted already (no fit runs) names the penalty of its own level
    await fit.store.put(LAST_IMPORT_KEY, {
      version: 1,
      xml: "<PathOfBuilding2><Other/></PathOfBuilding2>",
      code: "c2",
      assumed: { level: 25, tier: "typical", supports: [], excluded: [], fitted: true },
    });
    fit.pool.build = info({ level: 25 });
    fit.history.value = createHistory(createBuild(0, 25));
    const fits = fit.pool.fitRequests.length;
    await fit.session.reopen(performance.now());
    await vi.waitFor(() => expect(fit.session.penaltyLabel.value).toBe("Act 2 (-10%)"));
    expect(fit.pool.fitRequests).toHaveLength(fits);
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
      level: 50,
      tier: "typical",
      supports: [{ id: "AlphaId", name: "Alpha Support", tier: 1 }],
      excluded: [],
      fitted: true,
    });
    await (await next.session.importCode(await code())).done;
    expect(next.session.assumedGear.value).toBeNull();
    expect(await next.store.get(LAST_IMPORT_KEY)).not.toHaveProperty("assumed");
  });

  it("assumes the tier the request asked for, and keeps it over a resume", async () => {
    const first = setup();
    await (await first.session.createBuild({ ...request, gear: "strong" })).done;
    expect(first.pool.created).toEqual([
      { ...request, gear: "strong", resistancePenalty: -60, skeleton: true },
    ]);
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
    t.pool.fitRequests.length = 0;
    edit(t.history, IDS.a);
    const tree = present(t.history);
    const loads = t.pool.loads.length;
    const result = await t.session.setGearTier("strong");
    expect(result).toEqual({ error: null });
    expect(t.pool.tiers).toEqual(["strong"]);
    expect(t.pool.loads).toHaveLength(loads + 1);
    expect(t.pool.loads.at(-1)).toContain('tier="strong"');
    expect(t.session.assumedGear.value).toEqual({
      level: 50,
      tier: "strong",
      supports: [],
      excluded: [],
      fitted: true,
    });
    expect(await t.store.get(LAST_IMPORT_KEY)).toMatchObject({ assumed: { level: 50, tier: "strong" } });
    // the undo history and the tree on screen stay
    expect(present(t.history)).toBe(tree);
    expect((t.history.value as History<BuildState>).past.length).toBeGreaterThan(0);
    expect(t.session.engine.value.kind).toBe("ready");
    // the tier it already has asks nothing
    await t.session.setGearTier("strong");
    expect(t.pool.tiers).toEqual(["strong"]);
  });

  it("wears a unique item like a tier: sets the input, fits with the places sorted, keeps it and takes it off again", async () => {
    const t = setup();
    await (await t.session.createBuild(request)).done;
    t.pool.fitRequests.length = 0;
    expect(t.session.assumedGear.value?.uniques).toBeUndefined();
    expect(await t.session.setUnique("Belt", "b")).toEqual({ error: null });
    expect(await t.session.setUnique("Helmet", "h")).toEqual({ error: null });
    expect(t.pool.fitRequests.map((r) => r.uniques)).toEqual([
      [{ slot: "Belt", name: "b" }],
      [
        { slot: "Helmet", name: "h" },
        { slot: "Belt", name: "b" },
      ],
    ]);
    expect(t.session.assumedGear.value?.uniques).toEqual([
      { slot: "Helmet", name: "h" },
      { slot: "Belt", name: "b" },
    ]);
    // what the engine said of them is kept with the input, and the build stays a fitted one
    expect(t.session.assumedGear.value?.wornUniques?.map((u) => [u.slot, u.worn])).toEqual([
      ["Helmet", true],
      ["Belt", true],
    ]);
    expect(t.session.assumedGear.value?.fitted).toBe(true);
    expect(await t.store.get(LAST_IMPORT_KEY)).toMatchObject({
      assumed: {
        uniques: [
          { slot: "Helmet", name: "h" },
          { slot: "Belt", name: "b" },
        ],
      },
    });
    // the same name again asks nothing; another name for the place replaces it; null takes it off
    const asked = t.pool.fitRequests.length;
    await t.session.setUnique("Belt", "b");
    expect(t.pool.fitRequests).toHaveLength(asked);
    await t.session.setUnique("Belt", "c");
    expect(t.pool.fitRequests.at(-1)?.uniques).toEqual([
      { slot: "Helmet", name: "h" },
      { slot: "Belt", name: "c" },
    ]);
    await t.session.setUnique("Helmet", null);
    await t.session.setUnique("Belt", null);
    expect(t.pool.fitRequests.at(-1)).not.toHaveProperty("uniques");
    expect(t.session.assumedGear.value).not.toHaveProperty("uniques");
    expect(t.session.assumedGear.value).not.toHaveProperty("wornUniques");
  });

  it("refuses a unique item the way a tier is refused: for a build without assumed gear, and with the engine's own words", async () => {
    const t = setup();
    expect((await t.session.setUnique("Belt", "b")).error).toBe("This build has no assumed gear to change.");
    await (await t.session.createBuild(request)).done;
    t.pool.gearTierError = "b does not fit Belt of this build";
    const result = await t.session.setUnique("Belt", "b");
    expect(result.error).toContain("b does not fit Belt of this build");
    expect(t.session.assumedGear.value?.uniques).toBeUndefined();
  });

  it("reads the unique items of a saved build back, one per place, and drops what is not a place and a name", async () => {
    const t = setup();
    await t.store.put(LAST_IMPORT_KEY, {
      version: 1,
      xml: XML,
      code: await code(),
      assumed: {
        level: 30,
        tier: "typical",
        supports: [],
        excluded: [],
        uniques: [
          { slot: "Belt", name: "b" },
          { slot: "Belt", name: "second for the same place" },
          { slot: "Not a place", name: "x" },
          { slot: "Helmet", name: "" },
          { slot: "Ring 2", name: "r" },
        ],
      },
    });
    await t.session.resume();
    expect(t.session.assumedGear.value?.uniques).toEqual([
      { slot: "Ring 2", name: "r" },
      { slot: "Belt", name: "b" },
    ]);
  });

  it("keeps the unique items of the request with the assumed gear of a new build, sorted by place", async () => {
    const t = setup();
    await (
      await t.session.createBuild({
        ...request,
        uniques: [
          { slot: "Weapon 1", name: "w" },
          { slot: "Belt", name: "b" },
        ],
      })
    ).done;
    expect(t.session.assumedGear.value?.uniques).toEqual([
      { slot: "Belt", name: "b" },
      { slot: "Weapon 1", name: "w" },
    ]);
  });

  it("takes the level of the gear from the engine's answer when the level changed after creation", async () => {
    const t = setup();
    await (await t.session.createBuild(request)).done;
    t.pool.fitRequests.length = 0;
    t.pool.gearLevel = 77;
    await t.session.setGearTier("strong");
    expect(t.session.assumedGear.value).toEqual({
      level: 77,
      tier: "strong",
      supports: [],
      excluded: [],
      fitted: true,
    });
    expect(await t.store.get(LAST_IMPORT_KEY)).toMatchObject({ assumed: { level: 77 } });
  });

  it("leaves a support gem out, chooses again and remembers who was left out", async () => {
    const t = setup();
    t.pool.supports = [
      { id: "A", name: "Alpha Support", tier: 1 },
      { id: "B", name: "Beta Support", tier: 2 },
    ];
    await (await t.session.createBuild(request)).done;
    t.pool.fitRequests.length = 0;
    edit(t.history, IDS.a);
    const tree = present(t.history);
    t.pool.supportsAnswer = [
      { id: "B", name: "Beta Support", tier: 2 },
      { id: "C", name: "Gamma Support", tier: 1 },
    ];
    expect(await t.session.setSupports(["A"])).toEqual({ error: null });
    expect(t.pool.excludes).toEqual([["A"]]);
    expect(t.session.assumedGear.value).toEqual({
      level: 50,
      tier: "typical",
      supports: t.pool.supportsAnswer,
      excluded: [{ id: "A", name: "Alpha Support" }],
      fitted: true,
    });
    expect(present(t.history)).toBe(tree);
    expect(await t.store.get(LAST_IMPORT_KEY)).toMatchObject({
      assumed: { excluded: [{ id: "A", name: "Alpha Support" }] },
    });
    // a gear tier switch chooses the gems again too, and keeps who was left out; taking it back asks with an empty list
    t.pool.supportsAnswer = [{ id: "B", name: "Beta Support", tier: 2 }];
    await t.session.setGearTier("strong");
    expect(t.pool.excludes.at(-1)).toEqual(["A"]);
    expect(t.session.assumedGear.value).toMatchObject({
      tier: "strong",
      supports: [{ id: "B", name: "Beta Support", tier: 2 }],
      excluded: [{ id: "A", name: "Alpha Support" }],
    });
    t.pool.supportsAnswer = t.pool.supports;
    await t.session.setSupports([]);
    expect(t.pool.excludes.at(-1)).toEqual([]);
    expect(t.session.assumedGear.value).toMatchObject({ excluded: [], supports: t.pool.supports });
  });

  it("keeps what a Support Gem adds through the fit, the stored build and a load; a build without the field loads", async () => {
    const t = setup();
    t.pool.supports = [{ id: "A", name: "Alpha Support", tier: 1 }];
    await (await t.session.createBuild(request)).done;
    edit(t.history, IDS.a);
    t.pool.supportsAnswer = [
      { id: "B", name: "Beta Support", tier: 2, adds: 0.18 },
      { id: "C", name: "Gamma Support", tier: 1, adds: 0 },
    ];
    await t.session.setSupports([]);
    expect(t.session.assumedGear.value?.supports).toEqual(t.pool.supportsAnswer);
    const stored = await t.store.get<{ assumed: { supports: unknown } }>(LAST_IMPORT_KEY);
    expect(stored?.assumed.supports).toEqual(t.pool.supportsAnswer);
    const next = setup();
    next.history.value = createHistory(present(t.history));
    await next.store.put(LAST_IMPORT_KEY, stored);
    await next.session.resume();
    await vi.advanceTimersByTimeAsync(60);
    await next.session.settled();
    expect(next.session.assumedGear.value?.supports).toEqual(t.pool.supportsAnswer);
    // a build saved before the field: loads, gems without a number
    const old = setup();
    old.history.value = createHistory(present(t.history));
    await old.store.put(LAST_IMPORT_KEY, {
      ...stored,
      assumed: { ...stored?.assumed, supports: [{ id: "B", name: "Beta Support", tier: 2 }] },
    });
    await old.session.resume();
    await vi.advanceTimersByTimeAsync(60);
    await old.session.settled();
    expect(old.session.assumedGear.value?.supports).toEqual([{ id: "B", name: "Beta Support", tier: 2 }]);
  });

  describe("fit", () => {
    it("asks the engine for the guide's last-step request: level, tier, left-out gems, quests, endgame penalty", async () => {
      const t = setup();
      t.pool.supports = [{ id: "A", name: "Alpha Support", tier: 1 }];
      await (await t.session.createBuild(request)).done;
      expect(t.pool.fitRequests).toHaveLength(1);
      edit(t.history, IDS.a);
      await t.session.setSupports(["A"]);
      const asked = t.pool.fitRequests.at(-1) as CheckpointRequest;
      expect(asked).toMatchObject({
        level: 50,
        tier: "typical",
        exclude: ["A"],
        questsUpTo: 50,
        resistancePenalty: -60,
      });
      expect(asked.tree.level).toBe(50);
      expect(asked.tree.nodes).toEqual([...asked.tree.nodes].sort((a, b) => a - b));
      expect(asked.tree.nodes).toContain(graph.nodes[ix(graph, IDS.a)]?.id);
      expect(asked).not.toHaveProperty("companions");
    });

    it("sets the input and fits for each of the three changes", async () => {
      const t = setup();
      t.pool.companions = [];
      await (await t.session.createBuild({ ...request, companions: true })).done;
      t.pool.fitRequests.length = 0;
      await t.session.setGearTier("strong");
      await t.session.setSupports(["S"]);
      await t.session.setCompanions(["C"]);
      expect(t.pool.fitRequests.map((r) => [r.tier, r.exclude, r.companions])).toEqual([
        ["strong", [], { exclude: [] }],
        ["strong", ["S"], { exclude: [] }],
        ["strong", ["S"], { exclude: ["C"] }],
      ]);
    });

    it("fits the same inputs to the same request, whatever the path to them", async () => {
      const t = setup();
      await (await t.session.createBuild(request)).done;
      edit(t.history, IDS.a);
      await t.session.fit();
      const first = t.pool.fitRequests.at(-1);
      await t.session.setGearTier("strong");
      await t.session.setGearTier("typical");
      expect(t.pool.fitRequests.at(-1)).toEqual(first);
    });

    describe("one fit after another", () => {
      /** Holds every fit request until the test lets it go; `running` is the most that were in the engine at once. */
      const gated = (pool: FakePool) => {
        const gates: Array<() => void> = [];
        const seen = { running: 0, most: 0 };
        const real = pool.fitCode.bind(pool);
        pool.fitCode = async (request) => {
          seen.running++;
          seen.most = Math.max(seen.most, seen.running);
          await new Promise<void>((go) => gates.push(go));
          try {
            return await real(request);
          } finally {
            seen.running--;
          }
        };
        return { gates, seen };
      };

      it("keeps fitting true from the call, runs two calls one after the other and ends on the second's inputs", async () => {
        const t = setup();
        await (await t.session.createBuild(request)).done;
        t.pool.fitRequests.length = 0;
        const g = gated(t.pool);
        const first = t.session.setGearTier("strong");
        const second = t.session.setSupports(["S"]);
        // set at once, before the engine was asked
        expect(t.session.fitting.value).toBe(true);
        await vi.waitFor(() => expect(g.gates).toHaveLength(1));
        // the second waits: one request in the engine
        await vi.advanceTimersByTimeAsync(20);
        expect(g.gates).toHaveLength(1);
        g.gates[0]?.();
        await first;
        expect(t.session.fitting.value).toBe(true);
        await vi.waitFor(() => expect(g.gates).toHaveLength(2));
        g.gates[1]?.();
        await second;
        expect(g.seen.most).toBe(1);
        expect(t.pool.fitRequests.map((r) => [r.tier, r.exclude])).toEqual([
          ["strong", []],
          ["strong", ["S"]],
        ]);
        expect(t.session.assumedGear.value).toMatchObject({ tier: "strong", excluded: [{ id: "S" }] });
        expect(t.session.fitting.value).toBe(false);
      });

      it("does not let a refused fit block the next one", async () => {
        const t = setup();
        await (await t.session.createBuild(request)).done;
        t.pool.fitRequests.length = 0;
        // the engine refuses the first request only
        const real = t.pool.fitCode.bind(t.pool);
        let calls = 0;
        t.pool.fitCode = async (r) => {
          if (calls++ === 0) throw new Error("This build has its own items.");
          return real(r);
        };
        const first = t.session.setGearTier("strong");
        const second = t.session.setSupports(["S"]);
        expect((await first).error).toBe("This build has its own items.");
        expect((await second).error).toBeNull();
        expect(t.pool.fitRequests.map((r) => [r.tier, r.exclude])).toEqual([["typical", ["S"]]]);
        expect(t.session.fitting.value).toBe(false);
      });

      it("answers a build without assumed gear with its sentence and leaves fitting false", async () => {
        const t = setup();
        const result = await t.session.setGearTier("strong");
        expect(result.error).toBe("This build has no assumed gear to change.");
        expect(t.session.fitting.value).toBe(false);
        expect(t.pool.fitRequests).toHaveLength(0);
      });

      it("keeps fitting true from the new build's import to the end of its first fit", async () => {
        const t = setup();
        const g = gated(t.pool);
        const made = await t.session.createBuild(request);
        await vi.waitFor(() => expect(t.session.hasBuild.value).toBe(true));
        expect(t.session.fitting.value).toBe(true);
        await vi.waitFor(() => expect(g.gates).toHaveLength(1));
        expect(t.session.fitting.value).toBe(true);
        g.gates[0]?.();
        await made.done;
        expect(t.session.fitting.value).toBe(false);
      });
    });

    it("marks the build not fitted when the tree changes, and clears the mark with a fit or an undo to the fitted tree", async () => {
      const t = setup();
      await (await t.session.createBuild(request)).done;
      expect(t.session.notFitted.value).toBe(false);
      // the first node of the world that connects to the build and is not in it yet
      const was = present(t.history);
      for (const id of Object.values(IDS)) if (present(t.history) === was) edit(t.history, id);
      expect(present(t.history)).not.toBe(was);
      expect(t.session.notFitted.value).toBe(true);
      const edited = t.history.value as History<BuildState>;
      t.history.value = undo(edited);
      expect(t.session.notFitted.value).toBe(false);
      t.history.value = edited;
      expect(t.session.notFitted.value).toBe(true);
      await t.session.fit();
      expect(t.session.notFitted.value).toBe(false);
    });

    it("shows a proposal's numbers from a fit beside the display and puts that fit on screen without fitting again", async () => {
      const t = setup();
      await (await t.session.createBuild(request)).done;
      t.pool.fitRequests.length = 0;
      const was = present(t.history);
      for (const id of Object.values(IDS)) if (present(t.history) === was) edit(t.history, id);
      const proposal = present(t.history);
      t.history.value = { past: [], present: was, future: [] };
      // the proposal's tree is calculated beside the display: the fit, not setTree
      const stats = await t.session.verify(proposal);
      expect(stats?.TotalDPS).toBe(1234);
      expect(t.pool.helperFits).toHaveLength(1);
      expect(t.pool.fitRequests).toHaveLength(0);
      // applying takes the fit over: the engine is not asked to fit again
      t.history.value = { past: [was], present: proposal, future: [] };
      expect(await t.session.applyFit()).toEqual({ error: null });
      expect(t.pool.fitRequests).toHaveLength(0);
      expect(t.pool.loads.at(-1)).toContain('tier="typical"');
      expect(t.session.notFitted.value).toBe(false);
      // a tree nobody calculated is fitted when applied
      edit(t.history, IDS.b);
      await t.session.applyFit();
      expect(t.pool.fitRequests.length + t.pool.helperFits.length).toBeGreaterThan(1);
    });

    it("tells the rounds of Optimise what a fit chose, and what the build on screen has", async () => {
      const t = setup();
      // nothing is known of a build that came from somewhere else
      expect(t.session.screenChoice()).toBeNull();
      await (await t.session.createBuild(request)).done;
      expect(t.session.screenChoice()).toBe("chose-a");
      t.pool.choiceAnswer = "chose-b";
      const was = present(t.history);
      for (const id of Object.values(IDS)) if (present(t.history) === was) edit(t.history, id);
      const fitted = await t.session.fitProposal(present(t.history));
      expect(fitted?.choice).toBe("chose-b");
      expect(fitted?.stats.TotalDPS).toBe(1234);
      expect(typeof fitted?.code).toBe("string");
      // asking for the proposal's fit does not change what is on screen
      expect(t.session.screenChoice()).toBe("chose-a");
      await t.session.setFrame(fitted?.code ?? null);
      await t.session.setFrame(null);
      expect(t.pool.frames).toEqual([fitted?.code, null]);
      // a pasted build forgets it
      await (await t.session.importCode(await code())).done;
      expect(t.session.screenChoice()).toBeNull();
      expect(await t.session.fitProposal(present(t.history))).toBeNull();
    });

    it("leaves a build with its own items to setTree, and applies nothing for it", async () => {
      const t = setup();
      await (await t.session.importCode(await code())).done;
      await t.session.verify(present(t.history));
      expect(t.pool.helperFits).toHaveLength(0);
      expect(await t.session.applyFit()).toEqual({ error: null });
      expect(t.pool.fitRequests).toHaveLength(0);
    });

    it("counts a build saved before fits existed as not fitted, and a pasted build as nothing to fit", async () => {
      const t = setup();
      await t.store.put(LAST_IMPORT_KEY, {
        version: 1,
        xml: XML,
        code: await code(),
        assumed: { level: 30, tier: "strong", supports: [] },
      });
      await t.session.resume();
      expect(t.session.notFitted.value).toBe(true);
      await t.session.fit();
      expect(t.session.notFitted.value).toBe(false);
      await (await t.session.importCode(await code())).done;
      expect(t.session.notFitted.value).toBe(false);
      expect(await t.session.fit()).toEqual({ error: "This build has no assumed gear to change." });
    });
  });

  it("keeps the names of gems left out earlier, takes the level from the engine and survives a resume", async () => {
    const t = setup();
    t.pool.supports = [
      { id: "A", name: "Alpha Support", tier: 1 },
      { id: "B", name: "Beta Support", tier: 1 },
    ];
    await (await t.session.createBuild(request)).done;
    t.pool.fitRequests.length = 0;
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
      fitted: true,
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
    t.pool.fitRequests.length = 0;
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
    t.pool.fitRequests.length = 0;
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

  it("stores the choice and forgets the old skill's needs when a tree change is sent before the engine answers", async () => {
    const t = setup();
    t.pool.build = {
      ...info(),
      skillUse: { castTime: 1, cooldown: null, reach: ["melee"], needs: ["a"], description: null },
    };
    await (await t.session.importCode(await code())).done;
    expect(t.session.skillUse.value).not.toBeNull();
    t.pool.hold = true;
    const choosing = t.session.chooseMainSkill(2);
    edit(t.history, IDS.keystone);
    await vi.advanceTimersByTimeAsync(60);
    expect(t.pool.trees).toHaveLength(1);
    t.pool.hold = false;
    t.pool.release();
    await choosing;
    await t.session.settled();
    expect(t.session.mainSkill.value).toBe(2);
    expect(t.session.skillUse.value).toBeNull();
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

  it("says whether its build is still the session's: no longer after another build was opened meanwhile", async () => {
    // review of the race fix (9 December): an open of another build in the list replaces the session's build while the
    // import waits for the list; the entry must not be made then, or the opened build would write into it
    const t = setup();
    const answers: boolean[] = [];
    t.newEntry.mockImplementation(async (entry: NewEntry) => {
      answers.push(entry.current?.() ?? true);
      void t.session.reopen(performance.now());
      answers.push(entry.current?.() ?? true);
    });
    const before = present(t.history);
    await (await t.session.importCode(await code())).done;
    expect(answers).toEqual([true, false]);
    expect(present(t.history)).toBe(before);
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

  it("keeps a working build of a run a working build when its failed import is retried", async () => {
    const t = setup();
    const good = t.pool.build;
    t.pool.build = info({ className: "Nobody" });
    await (await t.session.createBuild({ className: "Alpha", level: 40, skill: "a" }, { scratch: true }))
      .done;
    expect(t.session.engine.value.kind).toBe("error");
    expect(t.newEntry).not.toHaveBeenCalled();
    t.pool.build = good;
    t.session.retryLast();
    await vi.waitFor(() => expect(t.session.engine.value.kind).toBe("ready"));
    expect(t.newEntry.mock.calls[0]?.[0]).toMatchObject({ origin: "new-build", scratch: true });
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

  const made: CreateBuildRequest = { className: "Alpha", level: 42, skill: "a" };
  const other = { version: 1, xml: "<PathOfBuilding2><Other/></PathOfBuilding2>", code: "c2" };

  it("does not let a fit of the build before write over the opened build while its import runs", async () => {
    const t = setup();
    await (await t.session.createBuild(made)).done;
    const gates: Array<() => void> = [];
    const real = t.pool.fitCode.bind(t.pool);
    t.pool.fitCode = async (r) => {
      await new Promise<void>((go) => gates.push(go));
      return real(r);
    };
    let fitDone = false;
    const fit = t.session.setGearTier("strong").then((x) => {
      fitDone = true;
      return x;
    });
    await vi.waitFor(() => expect(gates).toHaveLength(1));
    await t.store.put(LAST_IMPORT_KEY, other);
    // the opened build's import is still in the engine when the fit answers
    t.pool.hold = true;
    const opening = t.session.reopen(performance.now());
    await vi.waitFor(() => expect(t.pool.loads.at(-1)).toBe(other.xml));
    const loads = t.pool.loads.length;
    gates[0]?.();
    await vi.waitFor(() => expect(fitDone || t.pool.loads.length > loads).toBe(true));
    t.pool.hold = false;
    t.pool.release();
    await opening;
    await fit;
    await t.session.settled();
    expect(t.pool.loads.at(-1)).toBe(other.xml);
    expect(await t.store.get(LAST_IMPORT_KEY)).toMatchObject({ xml: other.xml });
    expect(t.session.assumedGear.value).toBeNull();
    expect(t.session.hasBuild.value).toBe(true);
    expect(t.session.fitting.value).toBe(false);
  });

  it("gives a New build that another opened build replaced while it loaded no fit of its own", async () => {
    const t = setup();
    await (await t.session.createBuild(made)).done;
    const stored = await t.store.get(LAST_IMPORT_KEY);
    let fits = 0;
    const real = t.pool.fitCode.bind(t.pool);
    t.pool.fitCode = async (r) => {
      fits++;
      return real(r);
    };
    // the new build's import waits until the opened build is on screen
    let openB: () => void = () => {};
    const load = t.pool.loadBuild.bind(t.pool);
    let first = true;
    t.pool.loadBuild = async (xml) => {
      if (first) {
        first = false;
        await new Promise<void>((go) => {
          openB = go;
        });
      }
      return load(xml);
    };
    const second = await t.session.createBuild({ ...made, level: 50 });
    await t.store.put(LAST_IMPORT_KEY, stored);
    await t.session.reopen(performance.now());
    await t.session.settled();
    expect(t.session.assumedGear.value).not.toBeNull();
    openB();
    await second.done;
    await vi.advanceTimersByTimeAsync(200);
    await t.session.settled();
    expect(fits).toBe(0);
    expect(t.session.fitting.value).toBe(false);
  });

  it("does not let a remake of the build before write over the opened build", async () => {
    const t = setup();
    await (await t.session.createBuild(made)).done;
    const gates: Array<() => void> = [];
    const real = t.pool.createBuildCode.bind(t.pool);
    t.pool.createBuildCode = async (r) => {
      await new Promise<void>((go) => gates.push(go));
      return real(r);
    };
    const remade = t.session.remake({ level: 60, skillId: "a" });
    await vi.waitFor(() => expect(gates).toHaveLength(1));
    await t.store.put(LAST_IMPORT_KEY, other);
    const level = present(t.history).level;
    await t.session.reopen(performance.now());
    gates[0]?.();
    expect((await remade).error).toBeNull();
    await t.session.settled();
    expect(t.pool.loads.at(-1)).toBe(other.xml);
    expect(await t.store.get(LAST_IMPORT_KEY)).toMatchObject({ xml: other.xml });
    expect(present(t.history).level).toBe(level);
    expect(t.session.assumedGear.value).toBeNull();
    expect(t.session.engine.value.kind).toBe("ready");
  });
});

describe("remake", () => {
  it("keeps a tree change made while the build was made again, with its undo step", async () => {
    const t = setup();
    await (await t.session.createBuild({ className: "Alpha", level: 42, skill: "a" })).done;
    const gates: Array<() => void> = [];
    const real = t.pool.createBuildCode.bind(t.pool);
    t.pool.createBuildCode = async (r) => {
      await new Promise<void>((go) => gates.push(go));
      return real(r);
    };
    const remade = t.session.remake({ level: 60, skillId: "a" });
    await vi.waitFor(() => expect(gates).toHaveLength(1));
    edit(t.history, IDS.keystone);
    gates[0]?.();
    expect((await remade).error).toBeNull();
    const now = present(t.history);
    expect(now.level).toBe(60);
    expect(now.allocated.has(ix(graph, IDS.keystone))).toBe(true);
    // undo goes back to the change, then to the build before it
    const back = undo(t.history.value as History<BuildState>);
    expect(back.present.level).toBe(50);
    expect(back.present.allocated.has(ix(graph, IDS.keystone))).toBe(true);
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
    t.pool.fitRequests.length = 0;
    return t;
  };

  it("keeps the chosen, the rejected and the left-out skills of a build made with the option", async () => {
    const t = setup();
    t.pool.companions = [curse];
    t.pool.rejectedAnswer = [{ id: "M1", name: "Mark", role: "mark", gain: 0.1, reason: "limit" }];
    await (await t.session.createBuild(request)).done;
    t.pool.fitRequests.length = 0;
    expect(t.pool.created).toEqual([{ ...request, resistancePenalty: -60, skeleton: true }]);
    expect(t.session.assumedGear.value).toEqual({
      level: 50,
      tier: "typical",
      supports: [],
      excluded: [],
      fitted: true,
      companions: [curse],
      companionsRejected: t.pool.rejectedAnswer,
      companionsExcluded: [],
    });
  });

  it("asks for the trigger skill of a main skill whose fact has needs, in the make and in the fit", async () => {
    const t = setup();
    t.pool.rulesAnswer = JSON.stringify({
      gameVersion: { latestTreeVersion: "0_5" },
      resistancePenalty: { entries: [{ penalty: -10 }, { penalty: -60 }] },
    });
    t.pool.skillList = [
      ...t.pool.skillList,
      {
        id: "rs",
        name: "Raging Spirits",
        gemType: "Spell",
        tags: [],
        weaponTypes: [],
        minLevel: 1,
        attribute: "int",
      },
      {
        id: "lb",
        name: "Living Bomb",
        gemType: "Spell",
        tags: [],
        weaponTypes: [],
        minLevel: 1,
        attribute: "int",
      },
    ];
    t.pool.build = info({
      skillGroups: [{ index: 1, label: "Raging Spirits", enabled: true, skills: ["Raging Spirits"] }],
    });
    await (await t.session.createBuild({ ...request, skill: "rs" })).done;
    const asked = { types: ["Fire", "Spell"], verb: "cast" };
    expect(t.pool.created[0]).toMatchObject({ skill: "rs", needs: asked, needsExcluded: ["lb", "rs"] });
    expect(t.pool.fitRequests.at(-1)).toMatchObject({ needs: asked, needsExcluded: ["lb", "rs"] });
    // another skill gets none, in either request
    const u = setup();
    await (await u.session.createBuild(request)).done;
    expect(u.pool.created[0]).not.toHaveProperty("needs");
    expect(u.pool.fitRequests.at(-1)).not.toHaveProperty("needs");
  });

  it("makes the full build when the fit of the frame failed", async () => {
    const t = setup();
    t.pool.gearTierError = "boom";
    await (await t.session.createBuild(request)).done;
    expect(t.pool.created).toEqual([
      { ...request, resistancePenalty: -60, skeleton: true },
      { ...request, resistancePenalty: -60 },
    ]);
    expect(t.pool.loads).toHaveLength(2);
    expect(t.session.hasBuild.value).toBe(true);
  });

  it("has no helper skills when the engine said nothing of them", async () => {
    const t = setup();
    t.pool.createBuildCode = async (r) => {
      const made = await FakePool.prototype.createBuildCode.call(t.pool, r);
      if (made.status === "ok") delete made.value.companions;
      return made;
    };
    await (await t.session.createBuild(request)).done;
    t.pool.fitRequests.length = 0;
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

  it("does nothing for a build without helper skills, and tells an engine error without changing anything", async () => {
    const t = await madeBuild();
    const before = t.session.assumedGear.value;
    t.pool.gearTierError = "The helper skills could not be chosen.";
    const asked = await t.session.setCompanions(["C1"]);
    expect(asked.error).toBe("The helper skills could not be chosen.");
    expect(t.session.assumedGear.value).toEqual(before);
    expect(t.session.engine.value.kind).toBe("ready");
  });
});

describe("compareGuide", () => {
  const guideXml = (version: string, root = "PathOfBuilding2") =>
    `<${root}><Build/><Tree activeSpec="1"><Spec title="Final" treeVersion="${version}"/></Tree></${root}>`;
  const withRules = async (options: Parameters<typeof setup>[0] = {}) => {
    const t = setup(options);
    t.pool.rulesAnswer = JSON.stringify({ gameVersion: { latestTreeVersion: "0_5" } });
    await (await t.session.importCode(await code())).done;
    return t;
  };

  it("calculates the guide on the pool and writes nothing", async () => {
    const t = await withRules();
    const loads = [...t.pool.loads];
    const puts = vi.spyOn(t.store, "put");
    const index = present(t.history);
    const result = await t.session.compareGuide(` ${await encodePobCode(guideXml("0_5"))}\n`);
    expect(result.build.className).toBe("Guide");
    expect(result.trees).toMatchObject({ count: 1, selectedTitle: "Final" });
    expect(t.pool.compared).toEqual([guideXml("0_5")]);
    expect(t.pool.loads).toEqual(loads);
    expect(puts).not.toHaveBeenCalled();
    expect(t.newEntry).toHaveBeenCalledTimes(1);
    expect(present(t.history)).toBe(index);
    expect(t.session.stats.value?.TotalDPS).toBe(1000);
  });

  it("refuses an empty field, a link, a code that is too long, and a text that is no code, without calling the pool", async () => {
    const t = await withRules();
    const refused = async (text: string) =>
      t.session.compareGuide(text).then(
        () => "accepted",
        (e: Error) => e.message,
      );
    expect(await refused("  \n")).toBe("Paste the code of a guide's build first.");
    expect(await refused("https://pobb.in/abc")).toBe(
      "This is a link. Open it, copy the build's code there and paste the code here.",
    );
    expect(await refused("pobb.in/abc")).toContain("This is a link");
    expect(await refused("poe.ninja/x")).toContain("This is a link");
    expect(await refused("A".repeat(200_001))).toBe(
      "This code is longer than any build code. Check that only the code was copied.",
    );
    expect(await refused("not a code!")).toContain("not part of Base64");
    expect(t.pool.compared).toEqual([]);
  });

  it("refuses a Path of Exile 1 code, another root, a tree of another version and a build that is not open", async () => {
    const t = await withRules();
    const refused = async (xml: string) =>
      t.session.compareGuide(await encodePobCode(xml)).then(
        () => "accepted",
        (e: Error) => e.message,
      );
    expect(await refused(guideXml("0_5", "PathOfBuilding"))).toBe(
      "This is a Path of Building code for Path of Exile 1. Paste a Path of Building 2 code.",
    );
    expect(await refused("<Other/>")).toBe("This code does not hold a Path of Building 2 build.");
    expect(await refused(guideXml("0_4"))).toContain("version 0_4; the planner calculates version 0_5 only");
    expect(t.pool.compared).toEqual([]);
    const empty = setup();
    await expect(empty.session.compareGuide(await encodePobCode(guideXml("0_5")))).rejects.toThrow(
      "Make or import a build first.",
    );
    expect(empty.pool.compared).toEqual([]);
  });

  it("asks what blocks it first and refuses with that sentence", async () => {
    const calls: string[] = [];
    let blocked: string | null = "Wait until Optimise has finished, then compare.";
    const t = await withRules({
      compareBlocked: () => {
        calls.push("asked");
        return blocked;
      },
    });
    const text = await encodePobCode(guideXml("0_5"));
    await expect(t.session.compareGuide(text)).rejects.toThrow(
      "Wait until Optimise has finished, then compare.",
    );
    expect(t.pool.compared).toEqual([]);
    blocked = null;
    await t.session.compareGuide(text);
    expect(calls).toEqual(["asked", "asked"]);
    expect(t.pool.compared).toHaveLength(1);
  });

  it("does not ask what blocks it for a code it refuses anyway", async () => {
    let asked = 0;
    const t = await withRules({
      compareBlocked: () => {
        asked += 1;
        return null;
      },
    });
    await expect(t.session.compareGuide(await encodePobCode(guideXml("0_4")))).rejects.toThrow("version 0_4");
    expect(asked).toBe(0);
  });
});

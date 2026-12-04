import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStore } from "../data/kv";
import { EngineError, EngineWorkerError, type WorkerLike } from "./client";
import { decodePobCode, encodePobCode } from "./pob-code";
import {
  EnginePool,
  EngineTimeoutError,
  memoryLimitFor,
  type Outcome,
  type PoolOptions,
  poolSize,
} from "./pool";
import type {
  BuildInfo,
  CheckpointRequest,
  Reply,
  Request,
  Stats,
  TreeSpec,
  WorkerMessage,
} from "./protocol";
import { STAT_KEYS } from "./protocol";

// ---- fakes: workers that answer by script, without WebAssembly ----

const statsOf = (life: number): Stats =>
  Object.fromEntries(STAT_KEYS.map((k) => [k, k === "Life" ? life : 0])) as unknown as Stats;

const tree = (n: number): TreeSpec => ({
  className: "Witch",
  ascendancyName: "",
  level: 90,
  nodes: Array.from({ length: n }, (_, i) => i + 1),
  attributeChoices: {},
});

class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<WorkerMessage>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  readonly received: Request[] = [];
  /** Requests answered only when release() is called. */
  hold = false;
  /** Requests that are never answered. */
  hang = false;
  /** Number of the next request that gets an error answer. */
  failTypes = new Set<string>();
  /** The error text of a failed request, instead of "fake <type> failed". */
  failWith: string | undefined;
  /** Build texts a loadBuild refuses (PoB2 answers an error for them). */
  badXml = new Set<string>();
  private held: Request[] = [];
  /** Which tree and main skill this worker holds (what the fake PoB2 "knows"). */
  nodes = 0;
  index = 1;
  /** Memory the fake reports; default 1000 + its number. */
  memory: number | undefined;
  /** How many skills listSkills answers. */
  skillCount = 1;
  /** How many unique items listUniques counts. */
  uniqueCount = 0;

  constructor(
    readonly name: number,
    readonly log: string[],
  ) {}

  postMessage(m: Request): void {
    this.received.push(m);
    if (this.hang) return;
    if (this.hold) this.held.push(m);
    else queueMicrotask(() => this.answer(m));
  }

  /** Answers the oldest held request. */
  release(): void {
    const m = this.held.shift();
    if (m) this.answer(m);
  }

  get heldCount(): number {
    return this.held.length;
  }

  terminate(): void {
    this.terminated = true;
    this.log.push(`terminate ${this.name}`);
  }

  /** A sign of life, as the worker posts it from inside a running command. */
  alive(): void {
    this.onmessage?.({ data: { type: "alive" } } as MessageEvent<WorkerMessage>);
  }

  /** A sign of progress of the start, as the worker posts it. */
  progress(): void {
    this.onmessage?.({ data: { type: "alive", progress: true } } as MessageEvent<WorkerMessage>);
  }

  /** A step report, as the worker posts it from inside a running command. */
  step(key: "gear" | "supports" | "helpers" | "numbers", done: number, total: number): void {
    this.onmessage?.({ data: { type: "step", key, done, total } } as MessageEvent<WorkerMessage>);
  }

  crash(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }

  private answer(m: Request): void {
    if (this.terminated) return;
    const measure = { calcMs: 1, memoryBytes: this.memory ?? 1000 + this.name, luaKb: 1 };
    const reply = (r: Reply) => this.onmessage?.({ data: r } as MessageEvent<Reply>);
    if (m.type === "loadBuild" && this.badXml.has((m as { xml: string }).xml)) {
      reply({ id: m.id, ok: false, type: m.type, error: "fake bad build" });
      return;
    }
    if (this.failTypes.has(m.type)) {
      reply({ id: m.id, ok: false, type: m.type, error: this.failWith ?? `fake ${m.type} failed` });
      return;
    }
    if (m.type === "createBuild" && m.skill === "bad") {
      reply({ id: m.id, ok: false, type: m.type, error: "not an active skill gem: bad\nstack" });
      return;
    }
    switch (m.type) {
      case "init":
        this.log.push(`ready ${this.name}`);
        reply({
          id: m.id,
          ok: true,
          type: "init",
          result: {
            instantiateMs: 1,
            startupMs: 1,
            writeMs: 1,
            luaStartMs: 1,
            translateMs: 0,
            compileMs: 0,
            luaFiles: 0,
            luaTranslated: 0,
            luaTranslatedBytes: 0,
            memoryBytes: 1,
            luaKb: 1,
          },
        });
        break;
      case "loadBuild": {
        this.nodes = 5;
        this.index = 1;
        const build = {
          className: "Witch",
          ascendancyName: "",
          level: 90,
          nodes: [1, 2, 3, 4, 5],
          weaponSetNodes: {},
          attributeChoices: {},
          skillGroups: [],
          mainSkillGroup: 1,
          stats: statsOf(this.nodes * 100 + this.index),
          points: { extra: 0, freeNodes: [] },
        } satisfies BuildInfo;
        reply({ id: m.id, ok: true, type: "loadBuild", result: { ...measure, build } });
        break;
      }
      case "setTree":
        this.nodes = m.tree.nodes.length;
        reply({
          id: m.id,
          ok: true,
          type: "setTree",
          result: {
            ...measure,
            stats: statsOf(this.nodes * 100 + this.index),
            unknownNodes: [],
            points: { extra: 0, freeNodes: [] },
          },
        });
        break;
      case "setMainSkill":
        this.index = m.index;
        reply({
          id: m.id,
          ok: true,
          type: "setMainSkill",
          result: { ...measure, stats: statsOf(this.nodes * 100 + this.index) },
        });
        break;
      case "uncounted":
        reply({
          id: m.id,
          ok: true,
          type: "uncounted",
          result: { ...measure, lines: [{ source: "node", name: "Notable", line: `nodes ${this.nodes}` }] },
        });
        break;
      case "exportBuild":
        reply({
          id: m.id,
          ok: true,
          type: "exportBuild",
          result: { ...measure, xml: `<build nodes="${this.nodes}"/>` },
        });
        break;
      case "evaluate":
        reply({
          id: m.id,
          ok: true,
          type: "evaluate",
          result: { ...measure, stats: statsOf(this.nodes * 100 + m.add.length) },
        });
        break;
      case "evaluateMany":
        // Life = nodes of the worker's tree * 100 + nodes added; null for a candidate that adds node 999
        reply({
          id: m.id,
          ok: true,
          type: "evaluateMany",
          result: {
            ...measure,
            results: m.candidates.map((c) =>
              c.add.includes(999) ? null : statsOf(this.nodes * 100 + c.add.length),
            ),
            errors: [],
          },
        });
        break;
      case "nodePower":
        reply({
          id: m.id,
          ok: true,
          type: "nodePower",
          result: {
            ...measure,
            base: statsOf(this.nodes * 100 + this.index),
            power: Object.fromEntries((m.nodeIds ?? [1, 2, 3, 4, 5, 6]).map((id) => [String(id), id * 2])),
            attributes: m.attributes === false ? null : { strength: 1, dexterity: 2, intelligence: 3 },
          },
        });
        break;
      case "listSkills":
        reply({
          id: m.id,
          ok: true,
          type: "listSkills",
          result: {
            ...measure,
            skills: Array.from({ length: this.skillCount }, (_, i) => ({
              id: i === 0 ? "g1" : `g${i + 1}`,
              name: "Skill",
              gemType: "Spell",
              tags: [],
              weaponTypes: [],
              minLevel: 0,
              attribute: null,
            })),
          },
        });
        break;
      case "rules":
        reply({
          id: m.id,
          ok: true,
          type: "rules",
          result: { ...measure, text: '{"levels":{"maxLevel":9}}' },
        });
        break;
      case "skillRules":
        if (m.skill === "nope") {
          reply({ id: m.id, ok: false, type: "skillRules", error: `unknown skill gem: ${m.skill}` });
        } else {
          reply({
            id: m.id,
            ok: true,
            type: "skillRules",
            result: { ...measure, text: `{"skill":"${m.skill}"}` },
          });
        }
        break;
      case "usableSkills":
        // the worker's build is gone afterwards; skills with an odd number have no figure
        this.nodes = 0;
        reply({
          id: m.id,
          ok: true,
          type: "usableSkills",
          result: { ...measure, ids: (m.ids ?? []).filter((id) => Number(id.slice(1)) % 2 === 0) },
        });
        break;
      case "listUniques":
        reply({
          id: m.id,
          ok: true,
          type: "listUniques",
          result: {
            ...measure,
            total: this.uniqueCount,
            slots: [{ slot: "Helmet", count: this.uniqueCount }],
            skipped: { unreleased: 0, race: 0, classRestricted: 1 },
          },
        });
        break;
      case "rankUniques": {
        // item i is in Helmet or Body Armour and changes the damage by (i * 7 mod 11) percent, so that ties occur
        const first = m.offset ?? 0;
        const last = Math.min(this.uniqueCount, first + (m.limit ?? this.uniqueCount));
        const candidates = Array.from({ length: Math.max(0, last - first) }, (_, k) => {
          const i = first + k;
          return {
            name: `u${String(i).padStart(3, "0")}`,
            base: "Base",
            slot: i % 2 === 0 ? ("Helmet" as const) : ("Body Armour" as const),
            levelRequirement: 1,
            damageChange: ((i * 7) % 11) / 100,
            survivalChange: -0.1,
            unmetAttributes: [],
            notCalculated: [],
            grantsSkill: null,
            costsSurvival: true,
            league: null,
            variant: null,
          };
        });
        reply({
          id: m.id,
          ok: true,
          type: "rankUniques",
          result: {
            ...measure,
            total: this.uniqueCount,
            offset: first,
            limit: m.limit ?? this.uniqueCount,
            candidates,
          },
        });
        break;
      }
      case "checkItem":
        reply({
          id: m.id,
          ok: true,
          type: "checkItem",
          result: {
            ...measure,
            check: {
              item: { name: "Tester's Find", base: "Test Ring", rarity: "RARE" },
              ownItems: false,
              slots: [],
            },
          },
        });
        break;
      case "measureWorn":
        reply({
          id: m.id,
          ok: true,
          type: "measureWorn",
          result: {
            ...measure,
            candidates: m.candidates.map((c) => ({
              slot: c.slot,
              name: c.name,
              damageChange: 0.5,
              survivalChange: -0.25,
              resistances: [],
            })),
          },
        });
        break;
      case "createBuild": {
        // the worker now holds a build of one node
        this.nodes = 1;
        this.index = 1;
        const build = {
          className: m.className,
          ascendancyName: m.ascendancyName ?? "",
          level: m.level,
          nodes: [1],
          weaponSetNodes: {},
          attributeChoices: {},
          skillGroups: [],
          mainSkillGroup: 1,
          stats: statsOf(this.nodes * 100 + this.index),
          points: { extra: 0, freeNodes: [] },
          gear: [{ slot: "Weapon 1", name: "Gear", base: "Base", mods: ["a mod"] }],
          gearTier: "typical" as const,
          supports: [{ id: "S1", name: "Support", tier: 1 }],
          skillDisabled: null,
          untemplated: [],
          ...(m.allMinions && { allMinions: 123 }),
        };
        reply({ id: m.id, ok: true, type: "createBuild", result: { ...measure, build } });
        break;
      }
      case "checkpoint": {
        // the worker now holds the checkpoint's tree
        this.nodes = m.tree.nodes.length;
        const build = {
          className: m.tree.className,
          ascendancyName: m.tree.ascendancyName,
          level: m.level,
          nodes: m.tree.nodes,
          weaponSetNodes: {},
          attributeChoices: {},
          skillGroups: [],
          mainSkillGroup: 1,
          stats: statsOf(this.nodes * 100 + this.index),
          points: { extra: 0, freeNodes: [] },
          gear: [],
          gearTier: m.tier,
          supports: [],
          skillDisabled: null,
          untemplated: [],
          gemLevel: m.level,
          unknownNodes: [],
          counted: {
            used: m.tree.nodes.length,
            ascendancyUsed: 0,
            weaponSet1: 0,
            weaponSet2: 0,
            extra: 0,
            max: 99,
          },
          resistancePenalty: -60,
        };
        reply({ id: m.id, ok: true, type: "checkpoint", result: { ...measure, build } });
        break;
      }
      case "setGearTier": {
        // the worker keeps its tree; the answer is the build with the other tier's gear
        const build = {
          className: "Witch",
          ascendancyName: "",
          level: 50,
          nodes: [1],
          weaponSetNodes: {},
          attributeChoices: {},
          skillGroups: [],
          mainSkillGroup: 1,
          stats: statsOf(this.nodes * 100 + this.index),
          points: { extra: 0, freeNodes: [] },
          gear: [{ slot: "Weapon 1", name: "Gear", base: "Base", mods: [`a ${m.tier} mod`] }],
          gearTier: m.tier,
          supports: [{ id: "S1", name: "Support", tier: 1 }],
          skillDisabled: null,
          untemplated: [],
        };
        reply({ id: m.id, ok: true, type: "setGearTier", result: { ...measure, build } });
        break;
      }
      case "setSupports": {
        const build = {
          className: "Witch",
          ascendancyName: "",
          level: 50,
          nodes: [1],
          weaponSetNodes: {},
          attributeChoices: {},
          skillGroups: [],
          mainSkillGroup: 1,
          stats: statsOf(this.nodes * 100 + this.index),
          points: { extra: 0, freeNodes: [] },
          gear: [],
          gearTier: null,
          supports: [{ id: "S2", name: `without ${m.exclude.join(",")}`, tier: 1 }],
          ...(m.onlyIfBetter && { changed: true }),
          skillDisabled: null,
          untemplated: [],
        };
        reply({ id: m.id, ok: true, type: "setSupports", result: { ...measure, build } });
        break;
      }
      case "powerGroups":
        reply({
          id: m.id,
          ok: true,
          type: "powerGroups",
          result: { ...measure, groups: [[this.nodes, 20], [30]] },
        });
        break;
    }
  }

  types(): string[] {
    return this.received.map((r) => r.type);
  }
}

function setup(options: Partial<PoolOptions> = {}, tweak?: (w: FakeWorker) => void) {
  const workers: FakeWorker[] = [];
  const log: string[] = [];
  const files: Array<[string, Uint8Array]> = [["a.lua", new Uint8Array([1, 2, 3])]];
  const createWorker = () => {
    const w = new FakeWorker(workers.length, log);
    tweak?.(w);
    workers.push(w);
    return w;
  };
  const start = () => EnginePool.start({ createWorker, files, size: 1, ...options });
  return { workers, log, files, start };
}

/** Lets pending promise callbacks run. */
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const ok = <T>(o: Outcome<T>): T => {
  if (o.status !== "ok") throw new Error("superseded");
  return o.value;
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("memoryLimitFor", () => {
  const MiB = 1024 * 1024;
  it("is half of the device's memory shared between the workers, from 763 MiB to 1 GiB", () => {
    expect(memoryLimitFor(8, 3)).toBe(1024 * MiB); // 1,365 MiB each, capped
    expect(memoryLimitFor(8, 4)).toBe(1024 * MiB);
    expect(memoryLimitFor(4, 1)).toBe(1024 * MiB);
    expect(memoryLimitFor(8, 5)).toBe(Math.round((8 * 1024 * MiB * 0.5) / 5)); // half of 8 GB over 5 workers
    expect(memoryLimitFor(4, 3)).toBe(763 * MiB); // 683 MiB each, raised to the floor
    expect(memoryLimitFor(4, 4)).toBe(763 * MiB);
    expect(memoryLimitFor(0.5, 1)).toBe(763 * MiB);
  });

  it("treats an unknown device memory as 2 GB, and never leaves the range", () => {
    expect(memoryLimitFor(undefined, 1)).toBe(1024 * MiB);
    expect(memoryLimitFor(undefined, 2)).toBe(763 * MiB);
    expect(memoryLimitFor(undefined, 4)).toBe(763 * MiB);
    for (const gb of [undefined, 0, 1, 2, 4, 8, 64])
      for (const workers of [0, 1, 2, 3, 4, 16]) {
        const limit = memoryLimitFor(gb, workers);
        expect(limit).toBeGreaterThanOrEqual(763 * MiB);
        expect(limit).toBeLessThanOrEqual(1024 * MiB);
      }
  });
});

describe("poolSize", () => {
  it("is cores minus one on a desktop, from 1 to 4", () => {
    const size = (cores: number) => poolSize({ cores, deviceMemoryGb: 16, coarsePointer: false });
    expect(size(1)).toBe(1);
    expect(size(2)).toBe(1);
    expect(size(4)).toBe(3);
    expect(size(8)).toBe(4);
    expect(size(32)).toBe(4);
  });

  it("is 1 on a phone, 2 from 8 GB of memory, 3 from 8 GB and 8 cores", () => {
    const size = (gb: number | undefined, cores = 6) =>
      poolSize({ cores, deviceMemoryGb: gb, coarsePointer: true });
    expect(size(undefined)).toBe(1);
    expect(size(4)).toBe(1);
    expect(size(6)).toBe(1);
    expect(size(8)).toBe(2);
    expect(size(12)).toBe(2);
    expect(size(8, 8)).toBe(3);
    expect(size(8, 12)).toBe(3);
    expect(size(4, 8)).toBe(1);
    expect(size(undefined, 8)).toBe(1);
  });
});

describe("EnginePool", () => {
  it("starts the given number of workers and hands every one the same files", async () => {
    const { workers, files, start } = setup({ size: 3 });
    const pool = await start();
    await settle();
    expect(pool.size).toBe(3);
    expect(workers).toHaveLength(3);
    for (const w of workers) {
      expect(w.received[0]).toMatchObject({ type: "init" });
      expect((w.received[0] as { files: unknown }).files).toBe(files);
    }
    pool.dispose();
  });

  it("answers loadBuild, setTree and setMainSkill from the display worker", async () => {
    const { start } = setup();
    const pool = await start();
    const info = ok(await pool.loadBuild("<x/>"));
    expect(info.stats.Life).toBe(501);
    expect(ok(await pool.setTree(tree(7))).stats.Life).toBe(701);
    expect(ok(await pool.setMainSkill(3)).Life).toBe(703);
    expect(await pool.exportBuild()).toBe('<build nodes="7"/>');
    expect(pool.version).toBe(3);
    pool.dispose();
  });

  it("asks worker 0 for the uncounted lines once per build state", async () => {
    const { start, workers } = setup();
    const pool = await start();
    await expect(pool.uncounted()).rejects.toThrow(/No build is loaded/);
    ok(await pool.loadBuild("<x/>"));
    ok(await pool.setTree(tree(7)));
    const first = ok(await pool.uncounted());
    expect(first).toEqual([{ source: "node", name: "Notable", line: "nodes 7" }]);
    expect(ok(await pool.uncounted())).toBe(first);
    expect((workers[0] as FakeWorker).types().filter((t) => t === "uncounted")).toHaveLength(1);
    ok(await pool.setTree(tree(8)));
    expect(ok(await pool.uncounted())[0]?.line).toBe("nodes 8");
    pool.dispose();
  });

  it("refuses setTree, setMainSkill, export and evaluateMany before a build is loaded", async () => {
    const { start } = setup();
    const pool = await start();
    await expect(pool.setTree(tree(1))).rejects.toThrow(/No build is loaded/);
    await expect(pool.setMainSkill(1)).rejects.toThrow(/No build is loaded/);
    await expect(pool.exportBuild()).rejects.toThrow(/No build is loaded/);
    await expect(pool.evaluateMany([])).rejects.toThrow(/No build is loaded/);
    pool.dispose();
  });

  describe("latest wins on the display worker", () => {
    it("drops waiting requests and the result of an older one that was already running", async () => {
      const { workers, start } = setup();
      const pool = await start();
      await pool.loadBuild("<x/>");
      const w = workers[0] as FakeWorker;
      w.hold = true;
      const a = pool.setTree(tree(10));
      await settle();
      expect(w.heldCount).toBe(1); // A is running
      const b = pool.setTree(tree(20));
      const c = pool.setTree(tree(30));
      await expect(b).resolves.toEqual({ status: "superseded" }); // B never ran
      w.release(); // A finishes, but C has been asked for since
      await expect(a).resolves.toEqual({ status: "superseded" });
      await settle();
      expect(w.heldCount).toBe(1); // C is running
      w.release();
      expect(ok(await c).stats.Life).toBe(3001);
      expect(
        w.received
          .filter((r) => r.type === "setTree")
          .map((r) => (r as { tree: TreeSpec }).tree.nodes.length),
      ).toEqual([10, 30]);
      pool.dispose();
    });

    it("a setTree does not replace a pending load, and a load is always answered", async () => {
      const { workers, start } = setup();
      const pool = await start();
      const w = workers[0] as FakeWorker;
      w.hold = true;
      const load = pool.loadBuild("<x/>");
      const set = pool.setTree(tree(9));
      await settle();
      w.release(); // load
      await settle();
      w.release(); // tree
      expect(ok(await load).nodes).toHaveLength(5);
      expect(ok(await set).stats.Life).toBe(901);
      pool.dispose();
    });

    it("a newer load replaces an older load and what was asked of the old build", async () => {
      const { workers, start } = setup();
      const pool = await start();
      await pool.loadBuild("<first/>");
      const w = workers[0] as FakeWorker;
      w.hold = true;
      const running = pool.setTree(tree(4)); // in flight
      await settle();
      const oldMain = pool.setMainSkill(2); // waits behind it
      const next = pool.loadBuild("<second/>");
      await expect(oldMain).resolves.toEqual({ status: "superseded" });
      w.release();
      await expect(running).resolves.toEqual({ status: "superseded" });
      await settle();
      w.release(); // load of the second build
      expect(ok(await next).nodes).toHaveLength(5);
      expect(w.types()).toEqual(["init", "loadBuild", "setTree", "loadBuild"]);
      pool.dispose();
    });

    it("does not send a request when a newer one of its kind arrives before the worker is free", async () => {
      const { workers, start } = setup();
      const pool = await start();
      await pool.loadBuild("<x/>");
      const w = workers[0] as FakeWorker;
      const a = pool.setMainSkill(2);
      const b = pool.setMainSkill(3);
      await expect(a).resolves.toEqual({ status: "superseded" });
      expect(ok(await b).Life).toBe(503);
      expect(w.received.filter((r) => r.type === "setMainSkill")).toHaveLength(1);
      pool.dispose();
    });
  });

  describe("time limits and restarts", () => {
    it("stops a worker that does not answer, starts a new one at the current state, and fails only that request", async () => {
      const { workers, log, start } = setup({ silenceMs: 5_000, hardFactor: 1 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      const first = workers[0] as FakeWorker;
      first.hang = true;
      const stuck = pool.setTree(tree(8));
      const caught = stuck.catch((e) => e);
      await vi.advanceTimersByTimeAsync(4_999);
      expect(first.terminated).toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      const error = await caught;
      expect(error).toBeInstanceOf(EngineTimeoutError);
      expect(error.message).toMatch(/stopped answering setTree: silent for 5000 ms/);
      await settle();
      expect(first.terminated).toBe(true);
      expect(workers).toHaveLength(2);
      const second = workers[1] as FakeWorker;
      // brought to the current state: the build is loaded again, the failed tree is not tried a second time
      expect(second.types()).toEqual(["init", "loadBuild"]);
      expect(log.indexOf("ready 1")).toBeGreaterThan(-1);
      // and it goes on working
      expect(ok(await pool.setTree(tree(6))).stats.Life).toBe(601);
      pool.dispose();
    });

    it("keeps a call that stays alive past its limit, and fails a silent one after silenceMs", async () => {
      const { workers, start } = setup({ silenceMs: 3_000 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      const w = workers[0] as FakeWorker;
      w.hold = true;
      const slow = pool.setTree(tree(8)).catch((e: unknown) => e);
      // the limit of a calculation is 5 s; the engine says it is alive every 2 s for 20 s
      for (let i = 0; i < 10; i++) {
        await vi.advanceTimersByTimeAsync(2_000);
        w.alive();
      }
      expect(w.terminated).toBe(false);
      w.release();
      expect(await slow).toMatchObject({ status: "ok" });
      // now it goes silent
      w.hang = true;
      const silent = pool.setMainSkill(2).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(2_999);
      expect(w.terminated).toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      expect(await silent).toBeInstanceOf(EngineTimeoutError);
      expect(w.terminated).toBe(true);
      pool.dispose();
    });

    it("fails a call that is alive for ever at hardFactor times its limit", async () => {
      const { workers, start } = setup({ silenceMs: 3_000, hardFactor: 4 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      const w = workers[0] as FakeWorker;
      w.hold = true;
      const stuck = pool.setTree(tree(8)).catch((e: unknown) => e);
      let error: unknown;
      void stuck.then((e) => {
        error = e;
      });
      for (let i = 0; i < 9; i++) {
        await vi.advanceTimersByTimeAsync(2_000);
        w.alive();
      }
      expect(error).toBeUndefined(); // 18 s of a 20 s limit (4 x 5 s)
      await vi.advanceTimersByTimeAsync(2_001);
      expect(error).toBeInstanceOf(EngineTimeoutError);
      expect((error as Error).message).toMatch(/did not answer setTree within 20000 ms/);
      expect(w.terminated).toBe(true);
      pool.dispose();
    });

    it("does not count the time the page is hidden", async () => {
      let visible = true;
      const listeners = new Set<() => void>();
      const visibility = {
        visible: () => visible,
        subscribe: (l: () => void) => {
          listeners.add(l);
          return () => listeners.delete(l);
        },
      };
      const set = (v: boolean) => {
        visible = v;
        for (const l of [...listeners]) l();
      };
      const { workers, start } = setup({ silenceMs: 3_000, visibility });
      const pool = await start();
      await pool.loadBuild("<x/>");
      const w = workers[0] as FakeWorker;
      w.hold = true;
      const waiting = pool.setTree(tree(8)).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(2_000);
      set(false);
      await vi.advanceTimersByTimeAsync(600_000);
      expect(w.terminated).toBe(false);
      set(true); // the silence starts again from zero
      await vi.advanceTimersByTimeAsync(2_999);
      expect(w.terminated).toBe(false);
      w.release();
      expect(await waiting).toMatchObject({ status: "ok" });
      pool.dispose();
    });

    it("replaces a worker that reports an error, and fails the request that was running", async () => {
      const { workers, start } = setup();
      const pool = await start();
      await pool.loadBuild("<x/>");
      const first = workers[0] as FakeWorker;
      first.hold = true;
      const running = pool.setTree(tree(8));
      const caught = running.catch((e) => e);
      await settle();
      first.crash("out of memory");
      expect(await caught).toBeInstanceOf(EngineWorkerError);
      await settle();
      expect(first.terminated).toBe(true);
      expect(workers).toHaveLength(2);
      expect((workers[1] as FakeWorker).types()).toEqual(["init", "loadBuild"]);
      pool.dispose();
    });

    it("does not restart a worker for an error answer from PoB2 and keeps going", async () => {
      const { workers, start } = setup();
      const pool = await start();
      await pool.loadBuild("<x/>");
      const w = workers[0] as FakeWorker;
      w.failTypes.add("setTree");
      await expect(pool.setTree(tree(3))).rejects.toThrow(new EngineError("fake setTree failed"));
      w.failTypes.clear();
      expect(workers).toHaveLength(1);
      expect(w.terminated).toBe(false);
      expect(ok(await pool.setMainSkill(2)).Life).toBe(502);
      // the tree that failed is not sent again with the next change
      expect(w.received.filter((r) => r.type === "setTree")).toHaveLength(1);
      pool.dispose();
    });

    it("fails start when worker 0 does not start within the limit", async () => {
      const { workers, start } = setup({}, (w) => {
        w.hang = true;
      });
      const result = start().catch((e) => e);
      await vi.advanceTimersByTimeAsync(180_001);
      expect(await result).toBeInstanceOf(EngineTimeoutError);
      expect((workers[0] as FakeWorker).terminated).toBe(true);
    });

    it("fails a start that lives but makes no progress for the stall limit, and not one that keeps progressing", async () => {
      const { workers, start } = setup({ startStallMs: 60_000, silenceMs: 30_000 }, (w) => {
        w.hang = true;
      });
      const result = start().catch((e) => e);
      let error: unknown;
      void result.then((e) => {
        error = e;
      });
      await vi.advanceTimersByTimeAsync(1);
      const w = workers[0] as FakeWorker;
      // alive every 10 s, progress every 50 s: still starting after 4 minutes (the limit here is 60 s without progress)
      for (let i = 1; i <= 24; i++) {
        await vi.advanceTimersByTimeAsync(10_000);
        w.alive();
        if (i % 5 === 0) w.progress();
      }
      expect(error).toBeUndefined();
      // no progress any more, but alive: fails after the stall limit
      // (the last progress was at 200 s, now it is 240 s)
      await vi.advanceTimersByTimeAsync(10_000);
      w.alive();
      expect(error).toBeUndefined();
      await vi.advanceTimersByTimeAsync(10_001);
      expect(error).toBeInstanceOf(EngineTimeoutError);
      expect(w.terminated).toBe(true);
    });

    it("fails the waiting requests when no new worker can be started, and tries again with the next request", async () => {
      let hangNew = false;
      const { workers, start } = setup({ startTimeoutMs: 1000, silenceMs: 5_000, hardFactor: 1 }, (w) => {
        w.hang = hangNew;
      });
      const pool = await start();
      await pool.loadBuild("<x/>");
      (workers[0] as FakeWorker).hang = true;
      hangNew = true; // the replacement does not start
      const stuck = pool.setTree(tree(8)).catch((e) => e);
      const waiting = pool.setMainSkill(2).catch((e) => e);
      await vi.advanceTimersByTimeAsync(5_001);
      expect(await stuck).toBeInstanceOf(EngineTimeoutError);
      await vi.advanceTimersByTimeAsync(1_001);
      const error = await waiting;
      expect(error).toBeInstanceOf(EngineTimeoutError);
      expect(error.message).toMatch(/did not start within 1000 ms/);
      expect(workers[1]?.terminated).toBe(true);
      // the next request starts yet another worker, and that one works
      hangNew = false;
      const next = pool.loadBuild("<y/>");
      await vi.advanceTimersByTimeAsync(1_001);
      expect(ok(await next).nodes).toHaveLength(5);
      expect(workers.at(-1)?.terminated).toBe(false);
      pool.dispose();
    });
  });

  describe("recycling", () => {
    it("starts the new worker first, hands the state over, and ends the old one last", async () => {
      const { workers, log, start } = setup({ recycleAfter: 4 });
      const pool = await start();
      await pool.loadBuild("<x/>"); // 1
      await pool.setTree(tree(7)); // 2
      await pool.setMainSkill(2); // 3
      expect(workers).toHaveLength(1);
      // the new worker's start is held back, so that the order can be seen
      const old = workers[0] as FakeWorker;
      const created = workers.length;
      const held = vi.fn();
      const pending = pool.setTree(tree(9)); // 4: reaches the limit
      await settle();
      expect(workers).toHaveLength(created + 1);
      const fresh = workers[created] as FakeWorker;
      expect(fresh.types()).toContain("init");
      held();
      await settle();
      await pending;
      await settle();
      expect(fresh.types()).toEqual(["init", "loadBuild", "setTree", "setMainSkill"]);
      expect(old.terminated).toBe(true);
      expect(log.indexOf("ready 1")).toBeLessThan(log.indexOf("terminate 0"));
      // the display goes on with the new worker, at the state of the old one
      expect(ok(await pool.setMainSkill(3)).Life).toBe(903);
      expect(fresh.nodes).toBe(9);
      pool.dispose();
    });

    it("keeps the old worker running until the new one is ready", async () => {
      let holdNew = false;
      const { workers, log, start } = setup({ recycleAfter: 2 }, (w) => {
        if (holdNew) w.hold = true;
      });
      const pool = await start();
      await pool.loadBuild("<x/>"); // 1
      holdNew = true;
      await pool.setTree(tree(7)); // 2: limit reached, the new worker is being started
      await settle();
      expect(workers).toHaveLength(2);
      const old = workers[0] as FakeWorker;
      const fresh = workers[1] as FakeWorker;
      expect(old.terminated).toBe(false);
      // the old worker still serves the display
      expect(ok(await pool.setMainSkill(2)).Life).toBe(702);
      expect(old.terminated).toBe(false);
      fresh.hold = false;
      fresh.release(); // init answer
      await settle();
      await vi.advanceTimersByTimeAsync(0);
      expect(log).toContain("ready 1");
      expect(old.terminated).toBe(true);
      pool.dispose();
    });

    it("also happens when a worker's memory is above the limit", async () => {
      const { workers, start } = setup({ memoryLimitBytes: 500 });
      const pool = await start();
      await pool.loadBuild("<x/>"); // the fake reports 1000 bytes
      await settle();
      await vi.advanceTimersByTimeAsync(0);
      expect(workers.length).toBeGreaterThanOrEqual(2);
      expect((workers[0] as FakeWorker).terminated).toBe(true);
      expect(pool.memoryReport().restarts).toEqual({ count: 0, memory: 1 });
      pool.dispose();
    });

    it("does not replace a worker again for its memory when the replacement is over the limit at once", async () => {
      // every worker reports 9,000 bytes against a limit of 500: a replacement is no smaller than what it replaces
      const { workers, start } = setup({ memoryLimitBytes: 500 }, (w) => {
        w.memory = 9000;
      });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await settle();
      await vi.advanceTimersByTimeAsync(0);
      expect(workers).toHaveLength(2);
      for (let k = 1; k <= 5; k++) {
        await pool.setTree(tree(k));
        await settle();
        await vi.advanceTimersByTimeAsync(0);
      }
      expect(workers).toHaveLength(2);
      expect(pool.memoryReport().restarts).toEqual({ count: 0, memory: 1 });
      expect(pool.memoryReport().peakBytes).toBe(9000);
      pool.dispose();
    });

    it("replaces a worker that started over the limit once it grows well beyond where it started", async () => {
      const { workers, start } = setup({ memoryLimitBytes: 500 }, (w) => {
        w.memory = 9000;
      });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await settle();
      await vi.advanceTimersByTimeAsync(0);
      await pool.setTree(tree(1)); // the replacement answers for the first time: 9,000 is its starting point
      (workers[1] as FakeWorker).memory = 9000 + 300 * 1024 * 1024;
      await pool.setTree(tree(2));
      await settle();
      await vi.advanceTimersByTimeAsync(0);
      expect(workers).toHaveLength(3);
      expect(pool.memoryReport().restarts.memory).toBe(2);
      pool.dispose();
    });

    it("never replays a rejected load: a helper is recycled once and no new worker starts on every call", async () => {
      const { workers, start } = setup({ size: 2, recycleAfter: 3, candidateWeight: 1 }, (w) => {
        w.badXml.add("<rejected/>");
      });
      const pool = await start();
      await pool.loadBuild("<good/>");
      await expect(pool.loadBuild("<rejected/>")).rejects.toThrow(/fake bad build/);
      const one = [{ add: [1], remove: [] }];
      for (let k = 0; k < 8; k++) {
        await pool.evaluateMany(one).catch(() => {});
        await settle();
        await vi.advanceTimersByTimeAsync(0);
      }
      for (const w of workers.slice(2)) {
        const loads = w.received.filter((m) => m.type === "loadBuild") as Array<{ xml?: string }>;
        expect(loads.some((m) => m.xml === "<rejected/>")).toBe(false);
      }
      expect(pool.memoryReport().restarts.count).toBeLessThanOrEqual(2);
      expect(workers.length).toBeLessThanOrEqual(4);
      pool.dispose();
    });

    it("counts a replacement after many calculations apart from one for memory", async () => {
      const { start } = setup({ recycleAfter: 2 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(1));
      await settle();
      await vi.advanceTimersByTimeAsync(0);
      expect(pool.memoryReport().restarts).toEqual({ count: 1, memory: 0 });
      pool.dispose();
    });
  });

  describe("version sync", () => {
    const one = [{ add: [1], remove: [] }];

    it("brings a helper to the current build, display tree and main skill before it evaluates", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      await pool.setMainSkill(2);
      const helper = workers[1] as FakeWorker;
      expect(helper.types()).toEqual(["init"]);
      expect(pool.status().map((s) => s.version)).toEqual([3, 0]);

      const r = ok(await pool.evaluateMany(one));
      expect(r[0]?.Life).toBe(701); // the display tree of 7 nodes plus one
      expect(helper.types()).toEqual(["init", "loadBuild", "setTree", "setMainSkill", "evaluateMany"]);
      expect(pool.status().map((s) => s.version)).toEqual([3, 3]);

      // nothing changed: the helper is not brought up to date again
      await pool.evaluateMany(one);
      expect(helper.types().slice(5)).toEqual(["evaluateMany"]);

      // the display tree changes: the helper gets it before the next evaluation
      await pool.setTree(tree(9));
      expect(ok(await pool.evaluateMany(one))[0]?.Life).toBe(901);
      expect(helper.types().slice(6)).toEqual(["setTree", "evaluateMany"]);
      // the display changes the main skill
      await pool.setMainSkill(3);
      await pool.evaluateMany(one);
      expect(helper.types().slice(8)).toEqual(["setMainSkill", "evaluateMany"]);
      // worker 0 was not used for it
      expect((workers[0] as FakeWorker).types()).not.toContain("evaluateMany");
      pool.dispose();
    });

    it("loads a new build into a helper that has an old one, and sets the display tree again", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<a/>");
      await pool.setTree(tree(8));
      await pool.evaluateMany(one);
      await pool.loadBuild("<b/>");
      expect(ok(await pool.evaluateMany(one))[0]?.Life).toBe(501); // the new build has no display tree yet
      expect((workers[1] as FakeWorker).types()).toEqual([
        "init",
        "loadBuild",
        "setTree",
        "evaluateMany",
        "loadBuild",
        "evaluateMany",
      ]);
      pool.dispose();
    });

    it.each([
      ["display tree", (pool: EnginePool) => pool.setTree(tree(6))],
      ["main skill", (pool: EnginePool) => pool.setMainSkill(2)],
    ])("says superseded when the %s changed while it was evaluating", async (_name, change) => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<a/>");
      await pool.evaluateMany(one); // the helper has the build
      const helper = workers[1] as FakeWorker;
      helper.hold = true;
      const running = pool.evaluateMany(one);
      await settle();
      await change(pool);
      helper.release();
      await expect(running).resolves.toEqual({ status: "superseded" });
      pool.dispose();
    });

    it("works on worker 0 as it is when the pool has one worker: no reload, no putting back", async () => {
      const { workers, start } = setup();
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      expect(ok(await pool.evaluateMany(one))[0]?.Life).toBe(701);
      const w = workers[0] as FakeWorker;
      expect(w.types()).toEqual(["init", "loadBuild", "setTree", "evaluateMany"]);
      expect(ok(await pool.setMainSkill(2)).Life).toBe(702);
      expect(w.types().slice(-2)).toEqual(["evaluateMany", "setMainSkill"]);
      pool.dispose();
    });
  });

  describe("evaluateMany and nodePower", () => {
    const changes = (n: number): { add: number[]; remove: number[] }[] =>
      Array.from({ length: n }, (_, i) => ({
        add: Array.from({ length: i % 4 }, (_, k) => 100 + k),
        remove: [],
      }));

    it("cuts a batch over the helpers, answers in order, and never uses the display worker", async () => {
      const { workers, start } = setup({ size: 3 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      await pool.setMainSkill(2);
      const batch = changes(20);
      const r = ok(await pool.evaluateMany(batch));
      expect(r.map((s) => s?.Life)).toEqual(batch.map((c) => 700 + c.add.length)); // the display tree of 7 nodes
      const [w0, w1, w2] = workers as [FakeWorker, FakeWorker, FakeWorker];
      expect(w0.types()).not.toContain("evaluateMany");
      const sizes = [w1, w2].map((w) =>
        w.received
          .filter((m) => m.type === "evaluateMany")
          .map((m) => (m as { candidates: unknown[] }).candidates.length),
      );
      expect(sizes[0]?.length).toBeGreaterThan(0);
      expect(sizes[1]?.length).toBeGreaterThan(0);
      expect(sizes.flat().reduce((a, b) => a + b, 0)).toBe(20);
      // the helpers hold the build, the display tree and the main skill
      expect(w1.types().slice(0, 4)).toEqual(["init", "loadBuild", "setTree", "setMainSkill"]);
      pool.dispose();
    });

    it("keeps null for a refused candidate and answers an empty batch", async () => {
      const { start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      const r = ok(
        await pool.evaluateMany([
          { add: [999], remove: [] },
          { add: [1], remove: [] },
        ]),
      );
      expect(r[0]).toBeNull();
      expect(r[1]?.Life).toBe(501);
      expect(ok(await pool.evaluateMany([]))).toEqual([]);
      pool.dispose();
    });

    it("says superseded when the build changed while it ran", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<a/>");
      await pool.evaluateMany([{ add: [1], remove: [] }]); // the helper has the build
      const helper = workers[1] as FakeWorker;
      helper.hold = true;
      const running = pool.evaluateMany([{ add: [1], remove: [] }]);
      await settle();
      await pool.setMainSkill(2);
      helper.release();
      await expect(running).resolves.toEqual({ status: "superseded" });
      pool.dispose();
    });

    it("fails with the error of a worker, and a batch counts toward the recycling by candidateWeight", async () => {
      const { workers, start } = setup({ size: 2, recycleAfter: 10, candidateWeight: 1 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      (workers[1] as FakeWorker).failTypes.add("evaluateMany");
      await expect(pool.evaluateMany([{ add: [1], remove: [] }])).rejects.toThrow(/fake evaluateMany failed/);
      (workers[1] as FakeWorker).failTypes.clear();
      ok(await pool.evaluateMany(changes(12)));
      await settle();
      // 12 calculations on one helper is more than recycleAfter: a new helper took its place
      expect(workers.length).toBeGreaterThan(2);
      pool.dispose();
    });

    it("does not replace a helper for the number of candidates it calculated, but for a setTree count as before", async () => {
      const { workers, start } = setup({ size: 2, recycleAfter: 10 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      for (let i = 0; i < 20; i++) ok(await pool.evaluateMany(changes(12))); // 240 candidates, 2.4 counted
      ok(
        await pool.nodePower(
          "Life",
          Array.from({ length: 400 }, (_, i) => i + 1),
        ),
      );
      await settle();
      expect(workers).toHaveLength(2);
      pool.dispose();
    });

    it("a helper replaced for its memory comes back at the current state before it takes the next part", async () => {
      // the first helper reports a memory over the limit once it has the state; its replacements report little
      const { workers, start } = setup({ size: 2, memoryLimitBytes: 5000 }, (w) => {
        w.memory = w.name === 1 ? 9000 : 100;
      });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      await pool.setMainSkill(2);
      expect(ok(await pool.evaluateMany([{ add: [1], remove: [] }]))[0]?.Life).toBe(701);
      for (let i = 0; i < 10; i++) await settle();
      const fresh = workers.at(-1) as FakeWorker;
      expect(fresh).not.toBe(workers[1]);
      expect(workers[1]?.terminated).toBe(true);
      // the replacement gets the build, the display tree and the main skill before it takes a part
      expect(ok(await pool.evaluateMany([{ add: [1, 2], remove: [] }]))[0]?.Life).toBe(702);
      expect(fresh.types()).toEqual(["init", "loadBuild", "setTree", "setMainSkill", "evaluateMany"]);
      pool.dispose();
    });

    it("cuts the node list of nodePower over the helpers and puts the answers together", async () => {
      const { workers, start } = setup({ size: 3 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      const ids = Array.from({ length: 30 }, (_, i) => 1000 + i);
      const r = ok(await pool.nodePower("TotalDPS", ids));
      expect(Object.keys(r.power)).toHaveLength(30);
      expect(r.power["1007"]).toBe(2014);
      expect(r.base.Life).toBe(501);
      // only the first part asks for the attributes
      const asked = (workers.slice(1) as FakeWorker[])
        .flatMap((w) => w.received.filter((m) => m.type === "nodePower"))
        .map((m) => (m as { attributes?: boolean }).attributes);
      expect(asked.filter((a) => a !== false)).toHaveLength(1);
      expect(asked.length).toBeGreaterThan(1);
      expect(r.attributes).toEqual({ strength: 1, dexterity: 2, intelligence: 3 });
      expect(ok(await pool.nodePower("TotalDPS", ids, { attributes: false })).attributes).toBeNull();
      const used = (workers.slice(1) as FakeWorker[]).map((w) => w.types().includes("nodePower"));
      expect(used).toEqual([true, true]);
      expect(workers[0]?.types()).not.toContain("nodePower");
      pool.dispose();
    });

    it("lets one worker do the default node list", async () => {
      const { workers, start } = setup({ size: 3 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      const r = ok(await pool.nodePower("Life"));
      expect(Object.keys(r.power)).toHaveLength(6);
      const requests = (workers.slice(1) as FakeWorker[]).flatMap((w) =>
        w.received.filter((m) => m.type === "nodePower"),
      );
      expect(requests).toHaveLength(1);
      expect(requests[0]).toEqual(expect.objectContaining({ stat: "Life" }));
      expect("nodeIds" in (requests[0] as object)).toBe(false);
      pool.dispose();
    });

    it("powerGroups asks a helper at the current state and says superseded when the display changed", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      expect(ok(await pool.powerGroups())).toEqual([[7, 20], [30]]);
      expect((workers[1] as FakeWorker).types()).toEqual(["init", "loadBuild", "setTree", "powerGroups"]);
      const helper = workers[1] as FakeWorker;
      helper.hold = true;
      const running = pool.powerGroups();
      await settle();
      await pool.setTree(tree(8));
      helper.release();
      await expect(running).resolves.toEqual({ status: "superseded" });
      pool.dispose();
    });

    describe("verifyTree", () => {
      it("gives setTree's numbers on a helper and sets the display tree back behind the answer", async () => {
        const { workers, start } = setup({ size: 2 });
        const pool = await start();
        await pool.loadBuild("<x/>");
        await pool.setTree(tree(7));
        expect(ok(await pool.verifyTree(tree(9))).Life).toBe(901);
        const helper = workers[1] as FakeWorker;
        await settle();
        // the helper went back to the tree on screen before its next use
        expect(helper.nodes).toBe(7);
        expect(helper.types().slice(-3)).toEqual(["setTree", "setTree", "setTree"].slice(0, 3));
        expect(ok(await pool.evaluateMany([{ add: [1], remove: [] }]))[0]?.Life).toBe(701);
        expect((workers[0] as FakeWorker).types()).not.toContain("evaluateMany");
        pool.dispose();
      });

      it("loads the build again when the display shows the build's own tree", async () => {
        const { workers, start } = setup({ size: 2 });
        const pool = await start();
        await pool.loadBuild("<x/>");
        expect(ok(await pool.verifyTree(tree(9))).Life).toBe(901);
        await settle();
        const helper = workers[1] as FakeWorker;
        expect(helper.nodes).toBe(5);
        expect(helper.types().slice(-2)).toEqual(["setTree", "loadBuild"]);
        pool.dispose();
      });

      it("uses worker 0 of a pool of one and the display catches up again", async () => {
        const { workers, start } = setup();
        const pool = await start();
        await pool.loadBuild("<x/>");
        await pool.setTree(tree(7));
        expect(ok(await pool.verifyTree(tree(9))).Life).toBe(901);
        await settle();
        expect((workers[0] as FakeWorker).nodes).toBe(7);
        pool.dispose();
      });

      it("says superseded when the display changed while it ran, and refuses before a build is loaded", async () => {
        const { workers, start } = setup({ size: 2 });
        const pool = await start();
        await expect(pool.verifyTree(tree(1))).rejects.toThrow(/No build is loaded/);
        await pool.loadBuild("<a/>");
        await pool.verifyTree(tree(2)); // the helper has the build
        await settle();
        const helper = workers[1] as FakeWorker;
        helper.hold = true;
        const running = pool.verifyTree(tree(6));
        await settle();
        await pool.setMainSkill(2);
        helper.release();
        await expect(running).resolves.toEqual({ status: "superseded" });
        pool.dispose();
      });
    });

    describe("checkItem", () => {
      it("runs on a helper, not on worker 0, and answers the engine's check", async () => {
        const { workers, start } = setup({ size: 2 });
        const pool = await start();
        await pool.loadBuild("<screen/>");
        const checked = ok(await pool.checkItem("some text", "Ring 1"));
        expect(checked.item.name).toBe("Tester's Find");
        expect(workers[0]?.types()).not.toContain("checkItem");
        const helper = workers[1] as FakeWorker;
        expect(helper.types()).toContain("checkItem");
        expect(helper.received.find((r) => r.type === "checkItem")).toMatchObject({
          text: "some text",
          slot: "Ring 1",
        });
        pool.dispose();
      });

      it("refuses with a sentence while a frame is set, and without a build", async () => {
        const { workers, start } = setup({ size: 2 });
        const pool = await start();
        await expect(pool.checkItem("x")).rejects.toThrow("Make or import a build first.");
        await pool.loadBuild("<screen/>");
        await pool.setFrame(await encodePobCode("<framed/>"));
        await expect(pool.checkItem("x")).rejects.toThrow(
          "Wait until Optimise has finished, then check the item.",
        );
        expect((workers[1] as FakeWorker).types()).not.toContain("checkItem");
        await pool.setFrame(null);
        ok(await pool.checkItem("x"));
        pool.dispose();
      });

      it("is superseded when the build changes meanwhile", async () => {
        const { workers, start } = setup({ size: 2 });
        const pool = await start();
        await pool.loadBuild("<screen/>");
        ok(await pool.checkItem("x")); // the helper has the build
        await settle();
        const helper = workers[1] as FakeWorker;
        helper.hold = true;
        const running = pool.checkItem("x");
        await settle();
        await pool.setMainSkill(2);
        helper.release();
        await expect(running).resolves.toEqual({ status: "superseded" });
        pool.dispose();
      });
    });

    describe("compareGuide", () => {
      const loads = (w: FakeWorker): string[] =>
        w.received.flatMap((r) => (r.type === "loadBuild" ? [r.xml] : []));

      it("loads the guide on a helper, leaves worker 0 and the wanted state alone, and brings the helper back", async () => {
        const { workers, start } = setup({ size: 2 });
        const pool = await start();
        await pool.loadBuild("<screen/>");
        await pool.setTree(tree(7));
        const display = workers[0] as FakeWorker;
        const helper = workers[1] as FakeWorker;
        const before = display.received.length;
        const info = await pool.compareGuide("<guide/>");
        expect(info.className).toBe("Witch");
        await settle();
        expect(display.received.length).toBe(before);
        expect(loads(helper)).toEqual(["<guide/>", "<screen/>"]);
        // no syncForEvaluation before the guide: the guide is the first load of the helper
        expect(helper.received.filter((r) => r.type === "loadBuild")[0]).toMatchObject({ xml: "<guide/>" });
        // the wanted state is unchanged: the next evaluation finds the screen's build and tree on the helper
        expect(helper.received.at(-1)?.type).toBe("setTree");
        pool.dispose();
      });

      it("brings the only worker of a pool of one back to the build on screen", async () => {
        const { workers, start } = setup({ size: 1 });
        const pool = await start();
        await pool.loadBuild("<screen/>");
        await pool.setTree(tree(7));
        await pool.compareGuide("<guide/>");
        await settle();
        const w = workers[0] as FakeWorker;
        expect(loads(w)).toEqual(["<screen/>", "<guide/>", "<screen/>"]);
        const stats = ok(await pool.setMainSkill(1));
        expect(stats.Life).toBe(7 * 100 + 1);
        pool.dispose();
      });

      it("loads the screen's build again when the reload after the guide failed once", async () => {
        let loadsSeen = 0;
        const { workers, start } = setup({ size: 1 }, (w) => {
          const post = w.postMessage.bind(w);
          w.postMessage = (m) => {
            if (m.type === "loadBuild") loadsSeen++;
            // the third load is the reload after the guide
            if (loadsSeen === 3 && m.type === "loadBuild") w.failTypes.add("loadBuild");
            else w.failTypes.delete("loadBuild");
            post(m);
          };
        });
        const pool = await start();
        await pool.loadBuild("<screen/>");
        await pool.setTree(tree(7));
        await pool.compareGuide("<guide/>");
        await settle();
        const w = workers[0] as FakeWorker;
        // the failed reload is not taken as done: it is tried again at once
        expect(loads(w)).toEqual(["<screen/>", "<guide/>", "<screen/>", "<screen/>"]);
        const stats = ok(await pool.setMainSkill(1));
        await settle();
        expect(loads(w)).toEqual(["<screen/>", "<guide/>", "<screen/>", "<screen/>"]);
        expect(stats.Life).toBe(7 * 100 + 1);
        pool.dispose();
      });

      it("fails a waiting request instead of leaving it open when the reload keeps failing", async () => {
        let loadsSeen = 0;
        const { start } = setup({ size: 1 }, (w) => {
          const post = w.postMessage.bind(w);
          w.postMessage = (m) => {
            if (m.type === "loadBuild") loadsSeen++;
            // every load after the guide fails
            if (loadsSeen >= 3 && m.type === "loadBuild") w.failTypes.add("loadBuild");
            post(m);
          };
        });
        const pool = await start();
        await pool.loadBuild("<screen/>");
        await pool.setTree(tree(7));
        await pool.compareGuide("<guide/>");
        await settle();
        await expect(pool.setMainSkill(1)).rejects.toThrow();
        pool.dispose();
      });

      it("refuses without a build, and with a frame set the way back loads the frame", async () => {
        const { workers, start } = setup({ size: 2 });
        const pool = await start();
        await expect(pool.compareGuide("<guide/>")).rejects.toThrow("Make or import a build first.");
        await pool.loadBuild("<screen/>");
        await pool.setFrame(await encodePobCode("<framed/>"));
        await pool.compareGuide("<guide/>");
        await settle();
        expect(loads(workers[1] as FakeWorker)).toEqual(["<guide/>", "<framed/>"]);
        expect(loads(workers[0] as FakeWorker)).toEqual(["<screen/>"]);
        pool.dispose();
      });

      it("replaces a worker that PoB2 reported an error on, shows a sentence of its own and goes on calculating", async () => {
        const { workers, start } = setup({ size: 2 });
        const pool = await start();
        await pool.loadBuild("<screen/>");
        ok(await pool.checkItem("x"));
        await settle();
        const helper = workers[1] as FakeWorker;
        helper.failTypes.add("loadBuild");
        helper.failWith = "PoB2 reported an error and its state cannot be trusted: Tree data missing";
        const error = await pool.compareGuide("<guide/>").then(
          () => null,
          (e: unknown) => e as Error,
        );
        expect(error?.message).toBe(
          "Path of Building 2 could not read this build. Check that the whole code was copied.",
        );
        expect(error?.message).not.toContain("Tree data");
        await settle();
        expect(helper.terminated).toBe(true);
        expect(workers.length).toBe(3);
        const fresh = workers[2] as FakeWorker;
        expect(loads(fresh)).toEqual(["<screen/>"]);
        ok(await pool.checkItem("y"));
        expect(fresh.types()).toContain("checkItem");
        pool.dispose();
      });

      it("replaces a helper whose command fails with the poison message outside compareGuide too", async () => {
        const { workers, start } = setup({ size: 2 });
        const pool = await start();
        await pool.loadBuild("<screen/>");
        ok(await pool.checkItem("x"));
        await settle();
        const helper = workers[1] as FakeWorker;
        helper.failTypes.add("checkItem");
        helper.failWith = "PoB2 reported an error and its state cannot be trusted: boom";
        await pool.checkItem("y").catch(() => {});
        await settle();
        expect(helper.terminated).toBe(true);
        expect(workers.length).toBe(3);
        pool.dispose();
      });

      it("passes the engine's own sentence on and keeps the worker", async () => {
        const { workers, start } = setup({ size: 2 });
        const pool = await start();
        await pool.loadBuild("<screen/>");
        await settle();
        const helper = workers[1] as FakeWorker;
        helper.failTypes.add("loadBuild");
        helper.failWith = "PoB2 calculated nothing for this build.";
        await expect(pool.compareGuide("<guide/>")).rejects.toThrow(
          "PoB2 calculated nothing for this build.",
        );
        await settle();
        expect(helper.terminated).toBe(false);
        pool.dispose();
      });
    });

    describe("frame", () => {
      const xmlsLoaded = (w: FakeWorker): string[] =>
        w.received.flatMap((r) => (r.type === "loadBuild" ? [r.xml] : []));

      it("makes the helpers calculate on another build and sets them back when it ends", async () => {
        const { workers, start } = setup({ size: 2 });
        const pool = await start();
        await pool.loadBuild("<screen/>");
        await pool.setTree(tree(7));
        const display = workers[0] as FakeWorker;
        const helper = workers[1] as FakeWorker;
        await pool.setFrame(await encodePobCode("<framed/>"));
        const shown = display.received.length;
        // candidates are differences to the frame's own tree: the helper loads it and takes no setTree after it
        expect(ok(await pool.evaluateMany([{ add: [1], remove: [] }]))[0]?.Life).toBe(501);
        expect(xmlsLoaded(helper).at(-1)).toBe("<framed/>");
        expect(helper.types().at(-2)).toBe("loadBuild");
        // asked again, it is already there
        const loads = xmlsLoaded(helper).length;
        ok(await pool.evaluateMany([{ add: [1], remove: [] }]));
        expect(xmlsLoaded(helper)).toHaveLength(loads);
        expect(display.received.length).toBe(shown);
        await pool.setFrame(null);
        await settle();
        // back to the build and the tree on screen
        expect(xmlsLoaded(helper).at(-1)).toBe("<screen/>");
        expect(helper.nodes).toBe(7);
        expect(ok(await pool.evaluateMany([{ add: [1], remove: [] }]))[0]?.Life).toBe(701);
        pool.dispose();
      });

      it("is not needed to be cleared first: the next job after the end finds the screen's build", async () => {
        const { workers, start } = setup({ size: 2 });
        const pool = await start();
        await pool.loadBuild("<screen/>");
        await pool.setTree(tree(7));
        await pool.setFrame(await encodePobCode("<framed/>"));
        ok(await pool.evaluateMany([{ add: [1], remove: [] }]));
        void pool.setFrame(null);
        expect(ok(await pool.evaluateMany([{ add: [1], remove: [] }]))[0]?.Life).toBe(701);
        expect(xmlsLoaded(workers[1] as FakeWorker).at(-1)).toBe("<screen/>");
        pool.dispose();
      });

      it("takes the display worker of a pool of one, and the next display command brings the screen back", async () => {
        const { workers, start } = setup();
        const pool = await start();
        await pool.loadBuild("<screen/>");
        await pool.setTree(tree(7));
        await pool.setFrame(await encodePobCode("<framed/>"));
        ok(await pool.evaluateMany([{ add: [1], remove: [] }]));
        const w = workers[0] as FakeWorker;
        expect(xmlsLoaded(w).at(-1)).toBe("<framed/>");
        await pool.setFrame(null);
        await settle();
        expect(xmlsLoaded(w).at(-1)).toBe("<screen/>");
        expect(w.nodes).toBe(7);
        pool.dispose();
      });
    });

    it("refuses before a build is loaded", async () => {
      const { start } = setup();
      const pool = await start();
      await expect(pool.powerGroups()).rejects.toThrow(/No build is loaded/);
      await expect(pool.evaluateMany([])).rejects.toThrow(/No build is loaded/);
      await expect(pool.nodePower("Life")).rejects.toThrow(/No build is loaded/);
      pool.dispose();
    });
  });

  describe("checkpoints", () => {
    const list = (levels: number[]): CheckpointRequest[] =>
      levels.map((level) => ({ level, tree: tree(level), tier: "typical", exclude: [] }));

    it("brings the helper to the current state once, then calculates one checkpoint after the other", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      const progress: string[] = [];
      const answer = ok(
        await pool.checkpoints(list([1, 31, 100]), { onProgress: (d, t) => progress.push(`${d}/${t}`) }),
      );
      expect(answer.map((a) => a.gemLevel)).toEqual([1, 31, 100]);
      expect(progress).toEqual(["1/3", "2/3", "3/3"]);
      const helper = workers[1] as FakeWorker;
      expect(helper.types().slice(-5)).toEqual([
        "loadBuild",
        "setTree",
        "checkpoint",
        "checkpoint",
        "checkpoint",
      ]);
      expect(helper.types().filter((t) => t === "loadBuild")).toHaveLength(1);
      expect((workers[0] as FakeWorker).types()).not.toContain("checkpoint");
      pool.dispose();
    });

    it("loads the build again after the checkpoints, because the helper's state is unknown", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      ok(await pool.checkpoints(list([20])));
      const helper = workers[1] as FakeWorker;
      const loads = helper.types().filter((t) => t === "loadBuild").length;
      ok(await pool.evaluateMany([{ add: [1], remove: [] }]));
      expect(helper.types().filter((t) => t === "loadBuild").length).toBe(loads + 1);
      expect(helper.nodes).toBe(7);
      pool.dispose();
    });

    it("uses worker 0 in a pool of one", async () => {
      const { workers, start } = setup({ size: 1 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      ok(await pool.checkpoints(list([5, 6])));
      expect((workers[0] as FakeWorker).types().filter((t) => t === "checkpoint")).toHaveLength(2);
      pool.dispose();
    });

    it("is superseded when the build changes meanwhile", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await settle();
      const helper = workers[1] as FakeWorker;
      helper.hold = true;
      const running = pool.checkpoints(list([10, 20, 30]));
      await settle();
      await pool.setTree(tree(3));
      helper.hold = false;
      while (helper.heldCount > 0) {
        helper.release();
        await settle();
      }
      expect((await running).status).toBe("superseded");
      pool.dispose();
    });

    it("stops between two checkpoints when the signal is aborted and answers what is done", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      const controller = new AbortController();
      const answer = ok(
        await pool.checkpoints(list([10, 20, 30]), {
          signal: controller.signal,
          onProgress: (done) => {
            if (done === 1) controller.abort();
          },
        }),
      );
      expect(answer.map((a) => a.gemLevel)).toEqual([10]);
      expect((workers[1] as FakeWorker).types().filter((t) => t === "checkpoint")).toHaveLength(1);
      pool.dispose();
    });

    describe("spread over three helpers", () => {
      const levels = [1, 2, 3, 4, 5, 6, 7, 8, 9];
      const checkpointsOf = (w: FakeWorker): number => w.types().filter((t) => t === "checkpoint").length;

      it("shares nine checkpoints, keeps the order of the list and counts the progress to nine", async () => {
        const { workers, start } = setup({ size: 4 });
        const pool = await start();
        await pool.loadBuild("<x/>");
        await pool.setTree(tree(7));
        const helpers = [1, 2, 3].map((i) => workers[i] as FakeWorker);
        for (const w of helpers) w.hold = true;
        const progress: string[] = [];
        const running = pool.checkpoints(list(levels), { onProgress: (d, t) => progress.push(`${d}/${t}`) });
        await settle();
        // every helper gets its state and then holds its first checkpoint
        for (let n = 0; n < 20 && helpers.some((w) => w.received.at(-1)?.type !== "checkpoint"); n++) {
          for (const w of helpers) if (w.received.at(-1)?.type !== "checkpoint") w.release();
          await settle();
        }
        // the helper with the first checkpoint is the slow one: the others finish the rest first
        const first = (w: FakeWorker) => {
          const m = w.received.at(-1);
          return m?.type === "checkpoint" && m.level === 1;
        };
        const slow = helpers.find(first) as FakeWorker;
        for (const w of helpers.filter((x) => x !== slow)) {
          w.hold = false;
          while (w.heldCount > 0) w.release();
        }
        await settle();
        slow.hold = false;
        while (slow.heldCount > 0) {
          slow.release();
          await settle();
        }
        const answer = ok(await running);
        expect(answer.map((a) => a.gemLevel)).toEqual(levels);
        expect(progress).toEqual(levels.map((n) => `${n}/9`));
        const counts = helpers.map(checkpointsOf);
        expect(counts.reduce((a, b) => a + b, 0)).toBe(9);
        for (const n of counts) expect(n).toBeGreaterThanOrEqual(1);
        expect(checkpointsOf(workers[0] as FakeWorker)).toBe(0);
        // each helper was brought to the current state once
        for (const i of [1, 2, 3]) {
          const types = (workers[i] as FakeWorker).types();
          expect(types.filter((t) => t === "loadBuild")).toHaveLength(1);
          expect(types.filter((t) => t === "setTree")).toHaveLength(1);
        }
        pool.dispose();
      });

      it("starts no new checkpoint after an abort and answers the gap-free start of the list", async () => {
        const { start } = setup({ size: 4 });
        const pool = await start();
        await pool.loadBuild("<x/>");
        const controller = new AbortController();
        let done = 0;
        const answer = ok(
          await pool.checkpoints(list(levels), {
            signal: controller.signal,
            onProgress: (d) => {
              done = d;
              if (d === 4) controller.abort();
            },
          }),
        );
        expect(answer.length).toBeGreaterThanOrEqual(4);
        expect(answer.length).toBeLessThan(9);
        expect(answer.length).toBe(done);
        expect(answer.map((a) => a.gemLevel)).toEqual(levels.slice(0, answer.length));
        pool.dispose();
      });

      it("is superseded when the build changes meanwhile", async () => {
        const { workers, start } = setup({ size: 4 });
        const pool = await start();
        await pool.loadBuild("<x/>");
        await settle();
        for (const i of [1, 2, 3]) (workers[i] as FakeWorker).hold = true;
        const running = pool.checkpoints(list(levels));
        await settle();
        await pool.setTree(tree(3));
        for (const i of [1, 2, 3]) {
          const w = workers[i] as FakeWorker;
          w.hold = false;
          while (w.heldCount > 0) {
            w.release();
            await settle();
          }
        }
        expect((await running).status).toBe("superseded");
        pool.dispose();
      });

      it("throws the failure of one helper and stops the others", async () => {
        const { workers, start } = setup({ size: 4 });
        const pool = await start();
        await pool.loadBuild("<x/>");
        (workers[2] as FakeWorker).failTypes.add("checkpoint");
        await expect(pool.checkpoints(list(levels))).rejects.toThrow(/fake checkpoint failed/);
        const total = [1, 2, 3].reduce((n, i) => n + checkpointsOf(workers[i] as FakeWorker), 0);
        expect(total).toBeLessThan(9);
        pool.dispose();
      });

      it("treats every helper's state as unknown afterwards", async () => {
        const { workers, start } = setup({ size: 4 });
        const pool = await start();
        await pool.loadBuild("<x/>");
        await pool.setTree(tree(7));
        ok(await pool.checkpoints(list(levels)));
        const loads = [1, 2, 3].map(
          (i) => (workers[i] as FakeWorker).types().filter((t) => t === "loadBuild").length,
        );
        ok(await pool.evaluateMany(Array.from({ length: 9 }, () => ({ add: [1], remove: [] }))));
        [1, 2, 3].forEach((i, k) => {
          expect((workers[i] as FakeWorker).types().filter((t) => t === "loadBuild").length).toBe(
            (loads[k] as number) + 1,
          );
        });
        pool.dispose();
      });
    });

    it("answers an empty list with an empty answer", async () => {
      const { start } = setup({ size: 1 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      expect(ok(await pool.checkpoints([]))).toEqual([]);
      pool.dispose();
    });

    it("refuses without a build", async () => {
      const { start } = setup({ size: 1 });
      const pool = await start();
      await expect(pool.checkpoints(list([1]))).rejects.toThrow(/No build is loaded/);
      pool.dispose();
    });
  });

  describe("rules", () => {
    it("asks a helper once, keeps the text and never changes what the workers hold", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(5));
      const before = await pool.exportBuild();
      const text = await pool.rules();
      expect(text).toBe('{"levels":{"maxLevel":9}}');
      expect(await pool.rules()).toBe(text);
      expect(workers.flatMap((w) => w.types()).filter((t) => t === "rules")).toHaveLength(1);
      expect((workers[0] as FakeWorker).types()).not.toContain("rules");
      expect(await pool.skillRules("g1")).toBe('{"skill":"g1"}');
      expect(await pool.skillRules("g1")).toBe('{"skill":"g1"}');
      expect(workers.flatMap((w) => w.types()).filter((t) => t === "skillRules")).toHaveLength(1);
      expect(await pool.exportBuild()).toBe(before);
      expect((workers[1] as FakeWorker).nodes).toBe(0);
      pool.dispose();
    });

    it("asks again after a refusal and says why", async () => {
      const { start } = setup({ size: 1 });
      const pool = await start();
      await expect(pool.skillRules("nope")).rejects.toThrow(/unknown skill gem/);
      await expect(pool.skillRules("nope")).rejects.toThrow(/unknown skill gem/);
      pool.dispose();
    });

    it("never keeps the text in the store: a second pool with the same store asks the engine again", async () => {
      const store = createMemoryStore();
      const first = setup({ size: 1, usableCache: { store, key: "c1" } });
      const pool = await first.start();
      const text = await pool.rules();
      const skill = await pool.skillRules("g1");
      pool.dispose();
      const second = setup({ size: 1, usableCache: { store, key: "c1" } });
      const again = await second.start();
      expect(await again.rules()).toBe(text);
      expect(await again.skillRules("g1")).toBe(skill);
      const types = second.workers.flatMap((w) => w.types());
      expect(types).toContain("rules");
      expect(types).toContain("skillRules");
      again.dispose();
    });
  });

  describe("unique items", () => {
    const some = (w: FakeWorker) => {
      w.uniqueCount = 250;
    };

    it("counts first, measures a helper's chunks of 100 and sorts each place by damage and name", async () => {
      const { workers, start } = setup({ size: 2 }, some);
      const pool = await start();
      await pool.loadBuild("<x/>");
      const progress: Array<[number, number]> = [];
      const ranking = ok(await pool.rankUniques({ onProgress: (d, t) => progress.push([d, t]) }));
      const w0 = workers[0] as FakeWorker;
      const helper = workers[1] as FakeWorker;
      expect(w0.types()).not.toContain("rankUniques");
      expect(helper.types().indexOf("listUniques")).toBeLessThan(helper.types().indexOf("rankUniques"));
      expect(
        helper.received
          .filter((r) => r.type === "rankUniques")
          .map((r) => [(r as { offset: number }).offset, (r as { limit: number }).limit]),
      ).toEqual([
        [0, 100],
        [100, 100],
        [200, 100],
      ]);
      expect(progress).toEqual([
        [100, 250],
        [200, 250],
        [250, 250],
      ]);
      expect(ranking.total).toBe(250);
      expect(ranking.skipped.classRestricted).toBe(1);
      expect(ranking.slots.map((s) => s.slot)).toEqual([
        "Helmet",
        "Body Armour",
        "Gloves",
        "Boots",
        "Amulet",
        "Ring 1",
        "Belt",
        "Weapon 1",
        "Weapon 2",
      ]);
      const helmets = ranking.slots[0]?.candidates ?? [];
      expect(helmets).toHaveLength(125);
      for (let i = 1; i < helmets.length; i++) {
        const a = helmets[i - 1];
        const b = helmets[i];
        if (!a || !b) throw new Error("gap");
        expect(a.damageChange >= b.damageChange).toBe(true);
        if (a.damageChange === b.damageChange) expect(a.name < b.name).toBe(true);
      }
      pool.dispose();
    });

    it("answers a ranking it has kept for a key without asking again, and asks again without a key", async () => {
      const { workers, start } = setup({ size: 2 }, some);
      const pool = await start();
      await pool.loadBuild("<x/>");
      // a worker may be replaced between two runs (the chunks count as many calculations), so every worker is counted
      const asked = () => workers.flatMap((w) => w.types()).filter((t) => t === "rankUniques").length;
      const first = ok(await pool.rankUniques({ key: "build-1" }));
      const once = asked();
      expect(once).toBe(3);
      expect(ok(await pool.rankUniques({ key: "build-1" }))).toBe(first);
      expect(asked()).toBe(once);
      ok(await pool.rankUniques());
      expect(asked()).toBe(2 * once);
      pool.dispose();
    });

    it("measures the pre-selection worn after the chunks, in chunks of its own, and puts the numbers on those rows only", async () => {
      const { workers, start } = setup({ size: 2 }, some);
      const pool = await start();
      await pool.loadBuild("<x/>");
      const progress: Array<[number, number]> = [];
      const ranking = ok(
        await pool.rankUniques({
          worn: { level: 90, tier: "strong" },
          onProgress: (d, t) => progress.push([d, t]),
        }),
      );
      // a worker may be replaced between two requests (the chunks count as many calculations), so every worker is looked at
      const asked = workers
        .flatMap((w) => w.received)
        .filter((r) => r.type === "measureWorn") as unknown as Array<{
        candidates: Array<{ slot: string; name: string }>;
        tier: string;
      }>;
      // three best damage changes per place with at least two percent: Helmet and Body Armour, three each, in chunks of four
      expect(asked.map((r) => r.candidates.length)).toEqual([4, 2]);
      expect(asked.every((r) => r.tier === "strong")).toBe(true);
      const order = workers.flatMap((w) => w.types());
      expect(order.lastIndexOf("rankUniques")).toBeLessThan(order.indexOf("measureWorn"));
      const withWorn = ranking.slots.flatMap((s) => s.candidates).filter((c) => c.worn);
      expect(withWorn).toHaveLength(6);
      expect(withWorn.every((c) => c.worn?.damageChange === 0.5 && c.worn.survivalChange === -0.25)).toBe(
        true,
      );
      expect(withWorn.every((c) => c.damageChange >= 0.02)).toBe(true);
      expect(progress.at(-1)).toEqual([256, 256]);
      // a build whose level is below every requirement measures nothing worn
      const none = ok(await pool.rankUniques({ worn: { level: 0, tier: "typical" } }));
      expect(none.slots.flatMap((s) => s.candidates).some((c) => c.worn)).toBe(false);
      pool.dispose();
    });

    it("is superseded, and keeps nothing, when the tree changes while it runs", async () => {
      const { workers, start } = setup({ size: 2 }, some);
      const pool = await start();
      await pool.loadBuild("<x/>");
      await settle();
      const helper = workers[1] as FakeWorker;
      helper.hold = true;
      const running = pool.rankUniques({ key: "k" });
      await settle();
      await pool.setTree(tree(9));
      helper.hold = false;
      while (helper.heldCount > 0) helper.release();
      await settle();
      expect((await running).status).toBe("superseded");
      const again = ok(await pool.rankUniques({ key: "k" }));
      expect(again.total).toBe(250);
      pool.dispose();
    });
  });

  describe("usable skills", () => {
    const many = (w: FakeWorker) => {
      w.skillCount = 60;
    };
    const evens = Array.from({ length: 30 }, (_, i) => `g${(i + 1) * 2}`);

    it("asks a helper in chunks of 25 and never worker 0, and leaves the build on screen as it was", async () => {
      const { workers, start } = setup({ size: 2 }, many);
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      const stats = ok(await pool.setMainSkill(2));
      const before = await pool.exportBuild();
      const ids = await pool.usableSkills();
      expect(ids).toEqual(evens);
      const w0 = workers[0] as FakeWorker;
      const helper = workers[1] as FakeWorker;
      expect(w0.types()).not.toContain("usableSkills");
      expect(
        helper.received
          .filter((r) => r.type === "usableSkills")
          .map((r) => (r as { ids: string[] }).ids.length),
      ).toEqual([25, 25, 10]);
      // the helper is back at the state on screen: build, tree and main skill, after the last chunk
      expect(helper.types().slice(-3)).toEqual(["loadBuild", "setTree", "setMainSkill"]);
      expect(helper.nodes).toBe(7);
      expect(await pool.exportBuild()).toBe(before);
      expect(ok(await pool.setMainSkill(2))).toEqual(stats);
      pool.dispose();
    });

    it("lets a batch that is queued go before the next chunk", async () => {
      const { workers, start } = setup({ size: 2 }, many);
      const pool = await start();
      await pool.loadBuild("<x/>");
      await settle();
      const helper = workers[1] as FakeWorker;
      helper.hold = true;
      const running = pool.usableSkills();
      await settle();
      expect(helper.heldCount).toBe(1);
      const batch = pool.evaluateMany([{ add: [1], remove: [] }]);
      await settle();
      helper.hold = false;
      helper.release();
      await running;
      ok(await batch);
      const types = helper.types();
      const firstChunk = types.indexOf("usableSkills");
      const secondChunk = types.indexOf("usableSkills", firstChunk + 1);
      expect(types.indexOf("evaluateMany")).toBeGreaterThan(firstChunk);
      expect(types.indexOf("evaluateMany")).toBeLessThan(secondChunk);
      pool.dispose();
    });

    it("keeps the answer in memory and in the store, per commit", async () => {
      const store = createMemoryStore();
      const first = setup({ size: 2, usableCache: { store, key: "c1" } }, many);
      const pool = await first.start();
      await pool.loadBuild("<x/>");
      const ids = await pool.usableSkills();
      expect(await pool.usableSkills()).toBe(ids);
      expect((first.workers[1] as FakeWorker).types().filter((t) => t === "usableSkills")).toHaveLength(3);
      pool.dispose();
      // a new pool of the same commit does not calculate
      const second = setup({ size: 2, usableCache: { store, key: "c1" } }, many);
      const again = await second.start();
      expect(await again.usableSkills()).toEqual(ids);
      expect(second.workers.some((w) => w.types().includes("usableSkills"))).toBe(false);
      again.dispose();
      // another commit does
      const third = setup({ size: 2, usableCache: { store, key: "c2" } }, many);
      const other = await third.start();
      await other.loadBuild("<x/>");
      expect(await other.usableSkills()).toEqual(ids);
      expect(third.workers.some((w) => w.types().includes("usableSkills"))).toBe(true);
      other.dispose();
    });

    it("uses worker 0 in a pool of one and brings it back", async () => {
      const { workers, start } = setup({ size: 1 }, many);
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(4));
      expect(await pool.usableSkills()).toEqual(evens);
      const w0 = workers[0] as FakeWorker;
      expect(w0.nodes).toBe(4);
      expect(await pool.exportBuild()).toBe('<build nodes="4"/>');
      pool.dispose();
    });

    it("asks again after a failure", async () => {
      const { workers, start } = setup({ size: 2 }, many);
      const pool = await start();
      await pool.loadBuild("<x/>");
      const helper = workers[1] as FakeWorker;
      helper.failTypes.add("usableSkills");
      await expect(pool.usableSkills()).rejects.toThrow(/fake usableSkills failed/);
      helper.failTypes.clear();
      await expect(pool.usableSkills()).resolves.toEqual(evens);
      pool.dispose();
    });
  });

  describe("a build made from nothing", () => {
    const request = { className: "Witch", level: 50, skill: "g1" };

    it("lists the skills once and keeps the answer", async () => {
      const { workers, start } = setup();
      const pool = await start();
      const first = await pool.listSkills();
      const second = await pool.listSkills();
      expect(second).toBe(first);
      expect(first[0]?.name).toBe("Skill");
      expect((workers[0] as FakeWorker).types().filter((t) => t === "listSkills")).toHaveLength(1);
      pool.dispose();
    });

    it("asks again after a failed listing", async () => {
      const { workers, start } = setup();
      const pool = await start();
      const w = workers[0] as FakeWorker;
      w.failTypes.add("listSkills");
      await expect(pool.listSkills()).rejects.toThrow(/fake listSkills failed/);
      w.failTypes.clear();
      await expect(pool.listSkills()).resolves.toHaveLength(1);
      pool.dispose();
    });

    it("returns the build as a code with its gear, and leaves the wanted state alone", async () => {
      const { workers, start } = setup();
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      const version = pool.version;
      const made = ok(await pool.createBuildCode(request));
      expect(await decodePobCode(made.code)).toBe('<build nodes="1"/>');
      expect(made.gear).toEqual([{ slot: "Weapon 1", name: "Gear", base: "Base", mods: ["a mod"] }]);
      expect(made.supports).toEqual([{ id: "S1", name: "Support", tier: 1 }]);
      expect(made.skillDisabled).toBeNull();
      expect(pool.version).toBe(version);
      expect((workers[0] as FakeWorker).types().slice(-2)).toEqual(["createBuild", "exportBuild"]);
      pool.dispose();
    });

    it("passes on the steps of the command the player waits for, and null when it has answered", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      const seen: Array<unknown> = [];
      pool.onStep((step) => seen.push(step));
      const first = workers[0] as FakeWorker;
      const other = workers[1] as FakeWorker;
      first.step("gear", 1, 9); // no command runs: nothing is passed on
      first.hold = true;
      const made = pool.createBuildCode(request);
      await settle();
      first.step("gear", 3, 9);
      other.step("supports", 1, 2); // a helper that works for something else is ignored
      first.step("numbers", 1, 1);
      first.hold = false;
      first.release();
      ok(await made);
      expect(seen).toEqual([{ key: "gear", done: 3, total: 9 }, { key: "numbers", done: 1, total: 1 }, null]);
      first.step("gear", 4, 9); // after the answer nothing is passed on again
      expect(seen).toHaveLength(3);
      pool.dispose();
    });

    it("fits on the state on screen and returns the build as a code", async () => {
      const { workers, start } = setup();
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      const version = pool.version;
      const made = ok(
        await pool.fitCode({ level: 50, tree: tree(7), tier: "strong", exclude: [], questsUpTo: 50 }),
      );
      // the tree of the request is in the code
      expect(await decodePobCode(made.code)).toBe('<build nodes="7"/>');
      expect(made.level).toBe(50);
      expect(pool.version).toBe(version);
      expect((workers[0] as FakeWorker).types().slice(-2)).toEqual(["checkpoint", "exportBuild"]);
      pool.dispose();
    });

    it("fits the build on screen with the checkpoint request, with the long limit, and returns it as a code", async () => {
      const { workers, start } = setup();
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      const w = workers[0] as FakeWorker;
      const fit = {
        level: 50,
        tree: tree(7),
        tier: "typical" as const,
        exclude: [],
        questsUpTo: 50,
      };
      w.hold = true;
      const pending = pool.fitCode(fit).catch((e: unknown) => e);
      // longer than loading a build may take (30 s): a phone needs that for the choice of gear and gems; the engine
      // says it is alive all the while
      for (let i = 0; i < 6; i++) {
        await vi.advanceTimersByTimeAsync(10_000);
        w.alive();
      }
      expect(w.terminated).toBe(false);
      while (w.heldCount > 0) {
        w.release();
        await vi.advanceTimersByTimeAsync(1);
      }
      expect(await pending).toMatchObject({ status: "ok", value: { level: 50 } });
      expect(w.types().slice(-2)).toEqual(["checkpoint", "exportBuild"]);
      expect(w.received.find((r) => r.type === "checkpoint")).toMatchObject({ level: 50, tier: "typical" });
      pool.dispose();
    });

    it("fits a proposal's tree on a helper and leaves the display worker alone", async () => {
      const { workers, start } = setup({ size: 3 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      const before = (workers[0] as FakeWorker).received.length;
      const made = ok(
        await pool.fitOnHelper({ level: 50, tree: tree(9), tier: "typical", exclude: [], questsUpTo: 50 }),
      );
      expect(made.level).toBe(50);
      expect((workers[0] as FakeWorker).received.length).toBe(before);
      const helper = workers.slice(1).find((x) => (x as FakeWorker).types().includes("checkpoint"));
      expect(helper).toBeDefined();
      expect(await pool.exportBuild()).toBe('<build nodes="7"/>');
      pool.dispose();
    });

    it("asks for no gear change before a build is loaded, passes an engine error on and restores the state", async () => {
      const { workers, start } = setup();
      const pool = await start();
      const fit = { level: 50, tree: tree(7), tier: "starter" as const, exclude: [], questsUpTo: 50 };
      await expect(pool.fitCode(fit)).rejects.toThrow(/No build is loaded/);
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      (workers[0] as FakeWorker).failTypes.add("checkpoint");
      await expect(pool.fitCode(fit)).rejects.toThrow(/fake checkpoint failed/);
      (workers[0] as FakeWorker).failTypes.clear();
      expect(await pool.exportBuild()).toBe('<build nodes="7"/>');
      pool.dispose();
    });

    it("brings worker 0 back to the current state before the next display command", async () => {
      const { workers, start } = setup();
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      ok(await pool.createBuildCode(request));
      const w = workers[0] as FakeWorker;
      expect(w.nodes).toBe(1);
      const stats = ok(await pool.setMainSkill(2));
      // the build, the tree and the main skill were put back, in this order, before the new main skill counted
      expect(w.types().slice(-5)).toEqual([
        "createBuild",
        "exportBuild",
        "loadBuild",
        "setTree",
        "setMainSkill",
      ]);
      expect(stats.Life).toBe(7 * 100 + 2);
      expect(await pool.exportBuild()).toBe('<build nodes="7"/>');
      pool.dispose();
    });

    it("restores the state for an export too", async () => {
      const { start } = setup();
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(4));
      ok(await pool.createBuildCode(request));
      expect(await pool.exportBuild()).toBe('<build nodes="4"/>');
      pool.dispose();
    });

    it("works before any build is loaded, and does not make the pool want one", async () => {
      const { start } = setup();
      const pool = await start();
      ok(await pool.createBuildCode(request));
      expect(pool.version).toBe(0);
      await expect(pool.exportBuild()).rejects.toThrow(/No build is loaded/);
      pool.dispose();
    });

    it("lets the newest call win", async () => {
      const { start } = setup();
      const pool = await start();
      const first = pool.createBuildCode(request);
      const second = pool.createBuildCode({ ...request, level: 60 });
      expect(await first).toEqual({ status: "superseded" });
      expect(ok(await second).code).not.toBe("");
      pool.dispose();
    });

    it("passes an error of the engine on and still restores the state", async () => {
      const { workers, start } = setup();
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      (workers[0] as FakeWorker).failTypes.add("createBuild");
      await expect(pool.createBuildCode(request)).rejects.toThrow(/fake createBuild failed/);
      (workers[0] as FakeWorker).failTypes.clear();
      expect(await pool.exportBuild()).toBe('<build nodes="7"/>');
      pool.dispose();
    });
  });

  it("stops every worker on dispose, fails what is waiting, and refuses new requests", async () => {
    const { workers, start } = setup({ size: 2 });
    const pool = await start();
    await pool.loadBuild("<x/>");
    (workers[0] as FakeWorker).hold = true;
    const waiting = pool.setTree(tree(3)).catch((e) => e);
    await settle();
    pool.dispose();
    expect(await waiting).toBeInstanceOf(EngineError);
    expect(workers.every((w) => w.terminated)).toBe(true);
    await expect(pool.setTree(tree(1))).rejects.toThrow(/disposed/);
    await expect(pool.loadBuild("<x/>")).rejects.toThrow(/disposed/);
    expect(() => pool.dispose()).not.toThrow();
  });

  describe("rank skills", () => {
    const request = (skills: string[], supports = false) => ({
      className: "Witch",
      level: 60,
      tier: "typical" as const,
      skills,
      supports,
    });
    const names = Array.from({ length: 10 }, (_, i) => `g${i + 1}`);

    it("measures every skill on the helpers in chunks of four, in the order asked, and never on worker 0", async () => {
      const { workers, start } = setup({ size: 3 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      await pool.setMainSkill(2);
      const before = await pool.exportBuild();
      const seen: number[] = [];
      const measures = await pool.rankSkills(request(names), { onMeasure: (_m, done) => seen.push(done) });
      expect(measures.map((m) => m.id)).toEqual(names);
      expect(measures.every((m) => m.ok && m.build.allMinions === 123)).toBe(true);
      expect(seen).toHaveLength(10);
      expect(Math.max(...seen)).toBe(10);
      expect((workers[0] as FakeWorker).types()).not.toContain("createBuild");
      const used = workers.slice(1).filter((w) => w.types().includes("createBuild"));
      expect(used).toHaveLength(2);
      // the request: Support Gems off, all minions on
      const asked = (workers[1] as FakeWorker).received.find((r) => r.type === "createBuild");
      expect(asked).toMatchObject({ supports: 0, allMinions: true, gear: "typical", level: 60 });
      // each helper is back at the build on screen
      for (const w of used) {
        expect(w.types().slice(-3)).toEqual(["loadBuild", "setTree", "setMainSkill"]);
        expect(w.nodes).toBe(7);
      }
      expect(await pool.exportBuild()).toBe(before);
      pool.dispose();
    });

    it("leaves supports to the engine when asked for them", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.rankSkills(request(["g1"], true));
      const asked = (workers[1] as FakeWorker).received.find((r) => r.type === "createBuild");
      expect(asked).toBeDefined();
      expect(asked && "supports" in asked).toBe(false);
      pool.dispose();
    });

    it("works on worker 0 in a pool of one, and brings it back", async () => {
      const { workers, start } = setup({ size: 1 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(5));
      await pool.setMainSkill(2);
      await pool.rankSkills(request(["g1", "g2"]));
      const w = workers[0] as FakeWorker;
      expect(w.types()).toContain("createBuild");
      expect(w.types().slice(-3)).toEqual(["loadBuild", "setTree", "setMainSkill"]);
      pool.dispose();
    });

    it("answers a build the engine refuses as a measure with its first line", async () => {
      const { start } = setup({ size: 2 });
      const pool = await start();
      const measures = await pool.rankSkills(request(["g1", "bad", "g2"]));
      expect(measures[1]).toEqual({ id: "bad", ok: false, message: "not an active skill gem: bad" });
      expect(measures[0]?.ok).toBe(true);
      pool.dispose();
    });

    it("starts no new chunk after an abort and keeps what is finished", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      const controller = new AbortController();
      const done: string[] = [];
      const measures = await pool.rankSkills(request(names), {
        signal: controller.signal,
        onMeasure: (m) => {
          done.push(m.id);
          if (done.length === 2) controller.abort();
        },
      });
      expect(measures.length).toBeLessThan(10);
      expect(measures.map((m) => m.id)).toEqual(done);
      expect((workers[1] as FakeWorker).types().filter((t) => t === "createBuild").length).toBeLessThan(10);
      pool.dispose();
    });

    it("lets a batch that is queued go between two chunks", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await settle();
      const helper = workers[1] as FakeWorker;
      helper.hold = true;
      const running = pool.rankSkills(request(names));
      await settle();
      const batch = pool.evaluateMany([{ add: [1], remove: [] }]);
      await settle();
      helper.hold = false;
      helper.release();
      await running;
      ok(await batch);
      const types = helper.types();
      const first = types.indexOf("createBuild");
      const last = types.lastIndexOf("createBuild");
      expect(types.indexOf("evaluateMany")).toBeGreaterThan(first);
      expect(types.indexOf("evaluateMany")).toBeLessThan(last);
      pool.dispose();
    });
  });
});

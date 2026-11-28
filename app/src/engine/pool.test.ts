import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EngineError, EngineWorkerError, type WorkerLike } from "./client";
import { EnginePool, EngineTimeoutError, type Outcome, type PoolOptions, poolSize } from "./pool";
import type { BuildInfo, Reply, Request, Stats, TreeSpec } from "./protocol";
import { STAT_KEYS } from "./protocol";

// ---- fakes: workers that answer by script, without WebAssembly ----

const statsOf = (life: number): Stats =>
  Object.fromEntries(STAT_KEYS.map((k) => [k, k === "Life" ? life : 0])) as Stats;

const tree = (n: number): TreeSpec => ({
  className: "Witch",
  ascendancyName: "",
  level: 90,
  nodes: Array.from({ length: n }, (_, i) => i + 1),
  attributeChoices: {},
});

class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<Reply>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  readonly received: Request[] = [];
  /** Requests answered only when release() is called. */
  hold = false;
  /** Requests that are never answered. */
  hang = false;
  /** Number of the next request that gets an error answer. */
  failTypes = new Set<string>();
  private held: Request[] = [];
  /** Which tree and main skill this worker holds (what the fake PoB2 "knows"). */
  nodes = 0;
  index = 1;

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

  crash(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }

  private answer(m: Request): void {
    if (this.terminated) return;
    const measure = { calcMs: 1, memoryBytes: 1000 + this.name, luaKb: 1 };
    const reply = (r: Reply) => this.onmessage?.({ data: r } as MessageEvent<Reply>);
    if (this.failTypes.has(m.type)) {
      reply({ id: m.id, ok: false, type: m.type, error: `fake ${m.type} failed` });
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
      case "exportBuild":
        reply({
          id: m.id,
          ok: true,
          type: "exportBuild",
          result: { ...measure, xml: `<build nodes="${this.nodes}"/>` },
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

describe("poolSize", () => {
  it("is cores minus one on a desktop, from 1 to 4", () => {
    const size = (cores: number) => poolSize({ cores, deviceMemoryGb: 16, coarsePointer: false });
    expect(size(1)).toBe(1);
    expect(size(2)).toBe(1);
    expect(size(4)).toBe(3);
    expect(size(8)).toBe(4);
    expect(size(32)).toBe(4);
  });

  it("is 1 on a phone, 2 from 8 GB of memory", () => {
    const size = (gb: number | undefined) => poolSize({ cores: 8, deviceMemoryGb: gb, coarsePointer: true });
    expect(size(undefined)).toBe(1);
    expect(size(4)).toBe(1);
    expect(size(6)).toBe(1);
    expect(size(8)).toBe(2);
    expect(size(12)).toBe(2);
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

  it("refuses setTree, setMainSkill, export and evaluate before a build is loaded", async () => {
    const { start } = setup();
    const pool = await start();
    await expect(pool.setTree(tree(1))).rejects.toThrow(/No build is loaded/);
    await expect(pool.setMainSkill(1)).rejects.toThrow(/No build is loaded/);
    await expect(pool.exportBuild()).rejects.toThrow(/No build is loaded/);
    await expect(pool.evaluate(tree(1))).rejects.toThrow(/No build is loaded/);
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
      const { workers, log, start } = setup();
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
      expect(error.message).toMatch(/setTree within 5000 ms/);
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
      await vi.advanceTimersByTimeAsync(60_001);
      expect(await result).toBeInstanceOf(EngineTimeoutError);
      expect((workers[0] as FakeWorker).terminated).toBe(true);
    });

    it("fails the waiting requests when no new worker can be started, and tries again with the next request", async () => {
      let hangNew = false;
      const { workers, start } = setup({ startTimeoutMs: 1000 }, (w) => {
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
      pool.dispose();
    });
  });

  describe("version sync", () => {
    it("brings another worker to the current build and main skill before it evaluates, and leaves the display tree out", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      await pool.setMainSkill(2);
      const helper = workers[1] as FakeWorker;
      expect(helper.types()).toEqual(["init"]);
      expect(pool.status().map((s) => s.version)).toEqual([3, 0]);

      const r = ok(await pool.evaluate(tree(11)));
      expect(r.Life).toBe(1102); // the build's main skill 2, the evaluated tree
      expect(helper.types()).toEqual(["init", "loadBuild", "setMainSkill", "setTree"]);
      expect(pool.status().map((s) => s.version)).toEqual([3, 3]);

      // nothing changed: the helper is not brought up to date again
      await pool.evaluate(tree(12));
      expect(helper.types().slice(4)).toEqual(["setTree"]);

      // the display changes the main skill: the helper gets it before the next evaluation
      await pool.setMainSkill(3);
      expect(pool.version).toBe(4);
      const again = ok(await pool.evaluate(tree(13)));
      expect(again.Life).toBe(1303);
      expect(helper.types().slice(5)).toEqual(["setMainSkill", "setTree"]);
      // worker 0 was not used for it
      expect((workers[0] as FakeWorker).types()).toEqual([
        "init",
        "loadBuild",
        "setTree",
        "setMainSkill",
        "setMainSkill",
      ]);
      pool.dispose();
    });

    it("loads a new build into a helper that has an old one", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<a/>");
      await pool.evaluate(tree(5));
      await pool.loadBuild("<b/>");
      await pool.evaluate(tree(6));
      expect((workers[1] as FakeWorker).types()).toEqual([
        "init",
        "loadBuild",
        "setTree",
        "loadBuild",
        "setTree",
      ]);
      pool.dispose();
    });

    it("says superseded when the build changed while it was evaluating", async () => {
      const { workers, start } = setup({ size: 2 });
      const pool = await start();
      await pool.loadBuild("<a/>");
      await pool.evaluate(tree(5)); // the helper has the build
      const helper = workers[1] as FakeWorker;
      helper.hold = true;
      const running = pool.evaluate(tree(6));
      await settle();
      await pool.setMainSkill(2);
      helper.release();
      await expect(running).resolves.toEqual({ status: "superseded" });
      pool.dispose();
    });

    it("works on worker 0 when the pool has one worker, and the display tree comes back afterwards", async () => {
      const { workers, start } = setup();
      const pool = await start();
      await pool.loadBuild("<x/>");
      await pool.setTree(tree(7));
      expect(ok(await pool.evaluate(tree(15))).Life).toBe(1501);
      const w = workers[0] as FakeWorker;
      // the next display request finds the worker changed and puts the state back
      expect(ok(await pool.setMainSkill(2)).Life).toBe(702);
      expect(w.types().slice(-4)).toEqual(["setTree", "loadBuild", "setTree", "setMainSkill"]);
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
});

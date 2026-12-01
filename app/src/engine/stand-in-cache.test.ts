import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../data/kv";
import type { RankRow } from "./rank-session";
import { type StandInAsk, StandInCache, type StandInKey } from "./stand-in-cache";

const key: StandInKey = { commit: "c1", engineId: "e1", rulesId: "r1", className: "Witch", tier: "typical" };

const row = (id: string, figure = 10): RankRow => ({
  id,
  name: id.toUpperCase(),
  gemType: "Spell",
  role: "damage",
  figure,
  damageKind: "hit",
  minionLimit: null,
  castTime: 1,
  reach: ["area"],
  needs: [],
  description: null,
  allMinions: null,
  ehp: null,
  weapon: null,
});

/** An ask that records what it was asked and answers in reverse order (the cache must restore the order of the ids). */
function asker(): { ask: StandInAsk; asked: string[][] } {
  const asked: string[][] = [];
  return {
    asked,
    ask: async (ids, options) => {
      asked.push([...ids]);
      for (let i = 1; i <= ids.length; i++) options.onMeasure?.(i);
      return [...ids].reverse().map((id) => row(id));
    },
  };
}

describe("StandInCache", () => {
  it("measures nothing the second time, in the order of the ids", async () => {
    const cache = new StandInCache(() => null);
    const a = asker();
    const first = await cache.measure(key, 5, ["x", "y", "z"], {}, a.ask);
    const second = await cache.measure(key, 5, ["x", "y", "z"], {}, a.ask);
    expect(first.map((r) => r.id)).toEqual(["x", "y", "z"]);
    expect(second).toEqual(first);
    expect(a.asked).toEqual([["x", "y", "z"]]);
  });

  it("asks only for the missing ids and counts the kept ones as done at once", async () => {
    const cache = new StandInCache(() => null);
    const a = asker();
    await cache.measure(key, 5, ["x", "y"], {}, a.ask);
    const done: number[] = [];
    const rows = await cache.measure(key, 5, ["z", "y", "x", "w"], { onMeasure: (n) => done.push(n) }, a.ask);
    expect(a.asked[1]).toEqual(["z", "w"]);
    expect(rows.map((r) => r.id)).toEqual(["z", "y", "x", "w"]);
    expect(done).toEqual([2, 3, 4]);
  });

  it("keeps a level, a class and a tier apart", async () => {
    const cache = new StandInCache(() => null);
    const a = asker();
    await cache.measure(key, 5, ["x"], {}, a.ask);
    await cache.measure(key, 6, ["x"], {}, a.ask);
    await cache.measure({ ...key, className: "Monk" }, 5, ["x"], {}, a.ask);
    await cache.measure({ ...key, tier: "best" }, 5, ["x"], {}, a.ask);
    expect(a.asked).toHaveLength(4);
  });

  it("measures again when the rules id, the engine id or the commit changed", async () => {
    const cache = new StandInCache(() => null);
    const a = asker();
    await cache.measure(key, 5, ["x"], {}, a.ask);
    await cache.measure({ ...key, rulesId: "r2" }, 5, ["x"], {}, a.ask);
    await cache.measure({ ...key, engineId: "e2" }, 5, ["x"], {}, a.ask);
    await cache.measure({ ...key, commit: "c2" }, 5, ["x"], {}, a.ask);
    expect(a.asked).toHaveLength(4);
  });

  it("keeps nothing of an aborted call and nothing of a failed one", async () => {
    const cache = new StandInCache(() => null);
    const controller = new AbortController();
    const a = asker();
    await cache.measure(key, 5, ["x"], { signal: controller.signal }, async (ids) => {
      controller.abort();
      return ids.map((id) => row(id));
    });
    await expect(
      cache.measure(key, 5, ["x"], {}, async () => {
        throw new Error("engine");
      }),
    ).rejects.toThrow("engine");
    await cache.measure(key, 5, ["x"], {}, a.ask);
    expect(a.asked).toEqual([["x"]]);
  });

  it("does not keep a row that carries an error", async () => {
    const cache = new StandInCache(() => null);
    const a = asker();
    await cache.measure(key, 5, ["x"], {}, async (ids) =>
      ids.map((id) => ({ ...row(id), error: "refused" })),
    );
    await cache.measure(key, 5, ["x"], {}, a.ask);
    expect(a.asked).toEqual([["x"]]);
  });

  it("is read back from the store by a new cache, and a corrupt or foreign entry is measured again", async () => {
    const store = createMemoryStore();
    const first = new StandInCache(() => store);
    const a = asker();
    await first.measure(key, 5, ["x", "y"], {}, a.ask);
    const name = (await store.keys("standin:"))[0] as string;
    const held = (await store.get<Record<string, unknown>>(name)) as Record<string, unknown>;
    await store.put(name, { ...held, y: { id: "y", figure: "many" }, q: row("other") });
    const second = new StandInCache(() => store);
    const b = asker();
    const rows = await second.measure(key, 5, ["x", "y", "q"], {}, b.ask);
    expect(b.asked).toEqual([["y", "q"]]);
    expect(rows.map((r) => r.id)).toEqual(["x", "y", "q"]);
    await store.put(name, "garbage");
    const c = asker();
    await new StandInCache(() => store).measure(key, 5, ["x"], {}, c.ask);
    expect(c.asked).toEqual([["x"]]);
  });

  it("drops what another commit, engine id or rules id wrote when it writes, and keeps other classes", async () => {
    const store = createMemoryStore();
    const a = asker();
    await new StandInCache(() => store).measure(key, 5, ["x"], {}, a.ask);
    await new StandInCache(() => store).measure({ ...key, className: "Monk" }, 5, ["x"], {}, a.ask);
    expect(await store.keys("standin:")).toHaveLength(2);
    await new StandInCache(() => store).measure({ ...key, rulesId: "r2" }, 5, ["x"], {}, a.ask);
    const left = await store.keys("standin:");
    expect(left).toHaveLength(1);
    expect(left[0]).toContain(":r2:");
  });

  it("works without a store, and when the store fails", async () => {
    const broken = createMemoryStore();
    broken.get = () => Promise.reject(new Error("no"));
    broken.put = () => Promise.reject(new Error("no"));
    const a = asker();
    const rows = await new StandInCache(() => broken).measure(key, 5, ["x"], {}, a.ask);
    expect(rows).toHaveLength(1);
  });

  describe("Support Gems of a span", () => {
    const gems = [
      { name: "Gem A", tier: 2 },
      { name: "Gem B", tier: 1 },
    ];

    it("asks the engine once per skill and level, also after a restart", async () => {
      const store = createMemoryStore();
      let asked = 0;
      const ask = async () => {
        asked++;
        return gems;
      };
      const first = new StandInCache(() => store);
      expect(await first.supports(key, 7, "x", {}, ask)).toEqual(gems);
      expect(await first.supports(key, 7, "x", {}, ask)).toEqual(gems);
      expect(await new StandInCache(() => store).supports(key, 7, "x", {}, ask)).toEqual(gems);
      expect(asked).toBe(1);
      await first.supports(key, 8, "x", {}, ask);
      await first.supports(key, 7, "y", {}, ask);
      expect(asked).toBe(3);
    });

    it("keeps nothing of a refusal or of a stopped run", async () => {
      const cache = new StandInCache(() => createMemoryStore());
      let asked = 0;
      expect(
        await cache.supports(key, 7, "x", {}, async () => {
          asked++;
          return null;
        }),
      ).toBeNull();
      const stopped = new AbortController();
      const ask = async () => {
        asked++;
        stopped.abort();
        return gems;
      };
      await cache.supports(key, 7, "x", { signal: stopped.signal }, ask);
      await cache.supports(key, 7, "x", {}, async () => {
        asked++;
        return gems;
      });
      expect(asked).toBe(3);
    });

    it("deletes what another commit wrote", async () => {
      const store = createMemoryStore();
      await new StandInCache(() => store).supports(key, 7, "x", {}, async () => gems);
      await new StandInCache(() => store).supports({ ...key, commit: "c2" }, 7, "x", {}, async () => gems);
      expect((await store.keys("standin:")).every((k) => k.includes(":c2:"))).toBe(true);
    });
  });
});

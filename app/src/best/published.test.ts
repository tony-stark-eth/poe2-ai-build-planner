import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../data/kv";
import { bestFileName, fetchPublished, type PublishedFile, readPublished, withPublished } from "./published";
import { BEST_RULE_VERSION } from "./rule";
import {
  type BestDeps,
  type BestProgress,
  type BestResult,
  bestKey,
  finalKey,
  kvBestStore,
  runBest,
} from "./run";
import type { UniquesVersion } from "./uniques";

// Invented keys, builds and numbers; nothing here is game data.
const KEY = bestKey("abc123", "rules9", "Witch", "typical");
const expectFor = { className: "Witch", gearTier: "typical" as const, ruleVersion: BEST_RULE_VERSION };

const resultFor = (key: string): BestResult =>
  ({
    ruleVersion: BEST_RULE_VERSION,
    key,
    className: "Witch",
    gearTier: "typical",
    level: 90,
    pob: { commit: "abc123", rulesId: "rules9", factsId: null },
    appVersion: "0.0.0",
    constants: {},
    candidates: [],
    setAside: [],
    skipped: 0,
    pre: [],
    final: [],
    winner: {
      id: "skill_a",
      name: "Skill A",
      ascendancy: "Asc One",
      figure: 1000,
      damageKind: "hit",
      ehp: 500,
      compare: 1000,
      totalDps: 1000,
    },
    buildName: "Best Witch: Skill A (Asc One)",
    entryId: "b7",
    seconds: { ranking: 1, preselect: 1, final: 1, total: 3 },
  }) as unknown as BestResult;

const fileFor = (key = KEY): PublishedFile => ({
  format: 1,
  key,
  result: resultFor(key),
  snapshot: { tree: { nodes: [1, 2] }, engine: { code: "xyz" } },
  publishedAt: "2026-12-01T00:00:00.000Z",
});

const standInRow = {
  id: "s1",
  name: "S1",
  gemType: "Spell",
  role: "damage",
  figure: 5,
  damageKind: "hit",
  minionLimit: null,
  castTime: 1,
  reach: [],
  needs: [],
  description: null,
  allMinions: null,
  ehp: null,
  weapon: null,
};

describe("the stand-in measurements of a published file", () => {
  it("are kept when well formed", () => {
    const file = fileFor();
    const standIn = { rows: { "5": { s1: standInRow } } };
    const read = readPublished({ ...file, result: { ...file.result, standIn } }, KEY, expectFor);
    expect(read?.result.standIn).toEqual(standIn);
  });

  it("are left out when damaged, and the file stays valid", () => {
    const file = fileFor();
    const read = readPublished(
      { ...file, result: { ...file.result, standIn: { rows: { "5": { s1: { id: "s1" } } } } } },
      KEY,
      expectFor,
    );
    expect(read).not.toBeNull();
    expect(read?.result.standIn).toBeUndefined();
  });

  it("are kept in the store when the file is taken over", async () => {
    const file = fileFor();
    const standIn = { rows: { "5": { s1: standInRow } } };
    const store = withPublished(kvBestStore(createMemoryStore()), async () => ({
      ...file,
      result: { ...file.result, standIn },
    }));
    const result = await store.result(KEY, expectFor);
    expect(result?.standIn).toEqual(standIn);
  });
});

describe("bestFileName", () => {
  it("uses only a-z 0-9 . _ - and ends in .json", () => {
    const name = bestFileName(KEY);
    expect(name).toMatch(/^[a-z0-9._-]+\.json$/);
    expect(name).toBe(`best.abc123.rules9.-witch.typical.v${BEST_RULE_VERSION}.json`);
  });

  it("never gives one name to two keys", () => {
    const keys = [
      "best:a:b",
      "best:A:b",
      "best.a.b",
      "best_a_b",
      "best-a-b",
      "best:a b",
      "best:a_20b",
      "best:-a:b",
      "best:Ünï",
      "best:Ł",
      "best:A",
      "best:a",
      "best:a:",
    ];
    const names = keys.map(bestFileName);
    expect(new Set(names).size).toBe(keys.length);
    for (const n of names) expect(n).toMatch(/^[a-z0-9._-]+\.json$/);
  });
});

// biome-ignore lint/suspicious/noExplicitAny: the cases below change a copy of a file in ways its type forbids
type Loose = Record<string, any>;

describe("readPublished", () => {
  it("accepts a good file", () => {
    const f = fileFor();
    expect(readPublished(JSON.parse(JSON.stringify(f)), KEY, expectFor)).toEqual(f);
  });

  const bad: [string, (f: Loose) => unknown][] = [
    ["not an object", () => "text"],
    ["null", () => null],
    ["an array", () => []],
    ["wrong format", (f) => ({ ...f, format: 2 })],
    ["no format", ({ format: _, ...f }) => f],
    ["other key", (f) => ({ ...f, key: "best:other" })],
    ["other key in the result", (f) => ({ ...f, result: { ...f.result, key: "best:other" } })],
    ["other rule version", (f) => ({ ...f, result: { ...f.result, ruleVersion: BEST_RULE_VERSION + 1 } })],
    ["other class", (f) => ({ ...f, result: { ...f.result, className: "Ranger" } })],
    ["other tier", (f) => ({ ...f, result: { ...f.result, gearTier: "strong" } })],
    ["no winner", (f) => ({ ...f, result: { ...f.result, winner: null } })],
    ["winner without a name", (f) => ({ ...f, result: { ...f.result, winner: { id: "x" } } })],
    ["no build name", (f) => ({ ...f, result: { ...f.result, buildName: null } })],
    ["empty build name", (f) => ({ ...f, result: { ...f.result, buildName: "" } })],
    ["no result", ({ result: _, ...f }) => f],
    ["result is a string", (f) => ({ ...f, result: "x" })],
    ["result without tables", (f) => ({ ...f, result: { ...f.result, final: undefined } })],
    ["no snapshot", ({ snapshot: _, ...f }) => f],
    ["snapshot without tree", (f) => ({ ...f, snapshot: { engine: {} } })],
    ["snapshot without engine", (f) => ({ ...f, snapshot: { tree: {} } })],
    ["snapshot that is a number", (f) => ({ ...f, snapshot: 3 })],
    ["no date", ({ publishedAt: _, ...f }) => f],
  ];
  for (const [name, change] of bad)
    it(`refuses: ${name}`, () => {
      const f = JSON.parse(JSON.stringify(fileFor())) as Loose;
      expect(readPublished(change(f), KEY, expectFor)).toBeNull();
    });

  it("refuses when the request asks for another class or tier or version", () => {
    const f = fileFor();
    expect(readPublished(f, KEY, { ...expectFor, className: "Ranger" })).toBeNull();
    expect(readPublished(f, KEY, { ...expectFor, gearTier: "starter" })).toBeNull();
    expect(readPublished(f, KEY, { ...expectFor, ruleVersion: 0 })).toBeNull();
  });

  it("never throws, even on a getter that throws", () => {
    const evil = {
      get format(): number {
        throw new Error("boom");
      },
    };
    expect(readPublished(evil, KEY, expectFor)).toBeNull();
  });
});

describe("a file with the version with unique items", () => {
  const version: UniquesVersion = {
    buildName: "Best Witch: Skill A (Asc One) with unique items",
    items: [{ slot: "Helmet", name: "Invented Helm" }],
    figure: 1200,
    damageKind: "hit",
    ehp: 520,
    compare: 1200,
    totalDps: 1200,
    code: "abc",
    seconds: 40,
  };
  const withSecond = (): PublishedFile => ({
    ...fileFor(),
    result: { ...resultFor(KEY), withUniques: version },
    uniquesSnapshot: { tree: { nodes: [3] }, engine: { worn: [{ slot: "Helmet", name: "Invented Helm" }] } },
  });

  it("reads a file with and a file without the field", () => {
    const f = withSecond();
    expect(readPublished(JSON.parse(JSON.stringify(f)), KEY, expectFor)).toEqual(f);
    const older = fileFor();
    expect(older.result.withUniques).toBeUndefined();
    expect(readPublished(JSON.parse(JSON.stringify(older)), KEY, expectFor)).toEqual(older);
  });

  it("reads a file that says there is none", () => {
    const f = { ...fileFor(), result: { ...resultFor(KEY), withUniques: { none: "No help.", seconds: 1 } } };
    expect(readPublished(JSON.parse(JSON.stringify(f)), KEY, expectFor)?.result.withUniques).toEqual({
      none: "No help.",
      seconds: 1,
    });
  });

  it("drops the version, not the file, when its build is missing or the field is broken", () => {
    const { uniquesSnapshot: _gone, ...noBuild } = withSecond();
    const a = readPublished(JSON.parse(JSON.stringify(noBuild)), KEY, expectFor);
    expect(a).not.toBeNull();
    expect(a?.result.withUniques).toBeUndefined();
    const broken = { ...withSecond(), result: { ...resultFor(KEY), withUniques: { items: [] } } };
    const b = readPublished(JSON.parse(JSON.stringify(broken)), KEY, expectFor);
    expect(b?.result.winner).toBeTruthy();
    expect(b?.result.withUniques).toBeUndefined();
    expect(b?.uniquesSnapshot).toBeUndefined();
  });

  it("keeps the build of the version next to the winner's when it takes the file over", async () => {
    const kv = kvBestStore(createMemoryStore());
    const s = withPublished(kv, async () => JSON.parse(JSON.stringify(withSecond())));
    const got = await s.result(KEY, expectFor);
    expect(got?.withUniques).toEqual(version);
    expect(await kv.snapshot(KEY, `${finalKey("skill_a", "Asc One")}|uniques`)).toEqual(
      withSecond().uniquesSnapshot,
    );
  });
});

describe("withPublished", () => {
  it("answers the local result and does not fetch", async () => {
    const kv = kvBestStore(createMemoryStore());
    const local = { ...resultFor(KEY), entryId: "b1" };
    await kv.keepResult(KEY, local);
    let calls = 0;
    const s = withPublished(kv, async () => {
      calls++;
      return fileFor();
    });
    expect(await s.result(KEY, expectFor)).toEqual(local);
    expect(calls).toBe(0);
  });

  it("fetches once, keeps the result and the winner's snapshot, and answers it", async () => {
    const kv = kvBestStore(createMemoryStore());
    const names: string[] = [];
    const s = withPublished(kv, async (name) => {
      names.push(name);
      return JSON.parse(JSON.stringify(fileFor()));
    });
    const got = await s.result(KEY, expectFor);
    expect(names).toEqual([bestFileName(KEY)]);
    expect(got).toMatchObject({
      entryId: null,
      source: "published",
      buildName: "Best Witch: Skill A (Asc One)",
    });
    // kept in the local store: the plain store answers it and holds the snapshot
    expect(await kv.result(KEY)).toMatchObject({ source: "published", entryId: null });
    expect(await kv.snapshot(KEY, finalKey("skill_a", "Asc One"))).toEqual(fileFor().snapshot);
    await s.result(KEY, expectFor);
    expect(names).toHaveLength(1);
  });

  it("keeps the Support Gem numbers of a published build's engine part (`adds`) as they were fitted", async () => {
    const kv = kvBestStore(createMemoryStore());
    const engine = {
      code: "xyz",
      assumed: { supports: [{ id: "g1", name: "Invented Support", tier: 1, adds: 0.18 }] },
    };
    const file = { ...fileFor(), snapshot: { tree: { nodes: [1, 2] }, engine } };
    const s = withPublished(kv, async () => JSON.parse(JSON.stringify(file)));
    await s.result(KEY, expectFor);
    expect(await kv.snapshot(KEY, finalKey("skill_a", "Asc One"))).toEqual({
      tree: { nodes: [1, 2] },
      engine,
    });
  });

  it("asks only once per key and start, also when the answer was null, and also at the same time", async () => {
    const kv = kvBestStore(createMemoryStore());
    let calls = 0;
    const s = withPublished(kv, async () => {
      calls++;
      return null;
    });
    const [a, b] = await Promise.all([s.result(KEY, expectFor), s.result(KEY, expectFor)]);
    expect(a).toBeNull();
    expect(b).toBeNull();
    expect(await s.result(KEY, expectFor)).toBeNull();
    expect(calls).toBe(1);
    const other = bestKey("abc123", "rules9", "Ranger", "typical");
    await s.result(other, { ...expectFor, className: "Ranger" });
    expect(calls).toBe(2);
  });

  it("answers null when the file is bad or the fetch throws, and keeps nothing", async () => {
    const kv = kvBestStore(createMemoryStore());
    const bad = withPublished(kv, async () => ({ ...fileFor(), format: 3 }));
    expect(await bad.result(KEY, expectFor)).toBeNull();
    const thrown = withPublished(kv, async () => {
      throw new Error("offline");
    });
    expect(await thrown.result(KEY, expectFor)).toBeNull();
    expect(await kv.result(KEY)).toBeNull();
  });

  it("does not fetch for a call without a request to check against", async () => {
    let calls = 0;
    const s = withPublished(kvBestStore(createMemoryStore()), async () => {
      calls++;
      return fileFor();
    });
    expect(await s.result(KEY)).toBeNull();
    expect(calls).toBe(0);
  });
});

describe("fetchPublished", () => {
  const realFetch = globalThis.fetch;
  const restore = () => {
    globalThis.fetch = realFetch;
  };

  it("asks the Pages address with no-cache and answers the JSON", async () => {
    let seen: { url: string; cache?: string } | null = null;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      seen = { url, cache: init?.cache };
      return new Response(JSON.stringify({ a: 1 }), { status: 200 });
    }) as typeof fetch;
    try {
      expect(await fetchPublished("x.json")).toEqual({ a: 1 });
      expect(seen).toEqual({
        url: "https://tony-stark-eth.github.io/poe2-ai-build-planner/best/x.json",
        cache: "no-cache",
      });
    } finally {
      restore();
    }
  });

  it("answers null for a 404, a broken body and a network error", async () => {
    try {
      globalThis.fetch = (async () => new Response("no", { status: 404 })) as typeof fetch;
      expect(await fetchPublished("x.json")).toBeNull();
      globalThis.fetch = (async () => new Response("not json", { status: 200 })) as typeof fetch;
      expect(await fetchPublished("x.json")).toBeNull();
      globalThis.fetch = (async () => {
        throw new TypeError("network");
      }) as typeof fetch;
      expect(await fetchPublished("x.json")).toBeNull();
    } finally {
      restore();
    }
  });
});

describe("runBest and the published store", () => {
  it("says it looks for a result in advance first, and hands the store what to check against", async () => {
    const asked: unknown[] = [];
    const store = {
      ...kvBestStore(createMemoryStore()),
      async result(key: string, expectation?: unknown) {
        asked.push([key, expectation]);
        return null;
      },
    };
    const deps = {
      identity: async () => ({ rulesId: "rules9", commit: "abc123", appVersion: "0.0.0", factsId: null }),
      ascendancies: () => [],
      now: () => 0,
      skills: async () => ({ ok: false as const, error: "stop here" }),
    } as unknown as BestDeps;
    const seen: BestProgress[] = [];
    const end = await runBest(
      deps,
      { className: "Witch", gearTier: "typical" },
      store,
      new AbortController().signal,
      (p) => seen.push(p),
    );
    expect(end).toEqual({ kind: "failed", message: "stop here" });
    expect(seen[0]?.text).toBe("Looking for a result calculated in advance…");
    expect(asked).toEqual([[KEY, expectFor]]);
  });

  it("says it opens the build before it places a finished result", async () => {
    const kv = kvBestStore(createMemoryStore());
    await kv.keepResult(KEY, resultFor(KEY));
    await kv.keepSnapshot(KEY, finalKey("skill_a", "Asc One"), fileFor().snapshot);
    const order: string[] = [];
    const deps = {
      identity: async () => ({ rulesId: "rules9", commit: "abc123", appVersion: "0.0.0", factsId: null }),
      place: async () => {
        order.push("place");
        return "b9";
      },
    } as unknown as BestDeps;
    const end = await runBest(
      deps,
      { className: "Witch", gearTier: "typical" },
      kv,
      new AbortController().signal,
      (p) => order.push(p.text),
    );
    expect(end).toMatchObject({ kind: "done", result: { entryId: "b9" } });
    expect(order).toEqual([
      "Looking for a result calculated in advance…",
      "Opening the best build…",
      "place",
    ]);
  });
});

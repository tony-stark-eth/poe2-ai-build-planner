import { signal } from "@preact/signals";
import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../data/kv";
import type { NewBuildCode, Outcome, UniqueRanking } from "./pool";
import type { Stats, UniqueCandidate, UniqueSlot, UniqueWear, WornUnique } from "./protocol";
import {
  createUniqueSession,
  findingsKey,
  type UniqueContext,
  type UniqueSessionDeps,
} from "./unique-session";

const settle = async () => {
  for (let i = 0; i < 80; i++) await Promise.resolve();
};

const cand = (name: string, slot: UniqueSlot, damageChange: number): UniqueCandidate => ({
  name,
  base: `Base of ${name}`,
  slot,
  levelRequirement: 10,
  damageChange,
  survivalChange: 0,
  unmetAttributes: [],
  notCalculated: [],
  grantsSkill: null,
  costsSurvival: false,
  league: null,
  variant: null,
});

const RANKING: UniqueRanking = {
  total: 90,
  skipped: { unreleased: 0, race: 0, classRestricted: 0 },
  slots: [
    { slot: "Helmet", candidates: [cand("Helm 1", "Helmet", 0.3), cand("Helm 2", "Helmet", 0.2)] },
    { slot: "Gloves", candidates: [cand("Glove 1", "Gloves", 0.25), cand("Glove 2", "Gloves", 0.01)] },
    { slot: "Ring 1", candidates: [cand("Ring A", "Ring 1", 0.1)] },
  ],
};

const context = (over: Partial<UniqueContext> = {}): UniqueContext => ({
  fingerprint: "fp1",
  key: "k1",
  level: 60,
  tier: "typical",
  worn: [],
  header: { damage: 1000, totalEhp: 2000 },
  ...over,
});

/** The fake fit: the damage and survival it answers by the item named in the request. */
const OUTCOME: Record<string, { damage: number; ehp: number }> = {
  "Helm 1": { damage: 1100, ehp: 2000 }, // better
  "Helm 2": { damage: 1300, ehp: 1000 }, // trade
  "Glove 1": { damage: 900, ehp: 2000 }, // no
  "Ring A": { damage: 1050, ehp: 2100 }, // better
};

function fitAnswer(wear: UniqueWear[], changed: UniqueWear): NewBuildCode {
  const o = OUTCOME[changed.name] ?? { damage: 1000, ehp: 2000 };
  return {
    code: "code",
    gear: [],
    skillDisabled: null,
    stats: { TotalDPS: o.damage, CombinedDPS: 0, TotalEHP: o.ehp, Life: 700 } as unknown as Stats,
    gearCheck: [],
    uniques: wear.map(
      (w): WornUnique => ({
        slot: w.slot,
        name: w.name,
        base: `Base of ${w.name}`,
        levelRequirement: 10,
        worn: true,
        notCalculated: [],
        grantsSkill: null,
        unmetAttributes: [],
      }),
    ),
  } as NewBuildCode;
}

function setup(over: Partial<UniqueSessionDeps> = {}, ctx: Partial<UniqueContext> = {}) {
  const fingerprint = signal<string | null>("fp1");
  const hooks = {
    optimise: false,
    guide: false,
    rank: false,
    other: false,
    hold: false,
    failOn: null as string | null,
    refused: null as string | null,
    superseded: false,
  };
  const ranked: Array<Record<string, unknown>> = [];
  const fitted: UniqueWear[][] = [];
  const gates: Array<() => void> = [];
  let parallel = 0;
  let peak = 0;
  const store = createMemoryStore();
  const deps: UniqueSessionDeps = {
    fingerprint,
    context: async () => (hooks.refused ? { refused: hooks.refused } : { context: context(ctx) }),
    rank: (c, options) => {
      ranked.push({ key: c.key, level: c.level });
      options.onProgress(30, 90);
      return Promise.resolve(
        hooks.superseded
          ? ({ status: "superseded" } as Outcome<UniqueRanking>)
          : { status: "ok", value: RANKING },
      );
    },
    fit: (_c, wear) => {
      fitted.push(wear);
      const changed = wear[wear.length - 1] as UniqueWear;
      return (async () => {
        parallel++;
        peak = Math.max(peak, parallel);
        if (hooks.hold) await new Promise<void>((resolve) => gates.push(resolve));
        parallel--;
        if (hooks.failOn === changed.name) throw new Error("The engine said no.\nSecond line");
        return { status: "ok", value: fitAnswer(wear, changed) } as Outcome<NewBuildCode>;
      })();
    },
    parallel: () => 2,
    store: () => store,
    optimiseRunning: () => hooks.optimise,
    guideRunning: () => hooks.guide,
    rankRunning: () => hooks.rank,
    otherRunning: () => hooks.other,
    ...over,
  };
  return {
    session: createUniqueSession(deps),
    fingerprint,
    hooks,
    ranked,
    fitted,
    gates,
    store,
    peak: () => peak,
  };
}

describe("the unique-item job", () => {
  it("measures, picks, fits each pick and answers rows ordered by verdict", async () => {
    const { session, ranked, fitted } = setup();
    expect(await session.start()).toBe("started");
    expect(session.state.peek()).toMatchObject({ kind: "running" });
    await settle();
    const s = session.state.peek();
    expect(s.kind).toBe("ready");
    if (s.kind !== "ready") return;
    expect(ranked).toEqual([{ key: "k1", level: 60 }]);
    // two best by damage per place (the glove under two percent is not picked) and the ring
    expect(fitted.map((w) => w[w.length - 1]?.name).sort()).toEqual([
      "Glove 1",
      "Helm 1",
      "Helm 2",
      "Ring A",
    ]);
    const f = s.findings;
    expect(f).toMatchObject({ fingerprint: "fp1", level: 60, tier: "typical", candidates: 90, measured: 4 });
    expect(f.rows.map((r) => [r.name, r.verdict])).toEqual([
      ["Helm 1", "better"],
      ["Ring A", "better"],
      ["Helm 2", "trade"],
      ["Glove 1", "no"],
    ]);
    expect(f.rows[0]).toMatchObject({
      slot: "Helmet",
      base: "Base of Helm 1",
      numbers: { damage: 1100, totalEhp: 2000 },
    });
    expect(f.rows[0]?.damageChange).toBeCloseTo(0.1, 12);
  });

  it("wears the pick next to what the build wears already, a ring in Ring 2 when Ring 1 wears one", async () => {
    const { session, fitted } = setup({}, { worn: [{ slot: "Ring 1", name: "Mine" }] });
    await session.start();
    await settle();
    const ring = fitted.find((w) => w.some((x) => x.name === "Ring A"));
    expect(ring).toEqual([
      { slot: "Ring 1", name: "Mine" },
      { slot: "Ring 2", name: "Ring A" },
    ]);
  });

  it("reports the phase and the progress, and fits at most `parallel` at once", async () => {
    const { session, hooks, gates, peak } = setup();
    hooks.hold = true;
    await session.start();
    await settle();
    expect(session.state.peek()).toMatchObject({ kind: "running", phase: "fitting", done: 0, total: 4 });
    expect(gates).toHaveLength(2);
    for (const g of gates.splice(0)) g();
    await settle();
    expect(session.state.peek()).toMatchObject({ kind: "running", phase: "fitting", done: 2, total: 4 });
    for (const g of gates.splice(0)) g();
    await settle();
    expect(session.state.peek().kind).toBe("ready");
    expect(peak()).toBe(2);
  });

  it("keeps a failed fit as a row with its first line as the sentence and the verdict no", async () => {
    const { session, hooks } = setup();
    hooks.failOn = "Helm 2";
    await session.start();
    await settle();
    const s = session.state.peek();
    if (s.kind !== "ready") throw new Error("not ready");
    const row = s.findings.rows.find((r) => r.name === "Helm 2");
    expect(row).toMatchObject({
      verdict: "no",
      damageChange: null,
      numbers: null,
      error: "The engine said no.",
    });
    expect(s.findings.rows.at(-1)?.name).toBe("Helm 2");
  });

  it("does not keep findings with a fit that threw, and counts only the fits that worked", async () => {
    const { session, hooks, store } = setup();
    hooks.failOn = "Helm 2";
    await session.start();
    await settle();
    const s = session.state.peek();
    if (s.kind !== "ready") throw new Error("not ready");
    expect(s.findings.measured).toBe(s.findings.rows.length - 1);
    expect(await store.get(findingsKey("k1"))).toBeUndefined();
  });

  it("fails when every fit threw", async () => {
    const { session, store } = setup({
      fit: () => Promise.reject(new Error("The engine said no.")),
    });
    await session.start();
    await settle();
    expect(session.state.peek()).toMatchObject({
      kind: "failed",
      message: "No unique item could be calculated.",
    });
    expect(await store.get(findingsKey("k1"))).toBeUndefined();
  });

  it("does not start the ranking when the build changed while the kept findings were looked up", async () => {
    const { session, ranked, fingerprint, store } = setup();
    const get = store.get.bind(store);
    store.get = (async (k: string) => {
      fingerprint.value = "fp2";
      return get(k);
    }) as typeof store.get;
    await session.start();
    await settle();
    expect(ranked).toHaveLength(0);
    expect(session.state.peek()).toEqual({ kind: "superseded" });
    expect(await store.get(findingsKey("k1"))).toBeUndefined();
  });

  it("answers a second call at once from memory and a new session from the store", async () => {
    const { session, ranked, store, fingerprint } = setup();
    await session.start();
    await settle();
    expect(await session.start()).toBe("started");
    expect(ranked).toHaveLength(1);
    expect(await store.get(findingsKey("k1"))).toBeDefined();
    // another build and back: the findings of the first are kept by their fingerprint
    fingerprint.value = "fp2";
    expect(session.stale.peek()).toBe(true);
    fingerprint.value = "fp1";
    expect(session.stale.peek()).toBe(false);
    const again = setup();
    await store.keys().then(async (keys) => {
      for (const k of keys) await again.store.put(k, await store.get(k));
    });
    await again.session.start();
    await settle();
    expect(again.session.state.peek().kind).toBe("ready");
    expect(again.ranked).toHaveLength(0);
  });

  it("is stale once the fingerprint changes and measures again for the new build", async () => {
    const { session, ranked, fingerprint } = setup();
    await session.start();
    await settle();
    expect(session.stale.peek()).toBe(false);
    fingerprint.value = "fp2";
    expect(session.stale.peek()).toBe(true);
    // the context names the build on screen
    const next = setup({}, { fingerprint: "fp2", key: "k2" });
    next.fingerprint.value = "fp2";
    await next.session.start();
    await settle();
    expect(next.ranked).toEqual([{ key: "k2", level: 60 }]);
    expect(ranked).toHaveLength(1);
  });

  it("ends as superseded when the build changes meanwhile, or the first stage says so", async () => {
    const a = setup();
    a.hooks.hold = true;
    await a.session.start();
    await settle();
    a.fingerprint.value = "fp2";
    for (const g of a.gates.splice(0)) g();
    await settle();
    for (const g of a.gates.splice(0)) g();
    await settle();
    expect(a.session.state.peek()).toEqual({ kind: "superseded" });
    a.session.forgetOutcome();
    expect(a.session.state.peek()).toEqual({ kind: "idle" });
    const b = setup();
    b.hooks.superseded = true;
    await b.session.start();
    await settle();
    expect(b.session.state.peek()).toEqual({ kind: "superseded" });
  });

  it("can be cancelled and then runs again", async () => {
    const { session, hooks, gates, ranked } = setup();
    hooks.hold = true;
    await session.start();
    await settle();
    session.cancel();
    expect(session.state.peek()).toEqual({ kind: "idle" });
    expect(session.running.peek()).toBe(false);
    for (let i = 0; i < 4; i++) for (const g of gates.splice(0)) g();
    await settle();
    expect(session.state.peek()).toEqual({ kind: "idle" });
    hooks.hold = false;
    await session.start();
    await settle();
    expect(session.state.peek().kind).toBe("ready");
    expect(ranked).toHaveLength(2);
  });

  it("refuses with a sentence, and waits for Optimise, the guide, a ranking and the best-build rule", async () => {
    const { session, hooks } = setup();
    for (const key of ["optimise", "guide", "rank", "other"] as const) {
      hooks[key] = true;
      expect(await session.start()).toBe("busy");
      expect(session.state.peek()).toEqual({ kind: "idle" });
      hooks[key] = false;
    }
    hooks.refused = "This build has its own items.";
    expect(await session.start()).toEqual({ refused: "This build has its own items." });
    expect(session.state.peek()).toEqual({ kind: "idle" });
    expect(session.running.peek()).toBe(false);
  });

  it("refuses without a build and says busy for another build while it runs", async () => {
    const { session, fingerprint, hooks, gates } = setup();
    fingerprint.value = null;
    expect(await session.start()).toEqual({ refused: expect.stringMatching(/no build/i) });
    fingerprint.value = "fp1";
    hooks.hold = true;
    await session.start();
    await settle();
    expect(await session.start()).toBe("started");
    fingerprint.value = "fp9";
    expect(await session.start()).toBe("busy");
    session.cancel();
    for (let i = 0; i < 4; i++) for (const g of gates.splice(0)) g();
  });

  it("fails with a sentence when the engine is not running", async () => {
    const { session } = setup({ rank: () => null });
    await session.start();
    await settle();
    expect(session.state.peek()).toMatchObject({
      kind: "failed",
      message: "The calculation engine is not running.",
    });
    session.forgetOutcome();
    expect(session.state.peek()).toEqual({ kind: "idle" });
  });

  it("ignores a stored value that is not findings of this build", async () => {
    const { session, store, ranked } = setup();
    await store.put(findingsKey("k1"), { fingerprint: "other", rows: [] });
    await session.start();
    await settle();
    expect(ranked).toHaveLength(1);
  });

  it("with nothing worth fitting answers empty findings", async () => {
    const empty: UniqueRanking = {
      ...RANKING,
      slots: [{ slot: "Helmet", candidates: [cand("x", "Helmet", 0.001)] }],
    };
    const { session } = setup({
      rank: (_c, o) => {
        o.onProgress(90, 90);
        return Promise.resolve({ status: "ok", value: empty });
      },
    });
    await session.start();
    await settle();
    const s = session.state.peek();
    expect(s.kind === "ready" && s.findings).toMatchObject({ candidates: 90, measured: 0, rows: [] });
  });
});

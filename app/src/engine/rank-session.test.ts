import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../data/kv";
import type { RankMeasure, RankMeasureRequest } from "./pool";
import type { NewBuildInfo, SkillInfo } from "./protocol";
import { createRankSession, type RankRequest, type RankSessionDeps, rankKey } from "./rank-session";

const skill = (n: number): SkillInfo => ({
  id: `g${n}`,
  name: `Skill ${n}`,
  gemType: "Spell",
  tags: [],
  weaponTypes: [],
  minLevel: 0,
  attribute: null,
});

const build = (figure: number, over: Record<string, unknown> = {}): NewBuildInfo =>
  ({
    stats: {
      TotalDPS: figure,
      CombinedDPS: figure / 2,
      TotalEHP: 9000,
      DamageKind: "hit",
      MinionLimit: null,
    },
    skillGroups: [{ index: 1, role: "damage" }],
    mainSkillGroup: 1,
    gear: [{ slot: "Weapon 1", name: "x", base: "Wand", mods: [] }],
    skillDisabled: null,
    skillUse: {
      castTime: 0.8,
      cooldown: null,
      reach: ["area"],
      needs: ["corpse"],
      description: "Invented text.",
    },
    ...over,
  }) as unknown as NewBuildInfo;

const request = (over: Partial<RankRequest> = {}): RankRequest => ({
  className: "Witch",
  level: 100,
  gearTier: "typical",
  rulesId: "r1",
  skillIds: null,
  supports: false,
  ...over,
});

const settle = async () => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
};

function setup(over: Partial<RankSessionDeps> = {}) {
  const asked: RankMeasureRequest[] = [];
  const gates: Array<() => void> = [];
  const hooks = { optimise: false, guide: false, hold: false };
  const deps: RankSessionDeps = {
    skills: async () => ({ skills: [1, 2, 3, 4, 5].map(skill) }),
    usable: async () => ({ ids: new Set(["g1", "g2", "g3", "g4"]) }),
    measure: () => async (r, options) => {
      asked.push(r);
      const out: RankMeasure[] = [];
      for (const id of r.skills) {
        if (hooks.hold) await new Promise<void>((resolve) => gates.push(resolve));
        if (options.signal.aborted) break;
        const m: RankMeasure =
          id === "g3"
            ? { id, ok: false, message: "cannot be made" }
            : { id, ok: true, build: build(Number(id.slice(1)) * 100) };
        out.push(m);
        options.onMeasure(m, out.length, r.skills.length);
      }
      return out;
    },
    store: () => store,
    commit: "c1",
    optimiseRunning: () => hooks.optimise,
    guideRunning: () => hooks.guide,
    ...over,
  };
  const store = createMemoryStore();
  return { session: createRankSession(deps), asked, gates, hooks, store };
}

describe("the skill ranking session", () => {
  it("measures the usable skills in the order of the list and reports the rows", async () => {
    const { session, asked } = setup();
    expect(await session.start(request())).toBe("started");
    expect(session.state.peek()).toMatchObject({ kind: "running" });
    await settle();
    const s = session.state.peek();
    expect(s.kind).toBe("ready");
    if (s.kind !== "ready") return;
    expect(asked[0]).toMatchObject({ className: "Witch", level: 100, tier: "typical", supports: false });
    expect(asked[0]?.skills).toEqual(["g1", "g2", "g3", "g4"]);
    expect(s.result.rows.map((r) => r.id)).toEqual(["g1", "g2", "g3", "g4"]);
    expect(s.result.rows[0]).toMatchObject({
      name: "Skill 1",
      figure: 100,
      damageKind: "hit",
      role: "damage",
      weapon: "Wand",
      ehp: 9000,
      allMinions: null,
      castTime: 0.8,
      reach: ["area"],
      needs: ["corpse"],
      description: "Invented text.",
    });
    expect(s.result.rows[2]).toMatchObject({ figure: 0, error: "cannot be made" });
  });

  it("reports done and total while it runs and can be cancelled, keeping the finished rows", async () => {
    const { session, gates, hooks, asked } = setup();
    hooks.hold = true;
    await session.start(request());
    await settle();
    gates.shift()?.();
    await settle();
    expect(session.state.peek()).toMatchObject({ kind: "running", done: 1, total: 4 });
    expect(session.running.peek()).toBe(true);
    session.cancel();
    expect(session.state.peek()).toEqual({ kind: "idle" });
    expect(session.running.peek()).toBe(false);
    for (const g of gates.splice(0)) g();
    await settle();
    expect(session.state.peek()).toEqual({ kind: "idle" });
    // the next run measures only what is missing
    hooks.hold = false;
    await session.start(request());
    await settle();
    expect(asked[1]?.skills).toEqual(["g2", "g3", "g4"]);
    expect(session.state.peek().kind).toBe("ready");
  });

  it("answers a second call from the cache at once, in memory and from the store", async () => {
    const { session, asked, store } = setup();
    await session.start(request());
    await settle();
    expect(asked).toHaveLength(1);
    expect(await session.start(request())).toBe("started");
    expect(session.state.peek().kind).toBe("ready");
    expect(asked).toHaveLength(1);
    expect(await store.keys("rank:")).toEqual([rankKey("c1", request())]);
    // a new session over the same store measures nothing
    const again = setup({ store: () => store });
    await again.session.start(request());
    await settle();
    expect(again.asked).toHaveLength(0);
    expect(again.session.state.peek().kind).toBe("ready");
  });

  it("keeps a ranking per commit, rules id, class, level, tier and supports", () => {
    const keys = new Set([
      rankKey("c1", request()),
      rankKey("c2", request()),
      rankKey("c1", request({ rulesId: "r2" })),
      rankKey("c1", request({ className: "Mercenary" })),
      rankKey("c1", request({ level: 90 })),
      rankKey("c1", request({ gearTier: "strong" })),
      rankKey("c1", request({ supports: true })),
    ]);
    expect(keys.size).toBe(7);
  });

  it("measures a list of skills, reusing rows a full ranking made", async () => {
    const { session, asked } = setup();
    await session.start(request());
    await settle();
    await session.start(request({ skillIds: ["g2", "g1"] }));
    await settle();
    expect(asked).toHaveLength(1);
    const s = session.state.peek();
    expect(s.kind === "ready" && s.result.rows.map((r) => r.id)).toEqual(["g2", "g1"]);
  });

  it("answers busy while Optimise or the guide runs, or a ranking for another request", async () => {
    const { session, hooks } = setup();
    hooks.optimise = true;
    expect(await session.start(request())).toBe("busy");
    hooks.optimise = false;
    hooks.guide = true;
    expect(await session.start(request())).toBe("busy");
    hooks.guide = false;
    hooks.hold = true;
    expect(await session.start(request())).toBe("started");
    expect(await session.start(request())).toBe("started");
    expect(await session.start(request({ level: 50 }))).toBe("busy");
    hooks.hold = false;
  });

  it("fails with a sentence when the engine cannot say, and forgets it once told", async () => {
    const { session } = setup({ skills: async () => ({ error: "The engine is off." }) });
    await session.start(request());
    await settle();
    expect(session.state.peek()).toMatchObject({ kind: "failed", message: "The engine is off." });
    session.forgetOutcome();
    expect(session.state.peek()).toEqual({ kind: "idle" });
  });

  it("takes allMinions and the minion limit from the engine's answer", async () => {
    const { session } = setup({
      measure: () => async (r, options) => {
        const out: RankMeasure[] = r.skills.map((id) => ({
          id,
          ok: true,
          build: build(50, {
            allMinions: 700,
            stats: { TotalDPS: 50, CombinedDPS: 80, TotalEHP: 1, DamageKind: "per minion", MinionLimit: 10 },
          }),
        }));
        for (const [i, m] of out.entries()) options.onMeasure(m, i + 1, out.length);
        return out;
      },
    });
    await session.start(request());
    await settle();
    const s = session.state.peek();
    expect(s.kind === "ready" && s.result.rows[0]).toMatchObject({
      figure: 80,
      allMinions: 700,
      minionLimit: 10,
      damageKind: "per minion",
    });
  });
});

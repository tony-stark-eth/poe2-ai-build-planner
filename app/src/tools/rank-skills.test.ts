import { describe, expect, it } from "vitest";
import { type RankRow, rankKey } from "../engine/rank-session";
import { fakeAssistant, fakeDeps, fakeRank, fakeRulesPack } from "./fakes";
import { createTools } from "./index";
import { RANK_WAIT_SECONDS } from "./rank-skills";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const RULES = "0011223344556677";

const row = (n: number, over: Partial<RankRow> = {}): RankRow => ({
  id: `s${n}`,
  name: `Skill ${n}`,
  gemType: "Spell",
  role: "damage",
  figure: 1000 + n * 10.4,
  damageKind: "hit",
  minionLimit: null,
  castTime: null,
  reach: [],
  needs: [],
  description: null,
  allMinions: null,
  ehp: 5000.6,
  weapon: "Wand",
  ...over,
});

const keyOf = (level = 40, tier: "typical" | "strong" = "typical", supports = false) =>
  rankKey(COMMIT, { className: "Tester", level, gearTier: tier, rulesId: RULES, skillIds: null, supports });

function setup(rows: RankRow[], over: { sleep?: (ms: number) => Promise<void> } = {}) {
  const rank = fakeRank();
  rank.hooks.onStart = (request, key) => {
    rank.state.value = { kind: "ready", key, result: { rows } };
    void request;
  };
  const assistant = fakeAssistant();
  const tools = createTools(fakeDeps({ rank: rank.handle, assistant, ...over }));
  return { rank, tools, assistant };
}

type Ready = {
  status: string;
  total: number;
  shown: number;
  skills: Record<string, unknown>[];
  assumptions: string[];
};
const call = async (tools: ReturnType<typeof createTools>, input: unknown) => {
  const a = await tools.callTool("rank_skills", input);
  if (!a.ok) throw new Error(a.error);
  return a.result as unknown as Ready;
};

describe("rank_skills", () => {
  it("is read-only and says what to do with the ranking", () => {
    const info = createTools(fakeDeps())
      .listTools()
      .find((t) => t.name === "rank_skills");
    expect(info?.annotations?.readOnlyHint).toBe(true);
    expect(info?.description).toMatch(/create_build/);
    expect(info?.description).toMatch(/optimise/);
    expect(info?.description).toMatch(/never compare figures of different kinds/);
    expect(info?.description).toMatch(/warcry or buff/);
    expect(info?.description).toMatch(/assumes one target/);
    expect(info?.description).toMatch(/needs preparation/);
  });

  it("sorts by allMinions where it exists, else by the figure, and rounds to whole numbers", async () => {
    const { tools } = setup([
      row(1, { figure: 500.4 }),
      row(2, { figure: 100, damageKind: "per minion", minionLimit: 10, allMinions: 900.6 }),
      row(3, { figure: 700.5 }),
    ]);
    const r = await call(tools, { className: "tester", level: 40 });
    expect(r.status).toBe("ready");
    expect(r.skills.map((s) => s.skill)).toEqual(["Skill 2", "Skill 3", "Skill 1"]);
    expect(r.skills[0]).toMatchObject({ damage: 100, allMinions: 901, minionLimit: 10, totalEhp: 5001 });
    expect(r.skills[1]).toMatchObject({ damage: 701 });
    expect(r.assumptions.join(" ")).toMatch(/empty passive tree/);
    expect(r.assumptions.join(" ")).toMatch(/4 to 13 times/);
  });

  it("answers castTime, reach and needs for every row and the description only when skills are named", async () => {
    const used = {
      castTime: 0.5298,
      reach: ["area"],
      needs: ["corpse", "detonator"],
      description: "Invented words about a skill.",
    };
    const { tools } = setup([row(1, { ...used, name: "Known Skill" }), row(2, { name: "Other Skill" })]);
    const all = await call(tools, { className: "tester", level: 40 });
    const first = all.skills.find((s) => s.skill === "Known Skill");
    expect(first).toMatchObject({ castTime: 0.53, reach: ["area"], needs: ["corpse", "detonator"] });
    expect(first).not.toHaveProperty("description");
    const plain = all.skills.find((s) => s.skill === "Other Skill");
    expect(plain).not.toHaveProperty("castTime");
    expect(plain).not.toHaveProperty("reach");
    expect(plain).not.toHaveProperty("needs");
    const named = await call(tools, {
      className: "tester",
      level: 40,
      skills: ["Known Skill", "Other Skill"],
    });
    expect(named.skills.find((s) => s.skill === "Known Skill")).toMatchObject({
      description: "Invented words about a skill.",
    });
    expect(named.skills.find((s) => s.skill === "Other Skill")).not.toHaveProperty("description");
  });

  it("filters by kind, cuts to top and leaves out skills without a figure", async () => {
    const rows = [
      row(1),
      row(2, { damageKind: "damage over time" }),
      row(3, { damageKind: "per minion" }),
      row(4, { figure: 0, damageKind: null }),
      row(5),
    ];
    const { tools } = setup(rows);
    const hit = await call(tools, { className: "Tester", level: 40, kind: "hit" });
    expect(hit.skills.map((s) => s.skill)).toEqual(["Skill 5", "Skill 1"]);
    const top = await call(tools, { className: "Tester", level: 40, top: 2 });
    expect(top).toMatchObject({ total: 4, shown: 2 });
  });

  it("keeps 30 rows under 8,000 characters", async () => {
    const rows = Array.from({ length: 80 }, (_, i) =>
      row(i, { name: `A fairly long skill name number ${i}`, allMinions: 123456.7, minionLimit: 10 }),
    );
    const { tools } = setup(rows);
    const r = await call(tools, { className: "Tester", level: 40 });
    expect(r.shown).toBe(30);
    expect(JSON.stringify(r).length).toBeLessThan(8000);
    const sixty = await call(tools, { className: "Tester", level: 40, top: 60 });
    expect(sixty.shown).toBe(60);
  });

  it("validates like create_build and refuses supports without skills", async () => {
    const { tools } = setup([row(1)]);
    const bad = await tools.callTool("rank_skills", { className: "Nobody", level: 40 });
    expect(bad).toMatchObject({ ok: false });
    expect(!bad.ok && bad.error).toMatch(/There is no class called "Nobody". Valid names: Tester/);
    const level = await tools.callTool("rank_skills", { className: "Tester", level: 101 });
    expect(level.ok).toBe(false);
    const sup = await tools.callTool("rank_skills", { className: "Tester", level: 40, supports: true });
    expect(!sup.ok && sup.error).toMatch(/only allowed together with `skills`/);
    const unknown = await tools.callTool("rank_skills", { className: "Tester", level: 40, skills: ["Nope"] });
    expect(!unknown.ok && unknown.error).toMatch(/There is no skill called "Nope"/);
    const many = await tools.callTool("rank_skills", {
      className: "Tester",
      level: 40,
      skills: Array.from({ length: 21 }, () => "Known Skill"),
    });
    expect(many.ok).toBe(false);
  });

  it("passes the skills as ids and the supports flag to the run", async () => {
    const { tools, rank } = setup([row(1)]);
    await call(tools, {
      className: "Tester",
      level: 40,
      gearTier: "strong",
      skills: ["known skill", "Other Skill"],
      supports: true,
    });
    expect(rank.requests[0]).toMatchObject({
      className: "Tester",
      level: 40,
      gearTier: "strong",
      rulesId: RULES,
      skillIds: ["known", "other"],
      supports: true,
    });
    expect(keyOf(40, "strong", true)).toContain("supports");
  });

  it("answers busy while Optimise or the guide runs, or another ranking", async () => {
    const { tools, rank } = setup([row(1)]);
    rank.hooks.busy = true;
    expect(await tools.callTool("rank_skills", { className: "Tester", level: 40 })).toEqual({
      ok: true,
      result: { status: "busy" },
    });
    rank.hooks.busy = true;
    rank.state.value = { kind: "running", key: "other", className: "Tester", level: 70, done: 1, total: 5 };
    const a = await tools.callTool("rank_skills", { className: "Tester", level: 40 });
    expect(a).toMatchObject({ ok: true, result: { status: "busy" } });
    expect(JSON.stringify(a)).toMatch(/level 70/);
  });

  it("answers the progress with wait false, and waits with the fake clock", async () => {
    const rank = fakeRank();
    const { tools } = (() => {
      const t = createTools(fakeDeps({ rank: rank.handle, assistant: fakeAssistant() }));
      return { tools: t };
    })();
    const progress = await call(tools, { className: "Tester", level: 40, wait: false });
    expect(progress).toMatchObject({ status: "running", done: 0, total: 3 });

    // waits: the run ends before the clock does
    const rank2 = fakeRank();
    let release: () => void = () => {};
    const slept: number[] = [];
    const tools2 = createTools(
      fakeDeps({
        rank: rank2.handle,
        assistant: fakeAssistant(),
        sleep: (ms) => {
          slept.push(ms);
          return new Promise<void>((r) => {
            release = r;
          });
        },
      }),
    );
    rank2.hooks.onStart = (_r, key) => {
      setTimeout(() => {
        rank2.state.value = { kind: "ready", key, result: { rows: [row(1)] } };
      }, 0);
    };
    const done = await call(tools2, { className: "Tester", level: 40 });
    expect(done.status).toBe("ready");
    expect(slept).toEqual([RANK_WAIT_SECONDS * 1000]);
    release();

    // the clock ends first: the progress
    const rank3 = fakeRank();
    const tools3 = createTools(
      fakeDeps({ rank: rank3.handle, assistant: fakeAssistant(), sleep: async () => {} }),
    );
    const late = await call(tools3, { className: "Tester", level: 40 });
    expect(late).toMatchObject({ status: "running" });
  });

  it("says why a failed run failed once, and names skills that gave no figure", async () => {
    const rank = fakeRank();
    const tools = createTools(fakeDeps({ rank: rank.handle, assistant: fakeAssistant() }));
    rank.hooks.onStart = (_r, key) => {
      rank.state.value = { kind: "failed", key, message: "The engine stopped." };
    };
    expect(await tools.callTool("rank_skills", { className: "Tester", level: 40 })).toEqual({
      ok: true,
      result: { status: "failed", message: "The engine stopped." },
    });
    expect(rank.calls).toContain("forget");
    rank.hooks.onStart = (_r, key) => {
      rank.state.value = {
        kind: "ready",
        key,
        result: { rows: [row(1), row(2, { figure: 0, damageKind: null })] },
      };
    };
    const r = (await call(tools, { className: "Tester", level: 40, skills: ["Known Skill"] })) as unknown as {
      withoutFigure: string[];
    };
    expect(r.withoutFigure).toEqual(["Skill 2"]);
  });
});

describe("rank_skills and the note about the data", () => {
  it("answers the note of the rules when there is one", async () => {
    const pack = fakeRulesPack().pack;
    const rank = fakeRank();
    rank.hooks.onStart = (_request, key) => {
      rank.state.value = { kind: "ready", key, result: { rows: [row(1)] } };
    };
    const rules = async () => ({ pack: { ...pack, rulesId: RULES, dataNote: "Invented note." } });
    const tools = createTools(fakeDeps({ rank: rank.handle, assistant: fakeAssistant(), rules }));
    const r = (await call(tools, { className: "tester", level: 40 })) as unknown as { dataNote?: string };
    expect(r.dataNote).toBe("Invented note.");
  });
});

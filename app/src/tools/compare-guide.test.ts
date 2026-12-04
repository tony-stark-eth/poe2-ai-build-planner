import { describe, expect, it } from "vitest";
import { fakeCompare, fakeDeps } from "./fakes";
import { createTools } from "./index";
import type { ToolDeps } from "./types";

const call = async (deps: ToolDeps, input: unknown) => createTools(deps).callTool("compare_guide", input);
const CODE = "eNqinvented-code-aaaaaaaaaaaa";

describe("compare_guide", () => {
  it("is read-only and says the code is passed on unchanged and never invented", () => {
    const info = createTools(fakeDeps())
      .listTools()
      .find((t) => t.name === "compare_guide");
    expect(info?.annotations?.readOnlyHint).toBe(true);
    expect(info?.annotations?.destructiveHint).toBe(false);
    expect(info?.description).toMatch(/never invent a code/);
    expect(info?.description).not.toMatch(/delet|remov/i);
    expect(info?.inputSchema.required).toEqual(["code"]);
  });

  it("checks the schema: a code is needed, at most 200,000 characters", async () => {
    const deps = fakeDeps({ compareGuide: async () => fakeCompare() });
    expect((await call(deps, {})).ok).toBe(false);
    expect((await call(deps, { code: "" })).ok).toBe(false);
    expect((await call(deps, { code: "x".repeat(200001) })).ok).toBe(false);
    expect((await call(deps, { code: CODE })).ok).toBe(true);
  });

  it("answers both sides with the numbers, the sentences and the trees, and never the code", async () => {
    const asked: string[] = [];
    const deps = fakeDeps({
      dataNote: "Invented note.",
      compareGuide: async (code) => {
        asked.push(code);
        return fakeCompare({
          trees: { count: 3, versions: ["0_5", "0_5", "0_5"], selectedTitle: "Endgame" },
        });
      },
    });
    const a = await call(deps, { code: CODE });
    if (!a.ok) throw new Error(a.error);
    expect(asked).toEqual([CODE]);
    const r = a.result as Record<string, Record<string, unknown>>;
    expect(r.yours).toMatchObject({
      className: "Tester",
      ascendancy: null,
      mainSkill: "Known Skill",
      level: 40,
    });
    expect(r.guide).toMatchObject({ ascendancy: "Test Wing", mainSkill: "Guide Skill", level: 90 });
    expect(r.guide?.numbers).toMatchObject({ TotalDPS: 9000, totalEhp: 5000, life: 900, damageKind: null });
    expect(r.yours?.numbers).toMatchObject({ fireResist: 75 });
    expect(r.trees).toEqual({ count: 3, selectedTitle: "Endgame" });
    expect(String(r.notLikeForLike)).toMatch(
      /^These two builds differ in ways that change the numbers: .*level 90.*3 passive trees/,
    );
    expect(String(r.settings)).toMatch(/own Path of Building 2 settings/);
    expect(r.dataNote).toBe("Invented note.");
    expect(JSON.stringify(a.result)).not.toContain(CODE);
  });

  it("answers the kind of a per-minion figure and its limit, and names the different kinds", async () => {
    const deps = fakeDeps({
      compareGuide: async () => {
        const c = fakeCompare({ guideStats: { DamageKind: "per minion", MinionLimit: 6 } });
        return { ...c, mine: { ...c.mine, stats: { ...c.mine.stats, DamageKind: "hit" } } };
      },
    });
    const a = await call(deps, { code: CODE });
    if (!a.ok) throw new Error(a.error);
    const r = a.result as Record<string, Record<string, unknown>>;
    expect(r.guide?.numbers).toMatchObject({ damageKind: "per minion", minionLimit: 6 });
    expect(String(r.notLikeForLike)).toMatch(/different kinds/);
    expect(String(r.settings)).not.toMatch(/close this/);
  });

  it("passes a shortened skill name of the guide on as it is", async () => {
    const deps = fakeDeps({ compareGuide: async () => fakeCompare({ skill: "s".repeat(80) }) });
    const a = await call(deps, { code: CODE });
    if (!a.ok) throw new Error(a.error);
    const guide = (a.result as Record<string, Record<string, unknown>>).guide;
    expect(String(guide?.mainSkill).length).toBe(80);
  });

  it("refuses with the session's sentence, without echoing the code", async () => {
    const deps = fakeDeps({
      compareGuide: async () => {
        throw new Error("This is a link. Open it, copy the build's code there and paste the code here.");
      },
    });
    const a = await call(deps, { code: CODE });
    expect(a).toEqual({
      ok: false,
      error: "This is a link. Open it, copy the build's code there and paste the code here.",
    });
    const lua = fakeDeps({
      compareGuide: async () => {
        throw new Error("Modules/Calcs.lua:1: boom\nstack traceback:");
      },
    });
    const b = await call(lua, { code: CODE });
    expect(b).toEqual({ ok: false, error: "The guide's build could not be calculated." });
  });

  it("refuses without engine, without numbers, without the function, and while the build is being made", async () => {
    const ok = async () => fakeCompare();
    expect((await call(fakeDeps({ engineOn: false, compareGuide: ok }), { code: CODE })).ok).toBe(false);
    expect((await call(fakeDeps({ stats: null, compareGuide: ok }), { code: CODE })).ok).toBe(false);
    expect((await call(fakeDeps(), { code: CODE })).ok).toBe(false);
    let called = false;
    const busy = fakeDeps({
      buildSettled: async () => false,
      compareGuide: async () => {
        called = true;
        return fakeCompare();
      },
    });
    const a = await call(busy, { code: CODE });
    expect(a.ok).toBe(false);
    expect(called).toBe(false);
  });
});

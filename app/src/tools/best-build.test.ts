import { describe, expect, it } from "vitest";
import type { BestResult } from "../best/run";
import { fakeAssistant, fakeBest, fakeDeps } from "./fakes";
import { createTools, MAX_ANSWER_CHARS } from "./index";

// Invented numbers and names; nothing here is game data.
const result = (setAside = 3): BestResult => ({
  ruleVersion: 1,
  key: "k",
  className: "Tester",
  gearTier: "typical",
  level: 90,
  pob: { commit: "c", rulesId: "r", factsId: null },
  appVersion: "0.0.1",
  constants: {} as BestResult["constants"],
  candidates: [{ name: "Known Skill", figure: 100 }],
  setAside: Array.from({ length: setAside }, (_, i) => ({
    id: `s${i}`,
    name: `Aside ${i}`,
    code: "preparation" as const,
    reason: "needs preparation: its figure assumes something that has to happen first",
    figure: 10,
  })),
  skipped: 7,
  pre: [
    { id: "known", name: "Known Skill", order: 0, figure: 100, compare: 100, damageKind: "hit", ehp: 500 },
  ],
  final: [
    {
      id: "known",
      name: "Known Skill",
      ascendancy: "Ascender",
      order: 0,
      ascendancyOrder: 0,
      figure: 5000,
      compare: 5000,
      damageKind: "hit",
      ehp: 9000,
      code: "x".repeat(2000),
    },
  ],
  winner: {
    id: "known",
    name: "Known Skill",
    ascendancy: "Ascender",
    figure: 5000,
    damageKind: "hit",
    ehp: 9000,
    compare: 5000,
    totalDps: 5000,
  },
  buildName: "Best Tester: Known Skill (Ascender)",
  entryId: "b9",
  seconds: { ranking: 1, preselect: 2, final: 3, total: 6 },
});

interface Gained {
  finalRound: { gains?: string[] }[];
  preselection: { gains?: string[] }[];
  build: { gains?: string[]; gainsNote?: string };
}

const call = (deps: ReturnType<typeof fakeDeps>, input: Record<string, unknown>) =>
  createTools(deps).callTool("best_build", input);

describe("best_build", () => {
  it("starts the run and answers the progress when it does not end within the wait", async () => {
    const best = fakeBest();
    const deps = fakeDeps({ assistant: fakeAssistant(), best: best.handle, sleep: async () => {} });
    best.hooks.onStart = () => {
      best.state.value = {
        kind: "running",
        request: { className: "Tester", gearTier: "typical" },
        progress: { phase: "preselect", text: "Trying A (1 of 12)", done: 2, total: 20, leader: null },
      };
    };
    const answer = await call(deps, { className: "tester" });
    expect(answer).toMatchObject({
      ok: true,
      result: { status: "running", step: "Trying A (1 of 12)", done: 2, total: 20, leader: null },
    });
    // the steps are unequal: the answer says so, and how long a first run takes, so an assistant keeps waiting
    const note = (answer as unknown as { result: { note: string } }).result.note;
    expect(note).toMatch(/not equal in length/);
    expect(note).toMatch(/about 20 minutes/);
    expect(note).toMatch(/keep calling/);
    expect(best.requests).toEqual([{ className: "Tester", gearTier: "typical" }]);
  });

  it("answers the result with the table, the pre-selection and the set-aside list, short and without codes", async () => {
    const best = fakeBest();
    const deps = fakeDeps({ assistant: fakeAssistant(), best: best.handle, sleep: async () => {} });
    best.hooks.onStart = (request) => {
      best.state.value = { kind: "ready", request, result: result() };
    };
    const answer = await call(deps, { className: "Tester", gearTier: "strong" });
    expect(answer.ok).toBe(true);
    const r = (answer as { result: Record<string, unknown> }).result;
    expect(r).toMatchObject({
      status: "ready",
      build: { name: "Best Tester: Known Skill (Ascender)", damage: 5000, totalEhp: 9000, saved: true },
      finalRound: [{ skill: "Known Skill", ascendancy: "Ascender", chosen: true }],
      setAside: [
        { skill: "Aside 0", why: "preparation" },
        { skill: "Aside 1", why: "preparation" },
        { skill: "Aside 2", why: "preparation" },
      ],
      skippedWithoutFigure: 7,
    });
    expect(JSON.stringify(r)).not.toContain("xxxx");
    expect(String(r.cannotKnow)).toMatch(/one target/);
    expect(best.requests[0]).toEqual({ className: "Tester", gearTier: "strong" });
  });

  it("answers gains per row and the sentence for the winner; an older result without the field has none", async () => {
    const run = async (r: BestResult) => {
      const best = fakeBest();
      const deps = fakeDeps({ assistant: fakeAssistant(), best: best.handle, sleep: async () => {} });
      best.hooks.onStart = (request) => {
        best.state.value = { kind: "ready", request, result: r };
      };
      return (await call(deps, { className: "Tester" })) as unknown as { result: Gained };
    };
    const base = result();
    const withGains: BestResult = {
      ...base,
      pre: base.pre.map((p) => ({ ...p, gains: ["channel"] })),
      final: base.final.map((f) => ({ ...f, gains: ["channel"] })),
      winner: base.winner && { ...base.winner, gains: ["channel"] },
    };
    const a = (await run(withGains)).result;
    expect(a.finalRound[0]?.gains).toEqual(["channel"]);
    expect(a.preselection[0]?.gains).toEqual(["channel"]);
    expect(a.build.gains).toEqual(["channel"]);
    expect(a.build.gainsNote).toBe("The figure is the plain use; the skill gains from: channelling.");
    const b = (await run(base)).result;
    expect("gains" in (b.finalRound[0] ?? {})).toBe(false);
    expect("gains" in b.build).toBe(false);
  });

  it("answers the note about the data when the manifest carries one, and no such key without", async () => {
    const ready = (deps: ReturnType<typeof fakeDeps>, best: ReturnType<typeof fakeBest>) => {
      best.hooks.onStart = (request) => {
        best.state.value = { kind: "ready", request, result: result() };
      };
      return call(deps, { className: "Tester" });
    };
    const a = fakeBest();
    const withNote = await ready(
      fakeDeps({
        assistant: fakeAssistant(),
        best: a.handle,
        sleep: async () => {},
        dataNote: "Invented note.",
      }),
      a,
    );
    expect((withNote as { result: Record<string, unknown> }).result.dataNote).toBe("Invented note.");
    const b = fakeBest();
    const without = await ready(
      fakeDeps({ assistant: fakeAssistant(), best: b.handle, sleep: async () => {} }),
      b,
    );
    expect("dataNote" in (without as { result: object }).result).toBe(false);
  });

  it("keeps the answer under the limit with a long set-aside list", async () => {
    const best = fakeBest();
    const deps = fakeDeps({ assistant: fakeAssistant(), best: best.handle, sleep: async () => {} });
    best.hooks.onStart = (request) => {
      best.state.value = { kind: "ready", request, result: result(160) };
    };
    const answer = await call(deps, { className: "Tester" });
    expect(answer.ok).toBe(true);
    const r = (answer as unknown as { result: { setAside: unknown[]; moreSetAside: number } }).result;
    expect(r.setAside).toHaveLength(60);
    expect(r.moreSetAside).toBe(100);
    expect(JSON.stringify(r).length).toBeLessThan(MAX_ANSWER_CHARS);
  });

  it("says busy with the reason when something else runs", async () => {
    const best = fakeBest();
    best.hooks.busy = "A search of the player is running.";
    const deps = fakeDeps({ assistant: fakeAssistant(), best: best.handle });
    expect(await call(deps, { className: "Tester" })).toMatchObject({
      ok: true,
      result: { status: "busy", message: "A search of the player is running." },
    });
  });

  it("starts the engine before the run starts, and fails with the engine's sentence when it cannot start", async () => {
    const best = fakeBest();
    const assistant = fakeAssistant();
    const order: string[] = [];
    const skills = assistant.handle.skills;
    assistant.handle.skills = async () => {
      order.push("engine");
      return skills();
    };
    best.hooks.onStart = (request) => {
      order.push("start");
      best.state.value = { kind: "ready", request, result: result() };
    };
    const deps = fakeDeps({ assistant, best: best.handle });
    expect(await call(deps, { className: "Tester" })).toMatchObject({
      ok: true,
      result: { status: "ready" },
    });
    expect(order).toEqual(["engine", "start"]);

    assistant.handle.skills = async () => ({ error: "The engine could not start." });
    const failed = await call(deps, { className: "Tester" });
    expect(failed.ok).toBe(false);
    expect(JSON.stringify(failed)).toContain("The engine could not start.");
    expect(order).toEqual(["engine", "start"]);
  });

  it("answers a failed run with its message once and goes back to idle", async () => {
    const best = fakeBest();
    const deps = fakeDeps({ assistant: fakeAssistant(), best: best.handle, sleep: async () => {} });
    best.hooks.onStart = (request) => {
      best.state.value = { kind: "failed", request, message: "No skill is left." };
    };
    expect(await call(deps, { className: "Tester" })).toMatchObject({
      ok: true,
      result: { status: "failed", message: "No skill is left." },
    });
    expect(best.state.value.kind).toBe("idle");
  });

  it("names the valid classes for an unknown one and refuses without an engine", async () => {
    const best = fakeBest();
    const deps = fakeDeps({ assistant: fakeAssistant(), best: best.handle });
    const unknown = await call(deps, { className: "Nobody" });
    expect(unknown.ok).toBe(false);
    expect(!unknown.ok && unknown.error).toMatch(/Tester/);
    const off = await call(fakeDeps({ assistant: fakeAssistant(), best: best.handle, engineOn: false }), {
      className: "Tester",
    });
    expect(off.ok).toBe(false);
  });

  it("is marked as a writing tool that destroys nothing and says what the rule cannot know", () => {
    const tool = createTools(fakeDeps())
      .listTools()
      .find((t) => t.name === "best_build");
    expect(tool?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(tool?.description).toMatch(/FIXED/);
    expect(tool?.description).toMatch(/does not measure clear speed or feel/);
    expect(tool?.description).toMatch(/deviate/);
  });

  describe("the player's level", () => {
    const withLevel = (kept: number | null = null) => {
      const stored: { id: string; level: number | null }[] = [];
      const best = fakeBest();
      best.hooks.onStart = (request) => {
        best.state.value = { kind: "ready", request, result: result() };
      };
      const deps = {
        ...fakeDeps({ assistant: fakeAssistant(), best: best.handle, sleep: async () => {} }),
        playerLevel: {
          get: () => kept,
          set: async (id: string, level: number | null) => {
            stored.push({ id, level });
          },
        },
      };
      return { deps, stored };
    };

    it("stores the level with the build the run made and tells get_guide to be called", async () => {
      const { deps, stored } = withLevel();
      const answer = await call(deps, { className: "Tester", playerLevel: 37 });
      const r = (answer as unknown as { result: { playerLevel: number; next: string } }).result;
      expect(stored).toEqual([{ id: "b9", level: 37 }]);
      expect(r.playerLevel).toBe(37);
      expect(r.next).toMatch(/get_guide/);
      expect(r.next).toMatch(/level 37/);
    });

    it("stores nothing when no level is passed, and a level of 1 removes the stored one", async () => {
      const none = withLevel();
      const plain = (await call(none.deps, { className: "Tester" })) as { result: Record<string, unknown> };
      expect(none.stored).toEqual([]);
      expect(plain.result).not.toHaveProperty("playerLevel");
      expect(plain.result.next).toMatch(/get_guide/);
      const one = withLevel(30);
      await call(one.deps, { className: "Tester", playerLevel: 1 });
      expect(one.stored).toEqual([{ id: "b9", level: null }]);
    });

    it("does not hand a level named in a call that threw or was busy to a later call for another class", async () => {
      const { deps, stored } = withLevel();
      await call(deps, { className: "Nobody", playerLevel: 37 });
      await call(deps, { className: "Tester" });
      expect(stored.some((s) => s.level === 37)).toBe(false);
    });

    it("does not hand a level named in a busy call to a later call for the same build", async () => {
      const { deps, stored } = withLevel();
      const best = deps.best as unknown as { start: () => string; busyReason: () => string };
      const start = best.start;
      best.start = () => "busy";
      best.busyReason = () => "Optimise is running.";
      await call(deps, { className: "Tester", playerLevel: 37 });
      best.start = start;
      await call(deps, { className: "Tester" });
      expect(stored.some((s) => s.level === 37)).toBe(false);
    });

    it("says nothing is saved when the answer has no build", async () => {
      const best = fakeBest();
      best.hooks.onStart = (request) => {
        best.state.value = { kind: "ready", request, result: { ...result(), winner: null, entryId: null } };
      };
      const deps = fakeDeps({ assistant: fakeAssistant(), best: best.handle, sleep: async () => {} });
      const answer = await call(deps, { className: "Tester" });
      const next = (answer as unknown as { result: { next: string } }).result.next;
      expect(next).toMatch(/No build was saved/);
    });

    it("refuses a level outside 1 to 100 with a sentence and starts no run", async () => {
      const { deps } = withLevel();
      for (const bad of [0, 101, 3.5, "high"]) {
        const answer = await call(deps, { className: "Tester", playerLevel: bad });
        expect(answer.ok).toBe(false);
        expect(!answer.ok && answer.error).toMatch(/level/i);
      }
    });
  });

  it("names both versions: the plain build and the one with unique items, or why there is none", async () => {
    const run = async (r: BestResult) => {
      const best = fakeBest();
      const deps = fakeDeps({ assistant: fakeAssistant(), best: best.handle, sleep: async () => {} });
      best.hooks.onStart = (request) => {
        best.state.value = { kind: "ready", request, result: r };
      };
      return ((await call(deps, { className: "Tester" })) as { result: Record<string, unknown> }).result;
    };
    const base = result();
    const second: BestResult = {
      ...base,
      withUniques: {
        buildName: "Best Tester: Known Skill (Ascender) with unique items",
        items: [{ slot: "Helmet", name: "Invented Helm" }],
        figure: 6000,
        damageKind: "hit",
        ehp: 8100,
        compare: 6000,
        totalDps: 6000,
        code: null,
        seconds: 12,
      },
    };
    const both = await run(second);
    expect(both.build).toMatchObject({ damage: 5000, totalEhp: 9000 });
    expect(both.withUniques).toMatchObject({
      available: true,
      items: [{ slot: "Helmet", name: "Invented Helm" }],
      damage: 6000,
      totalEhp: 8100,
      damageGainPercent: 20,
      survivalGainPercent: -10,
    });
    const none = await run({
      ...base,
      withUniques: { none: "No unique item beats the assumed gear for this build.", seconds: 3 },
    });
    expect(none.withUniques).toEqual({
      available: false,
      why: "No unique item beats the assumed gear for this build.",
    });
    // a result whose stage has not run: the plain build is answered, and the sentence says the stage has not run
    const notRun = (await run(base)).withUniques as { available: boolean; why: string };
    expect(notRun.available).toBe(false);
    expect(notRun.why).toMatch(/has not run/);
    expect(notRun.why).toMatch(/Try unique items/);
    // while the stage runs the plain build is answered at once, and the sentence says it is running
    const best = fakeBest();
    const deps = fakeDeps({ assistant: fakeAssistant(), best: best.handle, sleep: async () => {} });
    best.hooks.onStart = (request) => {
      best.state.value = { kind: "ready", request, result: base, uniques: { progress: null } };
    };
    const answer = (await call(deps, { className: "Tester" })) as { result: Record<string, unknown> };
    expect(answer.result).toMatchObject({ status: "ready", build: { damage: 5000 } });
    expect((answer.result.withUniques as { why: string }).why).toMatch(/still running/);
  });
});

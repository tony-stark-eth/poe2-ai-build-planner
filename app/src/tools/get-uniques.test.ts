import { describe, expect, it } from "vitest";
import { fakeAssistant, fakeDeps, fakeFindings, fakeUniques } from "./fakes";
import { UNIQUES_WAIT_SECONDS } from "./get-uniques";
import { createTools } from "./index";

type Answer = Record<string, unknown> & { rows: Array<Record<string, unknown>> };

const ready = (over = {}) => ({ kind: "ready" as const, fingerprint: "fp", findings: fakeFindings(over) });

function setup(over: Parameters<typeof fakeDeps>[0] = {}, initial = ready()) {
  const uniques = fakeUniques(initial);
  const tools = createTools(fakeDeps({ uniques: uniques.handle, assistant: fakeAssistant(), ...over }));
  return { uniques, tools };
}

const call = async (tools: ReturnType<typeof createTools>, input: unknown = {}) => {
  const a = await tools.callTool("get_uniques", input);
  if (!a.ok) throw new Error(a.error);
  return a.result as unknown as Answer;
};

describe("get_uniques", () => {
  it("is read-only and tells the model what the numbers are and what to say about lines the engine does not calculate", () => {
    const info = createTools(fakeDeps())
      .listTools()
      .find((t) => t.name === "get_uniques");
    expect(info?.annotations?.readOnlyHint).toBe(true);
    expect(info?.description).toMatch(/measured on this build/i);
    expect(info?.description).toMatch(/exactly what the build shows after `set_unique`/);
    expect(info?.description).toMatch(/`notCalculated`/);
    expect(info?.description).toMatch(/must say/);
  });

  it("answers the rows with every number the engine gave, and only counts the rows with verdict no", async () => {
    const { tools } = setup();
    const r = await call(tools);
    expect(r).toMatchObject({
      status: "ready",
      level: 40,
      gearTier: "typical",
      candidates: 80,
      measured: 4,
      shown: 2,
      verdictNo: 2,
      now: { damage: 1000, totalEhp: 2000 },
    });
    expect(r.rows.map((x) => [x.name, x.verdict])).toEqual([
      ["Item A", "better"],
      ["Item B", "trade"],
    ]);
    expect(r.rows[0]).toMatchObject({
      slot: "Helmet",
      base: "Test Base",
      levelRequirement: 10,
      damageChangePercent: 10,
      survivalChangePercent: 2,
      numbers: { damage: 1100, life: 500, totalEhp: 2040 },
      resistances: [{ element: "fire", resist: 75, cap: 75, atCap: true }],
      notCalculated: ["An invented line."],
      grantsSkill: null,
      unmetAttributes: [],
    });
    expect(r.rows[1]).toMatchObject({ slot: "Gloves", grantsSkill: "Invented Skill" });
    expect((r.assumptions as string[]).length).toBeGreaterThan(2);
  });

  it("lists the rows with verdict no, a failed fit with its sentence, when all is true", async () => {
    const r = await call(setup().tools, { all: true });
    expect(r.shown).toBe(4);
    expect(r.verdictNo).toBeUndefined();
    expect(r.rows.at(-1)).toMatchObject({
      name: "Item D",
      verdict: "no",
      error: "The engine could not fit it.",
    });
    expect(r.rows.at(-1)?.numbers).toBeUndefined();
  });

  it("says what the build wears now", async () => {
    const { tools, uniques } = setup();
    uniques.worn.push({
      slot: "Belt",
      name: "Worn Item",
      base: "Test Belt",
      levelRequirement: 20,
      worn: true,
      notCalculated: ["Another line."],
      grantsSkill: null,
    });
    const r = await call(tools);
    expect(r.wears).toEqual([
      {
        slot: "Belt",
        name: "Worn Item",
        base: "Test Belt",
        levelRequirement: 20,
        worn: true,
        notCalculated: ["Another line."],
        grantsSkill: null,
      },
    ]);
  });

  it("cuts long lines and long lists of lines, and says how many lines were left out", async () => {
    const rows = fakeFindings().rows.map((r, i) =>
      i === 0 ? { ...r, notCalculated: Array.from({ length: 14 }, () => "x".repeat(400)) } : r,
    );
    const r = await call(setup({}, ready({ rows })).tools);
    const lines = r.rows[0]?.notCalculated as string[];
    expect(lines).toHaveLength(10);
    expect(lines[0]?.length).toBe(240);
    expect(lines[0]?.endsWith("...")).toBe(true);
    expect(r.rows[0]?.notCalculatedMore).toBe(4);
  });

  it("lists fewer lines per row when the whole answer would pass the limit, and still answers", async () => {
    const big = fakeFindings();
    const rows = Array.from({ length: 12 }, (_, i) => ({
      ...(big.rows[0] as (typeof big.rows)[number]),
      name: `Item ${i}`,
      notCalculated: Array.from({ length: 40 }, () => "z".repeat(900)),
    }));
    const r = await call(setup({}, ready({ rows })).tools, { all: true });
    expect(JSON.stringify(r).length).toBeLessThanOrEqual(17000);
    const first = r.rows[0] as { notCalculated: string[]; notCalculatedMore: number };
    expect(first.notCalculated.length).toBeLessThan(10);
    expect(first.notCalculated.length + first.notCalculatedMore).toBe(40);
  });

  it("starts the job when there are no findings and answers its progress with wait false", async () => {
    const { tools, uniques } = setup({}, { kind: "idle" } as never);
    const r = await call(tools, { wait: false });
    expect(r).toMatchObject({ status: "running", phase: "measuring", done: 0, total: 10 });
    expect(uniques.calls).toEqual(["start"]);
  });

  it("starts again when the findings are stale", async () => {
    const { tools, uniques } = setup();
    uniques.stale.value = true;
    uniques.state.value = ready();
    const r = await call(tools, { wait: false });
    expect(r.status).toBe("running");
    expect(uniques.calls).toEqual(["start"]);
  });

  it("waits for the run with the fake clock and answers the findings", async () => {
    const uniques = fakeUniques();
    uniques.hooks.onStart = () => {
      setTimeout(() => {
        uniques.state.value = ready();
      }, 0);
    };
    const slept: number[] = [];
    const tools = createTools(
      fakeDeps({
        uniques: uniques.handle,
        sleep: (ms) => {
          slept.push(ms);
          return new Promise<void>(() => {});
        },
      }),
    );
    const r = await call(tools);
    expect(r.status).toBe("ready");
    expect(slept).toEqual([UNIQUES_WAIT_SECONDS * 1000]);
    expect(UNIQUES_WAIT_SECONDS).toBe(45);
  });

  it("answers the progress when the wait ends before the run", async () => {
    const uniques = fakeUniques();
    const tools = createTools(fakeDeps({ uniques: uniques.handle, sleep: async () => {} }));
    expect((await call(tools)).status).toBe("running");
  });

  it("answers busy, a failure once, and a sentence for a build it cannot work on", async () => {
    const { tools, uniques } = setup();
    uniques.hooks.busy = true;
    expect(await call(tools)).toMatchObject({ status: "busy" });
    uniques.hooks.busy = false;
    uniques.state.value = { kind: "idle" };
    uniques.hooks.onStart = () => {
      uniques.state.value = { kind: "failed", fingerprint: "fp", message: "It failed." };
    };
    expect(await call(tools)).toEqual({ status: "failed", message: "It failed." });
    expect(uniques.state.value.kind).toBe("idle");
    uniques.hooks.onStart = () => {
      uniques.state.value = { kind: "superseded" };
    };
    const changed = await call(tools);
    expect(changed.status).toBe("failed");
    expect(changed.message).toMatch(/changed while/);
    uniques.hooks.refuse = "This build has its own items.";
    const refused = await tools.callTool("get_uniques", {});
    expect(refused).toEqual({ ok: false, error: "This build has its own items." });
  });

  it("refuses without numbers, with the engine off, and while the build is being made", async () => {
    expect(await createTools(fakeDeps({ stats: null })).callTool("get_uniques", {})).toMatchObject({
      ok: false,
    });
    expect(await createTools(fakeDeps({ engineOn: false })).callTool("get_uniques", {})).toMatchObject({
      ok: false,
    });
    const making = createTools(fakeDeps({ buildSettled: async () => false }));
    const a = await making.callTool("get_uniques", {});
    expect(a.ok).toBe(false);
    expect(!a.ok && a.error).toMatch(/still being made/);
  });
});

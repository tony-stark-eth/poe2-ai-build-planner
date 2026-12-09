import { describe, expect, it } from "vitest";
import { bigInput } from "../guide/big-fixture";
import { assembleGuide } from "../guide/guide";
import { guideSummary, SUMMARY_CHARS } from "../guide/summary";
import { guideText } from "../guide/text";
import {
  fakeAssistant,
  fakeCheckSlot,
  fakeCompare,
  fakeDeps,
  fakeFindings,
  fakeGuide,
  fakeItemCheck,
  fakeUniques,
} from "./fakes";
import { createTools, MAX_ANSWER_CHARS } from "./index";
import type { Tool } from "./types";

const INPUTS: Record<string, unknown> = {
  get_build: {},
  search_nodes: { query: "a" },
  evaluate_nodes: { add: [104] },
  optimise: { goal: "damage" },
  get_rules: {},
  get_skill_rules: { skill: "known" },
  get_guide: {},
  rank_skills: { className: "Tester", level: 40, wait: false },
  list_builds: {},
  open_build: { id: "b2" },
  create_build: { className: "Tester", level: 40, skill: "Known Skill" },
  copy_build: { id: "b1" },
  apply_proposal: {},
  update_build: { id: "b1", name: "Renamed" },
  get_uniques: { all: true },
  set_unique: { slot: "Helmet", name: "Item A" },
  best_build: { className: "Tester", wait: false },
  check_item: { text: "x".repeat(10000) },
  compare_guide: { code: "x".repeat(200000) },
};

describe("the size of answers", () => {
  it("keeps every tool's answer under the limit, with the biggest guide the fakes can give", async () => {
    const guide = assembleGuide(bigInput());
    const text = guideText(guide);
    const fake = fakeGuide({ kind: "ready", guide, text, madeFor: "x" });
    // twelve rows, each with the most lines the answer keeps, every line at its longest, and every row listed
    const big = fakeFindings();
    const heavy = Array.from({ length: 12 }, (_, i) => ({
      ...(big.rows[i % 2] as (typeof big.rows)[number]),
      name: `Item ${i}`,
      notCalculated: Array.from({ length: 30 }, () => "x".repeat(500)),
      unmetAttributes: [{ attribute: "str" as const, required: 100, have: 10 }],
    }));
    const uniques = fakeUniques({
      kind: "ready",
      fingerprint: "fp",
      findings: fakeFindings({ rows: heavy }),
    });
    for (let i = 0; i < 10; i++)
      uniques.worn.push({
        slot: "Belt",
        name: `Worn ${i}`,
        base: "B",
        levelRequirement: 1,
        worn: true,
        notCalculated: Array.from({ length: 30 }, () => "y".repeat(500)),
        grantsSkill: null,
      });
    const deps = fakeDeps({
      guide: fake.handle,
      uniques: uniques.handle,
      searchWaitMs: 10,
      checkItem: async () =>
        fakeItemCheck({
          slots: [
            fakeCheckSlot({ notCalculated: Array.from({ length: 40 }, () => "z".repeat(600)) }),
            fakeCheckSlot({
              slot: "Ring 2",
              notCalculated: Array.from({ length: 40 }, () => "z".repeat(600)),
            }),
          ],
        }),
      compareGuide: async () => fakeCompare({ skill: "s".repeat(80) }),
      assistant: fakeAssistant(),
      evaluate: async () => ({ ...fakeDeps().stats() }) as never,
    });
    const tools = createTools(deps);
    expect(tools.listTools().map((t) => t.name)).toEqual(Object.keys(INPUTS));
    const answers: Record<string, unknown> = {
      ...INPUTS,
    };
    const calls: Array<[string, unknown]> = [
      ...Object.entries(answers),
      ["get_guide", { checkpoint: 1 }],
      ["get_guide", { checkpoint: 9 }],
      ["get_guide", { page: 1 }],
    ];
    for (let page = 1; page <= 20; page++) calls.push(["get_guide", { page }]);
    for (const [name, input] of calls) {
      const answer = await tools.callTool(name, input);
      const size = JSON.stringify(answer.ok ? answer.result : answer.error).length;
      expect(size, `${name} ${JSON.stringify(input)}`).toBeLessThanOrEqual(MAX_ANSWER_CHARS);
      // an answer over the limit is an error sentence, which is short: these tools must really answer
      if (name === "get_uniques" || name === "check_item" || name === "compare_guide")
        expect(answer.ok, JSON.stringify(answer)).toBe(true);
    }
    const whole = await tools.callTool("get_guide", {});
    expect(whole.ok).toBe(true);
    expect(whole.ok && JSON.stringify(whole.result).length).toBeLessThan(10000);
  });

  it("answers the summary of a guide too big for one answer, shortened, instead of an error", async () => {
    const guide = assembleGuide(bigInput());
    const many = { ...guide, sections: Array.from({ length: 8 }, () => guide.sections).flat() };
    expect(JSON.stringify(guideSummary(many)).length).toBeGreaterThan(MAX_ANSWER_CHARS);
    const fake = fakeGuide({ kind: "ready", guide: many, text: guideText(many), madeFor: "x" });
    const tools = createTools(fakeDeps({ guide: fake.handle }));
    const answer = await tools.callTool("get_guide", {});
    expect(answer.ok, JSON.stringify(answer).slice(0, 300)).toBe(true);
    const result = answer.ok ? (answer.result as { summary: { shortened?: string[] } }) : null;
    expect(result?.summary.shortened?.length).toBeGreaterThan(0);
    // the summary's own limit leaves room for the answer around it
    expect(SUMMARY_CHARS + 200).toBeLessThanOrEqual(MAX_ANSWER_CHARS);
  });

  it("turns an answer over the limit into an error that names a smaller request", async () => {
    const big: Tool = {
      name: "big",
      description: "x".repeat(100),
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => ({ text: "x".repeat(MAX_ANSWER_CHARS) }),
    };
    const small: Tool = {
      ...big,
      name: "small",
      run: async () => ({ text: "x".repeat(MAX_ANSWER_CHARS - 20) }),
    };
    const tools = createTools(fakeDeps(), () => [big, small]);
    const answer = await tools.callTool("big", {});
    expect(answer.ok).toBe(false);
    expect(!answer.ok && answer.error).toMatch(/limit of 20000/);
    expect(!answer.ok && answer.error).toMatch(/Ask for less/);
    expect(await tools.callTool("small", {})).toMatchObject({ ok: true });
  });

  it("lets a tool without a smaller request name its own limit", async () => {
    const own: Tool = {
      name: "own",
      description: "x".repeat(100),
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      maxAnswerChars: MAX_ANSWER_CHARS + 100,
      run: async () => ({ text: "x".repeat(MAX_ANSWER_CHARS + 50) }),
    };
    const over: Tool = {
      ...own,
      name: "over",
      run: async () => ({ text: "x".repeat(MAX_ANSWER_CHARS + 100) }),
    };
    const tools = createTools(fakeDeps(), () => [own, over]);
    expect(await tools.callTool("own", {})).toMatchObject({ ok: true });
    const answer = await tools.callTool("over", {});
    expect(!answer.ok && answer.error).toMatch(/limit of 20100/);
    expect(tools.listTools()[0]).not.toHaveProperty("maxAnswerChars");
  });
});

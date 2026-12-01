import { describe, expect, it } from "vitest";
import { bigInput } from "../guide/big-fixture";
import { assembleGuide } from "../guide/guide";
import { guideText } from "../guide/text";
import { fakeAssistant, fakeDeps, fakeGuide } from "./fakes";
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
  best_build: { className: "Tester", wait: false },
};

describe("the size of answers", () => {
  it("keeps every tool's answer under the limit, with the biggest guide the fakes can give", async () => {
    const guide = assembleGuide(bigInput());
    const text = guideText(guide);
    const fake = fakeGuide({ kind: "ready", guide, text, madeFor: "x" });
    const deps = fakeDeps({
      guide: fake.handle,
      searchWaitMs: 10,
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
    }
    const whole = await tools.callTool("get_guide", {});
    expect(whole.ok).toBe(true);
    expect(whole.ok && JSON.stringify(whole.result).length).toBeLessThan(10000);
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

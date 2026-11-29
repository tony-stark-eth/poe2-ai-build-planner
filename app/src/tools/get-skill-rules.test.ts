import { describe, expect, it } from "vitest";
import { fakeDeps } from "./fakes";
import { createTools } from "./index";
import { expectValidSchema } from "./schema-expect";

const call = (input: unknown, deps = fakeDeps()) => createTools(deps).callTool("get_skill_rules", input);

describe("get_skill_rules", () => {
  it("has a valid schema that asks for the skill", () => {
    const info = createTools(fakeDeps())
      .listTools()
      .find((t) => t.name === "get_skill_rules");
    expect(info).toBeDefined();
    expectValidSchema(info?.inputSchema ?? {});
    expect(info?.inputSchema.required).toEqual(["skill"]);
  });

  it("answers the rules of a skill with the pin", async () => {
    const answer = await call({ skill: "known" });
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.result).toMatchObject({
      pob: { commit: "0123456789abcdef0123456789abcdef01234567" },
      skillRules: { skill: "known" },
    });
  });

  it("passes the skill to the engine as it is", async () => {
    const asked: string[] = [];
    await call(
      { skill: "Some Name" },
      fakeDeps({
        skillRules: async (skill) => {
          asked.push(skill);
          return { error: "x." };
        },
      }),
    );
    expect(asked).toEqual(["Some Name"]);
  });

  it("says a sentence for an unknown skill", async () => {
    expect(await call({ skill: "nothing" })).toEqual({ ok: false, error: "unknown skill gem: nothing." });
  });

  it("refuses input without a skill, an empty one and other keys", async () => {
    for (const bad of [{}, { skill: "" }, { skill: 3 }, { skill: "known", extra: 1 }]) {
      expect((await call(bad)).ok, JSON.stringify(bad)).toBe(false);
    }
  });
});

import { describe, expect, it } from "vitest";
import { choiceKey } from "./fit-choice";

describe("choiceKey", () => {
  const base = { supports: [{ id: "s1", name: "S1" }], companions: [], gearPlan: [] };

  it("is the same for a fit that answers no quest choices as before the choices existed", () => {
    expect(JSON.parse(choiceKey(base))).not.toHaveProperty("quests");
  });

  it("differs when a quest takes another option, and not when only the reason differs", () => {
    const one = choiceKey({ ...base, questChoices: [{ key: "q", option: "a" }] });
    expect(choiceKey({ ...base, questChoices: [{ key: "q", option: "b" }] })).not.toBe(one);
    expect(choiceKey({ ...base, questChoices: [{ key: "q", option: null }] })).not.toBe(one);
    expect(choiceKey({ ...base, questChoices: [{ key: "q", option: "a" }] })).toBe(one);
    expect(one).not.toBe(choiceKey(base));
  });
});

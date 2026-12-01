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

describe("choiceKey with a trigger skill", () => {
  it("is the same text as before without one, and differs with one", () => {
    const base = { supports: [], companions: [], gear: [] };
    const without = choiceKey(base);
    expect(choiceKey({ ...base, trigger: null })).toBe(without);
    const with1 = choiceKey({ ...base, trigger: { id: "t.a", name: "A" } });
    expect(with1).not.toBe(without);
    expect(choiceKey({ ...base, trigger: { id: "t.b", name: "B" } })).not.toBe(with1);
  });
});

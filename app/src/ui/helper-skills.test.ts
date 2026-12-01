import { describe, expect, it } from "vitest";
import {
  companionDetail,
  gainOf,
  HELPER_SKILLS_NOTE,
  lineText,
  reasonText,
  roleText,
  triggerText,
} from "./helper-skills";

describe("roleText", () => {
  it("names the four roles and capitalises any other", () => {
    expect(["curse", "mark", "buff", "offering"].map(roleText)).toEqual([
      "Curse",
      "Mark",
      "Buff",
      "Offering",
    ]);
    expect(roleText("aura")).toBe("Aura");
    expect(roleText("")).toBe("");
  });
});

describe("reasonText", () => {
  it("says the four reasons in plain words and passes an unknown one on", () => {
    expect(reasonText("limit")).toBe("the curse or mark limit is reached");
    expect(reasonText("spirit")).toBe("not enough Spirit");
    expect(reasonText("gain")).toBe("too small a gain");
    expect(reasonText("count")).toBe("four are chosen");
    expect(reasonText("needs a bow")).toBe("needs a bow");
    expect(reasonText("")).toBe("not chosen");
  });
});

describe("gainOf", () => {
  it("formats a fraction as a percent and says nothing for an unknown gain", () => {
    expect(gainOf(0.18)).toBe("+18.0 %");
    expect(gainOf(0.055)).toBe("+5.5 %");
    expect(gainOf(null)).toBe("");
  });
});

describe("companionDetail", () => {
  it("gives role and gain, and Spirit for a skill that reserves it", () => {
    expect(companionDetail({ role: "curse", gain: 0.18, spirit: 0 })).toBe("Curse · +18.0 %");
    expect(companionDetail({ role: "buff", gain: 0.07, spirit: 60 })).toBe("Buff · +7.0 % · Spirit 60");
  });

  it("gives the role alone when the gain is not kept", () => {
    expect(companionDetail({ role: "mark", gain: null, spirit: 0 })).toBe("Mark");
    expect(companionDetail({ role: "buff", gain: null, spirit: 30 })).toBe("Buff · Spirit 30");
  });
});

describe("lineText", () => {
  it("lists the chosen skills", () => {
    expect(lineText([{ name: "Vulnerability" }], [])).toBe("Helper skills: Vulnerability");
    expect(lineText([{ name: "Vulnerability" }, { name: "Sniper's Mark" }], [])).toBe(
      "Helper skills: Vulnerability and Sniper's Mark",
    );
  });

  it("says none, and names the reason of the best rejected candidate", () => {
    expect(lineText([], [])).toBe("Helper skills: none");
    expect(
      lineText(
        [],
        [
          { name: "Herald", reason: "spirit" },
          { name: "Mark", reason: "limit" },
        ],
      ),
    ).toBe("Helper skills: none · Herald: not enough Spirit");
  });

  it("does not name rejected candidates when skills were chosen", () => {
    expect(lineText([{ name: "A" }], [{ name: "B", reason: "count" }])).toBe("Helper skills: A");
  });
});

describe("the note", () => {
  it("is one sentence", () => {
    expect(HELPER_SKILLS_NOTE).toBe("Picked by calculated damage, within the curse, mark and Spirit limits.");
  });
});

describe("triggerText", () => {
  it("names the skill and says what it is for", () => {
    expect(triggerText({ name: "Fireball" })).toBe(
      "Trigger skill: Fireball · your main skill works only while you use it",
    );
  });

  it("names the Support Gems the engine chose for it, or says it has none yet, and nothing for an engine that says nothing", () => {
    const gems = [
      { id: "s.a", name: "Gem A", tier: 1 },
      { id: "s.b", name: "Gem B", tier: 2 },
    ];
    expect(triggerText({ name: "Fireball", supports: gems })).toBe(
      "Trigger skill: Fireball · your main skill works only while you use it · Support Gems: Gem A, Gem B",
    );
    expect(triggerText({ name: "Fireball", supports: [] })).toBe(
      "Trigger skill: Fireball · your main skill works only while you use it · Support Gems: none yet",
    );
  });
});

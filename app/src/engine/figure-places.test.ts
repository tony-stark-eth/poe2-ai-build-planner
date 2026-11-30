// Every place that shows damage shows the one figure: a build with CombinedDPS above TotalDPS shows the combined value
// and says it includes damage over time; a build without shows TotalDPS and no such words.
import { describe, expect, it } from "vitest";
import { answer, exactAnswers, input, stats } from "../guide/fixtures";
import { assembleGuide, OVER_TIME_SENTENCE } from "../guide/guide";
import { guideSummary } from "../guide/summary";
import { guideText } from "../guide/text";
import { statsOf } from "../optimizer/fake";
import { barNumbers, damageFields, KIND_SENTENCE } from "../tools/common";
import { fakeDeps } from "../tools/fakes";
import { createTools } from "../tools/index";
import { changedRows } from "../ui/stat-pairs";
import { OVER_TIME_WORDS } from "./figure";

const withDamage = (total: number, combined: number) =>
  exactAnswers().map((a) => answer({ ...a, stats: stats({ TotalDPS: total, CombinedDPS: combined }) }));

describe("the guide", () => {
  it("shows the combined value in the numbers and says once that it includes damage over time", () => {
    const text = guideText(assembleGuide(input({ answers: withDamage(1000, 5000) })));
    expect(text).toContain("- DPS: 5,000");
    expect(text).not.toContain("- DPS: 1,000");
    expect(text.split(OVER_TIME_SENTENCE)).toHaveLength(2);
  });

  it("shows TotalDPS and no words for a build without damage over time", () => {
    const text = guideText(assembleGuide(input({ answers: withDamage(1000, 0) })));
    expect(text).toContain("- DPS: 1,000");
    expect(text).not.toContain("damage over time");
  });

  it("compares the steps by the figure, so a drop of the combined value is named", () => {
    const answers = withDamage(1000, 5000);
    answers[2] = answer({ ...answers[2], stats: stats({ TotalDPS: 1000, CombinedDPS: 4000 }) });
    const sections = assembleGuide(input({ answers })).sections;
    expect(sections[2]?.notes.join(" ")).toContain(
      "The damage is lower than at the step before (5,000 to 4,000)",
    );
  });

  it("gives the summary one name for the figure and keeps the raw numbers", () => {
    const summary = guideSummary(assembleGuide(input({ answers: withDamage(1000, 5000) })));
    const first = (summary.checkpoints as Array<{ numbers: Record<string, number> }>)[0];
    expect(first?.numbers).toMatchObject({ damage: 5000, TotalDPS: 1000, CombinedDPS: 5000 });
    const plain = guideSummary(assembleGuide(input({ answers: withDamage(1000, 0) })));
    const plainFirst = (plain.checkpoints as Array<{ numbers: Record<string, number> }>)[0];
    expect(plainFirst?.numbers).toMatchObject({ damage: 1000, TotalDPS: 1000 });
  });
});

describe("the stats bar and the changes", () => {
  it("shows the larger figure in the DPS row of a change", () => {
    const rows = changedRows(
      statsOf({ TotalDPS: 100, CombinedDPS: 1000 }),
      statsOf({ TotalDPS: 100, CombinedDPS: 1100 }),
    );
    expect(rows[0]).toMatchObject({ key: "TotalDPS", before: "1,000", after: "1,100", change: "+10.0 %" });
  });

  it("shows TotalDPS when there is no CombinedDPS", () => {
    const rows = changedRows(statsOf({ TotalDPS: 1000 }), statsOf({ TotalDPS: 1100 }));
    expect(rows[0]).toMatchObject({ before: "1,000", after: "1,100" });
  });
});

describe("the tools", () => {
  it("name the figure `damage`, keep the raw numbers and say when it includes damage over time", () => {
    const over = statsOf({ TotalDPS: 100, CombinedDPS: 900 });
    expect(barNumbers(over)).toMatchObject({ damage: 900, TotalDPS: 100, CombinedDPS: 900 });
    expect(damageFields(over)).toMatchObject({ damageIncludesOverTime: true });
    const plain = statsOf({ TotalDPS: 100, CombinedDPS: 0 });
    expect(barNumbers(plain)).toMatchObject({ damage: 100, TotalDPS: 100, CombinedDPS: 0 });
    expect(damageFields(plain)).toMatchObject({ damageIncludesOverTime: false });
  });

  it("answer get_build with the figure, and the descriptions say what damage means", async () => {
    const tools = createTools(fakeDeps({ stats: statsOf({ TotalDPS: 100, CombinedDPS: 900 }) }));
    const answered = await tools.callTool("get_build", {});
    expect(answered.ok && answered.result).toMatchObject({
      numbers: { damage: 900, TotalDPS: 100, CombinedDPS: 900 },
      damageIncludesOverTime: true,
    });
    expect(KIND_SENTENCE).toContain("numbers.damage");
    expect(OVER_TIME_WORDS).toBe("with damage over time");
  });
});

import { describe, expect, it } from "vitest";
import { bigInput } from "./big-fixture";
import { gearCheck, gearFacts, gearPlan, input } from "./fixtures";
import { assembleGuide, type Guide } from "./guide";
import {
  checkpointData,
  guidePages,
  guideSummary,
  PAGE_CHARS,
  SHORTENED,
  SUMMARY_CHARS,
  summaryWithin,
} from "./summary";
import { guideText } from "./text";

describe("guideSummary", () => {
  it("is short for a guide of nine checkpoints and keeps what a player needs", () => {
    const guide = assembleGuide(bigInput());
    const summary = guideSummary(guide);
    const size = JSON.stringify(summary).length;
    expect(size).toBeLessThan(10000);
    const cps = summary.checkpoints as Array<Record<string, unknown>>;
    expect(cps).toHaveLength(9);
    expect(cps[0]?.supportGems).toHaveLength(6);
    expect(cps[1]?.supportGems).toBeUndefined();
    expect(cps[0]).toMatchObject({
      checkpoint: 1,
      level: 10,
      label: "End of Act 1",
      points: { passive: 14 },
      damageKind: "hit",
    });
    expect(cps[0]?.nodes).toContain("Notable passive number 0");
    expect(cps[0]?.nodes).not.toContain("Small passive 1");
    expect(cps[0]?.smallPassives).toBe(9);
    expect(summary.damageKind).toBe("hit");
    expect(summary.minionLimit).toBeUndefined();
    expect(summary.assumptions).toEqual(guide.assumptions);
  });

  it("names the support gems that are new and gone, only where they changed", () => {
    const summary = guideSummary(assembleGuide(input()));
    const cps = summary.checkpoints as Array<Record<string, unknown>>;
    expect(cps[1]?.supportGemsNew).toEqual(["Support B"]);
    expect(cps[2]?.supportGemsGone).toBeDefined();
    expect(cps[0]?.supportGemsGone).toBeUndefined();
  });

  it("names the small ascendancy nodes of a step, also when the step takes no bigger one", () => {
    const summary = guideSummary(assembleGuide(input()));
    const cps = summary.checkpoints as Array<Record<string, unknown>>;
    // the third step takes one small ascendancy node only: it was an empty list before
    expect(cps[2]).toMatchObject({
      points: { ascendancy: 3 },
      ascendancyNodes: [],
      smallAscendancy: ["Node 103"],
    });
    expect(cps[1]).toMatchObject({ ascendancyNodes: ["Node 101"], smallAscendancy: ["Node 102"] });
    expect(cps[0]?.smallAscendancy).toBeUndefined();
  });

  it("says per minion with the limit for a minion skill", () => {
    const summary = guideSummary(assembleGuide(bigInput({ kind: "per minion", limit: 7 })));
    expect(summary).toMatchObject({ damageKind: "per minion", minionLimit: 7 });
    expect((summary.checkpoints as Array<{ damageKind: string }>)[3]?.damageKind).toBe("per minion");
  });

  it("answers an order-only guide (no numbers) without numbers", () => {
    const summary = guideSummary(assembleGuide(input({ answers: null })));
    expect((summary.checkpoints as Array<Record<string, unknown>>)[0]?.numbers).toBeUndefined();
    expect(summary.damageKind).toBeNull();
  });
});

describe("checkpointData", () => {
  it("gives one checkpoint in full and null outside the range", () => {
    const guide = assembleGuide(bigInput());
    const data = checkpointData(guide, 2) as {
      checkpoint: number;
      of: number;
      passiveNodes: unknown[];
      answer: { gear: unknown[] };
    };
    expect(data).toMatchObject({ checkpoint: 2, of: 9 });
    expect(data.passiveNodes).toHaveLength(14);
    expect(data.answer.gear).toHaveLength(10);
    expect(JSON.stringify(data).length).toBeLessThan(20000);
    expect(checkpointData(guide, 10)).toBeNull();
  });
});

describe("guidePages", () => {
  it("is one page for a short text and pages of at most 12,000 characters cut before a heading", () => {
    const guide = assembleGuide(bigInput());
    const text = guideText(guide).repeat(3);
    const pages = guidePages(text);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.join("")).toBe(text);
    for (const page of pages) expect(page.length).toBeLessThanOrEqual(PAGE_CHARS);
    for (const page of pages.slice(1)) expect(page.startsWith("## ")).toBe(true);
    expect(guidePages("# Short\n")).toEqual(["# Short\n"]);
  });

  it("cuts a part that is longer than a page at lines, and a line that is longer at the limit", () => {
    const body = `## Long\n${"line of text\n".repeat(2000)}`;
    const pages = guidePages(body);
    expect(pages.join("")).toBe(body);
    for (const page of pages) expect(page.length).toBeLessThanOrEqual(PAGE_CHARS);
    const flat = `## Flat\n${"x".repeat(PAGE_CHARS * 2 + 5)}`;
    const flatPages = guidePages(flat);
    expect(flatPages.join("")).toBe(flat);
    for (const page of flatPages) expect(page.length).toBeLessThanOrEqual(PAGE_CHARS);
  });
});

describe("guideSummary and the note about the data", () => {
  it("names the note first when the guide has one and leaves it out otherwise", () => {
    const base = bigInput();
    const noted = guideSummary(
      assembleGuide({ ...base, pack: { ...base.pack, dataNote: "Invented note." } }),
    );
    expect(noted.dataNote).toBe("Invented note.");
    expect(Object.keys(noted)[0]).toBe("dataNote");
    expect(Object.keys(guideSummary(assembleGuide(base)))).not.toContain("dataNote");
  });
});

describe("guideSummary with a stand-in skill", () => {
  it("answers the skills while leveling and names the stand-in per step", () => {
    const guide = assembleGuide(input({ standIn: [{ from: 1, to: 11, id: "stand.in", name: "Stand In" }] }));
    const summary = guideSummary(guide);
    expect(summary.skillsWhileLeveling).toEqual([
      { from: 1, to: 11, skill: "Stand In" },
      { from: 12, to: 20, skill: "Skill Z" },
    ]);
    const cps = summary.checkpoints as Array<Record<string, unknown>>;
    expect(cps[0]?.standInSkill).toBe("Stand In");
    expect(cps[1]).toMatchObject({ mainSkillFromHere: true });
    expect(cps[2]?.standInSkill).toBeUndefined();
    expect(guideSummary(assembleGuide(input())).skillsWhileLeveling).toBeUndefined();
  });

  it("names the Support Gems of a span, and nothing when the guide has none", () => {
    const guide = assembleGuide(
      input({
        standIn: [{ from: 1, to: 4, id: "stand.in", name: "Stand In" }],
        standInSupports: { 0: [{ name: "Gem A", tier: 1 }] },
      }),
    );
    expect(guideSummary(guide).skillsWhileLeveling).toEqual([
      { from: 1, to: 4, skill: "Stand In", supportGems: ["Gem A"] },
      { from: 5, to: 20, skill: "Skill Z" },
    ]);
  });
});

/** The big guide with `copies` times its checkpoints and twelve gear slots of long invented mods. */
function biggerGuide(copies: number): Guide {
  const guide = assembleGuide(bigInput());
  const piece = gearPlan()[0] as NonNullable<Guide["gear"]>["pieces"][number];
  return {
    ...guide,
    sections: Array.from({ length: copies }, () => guide.sections).flat(),
    gear: {
      tier: "typical",
      pieces: Array.from({ length: 12 }, (_, i) => ({
        ...piece,
        slot: `Invented Slot ${i}`,
        mods: Array.from({ length: 6 }, (_, k) => ({
          ...(piece.mods[1] as (typeof piece.mods)[number]),
          id: `m${i}.${k}`,
          text: `Invented stat number ${k} of slot ${i} with a long line of words ${"w".repeat(60)}`,
        })),
      })),
      check: gearCheck(),
      facts: gearFacts(),
    },
  };
}

describe("summaryWithin", () => {
  it("gives a summary that fits as it is", () => {
    const summary = guideSummary(assembleGuide(bigInput()));
    expect(summaryWithin(summary)).toBe(summary);
  });

  it("leaves the gear per slot out first, then shortens the checkpoints, and says where the parts are", () => {
    const guide = biggerGuide(3);
    const full = guideSummary(guide, 35);
    expect(JSON.stringify(full).length).toBeGreaterThan(20000);
    const short = summaryWithin(full);
    expect(JSON.stringify(short).length).toBeLessThanOrEqual(SUMMARY_CHARS);
    expect(short.shortened).toEqual(expect.arrayContaining([SHORTENED.gear]));
    expect((short.gear as Record<string, unknown>).slots).toBeUndefined();
    expect((short.gear as Record<string, unknown>).priorities).toEqual(
      full.gear && (full.gear as Record<string, unknown>).priorities,
    );
    // every checkpoint is still there, the build and the step the player is in too
    expect((short.checkpoints as unknown[]).length).toBe(27);
    expect(short.build).toEqual(full.build);
    expect(short.youAreHere).toEqual(full.youAreHere);
  });

  it("goes down to the level of each checkpoint for a guide far too big, and stays within the limit", () => {
    const full = guideSummary(biggerGuide(20));
    const short = summaryWithin(full);
    expect(JSON.stringify(short).length).toBeLessThanOrEqual(SUMMARY_CHARS);
    expect(short.shortened).toEqual([
      SHORTENED.gear,
      SHORTENED.checkpoints,
      SHORTENED.rest,
      SHORTENED.minimal,
    ]);
    expect((short.checkpoints as Array<Record<string, unknown>>)[0]).toEqual({
      checkpoint: 1,
      level: 10,
      label: "End of Act 1",
    });
  });
});

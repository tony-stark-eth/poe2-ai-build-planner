import { describe, expect, it } from "vitest";
import type { CheckpointInfo, CheckpointRequest } from "../engine/protocol";
import { guideBlocks } from "./blocks";
import { answer, exactAnswers, input } from "./fixtures";
import { assembleGuide, GUIDE_FORMAT, guideRequests, inputIdOf, inputRequestOf } from "./guide";
import { MINION_SENTENCE, PLAY_ORDER, playRank, ROTATION_SENTENCE, roleSentence } from "./roles";
import { guideText } from "./text";

// invented skills; no real names
const alpha = { id: "h.alpha", name: "Alpha", role: "buff", gemLevel: 3, spirit: 100, gain: 0.1 };
const beta = { id: "h.beta", name: "Beta", role: "curse", gemLevel: 3, spirit: 0, gain: 0.1 };
const gamma = { id: "h.gamma", name: "Gamma", role: "offering", gemLevel: 3, spirit: 0, gain: 0.1 };
const delta = { id: "h.delta", name: "Delta", role: "mark", gemLevel: 3, spirit: 0, gain: 0.1 };

const withHelpers = (lists: Array<(typeof alpha)[]>): CheckpointInfo[] =>
  exactAnswers().map((a, i) => ({ ...a, companions: lists[i] ?? [] }));

const helperInput = (lists: Array<(typeof alpha)[]>, exclude: string[] = ["h.z", "h.y"]) => {
  const base = input();
  return input({
    build: { ...base.build, companions: { exclude } },
    answers: withHelpers(lists),
    skillTexts: {
      "h.alpha": { role: "buff", description: "Invented text A." },
      "h.beta": { role: "curse", description: "Invented text B." },
      "h.gamma": { role: "offering", description: null },
      "h.delta": { role: "mark", description: "Invented text D." },
      "skill.z": { role: "damage", description: "Invented main text." },
    },
  });
};

describe("role sentences", () => {
  it("has one fixed sentence per role in the playing order and a fallback", () => {
    expect(PLAY_ORDER).toEqual(["buff", "curse", "mark", "offering", "main"]);
    for (const role of PLAY_ORDER) expect(roleSentence(role)).toMatch(/\.$/);
    expect(roleSentence("buff")).toBe("Switch it on once; it stays on and reserves Spirit.");
    expect(roleSentence("something else")).toBe("Use it when it helps.");
    expect(playRank("buff")).toBeLessThan(playRank("curse"));
    expect(playRank("offering")).toBeLessThan(playRank("main"));
    expect(playRank("unknown")).toBeGreaterThan(playRank("main"));
  });
});

describe("guide data with helper skills", () => {
  it("has format 37", () => {
    expect(GUIDE_FORMAT).toBe(37);
    expect(assembleGuide(input()).header.format).toBe(37);
  });

  it("names helpers per checkpoint with new and gone against the previous one", () => {
    const g = assembleGuide(helperInput([[alpha], [alpha, beta], [beta, gamma]]));
    const a = g.sections.map((s) => s.answer);
    expect(a[0]?.helpers?.map((h) => h.id)).toEqual(["h.alpha"]);
    expect(a[0]?.helpers?.[0]).toEqual({
      id: "h.alpha",
      name: "Alpha",
      role: "buff",
      gemLevel: 3,
      spirit: 100,
    });
    expect(a[1]?.helpersNew.map((h) => h.id)).toEqual(["h.beta"]);
    expect(a[1]?.helpersGone).toEqual([]);
    expect(a[2]?.helpersNew.map((h) => h.id)).toEqual(["h.gamma"]);
    expect(a[2]?.helpersGone.map((h) => h.id)).toEqual(["h.alpha"]);
    expect(g.header.helpers).toBe(true);
    expect(g.header.excludedHelpers).toEqual(["h.y", "h.z"]);
  });

  it("orders How to play by role, then the engine's order, the main skill last", () => {
    const g = assembleGuide(helperInput([[], [], [gamma, delta, beta, alpha]]));
    expect(g.howToPlay?.map((s) => s.role)).toEqual(["buff", "curse", "mark", "offering", "main"]);
    expect(g.howToPlay?.[0]).toMatchObject({ name: "Alpha", spirit: 100, description: "Invented text A." });
    expect(g.howToPlay?.[3]?.description).toBeNull();
    expect(g.howToPlay?.at(-1)).toMatchObject({ id: "skill.z", sentence: "Your main damage skill." });
  });

  it("adds the minion assumption only for a minion main skill", () => {
    const plain = assembleGuide(helperInput([[], [], [alpha]]));
    expect(plain.assumptions).not.toContain(MINION_SENTENCE);
    const h = helperInput([[], [], [alpha]]);
    const minion = assembleGuide({
      ...h,
      skillTexts: { ...h.skillTexts, "skill.z": { role: "minion", description: null } },
    });
    expect(minion.assumptions).toContain(MINION_SENTENCE);
  });

  it("has no helper data without helper skills", () => {
    const g = assembleGuide(input());
    expect(g.howToPlay).toBeNull();
    expect(g.header.helpers).toBe(false);
    for (const s of g.sections) expect(s.answer?.helpers).toBeNull();
  });
});

describe("guide text with helper skills", () => {
  const text = guideText(
    assembleGuide(
      helperInput([
        [alpha, beta],
        [alpha, beta],
        [beta, gamma],
      ]),
    ),
  );

  it("tells the helper skills of each checkpoint", () => {
    // each helper skill is a group of its own; an unchanged list is written out again, so that every step can be read on its own
    expect(text).toContain("- Alpha (helper skill: buff, Spirit 100)\n- Beta (helper skill: curse)");
    expect(text).not.toContain("as before");
    expect(text.split("- Alpha (helper skill: buff, Spirit 100)").length - 1).toBe(2);
    expect(text).toContain("- Beta (helper skill: curse)\n- Gamma (helper skill: offering), new");
    expect(text).not.toContain("No longer");
    expect(text).toContain("Alpha is left out here.");
  });

  it("says why the engine left a helper skill out, in one sentence", () => {
    const base = helperInput([[alpha], [alpha], [beta]]);
    const answers = (base.answers as CheckpointInfo[]).map((a, i) =>
      i === 2 ? { ...a, companionsRefused: [{ id: "h.alpha", name: "Alpha", reason: "spirit" }] } : a,
    );
    const why = guideText(assembleGuide({ ...base, answers }));
    expect(why).toContain("Alpha is left out here: there is not enough Spirit for it.");
    expect(why).not.toContain("No longer");
  });

  it("says none yet when there are none", () => {
    expect(guideText(assembleGuide(helperInput([[], [], []])))).toContain("Helper skills: none yet");
  });

  it("ends with How to play before the technical details", () => {
    const at = text.indexOf("## How to play");
    expect(at).toBeGreaterThan(text.indexOf("## Level 20"));
    expect(at).toBeLessThan(text.indexOf("## About this guide"));
    expect(text).toContain(ROTATION_SENTENCE);
    expect(text).toContain(
      "1. Beta (curse): Cast it on the enemies before you attack. Path of Building says: Invented text B.",
    );
    expect(text).toContain("2. Gamma (offering): Use it when your minions are out.\n");
    expect(text).toContain("Helper skills: on");
  });

  it("is the same twice", () => {
    const again = guideText(
      assembleGuide(
        helperInput([
          [alpha, beta],
          [alpha, beta],
          [beta, gamma],
        ]),
      ),
    );
    expect(again).toBe(text);
  });

  it("gives a guide without helper skills the text it had, apart from the format and the input id", () => {
    const plain = guideText(assembleGuide(input()));
    expect(plain).not.toMatch(/Helper skills|How to play|Left-out/);
    expect(plain).toContain(`Format: ${GUIDE_FORMAT}`);
    expect(guideBlocks(assembleGuide(input())).some((b) => b.text.includes("Path of Building says"))).toBe(
      false,
    );
  });
});

describe("requests and input id", () => {
  const rules = { rules: { resistancePenalty: undefined } };
  const requestsOf = (companions: { exclude: string[]; use?: string[] } | null | undefined) => {
    const i = input();
    return guideRequests({ ...i, build: { ...i.build, companions }, pack: rules });
  };

  it("asks every checkpoint with the left-out list, ascending, only when the build has helper skills", () => {
    for (const r of requestsOf({ exclude: ["h.z", "h.y"] }))
      expect(r.companions).toEqual({ exclude: ["h.y", "h.z"] });
    for (const r of requestsOf(null)) expect("companions" in r).toBe(false);
    for (const r of requestsOf(undefined)) expect("companions" in r).toBe(false);
  });

  it("asks the last checkpoint with the list the session holds", () => {
    const held = ["h.b", "h.a"];
    const last = requestsOf({ exclude: held }).at(-1) as CheckpointRequest;
    expect(last.companions).toEqual({ exclude: [...held].sort() });
  });

  it("passes the finished build's helper skills in their order to every checkpoint", () => {
    const use = ["h.b", "h.a"];
    for (const r of requestsOf({ exclude: ["h.z"], use }))
      expect(r.companions).toEqual({ exclude: ["h.z"], use });
  });

  it("changes the input id with on and off and with the list, not with its order", async () => {
    const base = input();
    const idOf = (companions: { exclude: string[]; use?: string[] } | null) =>
      inputIdOf(inputRequestOf({ ...base, build: { ...base.build, companions } }));
    const off = await idOf(null);
    const on = await idOf({ exclude: [] });
    const some = await idOf({ exclude: ["a", "b"] });
    expect(new Set([off, on, some]).size).toBe(3);
    expect(await idOf({ exclude: ["b", "a"] })).toBe(some);
    expect(await idOf({ exclude: ["a", "b"], use: ["c"] })).not.toBe(some);
    expect(await idOf({ exclude: ["a", "b"], use: ["c", "d"] })).not.toBe(
      await idOf({ exclude: ["a", "b"], use: ["d", "c"] }),
    );
  });

  it("uses an answer without companions as none", () => {
    const h = input({ ...helperInput([[alpha]]), answers: [answer(), answer(), answer()] });
    const g = assembleGuide(h);
    expect(g.sections[0]?.answer?.helpers).toEqual([]);
  });
});

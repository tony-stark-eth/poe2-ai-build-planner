// The level a skill can first be used at: listSkills' minLevel is the character level the gem level the skill starts at needs
// (a skill gem with a Tier above 1 starts at that gem level), skillRules says the same, and a build below that level says so.
// Shapes only: no skill name and no value of the game is written down here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const clone = process.env.POB2_CLONE;

describe("the first level of a skill", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let skills;
  const call = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));
  const rulesOf = (skill) => JSON.parse(call("skillRules", { skill: skill.id }));

  before(async () => {
    const manifest = JSON.parse(
      readFileSync(join(here, "..", "..", "src", "engine", "pob-manifest.json"), "utf8"),
    );
    ({ pob } = await pobEngine({ clone, manifest }));
    skills = JSON.parse(pob.engine.call("listSkills"));
  });

  it("is the requirement of the gem level the skill starts at, for every skill", () => {
    let later = 0;
    for (const skill of skills) {
      const r = rulesOf(skill);
      const start = r.levels.find((l) => l.gemLevel === r.firstGemLevel);
      assert.ok(start, `${skill.id}: the levels hold the gem level it starts at`);
      assert.equal(skill.minLevel, start.characterLevel, skill.id);
      assert.equal(r.usableFrom, skill.minLevel, skill.id);
      assert.ok(r.firstGemLevel >= r.levels[0].gemLevel, skill.id);
      if (r.firstGemLevel > r.levels[0].gemLevel) later++;
    }
    assert.ok(later > 0, "some skills start above their lowest gem level");
    assert.ok(
      skills.some((s) => s.minLevel > 1),
      "and some can first be used above level 1",
    );
  });

  it("a build below that level says the skill cannot be used yet and never has a lower gem level; at the level it can", () => {
    const skill = [...skills]
      .filter((s) => s.gemType === "Spell" && s.minLevel > 2 && s.minLevel <= 60)
      .sort((a, b) => b.minLevel - a.minLevel || (a.id < b.id ? -1 : 1))[0];
    assert.ok(skill, "a spell with a first level above 2");
    const start = rulesOf(skill).firstGemLevel;
    const cls = JSON.parse(pob.engine.call("rules")).classes.entries[0];
    const make = (level) =>
      JSON.parse(
        call("createBuild", { className: cls.name, level, skill: skill.id, gear: "typical", supports: 0 }),
      );
    const below = make(skill.minLevel - 1);
    assert.ok(
      typeof below.skillDisabled === "string" && below.skillDisabled.includes(String(skill.minLevel)),
      below.skillDisabled,
    );
    const gemLevelOf = (build) => build.skillGroups.find((g) => g.index === build.mainSkillGroup).gemLevel;
    assert.ok(gemLevelOf(below) >= start, "never a gem level below the one the skill starts at");
    const at = make(skill.minLevel);
    assert.notEqual(typeof at.skillDisabled, "string", "usable at its first level");
    assert.ok(gemLevelOf(at) >= start);
  });
});

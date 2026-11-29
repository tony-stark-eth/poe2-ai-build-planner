// `skillUse` of a build answer: what the main skill needs and how it reaches enemies, read from PoB2's skill data (report.lua
// `skillUse`). Skills are chosen by name from PoB2's own table; no text of the game is stored here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

describe("the use of the main skill", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let skills;
  const call = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));
  const make = (name) => {
    const skill = skills.find((s) => s.name === name);
    assert.ok(skill, `PoB2 has a skill called ${name}`);
    return JSON.parse(call("createBuild", { className: "Witch", level: 40, skill: skill.id, supports: 0 }));
  };

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    skills = JSON.parse(call("listSkills"));
  });

  it("says a corpse and an area for Detonate Dead", () => {
    const use = make("Detonate Dead").skillUse;
    assert.ok(use.needs.includes("corpse"), JSON.stringify(use.needs));
    assert.ok(use.reach.includes("area"), JSON.stringify(use.reach));
    assert.ok(use.castTime > 0);
  });

  it("says projectile for Essence Drain", () => {
    const use = make("Essence Drain").skillUse;
    assert.ok(use.reach.includes("projectile"), JSON.stringify(use.reach));
    assert.ok(use.castTime > 0);
  });

  it("describes Hexblast with a curse", () => {
    const use = make("Hexblast").skillUse;
    assert.match(use.description ?? "", /curse/i);
    assert.ok(use.castTime > 0);
  });

  it("keeps the lists sorted and the stats and the build info in step", () => {
    const b = make("Detonate Dead");
    assert.deepEqual(b.skillUse.needs, [...b.skillUse.needs].sort());
    assert.deepEqual(b.skillUse.reach, [...b.skillUse.reach].sort());
    assert.deepEqual(b.stats.SkillUse, b.skillUse);
    const loaded = JSON.parse(pob.engine.call("loadBuild", pob.engine.call("exportBuild")));
    assert.deepEqual(loaded.skillUse.needs, b.skillUse.needs);
  });

  it("answers a minion skill without error", () => {
    // the first skills of PoB2's list whose main group the engine calls a minion skill
    let seen = 0;
    for (const skill of skills.filter((x) => x.minLevel <= 30)) {
      const b = JSON.parse(
        call("createBuild", { className: "Witch", level: 40, skill: skill.id, supports: 0 }),
      );
      if (b.skillGroups.find((g) => g.index === b.mainSkillGroup)?.role !== "minion") continue;
      seen++;
      assert.ok(b.skillUse !== null, skill.name);
      assert.ok(Array.isArray(b.skillUse.needs), skill.name);
      assert.ok(b.skillUse.castTime === null || b.skillUse.castTime > 0, skill.name);
      if (seen === 3) break;
    }
    assert.ok(seen > 0, "PoB2 has a minion skill");
  });
});

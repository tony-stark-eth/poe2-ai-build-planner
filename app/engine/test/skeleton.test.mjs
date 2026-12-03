// `createBuild` with `skeleton: true` against the full mode: for a caller that fits right after, the fitted build must be the same
// byte for byte (the exported XML, `gearPlan`, `supports`, `companions` of the checkpoint's answer). Skills come from the engine's
// own list by their tags and weapon types; nothing of the game's data is written down here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

const HELPERS = `
function pathFromStart(length)
  local start
  for id, node in pairs(build.spec.allocNodes) do if node.type == "ClassStart" then start = node end end
  local path, seen, cur = {}, { [start.id] = true }, start
  while #path < length do
    local next
    for _, l in ipairs(cur.linked) do
      if not seen[l.id] and not l.alloc and not l.ascendancyName and (l.type == "Normal" or l.type == "Notable") and not l.isAttribute
        and (not next or l.id < next.id) then next = l end
    end
    if not next then break end
    seen[next.id] = true
    path[#path + 1] = next.id
    cur = next
  end
  return table.concat(path, ",")
end
`;

const KINDS = {
  spell: (s) =>
    s.gemType === "Spell" &&
    s.weaponTypes.length === 0 &&
    !s.tags.includes("minion") &&
    !s.tags.includes("curse"),
  minion: (s) => s.tags.includes("minion"),
  bow: (s) => s.weaponTypes.includes("Bow") && !s.weaponTypes.includes("Crossbow"),
  melee: (s) => s.gemType === "Attack" && s.tags.includes("melee") && !s.weaponTypes.includes("Bow"),
  curse: (s) => s.tags.includes("curse"),
};

describe("createBuild skeleton", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let cls;
  let skills;
  const call = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
    cls = JSON.parse(call("rules")).classes.entries[0];
    skills = JSON.parse(call("listSkills"));
  });

  // the fitted build after `first` (a createBuild request), as the page's fit asks for it
  const fitted = (first, level) => {
    call("createBuild", first);
    const tree = {
      className: cls.name,
      level,
      nodes: pob.engine.run("return pathFromStart(15)", "=path").split(",").filter(Boolean).map(Number),
      attributeChoices: {},
    };
    const answer = JSON.parse(
      call("checkpoint", {
        level,
        tree,
        tier: "typical",
        exclude: [],
        companions: { exclude: [] },
        resistancePenalty: undefined,
      }),
    );
    return {
      xml: pob.engine.call("exportBuild"),
      parts: JSON.stringify({
        gearPlan: answer.gearPlan,
        supports: answer.supports,
        companions: answer.companions,
        gearCheck: answer.gearCheck,
        maxHit: answer.maxHit,
      }),
    };
  };

  for (const [kind, matches] of Object.entries(KINDS)) {
    for (const level of [60, 100]) {
      it(`${kind} at level ${level}: the fit after a skeleton equals the fit after the full build`, () => {
        const skill = skills.find((s) => matches(s) && s.minLevel <= level);
        assert.ok(skill, `a ${kind} skill that can be used at level ${level}`);
        const request = { className: cls.name, level, skill: skill.id, gear: "typical", companions: true };
        const full = fitted(request, level);
        const skeleton = fitted({ ...request, skeleton: true }, level);
        assert.equal(skeleton.parts, full.parts, `${skill.id}: gearPlan, supports, companions`);
        assert.equal(skeleton.xml, full.xml, `${skill.id}: build XML`);
      });
    }
  }

  it("says the same about a skill that is disabled without a weapon, and has no gear of the other pieces", () => {
    for (const kind of ["bow", "melee", "spell"]) {
      const skill = skills.find((s) => KINDS[kind](s) && s.minLevel <= 60);
      const request = { className: cls.name, level: 60, skill: skill.id, gear: "typical", companions: true };
      const full = JSON.parse(call("createBuild", request));
      const skeleton = JSON.parse(call("createBuild", { ...request, skeleton: true }));
      assert.equal(skeleton.skillDisabled, full.skillDisabled, kind);
      assert.deepEqual(skeleton.supports, []);
      assert.deepEqual(skeleton.companions, []);
      assert.ok(
        skeleton.gear.every((g) => g.slot.startsWith("Weapon")),
        "weapons only",
      );
    }
    const level = skills.find((s) => s.minLevel > 1 && s.minLevel < 60);
    if (level) {
      const request = { className: cls.name, level: level.minLevel - 1, skill: level.id, gear: "typical" };
      assert.equal(
        JSON.parse(call("createBuild", { ...request, skeleton: true })).skillDisabled,
        JSON.parse(call("createBuild", request)).skillDisabled,
      );
    }
  });

  it("refuses a skeleton without gear", () => {
    const skill = skills.find((s) => s.minLevel <= 10);
    assert.throws(
      () =>
        call("createBuild", { className: cls.name, level: 10, skill: skill.id, gear: false, skeleton: true }),
      /needs gear/,
    );
  });
});

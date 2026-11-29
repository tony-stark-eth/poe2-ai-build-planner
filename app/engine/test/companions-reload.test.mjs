// A build made with helper skills, saved as XML and loaded again: the helper groups must still be found (no duplicates after
// setCompanions, setSupports, setGearTier and checkpoint) and named by role. No assertion names a skill.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

describe("helper skills after a reload", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let skillId;
  const call = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));
  const helpers = (b) => b.skillGroups.filter((g) => g.companion);
  const make = () =>
    JSON.parse(
      call("createBuild", { className: "Witch", level: 100, skill: skillId, supports: 0, companions: true }),
    );
  const reload = () => {
    const xml = pob.engine.call("exportBuild");
    pob.engine.call("loadBuild", xml);
    return JSON.parse(pob.engine.call("loadBuild", xml));
  };

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    skillId = JSON.parse(call("listSkills")).find((s) => s.name === "Arc")?.id;
  });

  it("names the helper groups by role after the reload", () => {
    const made = make();
    assert.ok(made.companions.length >= 2);
    const loaded = reload();
    assert.deepEqual(
      helpers(loaded).map((g) => g.companion),
      helpers(made).map((g) => g.companion),
    );
    assert.equal(helpers(loaded).length, made.companions.length);
  });

  it("setCompanions finds the old groups: same ids, no duplicates", () => {
    const made = make();
    const loaded = reload();
    const again = JSON.parse(call("setCompanions", { exclude: [] }));
    assert.deepEqual(
      again.companions.map((c) => c.id),
      made.companions.map((c) => c.id),
    );
    assert.equal(helpers(again).length, made.companions.length);
    assert.equal(again.skillGroups.length, loaded.skillGroups.length);
    const left = made.companions[0].id;
    const without = JSON.parse(call("setCompanions", { exclude: [left] }));
    assert.ok(!without.companions.some((c) => c.id === left));
    assert.equal(helpers(without).length, without.companions.length);
  });

  it("setSupports, setGearTier and checkpoint keep exactly the helper groups", () => {
    const made = make();
    reload();
    const ids = (b) => b.skillGroups.filter((g) => g.companion).map((g) => g.label);
    const before_ = ids(made);
    assert.deepEqual(ids(JSON.parse(call("setGearTier", { tier: "strong" }))), before_);
    assert.deepEqual(ids(JSON.parse(call("setSupports", { exclude: [] }))), before_);
    const tree = {
      className: "Witch",
      ascendancyName: "",
      level: 100,
      nodes: [],
      weaponSetNodes: {},
      attributeChoices: {},
    };
    const asked = (companions) =>
      JSON.parse(call("checkpoint", { level: 100, tree, tier: "typical", exclude: [], companions }));
    const cp = asked(true);
    assert.equal(helpers(cp).length, cp.companions.length);
    const first = cp.companions.map((c) => c.id);
    reload();
    const cpAgain = asked(true);
    assert.deepEqual(
      cpAgain.companions.map((c) => c.id),
      first,
    );
    assert.equal(helpers(cpAgain).length, first.length);
    assert.equal(helpers(asked(false)).length, 0);
  });
});

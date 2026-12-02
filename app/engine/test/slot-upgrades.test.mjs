// Tests of `slotUpgrades` of the command checkpoint on the WebAssembly engine under Node: what each piece of the planner's gear
// would bring one tier higher, measured on the finished build. Classes and skills come from the engine's own answers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

const PIECE_ORDER = [
  "Weapon 1",
  "Weapon 2",
  "Helmet",
  "Body Armour",
  "Gloves",
  "Boots",
  "Amulet",
  "Ring 1",
  "Ring 2",
  "Belt",
];

describe("checkpoint with slotUpgrades", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let cls;
  let skill;
  const call = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));
  const made = () =>
    call("createBuild", {
      className: cls.name,
      ascendancyName: cls.ascendancies[0].name,
      level: 60,
      skill: skill.id,
    });
  // a tree of the class start only: the question here is the gear, not the tree
  const request = (tier, extra = {}) => ({
    level: 60,
    tree: {
      className: cls.name,
      ascendancyName: cls.ascendancies[0].name,
      level: 60,
      nodes: [],
      attributeChoices: {},
    },
    tier,
    exclude: [],
    questsUpTo: 60,
    ...extra,
  });

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    cls = JSON.parse(pob.engine.call("rules")).classes.entries[0];
    skill = JSON.parse(pob.engine.call("listSkills")).find((s) => s.gemType === "Spell" && s.minLevel <= 1);
  });

  it("names the pieces in the order of the gear choice, with finite gains, for tiers that have a next one", () => {
    for (const tier of ["starter", "typical"]) {
      made();
      const started = Date.now();
      const answer = JSON.parse(call("checkpoint", request(tier, { slotUpgrades: true })));
      console.log(`slotUpgrades ${tier}: ${Date.now() - started} ms with the measurement`);
      assert.ok(answer.slotUpgrades.length > 0, tier);
      const ranks = answer.slotUpgrades.map((u) => PIECE_ORDER.indexOf(u.slot));
      assert.ok(
        ranks.every((r) => r >= 0),
        JSON.stringify(answer.slotUpgrades),
      );
      assert.deepEqual(
        ranks,
        [...ranks].sort((a, b) => a - b),
      );
      for (const u of answer.slotUpgrades) {
        assert.ok(Number.isFinite(u.damage) && Number.isFinite(u.ehp), JSON.stringify(u));
        assert.ok(
          answer.gear.some((g) => g.slot === u.slot),
          `${u.slot} is a piece the build wears`,
        );
      }
    }
  });

  it("has nothing to say for the best tier", () => {
    made();
    const answer = JSON.parse(call("checkpoint", request("strong", { slotUpgrades: true })));
    assert.deepEqual(answer.slotUpgrades, []);
  });

  it("gives the same order and the same figures every time", () => {
    made();
    const first = call("checkpoint", request("typical", { slotUpgrades: true }));
    made();
    call("checkpoint", request("starter", { slotUpgrades: true }));
    assert.equal(call("checkpoint", request("typical", { slotUpgrades: true })), first);
  });

  it("changes nothing else: the answer without the field is the answer with it minus the field, and the build is as it was", () => {
    made();
    const plain = call("checkpoint", request("typical"));
    assert.ok(!plain.includes("slotUpgrades"));
    const held = pob.engine.call("exportBuild");
    const withField = JSON.parse(call("checkpoint", request("typical", { slotUpgrades: true })));
    assert.equal(pob.engine.call("exportBuild"), held);
    delete withField.slotUpgrades;
    assert.deepEqual(withField, JSON.parse(plain));
  });

  it("costs about as much as the gear choice itself (the seconds are printed, not asserted: they depend on the machine's load)", () => {
    for (const level of [30, 100]) {
      const at = (extra) => {
        made();
        const req = request("typical", extra);
        req.level = level;
        req.tree.level = level;
        const started = Date.now();
        call("checkpoint", req);
        return Date.now() - started;
      };
      const plain = [at({}), at({})];
      const withField = [at({ slotUpgrades: true }), at({ slotUpgrades: true })];
      console.log(`level ${level} typical: without ${plain.join(", ")} ms, with ${withField.join(", ")} ms`);
    }
  });
});

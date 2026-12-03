// createBuild with the resistance penalty of an act: the build is made, its gear chosen and its numbers calculated with the
// penalty of the request, the penalty is part of the exported build, and a request without it keeps PoB2's default.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const app = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const clone = process.env.POB2_CLONE;
const RESISTS = ["FireResist", "ColdResist", "LightningResist"];

describe("createBuild with a resistance penalty", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let skill;
  const call = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));
  const made = (extra) =>
    JSON.parse(call("createBuild", { className: "Witch", level: 25, skill: skill.id, ...extra }));
  const sum = (stats) => RESISTS.reduce((t, k) => t + stats[k], 0);

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    skill = JSON.parse(pob.engine.call("listSkills")).find((s) => s.gemType === "Spell" && s.minLevel <= 1);
  });

  it("a lower penalty leaves more of every resistance, and no field is PoB2's default (-60)", () => {
    const none = made({ resistancePenalty: 0 });
    const act2 = made({ resistancePenalty: -10 });
    const endgame = made({ resistancePenalty: -60 });
    const plain = made();
    console.log(
      `level 25 resistance sums at 0 / -10 / -60 / none: ${sum(none.stats)} / ${sum(act2.stats)} / ${sum(endgame.stats)} / ${sum(plain.stats)}`,
    );
    assert.ok(sum(none.stats) > sum(endgame.stats), "no penalty gives more than the endgame penalty");
    assert.ok(sum(act2.stats) > sum(endgame.stats), "the act's penalty gives more than the endgame penalty");
    assert.deepEqual(plain.stats, endgame.stats);
    assert.deepEqual(plain.gear, endgame.gear);
  });

  it("the penalty is part of the exported build: the loaded build shows the same resistances", () => {
    for (const penalty of [0, -10, -20]) {
      const answer = made({ resistancePenalty: penalty });
      const loaded = JSON.parse(pob.engine.call("loadBuild", pob.engine.call("exportBuild")));
      for (const key of RESISTS) assert.equal(loaded.stats[key], answer.stats[key], `${key} at ${penalty}`);
    }
  });

  it("refuses a value outside PoB2's list before the build is touched, and names the allowed ones", () => {
    made({ resistancePenalty: -10 });
    const before = call("exportBuild");
    assert.throws(
      () => made({ resistancePenalty: -5 }),
      /resistancePenalty must be one of 0, -10, -20, -30, -40, -50, -60/,
    );
    assert.throws(() => made({ resistancePenalty: "0" }), /resistancePenalty must be one of/);
    assert.equal(call("exportBuild"), before);
  });

  it("a build made with a penalty does not leak it into the next one made without", () => {
    const first = made();
    made({ resistancePenalty: 0 });
    assert.deepEqual(made().stats, first.stats);
  });

  it("the answer names the largest hit survived per damage type: finite or null, repeatable, ordered by resistance", () => {
    for (const penalty of [0, -60]) {
      const answer = made({ resistancePenalty: penalty });
      const hit = answer.maxHit;
      assert.ok(hit, `maxHit at ${penalty}`);
      for (const key of ["physical", "fire", "cold", "lightning", "chaos"])
        assert.ok(
          hit[key] === null || (typeof hit[key] === "number" && Number.isFinite(hit[key])),
          `${key} at ${penalty}`,
        );
      assert.ok(
        ["physical", "fire", "cold", "lightning"].every((k) => typeof hit[k] === "number" && hit[k] > 0),
        `physical and the three elements are numbers above 0 at ${penalty}`,
      );
      assert.ok(typeof hit.enemy === "string" && hit.enemy.length > 0, "the enemy setting is named");
      assert.deepEqual(
        made({ resistancePenalty: penalty }).maxHit,
        hit,
        "the same request gives the same maxHit",
      );
      const rows = answer.gearCheck.filter((c) => typeof hit[c.element] === "number");
      assert.equal(rows.length, 3, "the three elements are compared");
      for (const a of rows)
        for (const b of rows)
          if (a.resist < b.resist)
            assert.ok(
              hit[a.element] <= hit[b.element],
              `${a.element} (${a.resist}) is not above ${b.element} (${b.resist}) at ${penalty}`,
            );
    }
  });
});

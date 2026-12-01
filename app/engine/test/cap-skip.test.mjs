// The cap suffix step skips an element when no candidate can bring it to its cap (capGainBound in api.lua). The skip must change no
// answer: every class at several levels and two tiers is made with and without it (the test switch `plannerCapSkipOff`, a Lua
// global that nothing but this test sets) and the whole answers are compared as text.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classes, create, pick, pob, SKIP } from "./newbuild-helpers.mjs";

// the full grid (96 cases, about nine minutes) with CAP_SKIP_FULL=1; by default a part of it
const FULL = process.env.CAP_SKIP_FULL === "1";
const LEVELS = FULL ? [5, 15, 30, 45, 65, 90] : [15, 45, 90];
const TIERS = FULL ? ["typical", "strong"] : ["typical"];

describe("the cap suffix skip", { skip: SKIP }, () => {
  it("changes no answer, for every class, level and tier", () => {
    let compared = 0;
    let skipped = 0;
    const counter = () => Number(pob.engine.run("return tostring(plannerCapSkipCount or 0)", "=count"));
    try {
      for (const cls of classes) {
        for (const level of LEVELS) {
          const skill = pick(cls, level, "Attack") ?? pick(cls, level, "Spell");
          if (!skill) continue;
          for (const gear of TIERS) {
            const request = {
              className: cls.name,
              ascendancyName: cls.ascendancies[0],
              level,
              skill: skill.id,
              gear,
            };
            pob.engine.run("plannerCapSkipOff = true", "=off");
            const without = JSON.stringify(create(request));
            pob.engine.run("plannerCapSkipOff = nil", "=on");
            const before = counter();
            const withSkip = JSON.stringify(create(request));
            skipped += counter() - before;
            assert.equal(withSkip, without, `${cls.name} level ${level} ${gear}`);
            compared += 1;
          }
        }
      }
    } finally {
      pob.engine.run("plannerCapSkipOff = nil", "=on");
    }
    assert.ok(compared >= (FULL ? 80 : 20), `${compared} cases compared`);
    console.log(`cap-skip: ${compared} cases equal, ${skipped} elements skipped`);
    assert.ok(skipped > 0, "the skip never applied, so the comparison proves nothing");
  });
});

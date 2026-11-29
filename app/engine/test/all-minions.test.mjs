// `allMinions` of createBuild: PoB2's own Full DPS with the group's count set to the minion limit; the count is put back.
// The skill is found by what the engine says it is (a per-minion figure with a limit), no skill is named here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

describe("allMinions", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let className;
  const make = (skill, extra = {}) =>
    JSON.parse(
      pob.engine.call("createBuild", JSON.stringify({ className, level: 60, skill, supports: 0, ...extra })),
    );

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    className = pob.engine
      .run(
        "local out = {} for id, c in pairs(build.spec.tree.classes) do out[#out + 1] = c.name end table.sort(out) return table.concat(out, ',')",
        "=classes",
      )
      .split(",")[0];
  });

  it("is PoB2's Full DPS with the count at the limit, and the group is as it was afterwards", () => {
    const skills = JSON.parse(pob.engine.call("listSkills"));
    const usable = new Set(JSON.parse(pob.engine.call("usableSkills")).ids);
    let checked = 0;
    let other = 0;
    for (const s of skills.filter((x) => usable.has(x.id))) {
      const b = make(s.id, { allMinions: true });
      const limit = b.stats.MinionLimit;
      if (b.stats.DamageKind !== "per minion" || !(limit > 0)) {
        assert.equal(b.allMinions, null, "not a minion skill with a limit: null");
        other++;
        continue;
      }
      assert.ok(b.allMinions > 0, "a figure for a minion skill with a limit");
      // the group is back: not in Full DPS, no count, and the numbers are the plain build's
      const state = pob.engine.run(
        "local g = build.skillsTab.socketGroupList[1] return tostring(g.includeInFullDPS) .. ',' .. tostring(g.groupCount) .. ',' .. tostring(build.calcsTab.mainOutput.FullDPS)",
        "=group",
      );
      assert.match(state, /^(nil|false),nil,/);
      // the figure is what PoB2 says with the count set by hand
      const byHand = pob.engine.run(
        `local g = build.skillsTab.socketGroupList[1]
         g.includeInFullDPS = true g.groupCount = ${limit}
         build.buildFlag = true
         runCallback("OnFrame")
         local v = build.calcsTab.mainOutput.FullDPS
         g.includeInFullDPS = nil g.groupCount = nil
         build.buildFlag = true
         runCallback("OnFrame")
         return string.format("%.17g", v)`,
        "=byhand",
      );
      assert.equal(b.allMinions, Number(byHand));
      const plain = make(s.id);
      assert.equal("allMinions" in plain, false, "no field without the request");
      assert.deepEqual(b.stats, plain.stats);
      assert.ok(other > 0, "a skill that is not a minion skill answered null");
      checked++;
      if (checked >= 2) break;
    }
    assert.ok(checked > 0, "some usable skill is a minion skill with a limit");
  });
});

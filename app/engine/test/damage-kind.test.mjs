// The kind of the damage figure and the minion limit the engine answers beside the numbers (report.lua `kind`).
// Skills come from PoB2's own table, chosen by what the engine says they are; no skill is named here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

const KINDS = ["hit", "damage over time", "per minion"];

describe("the kind of the damage figure", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let skills;
  let className;
  const create = (skill, level) =>
    JSON.parse(
      pob.engine.call("createBuild", JSON.stringify({ className, level, skill: skill.id, supports: 0 })),
    );

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    skills = JSON.parse(pob.engine.call("listSkills"));
    const usable = new Set(JSON.parse(pob.engine.call("usableSkills")).ids);
    skills = skills.filter((s) => usable.has(s.id) && s.minLevel <= 40);
  });

  it("says hit, damage over time or per minion for every usable skill, and the limit only for minions", () => {
    // any class will do; the first one the engine lists
    const classNames = pob.engine
      .run(
        "local out = {} for id, c in pairs(build.spec.tree.classes) do out[#out + 1] = c.name end table.sort(out) return table.concat(out, ',')",
        "=classes",
      )
      .split(",");
    className = classNames[0];
    const seen = { hit: 0, "damage over time": 0, "per minion": 0 };
    const limits = [];
    for (const skill of skills) {
      const b = create(skill, 40);
      const kind = b.stats.DamageKind;
      const figure = Math.max(b.stats.TotalDPS ?? 0, b.stats.CombinedDPS ?? 0);
      if (figure > 0)
        assert.ok(KINDS.includes(kind), `${skill.name}: kind ${kind} for a figure of ${figure}`);
      if (kind !== null) seen[kind]++;
      if (kind === "per minion") {
        limits.push(b.stats.MinionLimit);
        assert.ok(
          b.stats.MinionLimit === null || (Number.isInteger(b.stats.MinionLimit) && b.stats.MinionLimit >= 0),
          `${skill.name}: limit ${b.stats.MinionLimit}`,
        );
      } else {
        assert.equal(b.stats.MinionLimit, null, `${skill.name}: a limit without minions`);
      }
      if (kind === "hit") assert.ok(b.stats.TotalDPS > 0, `${skill.name}: a hit without hit damage`);
    }
    console.log(
      `kinds over ${skills.length} usable skills: ${JSON.stringify(seen)}; minion limits ${limits.slice(0, 12)}`,
    );
    assert.ok(seen.hit > 0, "some skill gives a hit");
    assert.ok(seen["per minion"] > 0, "some skill gives a minion's figure");
    assert.ok(
      limits.some((n) => typeof n === "number" && n > 0),
      "PoB2 answers a minion limit for some minion skill",
    );
  });
});

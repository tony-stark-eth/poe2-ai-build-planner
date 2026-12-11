// Tests of the weapon base createBuild chooses by measurement: one of the bases of the weapon type with the highest level
// requirement the level allows, the same twice, and the damage of a spell never falls from level to level.
// Classes and skills come from the engine's own answers; no names are written down.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

// The names of the n plain bases of a type with the highest level requirement up to `level`, as the engine orders them.
const TOP = `
function topBases(baseType, level, n)
  local list = {}
  -- keyed by name in older PoB2, by base type id with the name in base.name since its same-name bases change
  for key, base in pairs(data.itemBases) do
    local name = base.name or key
    local implicit = base.implicit or ""
    if base.type == baseType and (base.req.level or 0) <= level and not base.tags.runeforged and not base.tags.not_for_sale
      and not base.tags.demigods and not name:find("^Runemastered") and not implicit:find("Modifiers? allowed") then
      list[#list + 1] = { name = name, key = key, req = base.req.level or 0 }
    end
  end
  table.sort(list, function(a, b)
    if a.req ~= b.req then return a.req > b.req end
    if a.name ~= b.name then return a.name < b.name end
    return a.key < b.key
  end)
  local out = {}
  for i = 1, math.min(n, #list) do out[i] = list[i].name end
  return table.concat(out, "|")
end
`;

describe("the weapon base chosen by measurement", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let cls;
  let spell;
  const call = (name, request) =>
    JSON.parse(pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request)));
  const create = (level) =>
    call("createBuild", { className: cls.name, level, skill: spell.id, gear: "typical", supports: 0 });

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(TOP, "=top");
    const rules = JSON.parse(pob.engine.call("rules"));
    cls = rules.classes.entries[0];
    spell = JSON.parse(pob.engine.call("listSkills")).find((s) => s.gemType === "Spell" && s.minLevel <= 1);
  });

  it("takes one of the three bases with the highest level requirement, and the same one twice", () => {
    for (const level of [30, 55, 60, 64, 70]) {
      const first = create(level);
      const wand = first.gear.find((g) => g.slot === "Weapon 1");
      assert.ok(wand, `a weapon at ${level}`);
      const top = pob.engine.run(`return topBases("Wand", ${level}, 3)`, "=top").split("|");
      assert.ok(top.includes(wand.base), `${wand.base} is one of ${top.join(", ")} at ${level}`);
      assert.equal(create(level).gear.find((g) => g.slot === "Weapon 1").base, wand.base);
    }
  });

  it("does not let a spell's damage fall from one level to the next with the same tree, unless the better base left the three", () => {
    const figures = [];
    for (let level = 40; level <= 70; level += 2) {
      const built = create(level);
      const stats = built.stats;
      figures.push([
        level,
        Math.max(stats.TotalDPS ?? 0, stats.CombinedDPS ?? 0),
        built.gear.find((g) => g.slot === "Weapon 1")?.base,
      ]);
    }
    for (let i = 1; i < figures.length; i++) {
      if (figures[i][1] >= figures[i - 1][1]) continue;
      // The choice is the best of the three bases with the highest requirement the level allows, so when the base that was best
      // at the level before is no longer among the three (the list of wands moves up), the figure may fall: that is the rule
      // (measured on the 1.0 data, where one level step drops a base). Any other fall is a fault.
      const top = pob.engine.run(`return topBases("Wand", ${figures[i][0]}, 3)`, "=top").split("|");
      assert.ok(
        !top.includes(figures[i - 1][2]),
        `level ${figures[i][0]} ${figures[i][1]} below ${figures[i - 1][1]} with ${figures[i - 1][2]} still among ${top.join(", ")}`,
      );
    }
  });
});

// Tests of the unique items the engine measures for a build (api.lua `listUniques`, `rankUniques`) on the WebAssembly engine
// under Node. Classes and skills are found by their properties, unique items by their position in the engine's own answer; no
// name of an item or a skill is written down here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;
const LEVEL = 90;
const SLOTS = [
  "Helmet",
  "Body Armour",
  "Gloves",
  "Boots",
  "Amulet",
  "Ring 1",
  "Belt",
  "Weapon 1",
  "Weapon 2",
];
// the weapons a skill without a weapon restriction is made with
const CASTER_WEAPONS = ["Wand", "Sceptre", "Staff"];
const TWO_HANDED = [
  "Bow",
  "Crossbow",
  "Staff",
  "Two Hand Mace",
  "Two Hand Axe",
  "Two Hand Sword",
  "Talisman",
];
const UTILITY = [
  "buff",
  "minion",
  "totem",
  "curse",
  "trigger",
  "payoff",
  "meta",
  "aura",
  "mark",
  "duration",
  "persistent",
  "travel",
  "warcry",
];

const HELPERS = `
local report = dofile("/engine/report.lua")
function classList()
  local out = {}
  for id, c in pairs(build.spec.tree.classes) do
    out[#out + 1] = string.format("%s,%d,%d,%d", c.name, c.base_str or 0, c.base_dex or 0, c.base_int or 0)
  end
  table.sort(out)
  return table.concat(out, "\\n")
end
-- every number of the main output and the items in the places, as one text
function stateText()
  local o = build.calcsTab.mainOutput
  local keys = {}
  for key, v in pairs(o) do if type(v) == "number" then keys[#keys + 1] = key end end
  table.sort(keys)
  local parts = {}
  for _, key in ipairs(keys) do parts[#parts + 1] = key .. "=" .. string.format("%.17g", o[key]) end
  local items = {}
  for name, control in pairs(build.itemsTab.slots) do items[#items + 1] = name .. "=" .. tostring(control.selItemId) end
  table.sort(items)
  local groups = {}
  for i, g in ipairs(build.skillsTab.socketGroupList) do groups[#groups + 1] = i .. ":" .. #g.gemList end
  return table.concat(parts, ",") .. "|" .. table.concat(items, ",") .. "|" .. table.concat(groups, ",") .. "|" .. tostring(build.mainSocketGroup)
end
function fullNow()
  build.buildFlag = true
  runCallback("OnFrame")
  local o = build.calcsTab.mainOutput
  return string.format("%.17g|%.17g", report.figure(o), tonumber(o.TotalEHP) or 0)
end
-- the base type and sub type of a unique item of PoB2's list
function uniqueBase(name)
  local item = main.uniqueDB.list[name]
  return item.base.type .. "|" .. (item.base.subType or "")
end
function heldType(slot)
  local control = build.itemsTab.slots[slot]
  local item = build.itemsTab.items[control.selItemId]
  return item and item.base.type or "none"
end
-- the full numbers of the build with a unique item in a place, and with the item that was there put back
-- puts a unique item in a place and leaves it there
function holdUnique(name, slot)
  local item = new("Item"):Item(main.uniqueDB.list[name].raw, "UNIQUE", true)
  build.itemsTab:AddItem(item, true)
  build.itemsTab.slots[slot]:SetSelItemId(item.id)
  fullNow()
end
function wearUnique(name, slot)
  local control = build.itemsTab.slots[slot]
  local old = control.selItemId
  local item = new("Item"):Item(main.uniqueDB.list[name].raw, "UNIQUE", true)
  build.itemsTab:AddItem(item, true)
  control:SetSelItemId(item.id)
  local worn = fullNow()
  control:SetSelItemId(old)
  build.itemsTab:DeleteItem(item, true)
  fullNow()
  return worn
end
`;

describe("unique items", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let skills;
  let classes;
  const call = (name, request) =>
    JSON.parse(pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request)));
  const run = (code) => pob.engine.run(code, "=test");
  const damageOf = (stats) => Math.max(stats.TotalDPS ?? 0, stats.CombinedDPS ?? 0);
  const rank = (request = {}) => pob.engine.call("rankUniques", JSON.stringify(request));

  // a caster build (the class with the most intelligence, a spell) and an attack build (the class with the most strength, an
  // attack that names a weapon); the first skill by name that gives a figure
  const builds = [];
  const makeBuild = (cls, gemType, withWeapon) => {
    const plain = skills
      .filter(
        (s) =>
          s.gemType === gemType &&
          s.minLevel <= LEVEL &&
          !s.tags.some((t) => UTILITY.includes(t)) &&
          (withWeapon ? s.weaponTypes.some((w) => w !== "None") : s.weaponTypes.length === 0),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    const fits = plain.filter(
      (s) => s.attribute === null || cls[s.attribute] === Math.max(cls.str, cls.dex, cls.int),
    );
    for (const skill of (fits.length > 0 ? fits : plain).slice(0, 12)) {
      const b = call("createBuild", {
        className: cls.name,
        level: LEVEL,
        skill: skill.id,
        supports: 0,
        gear: true,
      });
      if (damageOf(b.stats) > 0) return { cls, skill, build: b };
    }
    throw new Error(`no ${gemType} with a figure for ${cls.name}`);
  };

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
    skills = call("listSkills");
    classes = run("return classList()")
      .split("\n")
      .map((line) => {
        const [name, str, dex, int] = line.split(",");
        return { name, str: +str, dex: +dex, int: +int };
      });
    const most = (key) => classes.reduce((best, c) => (c[key] > best[key] ? c : best));
    builds.push({ label: "caster", ...makeBuild(most("int"), "Spell", false) });
    builds.push({ label: "attack", ...makeBuild(most("str"), "Attack", true) });
  });

  // makes the build again, so that every test starts from the same state
  const hold = (entry) => {
    call("createBuild", {
      className: entry.cls.name,
      level: LEVEL,
      skill: entry.skill.id,
      supports: 0,
      gear: true,
    });
  };

  it("counts the candidates without calculating, and the count is what the ranking measures", () => {
    for (const entry of builds) {
      hold(entry);
      const t0 = performance.now();
      const counts = call("listUniques", {});
      const ms = performance.now() - t0;
      const ranked = JSON.parse(rank());
      assert.equal(counts.total, ranked.total);
      assert.equal(ranked.candidates.length, ranked.total);
      assert.deepEqual(
        counts.slots.map((s) => s.slot),
        SLOTS,
      );
      for (const row of counts.slots) {
        assert.equal(ranked.candidates.filter((c) => c.slot === row.slot).length, row.count, row.slot);
      }
      const only = call("listUniques", { slots: ["Belt", "Helmet"] });
      assert.deepEqual(
        only.slots.map((s) => s.slot),
        ["Helmet", "Belt"],
      );
      for (const row of counts.slots.filter((s) => !s.slot.startsWith("Weapon")))
        assert.ok(row.count > 0, row.slot);
      console.log(
        `${entry.label}: ${counts.total} candidates (${counts.slots.map((s) => `${s.slot} ${s.count}`).join(", ")}); the count took ${ms.toFixed(0)} ms`,
      );
      assert.throws(
        () => pob.engine.call("listUniques", JSON.stringify({ slots: ["Not a place"] })),
        /unknown place/,
      );
    }
  });

  it("leaves the build exactly as it was", () => {
    for (const entry of builds) {
      hold(entry);
      const before = run("return stateText()");
      JSON.parse(rank());
      JSON.parse(rank({ slots: ["Weapon 1", "Ring 1"], offset: 3, limit: 10 }));
      call("listUniques", {});
      assert.equal(
        run("return stateText()"),
        before,
        `${entry.label}: numbers, items or skill groups changed`,
      );
      // and a full calculation afterwards gives the numbers the build had
      const [figure] = run("return fullNow()").split("|").map(Number);
      assert.equal(figure, damageOf(entry.build.stats));
    }
  });

  it("gives the same answer twice, and chunks that add up to the whole answer", () => {
    for (const entry of builds) {
      hold(entry);
      const whole = rank();
      assert.equal(rank(), whole, `${entry.label}: two runs differ`);
      const all = JSON.parse(whole);
      const merged = [];
      for (let offset = 0; offset < all.total; offset += 97) {
        const part = JSON.parse(rank({ offset, limit: 97 }));
        assert.equal(part.total, all.total);
        merged.push(...part.candidates);
      }
      const order = (c) => SLOTS.indexOf(c.slot);
      merged.sort(
        (a, b) =>
          order(a) - order(b) ||
          b.damageChange - a.damageChange ||
          (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
      );
      assert.deepEqual(merged, all.candidates, `${entry.label}: the chunks differ from the whole`);
      // sorted by place, then damage descending, then name
      for (let i = 1; i < all.candidates.length; i++) {
        const a = all.candidates[i - 1];
        const b = all.candidates[i];
        assert.ok(order(a) <= order(b), "places in order");
        if (a.slot === b.slot) {
          assert.ok(a.damageChange >= b.damageChange, "damage descending");
          if (a.damageChange === b.damageChange) assert.ok(a.name < b.name, "ties by name");
        }
      }
    }
  });

  it("gives the numbers of a full calculation when the unique is worn for real", () => {
    let worst = 0;
    for (const entry of builds) {
      hold(entry);
      const all = JSON.parse(rank()).candidates;
      const [figure0, ehp0] = run("return fullNow()").split("|").map(Number);
      // the best candidate of three places that differ, the first with no granted skill that the held item lacks: the misc
      // calculator leaves out what a granted skill does (an aura of a sceptre changes the numbers), the rest is exact
      const chosen = ["Helmet", "Ring 1", "Weapon 1", "Body Armour", "Belt"]
        .map((slot) => all.find((c) => c.slot === slot && c.grantsSkill === null))
        .filter(Boolean)
        .slice(0, 3);
      assert.equal(chosen.length, 3, `${entry.label}: candidates for three places`);
      assert.equal(new Set(chosen.map((c) => c.slot)).size, 3);
      for (const c of chosen) {
        const [figure, ehp] = run(`return wearUnique(${JSON.stringify(c.name)}, ${JSON.stringify(c.slot)})`)
          .split("|")
          .map(Number);
        const damage = figure0 > 0 ? figure / figure0 - 1 : figure > 0 ? 1 : 0;
        const survival = ehp0 > 0 ? ehp / ehp0 - 1 : ehp > 0 ? 1 : 0;
        console.log(
          `${entry.label} ${c.slot}: measured ${c.damageChange.toFixed(9)} / ${c.survivalChange.toFixed(9)}, worn ${damage.toFixed(9)} / ${survival.toFixed(9)}`,
        );
        worst = Math.max(worst, Math.abs(damage - c.damageChange), Math.abs(survival - c.survivalChange));
        assert.ok(
          Math.abs(damage - c.damageChange) <= 1e-9,
          `${entry.label} ${c.slot}: damage ${damage} against ${c.damageChange}`,
        );
        assert.ok(
          Math.abs(survival - c.survivalChange) <= 1e-9,
          `${entry.label} ${c.slot}: survival ${survival} against ${c.survivalChange}`,
        );
      }
    }
    console.log(`largest difference between measuring and wearing: ${worst}`);
  });

  it("measures a ring against Ring 2 when Ring 1 holds a unique", () => {
    const entry = builds[0];
    hold(entry);
    const rings = JSON.parse(rank({ slots: ["Ring 1"] })).candidates.filter(
      (c) => c.levelRequirement <= LEVEL && c.grantsSkill === null,
    );
    assert.ok(rings.length >= 2);
    const [worn, probe] = rings;
    run(`holdUnique(${JSON.stringify(worn.name)}, "Ring 1")`);
    const [figure0, ehp0] = run("return fullNow()").split("|").map(Number);
    const again = JSON.parse(rank({ slots: ["Ring 1"] })).candidates.find((c) => c.name === probe.name);
    const [figure, ehp] = run(`return wearUnique(${JSON.stringify(probe.name)}, "Ring 2")`)
      .split("|")
      .map(Number);
    const damage = figure0 > 0 ? figure / figure0 - 1 : figure > 0 ? 1 : 0;
    const survival = ehp0 > 0 ? ehp / ehp0 - 1 : ehp > 0 ? 1 : 0;
    assert.equal(again.slot, "Ring 1");
    assert.ok(
      Math.abs(damage - again.damageChange) <= 1e-9,
      `damage ${damage} against ${again.damageChange}`,
    );
    assert.ok(
      Math.abs(survival - again.survivalChange) <= 1e-9,
      `survival ${survival} against ${again.survivalChange}`,
    );
  });

  it("offers a weapon only of a type the main skill can use, in the hand shape the build has", () => {
    for (const entry of builds) {
      hold(entry);
      const all = JSON.parse(rank()).candidates;
      const named = entry.skill.weaponTypes.filter((w) => w !== "None");
      const held1 = run('return heldType("Weapon 1")');
      const held2 = run('return heldType("Weapon 2")');
      const oneHanded = (type) => !TWO_HANDED.includes(type);
      const weapons = all.filter((c) => c.slot === "Weapon 1");
      assert.ok(weapons.length > 0, `${entry.label}: weapon candidates`);
      for (const c of weapons) {
        const [type, subType] = run(`return uniqueBase(${JSON.stringify(c.name)})`).split("|");
        if (named.length > 0) {
          assert.ok(
            named.includes(type),
            `${entry.label}: ${type} is not a type of the skill (${named.join(", ")})`,
          );
          if (type === "Staff")
            assert.equal(subType, "Warstaff", "a quarterstaff for a skill that names Staff");
        } else {
          assert.ok(CASTER_WEAPONS.includes(type), `${entry.label}: ${type} is not a caster weapon`);
          if (type === "Staff") assert.notEqual(subType, "Warstaff");
        }
        assert.ok(
          oneHanded(type) === oneHanded(held1),
          `${entry.label}: ${type} changes the hand shape of ${held1}`,
        );
        assert.notEqual(type, "Talisman");
      }
      for (const c of all.filter((x) => x.slot === "Weapon 2")) {
        const [type] = run(`return uniqueBase(${JSON.stringify(c.name)})`).split("|");
        assert.equal(type, held2, `${entry.label}: the off hand keeps its kind`);
      }
      // no jewel, flask, charm or talisman anywhere
      for (const c of all) {
        const [type] = run(`return uniqueBase(${JSON.stringify(c.name)})`).split("|");
        assert.ok(!["Jewel", "Flask", "Charm", "Talisman"].includes(type), `${c.slot}: ${type}`);
      }
    }
  });

  it("answers every field in its shape", () => {
    for (const entry of builds) {
      hold(entry);
      const all = JSON.parse(rank()).candidates;
      for (const c of all) {
        assert.equal(typeof c.name, "string");
        assert.equal(typeof c.base, "string");
        assert.ok(SLOTS.includes(c.slot));
        assert.ok(Number.isInteger(c.levelRequirement) && c.levelRequirement >= 0);
        assert.ok(Number.isFinite(c.damageChange) && Number.isFinite(c.survivalChange));
        assert.equal(c.costsSurvival, c.survivalChange < 0);
        assert.ok(c.grantsSkill === null || typeof c.grantsSkill === "string");
        assert.ok(
          Array.isArray(c.notCalculated) &&
            c.notCalculated.every((t) => typeof t === "string" && t.length > 0),
        );
        for (const u of c.unmetAttributes) {
          assert.ok(["str", "dex", "int"].includes(u.attribute));
          assert.ok(u.required > u.have);
        }
      }
      assert.ok(
        all.some((c) => c.notCalculated.length > 0),
        "some lines are not calculated",
      );
      assert.ok(
        all.some((c) => c.grantsSkill !== null),
        "some uniques grant a skill",
      );
      assert.ok(
        all.some((c) => c.unmetAttributes.length > 0),
        "an empty tree meets few requirements",
      );
      assert.ok(
        all.some((c) => c.damageChange > 0),
        "something raises the damage",
      );
      assert.ok(all.some((c) => c.costsSurvival) && all.some((c) => !c.costsSurvival));
    }
  });
});

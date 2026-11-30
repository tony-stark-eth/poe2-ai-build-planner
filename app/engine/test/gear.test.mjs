// Tests of the gear that createBuild, checkpoint and setGearTier choose by measurement (the answer's gearPlan and gearCheck), on
// the WebAssembly engine under Node. Classes and skills come from the engine's own answers; no skill or mod names are written down.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

// What the build wears: per equipped slot "slot|prefix ids|suffix ids|problems", where a problem is a mod the base cannot spawn,
// of the wrong type, above the level the tier allows (`maxLevel`, set by the test) or a group twice on the piece. Gear
// slots are read the way the engine's own check of a made build reads them (every equipped item).
const HELPERS = `
function gearFacts(maxLevel)
  local out = {}
  for slot, control in pairs(build.itemsTab.slots) do
    local item = build.itemsTab.items[control.selItemId]
    if item then
      local ids = { prefixes = {}, suffixes = {} }
      local problems, groups = {}, {}
      for _, kind in ipairs({ "prefixes", "suffixes" }) do
        for k, a in pairs(item[kind]) do
          if type(k) == "number" and a.modId ~= "None" then
            ids[kind][#ids[kind] + 1] = a.modId
            local mod = item.affixes[a.modId]
            if not mod then problems[#problems + 1] = "unknown " .. a.modId
            else
              if (kind == "prefixes") ~= (mod.type == "Prefix") then problems[#problems + 1] = "type " .. a.modId end
              if item:GetModSpawnWeight(mod) <= 0 then problems[#problems + 1] = "spawn " .. a.modId end
              if mod.level > maxLevel then problems[#problems + 1] = "level " .. a.modId end
              if groups[mod.group] then problems[#problems + 1] = "group " .. a.modId end
              groups[mod.group] = true
            end
          end
        end
      end
      table.sort(ids.prefixes)
      table.sort(ids.suffixes)
      out[#out + 1] = slot .. "|" .. table.concat(ids.prefixes, ",") .. "|" .. table.concat(ids.suffixes, ",") .. "|" .. table.concat(problems, ";")
    end
  end
  table.sort(out)
  return table.concat(out, "\\n")
end
`;

// The level requirement of a rune and the runes of every equipped item: "slot|sockets|rune names".
const RUNE_HELPERS = `
function runeLevel(name)
  return data.itemMods.Runes[name].armour.levelReq
end
function runesWorn()
  local out = {}
  for slot, control in pairs(build.itemsTab.slots) do
    local item = build.itemsTab.items[control.selItemId]
    if item then out[#out + 1] = slot .. "|" .. (item.itemSocketCount or 0) .. "|" .. table.concat(item.runes or {}, ",") end
  end
  table.sort(out)
  return table.concat(out, "\\n")
end
`;

// The mod levels (highest first) of the mod's group and type that the equipped item in `slot` can spawn up to `maxLevel`: "levels".
const TIER_HELPERS = `
function tierProbe(slot, modId, maxLevel)
  local item = build.itemsTab.items[build.itemsTab.slots[slot].selItemId]
  local mod = item.affixes[modId]
  local levels = {}
  for _, other in pairs(item.affixes) do
    if other.group == mod.group and other.type == mod.type and item:GetModSpawnWeight(other) > 0 and other.level <= maxLevel then
      levels[#levels + 1] = other.level
    end
  end
  table.sort(levels, function(a, b) return a > b end)
  return table.concat(levels, ",")
end
`;

const WHY = new Set(["resistance", "damage", "defence", "template"]);

describe("gear chosen by measurement", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let rules;
  let cls;
  let spell;
  let noDamageSkill;
  const call = (name, request) =>
    JSON.parse(pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request)));
  const create = (level, tier = "typical", skill = spell) =>
    call("createBuild", { className: cls.name, level, skill: skill.id, gear: tier, supports: 0 });
  const tierOf = (name) => rules.assumptions.gearTiers.find((t) => t.name === name);
  const facts = (_tier, level) => {
    const maxLevel = Math.floor(level / rules.assumptions.modLevelDivisor);
    return pob.engine
      .run(`return gearFacts(${maxLevel})`, "=facts")
      .split("\n")
      .map((line) => {
        const [slot, prefixes, suffixes, problems] = line.split("|");
        return {
          slot,
          prefixes: prefixes ? prefixes.split(",") : [],
          suffixes: suffixes ? suffixes.split(",") : [],
          problems: problems ? problems.split(";") : [],
        };
      });
  };

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
    pob.engine.run(RUNE_HELPERS, "=rune-helpers");
    rules = JSON.parse(pob.engine.call("rules"));
    cls = rules.classes.entries[0];
    const skills = JSON.parse(pob.engine.call("listSkills"));
    spell = skills.find((s) => s.gemType === "Spell" && s.minLevel <= 1);
    // a skill that gives no damage figure: the first curse, aura or buff the character level 60 allows whose build has none
    for (const candidate of skills.filter(
      (s) => s.minLevel <= 60 && s.tags.some((t) => /curse|aura|buff|banner|warcry|mark/i.test(t)),
    )) {
      const test = create(60, false, candidate);
      if (Math.max(test.stats.TotalDPS ?? 0, test.stats.CombinedDPS ?? 0) === 0) {
        noDamageSkill = candidate;
        break;
      }
    }
  });

  it("names its constants in the rules", () => {
    const choice = rules.assumptions.gearChoice;
    assert.ok(choice.pickMin > 0 && choice.pickMin < 1);
    assert.ok(choice.pieceOrder.length >= 8);
    assert.equal(new Set(choice.pieceOrder).size, choice.pieceOrder.length);
  });

  describe("at level 100", () => {
    let answer;
    before(() => {
      answer = create(100);
    });

    it("gives the same gear and plan for the same request twice", () => {
      const again = create(100);
      assert.deepEqual(again.gear, answer.gear);
      assert.deepEqual(again.gearPlan, answer.gearPlan);
      assert.deepEqual(again.gearCheck, answer.gearCheck);
    });

    it("wears only mods its base can spawn, of the right type and level, within the limits, one group at most once", () => {
      const tier = tierOf("typical");
      const worn = facts("typical", 100);
      assert.ok(worn.length >= 8);
      for (const piece of worn) {
        assert.deepEqual(piece.problems, [], piece.slot);
        assert.ok(piece.prefixes.length <= tier.prefixes, `${piece.slot} prefixes`);
        assert.ok(piece.suffixes.length <= tier.suffixes, `${piece.slot} suffixes`);
      }
    });

    it("answers a plan that matches the gear the build wears", () => {
      const worn = facts("typical", 100);
      assert.deepEqual(answer.gearPlan.map((p) => p.slot).sort(), worn.map((w) => w.slot).sort());
      assert.deepEqual(answer.gearPlan.map((p) => p.slot).sort(), answer.gear.map((g) => g.slot).sort());
      for (const piece of answer.gearPlan) {
        const wearing = worn.find((w) => w.slot === piece.slot);
        const item = answer.gear.find((g) => g.slot === piece.slot);
        assert.equal(piece.base, item.base, piece.slot);
        assert.deepEqual(
          piece.mods
            .filter((m) => m.kind === "prefix")
            .map((m) => m.id)
            .sort(),
          wearing.prefixes,
          `${piece.slot} prefixes`,
        );
        assert.deepEqual(
          piece.mods
            .filter((m) => m.kind === "suffix")
            .map((m) => m.id)
            .sort(),
          wearing.suffixes,
          `${piece.slot} suffixes`,
        );
        assert.ok(Number.isFinite(piece.damage) && Number.isFinite(piece.ehp), piece.slot);
        for (const mod of piece.mods) {
          assert.ok(WHY.has(mod.why), `${piece.slot} ${mod.why}`);
          assert.ok(mod.text.length > 0, `${piece.slot} ${mod.id}`);
          assert.ok(Number.isFinite(mod.damage) && Number.isFinite(mod.ehp), `${piece.slot} ${mod.id}`);
        }
      }
    });

    it("fills at most the tier's picks per piece by measurement, the rest from the template", () => {
      const tier = tierOf("typical");
      assert.equal(tier.picks, 3);
      for (const piece of answer.gearPlan) {
        const measured = piece.mods.filter((m) => m.why === "damage" || m.why === "defence").length;
        assert.ok(measured <= tier.picks, `${piece.slot} ${measured}`);
      }
      assert.ok(answer.gearPlan.some((p) => p.mods.some((m) => m.why === "template")));
    });

    it("ranks the groups measured alone: sorted, at most the rules' maximum, each worth at least pickMin", () => {
      const { pickMin, rankingMax } = rules.assumptions.gearChoice;
      let ranked = 0;
      for (const piece of answer.gearPlan) {
        assert.ok(piece.ranking.length <= rankingMax, piece.slot);
        assert.equal(new Set(piece.ranking.map((r) => r.id)).size, piece.ranking.length, piece.slot);
        piece.ranking.forEach((r, i) => {
          assert.ok(r.damage >= pickMin || r.ehp >= pickMin, `${piece.slot} ${r.id}`);
          assert.ok(r.text.length > 0 && (r.kind === "prefix" || r.kind === "suffix"));
          const next = piece.ranking[i + 1];
          if (next) {
            const ordered =
              r.damage > next.damage ||
              (r.damage === next.damage && (r.ehp > next.ehp || (r.ehp === next.ehp && r.id < next.id)));
            assert.ok(ordered, `${piece.slot} ${r.id} before ${next.id}`);
          }
        });
        ranked += piece.ranking.length;
      }
      assert.ok(ranked > 0);
    });

    it("lists the mods of a piece in the order of the choice: resistance first, template last", () => {
      const rank = { resistance: 0, damage: 1, defence: 1, template: 2 };
      for (const piece of answer.gearPlan) {
        const ranks = piece.mods.map((m) => rank[m.why]);
        assert.deepEqual(
          ranks,
          [...ranks].sort((a, b) => a - b),
          piece.slot,
        );
      }
    });

    it("keeps the resistances of the tier: each armour and jewellery piece carries its resistance suffixes, weapons none", () => {
      const tier = tierOf("typical");
      for (const piece of answer.gearPlan) {
        const resists = piece.mods.filter((m) => m.why === "resistance").length;
        if (piece.slot.startsWith("Weapon")) assert.equal(resists, 0, piece.slot);
        else assert.ok(resists >= tier.resists, piece.slot);
      }
    });

    it("answers the resistance check: three elements, the cap PoB2 gives and whether each stands at it", () => {
      assert.deepEqual(
        answer.gearCheck.map((c) => c.element),
        ["fire", "cold", "lightning"],
      );
      for (const c of answer.gearCheck) {
        assert.ok(c.cap > 0, c.element);
        assert.equal(c.atCap, c.resist >= c.cap, c.element);
      }
    });

    it("measures a gain for every chosen group: a damage choice raises the damage figure, a defence choice the hit points", () => {
      let damageChoices = 0;
      for (const piece of answer.gearPlan) {
        for (const mod of piece.mods) {
          if (mod.why === "damage") {
            damageChoices += 1;
            assert.ok(mod.damage >= 0, `${piece.slot} ${mod.id}`);
          }
          if (mod.why === "defence") assert.ok(mod.ehp >= 0, `${piece.slot} ${mod.id}`);
        }
      }
      assert.ok(damageChoices > 0, "a spell build chooses at least one group for damage");
    });
  });

  it("chooses at level 30 with the starter tier within the tier's limits", () => {
    const starter = create(30, "starter");
    assert.ok(starter.gearPlan.length >= 8);
    for (const piece of starter.gearPlan) {
      assert.ok(
        piece.mods.filter((m) => m.why === "damage" || m.why === "defence").length <= tierOf("starter").picks,
        piece.slot,
      );
    }
    const tier = tierOf("starter");
    for (const piece of facts("starter", 30)) {
      assert.deepEqual(piece.problems, [], piece.slot);
      assert.ok(piece.prefixes.length <= tier.prefixes && piece.suffixes.length <= tier.suffixes, piece.slot);
    }
  });

  it("setGearTier gives a plan that matches the gear it makes, and the same twice", () => {
    create(100);
    const first = call("setGearTier", { tier: "strong" });
    const second = call("setGearTier", { tier: "strong" });
    assert.deepEqual(second.gearPlan, first.gearPlan);
    const worn = facts("strong", 100);
    assert.deepEqual(first.gearPlan.map((p) => p.slot).sort(), worn.map((w) => w.slot).sort());
    for (const piece of worn) assert.deepEqual(piece.problems, [], piece.slot);
  });

  it("answers the plan after setSupports without changing the gear", () => {
    const made = create(100);
    const after = call("setSupports", { exclude: [] });
    assert.deepEqual(after.gearPlan, made.gearPlan);
    const bySlot = (list) => [...list].sort((a, b) => a.slot.localeCompare(b.slot));
    assert.deepEqual(bySlot(after.gear), bySlot(made.gear));
  });

  it("keeps the template for a skill without a damage figure", (t) => {
    if (!noDamageSkill) return t.skip("no such skill");
    const answer = create(60, "typical", noDamageSkill);
    assert.ok(answer.gearPlan.length > 0);
    for (const piece of answer.gearPlan) {
      for (const mod of piece.mods)
        assert.ok(mod.why === "resistance" || mod.why === "template", `${piece.slot} ${mod.why}`);
    }
  });

  it("answers no plan and a check for a build without gear", () => {
    const bare = create(60, false);
    assert.deepEqual(bare.gearPlan, []);
    assert.equal(bare.gearCheck.length, 3);
  });

  it("follows the rule of each tier: the tiers below the best the level allows, the picks at their own depth, the limits and the roll", () => {
    pob.engine.run(TIER_HELPERS, "=tier-helpers");
    for (const tier of ["starter", "typical", "strong"]) {
      const used = tierOf(tier);
      for (const level of [45, 100]) {
        const answer = create(level, tier);
        const maxLevel = Math.floor(level / rules.assumptions.modLevelDivisor);
        assert.ok(answer.gearPlan.length > 0);
        for (const piece of answer.gearPlan) {
          for (const key of ["level", "str", "dex", "int"]) {
            assert.ok(
              piece.requires[key] === null || Number.isFinite(piece.requires[key]),
              `${piece.slot} ${key}`,
            );
          }
          assert.ok(piece.requires.level <= level, `${piece.slot} requires level ${piece.requires.level}`);
          assert.ok(
            piece.mods.filter((m) => m.kind === "prefix").length <= used.prefixes,
            `${tier} ${piece.slot} prefixes`,
          );
          assert.ok(
            piece.mods.filter((m) => m.kind === "suffix").length <= used.suffixes,
            `${tier} ${piece.slot} suffixes`,
          );
          for (const mod of piece.mods) {
            assert.ok(Number.isInteger(mod.tier) && Number.isInteger(mod.tiers), `${piece.slot} ${mod.id}`);
            assert.ok(
              mod.tier >= 1 && mod.tier <= mod.tiers,
              `${piece.slot} tier ${mod.tier} of ${mod.tiers}`,
            );
            const levels = pob.engine
              .run(
                `return tierProbe(${JSON.stringify(piece.slot)}, ${JSON.stringify(mod.id)}, ${maxLevel})`,
                "=probe",
              )
              .split(",")
              .map(Number);
            const below = mod.why === "damage" || mod.why === "defence" ? used.belowPicked : used.below;
            const expected = levels[Math.min(below, levels.length - 1)];
            assert.equal(mod.itemLevel, expected, `${tier} ${level} ${piece.slot} ${mod.id} (${mod.why})`);
          }
        }
        // the facts of the tier come from the engine's table
        assert.equal(answer.gearFacts.prefixes, used.prefixes);
        assert.equal(answer.gearFacts.suffixes, used.suffixes);
        assert.equal(answer.gearFacts.roll, Number(used.range));
        assert.equal(answer.gearFacts.below, used.below);
        assert.equal(answer.gearFacts.belowPicked, used.belowPicked);
        assert.equal(answer.gearFacts.picks, used.picks);
      }
    }
  });

  it("states the decided table of the tiers in the rules", () => {
    const row = (name) => {
      const t = tierOf(name);
      return [t.prefixes, t.suffixes, t.below, t.belowPicked, t.range, t.picks];
    };
    assert.deepEqual(row("starter"), [2, 2, 3, 3, 0.25, 1]);
    assert.deepEqual(row("typical"), [3, 2, 2, 1, 0.5, 3]);
    assert.deepEqual(row("strong"), [3, 3, 1, 0, 0.8, 4]);
  });

  describe("resistance runes in the armour sockets", () => {
    const ARMOUR = ["Helmet", "Body Armour", "Gloves", "Boots"];
    const elementOf = (text) => {
      const m = /^\+(\d+)% to (Fire|Cold|Lightning) Resistance$/.exec(text);
      assert.ok(m, text);
      return { n: Number(m[1]), element: m[2].toLowerCase() };
    };
    const runesOf = (answer) =>
      ARMOUR.flatMap((slot) => answer.gearPlan.find((p) => p.slot === slot)?.runes ?? []);
    // A rune is wasted when its element would stand at the cap without it while another element ends below its cap. The rule
    // never does that at the time the sockets are filled; the later steps (the cap suffix, the choice by measurement) only
    // add resistance, so on a build without a damage figure (template gear alone) it cannot show at the end either.
    const wasted = (answer) => {
      const total = {};
      const cap = {};
      for (const c of answer.gearCheck) {
        cap[c.element] = c.cap;
        total[c.element] = c.resist;
      }
      const someBelow = Object.keys(cap).some((e) => total[e] < cap[e]);
      return someBelow
        ? runesOf(answer).filter((rune) => {
            const { n, element } = elementOf(rune.text);
            return total[element] - n >= cap[element];
          })
        : [];
    };

    it("caps all three resistances of a level 90 build on the typical tier", () => {
      const answer = create(90);
      for (const c of answer.gearCheck) assert.ok(c.atCap, `${c.element} ${c.resist} of ${c.cap}`);
    });

    it("puts no rune on an element that would stand at its cap without it while another stays below", (t) => {
      if (!noDamageSkill) return t.skip("no such skill");
      for (const level of [60, 90]) {
        const answer = create(level, "typical", noDamageSkill);
        assert.ok(runesOf(answer).length > 0, `level ${level}`);
        assert.deepEqual(wasted(answer), [], `level ${level}`);
      }
    });

    it("gives the sockets of the tier to the four armour pieces and none to any other, never more than the base has", () => {
      for (const name of ["starter", "typical", "strong"]) {
        const used = tierOf(name);
        assert.ok(used.sockets >= 1 && used.socketsBody >= used.sockets && used.runeBelow >= 0, name);
        const answer = create(100, name);
        assert.equal(answer.gearFacts.sockets, used.sockets);
        assert.equal(answer.gearFacts.socketsBody, used.socketsBody);
        assert.equal(answer.gearFacts.runeBelow, used.runeBelow);
        for (const piece of answer.gearPlan) {
          if (!ARMOUR.includes(piece.slot)) {
            assert.equal(piece.sockets, 0, `${name} ${piece.slot}`);
            assert.deepEqual(piece.runes, [], `${name} ${piece.slot}`);
          } else {
            const wanted = piece.slot === "Body Armour" ? used.socketsBody : used.sockets;
            assert.ok(
              piece.sockets >= 1 && piece.sockets <= wanted,
              `${name} ${piece.slot} ${piece.sockets}`,
            );
            assert.ok(piece.runes.length <= piece.sockets, `${name} ${piece.slot}`);
          }
        }
      }
    });

    it("carries no rune above the character level", () => {
      for (const level of [15, 30]) {
        const answer = create(level, "starter");
        for (const rune of runesOf(answer)) {
          const needed = Number(
            pob.engine.run(`return runeLevel(${JSON.stringify(rune.name)})`, "=rune-level"),
          );
          assert.ok(needed <= level, `${rune.name} needs ${needed} at level ${level}`);
        }
      }
    });

    it("gives the same plan twice, runes included", () => {
      const first = create(90);
      assert.ok(runesOf(first).length > 0);
      assert.deepEqual(create(90).gearPlan, first.gearPlan);
    });

    it("keeps the runes and the resistances through export and loadBuild", () => {
      const made = create(90);
      const worn = pob.engine.run("return runesWorn()", "=worn");
      const xml = pob.engine.call("exportBuild");
      const loaded = JSON.parse(pob.engine.call("loadBuild", xml));
      assert.equal(pob.engine.run("return runesWorn()", "=worn"), worn);
      assert.ok(runesOf(made).length > 0);
      for (const key of ["FireResist", "ColdResist", "LightningResist"])
        assert.equal(loaded.stats[key], made.stats[key], key);
    });

    it("brings all three elements to the cap for every class at level 90 on the typical tier, within the suffix limit", () => {
      const tier = tierOf("typical");
      const failures = [];
      for (const c of rules.classes.entries) {
        const answer = call("createBuild", {
          className: c.name,
          level: 90,
          skill: spell.id,
          gear: "typical",
          supports: 0,
        });
        const under = answer.gearCheck
          .filter((e) => !e.atCap)
          .map((e) => `${e.element} ${e.resist}/${e.cap}`);
        if (under.length > 0) failures.push(`${c.name} ${spell.name}: ${under.join(", ")}`);
        // a piece never carries a resistance group twice and never more suffixes than the tier allows
        for (const piece of facts("typical", 90)) {
          assert.deepEqual(piece.problems, [], `${c.name} ${piece.slot}`);
          assert.ok(piece.suffixes.length <= tier.suffixes, `${c.name} ${piece.slot} suffixes`);
        }
      }
      assert.deepEqual(failures, []);
    });

    it("gives the same plan twice with the cap suffix step in", () => {
      const first = create(65);
      assert.deepEqual(create(65).gearPlan, first.gearPlan);
    });

    it("leaves a strong level 100 build with the template's resistance suffixes only (no element is below its cap there)", () => {
      const answer = create(100, "strong");
      for (const c of answer.gearCheck) assert.ok(c.atCap, c.element);
      const used = tierOf("strong");
      for (const piece of answer.gearPlan) {
        const resists = piece.mods.filter((m) => m.why === "resistance").length;
        if (!piece.slot.startsWith("Weapon"))
          assert.ok(resists <= used.resists + 1, `${piece.slot} ${resists}`);
      }
    });

    it("fills the sockets in order and leaves the rest empty once all three elements are capped", () => {
      const answer = create(100, "strong");
      const slots = ARMOUR.map((slot) => answer.gearPlan.find((p) => p.slot === slot));
      let empty = false;
      for (const piece of slots) {
        for (let i = 0; i < piece.sockets; i += 1) {
          if (i >= piece.runes.length) empty = true;
          else assert.ok(!empty, `${piece.slot} socket ${i + 1} filled after an empty one`);
        }
      }
      if (empty) for (const c of answer.gearCheck) assert.ok(c.atCap, c.element);
    });
  });

  it("answers no facts for a build without gear", () => {
    assert.equal(create(60, false).gearFacts, null);
  });
});

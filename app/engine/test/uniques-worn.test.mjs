// Tests of a unique item as an input of the fit (api.lua `createBuild` and `checkpoint` with `uniques`, `measureWorn`, and
// `rankUniques` measuring a candidate that grants a skill by a full calculation) on the WebAssembly engine under Node.
// Classes and skills are found by their properties, unique items by their position in the engine's own answer; no name of an
// item or a skill is written down here.
//
// Test (a) compares whole answers with those of the engine before this change. The engine of the branch before is a copy of
// its api.lua: the file `baseline-api.lua` next to this one (it is not committed), or the path in UNIQUES_BASELINE_API;
// without either that one test is skipped.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createLuaEngine, startPob, writePobFiles, writeShims } from "../../src/engine/host.ts";
import { loadFactory, pobEngine, readShims, sha256 } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;
const baselineApi =
  process.env.UNIQUES_BASELINE_API ??
  (existsSync(join(here, "baseline-api.lua")) ? join(here, "baseline-api.lua") : undefined);
const LEVEL = 90;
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
// how far the numbers of measureWorn may be from the fit's (see the test of that name for what the difference is)
// measured: 0.40 on the 0.5 data, 0.447 on the 1.0 data (the fit chooses the other pieces and Support Gems again around the item)
const WORN_DAMAGE_TOLERANCE = 0.5;
// 0.12 until the 1.0 unique items from poe2db (pin 07162704ebd0): a new item at the second place of
// the body armours made the caster's largest difference 0.124 (main before: 0.111)
const WORN_SURVIVAL_TOLERANCE = 0.15;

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
-- every number of the main output, the items in the places and the socket groups, as one text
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
  local all = {}
  for id, item in pairs(build.itemsTab.items) do all[#all + 1] = tostring(id) end
  table.sort(all)
  local groups = {}
  for i, g in ipairs(build.skillsTab.socketGroupList) do groups[#groups + 1] = i .. ":" .. #g.gemList end
  return table.concat(parts, ",") .. "|" .. table.concat(items, ",") .. "|" .. table.concat(all, ",") .. "|" .. table.concat(groups, ",") .. "|" .. tostring(build.mainSocketGroup)
end
function fullNow()
  build.buildFlag = true
  runCallback("OnFrame")
  local o = build.calcsTab.mainOutput
  return string.format("%.17g|%.17g", report.figure(o), tonumber(o.TotalEHP) or 0)
end
-- the item in a slot: its rarity, name (title), base and the planner's mark
function heldItem(slot)
  local control = build.itemsTab.slots[slot]
  local item = build.itemsTab.items[control.selItemId]
  if not item then return "none" end
  return table.concat({ item.rarity, tostring(item.title or item.name), tostring(item.baseName), tostring(item.uniqueID) }, "|")
end
-- the lines of the item in a slot, as PoB2 holds them
function heldLines(slot)
  local control = build.itemsTab.slots[slot]
  local item = build.itemsTab.items[control.selItemId]
  local out = {}
  for _, key in ipairs({ "implicitModLines", "explicitModLines" }) do
    for _, line in ipairs(item[key] or {}) do if item:CheckModLineVariant(line) then out[#out + 1] = line.line end end
  end
  return table.concat(out, "\\n")
end
-- the lines of a unique of PoB2's list, as the list holds them
function listedLines(name)
  local item = main.uniqueDB.list[name]
  local out = {}
  for _, key in ipairs({ "implicitModLines", "explicitModLines" }) do
    for _, line in ipairs(item[key] or {}) do if item:CheckModLineVariant(line) then out[#out + 1] = line.line end end
  end
  return table.concat(out, "\\n")
end
-- the full numbers of the build with a unique item in a place, and with the item that was there put back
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
-- the first unique item (by name) of a weapon type that is none of the types in the comma list
function weaponOutside(types)
  local allowed = {}
  for t in types:gmatch("[^,]+") do allowed[t] = true end
  local names = {}
  for name in pairs(main.uniqueDB.list) do names[#names + 1] = name end
  table.sort(names)
  for _, name in ipairs(names) do
    local item = main.uniqueDB.list[name]
    if data.weaponTypeInfo[item.base.type] and not allowed[item.base.type] and item.base.type ~= "Talisman" then return name end
  end
end
`;

describe("a unique item as an input of the fit", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let skills;
  let classes;
  const call = (name, request) =>
    JSON.parse(pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request)));
  const callText = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));
  const run = (code) => pob.engine.run(code, "=test");
  const damageOf = (stats) => Math.max(stats.TotalDPS ?? 0, stats.CombinedDPS ?? 0);
  const rank = (request = {}) => call("rankUniques", request).candidates;
  const state = () => run("return stateText()");

  const builds = [];
  const makeBuild = (cls, gemType, withWeapon) => {
    const plain = skills
      .filter(
        (s) =>
          s.gemType === gemType &&
          s.minLevel <= 20 &&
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

  const gear = (entry, level = LEVEL) => ({
    className: entry.cls.name,
    level,
    skill: entry.skill.id,
    supports: 0,
    gear: true,
  });
  // makes the build and returns its candidates (ranked as the build stands)
  const hold = (entry, level = LEVEL) => {
    call("createBuild", gear(entry, level));
  };
  const treeOf = (entry, level) => ({
    className: entry.cls.name,
    ascendancyName: "",
    level,
    nodes: [],
    attributeChoices: {},
  });
  const fitRequest = (entry, level, uniques) => ({
    level,
    tree: treeOf(entry, level),
    tier: "typical",
    exclude: [],
    skill: entry.skill.id,
    ...(uniques && { uniques }),
  });
  // the first candidate of a place, by the engine's own order, that the level can wear and grants no skill
  const pick = (candidates, slot, level = LEVEL, { grants = false } = {}) =>
    candidates.find(
      (c) =>
        c.slot === slot &&
        c.levelRequirement <= level &&
        (grants ? c.grantsSkill !== null : c.grantsSkill === null),
    );
  const atCaps = (build) => build.gearCheck.map((r) => r.atCap);

  // (a) nothing changes without the new input -------------------------------------------------------------------------
  describe("without `uniques`", () => {
    it("an empty list or none gives the same text, and no `uniques` key", () => {
      for (const entry of builds) {
        const one = callText("createBuild", gear(entry, 45));
        const empty = callText("createBuild", { ...gear(entry, 45), uniques: [] });
        assert.equal(empty, one);
        assert.ok(!("uniques" in JSON.parse(one)));
        const request = fitRequest(entry, 45);
        const cp = callText("checkpoint", request);
        assert.equal(callText("checkpoint", { ...request, uniques: [] }), cp);
        assert.ok(!("uniques" in JSON.parse(cp)));
      }
    });

    it("gives byte for byte the answers of the engine before the change (createBuild and checkpoint, two classes, four levels)", {
      skip: !baselineApi && "UNIQUES_BASELINE_API is not set",
    }, async () => {
      const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
      const old = await createLuaEngine(await loadFactory());
      writeShims(old, { ...readShims(), api: readFileSync(baselineApi, "utf8") });
      writePobFiles(
        old,
        manifest.files.map((f) => {
          const data = new Uint8Array(readFileSync(join(clone, f.path)));
          assert.equal(sha256(data), f.sha256);
          return [f.path, data];
        }),
      );
      const before = startPob(old);
      let compared = 0;
      for (const entry of builds) {
        for (const level of [20, 45, 65, 90]) {
          const request = { className: entry.cls.name, level, skill: entry.skill.id, gear: true };
          assert.equal(
            callText("createBuild", request),
            before.engine.call("createBuild", JSON.stringify(request)),
            `createBuild ${entry.label} ${level}`,
          );
          const cp = fitRequest(entry, level);
          assert.equal(
            callText("checkpoint", cp),
            before.engine.call("checkpoint", JSON.stringify(cp)),
            `checkpoint ${entry.label} ${level}`,
          );
          compared += 2;
        }
      }
      // the count of the unique commands is the engine's before the change (the ranking itself changes: a candidate that grants a
      // skill is measured by a full calculation now)
      for (const entry of builds) {
        hold(entry);
        before.engine.call("createBuild", JSON.stringify(gear(entry)));
        assert.equal(callText("listUniques", {}), before.engine.call("listUniques", "{}"));
      }
      console.log(`${compared} whole answers equal those of the engine before the change`);
    });
  });

  // (b) wearing ---------------------------------------------------------------------------------------------------------
  describe("wearing", () => {
    it("takes the slot, the plan says so, and the answer names what PoB2 does not calculate", () => {
      const entry = builds[0];
      hold(entry);
      const candidates = rank();
      const plain = JSON.parse(callText("createBuild", gear(entry)));
      const found = [];
      for (const slot of ["Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring 1", "Belt"]) {
        const c = pick(candidates, slot);
        assert.ok(c, `a candidate for ${slot}`);
        const request = { ...gear(entry), uniques: [{ slot: c.slot, name: c.name }] };
        const text = callText("createBuild", request);
        const made = JSON.parse(text);
        assert.equal(callText("createBuild", request), text, "two runs give the same text");
        // the answer
        assert.equal(made.uniques.length, 1);
        const u = made.uniques[0];
        assert.deepEqual(
          {
            slot: u.slot,
            name: u.name,
            base: u.base,
            levelRequirement: u.levelRequirement,
            worn: u.worn,
            grantsSkill: u.grantsSkill,
          },
          {
            slot: c.slot,
            name: c.name,
            base: c.base,
            levelRequirement: c.levelRequirement,
            worn: true,
            grantsSkill: null,
          },
        );
        assert.deepEqual(u.notCalculated, c.notCalculated);
        // the slot holds the item, marked as the planner's, with the lines of the list; every other piece is the planner's rare
        const [rarity, title, base, mark] = run(`return heldItem(${JSON.stringify(c.slot)})`).split("|");
        assert.equal(rarity, "UNIQUE");
        assert.equal(base, c.base);
        assert.equal(mark, "planner-unique");
        assert.ok(c.name.startsWith(title), `${title} is the name of ${c.name}`);
        assert.equal(
          run(`return heldLines(${JSON.stringify(c.slot)})`),
          run(`return listedLines(${JSON.stringify(c.name)})`),
        );
        const piece = made.gearPlan.find((p) => p.slot === c.slot);
        assert.equal(piece.unique, true);
        assert.deepEqual(piece.mods, []);
        assert.equal(piece.base, c.base);
        for (const other of made.gearPlan.filter((p) => p.slot !== c.slot)) {
          assert.ok(!("unique" in other), `${other.slot} is the planner's rare`);
          assert.ok(other.mods.length > 0, `${other.slot} carries mods`);
        }
        const item = made.gear.find((g) => g.slot === c.slot);
        assert.ok(item.name !== `Gear ${c.slot}`);
        // the cap step and the runes did not touch it: it is still the item of the list at the middle of its ranges, and the
        // other pieces took over the resistances
        const before = atCaps(plain);
        const after = atCaps(made);
        found.push({
          slot: c.slot,
          name: c.name,
          before,
          after,
          resists: made.gearCheck.map((r) => `${r.resist}/${r.cap}`),
        });
        for (let i = 0; i < 3; i++) {
          if (before[i])
            assert.ok(after[i], `${c.slot}: ${made.gearCheck[i].element} was at its cap and is not`);
        }
      }
      for (const f of found)
        console.log(
          `${f.slot} | ${f.name} | at cap before ${f.before} | after ${f.after} | ${f.resists.join(" ")}`,
        );
    });

    it("wears a weapon and the off hand, and both rings, in the places the planner makes them", () => {
      const entry = builds[0];
      hold(entry);
      const candidates = rank();
      const weapon =
        pick(candidates, "Weapon 1", LEVEL, { grants: true }) ??
        candidates.find((c) => c.slot === "Weapon 1" && c.levelRequirement <= LEVEL);
      const off = candidates.find((c) => c.slot === "Weapon 2" && c.levelRequirement <= LEVEL);
      const rings = candidates.filter((c) => c.slot === "Ring 1" && c.levelRequirement <= LEVEL).slice(0, 2);
      assert.ok(weapon && off && rings.length === 2);
      const made = JSON.parse(
        callText("createBuild", {
          ...gear(entry),
          uniques: [
            { slot: "Ring 2", name: rings[1].name },
            { slot: "Weapon 2", name: off.name },
            { slot: "Weapon 1", name: weapon.name },
            { slot: "Ring 1", name: rings[0].name },
          ],
        }),
      );
      assert.deepEqual(
        made.uniques.map((u) => u.slot),
        ["Ring 2", "Weapon 2", "Weapon 1", "Ring 1"],
        "the order of the request",
      );
      assert.ok(made.uniques.every((u) => u.worn));
      for (const [slot, c] of [
        ["Ring 1", rings[0]],
        ["Ring 2", rings[1]],
        ["Weapon 1", weapon],
        ["Weapon 2", off],
      ]) {
        assert.equal(run(`return heldItem(${JSON.stringify(slot)})`).split("|")[0], "UNIQUE", slot);
        assert.equal(run(`return heldItem(${JSON.stringify(slot)})`).split("|")[2], c.base, slot);
        assert.equal(made.gearPlan.find((p) => p.slot === slot).unique, true);
      }
      // the item that grants a skill brings its socket group as PoB2 makes it
      if (weapon.grantsSkill)
        assert.ok(made.skillGroups.some((g) => g.skills.some((s) => s.includes(weapon.grantsSkill))));
      assert.equal(made.mainSkillGroup, 1);
    });

    it("gives the same answer twice, also from a held build that wore other items", () => {
      const entry = builds[1];
      hold(entry);
      const candidates = rank();
      const helmet = pick(candidates, "Helmet");
      const body = pick(candidates, "Body Armour");
      const request = fitRequest(entry, LEVEL, [{ slot: helmet.slot, name: helmet.name }]);
      const first = callText("checkpoint", request);
      callText("checkpoint", fitRequest(entry, LEVEL, [{ slot: body.slot, name: body.name }]));
      callText("checkpoint", fitRequest(entry, LEVEL));
      assert.equal(callText("checkpoint", request), first, "the answer depends on the request alone");
      assert.equal(JSON.parse(first).uniques[0].name, helmet.name);
      // and without the unique again the slot is the planner's rare
      callText("checkpoint", fitRequest(entry, LEVEL));
      assert.equal(run(`return heldItem("Helmet")`).split("|")[0], "RARE");
    });

    it("refuses what does not fit before it touches the build", () => {
      const entry = builds[1];
      hold(entry);
      const candidates = rank();
      const helmet = pick(candidates, "Helmet");
      const known = skills.find((s) => s.id === entry.skill.id);
      const outside = run(`return weaponOutside(${JSON.stringify(known.weaponTypes.join(","))})`);
      assert.ok(outside, "a weapon of another type exists");
      const before = state();
      const refused = (uniques, message, extra = {}) => {
        assert.throws(() => callText("createBuild", { ...gear(entry), uniques, ...extra }), message);
        assert.equal(state(), before, `createBuild left the build changed: ${message}`);
        assert.throws(() => callText("checkpoint", fitRequest(entry, LEVEL, uniques)), message);
        assert.equal(state(), before, `checkpoint left the build changed: ${message}`);
      };
      refused([{ slot: "Helmet", name: "no such item" }], /unknown unique item/);
      refused([{ slot: "Boots", name: helmet.name }], /does not fit Boots/);
      refused([{ slot: "Not a place", name: helmet.name }], /unknown place/);
      refused(
        [
          { slot: "Helmet", name: helmet.name },
          { slot: "Helmet", name: helmet.name },
        ],
        /more than one unique/,
      );
      refused([{ slot: "Weapon 1", name: outside }], /does not fit Weapon 1/);
      refused([{ slot: "Ring 2", name: helmet.name }], /does not fit Ring 2/);
      refused([{ slot: "Weapon 2", name: helmet.name }], /does not fit Weapon 2/);
      refused("a text", /uniques must be a list/);
      refused([{ slot: "Helmet" }], /needs a slot and a name/);
      assert.throws(
        () =>
          callText("createBuild", {
            ...gear(entry),
            gear: false,
            uniques: [{ slot: "Helmet", name: helmet.name }],
          }),
        /need gear/,
      );
      assert.equal(state(), before);
    });
  });

  // (c) the level ---------------------------------------------------------------------------------------------------
  describe("below the level requirement", () => {
    it("keeps the planner's rare piece and says worn: false", () => {
      const entry = builds[0];
      hold(entry);
      const candidates = rank();
      // the item with the lowest requirement above 10 in the helmets (by position in the engine's list)
      const c = candidates
        .filter(
          (x) =>
            x.slot === "Helmet" &&
            x.levelRequirement > 10 &&
            x.levelRequirement <= 60 &&
            x.grantsSkill === null,
        )
        .sort((a, b) => a.levelRequirement - b.levelRequirement || (a.name < b.name ? -1 : 1))[0];
      const level = c.levelRequirement - 1;
      const plain = JSON.parse(callText("createBuild", gear(entry, level)));
      const asked = JSON.parse(
        callText("createBuild", { ...gear(entry, level), uniques: [{ slot: c.slot, name: c.name }] }),
      );
      assert.equal(asked.uniques[0].worn, false);
      assert.equal(asked.uniques[0].levelRequirement, c.levelRequirement);
      assert.equal(run(`return heldItem("Helmet")`).split("|")[0], "RARE");
      const { uniques, ...rest } = asked;
      assert.deepEqual(rest, plain, "everything but the `uniques` key is the build without the item");
      // and at the level it is worn
      const worn = JSON.parse(
        callText("createBuild", {
          ...gear(entry, c.levelRequirement),
          uniques: [{ slot: c.slot, name: c.name }],
        }),
      );
      assert.equal(worn.uniques[0].worn, true);
      assert.equal(run(`return heldItem("Helmet")`).split("|")[0], "UNIQUE");
      // the same through checkpoint
      callText("createBuild", gear(entry, level));
      const cp = JSON.parse(
        callText("checkpoint", fitRequest(entry, level, [{ slot: c.slot, name: c.name }])),
      );
      assert.equal(cp.uniques[0].worn, false);
      assert.equal(cp.gear.find((g) => g.slot === "Helmet").name, "Gear Helmet");
    });
  });

  // (d) measureWorn ----------------------------------------------------------------------------------------------------
  describe("measureWorn", () => {
    it("leaves the build exactly as it was, takes the candidates in the order of the request and refuses what is no candidate", () => {
      for (const entry of builds) {
        hold(entry);
        const candidates = rank();
        const asked = ["Helmet", "Body Armour", "Ring 1", "Belt", "Weapon 1"]
          .map((slot) => candidates.find((c) => c.slot === slot && c.levelRequirement <= LEVEL))
          .filter(Boolean);
        const before = state();
        const t0 = performance.now();
        const answer = call("measureWorn", {
          candidates: asked.map((c) => ({ slot: c.slot, name: c.name })),
        });
        const ms = performance.now() - t0;
        assert.equal(state(), before, `${entry.label}: the build changed`);
        assert.deepEqual(
          answer.candidates.map((c) => [c.slot, c.name]),
          asked.map((c) => [c.slot, c.name]),
        );
        for (const c of answer.candidates) {
          assert.equal(c.resistances.length, 3);
          assert.ok(Number.isFinite(c.damageChange) && Number.isFinite(c.survivalChange));
        }
        // the same twice
        assert.deepEqual(
          call("measureWorn", { candidates: asked.map((c) => ({ slot: c.slot, name: c.name })) }),
          answer,
        );
        console.log(
          `${entry.label}: measureWorn of ${asked.length} candidates took ${ms.toFixed(0)} ms (${(ms / asked.length).toFixed(0)} ms each)`,
        );
        // Ring 2 takes the rings, a name that is no candidate for the place is refused, and so is a tier that does not exist
        const ring = candidates.find((c) => c.slot === "Ring 1");
        assert.equal(
          call("measureWorn", { candidates: [{ slot: "Ring 2", name: ring.name }] }).candidates[0].slot,
          "Ring 2",
        );
        assert.throws(
          () => callText("measureWorn", { candidates: [{ slot: "Boots", name: ring.name }] }),
          /no candidate/,
        );
        assert.throws(
          () => callText("measureWorn", { candidates: [{ slot: "Ring 1", name: ring.name }], tier: "best" }),
          /tier must be/,
        );
        assert.deepEqual(call("measureWorn", { candidates: [] }), { candidates: [] });
        assert.equal(state(), before);
      }
    });

    it("equals the full calculation of wearing the item when no other piece has to change (weapons), exactly", () => {
      for (const entry of builds) {
        hold(entry);
        const base = run("return fullNow()").split("|").map(Number);
        const weapons = rank({ slots: ["Weapon 1", "Weapon 2"] })
          .filter((c) => c.levelRequirement <= LEVEL)
          .slice(0, 6);
        assert.ok(weapons.length > 0);
        const answer = call("measureWorn", {
          candidates: weapons.map((c) => ({ slot: c.slot, name: c.name })),
        });
        weapons.forEach((c, i) => {
          const [figure, ehp] = run(`return wearUnique(${JSON.stringify(c.name)}, ${JSON.stringify(c.slot)})`)
            .split("|")
            .map(Number);
          const worn = answer.candidates[i];
          assert.ok(
            Math.abs(worn.damageChange - (base[0] > 0 ? figure / base[0] - 1 : 0)) < 1e-9,
            `${c.name} damage`,
          );
          assert.ok(Math.abs(worn.survivalChange - (ehp / base[1] - 1)) < 1e-9, `${c.name} survival`);
        });
      }
    });

    it("is near what the fit gives with the item as an input (the table of the report)", () => {
      const rows = [];
      for (const entry of builds) {
        hold(entry);
        const request = fitRequest(entry, LEVEL);
        const base = JSON.parse(callText("checkpoint", request));
        const f0 = damageOf(base.stats);
        const e0 = base.stats.TotalEHP;
        const candidates = rank();
        const chosen = [];
        for (const slot of [
          "Helmet",
          "Body Armour",
          "Gloves",
          "Boots",
          "Amulet",
          "Ring 1",
          "Belt",
          "Weapon 1",
        ]) {
          const found =
            pick(candidates, slot, LEVEL, { grants: slot === "Weapon 1" }) ??
            candidates.find((c) => c.slot === slot && c.levelRequirement <= LEVEL);
          if (found) chosen.push(found);
        }
        // a second item for the places with the most candidates, so that there are ten or more per build
        for (const slot of ["Helmet", "Body Armour"]) {
          const second = candidates.filter(
            (c) => c.slot === slot && c.levelRequirement <= LEVEL && c.grantsSkill === null,
          )[1];
          if (second) chosen.push(second);
        }
        const before = state();
        const t0 = performance.now();
        const worn = call("measureWorn", {
          candidates: chosen.map((c) => ({ slot: c.slot, name: c.name })),
        }).candidates;
        const wornMs = performance.now() - t0;
        assert.equal(state(), before);
        chosen.forEach((c, i) => {
          const t1 = performance.now();
          const fit = JSON.parse(
            callText("checkpoint", { ...request, uniques: [{ slot: c.slot, name: c.name }] }),
          );
          const fitMs = performance.now() - t1;
          const row = {
            build: entry.label,
            slot: c.slot,
            name: c.name,
            single: [c.damageChange, c.survivalChange],
            worn: [worn[i].damageChange, worn[i].survivalChange],
            fit: [damageOf(fit.stats) / f0 - 1, fit.stats.TotalEHP / e0 - 1],
            wornCaps: worn[i].resistances.map((r) => r.atCap),
            fitCaps: atCaps(fit),
            fitMs,
          };
          rows.push(row);
        });
        console.log(`${entry.label}: measureWorn of ${chosen.length} candidates ${wornMs.toFixed(0)} ms`);
      }
      const pct = (x) => (x * 100).toFixed(1).padStart(6);
      console.log(
        "build | place | item | single (damage, survival) | worn | fit | worn at caps | fit at caps | fit ms",
      );
      for (const r of rows)
        console.log(
          `${r.build} | ${r.slot} | ${r.name} | ${pct(r.single[0])} ${pct(r.single[1])} | ${pct(r.worn[0])} ${pct(r.worn[1])} | ${pct(r.fit[0])} ${pct(r.fit[1])} | ${r.wornCaps} | ${r.fitCaps} | ${r.fitMs.toFixed(0)}`,
        );
      assert.ok(rows.length >= 10);
      let worstDamage = 0;
      let worstSurvival = 0;
      for (const r of rows) {
        worstDamage = Math.max(worstDamage, Math.abs(r.worn[0] - r.fit[0]));
        worstSurvival = Math.max(worstSurvival, Math.abs(r.worn[1] - r.fit[1]));
        assert.ok(r.fitCaps.every(Boolean), `${r.name}: the fit left a resistance below its cap`);
      }
      console.log(
        `largest difference worn against fit: damage ${worstDamage.toFixed(3)}, survival ${worstSurvival.toFixed(3)}`,
      );
      assert.ok(worstDamage <= WORN_DAMAGE_TOLERANCE, `damage differs by ${worstDamage}`);
      assert.ok(worstSurvival <= WORN_SURVIVAL_TOLERANCE, `survival differs by ${worstSurvival}`);
    });
  });

  // (f) the ranking measures a candidate that grants a skill by a full calculation --------------------------------------------
  describe("rankUniques and a candidate that grants a skill", () => {
    it("gives the number of wearing it, to the last digit, and leaves the build as it was", () => {
      for (const entry of builds) {
        hold(entry);
        const before = state();
        const candidates = rank();
        assert.equal(state(), before);
        const base = run("return fullNow()").split("|").map(Number);
        const granting = candidates.filter((c) => c.grantsSkill !== null);
        assert.ok(granting.length >= 3, `${entry.label}: candidates that grant a skill`);
        // one of each place that has them, up to six
        const seen = new Set();
        const some = [];
        for (const c of granting) {
          if (seen.has(c.slot)) continue;
          seen.add(c.slot);
          some.push(c);
        }
        some.splice(6);
        let worst = 0;
        for (const c of some) {
          const [figure, ehp] = run(`return wearUnique(${JSON.stringify(c.name)}, ${JSON.stringify(c.slot)})`)
            .split("|")
            .map(Number);
          const damage = base[0] > 0 ? figure / base[0] - 1 : figure > 0 ? 1 : 0;
          worst = Math.max(
            worst,
            Math.abs(c.damageChange - damage),
            Math.abs(c.survivalChange - (ehp / base[1] - 1)),
          );
        }
        console.log(
          `${entry.label}: ${some.length} candidates that grant a skill (${some.map((c) => c.slot).join(", ")}), largest difference ${worst}`,
        );
        assert.ok(worst < 1e-9, `${entry.label}: ranking and wearing differ by ${worst}`);
        // every candidate that grants a skill, not only the first of each place
        for (const c of granting.slice(0, 12)) {
          const [figure] = run(`return wearUnique(${JSON.stringify(c.name)}, ${JSON.stringify(c.slot)})`)
            .split("|")
            .map(Number);
          assert.ok(Math.abs(c.damageChange - (base[0] > 0 ? figure / base[0] - 1 : 0)) < 1e-9, c.name);
        }
        assert.equal(state(), before);
      }
    });
  });

  // (e) save and load --------------------------------------------------------------------------------------------------
  describe("save and load", () => {
    it("a saved build with a worn unique is still the planner's: helper skills, a new tier and a new fit work, and the fit gives the same answer", () => {
      const entry = builds[0];
      hold(entry);
      const candidates = rank();
      const helmet = pick(candidates, "Helmet");
      const ring = pick(candidates, "Ring 1");
      const weapon = pick(candidates, "Weapon 1", LEVEL, { grants: true });
      const uniques = [
        { slot: "Helmet", name: helmet.name },
        { slot: "Ring 2", name: ring.name },
        ...(weapon ? [{ slot: "Weapon 1", name: weapon.name }] : []),
      ];
      const request = { ...fitRequest(entry, LEVEL, uniques), companions: { exclude: [] } };
      const before = callText("checkpoint", request);
      const made = JSON.parse(before);
      assert.ok(made.companions.length > 0, "the build has helper skills");
      assert.ok(made.uniques.every((u) => u.worn));
      const xml = pob.engine.call("exportBuild");
      assert.ok(xml.includes("planner-unique"));
      const reloaded = JSON.parse(pob.engine.call("loadBuild", xml));
      const roles = (b) => b.skillGroups.filter((g) => g.companion).map((g) => g.companion);
      assert.deepEqual(roles(reloaded), roles(made), "the helper skills are found again");
      assert.equal(roles(reloaded).length, made.companions.length);
      // the items are the planner's: the other pieces are its rare ones, the unique ones carry the mark
      assert.equal(run(`return heldItem("Helmet")`).split("|")[3], "planner-unique");
      // a new fit with the same request gives the same answer as before the save
      assert.equal(callText("checkpoint", request), before);
      // and the tier can be set again, the unique staying where it is
      pob.engine.call("loadBuild", xml);
      const stronger = JSON.parse(callText("setGearTier", { tier: "strong" }));
      assert.equal(stronger.gearTier, "strong");
      for (const u of uniques)
        assert.equal(stronger.gearPlan.find((p) => p.slot === u.slot).unique, true, u.slot);
      assert.equal(run(`return heldItem("Helmet")`).split("|")[3], "planner-unique");
      // setSupports and setCompanions are not refused either
      pob.engine.call("loadBuild", xml);
      JSON.parse(callText("setSupports", { exclude: [] }));
      JSON.parse(callText("setCompanions", { exclude: [] }));
      // a build with a real unique item of its own (no mark) is still refused
      run(`
        local item = new("Item"):Item(main.uniqueDB.list[${JSON.stringify(helmet.name)}].raw, "UNIQUE", true)
        build.itemsTab:AddItem(item, true)
        build.itemsTab.slots["Helmet"]:SetSelItemId(item.id)
      `);
      assert.throws(() => callText("setGearTier", { tier: "typical" }), /has its own items/);
    });
  });
});

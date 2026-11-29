// Tests of listSkills and createBuild (a build from nothing) on the WebAssembly engine under Node, against PoB2's own tables.
// Classes and skills come from the engine's answers; nothing of the game's data is written down here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

// The classes of the tree with their base attributes, one per line "name,str,dex,int,ascendancy;ascendancy...", and a
// connected path of plain nodes of the given length from the class start (for the setTree and evaluate checks).
const HELPERS = `
function classList()
  local out = {}
  for id, c in pairs(build.spec.tree.classes) do
    local asc = {}
    for aid, a in pairs(c.classes or {}) do if aid ~= 0 then asc[#asc + 1] = a.name end end
    table.sort(asc)
    out[#out + 1] = string.format("%s,%d,%d,%d,%s", c.name, c.base_str or 0, c.base_dex or 0, c.base_int or 0, table.concat(asc, ";"))
  end
  table.sort(out)
  return table.concat(out, "\\n")
end
function firstSupport()
  local best
  for id, gem in pairs(data.gems) do
    local effect = gem.grantedEffect
    if effect and effect.support and effect.levels and effect.levels[1] and (effect.levels[1].levelRequirement or 0) <= 1
      and (not best or id < best) then best = id end
  end
  return best
end
function slotBaseType(slot)
  local control = build.itemsTab.slots[slot]
  local item = control and build.itemsTab.items[control.selItemId]
  return item and item.base.type or "none"
end
-- the figure of the misc calculator (PoB2's gem drop-down path) on the build as it stands, and of the last full calculation
function cheapFigure()
  local calcFunc = build.calcsTab:GetMiscCalculator()
  local mode = build.viewMode
  build.viewMode = "CALCS"
  local out = calcFunc(nil, false, { nodeAlloc = true, requirementsItems = true, requirementsGems = true, skipEHP = true })
  build.viewMode = mode
  local report = dofile("/engine/report.lua")
  return string.format("%.17g|%.17g", report.figure(out), report.figure(build.calcsTab.mainOutput))
end
function figureNow()
  local report = dofile("/engine/report.lua")
  return string.format("%.17g", report.figure(build.calcsTab.mainOutput))
end
function firstPart()
  local group = build.skillsTab.socketGroupList[1]
  group.mainActiveSkill = 1
  group.mainActiveSkillCalcs = 1
  build.buildFlag = true
  runCallback("OnFrame")
  return tostring(group.mainActiveSkill)
end
function gemIdExists(id) return tostring(data.gems[id] ~= nil) end
function pathFromStart(length)
  local start
  for id, node in pairs(build.spec.allocNodes) do if node.type == "ClassStart" then start = node end end
  local path, seen, cur = {}, { [start.id] = true }, start
  while #path < length do
    local next
    for _, l in ipairs(cur.linked) do
      if not seen[l.id] and not l.alloc and not l.ascendancyName and (l.type == "Normal" or l.type == "Notable") and not l.isAttribute
        and (not next or l.id < next.id) then next = l end
    end
    if not next then break end
    seen[next.id] = true
    path[#path + 1] = next.id
    cur = next
  end
  return table.concat(path, ",")
end
function affixCounts()
  local out = {}
  for slot, control in pairs(build.itemsTab.slots) do
    local item = build.itemsTab.items[control.selItemId]
    if item then
      local p, s = 0, 0
      for k, a in pairs(item.prefixes) do if type(k) == "number" and a.modId ~= "None" then p = p + 1 end end
      for k, a in pairs(item.suffixes) do if type(k) == "number" and a.modId ~= "None" then s = s + 1 end end
      out[#out + 1] = slot .. "=" .. p .. "/" .. s
    end
  end
  table.sort(out)
  return table.concat(out, ",")
end
function itemRequirements()
  local out = {}
  for slot, control in pairs(build.itemsTab.slots) do
    local item = build.itemsTab.items[control.selItemId]
    if item then out[#out + 1] = slot .. "=" .. tostring(item.requirements.level) end
  end
  table.sort(out)
  return table.concat(out, ",")
end
`;

const ATTRIBUTES = ["str", "dex", "int"];
const stats = (b) => b.stats;
const damage = (b) => Math.max(b.stats.TotalDPS ?? 0, b.stats.CombinedDPS ?? 0);
const LEVELS = [1, 20, 50, 90];

describe("a build from nothing", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let skills;
  let usableIds;
  let classes;
  // without support gems unless a test asks for them (choosing supports costs seconds per build)
  const create = (request) =>
    JSON.parse(pob.engine.call("createBuild", JSON.stringify({ supports: 0, ...request })));
  const call = (name, request) => JSON.parse(pob.engine.call(name, JSON.stringify(request)));
  // The answers of the builds that tests only read (the same request gives the same answer, as the tests below assert): a build
  // with gear costs about two seconds, and the shield test and the test of every usable skill make the same ones at level 60.
  // A test that reads the engine's state after the call (items, requirements, main skill) makes its build with `create`.
  const answers = new Map();
  const answerKey = (r) =>
    JSON.stringify(
      Object.entries({ supports: 0, ...r, gear: r.gear ?? true }).sort(([a], [b]) => (a < b ? -1 : 1)),
    );
  const remember = (r, answer) => {
    answers.set(answerKey(r), answer);
    return answer;
  };
  const createOnce = (r) => answers.get(answerKey(r)) ?? remember(r, create(r));

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
    const t0 = performance.now();
    skills = JSON.parse(pob.engine.call("listSkills"));
    const t1 = performance.now();
    usableIds = new Set(JSON.parse(pob.engine.call("usableSkills")).ids);
    console.log(
      `usableSkills: ${usableIds.size} of ${skills.length}, ${((performance.now() - t1) / 1000).toFixed(1)} s`,
    );
    console.log(`listSkills: ${skills.length} skills, ${(performance.now() - t0).toFixed(0)} ms`);
    classes = pob.engine
      .run("return classList()", "=classes")
      .split("\n")
      .map((line) => {
        const [name, str, dex, int, asc] = line.split(",");
        return { name, str: +str, dex: +dex, int: +int, ascendancies: asc ? asc.split(";") : [] };
      });
  });

  // The first skill of the kind (by minLevel, then name) that fits the class's main attribute and the level and is a plain
  // damage skill: not a buff, minion, totem, curse and so on.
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
  const pick = (cls, level, gemType) => {
    const plain = skills
      .filter((s) => s.gemType === gemType && s.minLevel <= level && !s.tags.some((t) => UTILITY.includes(t)))
      .sort((a, b) => a.minLevel - b.minLevel || a.name.localeCompare(b.name));
    // a skill of the class's main attribute; a class without one for the kind (a dexterity class has no plain spell) takes any
    const fits = plain.filter(
      (s) => s.attribute === null || cls[s.attribute] === Math.max(cls.str, cls.dex, cls.int),
    );
    return (fits.length > 0 ? fits : plain)[0];
  };

  describe("listSkills", () => {
    it("lists more than a hundred active skills with known ids and no supports", () => {
      assert.ok(skills.length > 100);
      const ids = new Set();
      for (const s of skills) {
        assert.ok(s.name && s.id);
        assert.equal(pob.engine.run(`return gemIdExists(${JSON.stringify(s.id)})`, "=exists"), "true");
        assert.ok(!s.tags.includes("support"), `${s.name} is a support`);
        assert.ok(Number.isInteger(s.minLevel) && s.minLevel >= 0);
        assert.ok(s.attribute === null || ATTRIBUTES.includes(s.attribute));
        assert.ok(!ids.has(s.id));
        ids.add(s.id);
      }
    });

    it("is sorted by name", () => {
      const names = skills.map((s) => s.name);
      assert.deepEqual(
        names,
        [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
      );
    });
  });

  describe("every class at several levels", () => {
    it("finds the classes", () => assert.ok(classes.length >= 8));
    const rows = [];
    it("creates a working build with typical gear", () => {
      for (const cls of classes) {
        for (const level of LEVELS) {
          for (const gemType of ["Attack", "Spell"]) {
            const skill = pick(cls, level, gemType);
            assert.ok(skill, `no ${gemType} skill for ${cls.name} at level ${level}`);
            const ascendancyName = cls.ascendancies[0];
            const b = create({ className: cls.name, ascendancyName, level, skill: skill.id });
            const where = `${cls.name} ${level} ${skill.name}`;
            assert.equal(b.className, cls.name, where);
            assert.equal(b.ascendancyName, ascendancyName ?? "", where);
            assert.equal(b.level, level, where);
            assert.equal(b.skillDisabled, null, `${where}: ${b.skillDisabled}`);
            assert.ok(damage(b) > 0, `${where}: no damage`);
            assert.ok(b.stats.Life > 0, `${where}: no life`);
            if (skill.weaponTypes.some((t) => t !== "None")) {
              assert.ok(
                b.gear.some((g) => g.slot === "Weapon 1"),
                `${where}: no weapon`,
              );
            }
            assert.ok(
              b.gear.some((g) => g.slot.startsWith("Weapon")),
              `${where}: nothing in the hands`,
            );
            const levels = pob.engine.run("return itemRequirements()", "=req");
            for (const part of levels.split(",").filter(Boolean)) {
              const [slot, req] = part.split("=");
              assert.ok(+req <= level, `${where}: ${slot} needs level ${req}`);
            }
            rows.push(
              [
                cls.name,
                level,
                gemType,
                skill.name,
                b.gear.find((g) => g.slot === "Weapon 1")?.base ?? "-",
                b.gear.find((g) => g.slot === "Body Armour")?.base ?? "-",
                Math.round(damage(b)),
                Math.round(b.stats.Life),
                b.untemplated.join("/") || "-",
              ].join(" | "),
            );
          }
        }
      }
      console.log(
        `class | level | kind | skill | weapon | body | damage | life | no template\n${rows.join("\n")}`,
      );
    });
  });

  describe("skills that need a shield", () => {
    const cls = () => classes[0];
    const request = (skill, level, gear = true) => ({ className: cls().name, level, skill: skill.id, gear });
    const make = (skill, level, gear = true) => create(request(skill, level, gear));

    it("are enabled with a shield for every skill of the list", () => {
      // the skills the engine says are disabled without gear because of a shield
      const shieldSkills = skills.filter((s) => /shield/i.test(make(s, 60, false).skillDisabled ?? ""));
      assert.ok(shieldSkills.length > 0);
      for (const level of [10, 60]) {
        for (const skill of skills) {
          // only the shield skills need the engine's state after the call; the answer of the others is kept for later tests
          const b = shieldSkills.includes(skill)
            ? remember(request(skill, level), make(skill, level))
            : createOnce(request(skill, level));
          assert.equal(b.skillDisabled, null, `${skill.name} at ${level}: ${b.skillDisabled}`);
          if (!shieldSkills.includes(skill)) continue;
          const shield = b.gear.find((g) => g.slot === "Weapon 2");
          assert.ok(shield, `${skill.name} at ${level}: no off hand`);
          assert.equal(pob.engine.run('return slotBaseType("Weapon 2")', "=type"), "Shield");
          for (const part of pob.engine.run("return itemRequirements()", "=req").split(",")) {
            const [slot, req] = part.split("=");
            assert.ok(+req <= level, `${skill.name} at ${level}: ${slot} needs level ${req}`);
          }
          assert.ok(Number.isFinite(b.stats.Armour ?? Number.NaN), `${skill.name}: no defence figure`);
          assert.ok(Number.isFinite(damage(b)), `${skill.name}: no damage figure`);
          assert.ok(!["Wand", "Focus"].includes(pob.engine.run('return slotBaseType("Weapon 1")', "=hand")));
        }
      }
    });

    it("keep to the same request, the same gear and the round trip", () => {
      const skill = skills.find((s) => /shield/i.test(make(s, 60, false).skillDisabled ?? ""));
      const first = make(skill, 60);
      const second = make(skill, 60);
      assert.deepEqual(second.gear, first.gear);
      assert.deepEqual(second.stats, first.stats);
      const loaded = JSON.parse(pob.engine.call("loadBuild", pob.engine.call("exportBuild")));
      assert.deepEqual(loaded.stats, second.stats);
    });
  });

  describe("support gems", () => {
    const sockets = (level) => (level < 30 ? 2 : level < 65 ? 3 : level < 85 ? 4 : 5);
    const tierCap = (level) => (level < 14 ? 1 : level < 30 ? 2 : level < 45 ? 3 : level < 65 ? 4 : 5);
    const withFigure = (cls, level, gemType) => pick(cls, level, gemType);

    it("are chosen by calculation, within the sockets and tiers of the level, and raise the figure", () => {
      const cls = classes[0];
      for (const gemType of ["Attack", "Spell"]) {
        for (const level of [10, 20, 60, 90]) {
          const skill = withFigure(cls, level, gemType);
          const plain = create({ className: cls.name, level, skill: skill.id });
          const b = create({ className: cls.name, level, skill: skill.id, supports: undefined });
          const where = `${skill.name} at ${level}`;
          assert.ok(
            b.supports.length > 0 && b.supports.length <= sockets(level),
            `${where}: ${b.supports.length} supports`,
          );
          for (const support of b.supports) {
            assert.ok(support.name, where);
            assert.ok(support.tier >= 1 && support.tier <= tierCap(level), `${where}: tier ${support.tier}`);
          }
          assert.equal(new Set(b.supports.map((x) => x.name)).size, b.supports.length);
          assert.ok(damage(b) > damage(plain), `${where}: ${damage(b)} is not above ${damage(plain)}`);
          assert.equal(b.skillDisabled, null, where);
        }
      }
    });

    it("give the same numbers on PoB2's cheap path and on the full calculation", () => {
      const cls = classes[0];
      for (const gemType of ["Attack", "Spell"]) {
        const b = create({
          className: cls.name,
          level: 60,
          skill: pick(cls, 60, gemType).id,
          supports: undefined,
        });
        assert.ok(b.supports.length > 0);
        const [cheap, full] = pob.engine.run("return cheapFigure()", "=cheap").split("|").map(Number);
        assert.equal(cheap, full);
        assert.equal(full, damage(b));
      }
    });

    it("are the same for the same request", () => {
      const r = {
        className: classes[1].name,
        level: 60,
        skill: pick(classes[1], 60, "Spell").id,
        supports: undefined,
      };
      const first = create(r);
      const second = create(r);
      assert.deepEqual(second.supports, first.supports);
      assert.deepEqual(second.stats, first.stats);
    });

    it("stay through exportBuild and loadBuild", () => {
      const cls = classes[0];
      const b = create({
        className: cls.name,
        level: 60,
        skill: pick(cls, 60, "Spell").id,
        supports: undefined,
        gear: false,
      });
      assert.ok(b.supports.length > 0);
      const xml = pob.engine.call("exportBuild");
      assert.equal((xml.match(/<Gem /g) ?? []).length, 1 + b.supports.length);
      const loaded = JSON.parse(pob.engine.call("loadBuild", xml));
      assert.deepEqual(loaded.stats, b.stats);
    });

    it("are as many as asked, none for 0, and none for a skill without a figure", () => {
      const cls = classes[0];
      const skill = pick(cls, 60, "Spell");
      assert.deepEqual(create({ className: cls.name, level: 60, skill: skill.id, supports: 0 }).supports, []);
      const one = create({ className: cls.name, level: 60, skill: skill.id, supports: 1 });
      assert.equal(one.supports.length, 1);
      const nothing = skills.find((s) => !usableIds.has(s.id));
      assert.ok(nothing);
      assert.deepEqual(
        create({ className: cls.name, level: 60, skill: nothing.id, supports: undefined }).supports,
        [],
      );
      assert.throws(
        () => create({ className: cls.name, level: 60, skill: skill.id, supports: -1 }),
        /supports must be/,
      );
      assert.throws(
        () => create({ className: cls.name, level: 60, skill: skill.id, supports: 1.5 }),
        /supports must be/,
      );
    });
  });

  describe("minion and totem skills", () => {
    it("lists more skills as usable than attacks and spells with a figure alone would", () => {
      const usable = skills.filter((s) => usableIds.has(s.id));
      assert.ok(usable.length > 100);
      assert.ok(
        usable.some((s) => s.gemType !== "Attack" && s.gemType !== "Spell"),
        "no skill of another kind",
      );
      assert.ok(
        usable.some((s) => s.tags.includes("minion")),
        "no minion skill",
      );
      assert.ok(usable.some((s) => s.tags.includes("totem") || s.gemType === "Totem"));
    });

    it("gives every usable skill a figure above 0 at level 60, and every minion skill fits the spirit", () => {
      const cls = classes[0];
      const missing = [];
      for (const skill of skills.filter((s) => usableIds.has(s.id))) {
        const b = createOnce({ className: cls.name, level: 60, skill: skill.id });
        if (!(damage(b) > 0)) missing.push(skill.name);
        if (skill.tags.includes("minion")) {
          assert.ok(b.stats.SpiritUnreserved >= 0, `${skill.name} reserves more spirit than the build has`);
        }
      }
      assert.deepEqual(missing, []);
    });

    it("points the main active skill at the part with the figure, also after setMainSkill", () => {
      const cls = classes[0];
      let found = null;
      for (const skill of skills.filter(
        (x) => usableIds.has(x.id) && x.gemType !== "Attack" && x.gemType !== "Spell",
      )) {
        const b = create({ className: cls.name, level: 60, skill: skill.id });
        pob.engine.run("return firstPart()", "=first");
        if (+pob.engine.run("return figureNow()", "=figure") === 0 && damage(b) > 0) {
          found = skill;
          break;
        }
      }
      assert.ok(found, "no skill has its figure on a later part");
      const after = JSON.parse(pob.engine.call("setMainSkill", "1"));
      assert.ok(damage({ stats: after.stats }) > 0);
      assert.ok(+pob.engine.run("return figureNow()", "=figure") > 0);
    });
  });

  describe("one build in detail", () => {
    const request = (cls, level = 50) => {
      const skill = pick(cls, level, "Attack");
      return { className: cls.name, level, skill: skill.id };
    };

    it("round-trips through exportBuild and loadBuild", () => {
      const created = create(request(classes[0]));
      const xml = pob.engine.call("exportBuild");
      const loaded = JSON.parse(pob.engine.call("loadBuild", xml));
      assert.deepEqual(stats(loaded), stats(created));
      assert.equal(loaded.level, created.level);
    });

    it("takes setTree and evaluate like a loaded build", () => {
      const cls = classes[0];
      const created = create(request(cls));
      const path = pob.engine.run("return pathFromStart(4)", "=path").split(",").map(Number);
      assert.equal(path.length, 4);
      const change = { add: path, remove: [] };
      const evaluated = call("evaluate", change).stats;
      const tree = call("setTree", {
        className: created.className,
        ascendancyName: created.ascendancyName,
        level: created.level,
        nodes: [...created.nodes, ...path],
        attributeChoices: {},
      });
      assert.deepEqual(evaluated, tree.stats);
      assert.notDeepEqual(tree.stats, created.stats, "the passive nodes changed nothing");
    });

    it("gives the same gear and numbers for the same request", () => {
      const r = request(classes[1], 70);
      const first = create(r);
      const second = create(r);
      assert.deepEqual(second.gear, first.gear);
      assert.deepEqual(second.stats, first.stats);
    });

    it("makes a build without gear, and says why an attack skill is disabled", () => {
      const cls = classes[0];
      const level = 50;
      const needsWeapon = skills.find(
        (s) =>
          s.gemType === "Attack" &&
          s.minLevel <= level &&
          s.weaponTypes.length > 0 &&
          !s.weaponTypes.includes("None"),
      );
      assert.ok(needsWeapon);
      const b = create({ className: cls.name, level, skill: needsWeapon.id, gear: false });
      assert.deepEqual(b.gear, []);
      assert.ok(typeof b.skillDisabled === "string" && b.skillDisabled.length > 0);
      assert.ok(/weapon/i.test(b.skillDisabled), b.skillDisabled);
    });

    it("takes support gems into the skill group", () => {
      const support = pob.engine.run("return firstSupport()", "=support");
      // without gear: a wand can grant a skill of its own, which export lists as another gem
      const b = create({ ...request(classes[0]), supports: [support], gear: false });
      assert.equal(b.skillGroups[0].skills.length, 1);
      assert.equal(b.mainSkillGroup, 1);
      const gems = pob.engine.call("exportBuild").match(/<Gem /g) ?? [];
      assert.equal(gems.length, 2);
    });

    it("refuses what it cannot make, and keeps the build it held", () => {
      const cls = classes[0];
      const ok = request(cls);
      const before = create(ok);
      const fails = (change, pattern) =>
        assert.throws(
          () => create({ ...ok, ...change }),
          (e) => pattern.test(String(e.message)),
        );
      fails({ className: "Nobody" }, /unknown class/);
      fails({ ascendancyName: "Nothing" }, /unknown ascendancy/);
      fails({ skill: "no such gem" }, /unknown skill gem/);
      fails({ level: 0 }, /level/);
      fails({ level: 101 }, /level/);
      fails({ level: 12.5 }, /level/);
      fails({ supports: ["no such gem"] }, /unknown support gem/);
      fails({ supports: [ok.skill] }, /not a support gem/);
      const after = JSON.parse(pob.engine.call("loadBuild", pob.engine.call("exportBuild")));
      assert.deepEqual(stats(after), stats(before));
    });
  });

  describe("gear tiers", () => {
    const TIERS = ["starter", "typical", "strong"];
    const cls = () => classes[0];
    const base = () => ({ className: cls().name, level: 60, skill: pick(cls(), 60, "Attack").id });

    it("give starter < typical < strong, and typical is the default", () => {
      const r = base();
      const made = Object.fromEntries(TIERS.map((tier) => [tier, create({ ...r, gear: tier })]));
      const figures = TIERS.map((tier) => damage(made[tier]));
      console.log(
        `gear tiers (${r.className}, level ${r.level}): ${TIERS.map((t, i) => `${t} ${figures[i].toFixed(1)}`).join(", ")}`,
      );
      assert.ok(figures[0] < figures[1] && figures[1] < figures[2], figures.join(" "));
      for (const tier of TIERS) assert.equal(made[tier].gearTier, tier);
      for (const gear of [true, undefined]) {
        const same = create({ ...r, gear });
        assert.equal(same.gearTier, "typical");
        assert.deepEqual(same.gear, made.typical.gear);
        assert.deepEqual(same.stats, made.typical.stats);
      }
      // the three tiers differ in the items, not in the slots
      assert.deepEqual(
        made.starter.gear.map((g) => g.slot),
        made.strong.gear.map((g) => g.slot),
      );
      assert.notDeepEqual(made.starter.gear, made.strong.gear);
    });

    describe("carry elemental resistances", () => {
      const witch = () => classes.find((c) => c.name === "Witch") ?? classes[0];
      const spell = (level) => pick(witch(), level, "Spell");
      const make = (level, gear) => create({ className: witch().name, level, skill: spell(level).id, gear });
      const SLOTS = ["Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring 1", "Ring 2", "Belt"];
      const RESIST = /to (Fire|Cold|Lightning) Resistance$/;
      // the resistance suffixes of the tier's rule (the plan's "resistance" mods); the choice by measurement may add more resistances
      // as defence mods, on armour and also on a focus or shield
      const resistsOf = (b, g) =>
        b.gearPlan
          .find((p) => p.slot === g.slot)
          .mods.filter((m) => m.why === "resistance")
          .map((m) => m.text);

      it("gives a typical build at level 100 positive fire, cold and lightning resistance", () => {
        for (const level of [60, 100]) {
          const b = make(level, "typical");
          console.log(
            `typical ${witch().name} ${level}: fire ${b.stats.FireResist} cold ${b.stats.ColdResist} lightning ${b.stats.LightningResist}`,
          );
          if (level === 100)
            for (const k of ["FireResist", "ColdResist", "LightningResist"]) assert.ok(b.stats[k] > 0, k);
        }
        const s = make(100, "strong");
        console.log(
          `strong ${witch().name} 100: fire ${s.stats.FireResist} cold ${s.stats.ColdResist} lightning ${s.stats.LightningResist}`,
        );
        assert.ok(s.stats.FireResist > 0 && s.stats.ColdResist > 0 && s.stats.LightningResist > 0);
      });

      it("gives the same item texts for the same request", () => {
        assert.deepEqual(make(100, "typical").gear, make(100, "typical").gear);
        assert.deepEqual(make(60, "strong").gear, make(60, "strong").gear);
      });

      it("puts the tier's number of resistance suffixes on armour and jewellery, none on weapons", () => {
        for (const [tier, per] of [
          ["starter", 1],
          ["typical", 1],
          ["strong", 1],
        ]) {
          const b = make(100, tier);
          assert.equal(b.gearResists, per);
          for (const g of b.gear) {
            if (SLOTS.includes(g.slot)) {
              const own = resistsOf(b, g);
              // the last pieces carry one more so that the three elements come out even
              const more = ["Belt"];
              const want = per + (more.includes(g.slot) ? 1 : 0);
              if (own.length !== want) console.log(`${tier} ${g.slot}: ${own.length} of ${want}`);
              assert.equal(own.length, want, `${tier} ${g.slot}: ${g.mods.join(" | ")}`);
              assert.equal(new Set(own.map((m) => m.match(RESIST)[1])).size, own.length, g.slot);
            } else {
              assert.equal(resistsOf(b, g).length, 0, `${tier} ${g.slot}`);
            }
            // never more suffixes than the tier allows: the modifiers a piece carries are at most prefixes + suffixes
            assert.ok(g.mods.length <= 6, `${g.slot}`);
          }
        }
        assert.equal(
          create({ className: witch().name, level: 100, skill: spell(100).id, gear: false }).gearResists,
          0,
        );
      });

      it("takes fire, cold and lightning round without a break from the helmet to the belt", () => {
        const order = ["Fire", "Cold", "Lightning"];
        for (const [tier, per] of [
          ["typical", [1, 1, 1, 1, 1, 1, 1, 2]],
          ["strong", [1, 1, 1, 1, 1, 1, 1, 2]],
        ]) {
          const b = make(100, tier);
          let next = 0;
          SLOTS.forEach((slot, i) => {
            // the mod lines of a piece come in the order of the groups, not of the round
            const want = Array.from({ length: per[i] }, () => order[next++ % 3]).sort(
              (x, y) => order.indexOf(x) - order.indexOf(y),
            );
            const got = resistsOf(
              b,
              b.gear.find((g) => g.slot === slot),
            )
              .map((m) => m.match(RESIST)[1])
              .sort((x, y) => order.indexOf(x) - order.indexOf(y));
            assert.deepEqual(got, want, `${tier} ${slot}`);
          });
        }
        const strong = make(100, "strong");
        const first = resistsOf(
          strong,
          strong.gear.find((g) => g.slot === "Helmet"),
        ).map((m) => m.match(RESIST)[1]);
        assert.deepEqual(first, ["Fire"]);
      });

      it("gives each element the same number of suffixes for every tier at level 100", () => {
        for (const [tier, each] of [
          ["starter", 3],
          ["typical", 3],
          ["strong", 3],
        ]) {
          const b = make(100, tier);
          const all = b.gear.flatMap((g) => resistsOf(b, g).map((m) => m.match(RESIST)[1]));
          for (const e of ["Fire", "Cold", "Lightning"]) {
            assert.equal(all.filter((x) => x === e).length, each, `${tier} ${e}`);
          }
        }
        const t = make(100, "typical");
        assert.equal(t.stats.FireResist, t.stats.ColdResist);
        assert.equal(t.stats.ColdResist, t.stats.LightningResist);
        for (const [level, tier] of [
          [60, "typical"],
          [30, "starter"],
          [100, "strong"],
        ]) {
          const r = make(level, tier);
          console.log(
            `${tier} ${level}: fire ${r.stats.FireResist} cold ${r.stats.ColdResist} lightning ${r.stats.LightningResist}`,
          );
        }
        console.log(
          `typical 100: fire ${t.stats.FireResist} cold ${t.stats.ColdResist} lightning ${t.stats.LightningResist}`,
        );
      });

      it("keeps to the suffix limit of the tier", () => {
        for (const [tier, suffixes, prefixes] of [
          ["starter", 2, 2],
          ["typical", 3, 3],
          ["strong", 3, 3],
        ]) {
          make(100, tier);
          const counts = pob.engine.run("return affixCounts()", "=affixes").split(",");
          assert.ok(counts.length >= 8);
          for (const c of counts) {
            const [slot, pair] = c.split("=");
            const [p, sfx] = pair.split("/").map(Number);
            assert.ok(p <= prefixes && sfx <= suffixes, `${tier} ${slot} ${pair}`);
            if (SLOTS.includes(slot)) assert.ok(sfx >= 1, `${tier} ${slot} ${pair}`);
          }
        }
      });
    });

    it("say no tier without gear, and refuse an unknown one before the build is touched", () => {
      const r = base();
      assert.equal(create({ ...r, gear: false }).gearTier, null);
      const before = create({ ...r, gear: "strong" });
      assert.throws(() => create({ ...r, gear: "legendary" }), /gear must be/);
      assert.throws(() => create({ ...r, gear: 3 }), /gear must be/);
      assert.deepEqual(
        JSON.parse(pob.engine.call("loadBuild", pob.engine.call("exportBuild"))).stats,
        before.stats,
      );
    });

    it("setGearTier keeps the tree and equals a build made with that tier and the same tree", () => {
      const support = pob.engine.run("return firstSupport()", "=support");
      const r = { ...base(), supports: [support] };
      // the path from the class start of the build the test made last (set below, after the build exists)
      let path = [];
      const treeOf = (b) => ({
        className: b.className,
        ascendancyName: b.ascendancyName,
        level: b.level,
        nodes: [...new Set([...b.nodes, ...path])],
        attributeChoices: {},
      });
      for (const [from, to] of [
        ["typical", "strong"],
        ["strong", "starter"],
        ["starter", "typical"],
      ]) {
        const first = create({ ...r, gear: from });
        path = pob.engine.run("return pathFromStart(4)", "=path").split(",").map(Number);
        call("setTree", treeOf(first));
        // the page imports the exported build: the switch has to work on a reloaded one
        pob.engine.call("loadBuild", pob.engine.call("exportBuild"));
        const t0 = performance.now();
        const switched = call("setGearTier", { tier: to });
        const ms = performance.now() - t0;
        console.log(`setGearTier ${from} -> ${to}: ${ms.toFixed(0)} ms`);
        assert.equal(switched.gearTier, to);
        assert.deepEqual([...switched.nodes].sort(), [...treeOf(first).nodes].sort(), "the tree changed");
        assert.equal(switched.level, first.level);
        assert.equal(switched.skillGroups[0].skills.length, first.skillGroups[0].skills.length);
        assert.equal(switched.supports.length, 1);
        // the gear is chosen by measurement on the build as it stands (tree included), so the build to compare with has the same tree
        // when the gear is made: a fresh build with that tree, then the same switch
        const fresh = create({ ...r, gear: to });
        call("setTree", treeOf(fresh));
        pob.engine.call("loadBuild", pob.engine.call("exportBuild"));
        const expected = call("setGearTier", { tier: to });
        assert.deepEqual(switched.gear, expected.gear);
        assert.deepEqual(switched.stats, expected.stats);
        assert.notDeepEqual(switched.stats, first.stats, `${from} and ${to} gave the same numbers`);
      }
    });

    it("setGearTier refuses a build with real items and leaves it unchanged", () => {
      const xml = readFileSync(join(app, "engine", "reference", "mercenary-gemling-1.xml"), "utf8");
      pob.engine.call("loadBuild", xml);
      const before = pob.engine.call("exportBuild");
      const figure = pob.engine.run("return figureNow()", "=figure");
      for (const tier of TIERS) {
        assert.throws(() => call("setGearTier", { tier }), /own items/);
      }
      assert.equal(pob.engine.call("exportBuild"), before);
      assert.equal(pob.engine.run("return figureNow()", "=figure"), figure);
    });

    it("setGearTier refuses a build without assumed gear, and an unknown tier", () => {
      create({ ...base(), gear: false });
      assert.throws(() => call("setGearTier", { tier: "strong" }), /no assumed gear/);
      create({ ...base(), gear: "starter" });
      const before = pob.engine.call("exportBuild");
      assert.throws(() => call("setGearTier", { tier: "mythic" }), /tier must be/);
      assert.throws(() => call("setGearTier", {}), /tier must be/);
      assert.equal(pob.engine.call("exportBuild"), before);
    });
  });

  describe("leaving out support gems", () => {
    const request = () => {
      const cls = classes[0];
      return { className: cls.name, level: 60, skill: pick(cls, 60, "Attack").id, supports: undefined };
    };
    // setSupports lists the items in the order of PoB2's slot table, createBuild in the order it put them on
    const bySlot = (gear) => [...gear].sort((a, b) => a.slot.localeCompare(b.slot));

    it("gives the same supports and numbers as createBuild when nothing is left out", () => {
      const made = create(request());
      assert.ok(made.supports.length > 1);
      assert.ok(made.supports.every((x) => x.id && x.name));
      const again = call("setSupports", { exclude: [] });
      assert.deepEqual(again.supports, made.supports);
      assert.deepEqual(again.stats, made.stats);
      assert.deepEqual(bySlot(again.gear), bySlot(made.gear));
      assert.equal(again.level, made.level);
    });

    it("chooses again without the gem left out, keeps tree, gear and level, and costs", () => {
      const made = create(request());
      const path = pob.engine.run("return pathFromStart(4)", "=path").split(",").map(Number);
      call("setTree", {
        className: made.className,
        ascendancyName: made.ascendancyName,
        level: made.level,
        nodes: [...made.nodes, ...path],
        attributeChoices: {},
      });
      pob.engine.call("loadBuild", pob.engine.call("exportBuild"));
      const left = made.supports[0].id;
      const t0 = performance.now();
      const again = call("setSupports", { exclude: [left] });
      console.log(`setSupports: ${(performance.now() - t0).toFixed(0)} ms`);
      assert.ok(!again.supports.some((x) => x.id === left));
      assert.ok(again.supports.length > 0);
      assert.deepEqual([...again.nodes].sort(), [...made.nodes, ...path].sort());
      assert.deepEqual(bySlot(again.gear), bySlot(made.gear));
      assert.equal(again.level, made.level);
      assert.equal(again.skillGroups[0].skills.length, 1);
      // the choice is the same as the one of a build made with the same supports excluded would be: leaving out nothing
      // brings the first choice back
      const back = call("setSupports", { exclude: [] });
      assert.deepEqual(back.supports, made.supports);
      // the gear tier switch keeps the supports
      assert.deepEqual(
        call("setGearTier", { tier: "strong" }).supports.map((x) => x.id),
        back.supports.map((x) => x.id),
      );
    });

    it("with onlyIfBetter keeps a build as it is when nothing is better, and never lowers the figure", () => {
      // a fresh build, tree empty: the choice is the one createBuild made
      const made = create(request());
      const same = call("setSupports", { exclude: [], onlyIfBetter: true });
      assert.equal(same.changed, false);
      assert.deepEqual(same.supports, made.supports);
      assert.deepEqual(same.stats, made.stats);
      // the exported build holds the same gems
      const reloaded = JSON.parse(pob.engine.call("loadBuild", pob.engine.call("exportBuild")));
      assert.deepEqual(reloaded.stats, made.stats);

      // trees of several sizes, for an attack and a spell: the figure after is never lower; when the gems changed it is higher
      const rows = [];
      for (const gemType of ["Attack", "Spell"]) {
        for (const length of [6, 30]) {
          const cls = classes[0];
          const r = { className: cls.name, level: 60, skill: pick(cls, 60, gemType).id, supports: undefined };
          const first = create(r);
          const path = pob.engine.run(`return pathFromStart(${length})`, "=path").split(",").map(Number);
          const set = call("setTree", {
            className: first.className,
            ascendancyName: first.ascendancyName,
            level: first.level,
            nodes: [...first.nodes, ...path],
            attributeChoices: {},
          });
          pob.engine.call("loadBuild", pob.engine.call("exportBuild"));
          const t0 = performance.now();
          const after = call("setSupports", { exclude: [], onlyIfBetter: true });
          const ms = performance.now() - t0;
          const figureBefore = Math.max(set.stats.TotalDPS ?? 0, set.stats.CombinedDPS ?? 0);
          const figureAfter = damage(after);
          const where = `${gemType} with ${length} nodes`;
          assert.ok(figureAfter >= figureBefore, `${where}: ${figureAfter} is lower than ${figureBefore}`);
          if (after.changed) {
            assert.ok(figureAfter > figureBefore, `${where}: changed without a gain`);
            assert.notDeepEqual(
              after.supports.map((x) => x.id),
              first.supports.map((x) => x.id),
              where,
            );
          } else {
            assert.deepEqual(after.supports, first.supports, where);
            assert.deepEqual(after.stats, set.stats, where);
          }
          rows.push(
            `${where}: ${after.changed ? "changed" : "kept"}, ${figureBefore.toFixed(1)} -> ${figureAfter.toFixed(1)}, ${ms.toFixed(0)} ms`,
          );
        }
      }
      console.log(`setSupports onlyIfBetter\n${rows.join("\n")}`);
    });

    it("with onlyIfBetter takes the new choice when it is better, and says so", () => {
      // a build whose gems are poor (one that supports nothing here), so the greedy choice is the better one
      const support = pob.engine.run("return firstSupport()", "=support");
      const poor = create({ ...request(), supports: [support] });
      const better = call("setSupports", { exclude: [], onlyIfBetter: true });
      assert.equal(better.changed, true);
      assert.ok(damage(better) > damage(poor), `${damage(better)} is not above ${damage(poor)}`);
      assert.ok(better.supports.length > 0);
      // asking again changes nothing
      const again = call("setSupports", { exclude: [], onlyIfBetter: true });
      assert.equal(again.changed, false);
      assert.deepEqual(again.supports, better.supports);
      assert.deepEqual(again.stats, better.stats);
    });

    it("with onlyIfBetter never puts back a gem that is left out, whatever the figures say", () => {
      const r = request();
      const made = create(r);
      // leave out every gem the choice made: the best of the rest cannot beat it, and still none of them may come back
      const exclude = made.supports.map((x) => x.id);
      const forced = call("setSupports", { exclude, onlyIfBetter: true });
      assert.equal(forced.changed, true);
      assert.ok(!forced.supports.some((x) => exclude.includes(x.id)));
      // without the option the choice is the same
      const other = call("setSupports", { exclude });
      assert.deepEqual(other.supports, forced.supports);
      assert.ok(!("changed" in other));
    });

    it("refuses a build with real items and an unknown id, and changes nothing", () => {
      const xml = readFileSync(join(app, "engine", "reference", "mercenary-gemling-1.xml"), "utf8");
      pob.engine.call("loadBuild", xml);
      const real = pob.engine.call("exportBuild");
      assert.throws(() => call("setSupports", { exclude: [] }), /own items/);
      assert.equal(pob.engine.call("exportBuild"), real);
      const made = create(request());
      const before = pob.engine.call("exportBuild");
      assert.throws(() => call("setSupports", { exclude: ["no such gem"] }), /unknown support gem/);
      assert.throws(() => call("setSupports", { exclude: [request().skill] }), /not a support gem/);
      assert.equal(pob.engine.call("exportBuild"), before);
      assert.ok(made.supports.length > 0);
      create({ ...request(), gear: false });
      assert.throws(() => call("setSupports", { exclude: [] }), /no assumed gear/);
    });
  });

  describe("cost", () => {
    it("measures createBuild and the memory over ten calls", () => {
      const cls = classes[0];
      const r = { className: cls.name, level: 60, skill: pick(cls, 60, "Attack").id };
      for (let i = 0; i < 3; i++) create(r);
      pob.engine.run("collectgarbage() collectgarbage()", "=gc");
      const before = { wasm: pob.engine.memoryBytes(), lua: pob.engine.luaKb() };
      const times = [];
      for (let i = 0; i < 10; i++) {
        const t0 = performance.now();
        create(r);
        times.push(performance.now() - t0);
      }
      pob.engine.run("collectgarbage() collectgarbage()", "=gc");
      const after = { wasm: pob.engine.memoryBytes(), lua: pob.engine.luaKb() };
      const mb = (n) => (n / 1048576).toFixed(0);
      console.log(
        `createBuild with gear: ${(times.reduce((a, b) => a + b) / times.length).toFixed(0)} ms mean, ${Math.min(...times).toFixed(0)} to ${Math.max(...times).toFixed(0)} ms; wasm memory ${mb(before.wasm)} MB before, ${mb(after.wasm)} MB after ten calls; lua heap after a full collection ${(before.lua / 1024).toFixed(0)} MB before, ${(after.lua / 1024).toFixed(0)} MB after`,
      );
    });
  });
});

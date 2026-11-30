// Tests of listSkills and createBuild (a build from nothing) on the WebAssembly engine under Node, against PoB2's own tables.
// Classes and skills come from the engine's answers; nothing of the game's data is written down here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

export const here = dirname(fileURLToPath(import.meta.url));
export const app = join(here, "..", "..");
export const clone = process.env.POB2_CLONE;

// The classes of the tree with their base attributes, one per line "name,str,dex,int,ascendancy;ascendancy...", and a
// connected path of plain nodes of the given length from the class start (for the setTree and evaluate checks).
export const HELPERS = `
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

export const ATTRIBUTES = ["str", "dex", "int"];
export const stats = (b) => b.stats;
export const damage = (b) => Math.max(b.stats.TotalDPS ?? 0, b.stats.CombinedDPS ?? 0);
export const LEVELS = [1, 20, 50, 90];

// The engine starts once per test file, here at the top level of the module (node runs every test file in its own process).
// Without POB2_CLONE nothing starts and the suites skip themselves.
let started;
if (clone) {
  const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
  ({ pob: started } = await pobEngine({ clone, manifest }));
  started.engine.run(HELPERS, "=helpers");
}
export const pob = started;
const t0 = performance.now();
export const skills = pob ? JSON.parse(pob.engine.call("listSkills")) : [];
const t1 = performance.now();
export const usableIds = pob ? new Set(JSON.parse(pob.engine.call("usableSkills")).ids) : new Set();
if (pob) {
  console.log(
    `usableSkills: ${usableIds.size} of ${skills.length}, ${((performance.now() - t1) / 1000).toFixed(1)} s`,
  );
  console.log(`listSkills: ${skills.length} skills, ${(performance.now() - t0).toFixed(0)} ms`);
}
export const classes = pob
  ? pob.engine
      .run("return classList()", "=classes")
      .split("\n")
      .map((line) => {
        const [name, str, dex, int, asc] = line.split(",");
        return { name, str: +str, dex: +dex, int: +int, ascendancies: asc ? asc.split(";") : [] };
      })
  : [];

// without support gems unless a test asks for them (choosing supports costs seconds per build)
export const create = (request) =>
  JSON.parse(pob.engine.call("createBuild", JSON.stringify({ supports: 0, ...request })));
export const call = (name, request) => JSON.parse(pob.engine.call(name, JSON.stringify(request)));
// The answers of the builds that tests only read (the same request gives the same answer, as the tests below assert): a build
// with gear costs about two seconds, and the shield test and the test of every usable skill make the same ones at level 60.
// A test that reads the engine's state after the call (items, requirements, main skill) makes its build with `create`.
const answers = new Map();
const answerKey = (r) =>
  JSON.stringify(
    Object.entries({ supports: 0, ...r, gear: r.gear ?? true }).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
export const remember = (r, answer) => {
  answers.set(answerKey(r), answer);
  return answer;
};
export const createOnce = (r) => answers.get(answerKey(r)) ?? remember(r, create(r));

// The first skill of the kind (by name) that can be used at the level, fits the class's main attribute and the level and is a plain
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
export const pick = (cls, level, gemType) => {
  const plain = skills
    .filter((s) => s.gemType === gemType && s.minLevel <= level && !s.tags.some((t) => UTILITY.includes(t)))
    .sort((a, b) => a.name.localeCompare(b.name));
  // a skill of the class's main attribute; a class without one for the kind (a dexterity class has no plain spell) takes any
  const fits = plain.filter(
    (s) => s.attribute === null || cls[s.attribute] === Math.max(cls.str, cls.dex, cls.int),
  );
  return (fits.length > 0 ? fits : plain)[0];
};

// Half `half` (0 or 1) of a list: every second element, so that both halves hold the same kinds of skills.

export const SKIP = !clone && "POB2_CLONE is not set";

// Half `half` (0 or 1) of a list: every second element, so that both halves hold the same kinds of skills.
export const halfOf = (list, half) => list.filter((_, i) => i % 2 === half);

// The shield test of one character level and one half of the skill list (the list is long: a build with gear costs about two
// seconds, so the test is split over several files, each assertion kept as it was).
export function shieldTests(levels, half, name) {
  describe(`skills that need a shield (${name})`, { skip: SKIP }, () => {
    const cls = () => classes[0];
    const request = (skill, level, gear = true) => ({ className: cls().name, level, skill: skill.id, gear });
    const make = (skill, level, gear = true) => create(request(skill, level, gear));

    it(`are enabled with a shield for every skill of the list (${name})`, () => {
      // the skills the engine says are disabled without gear because of a shield
      const shieldSkills = skills.filter((s) => /shield/i.test(make(s, 60, false).skillDisabled ?? ""));
      assert.ok(shieldSkills.length > 0);
      for (const level of levels) {
        for (const skill of halfOf(skills, half)) {
          // a skill that cannot be used yet at this level says so (see skill-first-level.test.mjs)
          if (skill.minLevel > level) continue;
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
  });
}

// The minion and totem test of every usable skill at level 60 for one half of the list; it reuses the answers the shield test
// of level 60 made in the same file.
export function figureTests(half, name) {
  describe(`minion and totem skills (${name})`, { skip: SKIP }, () => {
    it(`gives every usable skill a figure above 0 at level 60, and every minion skill fits the spirit (${name})`, () => {
      const cls = classes[0];
      const missing = [];
      // the half is taken from the whole list, as in shieldTests, so that the answers of that test are found
      for (const skill of halfOf(skills, half).filter((s) => usableIds.has(s.id) && s.minLevel <= 60)) {
        const b = createOnce({ className: cls.name, level: 60, skill: skill.id });
        if (!(damage(b) > 0)) missing.push(skill.name);
        if (skill.tags.includes("minion")) {
          assert.ok(b.stats.SpiritUnreserved >= 0, `${skill.name} reserves more spirit than the build has`);
        }
      }
      assert.deepEqual(missing, []);
    });
  });
}

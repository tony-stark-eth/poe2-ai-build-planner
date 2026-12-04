// A smoke test of our engine code against any state of Path of Building 2, for the check on the head of the fork's
// `planner` branch (.github/workflows/sync-pob2-fork.yml, job engine-on-head). It asserts shapes and "a number above 0",
// never a value or a name, so that it passes on whatever the game data are as long as our code still works with PoB2.
// Every step is its own test, named after the command and the class, so that a failure says which command broke where.
// The manifest in src/engine/pob-manifest.json must be the one made for the clone (engine/make-manifest.sh).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { bareEngine, pobEngine } from "../node/load.mjs";
import { DRIVER, sweepClone } from "./sweep.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

// A connected path of plain nodes from the class start (as the other engine tests use it), after createBuild.
const HELPERS = `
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
`;

// The item a slot holds, in the game's copy format, made from what the build holds (no name and no line is written here).
const CLIPBOARD = `
function clipboardOf(slotName, title)
  local control = build.itemsTab.slots[slotName]
  local item = build.itemsTab.items[control.selItemId]
  local function ranged(modLine)
    local scalar = modLine.displayValueScalar and (modLine.valueScalar or 1) * modLine.displayValueScalar or modLine.valueScalar
    return itemLib.applyRange(modLine.line, modLine.range or main.defaultItemAffixQuality, scalar, modLine.corruptedRange) or modLine.line
  end
  local out = { "Item Class: " .. item.base.type, "Rarity: Rare", title, item.baseName, "--------" }
  if (item.quality or 0) > 0 then out[#out + 1] = "Quality: +" .. item.quality .. "%"; out[#out + 1] = "--------" end
  out[#out + 1] = "Requires: Level " .. (item.requirements.level or 1)
  out[#out + 1] = "--------"
  out[#out + 1] = "Item Level: " .. (item.itemLevel or 1)
  out[#out + 1] = "--------"
  for _, modLine in ipairs(item.implicitModLines or {}) do
    if item:CheckModLineVariant(modLine) then out[#out + 1] = ranged(modLine) .. " (implicit)" end
  end
  out[#out + 1] = "--------"
  for _, modLine in ipairs(item.explicitModLines or {}) do
    if item:CheckModLineVariant(modLine) then out[#out + 1] = ranged(modLine) end
  end
  return table.concat(out, "\\n")
end
`;

const LEVEL = 20;
const TRIES = 5; // skills tried per class before createBuild counts as broken
const CHUNK = 40; // skills asked of usableSkills

const isNumber = (v) => typeof v === "number" && Number.isFinite(v);
const damage = (b) => Math.max(b.stats?.TotalDPS ?? 0, b.stats?.CombinedDPS ?? 0);

describe("our engine on the PoB2 clone", { skip: !clone && "POB2_CLONE is not set" }, () => {
  describe("every Lua file compiles", () => {
    it("after translation", async () => {
      const engine = await bareEngine();
      engine.module.FS.mkdir("/t");
      engine.run(DRIVER, "=driver");
      const { rows } = sweepClone(engine, clone);
      assert.ok(rows.length > 100, `only ${rows.length} files found`);
      const failures = rows.filter(([, status]) => status !== "ok" && !status.startsWith("FAIL changed"));
      assert.deepEqual(
        failures.map(([path, status]) => `${path}: ${status}`),
        [],
      );
    });
  });

  describe("the commands", () => {
    let pob;
    let rules;
    let skills = [];
    let usable = [];
    const call = (name, request) =>
      JSON.parse(pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request)));

    before(async () => {
      const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
      ({ pob } = await pobEngine({ clone, manifest }));
      pob.engine.run(HELPERS, "=helpers");
      pob.engine.run(CLIPBOARD, "=clipboard");
    });

    it("rules answers and names classes", () => {
      rules = call("rules");
      assert.equal(typeof rules.gameVersion?.source, "string");
      const classes = rules.classes?.entries;
      assert.ok(Array.isArray(classes) && classes.length > 0, "no classes");
      for (const c of classes) {
        assert.equal(typeof c.name, "string");
        assert.ok(c.name.length > 0);
        assert.ok(Array.isArray(c.ascendancies));
      }
    });

    it("listSkills is not empty", () => {
      skills = call("listSkills");
      assert.ok(Array.isArray(skills) && skills.length > 0, "no skills");
      for (const s of skills.slice(0, 20)) {
        assert.equal(typeof s.id, "string");
        assert.equal(typeof s.name, "string");
        assert.ok(isNumber(s.minLevel));
      }
    });

    it("usableSkills answers for a chunk", () => {
      const early = skills
        .filter((s) => (s.gemType === "Attack" || s.gemType === "Spell") && s.minLevel <= LEVEL)
        .sort((a, b) => a.minLevel - b.minLevel || a.name.localeCompare(b.name))
        .slice(0, CHUNK);
      assert.ok(early.length > 0, `no attack or spell skill that a level ${LEVEL} character can use`);
      const answer = call("usableSkills", { ids: early.map((s) => s.id) });
      assert.ok(Array.isArray(answer.ids));
      const known = new Set(early.map((s) => s.id));
      assert.ok(
        answer.ids.every((id) => known.has(id)),
        "an id that was not asked for",
      );
      usable = early.filter((s) => answer.ids.includes(s.id));
      assert.ok(usable.length > 0, `none of ${early.length} skills gives a damage figure`);
    });

    // The steps for one class, one after the other on the engine's one build, each a subtest named after the command and
    // the class. A step whose build is missing is skipped with the reason, so that the failure of createBuild is listed.
    it("every class, step by step", async (outer) => {
      const classes = rules?.classes?.entries ?? [];
      assert.ok(classes.length > 0, "no classes (see rules)");
      for (const cls of classes) {
        const state = {};
        const step = (command, fn) =>
          outer.test(`${command} ${cls.name}`, async (t) => {
            if (command !== "createBuild" && !state.build) return t.skip("createBuild failed for this class");
            await fn(t, state);
          });
        await step("createBuild", async () => {
          const ascendancyName = cls.ascendancies[0]?.name;
          const attribute = Math.max(cls.str, cls.dex, cls.int);
          const order = [
            ...usable.filter((s) => s.attribute === null || cls[s.attribute] === attribute),
            ...usable.filter((s) => !(s.attribute === null || cls[s.attribute] === attribute)),
          ].slice(0, TRIES);
          assert.ok(order.length > 0, "no usable skill");
          const problems = [];
          for (const skill of order) {
            const request = {
              className: cls.name,
              ascendancyName,
              level: LEVEL,
              skill: skill.id,
              companions: true,
            };
            const b = call("createBuild", request);
            if (b.skillDisabled !== null || !(damage(b) > 0)) {
              problems.push(`${skill.id}: ${b.skillDisabled ?? "no damage figure"}`);
              continue;
            }
            assert.equal(b.className, cls.name);
            assert.equal(b.level, LEVEL);
            assert.ok(isNumber(b.stats.Life) && b.stats.Life > 0, "no life");
            // derived from PoB2's Missing<Element>Resist: a rename there makes these null and shows here
            for (const e of ["Fire", "Cold", "Lightning", "Chaos"])
              assert.ok(isNumber(b.stats[`${e}ResistMax`]), `no ${e}ResistMax (a rename in PoB2?)`);
            assert.ok(Array.isArray(b.gear) && b.gear.length > 0, "no gear");
            assert.ok(Array.isArray(b.supports), "supports is not a list");
            assert.ok(Array.isArray(b.companions), "companions is not a list");
            assert.ok(Array.isArray(b.nodes) && b.nodes.length > 0, "no nodes");
            const path = pob.engine
              .run("return pathFromStart(12)", "=path")
              .split(",")
              .filter(Boolean)
              .map(Number);
            Object.assign(state, { build: b, skill, path, ascendancyName });
            return;
          }
          assert.fail(`no skill of ${order.length} tried gives a working build: ${problems.join("; ")}`);
        });

        await step("describe", (_t, s) => {
          const use = s.build.skillUse;
          assert.ok(use && typeof use === "object", "skillUse is missing");
          assert.ok(Array.isArray(use.reach), "skillUse.reach");
          assert.ok(Array.isArray(use.needs), "skillUse.needs");
          assert.ok(use.castTime === null || isNumber(use.castTime), "skillUse.castTime");
          assert.ok(use.cooldown === null || isNumber(use.cooldown), "skillUse.cooldown");
          assert.ok(use.description === null || typeof use.description === "string", "skillUse.description");
        });

        await step("checkItem", (_t, s) => {
          call("createBuild", {
            className: cls.name,
            ascendancyName: s.ascendancyName,
            level: LEVEL,
            skill: s.skill.id,
            supports: 0,
            gear: true,
          });
          const text = pob.engine.run('return clipboardOf("Ring 1", "Tester")', "=clip");
          const answer = call("checkItem", { text, slot: "Ring 1" });
          assert.equal(typeof answer.item?.name, "string");
          assert.equal(typeof answer.ownItems, "boolean");
          assert.ok(Array.isArray(answer.slots) && answer.slots.length === 1, "no block for Ring 1");
          const block = answer.slots[0];
          assert.equal(block.slot, "Ring 1");
          assert.ok(isNumber(block.before?.Life) && isNumber(block.after?.Life), "no life in a block");
          assert.ok(Array.isArray(block.resistancesBefore) && Array.isArray(block.resistancesAfter));
          assert.ok(isNumber(block.levelRequirement) && isNumber(block.characterLevel));
          assert.ok(Array.isArray(block.unmetAttributes) && Array.isArray(block.notCalculated));
          assert.equal(typeof block.twoHandedOffhand, "boolean");
          assert.equal(typeof block.quiverOff, "boolean");
        });

        await step("checkpoint", (_t, s) => {
          assert.ok(s.path.length >= 3, `the tree path is only ${s.path.length} nodes long`);
          const tree = {
            className: cls.name,
            ascendancyName: s.ascendancyName,
            level: LEVEL,
            nodes: s.path,
            attributeChoices: {},
          };
          const answer = call("checkpoint", { level: LEVEL, tree, tier: "typical", exclude: [] });
          assert.equal(answer.level, LEVEL);
          assert.deepEqual(answer.unknownNodes, []);
          assert.ok(isNumber(answer.stats.Life) && answer.stats.Life > 0, "no life");
          assert.ok(isNumber(answer.counted.used) && answer.counted.used > 0, "no passive points counted");
          assert.ok(Array.isArray(answer.supports));
        });

        await step("nodePower", (_t, s) => {
          // the checkpoint above left a partial tree on the build: calculate on the made build again
          call("createBuild", {
            className: cls.name,
            ascendancyName: s.ascendancyName,
            level: LEVEL,
            skill: s.skill.id,
            supports: 0,
          });
          const power = call("nodePower", { stat: "Life", nodeIds: s.path.slice(0, 6), attributes: false });
          assert.ok(isNumber(power.base?.Life) && power.base.Life > 0, "no base figure");
          assert.equal(typeof power.power, "object");
          assert.ok(Object.keys(power.power).length > 0, "no node has a power");
          for (const v of Object.values(power.power)) assert.ok(v === null || isNumber(v));
        });

        await step("evaluate", (_t, s) => {
          const answer = call("evaluate", { add: [s.path[0]], remove: [] });
          assert.ok(isNumber(answer.stats?.Life) && answer.stats.Life > 0, "no life");
        });

        await step("setTree", (_t, s) => {
          const answer = call("setTree", {
            className: cls.name,
            ascendancyName: s.ascendancyName,
            level: LEVEL,
            nodes: s.path,
            attributeChoices: {},
          });
          assert.deepEqual(answer.unknownNodes, []);
          assert.ok(isNumber(answer.stats?.Life) && answer.stats.Life > 0, "no life");
          assert.ok(answer.points && typeof answer.points === "object", "no point count");
        });

        await step("exportGameFile", () => {
          const file = call("exportGameFile", "");
          assert.equal(typeof file.fileName, "string");
          assert.ok(file.fileName.length > 0);
          const parsed = JSON.parse(file.json);
          assert.ok(parsed && typeof parsed === "object");
          assert.ok(Array.isArray(parsed.passives) && parsed.passives.length > 0, "no passives in the file");
        });
      }
    });
  });
});

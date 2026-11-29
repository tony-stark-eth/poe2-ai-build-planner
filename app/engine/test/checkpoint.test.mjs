// Tests of the command checkpoint on the WebAssembly engine under Node: a made build as it would be at a level with a partial
// tree. Classes, skills and trees come from the engine's own answers; nothing of the game's data is written down here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const reference = join(app, "engine", "reference");
const clone = process.env.POB2_CLONE;

// a connected path of plain nodes of the given length from the class start, and the character level every equipped item needs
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
function itemRequirements()
  local out = {}
  for slot, control in pairs(build.itemsTab.slots) do
    local item = build.itemsTab.items[control.selItemId]
    if item then out[#out + 1] = tonumber(item.requirements.level) or 0 end
  end
  table.sort(out)
  return table.concat(out, ",")
end
`;

describe("checkpoint", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let cls;
  let skill;
  let skillLevels;
  const call = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));

  // a made build at level 100 with an ascendancy and the skill's typical supports
  const made = () =>
    call("createBuild", {
      className: cls.name,
      ascendancyName: cls.ascendancies[0].name,
      level: 100,
      skill: skill.id,
    });
  const treeOf = (length) => ({
    className: cls.name,
    ascendancyName: cls.ascendancies[0].name,
    level: 100,
    nodes: pob.engine.run(`return pathFromStart(${length})`, "=path").split(",").filter(Boolean).map(Number),
    attributeChoices: {},
  });
  const request = (level, nodes = 12) => ({ level, tree: treeOf(nodes), tier: "typical", exclude: [] });

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
    cls = JSON.parse(pob.engine.call("rules")).classes.entries[0];
    const skills = JSON.parse(pob.engine.call("listSkills"));
    skill = skills.find((s) => s.gemType === "Spell" && s.minLevel <= 1);
    skillLevels = JSON.parse(call("skillRules", { skill: skill.id })).levels;
  });

  // the highest gem level whose requirement the character level meets (the first level when none does)
  const gemLevelAt = (level) => {
    const fits = skillLevels.filter((l) => l.characterLevel <= level);
    return (fits.at(-1) ?? skillLevels[0]).gemLevel;
  };

  describe("on a made build", () => {
    for (const level of [1, 31, 100]) {
      it(`at level ${level}: gem level, supports and gear fit the level`, () => {
        made();
        const answer = JSON.parse(call("checkpoint", request(level)));
        assert.equal(answer.level, level);
        assert.equal(answer.gemLevel, gemLevelAt(level));
        assert.equal(answer.gearTier, "typical");
        assert.deepEqual(answer.unknownNodes, []);
        assert.equal(answer.counted.used, 12, "PoB2 counts the 12 nodes of the tree");
        assert.ok(answer.counted.max >= answer.counted.used);
        // the gear is made for the level: no item needs more
        const needs = pob.engine
          .run("return itemRequirements()", "=req")
          .split(",")
          .filter(Boolean)
          .map(Number);
        assert.ok(needs.length > 0);
        assert.ok(Math.max(...needs) <= level, `items need ${needs}`);
        // as many supports as createBuild chooses at that level
        const fresh = JSON.parse(call("createBuild", { className: cls.name, level, skill: skill.id }));
        assert.equal(answer.supports.length, fresh.supports.length, `level ${level}`);
        assert.ok(answer.stats.Life > 0);
      });
    }

    it("gives the same text twice, each time from a fresh createBuild", () => {
      made();
      const first = call("checkpoint", request(31));
      made();
      assert.equal(call("checkpoint", request(31)), first);
    });

    it("answers a checkpoint after another as it would alone (the rule the pool follows)", () => {
      made();
      const alone = call("checkpoint", request(31));
      made();
      call("checkpoint", request(100, 20));
      call("checkpoint", request(45, 8));
      assert.equal(call("checkpoint", request(31)), alone);
    });

    it("refuses before anything changes: bad level, tier, gem id, class", () => {
      made();
      const before = pob.engine.call("exportBuild");
      assert.throws(() => call("checkpoint", { ...request(31), level: 0 }), /level must be/);
      assert.throws(() => call("checkpoint", { ...request(31), level: 101 }), /level must be/);
      assert.throws(() => call("checkpoint", { ...request(31), level: 3.5 }), /level must be/);
      assert.throws(() => call("checkpoint", { ...request(31), tier: "best" }), /tier must be/);
      assert.throws(
        () => call("checkpoint", { ...request(31), exclude: ["NoSuchGem"] }),
        /unknown support gem/,
      );
      assert.throws(() => call("checkpoint", { ...request(31), exclude: [skill.id] }), /not a support gem/);
      assert.throws(
        () => call("checkpoint", { ...request(31), tree: { ...request(31).tree, className: "NoSuchClass" } }),
        /unknown class/,
      );
      assert.throws(
        () =>
          call("checkpoint", {
            ...request(31),
            tree: { ...request(31).tree, attributeChoices: { 1: "luck" } },
          }),
        /unknown attribute/,
      );
      assert.equal(pob.engine.call("exportBuild"), before);
    });

    it("leaves the excluded support gems out", () => {
      made();
      const plain = JSON.parse(call("checkpoint", request(100)));
      assert.ok(plain.supports.length > 0);
      const gone = plain.supports[0].id;
      made();
      const without = JSON.parse(call("checkpoint", { ...request(100), exclude: [gone] }));
      assert.ok(!without.supports.some((s) => s.id === gone));
    });
  });

  describe("resistance penalty", () => {
    const at = (extra = {}) => JSON.parse(call("checkpoint", { ...request(15), ...extra }));
    const fresh = (extra) => {
      made();
      return at(extra);
    };

    it("moves fire, cold and lightning resistance by the difference, chaos stays", () => {
      const none = fresh({ resistancePenalty: 0 });
      const endgame = fresh({ resistancePenalty: -60 });
      assert.equal(none.resistancePenalty, 0);
      assert.equal(endgame.resistancePenalty, -60);
      // the assumed gear carries resistances, so a figure at the cap (75) lost less than the whole difference
      for (const key of ["FireResist", "ColdResist", "LightningResist"]) {
        const diff = none.stats[key] - endgame.stats[key];
        // the gear is chosen on the build with its penalty (the measurement adds a resistance mod where it raises the hit points),
        // so the difference is no longer the penalty or less: the penalty still lowers every resistance
        assert.ok(diff > 0, `${key} ${diff}`);
      }
      // the gear is chosen by measurement on the build with that penalty, so the choice (a chaos resistance suffix among the
      // defence mods) can differ between the two answers: chaos is not moved by the penalty itself, which would be 60
      assert.ok(
        Math.abs(none.stats.ChaosResist - endgame.stats.ChaosResist) < 60,
        "chaos is not moved by the penalty",
      );
      console.log(
        `level 15 resistances at 0 / -60: fire ${none.stats.FireResist} / ${endgame.stats.FireResist}, cold ${none.stats.ColdResist} / ${endgame.stats.ColdResist}, lightning ${none.stats.LightningResist} / ${endgame.stats.LightningResist}, chaos ${none.stats.ChaosResist} / ${endgame.stats.ChaosResist}`,
      );
    });

    it("without the field the answer is the one with PoB2's default (-60)", () => {
      const plain = fresh();
      assert.equal(plain.resistancePenalty, -60);
      assert.deepEqual(plain, fresh({ resistancePenalty: -60 }));
    });

    it("refuses a value outside PoB2's list and names the allowed ones", () => {
      made();
      assert.throws(
        () => call("checkpoint", { ...request(15), resistancePenalty: -5 }),
        /one of 0, -10, -20, -30, -40, -50, -60/,
      );
      assert.throws(
        () => call("checkpoint", { ...request(15), resistancePenalty: "0" }),
        /resistancePenalty must be one of/,
      );
    });

    it("a checkpoint without the field after one with it is as on a fresh engine", () => {
      made();
      const alone = call("checkpoint", request(15));
      made();
      call("checkpoint", { ...request(15), resistancePenalty: 0 });
      made();
      assert.equal(call("checkpoint", request(15)), alone);
      // and without a new createBuild between
      call("checkpoint", { ...request(15), resistancePenalty: -20 });
      assert.equal(call("checkpoint", request(15)), alone);
    });
  });

  describe("on a loaded build", () => {
    it("refuses a build createBuild did not make and leaves its numbers as they were", () => {
      const xml = readFileSync(join(reference, "druid-oracle.xml"), "utf8");
      const loaded = JSON.parse(pob.engine.call("loadBuild", xml));
      const exported = pob.engine.call("exportBuild");
      assert.throws(() => call("checkpoint", request(31)), /own items|no assumed gear/);
      assert.equal(pob.engine.call("exportBuild"), exported);
      const again = JSON.parse(pob.engine.call("loadBuild", xml));
      assert.deepEqual(again.stats, loaded.stats);
    });
  });

  it("measures a checkpoint at levels 15, 45 and 100", () => {
    for (const level of [15, 45, 100]) {
      made();
      const t0 = performance.now();
      call("checkpoint", request(level, 20));
      console.log(`checkpoint at level ${level}: ${(performance.now() - t0).toFixed(0)} ms`);
    }
  });
});

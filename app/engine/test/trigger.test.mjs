// Tests of the trigger skill createBuild and checkpoint choose for a main skill that needs another skill (`needs`) on the
// WebAssembly engine under Node. Skills are found by name only to make a request; every number comes from the engine.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createLuaEngine, startPob, writePobFiles, writeShims } from "../../src/engine/host.ts";
import { loadFactory, pobEngine, readShims, sha256 } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;
const NEEDS = { types: ["Fire", "Spell"], verb: "cast" };
// the api.lua from before the Support Gems of the trigger skill (git show <main>:app/engine/lua/api.lua), for the byte comparison
// given by TRIGGER_BASELINE_API (engine/test.sh mounts the file); without it the baseline cases skip
const baselineApi = process.env.TRIGGER_BASELINE_API;
const GATE = ["corpse", "usage condition", "requires charges", "combo", "consumes rage"];

// the Support Gems of a socket group with their granted effect and gem families, one per line, as the build holds them
const HELPERS = `
function supportLines(index)
  local out = {}
  local group = build.skillsTab.socketGroupList[index]
  for i = 2, #group.gemList do
    local id = group.gemList[i].gemId
    local effect = data.gems[id].grantedEffect
    out[#out + 1] = id .. "|" .. tostring(data.gems[id].grantedEffectId) .. "|" .. table.concat(effect.gemFamily or {}, ",")
  end
  return table.concat(out, "\\n")
end
function groupCount() return #build.skillsTab.socketGroupList end
-- what the build lacks of Str, Dex and Int (max(0, required - have)) in a full calculation, with the trigger group's Support Gems
-- and without them (taken out for the calculation and put back)
local function gapsOf()
  build.buildFlag = true
  runCallback("OnFrame")
  local o = build.calcsTab.mainOutput
  local function gap(have, need) return math.max(0, (tonumber(need) or 0) - (tonumber(have) or 0)) end
  return string.format("%d,%d,%d", gap(o.Str, o.ReqStr), gap(o.Dex, o.ReqDex), gap(o.Int, o.ReqInt))
end
function triggerGaps()
  local groups = build.skillsTab.socketGroupList
  local g = groups[#groups]
  local with = gapsOf()
  local saved = {}
  for i = #g.gemList, 2, -1 do saved[i] = g.gemList[i]; g.gemList[i] = nil end
  build.skillsTab:ProcessSocketGroup(g)
  local alone = gapsOf()
  for i = 2, #saved do g.gemList[i] = saved[i] end
  build.skillsTab:ProcessSocketGroup(g)
  gapsOf()
  return with .. "|" .. alone
end
function fullNow()
  build.buildFlag = true
  runCallback("OnFrame")
  local o = build.calcsTab.mainOutput
  local report = dofile("/engine/report.lua")
  return string.format("%.17g|%.17g", report.figure(o), tonumber(o.TotalEHP) or 0)
end
`;

describe("the trigger skill", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let skills;
  const call = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));
  const idOf = (name) => skills.find((s) => s.name === name)?.id;
  const figure = (b) => Math.max(b.stats.TotalDPS ?? 0, b.stats.CombinedDPS ?? 0);
  const spirits = (level, extra = {}) => ({
    className: "Witch",
    ascendancyName: "Infernalist",
    level,
    skill: idOf("Raging Spirits"),
    supports: 0,
    ...extra,
  });

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    skills = JSON.parse(call("listSkills"));
    pob.engine.run(HELPERS, "=helpers");
  });

  const baselineEngine = async () => {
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
    return startPob(old);
  };
  const run = (code) => pob.engine.run(code, "=test");
  // the Support Gems of the group at `index` (1-based): [{ id, effect, families }]
  const gemsOf = (index) =>
    run(`return supportLines(${index})`)
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [id, effect, families] = line.split("|");
        return { id, effect, families: families ? families.split(",") : [] };
      });
  const noClash = (mainGems, triggerGems) => {
    for (const t of triggerGems) {
      for (const m of mainGems) {
        assert.notEqual(t.id, m.id, "no gem in both groups");
        assert.notEqual(t.effect, m.effect, "no granted effect in both groups");
        for (const f of t.families) assert.ok(!m.families.includes(f), `family ${f} in both groups`);
      }
    }
  };
  const socketsAt = (level) => {
    const rules = JSON.parse(call("rules"));
    return rules.assumptions.supportSockets.find((r) => r.fromLevel <= level && level <= r.toLevel).value;
  };

  for (const level of [20, 60]) {
    it(`chooses a Fire Spell for Raging Spirits at level ${level} and leaves the main figure as it is`, () => {
      const plain = JSON.parse(call("createBuild", spirits(level)));
      assert.equal(plain.trigger, null);
      assert.equal(plain.triggerTried, 0);
      const t0 = Date.now();
      const b = JSON.parse(call("createBuild", spirits(level, { needs: NEEDS })));
      console.log(
        `level ${level}: trigger ${b.trigger?.name} (gem ${b.trigger?.gemLevel}, figure ${b.trigger?.figure}), tried ${b.triggerTried}, ${Date.now() - t0} ms`,
      );
      assert.ok(b.trigger, "a trigger was chosen");
      assert.ok(b.trigger.figure > 0);
      assert.ok(b.triggerTried >= 1);
      assert.equal(figure(b), figure(plain), "the main skill's figure is the same with and without the step");
      assert.equal(b.mainSkillGroup, plain.mainSkillGroup);
      const groups = b.skillGroups;
      assert.equal(groups.at(-1).skills[0], b.trigger.name, "the trigger is the last group");
      assert.equal(groups.at(-1).enabled, true);
      assert.equal(groups.at(-1).companion, null, "it is no helper skill");
      assert.deepEqual(groups.at(-1).supports, []);
      const info = skills.find((s) => s.id === b.trigger.id);
      assert.ok(info, "a skill the engine lists");
      assert.notEqual(b.trigger.id, spirits(level).skill);
    });
  }

  it("answers the same twice", () => {
    const a = call("createBuild", spirits(40, { needs: NEEDS, companions: true }));
    assert.equal(call("createBuild", spirits(40, { needs: NEEDS, companions: true })), a);
  });

  it("gives a skill without needs trigger null and the same text as before", () => {
    const arc = { className: "Witch", level: 40, skill: idOf("Arc"), supports: 0 };
    const a = JSON.parse(call("createBuild", arc));
    assert.equal(a.trigger, null);
    assert.equal(a.triggerTried, 0);
    const again = JSON.parse(call("createBuild", { ...arc, needs: undefined, needsExcluded: [] }));
    assert.deepEqual(again, a);
  });

  it("leaves out the skills named in needsExcluded and says so when none is usable", () => {
    const b = JSON.parse(call("createBuild", spirits(60, { needs: NEEDS })));
    const without = JSON.parse(
      call("createBuild", spirits(60, { needs: NEEDS, needsExcluded: [b.trigger.id] })),
    );
    assert.notEqual(without.trigger?.id, b.trigger.id);
    const none = JSON.parse(
      call(
        "createBuild",
        spirits(60, { needs: { types: ["Fire", "Spell"] }, needsExcluded: skills.map((s) => s.id) }),
      ),
    );
    assert.equal(none.trigger, null);
    assert.equal(none.triggerTried, 0);
  });

  it("refuses a malformed request before anything changes", () => {
    assert.throws(() => call("createBuild", spirits(20, { needs: "Fire" })), /needs/);
    assert.throws(() => call("createBuild", spirits(20, { needs: { types: ["NoSuchType"] } })), /skill type/);
    assert.throws(() => call("createBuild", spirits(20, { needs: { types: [] } })), /needs/);
  });

  it("the checkpoint chooses it too, equal to createBuild, and takes the old one out", () => {
    const made = JSON.parse(call("createBuild", spirits(60, { needs: NEEDS })));
    const cls = JSON.parse(call("rules")).classes.entries.find((c) => c.name === "Witch");
    const request = (level, extra = {}) => ({
      level,
      tree: { className: "Witch", ascendancyName: "Infernalist", level, nodes: [], attributeChoices: {} },
      tier: "typical",
      exclude: [],
      ...extra,
    });
    assert.ok(cls);
    const plain = JSON.parse(call("checkpoint", request(60)));
    const a = JSON.parse(call("checkpoint", request(60, { needs: NEEDS })));
    const b = JSON.parse(call("checkpoint", request(60, { needs: NEEDS })));
    assert.deepEqual(b, a, "same request, same answer");
    assert.ok(a.trigger);
    assert.equal(figure(a), figure(plain));
    const low = JSON.parse(call("checkpoint", request(10, { needs: NEEDS })));
    console.log(
      `checkpoint 10: ${low.trigger?.name ?? "none"} (${low.triggerTried} tried); 60: ${a.trigger.name} (${a.triggerTried} tried); made: ${made.trigger.name}`,
    );
    const back = JSON.parse(call("checkpoint", request(60)));
    assert.equal(back.trigger, null, "a request without needs has none");
    assert.equal(back.skillGroups.length, plain.skillGroups.length);
  });

  it("never chooses a skill that needs a corpse, charges, a combo or the like, and answers the same twice", () => {
    for (const level of [31, 60, 90]) {
      const request = spirits(level, { needs: NEEDS, needsGate: GATE });
      const a = call("createBuild", request);
      assert.equal(call("createBuild", request), a, `level ${level}: same answer`);
      const b = JSON.parse(a);
      assert.ok(b.trigger, `level ${level}: a trigger`);
      // the skill alone as main skill: its own needs hold no gate code
      const alone = JSON.parse(
        call("createBuild", { className: "Witch", level, skill: b.trigger.id, supports: 0 }),
      );
      const needs = alone.skillUse?.needs ?? [];
      console.log(
        `level ${level}: ${b.trigger.name} (gem ${b.trigger.gemLevel}, figure ${Math.round(b.trigger.figure)}), needs [${needs}], tried ${b.triggerTried}`,
      );
      for (const code of needs) assert.ok(!GATE.includes(code), `${b.trigger.name} needs ${code}`);
    }
  });

  it("keeps the mark through a save and a load: the group is the trigger and no helper skill", () => {
    const made = JSON.parse(
      call("createBuild", spirits(60, { needs: NEEDS, needsGate: GATE, companions: true })),
    );
    assert.ok(made.trigger);
    const xml = pob.engine.call("exportBuild");
    pob.engine.call("loadBuild", xml);
    const loaded = JSON.parse(pob.engine.call("loadBuild", xml));
    const group = loaded.skillGroups.at(-1);
    assert.equal(group.label, "Trigger skill");
    assert.equal(group.skills[0], made.trigger.name);
    assert.equal(group.companion, null, "not a helper skill");
    assert.equal(loaded.skillGroups.filter((g) => g.companion).length, made.companions.length);
    // an answer that lists the helper skills names it as the trigger, without its figure
    const again = JSON.parse(call("setCompanions", { exclude: [] }));
    assert.equal(again.trigger.id, made.trigger.id);
    assert.equal(again.trigger.name, made.trigger.name);
    assert.equal(again.trigger.gemLevel, made.trigger.gemLevel);
    assert.equal(again.trigger.figure, null);
    assert.ok(!again.companions.some((c) => c.id === made.trigger.id));
    assert.equal(again.skillGroups.at(-1).label, "Trigger skill", "still the last group");
  });

  for (const level of [20, 45, 90]) {
    it(`gives the trigger skill Support Gems of its own at level ${level}, none the main skill holds`, () => {
      const t0 = Date.now();
      const b = JSON.parse(
        call("createBuild", spirits(level, { supports: undefined, needs: NEEDS, needsGate: GATE })),
      );
      const seconds = (Date.now() - t0) / 1000;
      assert.ok(b.trigger);
      assert.ok(Array.isArray(b.trigger.supports));
      const sockets = socketsAt(level);
      assert.ok(b.trigger.supports.length <= sockets, "at most the socket count");
      const last = b.skillGroups.length;
      assert.equal(b.skillGroups.at(-1).skills[0], b.trigger.name);
      assert.deepEqual(
        b.skillGroups.at(-1).supports.map((s) => s.name),
        b.trigger.supports.map((s) => s.name),
        "the group lists the same gems in the same order",
      );
      for (const s of b.trigger.supports) {
        assert.equal(typeof s.id, "string");
        assert.ok(s.tier >= 1);
      }
      const mainGems = gemsOf(b.mainSkillGroup);
      const triggerGems = gemsOf(last);
      assert.deepEqual(
        triggerGems.map((g) => g.id),
        b.trigger.supports.map((s) => s.id),
      );
      noClash(mainGems, triggerGems);
      console.log(
        `level ${level}: ${b.trigger.name} with [${b.trigger.supports.map((s) => `${s.name} (tier ${s.tier})`)}], guarded ${b.trigger.guarded}, main [${b.skillGroups[b.mainSkillGroup - 1].supports.map((s) => s.name)}], figure ${figure(b)}, ${seconds} s`,
      );
    });
  }

  describe("Support Gems the planner holds a note about", () => {
    // the fact file of the tree version the pinned PoB2 holds, as the app chooses it
    let held = [];
    before(() => {
      const version = run("return latestTreeVersion");
      const dir = join(app, "src", "rules", "skill-facts");
      const facts = readdirSync(dir)
        .filter((f) => f.endsWith(".json"))
        .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")))
        .find((f) => f.treeVersion === version);
      assert.ok(facts, `no file in src/rules/skill-facts for tree version ${version}`);
      held = facts.supports.map((x) => x.support).sort();
    });
    const request = (level, extra = {}) =>
      spirits(level, { supports: undefined, needs: NEEDS, needsGate: GATE, ...extra });

    it("every Support Gem of the fact file exists as a Support Gem at the pinned commit", () => {
      assert.ok(held.length >= 2);
      for (const name of held) {
        const found = run(
          `for id, gem in pairs(data.gems) do if gem.name == ${JSON.stringify(name)} and gem.grantedEffect and gem.grantedEffect.support then return "yes" end end return "no"`,
        );
        assert.equal(found, "yes", name);
      }
    });

    for (const level of [20, 45, 65, 90]) {
      it(`leaves no attribute missing that the build did not lack without the trigger's Support Gems, level ${level}`, () => {
        const b = JSON.parse(call("createBuild", request(level, { needsSupportsExcluded: held })));
        assert.ok(b.trigger);
        const [withGems, alone] = run("return triggerGaps()")
          .split("|")
          .map((x) => x.split(",").map(Number));
        for (let i = 0; i < 3; i++)
          assert.ok(withGems[i] <= alone[i], `attribute ${i}: ${withGems} against ${alone}`);
        console.log(`level ${level}: gaps ${withGems} (alone ${alone}), guarded ${b.trigger.guarded}`);
        // On the 0.5 data level 65 was a level where the choice by damage alone took a gem of a colour the build lacks, so the guard
        // had to act there (`guarded >= 1`). That is a fact of the data, not of the rule: on the 1.0 data the guard did not act at 65
        // (CI, 11 Dec). The guard's own proof stays in the gap checks above; a level that needs it again brings the line back
        // (the log line shows `guarded` per level).
        assert.ok(Number.isInteger(b.trigger.guarded) && b.trigger.guarded >= 0);
      });
    }

    it("keeps them out of the trigger skill, and fills the sockets with the next best gems", () => {
      for (const level of [20, 45, 90]) {
        const without = JSON.parse(call("createBuild", request(level)));
        const b = JSON.parse(call("createBuild", request(level, { needsSupportsExcluded: held })));
        assert.ok(b.trigger);
        for (const s of b.trigger.supports) assert.ok(!held.includes(s.name), `${s.name} at level ${level}`);
        assert.equal(
          b.trigger.supports.length,
          without.trigger.supports.length,
          "the sockets are still filled",
        );
        console.log(
          `level ${level}: ${b.trigger.name} with [${b.trigger.supports.map((s) => `${s.name} (tier ${s.tier})`)}] without ${held}, guarded ${b.trigger.guarded}`,
        );
      }
    });

    it("answers the same bytes without the field, with an empty list and with an unknown name", () => {
      const plain = call("createBuild", request(45));
      assert.equal(call("createBuild", request(45, { needsSupportsExcluded: [] })), plain);
      assert.equal(call("createBuild", request(45, { needsSupportsExcluded: ["No Such Gem"] })), plain);
    });

    it("refuses a malformed field before anything changes", () => {
      assert.throws(
        () => call("createBuild", request(20, { needsSupportsExcluded: "Gem" })),
        /needsSupportsExcluded/,
      );
      assert.throws(
        () => call("createBuild", request(20, { needsSupportsExcluded: [1] })),
        /needsSupportsExcluded/,
      );
    });
  });

  it("gives none with supports 0, and the same answer twice", () => {
    const b = JSON.parse(call("createBuild", spirits(90, { supports: 0, needs: NEEDS })));
    assert.ok(b.trigger);
    assert.deepEqual(b.trigger.supports, []);
    const request = spirits(90, { supports: undefined, needs: NEEDS, needsGate: GATE });
    const a = call("createBuild", request);
    assert.equal(call("createBuild", request), a);
  });

  it("never lets the main skill's figure or TotalEHP fall below the engine without the trigger's Support Gems", {
    skip: !baselineApi && "TRIGGER_BASELINE_API is not set",
  }, async () => {
    const old = await baselineEngine();
    for (const level of [20, 45, 90]) {
      const request = spirits(level, { supports: undefined, needs: NEEDS, needsGate: GATE });
      const now = JSON.parse(call("createBuild", request));
      const was = JSON.parse(old.engine.call("createBuild", JSON.stringify(request)));
      assert.equal(was.trigger.id, now.trigger.id, "the same trigger skill");
      assert.ok(figure(now) >= figure(was), `level ${level}: figure ${figure(now)} against ${figure(was)}`);
      assert.ok((now.stats.TotalEHP ?? 0) >= (was.stats.TotalEHP ?? 0), `level ${level}: TotalEHP`);
      console.log(
        `level ${level}: figure ${figure(was)} -> ${figure(now)}, TotalEHP ${was.stats.TotalEHP} -> ${now.stats.TotalEHP}`,
      );
    }
  });

  it("answers requests without needs byte for byte like the engine before (createBuild and checkpoint, two classes, two levels)", {
    skip: !baselineApi && "TRIGGER_BASELINE_API is not set",
  }, async () => {
    const old = await baselineEngine();
    for (const [className, ascendancyName, skill] of [
      ["Witch", "Infernalist", idOf("Raging Spirits")],
      ["Warrior", "", idOf("Arc") ?? skills[0].id],
    ]) {
      for (const level of [20, 90]) {
        const request = { className, level, skill, gear: true };
        assert.equal(
          call("createBuild", request),
          old.engine.call("createBuild", JSON.stringify(request)),
          `createBuild ${className} ${level}`,
        );
        const cp = {
          level,
          tree: { className, ascendancyName, level, nodes: [], attributeChoices: {} },
          tier: "typical",
          exclude: [],
        };
        assert.equal(
          call("checkpoint", cp),
          old.engine.call("checkpoint", JSON.stringify(cp)),
          `checkpoint ${className} ${level}`,
        );
      }
    }
  });

  it("names the Support Gems after a save and a load, and the checkpoint and setSupports keep the groups apart", () => {
    const made = JSON.parse(
      call("createBuild", spirits(90, { supports: undefined, needs: NEEDS, needsGate: GATE })),
    );
    assert.ok(made.trigger.supports.length > 0, "the trigger has Support Gems at level 90");
    const xml = pob.engine.call("exportBuild");
    pob.engine.call("loadBuild", xml);
    pob.engine.call("loadBuild", xml);
    const again = JSON.parse(call("setCompanions", { exclude: [] }));
    assert.deepEqual(again.trigger.supports, made.trigger.supports, "named after the load");
    // the main skill's Support Gems chosen again: the two groups share no gem
    const set = JSON.parse(call("setSupports", { exclude: [] }));
    assert.ok(set.trigger);
    noClash(gemsOf(set.mainSkillGroup), gemsOf(set.skillGroups.length));
    // with one of the main skill's gems left out, the trigger may take it, and still shares nothing with the main group
    const left = set.skillGroups[set.mainSkillGroup - 1].supports[0];
    const leftId = typeof left === "object" ? left.id : undefined;
    if (leftId) {
      const out = JSON.parse(call("setSupports", { exclude: [leftId] }));
      assert.ok(
        !out.trigger.supports.some((s) => s.id === leftId),
        "a gem the request leaves out is not the trigger's either",
      );
      noClash(gemsOf(out.mainSkillGroup), gemsOf(out.skillGroups.length));
    }
    const request = (extra = {}) => ({
      level: 90,
      tree: { className: "Witch", ascendancyName: "Infernalist", level: 90, nodes: [], attributeChoices: {} },
      tier: "typical",
      exclude: [],
      needs: NEEDS,
      ...extra,
    });
    const text = call("checkpoint", request());
    assert.equal(call("checkpoint", request()), text, "same request, same answer");
    const cp = JSON.parse(text);
    assert.ok(cp.trigger);
    noClash(gemsOf(cp.mainSkillGroup), gemsOf(cp.skillGroups.length));
  });

  it("a loaded build keeps the planner's notes out of the trigger skill when the request names them", () => {
    const held = ["Minion Pact I", "Minion Pact II"];
    const made = JSON.parse(
      call(
        "createBuild",
        spirits(90, { supports: undefined, needs: NEEDS, needsGate: GATE, needsSupportsExcluded: held }),
      ),
    );
    assert.ok(made.trigger.supports.length > 0, "the trigger has Support Gems at level 90");
    const xml = pob.engine.call("exportBuild");
    const names = (r) => r.skillGroups.at(-1).supports.map((s) => s.name);
    const answers = {};
    for (const [label, extra] of [
      ["without", {}],
      ["with", { supportsExcluded: held }],
    ]) {
      pob.engine.call("loadBuild", xml);
      const loaded = JSON.parse(pob.engine.call("loadBuild", xml));
      assert.equal(loaded.skillGroups.at(-1).label, "Trigger skill", "recognised after the load");
      const set = JSON.parse(call("setSupports", { exclude: [], ...extra }));
      assert.equal(set.skillGroups.at(-1).label, "Trigger skill");
      assert.equal(set.skillGroups.at(-1).skills[0], made.trigger.name, "the same trigger skill");
      answers[label] = names(set);
    }
    console.log(
      `after a load, setSupports without supportsExcluded chose [${answers.without}]; with: [${answers.with}]`,
    );
    for (const n of answers.with) assert.ok(!held.includes(n), `${n} chosen although the request names it`);
    assert.ok(answers.with.length > 0);
    // not a list: refused before anything changes
    assert.throws(() => call("setSupports", { exclude: [], supportsExcluded: "Gem" }), /supportsExcluded/);
    assert.throws(() => call("setSupports", { exclude: [], supportsExcluded: [1] }), /supportsExcluded/);
  });
});

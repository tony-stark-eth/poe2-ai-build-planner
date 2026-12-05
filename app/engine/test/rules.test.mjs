// Tests of the commands rules and skillRules on the WebAssembly engine under Node. The rules come from PoB2's own tables at
// run time; nothing of the game's data is written down here, only what the answers must satisfy.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

const reference = join(app, "engine", "reference");
const manifest = () => JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));

describe("the rules", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let rulesText;
  let rules;
  let skills;
  const call = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));

  before(async () => {
    ({ pob } = await pobEngine({ clone, manifest: manifest() }));
    const t0 = performance.now();
    rulesText = pob.engine.call("rules");
    console.log(`rules: ${rulesText.length} bytes, ${(performance.now() - t0).toFixed(0)} ms`);
    rules = JSON.parse(rulesText);
    skills = JSON.parse(pob.engine.call("listSkills"));
  });

  // The first skill of a gem type (by name) whose first level needs at most `level`.
  const skillOf = (gemType) => skills.find((s) => s.gemType === gemType && s.minLevel <= 20);

  describe("rules", () => {
    it("is JSON with every part and a source on each", () => {
      for (const part of [
        "gameVersion",
        "levels",
        "questRewards",
        "resistancePenalty",
        "classes",
        "assumptions",
      ]) {
        assert.equal(typeof rules[part]?.source, "string", part);
      }
      assert.equal(rules.assumptions.source, "planner assumption");
      assert.ok(rulesText.length < 20_000, `${rulesText.length} bytes`);
    });

    it("gives the same text twice", () => {
      assert.equal(pob.engine.call("rules"), rulesText);
    });

    it("gives the same text from a fresh engine", async () => {
      const other = await pobEngine({ clone, manifest: manifest() });
      assert.equal(other.pob.engine.call("rules"), rulesText);
    });

    it("lists the quest rewards in PoB2's order with the weapon set points as numbers", () => {
      const entries = rules.questRewards.entries;
      assert.ok(entries.length > 10);
      for (const e of entries) {
        assert.ok(
          Number.isInteger(e.act) && Number.isInteger(e.areaLevel) && Number.isInteger(e.weaponSetPoints),
          e.area,
        );
        assert.ok(e.reward !== null || Array.isArray(e.options), `${e.area} has no reward`);
      }
      const order = pob.engine.run(
        'local out = {} for i, q in ipairs(data.questRewards) do out[i] = q.Area .. "/" .. q.Info end return table.concat(out, "|")',
        "=order",
      );
      assert.equal(entries.map((e) => `${e.area}/${e.info}`).join("|"), order);
    });

    it("adds the quest points up to what createBuild has at level 100", () => {
      const fromRules = rules.questRewards.entries.reduce((n, e) => n + e.weaponSetPoints, 0);
      const skill = skillOf("Attack");
      const className = rules.classes.entries[0].name;
      JSON.parse(call("createBuild", { className, level: 100, skill: skill.id, supports: 0 }));
      // used, ascendancyUsed, weaponSet1, weaponSet2, extra, max: the engine's own count; max = base points + quest points + extra
      const count = pob.engine.call("countPoints").split(",").map(Number);
      const [, , , , extra, max] = count;
      assert.equal(max - rules.levels.passivePointsAtMaxLevel - extra, fromRules);
      assert.equal(rules.levels.maxWeaponSetPoints, fromRules);
      assert.equal(rules.levels.maxPassivePoints, max - extra);
      assert.equal(rules.levels.maxLevel, 100);
      assert.equal(rules.levels.acts.at(-1).weaponSetPoints, fromRules);
      for (let i = 1; i < rules.levels.acts.length; i++) {
        assert.ok(rules.levels.acts[i].weaponSetPoints >= rules.levels.acts[i - 1].weaponSetPoints);
      }
    });

    it("has a campaign fact file for the tree version of the pinned PoB2", () => {
      // A new pin with a new tree version needs its own file: docs/plan/M6-regelpaket.md, "Neue Spielversion oder Saison".
      const dir = join(app, "src", "rules", "campaign");
      const stored = readdirSync(dir)
        .filter((f) => f.endsWith(".json"))
        .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")).treeVersion);
      assert.ok(
        stored.includes(rules.gameVersion.latestTreeVersion),
        `no file in src/rules/campaign for tree version ${rules.gameVersion.latestTreeVersion} (stored: ${stored.join(", ")})`,
      );
    });

    it("has a skill fact file for the tree version of the pinned PoB2", () => {
      // Without it the fixed rule stops (runBest: "No skill facts are stored"); same pattern as the campaign test above.
      const dir = join(app, "src", "rules", "skill-facts");
      const stored = readdirSync(dir)
        .filter((f) => f.endsWith(".json"))
        .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")).treeVersion);
      assert.ok(
        stored.includes(rules.gameVersion.latestTreeVersion),
        `no file in src/rules/skill-facts for tree version ${rules.gameVersion.latestTreeVersion} (stored: ${stored.join(", ")})`,
      );
    });

    it("lists the resistance penalties, the classes and the assumptions", () => {
      const penalties = rules.resistancePenalty.entries;
      assert.ok(penalties.length >= 2);
      assert.ok(
        penalties.every((p, i) => p.index === i + 1 && Number.isInteger(p.penalty) && p.penalty <= 0),
      );
      assert.ok(rules.classes.entries.length >= 8);
      for (const c of rules.classes.entries) assert.ok(c.ascendancies.length >= 1, c.name);
      const sockets = rules.assumptions.supportSockets;
      assert.equal(sockets[0].fromLevel, 1);
      assert.equal(sockets.at(-1).toLevel, rules.levels.maxLevel);
      assert.ok(sockets.every((s, i) => i === 0 || s.fromLevel === sockets[i - 1].toLevel + 1));
      assert.deepEqual(
        rules.assumptions.gearTiers.map((t) => t.name),
        ["starter", "typical", "strong"],
      );
    });

    it("takes the assumptions from what createBuild uses", () => {
      // a build at a level inside each step has as many supports as the step says
      for (const step of rules.assumptions.supportSockets) {
        const skill = skillOf("Spell");
        const className = rules.classes.entries[0].name;
        const made = JSON.parse(call("createBuild", { className, level: step.fromLevel, skill: skill.id }));
        assert.ok(made.supports.length <= step.value, `level ${step.fromLevel}`);
      }
    });
  });

  describe("skillRules", () => {
    for (const gemType of ["Spell", "Attack"]) {
      it(`answers for a ${gemType.toLowerCase()} with rising level requirements and supports`, () => {
        const skill = skillOf(gemType);
        const text = call("skillRules", { skill: skill.id });
        assert.equal(call("skillRules", { skill: skill.id }), text, "twice the same");
        const r = JSON.parse(text);
        assert.equal(r.skill, skill.id);
        assert.ok(r.levels.length >= 10);
        for (let i = 1; i < r.levels.length; i++) {
          assert.equal(r.levels[i].gemLevel, r.levels[i - 1].gemLevel + 1);
          assert.ok(r.levels[i].characterLevel >= r.levels[i - 1].characterLevel);
          for (const a of ["str", "dex", "int"]) assert.ok(r.levels[i][a] >= r.levels[i - 1][a], a);
        }
        assert.ok(r.levels.at(-1).characterLevel > r.levels[0].characterLevel);
        // the skill starts at the gem level `firstGemLevel`: the character level that level needs is `usableFrom` and listSkills' minLevel
        assert.equal(r.levels.find((l) => l.gemLevel === r.firstGemLevel).characterLevel, skill.minLevel);
        assert.equal(r.usableFrom, skill.minLevel);
        assert.ok(r.supports.length > 5);
        const ids = r.supports.map((s) => s.id);
        assert.deepEqual(ids, [...ids].sort());
        assert.ok(r.supports.every((s) => s.tier >= 1 && Number.isInteger(s.characterLevel) && s.name));
      });
    }

    it("says the skill's role and the description PoB2 holds", () => {
      const skill = skillOf("Spell");
      const r = JSON.parse(call("skillRules", { skill: skill.id }));
      assert.ok(
        ["curse", "mark", "offering", "buff", "movement", "minion", "damage", "trigger", "other"].includes(
          r.role,
        ),
      );
      const real = pob.engine.run(
        `local d = data.gems[${JSON.stringify(skill.id)}].grantedEffect.description
         return type(d) == "string" and d or ""`,
        "=real",
      );
      assert.equal(r.description ?? "", real);
      let withText = 0;
      for (const s of skills.slice(0, 40)) {
        const x = JSON.parse(call("skillRules", { skill: s.id }));
        if (x.description !== null) {
          assert.equal(typeof x.description, "string");
          withText++;
        }
      }
      assert.ok(withText > 0);
    });

    it("takes the skill by its exact name as well", () => {
      const skill = skillOf("Spell");
      const byId = call("skillRules", { skill: skill.id });
      assert.equal(call("skillRules", { skill: skill.name }), byId);
      assert.equal(call("skillRules", { skill: skill.name.toUpperCase() }), byId);
    });

    it("lists the supports PoB2 lets support a calculated skill", () => {
      const skill = skillOf("Spell");
      const className = rules.classes.entries[0].name;
      JSON.parse(call("createBuild", { className, level: 60, skill: skill.id, supports: 0 }));
      const real = pob.engine
        .run(
          `local main = build.calcsTab.mainEnv.player.mainSkill
           local out = {}
           for id, gem in pairs(data.gems) do
             local effect = gem.grantedEffect
             if effect and effect.support and (gem.Tier or 0) >= 1 and effect.levels and calcLib.canGrantedEffectSupportActiveSkill(effect, main) then out[#out + 1] = id end
           end
           table.sort(out)
           return table.concat(out, ",")`,
          "=real",
        )
        .split(",");
      const listed = JSON.parse(call("skillRules", { skill: skill.id })).supports.map((s) => s.id);
      assert.deepEqual(listed, real);
    });

    it("refuses an unknown skill, a support and no skill", () => {
      assert.throws(() => call("skillRules", { skill: "NoSuchGem" }), /unknown skill gem/);
      const support = JSON.parse(call("skillRules", { skill: skillOf("Spell").id })).supports[0].id;
      assert.throws(() => call("skillRules", { skill: support }), /not an active skill gem/);
      assert.throws(() => call("skillRules", {}), /unknown skill gem/);
    });
  });

  it("gives the same text whatever build the worker holds", () => {
    const skill = skillOf("Spell");
    const xmls = readdirSync(reference)
      .filter((f) => f.endsWith(".xml"))
      .sort();
    assert.ok(xmls.length >= 2);
    const texts = [];
    const skillTexts = [];
    const take = () => {
      texts.push(pob.engine.call("rules"));
      skillTexts.push(pob.engine.call("skillRules", JSON.stringify({ skill: skill.id })));
    };
    for (const f of xmls.slice(0, 3)) {
      pob.engine.call("loadBuild", readFileSync(join(reference, f), "utf8"));
      take();
    }
    for (const entry of rules.classes.entries.slice(0, 2)) {
      call("createBuild", {
        className: entry.name,
        ascendancyName: entry.ascendancies[0]?.name,
        level: 1,
        skill: skill.id,
        supports: 0,
      });
      take();
    }
    for (const t of texts) assert.equal(t, rulesText);
    for (const t of skillTexts) assert.equal(t, skillTexts[0]);
  });

  it("leaves the held build as it was", () => {
    const skill = skillOf("Spell");
    const className = rules.classes.entries[0].name;
    JSON.parse(call("createBuild", { className, level: 40, skill: skill.id, supports: 0 }));
    const before = pob.engine.call("exportBuild");
    pob.engine.call("rules");
    pob.engine.call("skillRules", JSON.stringify({ skill: skill.id }));
    assert.throws(() => pob.engine.call("skillRules", JSON.stringify({ skill: "NoSuchGem" })));
    assert.equal(pob.engine.call("exportBuild"), before);
  });
});

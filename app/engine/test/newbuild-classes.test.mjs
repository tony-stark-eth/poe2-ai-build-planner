// Tests of listSkills and createBuild (a build from nothing): classes, one build in detail and the gear tiers.
// Split from one long file so that node runs the parts in parallel; the helpers are in newbuild-helpers.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  ATTRIBUTES,
  app,
  call,
  classes,
  create,
  damage,
  LEVELS,
  pick,
  pob,
  SKIP,
  skills,
  stats,
} from "./newbuild-helpers.mjs";

describe("a build from nothing: classes, one build in detail, gear tiers", { skip: SKIP }, () => {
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
            if (!skill && level < 20) continue; // the skills that can be used at the first levels are few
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
              // the cap suffix step may add one more resistance suffix per element somewhere (at most three on a piece)
              assert.ok(
                own.length >= want && own.length <= want + 3,
                `${tier} ${g.slot}: ${g.mods.join(" | ")}`,
              );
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
            // what the round gave is on the piece; the cap suffix step may have added elements the piece lacked
            assert.ok(
              want.every((e) => got.includes(e)) && got.length <= want.length + 3,
              `${tier} ${slot}: ${got} against ${want}`,
            );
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
            // three from the round, and at most one more where the cap suffix step brought the element to its cap
            const count = all.filter((x) => x === e).length;
            assert.ok(count >= each && count <= each + 1, `${tier} ${e} ${count}`);
          }
        }
        const t = make(100, "typical");
        // the suffixes are even; the totals no longer need to be, because the runes of the armour sockets go where an element is
        // furthest below its cap (gear.test.mjs holds that rule)
        for (const key of ["FireResist", "ColdResist", "LightningResist"]) assert.ok(t.stats[key] > 0, key);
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
});

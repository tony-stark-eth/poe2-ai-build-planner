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

describe("checkpoint with questsUpTo", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let cls;
  let skill;
  const call = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));
  const made = () =>
    call("createBuild", {
      className: cls.name,
      ascendancyName: cls.ascendancies[0].name,
      level: 100,
      skill: skill.id,
    });
  const request = (level, extra = {}) => ({
    level,
    tree: {
      className: cls.name,
      ascendancyName: cls.ascendancies[0].name,
      level: 100,
      nodes: pob.engine.run("return pathFromStart(12)", "=path").split(",").filter(Boolean).map(Number),
      attributeChoices: {},
    },
    tier: "typical",
    exclude: [],
    ...extra,
  });
  const checkpoint = (level, extra) => JSON.parse(call("checkpoint", request(level, extra)));

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
    cls = JSON.parse(pob.engine.call("rules")).classes.entries[0];
    skill = JSON.parse(pob.engine.call("listSkills")).find((s) => s.gemType === "Spell" && s.minLevel <= 1);
  });

  it("counts fewer rewards at a low level and says how many", () => {
    made();
    const low = checkpoint(100, { questsUpTo: 1 });
    const high = checkpoint(100, { questsUpTo: 100 });
    assert.ok(low.quests.later > 0);
    assert.equal(high.quests.later, 0);
    assert.equal(low.quests.counted + low.quests.later, high.quests.counted);
    assert.ok(low.quests.counted < high.quests.counted);
  });

  it("gives less Spirit at a low questsUpTo, and more as the level rises", () => {
    made();
    const without = checkpoint(100);
    const spirit = [1, 15, 30, 50, 100].map((upTo) => checkpoint(100, { questsUpTo: upTo }).stats.Spirit);
    assert.ok(spirit[0] < without.stats.Spirit, `${spirit} against ${without.stats.Spirit}`);
    for (let i = 1; i < spirit.length; i++) assert.ok(spirit[i] >= spirit[i - 1], `${spirit}`);
    assert.ok(spirit.at(-1) > spirit[0], `${spirit}`);
    assert.equal(spirit.at(-1), without.stats.Spirit, "every reward counted is PoB2's default");
  });

  it("without the field the answer is the same as before, and carries no quests part", () => {
    made();
    const plain = call("checkpoint", request(31));
    assert.equal(JSON.parse(plain).quests, undefined);
    made();
    assert.equal(call("checkpoint", request(31)), plain);
  });

  it("gives equal answers for equal requests", () => {
    made();
    const first = call("checkpoint", request(31, { questsUpTo: 31 }));
    call("checkpoint", request(60, { questsUpTo: 5 }));
    assert.equal(call("checkpoint", request(31, { questsUpTo: 31 })), first);
  });

  it("does not stick: a request without the field after one with it answers as before", () => {
    made();
    const plain = call("checkpoint", request(31));
    call("checkpoint", request(31, { questsUpTo: 1 }));
    assert.equal(call("checkpoint", request(31)), plain);
  });

  it("does not write a replaced build's saved values into the build that replaced it", () => {
    made();
    // a reward the checkpoint switches off at questsUpTo 1, found through the engine's own answer
    const probe = (code) => pob.engine.run(code, "=probe");
    const pick = `
      for _, entry in ipairs(data.questRewards) do
        if entry.useConfig ~= false and entry.Stat and (entry.AreaLevel or 0) > 1 then
          return "quest" .. entry.Description .. entry.Area .. entry.Info
        end
      end`;
    const var_ = probe(pick);
    assert.ok(var_, "the data has a reward with a check box above level 1");
    const read = `local v = build.configTab.input[${JSON.stringify(var_)}]; return tostring(v)`;
    // a build that was loaded with the reward switched off
    probe(`build.configTab.input[${JSON.stringify(var_)}] = false; build.configTab:BuildModList()`);
    const xml = pob.engine.call("exportBuild");
    made();
    checkpoint(100, { questsUpTo: 1 }); // saves this build's values (the reward on)
    pob.engine.call("loadBuild", xml);
    assert.equal(probe(read), "false", "loaded with the reward off");
    try {
      call("checkpoint", request(100)); // would restore; the loaded build may be refused (its own items)
    } catch {
      /* refused: the restore must not have happened either */
    }
    assert.equal(probe(read), "false", "the loaded value is kept");
  });

  const rulesEntries = () => JSON.parse(call("rules")).questRewards.entries;
  const choiceEntries = () => rulesEntries().filter((e) => e.options);
  const damageOf = (stats) => Math.max(stats.TotalDPS ?? 0, stats.CombinedDPS ?? 0);

  it("answers the choice per quest with a choice, in the list's order, by a key the rules carry", () => {
    made();
    const answer = checkpoint(100);
    const wanted = choiceEntries();
    assert.ok(wanted.length > 0, "the data has quests with a choice");
    assert.deepEqual(
      answer.questChoices.map((c) => c.key),
      wanted.map((e) => e.key),
    );
    for (const choice of answer.questChoices) {
      const entry = wanted.find((e) => e.key === choice.key);
      if (choice.option === null) assert.equal(choice.why, null);
      else {
        assert.ok(entry.options.includes(choice.option), "the chosen option is one of the quest's options");
        assert.ok(choice.why === "damage" || choice.why === "survival", choice.why);
      }
    }
  });

  it("chooses the same twice, whatever the build held before", () => {
    made();
    const same = request(100);
    const first = call("checkpoint", same);
    call("checkpoint", request(60, { questChoices: [] }));
    assert.equal(call("checkpoint", same), first);
    made();
    assert.equal(call("checkpoint", same), first);
  });

  it("leaves a quest above questsUpTo out of the answer and takes none of its reward", () => {
    made();
    const low = checkpoint(100, { questsUpTo: 1 });
    const all = checkpoint(100);
    const within = choiceEntries().filter((e) => e.areaLevel <= 1);
    assert.deepEqual(
      low.questChoices.map((c) => c.key),
      within.map((e) => e.key),
    );
    assert.ok(low.questChoices.length < all.questChoices.length);
  });

  it("applies the given choices exactly and does not choose", () => {
    made();
    const chosen = checkpoint(100);
    const given = chosen.questChoices
      .filter((c) => c.option !== null)
      .map(({ key, option }) => ({ key, option }));
    assert.ok(given.length > 0, "at least one quest takes an option");
    const again = checkpoint(100, { questChoices: given });
    assert.deepEqual(
      again.questChoices.map((c) => [c.key, c.option]),
      chosen.questChoices.map((c) => [c.key, c.option]),
    );
    // given choices count before the gear is chosen, so the numbers may differ from the run that chose; the same request is the same answer
    const same = request(100, { questChoices: given });
    const text = call("checkpoint", same);
    assert.equal(call("checkpoint", same), text);
    const none = checkpoint(100, { questChoices: [] });
    assert.ok(none.questChoices.every((c) => c.option === null));
    assert.ok(
      damageOf(chosen.stats) >= damageOf(none.stats) || chosen.stats.TotalEHP >= none.stats.TotalEHP,
      "the choice is not below taking none in both numbers",
    );
    const first = choiceEntries()[0];
    const one = checkpoint(100, { questChoices: [{ key: first.key, option: first.options.at(-1) }] });
    assert.equal(one.questChoices[0].option, first.options.at(-1));
    assert.ok(
      one.questChoices.slice(1).every((c) => c.option === null),
      "the others stay none",
    );
  });

  it("holds a given choice back above questsUpTo", () => {
    made();
    const late = choiceEntries().find((e) => e.areaLevel > 1);
    assert.ok(late, "a quest with a choice above level 1");
    const base = request(100, { questsUpTo: 1 });
    const answer = JSON.parse(
      call("checkpoint", { ...base, questChoices: [{ key: late.key, option: late.options[0] }] }),
    );
    assert.ok(!answer.questChoices.some((c) => c.key === late.key));
    const plain = JSON.parse(call("checkpoint", { ...base, questChoices: [] }));
    assert.deepEqual(answer.stats, plain.stats);
  });

  it("refuses a bad choice before the build is touched", () => {
    made();
    const before = pob.engine.call("exportBuild");
    const first = choiceEntries()[0];
    const check = rulesEntries().find((e) => e.reward !== null && !e.options);
    for (const bad of [
      [{ key: "nothing", option: "x" }],
      [{ key: first.key, option: "not an option of it" }],
      [
        { key: first.key, option: first.options[0] },
        { key: first.key, option: first.options[0] },
      ],
      [{ option: "x" }],
      "text",
      ...(check ? [[{ key: check.key, option: "x" }]] : []),
    ]) {
      assert.throws(() => call("checkpoint", request(31, { questChoices: bad })), /quest/i);
    }
    assert.equal(pob.engine.call("exportBuild"), before);
  });

  it("refuses a bad questsUpTo before the build is touched", () => {
    made();
    const before = pob.engine.call("exportBuild");
    for (const bad of [0, -3, 2.5, "10", true]) {
      assert.throws(() => call("checkpoint", request(31, { questsUpTo: bad })), /questsUpTo must be/);
    }
    assert.equal(pob.engine.call("exportBuild"), before);
  });
});

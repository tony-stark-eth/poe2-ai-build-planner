// Tests of `reasons` in checkpoint on the WebAssembly engine under Node: what each chosen Support Gem adds with the others in
// place. The choice must not change; without `reasons` the answer has no "adds". Classes and skills come from the engine.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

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

describe("checkpoint with reasons", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let classes;
  let skill;
  const call = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));

  const asked = (cls, level, reasons) => {
    // every ask starts from a made build of the class, so that the pair compares like with like
    call("createBuild", {
      className: cls.name,
      ascendancyName: cls.ascendancies[0].name,
      level,
      skill: skill.id,
    });
    const nodes = pob.engine.run("return pathFromStart(12)", "=path").split(",").filter(Boolean).map(Number);
    return call("checkpoint", {
      level,
      tree: {
        className: cls.name,
        ascendancyName: cls.ascendancies[0].name,
        level,
        nodes,
        attributeChoices: {},
      },
      tier: "typical",
      exclude: [],
      ...(reasons && { reasons: true }),
    });
  };

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
    classes = JSON.parse(pob.engine.call("rules")).classes.entries;
    const skills = JSON.parse(pob.engine.call("listSkills"));
    skill = skills.find((s) => s.gemType === "Spell" && s.minLevel <= 1);
  });

  for (const [which, level] of [
    [0, 20],
    [0, 90],
    [1, 20],
    [1, 90],
  ]) {
    it(`class ${which} at level ${level}: the same answer apart from "adds"; every gem has a number`, () => {
      const cls = classes[which];
      const plain = asked(cls, level, false);
      const reasoned = asked(cls, level, true);
      assert.ok(!plain.includes('"adds"'), "no adds without reasons");
      assert.equal(reasoned.replace(/,"adds":[^,}]+/g, ""), plain);
      const supports = JSON.parse(reasoned).supports;
      assert.ok(supports.length > 0, "the build has Support Gems");
      for (const gem of supports) assert.equal(typeof gem.adds, "number", `adds of ${gem.id}`);
      assert.ok(supports.at(-1).adds > 0, "the gem chosen last adds something");
    });
  }
});

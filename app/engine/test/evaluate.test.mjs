// The acceptance of the evaluate step: engine_api.evaluate (PoB2's misc calculator) gives the same numbers as setTree on
// the changed tree, to the last digit, on the three reference builds, and leaves the build as it was.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const reference = join(app, "engine", "reference");
const clone = process.env.POB2_CLONE;
const names = readdirSync(reference)
  .filter((f) => f.endsWith(".xml"))
  .map((f) => f.slice(0, -4));
const read = (name) => readFileSync(join(reference, `${name}.xml`), "utf8");

const HELPERS = `
function nodeInfo()
  local out = {}
  for id, n in pairs(build.spec.nodes) do
    local links = {}
    for _, l in ipairs(n.linked or {}) do links[#links + 1] = l.id end
    table.sort(links)
    local deps = {}
    for _, d in ipairs(n.depends or {}) do deps[#deps + 1] = d.id end
    table.sort(deps)
    out[#out + 1] = string.format('{"id":%d,"type":"%s","asc":%s,"attr":%s,"mods":%s,"links":[%s],"alloc":%s,"mode":%s,"granted":%s,"free":%s,"depends":[%s]}',
      id, tostring(n.type), n.ascendancyName and ('"' .. n.ascendancyName .. '"') or "null", tostring(n.isAttribute and true or false),
      tostring(n.modKey ~= ""), table.concat(links, ","), tostring(build.spec.allocNodes[id] and true or false),
      tostring(n.allocMode), tostring(n.isGrantedPassive and true or false), tostring(n.isFreeAllocate and true or false), table.concat(deps, ","))
  end
  return "[" .. table.concat(out, ",") .. "]"
end
function modes()
  local out = {}
  for id, n in pairs(build.spec.nodes) do out[#out + 1] = id .. "=" .. tostring(n.allocMode) .. tostring(n.alloc) end
  table.sort(out)
  return table.concat(out, ";")
end
function mainStats()
  local report = dofile("/engine/report.lua")
  return report.json(build.calcsTab.mainOutput, report.stats)
end
function setView(mode) build.viewMode = mode end
function getView() return tostring(build.viewMode) end
-- the calculator called the way PoB2 calls it with the tree tab open, no wrapper
function rawTree(addId)
  local report = dofile("/engine/report.lua")
  local calcFunc = build.calcsTab:GetMiscCalculator()
  local n = build.spec.nodes[addId]
  local o = calcFunc({ addNodes = { [n] = true } }, false)
  local text = report.json(o, report.stats)
  n.allocMode = nil
  return text
end
`;

const attachableCache = new WeakMap();
/** The allocated nodes a walk from a start reaches (a node held without a connection does not conduct); weapon-set nodes only within their set. */
function liveOf(nodes) {
  const byId = new Map(nodes.map((m) => [m.id, m]));
  const seen = new Set();
  const queue = [];
  for (const n of nodes) {
    if (n.alloc && (n.type === "ClassStart" || n.type === "AscendClassStart" || n.free)) {
      seen.add(n.id);
      queue.push(n.id);
    }
  }
  for (const id of queue) {
    const other = byId.get(id);
    for (const l of other.links) {
      const n = byId.get(l);
      if (!n?.alloc || seen.has(l)) continue;
      if (!other.mode || (n.mode && other.mode === n.mode)) {
        seen.add(l);
        queue.push(l);
      }
    }
  }
  return { byId, live: seen };
}
/** A node next to a node of the build outside the weapon sets that a walk from the start reaches: evaluate accepts it as an addition. */
function attachableIn(nodes, n) {
  let held = attachableCache.get(nodes);
  if (!held) {
    held = liveOf(nodes);
    attachableCache.set(nodes, held);
  }
  const { byId, live } = held;
  return (
    !!n &&
    !n.alloc &&
    !n.asc &&
    n.links.some((l) => live.has(l) && !byId.get(l).mode && !byId.get(l).asc)
  );
}

function graph(info) {
  const byId = new Map(info.map((n) => [n.id, n]));
  return { info, byId };
}

/** A fixed set of candidates for the build, each tagged with its class. Deterministic. */
function candidates(info, loaded) {
  const { byId } = graph(info);
  const alloc = new Set(loaded.nodes);
  const own = loaded.ascendancyName;
  const isTree = (n) =>
    !n.asc && n.type !== "ClassStart" && n.type !== "AscendClassStart" && n.type !== "OnlyImage";
  const isOwnAsc = (n) => n.asc === own && n.type !== "AscendClassStart";
  const out = [];
  // what PoB2 says hangs on the nodes taken away (node.depends, itself included): the removal evaluate asks for is complete
  // plus what hangs loose without them: allocated nodes connected to a start before and not after (weapon-set nodes that hang on
  // a removed node are not in `depends`). Written here again, not copied from api.lua.
  const reached = (members) => {
    const seen = new Set();
    const queue = [];
    for (const id of members) {
      const n = byId.get(id);
      if (n.type === "ClassStart" || n.type === "AscendClassStart" || n.free) {
        seen.add(id);
        queue.push(id);
      }
    }
    for (const id of queue) {
      const other = byId.get(id);
      for (const l of other.links) {
        const n = byId.get(l);
        if (!members.has(l) || seen.has(l)) continue;
        if (!other.mode || (n.mode && other.mode === n.mode)) {
          seen.add(l);
          queue.push(l);
        }
      }
    }
    return seen;
  };
  const closure = (ids) => {
    const all = new Set(ids);
    for (const id of all) for (const d of byId.get(id).depends) all.add(d);
    const before = reached(alloc);
    for (let again = true; again; ) {
      again = false;
      const after = reached(new Set([...alloc].filter((id) => !all.has(id))));
      for (const id of before) {
        if (!after.has(id) && !all.has(id)) {
          all.add(id);
          again = true;
        }
      }
    }
    return [...all];
  };
  const choices = ["strength", "dexterity", "intelligence"];
  let rotation = 0;
  const add = (cls, addIds, removeIds = [], noChoice = false) => {
    removeIds = closure(removeIds);
    const attributes = {};
    if (!noChoice) for (const id of addIds) if (byId.get(id).attr) attributes[id] = choices[rotation++ % 3];
    const key = `${[...addIds].sort()}|${[...removeIds].sort()}|${JSON.stringify(attributes)}`;
    if (out.some((c) => c.key === key)) return;
    out.push({
      cls,
      key,
      add: [...addIds].sort((a, b) => a - b),
      remove: [...removeIds].sort((a, b) => a - b),
      ...(Object.keys(attributes).length > 0 && { attributes }),
    });
  };
  const neighbours = (id) =>
    byId
      .get(id)
      .links.map((l) => byId.get(l))
      .filter(Boolean);
  // a node added sits in no weapon set, so it can only hang on allocated nodes outside the weapon sets
  // ... and only on one that a walk from the start reaches: a node held without a connection (the build's detached nodes) does not
  // conduct, and evaluate refuses an addition that hangs on it, as setTree drops it
  const live = reached(alloc);
  const attach = (m, n) => live.has(m.id) && !m.mode && !m.asc === !n.asc;
  const edge = (pred) =>
    info.filter((n) => !alloc.has(n.id) && pred(n) && neighbours(n.id).some((m) => attach(m, n)));
  const edgeTree = edge((n) => isTree(n) && n.type !== "Socket");

  // single adds
  for (const n of edgeTree.filter((n) => n.type === "Normal" && n.mods && !n.attr).slice(0, 2))
    add("single small", [n.id]);
  for (const n of edgeTree.filter((n) => n.type === "Notable").slice(0, 3)) add("single notable", [n.id]);
  for (const n of edgeTree.filter((n) => n.type === "Keystone").slice(0, 1)) add("single keystone", [n.id]);

  // paths of 2 to 5 nodes, ending at a notable, through plain unallocated tree nodes
  const walk = (from) => {
    const prev = new Map([[from, null]]);
    const queue = [from];
    for (const id of queue) {
      for (const m of neighbours(id)) {
        if (alloc.has(m.id) || prev.has(m.id) || !isTree(m) || m.type === "Socket" || m.type === "Keystone")
          continue;
        prev.set(m.id, id);
        queue.push(m.id);
      }
    }
    return prev;
  };
  const starts = edgeTree.filter((n) => n.type === "Normal" || n.type === "Notable");
  for (const len of [2, 3, 4, 5]) {
    let found = 0;
    for (const s of starts) {
      const prev = walk(s.id);
      const depth = (id) => (prev.get(id) === null ? 1 : 1 + depth(prev.get(id)));
      const ends = [...prev.keys()].filter((id) => byId.get(id).type === "Notable" && depth(id) === len);
      if (!ends.length) continue;
      const path = [];
      for (let id = ends[0]; id !== null; id = prev.get(id)) path.push(id);
      add(`path of ${len}`, path);
      if (++found >= 2) break;
    }
  }

  // leaf branches of the allocated tree: a node with one allocated neighbour, and chains of two or three
  const nbAlloc = (id) => neighbours(id).filter((m) => alloc.has(m.id) && !m.asc);
  const removable = (n) => alloc.has(n.id) && isTree(n) && n.type !== "Socket" && !n.granted;
  const leaves = info.filter((n) => removable(n) && nbAlloc(n.id).length === 1);
  const chain = (leaf, max) => {
    const nodes = [leaf.id];
    let cur = leaf;
    while (nodes.length < max) {
      const up = nbAlloc(cur.id).filter((m) => !nodes.includes(m.id));
      if (up.length !== 1) break;
      const p = up[0];
      if (!removable(p) || nbAlloc(p.id).length !== 2 || p.mode !== leaf.mode) break;
      nodes.push(p.id);
      cur = p;
    }
    return nodes;
  };
  const normalLeaves = leaves.filter((n) => !n.mode && !n.attr);
  for (const l of normalLeaves.slice(0, 3)) add("remove leaf", [], [l.id]);
  for (const l of normalLeaves.filter((n) => chain(n, 3).length >= 2).slice(0, 2))
    add("remove leaf branch", [], chain(l, 3));
  for (const l of leaves.filter((n) => n.type === "Notable" && !n.mode).slice(0, 2))
    add("remove leaf notable", [], [l.id]);
  for (const l of leaves.filter((n) => n.attr).slice(0, 2)) add("remove attribute node", [], [l.id]);
  for (const l of leaves.filter((n) => n.mode).slice(0, 3)) add("remove weapon set node", [], chain(l, 2));

  // mixed: a leaf branch away and something else taken
  const adds = [
    ...edgeTree
      .filter((n) => n.type === "Notable")
      .slice(0, 2)
      .map((n) => [n.id]),
  ];
  const pathCands = out.filter((c) => c.cls.startsWith("path"));
  if (pathCands[0]) adds.push(pathCands[0].add);
  for (const [i, a] of adds.entries()) {
    const l = normalLeaves[i];
    if (l && !a.includes(l.id)) add("mixed add and remove", a, chain(l, 2));
  }
  if (pathCands.length > 1 && normalLeaves.length > 3)
    add("mixed add and remove", pathCands.at(-1).add, chain(normalLeaves[3], 3));

  // attribute nodes: taken (evaluate refuses: no choice) and taken away (they hold a choice)
  const attrEdge = edge((n) => isTree(n) && n.attr);
  for (const n of attrEdge.slice(0, 2)) for (const _ of choices) add("add attribute node", [n.id]);
  for (const n of attrEdge.slice(0, 1)) add("add attribute node without choice", [n.id], [], true);
  const attrAlloc = info.filter((n) => alloc.has(n.id) && n.attr && closure([n.id]).length <= 8);
  for (const n of attrAlloc.slice(0, 4)) add("remove attribute node", [], [n.id]);

  // ascendancy
  const ascEdge = info.filter(
    (n) =>
      !alloc.has(n.id) &&
      isOwnAsc(n) &&
      n.mods &&
      neighbours(n.id).some((m) => alloc.has(m.id) && m.asc === own),
  );
  for (const n of ascEdge.slice(0, 3)) add("add ascendancy node", [n.id]);
  const ascLeaves = info.filter(
    (n) =>
      alloc.has(n.id) &&
      n.asc === own &&
      n.type !== "AscendClassStart" &&
      n.mods &&
      neighbours(n.id).filter((m) => alloc.has(m.id) && m.asc === own).length === 1,
  );
  for (const n of ascLeaves.slice(0, 2)) add("remove ascendancy node", [], [n.id]);
  if (ascEdge[0] && ascLeaves[0] && ascEdge[0].id !== ascLeaves[0].id)
    add("mixed add and remove", [ascEdge[0].id], [ascLeaves[0].id]);

  // jewel sockets, taken away (a socket can hold a jewel) and taken
  for (const n of info
    .filter((n) => alloc.has(n.id) && n.type === "Socket" && !n.asc && nbAlloc(n.id).length === 1)
    .slice(0, 2))
    add("remove jewel socket", [], [n.id]);
  for (const n of edge((n) => isTree(n) && n.type === "Socket").slice(0, 2)) add("add jewel socket", [n.id]);
  return out;
}

const change = (c) => ({ add: c.add, remove: c.remove, ...(c.attributes && { attributes: c.attributes }) });

const treeOf = (b, changes) => {
  const nodes = new Set(b.nodes);
  for (const id of changes.remove) nodes.delete(id);
  for (const id of changes.add) nodes.add(id);
  const attributeChoices = { ...b.attributeChoices };
  for (const id of changes.remove) delete attributeChoices[id];
  Object.assign(attributeChoices, changes.attributes ?? {});
  return {
    className: b.className,
    ascendancyName: b.ascendancyName,
    level: b.level,
    nodes: [...nodes].sort((a, b) => a - b),
    attributeChoices,
    // explicit: points that were in a weapon set stay in it, new points are in none (what evaluate does)
    weaponSetNodes: Object.fromEntries(
      Object.entries(b.weaponSetNodes).map(([set, ids]) => [set, ids.filter((id) => nodes.has(id))]),
    ),
  };
};

describe("evaluate", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
  const start = async () => {
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
  };
  before(start);
  const info = () => JSON.parse(pob.engine.run("return nodeInfo()", "=n"));
  const mainStats = () => JSON.parse(pob.engine.run("return mainStats()", "=s"));
  const modes = () => pob.engine.run("return modes()", "=m");

  for (const name of names) {
    describe(name, () => {
      let loaded, nodes, cands;
      before(() => {
        loaded = pob.loadBuild(read(name));
        nodes = info();
        cands = candidates(nodes, loaded);
      });

      it("has at least 20 candidates, in all classes the build can show", () => {
        const classes = {};
        for (const c of cands) classes[c.cls] = (classes[c.cls] ?? 0) + 1;
        console.log(
          `${name}: ${cands.length} candidates`,
          JSON.stringify(classes),
          cands.map((c) => `${c.add.length}+${c.remove.length}`).join(" "),
        );
        assert.ok(cands.length >= 20, `only ${cands.length} candidates`);
      });

      it("evaluate gives the stats of setTree on the changed tree, to the last digit, and changes nothing", () => {
        const before = { stats: mainStats(), modes: modes() };
        const evaluated = cands.map((c) => {
          try {
            const stats = pob.evaluate(change(c));
            return { c, stats };
          } catch (e) {
            assert.match(e.message, /^cannot evaluate this candidate: /);
            return { c, refused: e.message };
          }
        });
        assert.deepEqual(mainStats(), before.stats, "the numbers of the build after the evaluations");
        assert.deepEqual(mainStats(), loaded.stats);
        assert.equal(modes(), before.modes, "allocMode and alloc of every node after the evaluations");

        // the same candidates in one call give the same numbers; refused ones are null with a message
        const many = pob.evaluateMany(cands.map(change));
        assert.deepEqual(
          many.results,
          evaluated.map((e) => e.stats ?? null),
        );
        assert.deepEqual(
          many.errors.map((e) => e.index),
          evaluated.flatMap((e, i) => (e.refused ? [i] : [])),
        );
        assert.equal(modes(), before.modes);

        const equal = {};
        const differing = [];
        const refused = {};
        let changed = 0;
        for (const { c, stats, refused: why } of evaluated) {
          const r = pob.setTree(treeOf(loaded, c));
          assert.deepEqual(r.unknownNodes, []);
          if (why) {
            refused[c.cls] = (refused[c.cls] ?? 0) + 1;
            console.log(`${name}: refused ${c.cls} add=[${c.add}] remove=[${c.remove}]: ${why}`);
          } else {
            if (JSON.stringify(r.stats) !== JSON.stringify(loaded.stats)) changed++;
            const keys = Object.keys(r.stats).filter((k) => !Object.is(r.stats[k], stats[k]));
            if (keys.length)
              differing.push(
                `${c.cls} add=[${c.add}] remove=[${c.remove}]: ${keys.map((k) => `${k} ${stats[k]} vs ${r.stats[k]}`).join(", ")}`,
              );
            equal[c.cls] = (equal[c.cls] ?? 0) + 1;
          }
        }
        pob.setTree(treeOf(loaded, { add: [], remove: [] }));
        assert.deepEqual(mainStats(), loaded.stats, "the tree restored");
        console.log(
          `${name}: equal to the last digit ${JSON.stringify(equal)}; refused ${JSON.stringify(refused)}; ${changed} change a number`,
        );
        for (const c of cands.filter((c) => c.cls === "add attribute node without choice"))
          assert.ok(
            evaluated.find((e) => e.c === c).refused,
            "an added attribute node without a choice is refused",
          );
        assert.deepEqual(differing, []);
        assert.ok(changed >= 10, `only ${changed} of ${cands.length} candidates change a number`);
      });
    });
  }
});

describe("evaluate: contract", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let loaded;
  let nodes;
  const name = names[0];
  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
    loaded = pob.loadBuild(read(name));
    nodes = JSON.parse(pob.engine.run("return nodeInfo()", "=n"));
  });
  const run = (code) => pob.engine.run(code, "=t");
  const byId = (id) => nodes.find((n) => n.id === id);
  const attachable = (n) => attachableIn(nodes, n);
  const pick = () => {
    const cands = candidates(nodes, loaded);
    return {
      single: cands.find((c) => c.cls === "single notable") ?? cands.find((c) => c.cls === "single small"),
      leaf:
        cands.find((c) => c.cls === "remove leaf" && c.remove.length === 1) ??
        cands.find((c) => c.cls === "remove leaf"),
    };
  };

  it("refuses unknown node ids, nodes already allocated, nodes not allocated and incomplete removals", () => {
    const { single, leaf } = pick();
    assert.throws(() => pob.evaluate({ add: [999999999], remove: [] }), /unknown node id in add: 999999999/);
    assert.throws(() => pob.evaluate({ add: [], remove: [999999999] }), /unknown node id in remove/);
    assert.throws(() => pob.evaluate({ add: [loaded.nodes[10]], remove: [] }), /already allocated/);
    assert.throws(() => pob.evaluate({ add: [], remove: single.add }), /not allocated/);
    assert.throws(() => pob.evaluate({ add: single.add, remove: single.add }), /not allocated/);
    assert.throws(
      () =>
        pob.evaluateMany([
          { add: single.add, remove: [] },
          { add: [999999999], remove: [] },
        ]),
      /candidate 1: unknown node id/,
    );
    // a branch of two: the inner node alone hangs the outer one loose
    const inner = nodes.find((n) => n.alloc && n.depends.length === 2 && !n.asc && n.type !== "Socket");
    assert.ok(inner, "a node with one dependent exists");
    assert.throws(
      () => pob.evaluate({ add: [], remove: [inner.id] }),
      /remove is incomplete: .*must be removed too: /,
    );
    const many = pob.evaluateMany([
      { add: [], remove: [inner.id] },
      { add: single.add, remove: [] },
      { add: [], remove: leaf.remove },
    ]);
    assert.equal(many.results[0], null);
    assert.match(many.errors[0].message, /remove is incomplete/);
    assert.deepEqual(many.results[1], pob.evaluate(single));
    assert.deepEqual(many.results[2], pob.evaluate(leaf));
    assert.equal(many.errors.length, 1);
    assert.deepEqual(pob.evaluateMany([]), { results: [], errors: [] });
    assert.equal(
      pob.evaluate({ add: [], remove: [] }).TotalDPS,
      loaded.stats.TotalDPS,
      "the empty candidate is the build",
    );
  });

  it("gives the same numbers whatever view the build is in, and puts the view back", () => {
    const { single, leaf } = pick();
    const views = ["TREE", "CALCS", "ITEMS"].map((view) => {
      run(`setView("${view}")`);
      const r = [
        pob.evaluate(single),
        pob.evaluate(leaf),
        pob.evaluateMany([single, leaf]).results,
        pob.nodePower("TotalDPS", single.add),
      ];
      assert.equal(run("return getView()"), view);
      return r;
    });
    run('setView("TREE")');
    assert.deepEqual(views[1], views[0]);
    assert.deepEqual(views[2], views[0]);
    // the calculator in PoB2's own tree view (a FullDPS roll-up on every call) gives these numbers as well
    const raw = JSON.parse(run(`return rawTree(${single.add[0]})`));
    assert.deepEqual(raw, pob.evaluate(single));
  });

  it("puts allocMode of an added node back, also when it was unset, and does not mark it allocated", () => {
    const { single } = pick();
    const id = single.add[0];
    run(`build.spec.nodes[${id}].allocMode = nil`);
    pob.evaluate(single);
    assert.equal(run(`return tostring(build.spec.nodes[${id}].allocMode)`), "nil");
    run(`build.spec.nodes[${id}].allocMode = 0`);
    pob.evaluateMany([single]);
    assert.equal(run(`return tostring(build.spec.nodes[${id}].allocMode)`), "0");
    assert.equal(
      run(`return tostring(build.spec.nodes[${id}].alloc) .. tostring(build.spec.allocNodes[${id}])`),
      "falsenil",
    );
  });

  it("is not made stale by setTree, loadBuild or setMainSkill", () => {
    const { single, leaf } = pick();
    const tree = (nodesList) => ({
      className: loaded.className,
      ascendancyName: loaded.ascendancyName,
      level: loaded.level,
      nodes: nodesList,
      attributeChoices: loaded.attributeChoices,
      weaponSetNodes: loaded.weaponSetNodes,
    });
    // take the leaf away with setTree; an addition next to the tree is then calculated on the tree without the leaf
    const without = pob.setTree(tree(loaded.nodes.filter((n) => !leaf.remove.includes(n))));
    assert.notDeepEqual(without.stats, loaded.stats);
    const next = nodes.find((n) => n.mods && !n.attr && attachable(n));
    assert.ok(next, "a node next to the tree");
    const added = pob.evaluate({ add: [next.id], remove: [] });
    const reference = pob.setTree(
      tree([...loaded.nodes.filter((n) => !leaf.remove.includes(n)), next.id].sort((x, y) => x - y)),
    );
    assert.deepEqual(added, reference.stats);
    pob.setTree(tree(loaded.nodes));
    assert.deepEqual(pob.evaluate({ add: [], remove: leaf.remove }), without.stats);
    // another build: nodes of the first are unknown or allocated there, and the numbers are the new build's
    const other = pob.loadBuild(read(names[1]));
    assert.deepEqual(pob.evaluate({ add: [], remove: [] }), other.stats);
    const back = pob.loadBuild(read(name));
    assert.deepEqual(pob.evaluate(single).TotalDPS, pob.evaluate(single).TotalDPS);
    assert.deepEqual(back.stats, loaded.stats);
    // another main skill: the calculator follows it
    const group = loaded.skillGroups.find(
      (g) => g.index !== loaded.mainSkillGroup && g.enabled && g.skills.length > 0,
    );
    if (group) {
      const changed = pob.setMainSkill(group.index);
      assert.notEqual(changed.TotalDPS, loaded.stats.TotalDPS);
      assert.deepEqual(pob.evaluate({ add: [], remove: [] }), changed);
      pob.setMainSkill(loaded.mainSkillGroup);
    }
    assert.deepEqual(pob.evaluate({ add: [], remove: [] }), loaded.stats);
  });

  it("nodePower gives the stat of one added node minus the stat of the build, as evaluate does", () => {
    const cands = candidates(nodes, loaded).filter(
      (c) => c.add.length === 1 && c.remove.length === 0 && !c.cls.includes("attribute"),
    );
    const ids = cands.map((c) => c.add[0]);
    for (const stat of ["TotalDPS", "CombinedDPS", "TotalEHP", "Life", "EnergyShield"]) {
      const r = pob.nodePower(stat, ids);
      assert.deepEqual(r.base, loaded.stats, "base");
      assert.deepEqual(
        Object.keys(r.power)
          .map(Number)
          .sort((a, b) => a - b),
        ids.filter((id) => byId(id).mods).sort((a, b) => a - b),
      );
      for (const id of Object.keys(r.power).map(Number)) {
        const e = pob.evaluate({ add: [id], remove: [] });
        assert.equal(r.power[id], e[stat] - loaded.stats[stat], `${stat} of node ${id}`);
      }
    }
    assert.ok(Object.values(pob.nodePower("TotalDPS", ids).power).some((v) => v !== 0));
    assert.throws(() => pob.nodePower("NotAStat"), /unknown stat/);
    assert.throws(() => pob.nodePower("TotalDPS", [999999999]), /unknown node id/);
    assert.deepEqual(pob.nodePower("TotalDPS", []).power, {});
    assert.deepEqual(
      pob.nodePower("TotalDPS", [loaded.nodes[5]]).power,
      {},
      "an allocated node has no power",
    );
    // the build is as before
    assert.deepEqual(JSON.parse(run("return mainStats()")), loaded.stats);
  });

  it("nodePower without a node list covers the unallocated nodes of the normal tree and of the build's ascendancy", () => {
    const t0 = performance.now();
    const r = pob.nodePower("TotalDPS");
    console.log(
      `nodePower over the default list: ${(performance.now() - t0).toFixed(0)} ms, ${Object.keys(r.power).length} nodes`,
    );
    const ids = Object.keys(r.power).map(Number);
    assert.ok(ids.length > 500);
    const alloc = new Set(loaded.nodes);
    let own = 0;
    for (const id of ids) {
      const n = byId(id);
      assert.ok(!alloc.has(id), `node ${id} is allocated`);
      assert.ok(n.mods, `node ${id} has no mods`);
      assert.ok(!n.asc || n.asc === loaded.ascendancyName, `node ${id} belongs to ascendancy ${n.asc}`);
      assert.ok(n.type !== "ClassStart" && n.type !== "AscendClassStart");
      if (n.asc) own++;
    }
    assert.ok(own > 0, "nodes of the own ascendancy are included");
    assert.ok(ids.some((id) => r.power[id] > 0) && ids.some((id) => r.power[id] === 0));
    // spot check against evaluate, on the nodes that evaluate accepts (the ones that hang on the tree)
    let compared = 0;
    for (const id of ids.filter((id) => attachable(byId(id))).slice(0, 40)) {
      let e;
      try {
        e = pob.evaluate({ add: [id], remove: [] });
      } catch (err) {
        if (/not connected to the start/.test(err.message)) continue; // next to a node the build holds without a connection
        throw err;
      }
      assert.equal(r.power[id], e.TotalDPS - loaded.stats.TotalDPS);
      compared++;
    }
    assert.ok(compared >= 5, `${compared} nodes compared`);
  });
});

describe("evaluate: attribute nodes and weapon-set dependents", {
  skip: !clone && "POB2_CLONE is not set",
}, () => {
  let pob;
  let loaded;
  let nodes;
  const name = "mercenary-gemling-1";
  const attachable = (n) => attachableIn(nodes, n);
  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
    pob.engine.run(
      `function snap(id)
         local n = build.spec.nodes[id]
         local t = build.spec.tree.nodes[id]
         local function opts(node) local o = {} for i, x in ipairs(node.options) do o[#o + 1] = table.concat(x.sd or {}, "/") end return table.concat(o, "|") end
         return table.concat({ table.concat(n.sd or {}, "/"), n.modKey, #n.mods, tostring(n.allocMode), tostring(n.alloc), table.concat(t.sd or {}, "/"), t.modKey, #t.mods, opts(t), opts(n) }, "#")
       end
       function optionSignatures()
         local seen, count = {}, 0
         for id, n in pairs(build.spec.tree.nodes) do
           if n.isAttribute then
             local o = {}
             for i, x in ipairs(n.options) do o[#o + 1] = table.concat(x.sd or {}, "/") end
             local sig = table.concat(o, "|")
             if not seen[sig] then seen[sig] = true; count = count + 1 end
           end
         end
         return count
       end`,
      "=snap",
    );
    loaded = pob.loadBuild(read(name));
    nodes = JSON.parse(pob.engine.run("return nodeInfo()", "=n"));
  });

  it("refuses removing 42250 alone and names the five weapon-set nodes that hang on it; with them it equals setTree", () => {
    assert.throws(
      () => pob.evaluate({ add: [], remove: [42250] }),
      /must be removed too: 9472,14045,33848,47677,65176$/m,
    );
    const c = { add: [], remove: [42250, 9472, 14045, 33848, 47677, 65176] };
    const e = pob.evaluate(c);
    const r = pob.setTree(treeOf(loaded, c));
    assert.deepEqual(e, r.stats);
    assert.notDeepEqual(e, loaded.stats);
    pob.setTree(treeOf(loaded, { add: [], remove: [] }));
  });

  it("an added attribute node needs a choice; the choices give setTree's numbers and leave the spec and the tree as they were", () => {
    const attr = nodes.find(
      (n) =>
        n.attr &&
        !n.alloc &&
        !n.asc &&
        n.links.some((l) => nodes.find((m) => m.id === l)?.alloc && !nodes.find((m) => m.id === l).mode),
    );
    assert.ok(attr, "an attribute node next to the tree");
    const before = pob.engine.run(`return snap(${attr.id})`, "=s");
    assert.throws(() => pob.evaluate({ add: [attr.id], remove: [] }), /name its choice/);
    assert.throws(
      () => pob.evaluate({ add: [attr.id], remove: [], attributes: { [attr.id]: "luck" } }),
      /unknown attribute/,
    );
    assert.throws(
      () => pob.evaluate({ add: [attr.id], remove: [], attributes: { 1: "strength" } }),
      /unknown node id in attributes|not an attribute node/,
    );
    const seen = new Set();
    for (const choice of ["strength", "dexterity", "intelligence"]) {
      const c = { add: [attr.id], remove: [], attributes: { [attr.id]: choice } };
      const e = pob.evaluate(c);
      assert.deepEqual(e, pob.evaluate(c), "again, from the cache");
      const r = pob.setTree(treeOf(loaded, c));
      assert.deepEqual(e, r.stats, choice);
      seen.add(JSON.stringify(e));
      pob.setTree(treeOf(loaded, { add: [], remove: [] }));
      assert.equal(
        pob.engine.run(`return snap(${attr.id})`, "=s"),
        before,
        `${choice}: node and tree as before`,
      );
    }
    assert.equal(seen.size, 3, "the three choices give three different results");
    assert.deepEqual(pob.evaluate({ add: [], remove: [] }), loaded.stats);
  });

  it("the cached private nodes follow a new build", () => {
    const attr = nodes.find((n) => n.attr && attachable(n));
    const c = { add: [attr.id], remove: [], attributes: { [attr.id]: "dexterity" } };
    const first = pob.evaluate(c);
    pob.loadBuild(read(names[2]));
    const other = pob.loadBuild(read(names[2]));
    const e = pob.evaluate({ add: [], remove: [] });
    assert.deepEqual(e, other.stats);
    pob.loadBuild(read(name));
    assert.deepEqual(pob.evaluate(c), first);
  });

  it("nodePower gives the power of an attribute node per choice, equal to evaluate; all attribute nodes share their options", () => {
    assert.equal(pob.engine.run("return optionSignatures()", "=o"), "1");
    const r = pob.nodePower("TotalDPS", []);
    assert.deepEqual(Object.keys(r.attributes), ["strength", "dexterity", "intelligence"]);
    // the power is the same for every attribute node: compared on the lowest one that hangs on the tree
    const rep = Math.min(...nodes.filter((n) => n.attr && attachable(n)).map((n) => n.id));
    for (const choice of ["strength", "dexterity", "intelligence"]) {
      const e = pob.evaluate({ add: [rep], remove: [], attributes: { [rep]: choice } });
      assert.equal(r.attributes[choice], e.TotalDPS - loaded.stats.TotalDPS, choice);
    }
    for (const stat of ["Life", "EnergyShield", "TotalEHP"]) {
      const p = pob.nodePower(stat, []);
      const e = pob.evaluate({ add: [rep], remove: [], attributes: { [rep]: "intelligence" } });
      assert.equal(p.attributes.intelligence, e[stat] - loaded.stats[stat], stat);
    }
  });
});

// Candidates are differences to the tree the engine holds: after setTree(T1) the evaluation of a change d equals setTree(T1 changed by d).
describe("evaluate: relative to a changed tree", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
  });
  const classes = [
    "single small",
    "path of 2",
    "path of 3",
    "remove leaf",
    "add attribute node",
    "mixed add and remove",
    "remove weapon set node",
    "add ascendancy node",
  ];

  for (const name of names) {
    it(`${name}: evaluate after setTree(T1) equals setTree(T1 changed), for two trees T1`, () => {
      const loaded = pob.loadBuild(read(name));
      const base = candidates(JSON.parse(pob.engine.run("return nodeInfo()", "=n")), loaded);
      const ways = [
        ["base plus a path of three", base.find((c) => c.cls === "path of 3" && !c.attributes)],
        ["base minus a leaf branch", base.find((c) => c.cls === "remove leaf branch")],
      ];
      let compared = 0;
      for (const [label, t1c] of ways) {
        assert.ok(t1c, `${name}: ${label} exists`);
        const t1 = treeOf(loaded, t1c);
        const r1 = pob.setTree(t1);
        assert.deepEqual(
          pob.evaluate({ add: [], remove: [] }),
          r1.stats,
          `${label}: the empty candidate is T1`,
        );
        const here = candidates(JSON.parse(pob.engine.run("return nodeInfo()", "=n")), t1);
        const chosen = classes.flatMap((cls) => {
          const found = here.filter((c) => c.cls === cls);
          return found.slice(0, cls === "add attribute node" ? 2 : 1);
        });
        assert.ok(chosen.length >= 5, `${name} ${label}: ${chosen.length} candidates`);
        for (const c of chosen) {
          const e = pob.evaluate(change(c));
          const r = pob.setTree(treeOf(t1, c));
          const keys = Object.keys(r.stats).filter((k) => !Object.is(r.stats[k], e[k]));
          assert.deepEqual(
            keys,
            [],
            `${name} ${label} ${c.cls} add=[${c.add}] remove=[${c.remove}]: ${keys.map((k) => `${k} ${e[k]} vs ${r.stats[k]}`)}`,
          );
          pob.setTree(t1);
          compared++;
        }
        console.log(
          `${name} ${label}: ${chosen.length} candidates equal (${chosen.map((c) => c.cls).join(", ")})`,
        );
      }
      assert.ok(compared >= 10);
    });
  }
});

describe("powerGroups", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
  });

  for (const [n, name] of names.entries()) {
    it(`${name}: groups hold the nodes nodePower calculates, ascending, one group per mod text`, () => {
      const loaded = pob.loadBuild(read(name));
      const { groups } = pob.powerGroups();
      const ids = groups.flat();
      assert.equal(new Set(ids).size, ids.length, "no node twice");
      for (const g of groups)
        assert.deepEqual(
          g,
          [...g].sort((a, b) => a - b),
        );
      assert.deepEqual(
        groups.map((g) => g[0]),
        groups.map((g) => g[0]).sort((a, b) => a - b),
      );
      const alloc = new Set(loaded.nodes);
      assert.ok(ids.every((id) => !alloc.has(id)));
      console.log(`${name}: ${ids.length} nodes in ${groups.length} groups`);
      assert.deepEqual(pob.powerGroups(), { groups }, "again the same");
      if (n !== 0) return;
      // every id of the default nodePower answer is in exactly one group, and the other way round
      const power = pob.nodePower("TotalDPS", undefined, false);
      assert.equal(power.attributes, null, "attributes: false leaves the attribute power out");
      assert.deepEqual(
        Object.keys(power.power)
          .map(Number)
          .sort((a, b) => a - b),
        [...ids].sort((a, b) => a - b),
      );
      // all members of a group have the same power (each calculated on its own, not through the cache of nodePower)
      const multi = groups.filter((g) => g.length > 1);
      assert.ok(multi.length >= 30, `${multi.length} groups with several members`);
      const step = Math.max(1, Math.floor(multi.length / 30));
      let checked = 0;
      for (let i = 0; i < multi.length && checked < 30; i += step, checked++) {
        const g = multi[i];
        const values = [g[0], g.at(-1)].map((id) =>
          ["TotalDPS", "Life", "EnergyShield", "TotalEHP", "Armour", "Evasion"].map(
            (stat) => pob.nodePower(stat, [id], false).power[id],
          ),
        );
        assert.deepEqual(values[1], values[0], `group of ${g.length} starting at ${g[0]}`);
      }
      assert.equal(checked, 30);
    });
  }
});

// Classes the sweep over the reference builds found where evaluate and setTree differ: the commands refuse them.
describe("evaluate: what it refuses because setTree gives other numbers", {
  skip: !clone && "POB2_CLONE is not set",
}, () => {
  let pob;
  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
    pob.engine.run(
      `function granters(allocated)
         local out = {}
         for id, n in pairs(build.spec.nodes) do
           local grants = false
           for _, line in ipairs(n.sd or {}) do if tostring(line):find("^Grants Skill") then grants = true end end
           if grants and (build.spec.allocNodes[id] ~= nil) == allocated then out[#out + 1] = id end
         end
         table.sort(out)
         return table.concat(out, ",")
       end`,
      "=granters",
    );
  });
  const ids = (text) => (text ? text.split(",").map(Number) : []);

  for (const name of ["mercenary-gemling-1", "mercenary-gemling-2"]) {
    it(`${name}: a node that grants a skill is refused when it is removed, and the skill's damage is the reason`, () => {
      const loaded = pob.loadBuild(read(name));
      const held = ids(pob.engine.run("return granters(true)", "=g"));
      assert.ok(held.length > 0, "the build holds a node that grants a skill");
      let remove = [held[0]];
      let message = "";
      for (let round = 0; round < 8; round++) {
        try {
          pob.evaluate({ add: [], remove });
          assert.fail("evaluate answered");
        } catch (e) {
          message = e.message;
          const more = /must be removed too: ([\d,]+)/.exec(message);
          if (!more) break;
          remove = [...new Set([...remove, ...more[1].split(",").map(Number)])];
        }
      }
      assert.match(message, /grants a skill/, message);
      const many = pob.evaluateMany([
        { add: [], remove },
        { add: [], remove: [] },
      ]);
      assert.equal(many.results[0], null);
      assert.deepEqual(many.results[1], loaded.stats);
    });

    it(`${name}: nodePower gives a node that grants a skill no value`, () => {
      pob.loadBuild(read(name));
      const free = ids(pob.engine.run("return granters(false)", "=g"));
      if (free.length === 0) return;
      assert.deepEqual(pob.nodePower("TotalDPS", free.slice(0, 5), false).power, {});
    });
  }

  it("mercenary-gemling-2: a node that hangs only on a node held without a connection is refused", () => {
    const loaded = pob.loadBuild(read("mercenary-gemling-2"));
    // found in the tree the build is held on: a node no allocated node that a walk from the start reaches touches, but a node the
    // build holds without a connection does (setTree drops it). Which node that is depends on the tree data, so it is not named.
    const nodes = JSON.parse(pob.engine.run("return nodeInfo()", "=n"));
    const { byId, live } = liveOf(nodes);
    const detached = new Set(nodes.filter((n) => n.alloc && !live.has(n.id)).map((n) => n.id));
    assert.ok(detached.size > 0, "the build holds nodes without a connection");
    const hanging = nodes.find(
      (n) =>
        !n.alloc &&
        !n.asc &&
        n.type === "Normal" &&
        !n.attr &&
        n.links.some((l) => detached.has(l) && !byId.get(l).mode) &&
        !n.links.some((l) => live.has(l)),
    );
    assert.ok(hanging, "a node that hangs only on a detached node");
    assert.throws(() => pob.evaluate({ add: [hanging.id], remove: [] }), /not connected to the start/);
    const many = pob.evaluateMany([
      { add: [hanging.id], remove: [] },
      { add: [], remove: [] },
    ]);
    assert.equal(many.results[0], null);
    assert.match(many.errors[0].message, /not connected/);
    assert.deepEqual(many.results[1], loaded.stats);
  });

  it("a node that hangs on a weapon-set node is refused too", () => {
    const loaded = pob.loadBuild(read("mercenary-gemling-1"));
    const info = JSON.parse(pob.engine.run("return nodeInfo()", "=n"));
    const byId = new Map(info.map((n) => [n.id, n]));
    const onSetOnly = info.find(
      (n) =>
        !n.alloc &&
        !n.asc &&
        n.type !== "ClassStart" &&
        n.links.some((l) => byId.get(l)?.alloc && byId.get(l).mode > 0) &&
        !n.links.some((l) => byId.get(l)?.alloc && !byId.get(l).mode),
    );
    assert.ok(onSetOnly, "a node that touches weapon-set nodes only exists");
    assert.throws(
      () =>
        pob.evaluate({
          add: [onSetOnly.id],
          remove: [],
          ...(onSetOnly.attr && { attributes: { [onSetOnly.id]: "strength" } }),
        }),
      /not connected to the start/,
    );
    assert.deepEqual(pob.evaluate({ add: [], remove: [] }), loaded.stats);
  });
});

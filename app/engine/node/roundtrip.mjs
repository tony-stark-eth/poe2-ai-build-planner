// Shows how the XML PoB2 writes (exportBuild) differs from the XML it read, for each build, as a list of elements and
// attributes. Also prints how long setTree and setMainSkill take and which stats came back empty.
// Usage: build.sh engine-roundtrip <PoB2 clone> [build.xml ...]   (node roundtrip.mjs <clone> <manifest> <builds...>)
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { pobEngine } from "./load.mjs";

const [clone, manifestPath, ...xmls] = process.argv.slice(2);
if (!clone || !manifestPath || xmls.length === 0) {
  console.error("usage: roundtrip.mjs <clone> <manifest.json> <build.xml>...");
  process.exit(2);
}
const { pob } = await pobEngine({ clone, manifest: JSON.parse(readFileSync(manifestPath, "utf8")) });

/** Flat list of "path[n] attr=value" entries and "path#text" entries; enough to compare two XML texts. */
function entries(xml) {
  const out = new Map();
  const stack = [];
  const counts = [new Map()];
  const re =
    /<\?[^>]*\?>|<!--[\s\S]*?-->|<(\/?)([A-Za-z0-9_:-]+)((?:\s+[A-Za-z0-9_:-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    if (m[5] !== undefined) {
      const text = m[5].trim();
      if (text) out.set(`${stack.join("/")}#text`, text);
      continue;
    }
    if (m[2] === undefined) continue;
    if (m[1]) {
      stack.pop();
      counts.pop();
      continue;
    }
    const n = (counts.at(-1).get(m[2]) ?? 0) + 1;
    counts.at(-1).set(m[2], n);
    stack.push(`${m[2]}[${n}]`);
    const path = stack.join("/");
    out.set(path, "");
    for (const a of m[3].matchAll(/([A-Za-z0-9_:-]+)="([^"]*)"/g)) out.set(`${path} @${a[1]}`, a[2]);
    if (m[4]) stack.pop();
    else counts.push(new Map());
  }
  return out;
}

const generic = (k) => k.replace(/\[\d+\]/g, "");
for (const file of xmls) {
  const xml = readFileSync(file, "utf8");
  const info = pob.loadBuild(xml);
  const exported = pob.exportBuild();
  const a = entries(xml);
  const b = entries(exported);
  const gone = new Map();
  const added = new Map();
  const changed = new Map();
  for (const [k, v] of a) {
    if (!b.has(k)) gone.set(generic(k), (gone.get(generic(k)) ?? 0) + 1);
    else if (b.get(k) !== v) changed.set(generic(k), (changed.get(generic(k)) ?? 0) + 1);
  }
  for (const k of b.keys()) if (!a.has(k)) added.set(generic(k), (added.get(generic(k)) ?? 0) + 1);
  console.log(`== ${basename(file)}: ${xml.length} bytes read, ${exported.length} bytes written`);
  const show = (title, map) => {
    console.log(`  ${title}: ${map.size === 0 ? "none" : ""}`);
    for (const [k, n] of [...map].sort()) console.log(`    ${k} x${n}`);
  };
  const count = (text, tag) => (text.match(new RegExp(`<${tag}[ >]`, "g")) ?? []).length;
  console.log(
    `  skill groups ${count(xml, "Skill")} read, ${count(exported, "Skill")} written; gems ${count(xml, "Gem")} read, ${count(exported, "Gem")} written; Spec element ${xml.match(/<Spec[\s\S]*?<\/Spec>/)?.[0] === exported.match(/<Spec[\s\S]*?<\/Spec>/)?.[0] ? "identical" : "different"}`,
  );
  show("only in the file read", gone);
  show("only in the file written", added);
  show("different value", changed);

  const empty = Object.entries(info.stats)
    .filter(([, v]) => v === null)
    .map(([k]) => k);
  console.log(`  stats that are null: ${empty.join(", ") || "none"}`);
  const time = (f, n) => {
    const t = [];
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      f();
      t.push(performance.now() - t0);
    }
    t.sort((x, y) => x - y);
    return `median ${t[t.length >> 1].toFixed(0)} ms, min ${t[0].toFixed(0)}, max ${t.at(-1).toFixed(0)} (n=${n})`;
  };
  const { stats, skillGroups, mainSkillGroup, weaponSetNodes, ...tree } = info;
  console.log(`  setTree      ${time(() => pob.setTree(tree), 10)}`);
  if (skillGroups.length > 1) {
    const other = skillGroups.find((g) => g.index !== mainSkillGroup)?.index ?? 1;
    let flip = false;
    const toggle = () => {
      flip = !flip;
      pob.setMainSkill(flip ? other : mainSkillGroup);
    };
    console.log(`  setMainSkill ${time(toggle, 10)} (${skillGroups.length} groups)`);
    pob.setMainSkill(mainSkillGroup);
  }
  console.log(
    `  wasm memory ${(pob.engine.memoryBytes() / 1048576).toFixed(0)} MB, lua ${(pob.engine.luaKb() / 1024).toFixed(0)} MB`,
  );
}

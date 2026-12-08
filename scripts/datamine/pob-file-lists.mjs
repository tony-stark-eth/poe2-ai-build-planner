#!/usr/bin/env node
// Writes the two file lists Path of Building 2's own exporter needs, read from its code
// (GGPKClass:GetNeededFiles in src/Export/Classes/GGPKData.lua), so that poe2-datamine.ps1 -PobLists
// extracts exactly what that PoB2 commit's export scripts open.
//
//   node scripts/datamine/pob-file-lists.mjs <PoB2 clone> <out dir>
//
// pob-files.txt: plain paths (the .dat files with "c64" added, the .it files, the UI image list the tree
// and assets scripts read), lower case like PoB2 writes them.
// pob-regex.txt: the regexes for the stat descriptions and the .ot files, then the images the tree and
// assets scripts load (see treeAssetPatterns), so that one extraction serves every export script.
// The lists hold file names only, no game data.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const [clone, out] = process.argv.slice(2);
if (!clone || !out) {
  console.error("usage: pob-file-lists.mjs <PoB2 clone> <out dir>");
  process.exit(2);
}
const src = readFileSync(join(clone, "src/Export/Classes/GGPKData.lua"), "utf8");
const at = src.indexOf("function GGPKClass:GetNeededFiles");
if (at < 0) throw new Error("GetNeededFiles not found: the exporter changed, read GGPKData.lua");
const body = src.slice(at);

function block(name) {
  const m = body.match(new RegExp(`local ${name} = \\{([\\s\\S]*?)\\n\\t\\}`));
  if (!m) throw new Error(`list ${name} not found in GetNeededFiles`);
  // Lua strings in double quotes; "\\" in Lua source is one backslash.
  return [...m[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((x) => x[1].replace(/\\\\/g, "\\"));
}

// Scripts/passivetree.lua and Scripts/assets.lua ask bun_extract_file for more files while they run
// (main.ggpk:ExtractList): the passive tree graph, the UI image list, and every sprite they stack into
// sheets. Most names come from the game's own tables (icons, class art, UI image entries), so they
// cannot be read from PoB2's code; the folders below are where those names pointed for 0.5 (PoB2
// 601768bd1, game 0.5.5.10, checked against the installed game on 2026-12-08). run.sh in pob-export lists every file a run asked for in <work>/asked.txt;
// extract that list as well when a new version puts an image somewhere else.
function treeAssetPatterns(clone) {
  const files = [];
  const patterns = [];
  const scripts = ["passivetree.lua", "assets.lua"].map((name) => {
    try {
      return readFileSync(join(clone, "src/Export/Scripts", name), "utf8");
    } catch {
      console.error(`note: src/Export/Scripts/${name} not found; its images are not listed`);
      return "";
    }
  });
  const code = scripts.join("\n");
  if (!code) return { files, patterns };
  // Files named in the code, like local uiImagesFile = "art/uiimages1.txt".
  for (const m of code.matchAll(/"((?:art|metadata)\/[^"]+\.(?:txt|dds))"/gi)) {
    if (m[1].toLowerCase().endsWith(".txt")) files.push(m[1]);
  }
  // The passive tree graph: its name is a column of PassiveSkillTrees, so take every .psg file.
  if (code.includes(".psg")) patterns.push("^Metadata/(?:[\\w-]+/)*[\\w-]+\\.psg$");
  // Sprite folders (fixed list, see above).
  patterns.push(
    "^Art/2DArt/SkillIcons/.*\\.dds$", // passive, keystone, notable, legion and gem icons
    "^Art/2DArt/BuffIcons/.*\\.dds$", // gem icons of buff skills (assets)
    "^Art/2DItems/Gems/.*\\.dds$", // gem icons of some support gems (assets)
    // UI images: frames, jewel and mastery art, monster categories, gem backgrounds. Only the folders
    // the two scripts read: the whole InGame tree is about 20,000 files and 4.9 GB, these about 260 MB.
    "^Art/Textures/Interface/2D/2DArt/UIImages/InGame/[^/]+\\.dds$",
    "^Art/Textures/Interface/2D/2DArt/UIImages/InGame/(?:Abyss|Delirium|HUD/EntityDisplay|PassiveMastery|PassiveTree|SmartHover/GemHoverImage)/.*\\.dds$",
    "^Art/2DArt/BaseClassIllustrations/.*\\.dds$", // class and ascendancy backgrounds
    "^Art/2DItems/Currency/DistilledEmotions/.*\\.dds$", // oils of blight recipes
    "^Art/2DArt/PassiveTree/.*\\.dds$", // connection art (orbit lines)
    "^Art/2DArt/UIEffects/PassiveSkillScreen/.*\\.dds$", // connection masks
  );
  // A sprite named literally in the code whose folder no pattern above covers.
  for (const m of code.matchAll(/"((?:art|metadata)\/[^"]+\.dds)"/gi)) {
    const path = m[1].toLowerCase();
    const covered = patterns.some((p) => new RegExp(p, "i").test(path));
    if (!covered) files.push(m[1]);
  }
  return { files: [...new Set(files.map((f) => f.toLowerCase()))], patterns };
}

const dat = block("datFiles").map((f) => `${f}c64`);
const it = block("itFiles");
const tree = treeAssetPatterns(clone);
const regex = [...block("csdFiles"), ...block("otFiles"), ...tree.patterns];
if (dat.length === 0 || regex.length === 0) throw new Error("empty list: the exporter changed");

mkdirSync(out, { recursive: true });
const plain = [...new Set([...dat, ...it, ...tree.files].map((s) => s.toLowerCase()))];
writeFileSync(join(out, "pob-files.txt"), `${plain.join("\n")}\n`);
writeFileSync(join(out, "pob-regex.txt"), `${regex.map((s) => s.toLowerCase()).join("\n")}\n`);
console.log(
  `pob-files.txt: ${dat.length} dat, ${it.length} it, ${tree.files.length} for the tree and assets; ` +
    `pob-regex.txt: ${regex.length} patterns (${tree.patterns.length} for the tree and assets)`,
);

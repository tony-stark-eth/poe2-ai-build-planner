// Writes the report that pin-pob2.yml puts into the issue "PoB2 pin can move": what changes when the app pins a new
// commit of the PoB2 fork. Markdown, at most 60,000 characters, the same input gives the same bytes.
//
// pinReport(input) is pure. The command line reads files and prints the report:
//   node scripts/pin-report.mjs --old-dir <dir with the old files> --new-dir <dir with the new files>
//        [--own-commits <file with `git log --oneline <base>..<head>`>] [--data-note-mode keep|set|remove]
// A directory holds pob-manifest.json, expected.json, <name>.expected.json and <name>.nodes.json (as in
// app/engine/reference, with the manifest next to them).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const MAX_REPORT_CHARS = 60000;
const FORK = "tony-stark-eth/PathOfBuilding-PoE2";
export const NEW_TREE_SENTENCE =
  "PoB2 has a new tree. Check whether the gems are new too; if not, run this workflow again with `data_note`.";

/** The folders under src/TreeData/ that hold a tree.lua, sorted. */
export function treeFolders(manifest) {
  const folders = new Set();
  for (const file of manifest.files ?? []) {
    const m = /^src\/TreeData\/([^/]+)\/tree\.lua$/.exec(file.path);
    if (m) folders.add(m[1]);
  }
  return [...folders].sort();
}

function fileChanges(oldManifest, newManifest) {
  const before = new Map((oldManifest.files ?? []).map((f) => [f.path, f.sha256]));
  const after = new Map((newManifest.files ?? []).map((f) => [f.path, f.sha256]));
  let changed = 0;
  let added = 0;
  let removed = 0;
  for (const [path, sum] of after) {
    if (!before.has(path)) added += 1;
    else if (before.get(path) !== sum) changed += 1;
  }
  for (const path of before.keys()) if (!after.has(path)) removed += 1;
  return { changed, added, removed };
}

function nodeChanges(oldNodes, newNodes) {
  const a = new Set(oldNodes ?? []);
  const b = new Set(newNodes ?? []);
  let differing = 0;
  for (const id of a) if (!b.has(id)) differing += 1;
  for (const id of b) if (!a.has(id)) differing += 1;
  return differing;
}

function dataNoteLine(oldNote, newNote, mode) {
  if (newNote) {
    return oldNote === newNote
      ? `Kept: "${newNote}"`
      : `Set (${mode === "set" ? "from the input" : "changed"}): "${newNote}"`;
  }
  return oldNote ? `Removed. It was: "${oldNote}"` : "None, before and after.";
}

function buildTable(build) {
  const keys = [...new Set([...Object.keys(build.oldNumbers ?? {}), ...Object.keys(build.newNumbers ?? {})])];
  const lines = [`#### ${build.name}`, "", "| Value | Old | New |", "|---|---|---|"];
  for (const key of keys) {
    const o = build.oldNumbers?.[key];
    const n = build.newNumbers?.[key];
    const mark = o === n ? "" : " (changed)";
    lines.push(`| ${key} | ${o ?? "-"} | ${n ?? "-"}${mark} |`);
  }
  if (build.oldNodes || build.newNodes) {
    lines.push("", `Nodes that differ between the old and the new list: ${nodeChanges(build.oldNodes, build.newNodes)}.`);
  }
  return lines.join("\n");
}

/**
 * @param {object} input
 * @param {object} input.oldManifest the pinned manifest before
 * @param {object} input.newManifest the manifest for the new head
 * @param {{name: string, oldNumbers?: object, newNumbers?: object, oldNodes?: number[], newNodes?: number[]}[]} input.builds
 * @param {string[]} [input.ownCommits] lines of `git log --oneline <base>..<head>`
 * @param {string} [input.dataNoteMode] keep (default), set or remove
 */
export function pinReport(input) {
  const { oldManifest, newManifest, builds = [], ownCommits = [], dataNoteMode = "keep" } = input;
  const oldFolders = treeFolders(oldManifest);
  const newFolders = treeFolders(newManifest);
  const addedFolders = newFolders.filter((f) => !oldFolders.includes(f));
  const out = [];
  if (addedFolders.length > 0) out.push(`**${NEW_TREE_SENTENCE}**`, "");
  const head = newManifest.commit;
  const base = newManifest.upstream?.commit;
  out.push("### New PoB2 pin", "");
  out.push(`- Head: [\`${head}\`](https://github.com/${FORK}/commit/${head})`);
  out.push(`- Upstream base: \`${base}\``);
  out.push(`- Pinned now: \`${oldManifest.commit}\``);
  out.push(`- Compare: https://github.com/${FORK}/compare/${oldManifest.commit}...${head}`);
  out.push(`- Own commits on top of the base: ${ownCommits.length}`);
  for (const line of ownCommits) out.push(`  - ${line}`);
  const f = fileChanges(oldManifest, newManifest);
  out.push("", "### Files", "");
  out.push(`${f.changed} changed, ${f.added} new, ${f.removed} gone in the manifest (${(newManifest.files ?? []).length} files).`);
  const show = (list) => list.map((x) => (addedFolders.includes(x) ? `**${x}**` : x)).join(", ") || "none";
  out.push("", `Tree folders before: ${show(oldFolders)}. After: ${show(newFolders)}.`);
  out.push(
    "",
    "`app/src/data/sources.ts` and a campaign fact file in `app/src/rules/campaign/` must fit the tree folders before this is merged.",
  );
  out.push("", "### Numbers of the reference builds", "");
  for (const build of builds) out.push(buildTable(build), "");
  out.push("### Data note", "", dataNoteLine(oldManifest.dataNote, newManifest.dataNote, dataNoteMode));
  out.push(
    "",
    "### To decide",
    "",
    "- [ ] Note about the gems (`data_note`): are the skill gems new?",
    "- [ ] Campaign fact file for the tree version",
    "- [ ] Tests with values of the old game version that turned red",
    "- [ ] README and the planning files",
    "- [ ] Release",
  );
  const text = `${out.join("\n")}\n`;
  if (text.length <= MAX_REPORT_CHARS) return text;
  const note = "\n(Cut: the report was too long.)\n";
  return text.slice(0, MAX_REPORT_CHARS - note.length) + note;
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const tryJson = (path) => {
  try {
    return readJson(path);
  } catch {
    return undefined;
  }
};

/** Reads one directory of the old or new files into the shape pinReport wants. */
export function readSide(dir) {
  const manifest = readJson(join(dir, "pob-manifest.json"));
  const builds = new Map();
  const slot = (name) => {
    if (!builds.has(name)) builds.set(name, { name });
    return builds.get(name);
  };
  for (const file of readdirSync(dir).sort()) {
    const m = /^(.+)\.expected\.json$/.exec(file);
    if (m) slot(`${m[1]}.xml`).numbers = readJson(join(dir, file)).numbers;
    const n = /^(.+)\.nodes\.json$/.exec(file);
    if (n) slot(`${n[1]}.xml`).nodes = readJson(join(dir, file)).nodes;
  }
  const sample = tryJson(join(dir, "expected.json"));
  if (sample) {
    for (const [name, numbers] of Object.entries(sample)) if (name.endsWith(".xml")) slot(name).numbers = numbers;
  }
  return { manifest, builds };
}

export function inputFromDirs(oldDir, newDir, rest = {}) {
  const a = readSide(oldDir);
  const b = readSide(newDir);
  const names = [...new Set([...a.builds.keys(), ...b.builds.keys()])].sort();
  return {
    oldManifest: a.manifest,
    newManifest: b.manifest,
    builds: names.map((name) => ({
      name,
      oldNumbers: a.builds.get(name)?.numbers,
      newNumbers: b.builds.get(name)?.numbers,
      oldNodes: a.builds.get(name)?.nodes,
      newNodes: b.builds.get(name)?.nodes,
    })),
    ...rest,
  };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const oldDir = opt("--old-dir");
  const newDir = opt("--new-dir");
  if (!oldDir || !newDir) {
    console.error("usage: pin-report.mjs --old-dir <dir> --new-dir <dir> [--own-commits <file>] [--data-note-mode keep|set|remove]");
    process.exit(2);
  }
  const commitsFile = opt("--own-commits");
  const ownCommits = commitsFile
    ? readFileSync(commitsFile, "utf8").split("\n").filter((l) => l.trim() !== "")
    : [];
  process.stdout.write(pinReport(inputFromDirs(oldDir, newDir, { ownCommits, dataNoteMode: opt("--data-note-mode") ?? "keep" })));
}

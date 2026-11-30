#!/usr/bin/env node
// The index of the best builds calculated in advance (plan docs/plan/M6-vorab.md), kept on GitHub Pages next to the files.
// Used by .github/workflows/best-builds.yml; no dependencies, invented data in the test.
//
//   node scripts/best-index.mjs plan  --keys keys.json [--index index.json]  -> prints the missing keys as JSON
//   node scripts/best-index.mjs merge --existing <dir> --new <dir> --out <dir> [--release true] [--release-keys keys.json] [--keep 30]
//
// `keys.json` is what `BEST_EXPORT=keys` writes: [{ className, key, file }]. `existing` holds what Pages has now (an
// `index.json` and the files it names; both may be missing on the first run). `new` holds the files of this run (`best.*.json`).
// `out` gets the new `index.json` and the kept files. A set is everything that shares commit, rules and rule version (one
// state of the game data and of the app's rule, all classes); the newest `keep` sets stay; sets of a release run (tag) never go
// and do not count towards `keep`. `--release-keys` (a tag run's plan) marks every set that holds one of those keys as release,
// also when no file is new: the released app asks for exactly those keys. A run without it never removes a mark.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const INDEX_FORMAT = 1;
export const KEEP_SETS = 30;

/** `best:<commit>:<rulesId>:<class>:<tier>:v<n>` -> its parts; null when the key does not look like that. */
export function parseKey(key) {
  if (typeof key !== "string") return null;
  const m = /^best:([^:]+):([^:]+):(.+):([^:]+):v(\d+)$/.exec(key);
  return m ? { commit: m[1], rulesId: m[2], className: m[3], gearTier: m[4], ruleVersion: Number(m[5]) } : null;
}

/** The identity of a set: the state of the game data (commit), the engine's rules and the version of the rule. */
export const setId = (e) => `${e.commit}:${e.rulesId}:v${e.ruleVersion}`;

/** An index as a list of entries; anything that is not a valid index (missing, other format) is an empty one. */
export function readIndex(value) {
  if (!value || typeof value !== "object" || value.format !== INDEX_FORMAT || !Array.isArray(value.files)) return [];
  return value.files.filter(
    (e) =>
      e &&
      typeof e.key === "string" &&
      typeof e.file === "string" &&
      typeof e.publishedAt === "string" &&
      parseKey(e.key) !== null,
  );
}

/** The keys of `keys` that the index does not hold yet, in the order of `keys`. */
export function missingKeys(keys, entries) {
  const have = new Set(entries.map((e) => e.key));
  return keys.filter((k) => !have.has(k.key));
}

/** The index entry of a published file's content; null when it is not one. */
export function entryOf(file, name, release) {
  if (!file || typeof file !== "object" || file.format !== 1) return null;
  const parts = parseKey(file.key);
  if (!parts || typeof file.publishedAt !== "string") return null;
  if (!file.result || file.result.key !== file.key || !file.result.winner || !file.snapshot) return null;
  return { ...parts, key: file.key, file: name, publishedAt: file.publishedAt, release: release === true };
}

/**
 * Puts the entries together: `existing` plus `added` (the same key: the added one wins, a release mark stays), grouped in
 * sets, the newest `keep` sets and every release set kept. Returns { entries, dropped } with the entries newest first.
 */
export function mergeEntries(existing, added, keep = KEEP_SETS, releaseKeys = []) {
  const byKey = new Map();
  for (const e of existing) byKey.set(e.key, e);
  for (const e of added) byKey.set(e.key, { ...e, release: e.release || byKey.get(e.key)?.release === true });
  // a set that holds one of the release keys is a release set, with all its entries
  const wanted = new Set(releaseKeys);
  const marked = new Set([...byKey.values()].filter((e) => wanted.has(e.key)).map(setId));
  let newlyMarked = 0;
  for (const [k, e] of byKey) {
    if (marked.has(setId(e)) && !e.release) {
      byKey.set(k, { ...e, release: true });
      newlyMarked++;
    }
  }
  const sets = new Map();
  for (const e of byKey.values()) {
    const id = setId(e);
    const s = sets.get(id) ?? { id, publishedAt: "", release: false, entries: [] };
    s.entries.push(e);
    if (e.publishedAt > s.publishedAt) s.publishedAt = e.publishedAt;
    if (e.release) s.release = true;
    sets.set(id, s);
  }
  const ordered = [...sets.values()].sort(
    (a, b) => (a.publishedAt < b.publishedAt ? 1 : a.publishedAt > b.publishedAt ? -1 : a.id < b.id ? -1 : 1),
  );
  // release sets do not count towards `keep`
  const plain = ordered.filter((s) => !s.release);
  const kept = ordered.filter((s) => s.release || plain.indexOf(s) < keep);
  const dropped = ordered.filter((s) => !kept.includes(s)).flatMap((s) => s.entries);
  const entries = kept
    .flatMap((s) => s.entries)
    .sort((a, b) =>
      a.publishedAt < b.publishedAt ? 1 : a.publishedAt > b.publishedAt ? -1 : a.file < b.file ? -1 : 1,
    );
  return { entries, dropped, newlyMarked };
}

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
};

/** The merge on disk. Returns { added, dropped, kept, changed }. Existing entries whose file is missing are left out. */
export function mergeDirs({ existingDir, newDir, outDir, release = false, keep = KEEP_SETS, releaseKeys = [] }) {
  const present = readIndex(readJson(join(existingDir, "index.json"))).filter((e) =>
    existsSync(join(existingDir, e.file)),
  );
  const added = [];
  const sources = new Map();
  if (existsSync(newDir)) {
    for (const name of readdirSync(newDir).sort()) {
      if (!/^best\.[a-z0-9._-]+\.json$/.test(name)) continue;
      const entry = entryOf(readJson(join(newDir, name)), name, release);
      if (!entry) continue;
      added.push(entry);
      sources.set(entry.file, join(newDir, name));
    }
  }
  for (const e of present) if (!sources.has(e.file)) sources.set(e.file, join(existingDir, e.file));
  const { entries, dropped, newlyMarked } = mergeEntries(present, added, keep, releaseKeys);
  mkdirSync(outDir, { recursive: true });
  for (const e of entries) {
    const from = sources.get(e.file);
    if (from) copyFileSync(from, join(outDir, e.file));
  }
  writeFileSync(join(outDir, "index.json"), `${JSON.stringify({ format: INDEX_FORMAT, files: entries }, null, 2)}\n`);
  return {
    added: added.length,
    marked: newlyMarked,
    dropped: dropped.length,
    kept: entries.length,
    changed: added.length > 0 || newlyMarked > 0,
  };
}

function args(list) {
  const out = {};
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.startsWith("--")) out[a.slice(2)] = list[i + 1]?.startsWith("--") || list[i + 1] === undefined ? "true" : list[++i];
  }
  return out;
}

function main(argv) {
  const [command, ...rest] = argv;
  const a = args(rest);
  if (command === "plan") {
    const keys = readJson(a.keys);
    if (!Array.isArray(keys)) throw new Error("--keys must name a keys.json");
    const index = a.index ? readIndex(readJson(a.index)) : [];
    const missing = missingKeys(keys, index);
    process.stdout.write(`${JSON.stringify(missing)}\n`);
    return;
  }
  if (command === "merge") {
    const result = mergeDirs({
      existingDir: a.existing,
      newDir: a.new,
      outDir: a.out,
      release: a.release === "true",
      keep: a.keep ? Number(a.keep) : KEEP_SETS,
      releaseKeys: a["release-keys"] ? (readJson(a["release-keys"]) ?? []).map((k) => k.key) : [],
    });
    console.error(JSON.stringify(result));
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${result.changed}\n`);
    return;
  }
  throw new Error("usage: best-index.mjs plan|merge ...");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));

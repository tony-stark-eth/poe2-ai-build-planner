#!/usr/bin/env node
// Rehearsal for gem-templates.lua: take a sample of gems out of a PoB2
// clone's skill templates, let the generator write them back, run PoB2's
// skills exporter and compare the data it makes with the committed data.
//
// usage: node gem-rehearse.mjs <pob2-clone> <extracted-game-files> <work-dir> [actives] [supports] [--seed=S] [--folds=K]
//
//   --seed=S   another sample: the hash that orders the gems also covers S
//              (a held-out check for anything tuned on the default sample)
//   --folds=K  every gem that can be sampled, in K rounds: round i takes out
//              the gems at places i, i+K, ... and the others stay as the
//              material the generator learns from (actives and supports are
//              then ignored). The summary adds up all rounds.
//
// The clone's src/Export/Skills and src/Data are reset first and stay changed
// afterwards (reset with `git -C <clone> checkout -- . && git -C <clone> clean -fdq`).
// The sample is chosen by a hash of the gem effect ids, so it is the same on
// every run against the same templates. Everything written goes to <work-dir>
// (game data: keep it out of the repository). The summary on stdout names no
// skill; the per-gem table is in <work-dir>/rehearsal.tsv.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const options = Object.fromEntries(
	args.filter((a) => a.startsWith("--")).map((a) => a.slice(2).split("=")).map(([k, v]) => [k, v ?? "1"]),
);
const [cloneArg, rawArg, workArg, activesArg = "20", supportsArg = "10"] = args.filter((a) => !a.startsWith("--"));
if (!cloneArg || !rawArg || !workArg) {
	console.error(
		"usage: node gem-rehearse.mjs <pob2-clone> <extracted-game-files> <work-dir> [actives] [supports] [--seed=S] [--folds=K]",
	);
	process.exit(2);
}
const seed = options.seed ?? "";
const folds = options.folds ? Number(options.folds) : 0;
const clone = resolve(cloneArg);
const raw = resolve(rawArg);
const work = resolve(workArg);
const here = dirname(fileURLToPath(import.meta.url));
mkdirSync(work, { recursive: true });

const ACTIVE_FILES = ["act_str", "act_dex", "act_int", "other"];
const SUPPORT_FILES = ["sup_str", "sup_dex", "sup_int"];
const skillsDir = join(clone, "src/Export/Skills");

function git(...args) {
	return execFileSync("git", ["-C", clone, ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
}

function runHarness(dir, env, ...scripts) {
	const out = join(dir, "harness");
	try {
		execFileSync(join(here, "run.sh"), [clone, raw, ...scripts], {
			env: { ...process.env, ...env, WORK: out },
			stdio: ["ignore", "ignore", "inherit"],
		});
	} catch (error) {
		console.error(`harness failed (see ${out}/stdout.log)`);
		throw error;
	}
	return readFileSync(join(out, "stdout.log"), "utf8");
}

// Entries of a template file: id, first line of its head, #skillEnd line.
const HEAD = new Set(["from", "noGem", "minionList", "addSkillTypes", "hideFromSideBar"]);
function entriesOf(lines) {
	const entries = [];
	let open = null;
	lines.forEach((line, i) => {
		const m = line.match(/^#(\w+) ?(.*)$/);
		if (!m) return;
		if (m[1] === "skill") {
			let head = i;
			while (head > 0 && HEAD.has((lines[head - 1].match(/^#(\w+)/) ?? [])[1])) head--;
			open = { id: m[2].split(/\s/)[0], head, first: i };
		} else if (m[1] === "skillEnd" && open) {
			entries.push({ ...open, last: i });
			open = null;
		}
	});
	return entries;
}

function sha(text) {
	return createHash("sha256").update(text).digest("hex");
}

// 1. Clean clone, list what the templates hold.
git("checkout", "--", "src/Export/Skills", "src/Data");
git("clean", "-fdq", "src/Export/Skills", "src/Data");
const report = runHarness(work, { POBX_GEMS_MODE: "report" }, "/harness/gem-templates.lua");
const gems = new Map(); // gemEffect -> { files:Set, granted:[] }
const grantedUse = new Map();
for (const line of report.split("\n")) {
	const [tag, file, gem, granted] = line.split("\t");
	if (tag !== "##HAS") continue;
	if (!gems.has(gem)) gems.set(gem, { files: new Set(), granted: [] });
	gems.get(gem).files.add(file);
	gems.get(gem).granted.push(granted);
	grantedUse.set(granted, (grantedUse.get(granted) ?? 0) + 1);
}

// 2. Sample: gems that stand whole in one file and share no entry with another gem.
const templateLines = Object.fromEntries(
	[...ACTIVE_FILES, ...SUPPORT_FILES].map((f) => [f, readFileSync(join(skillsDir, `${f}.txt`), "utf8").split("\n")]),
);
const entryCount = new Map();
for (const lines of Object.values(templateLines)) {
	for (const e of entriesOf(lines)) entryCount.set(e.id, (entryCount.get(e.id) ?? 0) + 1);
}
function candidates(files) {
	const byFile = new Map(files.map((f) => [f, []]));
	for (const [gem, info] of gems) {
		if (info.files.size !== 1) continue;
		const file = [...info.files][0];
		if (!byFile.has(file)) continue;
		if (info.granted.some((g) => grantedUse.get(g) !== 1 || entryCount.get(g) !== 1)) continue;
		byFile.get(file).push(gem);
	}
	for (const list of byFile.values()) list.sort((a, b) => sha(seed + a).localeCompare(sha(seed + b)));
	return byFile;
}
function pick(files, n) {
	const byFile = candidates(files);
	const out = [];
	for (let i = 0; out.length < n; i++) {
		let added = false;
		for (const f of files) {
			const g = byFile.get(f)[i];
			if (g && out.length < n) {
				out.push(g);
				added = true;
			}
		}
		if (!added) break;
	}
	return out;
}
const rounds = [];
if (folds > 0) {
	const actives = pick(ACTIVE_FILES, Number.POSITIVE_INFINITY);
	const supports = pick(SUPPORT_FILES, Number.POSITIVE_INFINITY);
	for (let i = 0; i < folds; i++) {
		const of = (list) => list.filter((_, j) => j % folds === i);
		rounds.push({ sample: [...of(actives), ...of(supports)], dir: join(work, `fold-${i}`) });
	}
} else {
	rounds.push({ sample: [...pick(ACTIVE_FILES, Number(activesArg)), ...pick(SUPPORT_FILES, Number(supportsArg))], dir: work });
}

function rehearse(sample, dir) {
	mkdirSync(dir, { recursive: true });
	git("checkout", "--", "src/Export/Skills", "src/Data");
	git("clean", "-fdq", "src/Export/Skills", "src/Data");

	// 3. Take the sample out of the templates, keep the hand-written text.
	const hand = new Map(); // granted -> lines of the hand-written entry
	const fileOf = new Map();
	for (const gem of sample) {
		const info = gems.get(gem);
		const file = [...info.files][0];
		const lines = templateLines[file];
		for (const e of entriesOf(lines)) {
			if (info.granted.includes(e.id)) {
				hand.set(e.id, lines.slice(e.head, e.last + 1));
				fileOf.set(e.id, file);
			}
		}
	}
	for (const [file, lines] of Object.entries(templateLines)) {
		const drop = new Set();
		for (const e of entriesOf(lines)) {
			if (!hand.has(e.id) || fileOf.get(e.id) !== file) continue;
			for (let i = e.head; i <= e.last; i++) drop.add(i);
			if (lines[e.last + 1] === "") drop.add(e.last + 1);
		}
		if (drop.size) writeFileSync(join(skillsDir, `${file}.txt`), lines.filter((_, i) => !drop.has(i)).join("\n"));
	}

	// 4. Generate them back and export.
	const out = runHarness(
		dir,
		{ POBX_GEMS_MODE: "write", POBX_GEMS_ONLY: sample.join(",") },
		"/harness/gem-templates.lua",
		"skills",
	);
	writeFileSync(join(dir, "templates.diff"), git("diff", "src/Export/Skills"));
	const summaryLine = out.split("\n").find((l) => l.startsWith("@@@ gem templates")) ?? "";

	// 5. Compare per skill block and the files as a whole.
	const rows = [];
	const dataNow = Object.fromEntries(
		[...ACTIVE_FILES, ...SUPPORT_FILES].map((f) => [f, blocks(readFileSync(join(clone, `src/Data/Skills/${f}.lua`), "utf8"))]),
	);
	for (const [granted, handLines] of hand) {
		const file = fileOf.get(granted);
		const before = dataBefore[file].get(granted);
		const gen = generatedEntry(granted);
		const after = gen ? dataNow[gen.file].get(granted) : undefined;
		let verdict;
		if (!after) verdict = "missing";
		else if (before === after) verdict = "identical";
		else if (meaning(before) === meaning(after)) verdict = "sameMeaning";
		else verdict = "differ";
		const classes = gen ? classify(handLines, gen.lines) : ["notGenerated"];
		if (gen && gen.file !== file) classes.push("file");
		const kind = file.startsWith("sup_") ? "support" : "active";
		rows.push({ kind, file, granted, verdict, classes, flagSets: gen ? flagSets(handLines, gen.lines) : [] });
		writeFileSync(join(dir, `entry-${granted}.hand.txt`), handLines.join("\n") + "\n");
		if (gen) writeFileSync(join(dir, `entry-${granted}.gen.txt`), gen.lines.join("\n") + "\n");
	}
	writeFileSync(
		join(dir, "rehearsal.tsv"),
		["kind\tfile\tgranted\tverdict\tclasses", ...rows.map((r) => [r.kind, r.file, r.granted, r.verdict, r.classes.join(",")].join("\t"))].join(
			"\n",
		) + "\n",
	);
	writeFileSync(join(dir, "data.diff"), git("diff", "src/Data"));

	// Other data that moved: blocks of skills outside the sample, and Gems.lua.
	const outside = [];
	for (const file of [...ACTIVE_FILES, ...SUPPORT_FILES]) {
		const b = blocks(readFileSync(join(clone, `src/Data/Skills/${file}.lua`), "utf8"));
		for (const [id, text] of dataBefore[file]) if (!hand.has(id) && b.get(id) !== text) outside.push(id);
	}
	writeFileSync(join(dir, "outside.txt"), outside.join("\n") + "\n");
	const gemsDiff = git("diff", "--stat", "src/Data/Gems.lua").trim();
	return { rows, outside, gemsDiff, summaryLine, gems: sample.length };
}

function blocks(text) {
	const map = new Map();
	const parts = text.split(/^(?=skills\[")/m);
	for (const part of parts) {
		const m = part.match(/^skills\["([^"]+)"\]/);
		if (m) map.set(m[1], part.trimEnd());
	}
	return map;
}
const dataBefore = Object.fromEntries(
	[...ACTIVE_FILES, ...SUPPORT_FILES].map((f) => [f, blocks(git("show", `HEAD:src/Data/Skills/${f}.lua`))]),
);
function generatedEntry(granted) {
	for (const file of [...ACTIVE_FILES, ...SUPPORT_FILES]) {
		const lines = readFileSync(join(skillsDir, `${file}.txt`), "utf8").split("\n");
		const e = entriesOf(lines).find((x) => x.id === granted);
		if (e) return { file, lines: lines.slice(e.head, e.last + 1) };
	}
	return null;
}
// The same data up to the order of the base flags (PoB2 reads them as a set).
function meaning(block) {
	return block?.replace(/baseFlags = \{\n([^}]*)\}/g, (_, body) => `baseFlags = {\n${body.split("\n").sort().join("\n")}}`);
}
const directives = (ls, d) => ls.filter((l) => l.startsWith(`#${d}`));
const luaLines = (ls) => ls.filter((l) => !l.startsWith("#") && l.trim() !== "" && !l.trimStart().startsWith("--"));
const flagLists = (ls) => directives(ls, "flags").map((l) => l.replace(/^#flags ?/, "").split(/\s+/).filter(Boolean));
function classify(handLines, genLines) {
	const classes = [];
	if (luaLines(handLines).join("\n") !== luaLines(genLines).join("\n")) classes.push("lua");
	if (directives(handLines, "baseMod").join("|") !== directives(genLines, "baseMod").join("|")) classes.push("baseMod");
	const sets = (ls) => directives(ls, "set ").join("|");
	if (sets(handLines) !== sets(genLines)) classes.push("sets");
	const flags = (ls) =>
		flagLists(ls)
			.map((l) => [...l].sort().join(" "))
			.join("|");
	const flagsInOrder = (ls) => flagLists(ls).map((l) => l.join(" ")).join("|");
	if (flags(handLines) !== flags(genLines)) classes.push("flags");
	else if (flagsInOrder(handLines) !== flagsInOrder(genLines)) classes.push("flagOrder");
	for (const d of ["from", "noGem", "minionList", "addSkillTypes", "hideFromSideBar"]) {
		const a = directives(handLines, d).map((l) => l.toLowerCase()).join("|");
		if (a !== directives(genLines, d).map((l) => l.toLowerCase()).join("|")) classes.push(d);
	}
	const named = (ls) => ls.filter((l) => /^#skill \S+ ./.test(l)).join("|");
	if (named(handLines) !== named(genLines)) classes.push("displayName");
	return classes;
}
// Per #set line of the hand-written entry: are its flags the same as the
// generated set of that id (as a set; and for the main flags)?
const MAIN_FLAGS = ["attack", "spell", "melee", "projectile", "minion", "totem"];
function flagSets(handLines, genLines) {
	const bySet = (ls) => {
		const map = new Map();
		let set = null;
		for (const l of ls) {
			if (l.startsWith("#set ")) set = l.slice(5).trim();
			else if (l.startsWith("#flags") && set) map.set(set, l.replace(/^#flags ?/, "").split(/\s+/).filter(Boolean));
		}
		return map;
	};
	const h = bySet(handLines);
	const g = bySet(genLines);
	const out = [];
	for (const [set, flags] of h) {
		const gen = g.get(set) ?? [];
		const same = (a, b) => [...a].sort().join(" ") === [...b].sort().join(" ");
		const main = (l) => l.filter((f) => MAIN_FLAGS.includes(f));
		out.push({ exact: same(flags, gen), main: same(main(flags), main(gen)), order: flags.join(" ") === gen.join(" ") });
	}
	return out;
}

const results = rounds.map((r) => rehearse(r.sample, r.dir));
const rows = results.flatMap((r) => r.rows);
const outside = results.flatMap((r) => r.outside);
const gemsChanged = results.map((r) => r.gemsDiff).filter(Boolean);
if (folds > 0) {
	writeFileSync(
		join(work, "rehearsal.tsv"),
		["kind\tfile\tgranted\tverdict\tclasses", ...rows.map((r) => [r.kind, r.file, r.granted, r.verdict, r.classes.join(",")].join("\t"))].join(
			"\n",
		) + "\n",
	);
}
const classCount = {};
for (const r of rows) if (r.verdict !== "identical") for (const c of r.classes) classCount[c] = (classCount[c] ?? 0) + 1;
const count = (list, v) => list.filter((r) => r.verdict === v).length;
for (const r of results) console.log(r.summaryLine);
console.log(
	`${folds > 0 ? `${folds} rounds, ` : ""}sample: ${results.reduce((a, r) => a + r.gems, 0)} gems, ${rows.length} skill entries${seed ? ` (seed ${seed})` : ""}`,
);
for (const k of ["active", "support"]) {
	const list = rows.filter((r) => r.kind === k);
	console.log(
		`${k}: ${list.length} entries, ${count(list, "identical")} identical data, ${count(list, "sameMeaning")} same up to flag order, ${count(list, "differ")} differ, ${count(list, "missing")} missing`,
	);
}
const withFlags = rows.filter((r) => r.flagSets.length);
const setsAll = rows.flatMap((r) => r.flagSets);
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)} %` : "-");
console.log(
	`flags (entries with #flags): ${withFlags.filter((r) => !r.classes.includes("flags")).length} as written by hand, ${withFlags.filter((r) => r.classes.includes("flags")).length} different`,
);
console.log(
	`flags per set: ${setsAll.length} sets, exact ${pct(setsAll.filter((s) => s.exact).length, setsAll.length)}, main flags ${pct(setsAll.filter((s) => s.main).length, setsAll.length)}, in the same order ${pct(setsAll.filter((s) => s.order).length, setsAll.length)}`,
);
console.log(`classes among differing entries: ${JSON.stringify(classCount)}`);
console.log(`entries outside the sample whose data changed: ${outside.length}`);
console.log(`Gems.lua: ${gemsChanged.length ? gemsChanged.join("; ") : "identical"}`);
console.log(`details: ${work}/${folds > 0 ? "rehearsal.tsv, fold-*/" : ""}rehearsal.tsv, templates.diff, data.diff, entry-*.txt`);

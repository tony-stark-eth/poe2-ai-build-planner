#!/usr/bin/env node
// Rehearsal for gem-templates.lua: take a sample of gems out of a PoB2
// clone's skill templates, let the generator write them back, run PoB2's
// skills exporter and compare the data it makes with the committed data.
//
// usage: node gem-rehearse.mjs <pob2-clone> <extracted-game-files> <work-dir> [actives] [supports]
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

const [cloneArg, rawArg, workArg, activesArg = "20", supportsArg = "10"] = process.argv.slice(2);
if (!cloneArg || !rawArg || !workArg) {
	console.error("usage: node gem-rehearse.mjs <pob2-clone> <extracted-game-files> <work-dir> [actives] [supports]");
	process.exit(2);
}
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

function runHarness(env, ...scripts) {
	const out = join(work, "harness");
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
const report = runHarness({ POBX_GEMS_MODE: "report" }, "/harness/gem-templates.lua");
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
	for (const list of byFile.values()) list.sort((a, b) => sha(a).localeCompare(sha(b)));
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
const sample = [...pick(ACTIVE_FILES, Number(activesArg)), ...pick(SUPPORT_FILES, Number(supportsArg))];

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
	{ POBX_GEMS_MODE: "write", POBX_GEMS_ONLY: sample.join(",") },
	"/harness/gem-templates.lua",
	"skills",
);
writeFileSync(join(work, "templates.diff"), git("diff", "src/Export/Skills"));
const summaryLine = out.split("\n").find((l) => l.startsWith("@@@ gem templates")) ?? "";

// 5. Compare per skill block and the files as a whole.
function blocks(text) {
	const map = new Map();
	const parts = text.split(/^(?=skills\[")/m);
	for (const part of parts) {
		const m = part.match(/^skills\["([^"]+)"\]/);
		if (m) map.set(m[1], part.trimEnd());
	}
	return map;
}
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
function classify(handLines, genLines) {
	const classes = [];
	const directives = (ls, d) => ls.filter((l) => l.startsWith(`#${d}`));
	const lua = handLines.filter((l) => !l.startsWith("#") && l.trim() !== "" && !l.startsWith("--"));
	if (lua.length) classes.push("lua");
	if (directives(handLines, "baseMod").length) classes.push("baseMod");
	const sets = (ls) => directives(ls, "set ").join("|");
	if (sets(handLines) !== sets(genLines)) classes.push("sets");
	const flags = (ls) =>
		directives(ls, "flags")
			.map((l) => l.replace(/^#flags ?/, "").split(/\s+/).filter(Boolean).sort().join(" "))
			.join("|");
	const flagsInOrder = (ls) => directives(ls, "flags").map((l) => l.replace(/^#flags ?/, "").trim()).join("|");
	if (flags(handLines) !== flags(genLines)) classes.push("flags");
	else if (flagsInOrder(handLines) !== flagsInOrder(genLines)) classes.push("flagOrder");
	for (const d of ["from", "noGem", "minionList", "addSkillTypes", "hideFromSideBar"]) {
		const a = directives(handLines, d).map((l) => l.toLowerCase()).join("|");
		if (a !== directives(genLines, d).map((l) => l.toLowerCase()).join("|")) classes.push(d);
	}
	if (handLines[0]?.match(/^#skill \S+ ./) || handLines.some((l) => /^#skill \S+ ./.test(l))) classes.push("displayName");
	return classes;
}

const rows = [];
const classCount = {};
const flagExact = { yes: 0, no: 0 };
const dataNow = Object.fromEntries(
	[...ACTIVE_FILES, ...SUPPORT_FILES].map((f) => [f, blocks(readFileSync(join(clone, `src/Data/Skills/${f}.lua`), "utf8"))]),
);
const dataBefore = Object.fromEntries(
	[...ACTIVE_FILES, ...SUPPORT_FILES].map((f) => [f, blocks(git("show", `HEAD:src/Data/Skills/${f}.lua`))]),
);
const totals = { identical: 0, sameMeaning: 0, differ: 0, missing: 0 };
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
	totals[verdict]++;
	const classes = gen ? classify(handLines, gen.lines) : ["notGenerated"];
	if (gen && gen.file !== file) classes.push("file");
	if (gen && handLines.some((l) => l.startsWith("#flags"))) {
		flagExact[classes.includes("flags") ? "no" : "yes"]++;
	}
	if (verdict !== "identical") for (const c of classes) classCount[c] = (classCount[c] ?? 0) + 1;
	const kind = file.startsWith("sup_") ? "support" : "active";
	rows.push([kind, file, granted, verdict, classes.join(",")].join("\t"));
	writeFileSync(join(work, `entry-${granted}.hand.txt`), handLines.join("\n") + "\n");
	if (gen) writeFileSync(join(work, `entry-${granted}.gen.txt`), gen.lines.join("\n") + "\n");
}
writeFileSync(join(work, "rehearsal.tsv"), ["kind\tfile\tgranted\tverdict\tclasses", ...rows].join("\n") + "\n");
writeFileSync(join(work, "data.diff"), git("diff", "src/Data"));

// Other data that moved: blocks of skills outside the sample, and Gems.lua.
const outside = [];
for (const file of [...ACTIVE_FILES, ...SUPPORT_FILES]) {
	const dataFile = `src/Data/Skills/${file}.lua`;
	const a = blocks(git("show", `HEAD:${dataFile}`));
	const b = blocks(readFileSync(join(clone, dataFile), "utf8"));
	for (const [id, text] of a) if (!hand.has(id) && b.get(id) !== text) outside.push(id);
}
const gemsDiff = git("diff", "--stat", "src/Data/Gems.lua").trim();

const byKind = (k) => rows.filter((r) => r.startsWith(k));
const count = (list, v) => list.filter((r) => r.split("\t")[3] === v).length;
console.log(summaryLine);
console.log(`sample: ${sample.length} gems, ${hand.size} skill entries`);
for (const k of ["active", "support"]) {
	const list = byKind(k);
	console.log(
		`${k}: ${list.length} entries, ${count(list, "identical")} identical data, ${count(list, "sameMeaning")} same up to flag order, ${count(list, "differ")} differ, ${count(list, "missing")} missing`,
	);
}
console.log(`flags (entries with #flags): ${flagExact.yes} as written by hand, ${flagExact.no} different`);
console.log(`classes among differing entries: ${JSON.stringify(classCount)}`);
console.log(`entries outside the sample whose data changed: ${outside.length}`);
writeFileSync(join(work, "outside.txt"), outside.join("\n") + "\n");
console.log(`Gems.lua: ${gemsDiff || "identical"}`);
console.log(`details: ${work}/rehearsal.tsv, templates.diff, data.diff, entry-*.txt`);

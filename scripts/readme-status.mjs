#!/usr/bin/env node
// Rewrites the milestone table in README.md from the checkboxes in task_plan.md.
//
//   node scripts/readme-status.mjs          rewrite the block between the status markers
//   node scripts/readme-status.mjs --check  exit 1 when the block is out of date (used by CI)
//
// task_plan.md is written in German, the README in English. The table below holds the English name and
// target date of each milestone, next to the German heading it was translated from. When a heading in
// task_plan.md changes, the script stops until the English text here has been brought in line.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MILESTONES = {
  M0: { heading: "Fundament (bis 29. November)", name: "Foundation", target: "29 Nov" },
  M1: { heading: "Baum-Erlebnis (bis 2. Dezember)", name: "Passive tree", target: "2 Dec" },
  M2: { heading: "Rechenkern (bis 5. Dezember)", name: "Calculation engine", target: "5 Dec" },
  M3: {
    heading: "Optimierer „Bestes Build für Klasse X ab Level Y\" (bis 8. Dezember)",
    name: "Optimizer: best build for a class from a given level",
    target: "8 Dec",
  },
  M4: { heading: "1.0-Daten und Auslieferung (8. bis 10. Dezember)", name: "1.0 data and packaging", target: "10 Dec" },
  M4b: {
    heading: "Level-Leitfaden und Assistent (bis 10. Dezember)",
    name: "Leveling guide and AI assistant",
    target: "10 Dec",
  },
  M5: { heading: "Starttag (11. Dezember)", name: "Launch day, version 0.1", target: "11 Dec" },
  M6: {
    heading: "Nach dem Start (bis etwa 24. Dezember)",
    name: "After launch: plan backwards from a skill, chat in the app, faster engine",
    target: "about 24 Dec",
  },
  M7: { heading: "Android-Feinschliff (vor dem Start, bis 10. Dezember)", name: "Android polish", target: "10 Dec" },
  M8: {
    heading: "Overlay im Spiel (Vorschlag vom 25. Dezember, wartet auf Freigabe)",
    name: "In-game overlay on PC (a proposal, not decided yet)",
    target: "open",
  },
};

/** Milestones that make up the first release. */
const LAUNCH = ["M0", "M1", "M2", "M3", "M4", "M4b", "M5"];

const START = "<!-- status:start -->";
const END = "<!-- status:end -->";
const BAR_CELLS = 10;

export function parsePlan(text) {
  const found = [];
  let current = null;
  for (const line of text.split("\n")) {
    const heading = /^### (M\d+[a-z]?) (.+?)\s*$/.exec(line);
    if (heading) {
      current = { id: heading[1], heading: heading[2], done: 0, total: 0 };
      found.push(current);
    } else if (/^#{1,3} /.test(line)) {
      current = null;
    } else if (current) {
      const box = /^- \[( |x)\] /.exec(line);
      if (box) {
        current.total += 1;
        if (box[1] === "x") current.done += 1;
      }
    }
  }
  return found;
}

function bar(done, total) {
  const filled = total === 0 ? 0 : Math.floor((done / total) * BAR_CELLS);
  return "█".repeat(filled) + "░".repeat(BAR_CELLS - filled);
}

function state(done, total) {
  if (total > 0 && done === total) return "✅ done";
  return done > 0 ? "🚧 in progress" : "⏳ planned";
}

export function renderStatus(planText) {
  const found = parsePlan(planText);
  const problems = [];
  for (const m of found) {
    const known = MILESTONES[m.id];
    if (!known) problems.push(`${m.id} is in task_plan.md but not in scripts/readme-status.mjs`);
    else if (known.heading !== m.heading)
      problems.push(`${m.id}: heading is now "${m.heading}"; update the English name and target in scripts/readme-status.mjs`);
  }
  for (const id of Object.keys(MILESTONES)) {
    if (!found.some((m) => m.id === id)) problems.push(`${id} is in scripts/readme-status.mjs but not in task_plan.md`);
  }
  if (problems.length > 0) throw new Error(problems.join("\n"));

  const launch = found.filter((m) => LAUNCH.includes(m.id));
  const done = launch.reduce((sum, m) => sum + m.done, 0);
  const total = launch.reduce((sum, m) => sum + m.total, 0);
  const rows = found.map((m) => {
    const { name, target } = MILESTONES[m.id];
    return `| ${m.id} | ${name} | ${target} | \`${bar(m.done, m.total)}\` ${m.done}/${m.total} | ${state(m.done, m.total)} |`;
  });
  return [
    `**First release (${LAUNCH[0]} to ${LAUNCH[LAUNCH.length - 1]}): ${done} of ${total} tasks done** \`${bar(done, total)}\``,
    "",
    "| | Milestone | Target (2026) | Tasks | State |",
    "|---|---|---|---|---|",
    ...rows,
  ].join("\n");
}

export function replaceBlock(readme, block) {
  const from = readme.indexOf(START);
  const to = readme.indexOf(END);
  if (from < 0 || to < from) throw new Error(`README.md needs the markers ${START} and ${END}`);
  return `${readme.slice(0, from + START.length)}\n${block}\n${readme.slice(to)}`;
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const readmePath = join(root, "README.md");
  const readme = readFileSync(readmePath, "utf8");
  const next = replaceBlock(readme, renderStatus(readFileSync(join(root, "task_plan.md"), "utf8")));
  if (process.argv.includes("--check")) {
    if (next !== readme) {
      console.error("README.md: the status table does not match task_plan.md. Run: node scripts/readme-status.mjs");
      process.exit(1);
    }
    console.log("README.md: status table is up to date");
    return;
  }
  if (next !== readme) writeFileSync(readmePath, next);
  console.log(next === readme ? "README.md: nothing to change" : "README.md: status table rewritten");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

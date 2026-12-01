// Fails when a spec file with live tests (@live) runs in no group of the `live` job in .github/workflows/ci.yml.
// Specs that must stay out of CI are listed in NOT_IN_CI; they skip themselves unless E2E_ONLY names them.
// Run from the repository root: node scripts/ci-live-coverage.mjs
import { readdirSync, readFileSync } from "node:fs";

const NOT_IN_CI = ["bestbuild", "bestexport", "bridge", "rank-measure"];

const workflow = readFileSync(".github/workflows/ci.yml", "utf8");
// the matrix lines look like:  files: e2e/figure.spec.ts e2e/other.spec.ts
const grouped = new Set(
  [...workflow.matchAll(/^\s*files:\s*(.+?)\s*$/gm)].flatMap((m) => m[1].split(/\s+/)),
);
if (grouped.size === 0) {
  console.error("No `files:` lines found in the live matrix of ci.yml.");
  process.exit(1);
}

const live = readdirSync("app/e2e")
  .filter((f) => f.endsWith(".spec.ts"))
  .filter((f) => readFileSync(`app/e2e/${f}`, "utf8").includes("@live"));

const problems = [];
for (const f of live) {
  const name = f.replace(/\.spec\.ts$/, "");
  const inGroup = grouped.has(`e2e/${f}`);
  if (NOT_IN_CI.includes(name)) {
    if (inGroup) problems.push(`${f} is on the not-in-CI list but is in a live group`);
  } else if (!inGroup) {
    problems.push(`${f} has @live tests but is in no live group of ci.yml (add it to a group or to NOT_IN_CI)`);
  }
}
for (const g of grouped) {
  if (!live.includes(g.replace(/^e2e\//, ""))) problems.push(`${g} is in a live group but is no spec file with @live tests`);
}

if (problems.length > 0) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log(`${live.length} live spec files: ${grouped.size} in groups, ${live.length - grouped.size} not in CI.`);

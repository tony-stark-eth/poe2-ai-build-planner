// A change of the fact files changes what the best-build rule finds, but their id is not part of the key a result is kept and
// published under (`bestKey`: commit, rules id, class, tier, BEST_RULE_VERSION). So such a change must raise BEST_RULE_VERSION,
// or players would be served results calculated with the old facts. A file that is only added does not count: it is the
// file of a new game version (campaign.ts and skill-facts.ts pick the file of the pinned tree version), so it changes no
// result of the version that is pinned now, and the pin that moves to it changes the key anyway.
//
//   node scripts/rule-version-check.mjs <base ref>    compares HEAD with the merge base (CI, pull requests only)
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const WATCHED = ["app/src/rules/skill-facts/", "app/src/rules/campaign/"];
export const VERSION_FILE = "app/src/best/rule.ts";

/** True when `diff` (a unified diff of the version file) changes the line that sets BEST_RULE_VERSION. */
export function raisesVersion(diff) {
  return diff.split("\n").some((l) => /^[+-]\s*export const BEST_RULE_VERSION\b/.test(l));
}

/** `{ ok, watched }`: the watched files that changed, and whether the check passes. */
export function check(changedFiles, versionDiff) {
  const watched = changedFiles.filter((f) => WATCHED.some((p) => f.startsWith(p)));
  return { ok: watched.length === 0 || raisesVersion(versionDiff), watched };
}

function main() {
  const base = process.argv[2];
  if (!base) throw new Error("usage: node scripts/rule-version-check.mjs <base ref>");
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
  const range = `${base}...HEAD`;
  const files = git("diff", "--name-only", "--diff-filter=a", range).split("\n").filter(Boolean);
  const { ok, watched } = check(files, git("diff", range, "--", VERSION_FILE));
  if (!ok) {
    console.error(`::error::${watched.join(", ")} changed, but BEST_RULE_VERSION in ${VERSION_FILE} was not raised.`);
    console.error("Results are kept and published under a key without the facts id: raise BEST_RULE_VERSION.");
    process.exitCode = 1;
  } else console.log(watched.length ? "BEST_RULE_VERSION was raised with the fact files" : "no fact file changed");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();

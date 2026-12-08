import assert from "node:assert/strict";
import { test } from "node:test";
import { check, raisesVersion } from "./rule-version-check.mjs";

const bump = "-export const BEST_RULE_VERSION = 18;\n+export const BEST_RULE_VERSION = 19;\n";

test("a version line that changed counts, a context line does not", () => {
  assert.equal(raisesVersion(bump), true);
  assert.equal(raisesVersion(" export const BEST_RULE_VERSION = 18;\n+// note\n"), false);
  assert.equal(raisesVersion(""), false);
});

test("a changed fact file without a raised version fails", () => {
  const r = check(["app/src/rules/skill-facts/9.9.json", "README.md"], "");
  assert.equal(r.ok, false);
  assert.deepEqual(r.watched, ["app/src/rules/skill-facts/9.9.json"]);
  assert.equal(check(["app/src/rules/campaign/9.9.json"], "").ok, false);
});

test("a raised version, or no fact file, passes", () => {
  assert.equal(check(["app/src/rules/skill-facts/9.9.json"], bump).ok, true);
  assert.equal(check(["app/src/rules/skill-facts.ts", "app/src/best/run.ts"], "").ok, true);
});

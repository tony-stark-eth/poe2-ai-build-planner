import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const script = join(process.cwd(), "scripts/check-versions.mjs");

describe("the app version", () => {
  it("is the same in package.json, tauri.conf.json and Cargo.toml", () => {
    const out = execFileSync("node", [script], { encoding: "utf8" }).trim();
    expect(out).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("must equal the tag when one is given", () => {
    const version = execFileSync("node", [script], { encoding: "utf8" }).trim();
    expect(spawnSync("node", [script, `v${version}`]).status).toBe(0);
    const wrong = spawnSync("node", [script, "v99.0.0"], { encoding: "utf8" });
    expect(wrong.status).toBe(1);
    expect(wrong.stderr).toContain("v99.0.0");
  });
});

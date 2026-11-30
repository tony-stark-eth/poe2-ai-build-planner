// A build PoB2 calculates nothing for gives a sentence, not a Lua error; the report functions cope with a missing output.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { bareEngine, pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

describe("a build PoB2 gives no result for", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let xml;
  before(async () => {
    // The whole clone is mounted (no manifest): PoB2 opens files on the failing path that the manifest does not list.
    ({ pob } = await pobEngine({ clone }));
    xml = readFileSync(join(app, "engine", "reference", "druid-oracle.xml"), "utf8");
  });

  it("answers a sentence with the tree versions when the build asks for a tree PoB2 does not know", () => {
    const unknown = xml.replace(/treeVersion="[^"]*"/, 'treeVersion="9_9"');
    assert.notEqual(unknown, xml);
    assert.throws(
      () => pob.engine.call("loadBuild", unknown),
      (e) => {
        const text = String(e.message ?? e);
        const first = text.split("\n")[0];
        assert.match(
          first,
          /^Path of Building 2 gave no result for this build\. The build asks for tree version 9_9, Path of Building 2 knows \d+_\d+\.$/,
        );
        assert.doesNotMatch(text, /attempt to index|report\.lua/);
        return true;
      },
    );
  });
});

describe("the report functions", () => {
  it("give empty answers for a missing output instead of indexing it", async () => {
    const engine = await bareEngine();
    const answer = engine.run(
      `local report = dofile("/engine/report.lua")
       local out = {}
       out[#out + 1] = report.json(nil, report.stats)
       out[#out + 1] = report.json(nil)
       out[#out + 1] = report.lines(nil)
       out[#out + 1] = tostring(report.figure(nil))
       out[#out + 1] = tostring(report.kind(nil))
       out[#out + 1] = tostring(report.minionLimit(nil))
       out[#out + 1] = tostring(report.skillUse({}, nil, {}).castTime)
       return table.concat(out, "|")`,
      "=missing-output",
    );
    assert.match(answer, /"TotalDPS":null/);
    assert.match(answer, /CHECK TotalDPS=nan/);
    assert.match(answer, /\|0\|nil\|nil\|nil$/);
  });
});

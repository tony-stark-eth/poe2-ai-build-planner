// Writes the passive node ids PoB2 holds for each reference build, and PoB2's own point count, to <name>.nodes.json next
// to the build.
// The Vitest test src/tree/reference-ids.test.ts checks them against the app's tree built from the real export.
// Usage: build.sh engine-ids <PoB2 clone>   (node ids.mjs <clone> <manifest.json>)
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { APP, pobEngine } from "./load.mjs";

const [clone, manifestPath] = process.argv.slice(2);
if (!clone || !manifestPath) {
  console.error("usage: ids.mjs <clone> <manifest.json>");
  process.exit(2);
}
const { pob } = await pobEngine({ clone, manifest: JSON.parse(readFileSync(manifestPath, "utf8")) });
const dir = join(APP, "engine", "reference");
for (const file of readdirSync(dir).filter((f) => f.endsWith(".xml"))) {
  const build = pob.loadBuild(readFileSync(join(dir, file), "utf8"));
  const out = join(dir, file.replace(/\.xml$/, ".nodes.json"));
  // PoB2's own point count (CountAllocNodes, EstimatePlayerProgress): what the app's counter must show after an import.
  const [used, ascendancyUsed, w1, w2, extra, max] = pob.engine.call("countPoints").split(",").map(Number);
  const points = {
    passiveUsed: used - Math.min(w1, w2),
    passiveMax: max,
    ascendancyUsed,
    extra,
    freeNodes: build.points.freeNodes,
  };
  writeFileSync(out, `${JSON.stringify({ nodes: build.nodes, points })}\n`);
  console.error(`${file}: ${build.nodes.length} nodes -> ${out}`);
}

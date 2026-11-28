// Runs PoB2 on the WebAssembly engine under Node and prints the headline numbers of builds as CHECK lines.
// node --stack-size=4000 run.mjs <clone> <manifest.json> <build.xml>...
import { readFileSync } from "node:fs";
import { pobEngine } from "./load.mjs";

const [clone, manifestPath, ...xmls] = process.argv.slice(2);
if (!clone || !manifestPath || xmls.length === 0) {
  console.error("usage: run.mjs <clone> <manifest.json> <build.xml>...");
  process.exit(2);
}
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const { pob, startSeconds } = await pobEngine({ clone, manifest });
console.error(
  `start-up ${startSeconds.toFixed(2)} s, wasm memory ${(pob.engine.memoryBytes() / 1048576).toFixed(0)} MB`,
);
for (const xml of xmls) {
  const t0 = performance.now();
  const lines = pob.engine.call("loadBuildLines", readFileSync(xml, "utf8"));
  console.error(`${xml}: ${(performance.now() - t0).toFixed(0)} ms`);
  console.log(`BUILD ${xml.split("/").pop()}\n${lines}`);
}

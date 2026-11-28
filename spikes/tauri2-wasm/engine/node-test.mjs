// Fast loop for the browser build: runs the same runner.ts under Node, files read from a local PoB2 clone
// (mounted at /workdir) instead of HTTP. usage: node node-test.mjs  (inside the emsdk container, see node-test.sh)
import { readFileSync } from "node:fs";
import createLua from "/app-src/engine-wasm/lua-web.js";
import { runEngine, formatResult } from "/app-src/engine/runner.ts";
const A = "/app-src/engine-wasm/";
const manifest = JSON.parse(readFileSync("/app-src/engine/manifest.json", "utf8"));
const r = await runEngine({
  createLua, manifest, onProgress: (m) => console.error(m), iter: Number(process.env.ITER ?? 30), listFiles: !!process.env.FILELIST,
  assets: { prelude: readFileSync(A + "prelude.lua", "utf8"), dialect: readFileSync(A + "dialect.lua", "utf8"),
            webbench: readFileSync(A + "webbench.lua", "utf8"), sampleXml: readFileSync(A + "sample-build-realistic.xml", "utf8") },
  fetchFile: async (p) => new Uint8Array(readFileSync("/workdir/" + p)),
});
console.log(formatResult(r));
if (r.fileList) console.log(r.fileList.join("\n"));

/// <reference lib="webworker" />
import createLua from "../engine-wasm/lua-web.js";
import prelude from "../engine-wasm/prelude.lua?raw";
import dialect from "../engine-wasm/dialect.lua?raw";
import webbench from "../engine-wasm/webbench.lua?raw";
import sampleXml from "../engine-wasm/sample-build-realistic.xml?raw";
import manifest from "./manifest.json";
import { runEngine } from "./runner";

// PoB2 files are downloaded at run time from the pinned upstream commit; nothing of PoB2 is bundled.
const BASE = `https://raw.githubusercontent.com/${manifest.repo}/${manifest.commit}/`;

self.onmessage = async (ev: MessageEvent<{ iter: number; warmup: number }>) => {
  try {
    const result = await runEngine({
      createLua, manifest, assets: { prelude, dialect, webbench, sampleXml },
      iter: ev.data.iter, warmup: ev.data.warmup,
      fetchFile: async (p) => {
        const res = await fetch(BASE + p.split("/").map(encodeURIComponent).join("/"));
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${p}`);
        return new Uint8Array(await res.arrayBuffer());
      },
      onProgress: (msg) => self.postMessage({ type: "progress", msg }),
    });
    self.postMessage({ type: "result", result });
  } catch (e) {
    self.postMessage({ type: "error", msg: String(e) });
  }
};

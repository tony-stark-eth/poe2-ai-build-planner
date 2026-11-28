// Engine benchmark button. Independent of the PixiJS scene: works even if the renderer fails to start.
import { formatResult, type EngineResult } from "./runner";

let report = "Engine benchmark: not run yet";
let running = false;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export const engineReport = () => report;
(window as unknown as { __engineResult?: EngineResult | { error: string } }).__engineResult = undefined;

export function initEngineUi(refresh: () => void) {
  const btn = $<HTMLButtonElement>("engine");
  const info = $<HTMLDivElement>("engine-status");
  const finish = (text: string, data: EngineResult | { error: string }) => {
    report = text; info.textContent = text.split("\n").slice(-1)[0]; btn.disabled = false; running = false;
    (window as unknown as { __engineResult?: unknown }).__engineResult = data;
    refresh();
  };
  btn.addEventListener("click", () => {
    if (running) return;
    running = true; btn.disabled = true; info.textContent = "starting...";
    const t0 = performance.now();
    const w = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (ev: MessageEvent<{ type: string; msg?: string; result?: EngineResult }>) => {
      const d = ev.data;
      if (d.type === "progress") info.textContent = `${d.msg} (${((performance.now() - t0) / 1000).toFixed(0)} s)`;
      else if (d.type === "result") { w.terminate(); finish(formatResult(d.result!), d.result!); }
      else { w.terminate(); finish("Engine benchmark FAILED: " + d.msg, { error: d.msg ?? "" }); }
    };
    w.onerror = (e) => { w.terminate(); finish("Engine benchmark FAILED: worker error " + (e.message || "(no message)"), { error: e.message }); };
    w.postMessage({ iter: 30, warmup: 5 });
  });
}

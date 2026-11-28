import { useState } from "preact/hooks";
import { EngineDebug } from "../engine/EngineDebug";
import { formatTour } from "../tree/render/tour";
import { sceneSignal } from "./TreeView";

/** Small panel with the camera tour benchmark. */
export function DebugPanel(props: { onClose: () => void }) {
  const scene = sceneSignal.value;
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState("");
  const [copied, setCopied] = useState(false);
  if (!scene) return null;
  const info = [
    `renderer: ${scene.info.renderer}`,
    `gpu: ${scene.info.gpu}`,
    `atlas: ${scene.info.atlas}`,
    `devicePixelRatio: ${window.devicePixelRatio}`,
    `viewport: ${scene.viewport.width}x${scene.viewport.height} css px`,
    `nodes: ${scene.graph.count}, connections: ${scene.graph.edges.length}`,
    `userAgent: ${navigator.userAgent}`,
  ];

  const run = async () => {
    setRunning(true);
    setCopied(false);
    try {
      setReport(formatTour(await scene.tour(), info));
    } finally {
      setRunning(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section class="debug-panel" data-testid="debug-panel" aria-label="Debug">
      <div class="debug-buttons">
        <button type="button" data-testid="tour-run" disabled={running} onClick={() => void run()}>
          {running ? "Tour running..." : "Run camera tour"}
        </button>
        <button type="button" class="secondary" disabled={report === ""} onClick={() => void copy()}>
          {copied ? "Copied" : "Copy results"}
        </button>
        <button type="button" class="secondary" onClick={props.onClose}>
          Close
        </button>
      </div>
      <textarea readOnly data-testid="tour-result" value={report || info.join("\n")} rows={9} />
      <EngineDebug />
    </section>
  );
}

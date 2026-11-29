import { useRef, useState } from "preact/hooks";
import { appEngineStart } from "../engine/app-session";
import { EngineDebug } from "../engine/EngineDebug";
import { POB_MANIFEST } from "../engine/manifest";
import { formatTimings, timings } from "../timings";
import { formatTour } from "../tree/render/tour";
import { DataLine } from "./DataLine";
import { isPhone } from "./phone";
import { engineOn, source, status } from "./state";
import { sceneSignal } from "./TreeView";

/** Text of the Timings section from the last measurements and what the browser says about the device. */
function timingsText(): string {
  const s = status.value;
  const start = appEngineStart.value;
  const nav = navigator as Navigator & { deviceMemory?: number };
  return formatTimings(timings.value, {
    treeData: s.kind === "ready" ? { version: s.data.version, commit: s.data.commit } : null,
    device: {
      userAgent: navigator.userAgent,
      cores: navigator.hardwareConcurrency ?? null,
      memoryGb: nav.deviceMemory ?? null,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      pixelRatio: window.devicePixelRatio,
    },
    engine: start
      ? {
          seconds: (start.readMs + start.totalMs) / 1000,
          fromCache: start.files.total > 0 && start.files.cached === start.files.total,
          workers: start.workers,
          memory: start.memory(),
        }
      : null,
  });
}

/** Small panel with the camera tour benchmark. */
export function DebugPanel(props: { onClose: () => void }) {
  const scene = sceneSignal.value;
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState("");
  const [copied, setCopied] = useState(false);
  const [timingsCopied, setTimingsCopied] = useState(false);
  const timingsField = useRef<HTMLTextAreaElement>(null);
  if (!scene) return null;
  const timingsValue = timingsText();
  const formatNotes = status.value.kind === "ready" ? (status.value.notes ?? []) : [];
  const copyTimings = async () => {
    try {
      await navigator.clipboard.writeText(timingsValue);
      setTimingsCopied(true);
      setTimeout(() => setTimingsCopied(false), 2000);
    } catch {
      // the browser refused: select the text so it can be copied by hand
      timingsField.current?.focus();
      timingsField.current?.select();
    }
  };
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
      {isPhone.value && <DataLine inDebug />}
      <h3 class="debug-heading">Timings</h3>
      <div class="debug-buttons">
        <button type="button" data-testid="timings-copy" onClick={() => void copyTimings()}>
          {timingsCopied ? "Copied" : "Copy timings"}
        </button>
      </div>
      <textarea ref={timingsField} readOnly data-testid="timings-text" value={timingsValue} rows={9} />
      <h3 class="debug-heading">Camera tour</h3>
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
      {formatNotes.length > 0 && (
        <div data-testid="format-notes">
          <h3 class="debug-heading">Format notes</h3>
          <ul>
            {formatNotes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {engineOn.value ? (
        <EngineDebug />
      ) : (
        <p data-testid="engine-off">
          {`engine: off (tree ${source.value.version} not known to PoB2 ${POB_MANIFEST.commit.slice(0, 8)})`}
        </p>
      )}
    </section>
  );
}

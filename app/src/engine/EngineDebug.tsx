import { useRef, useState } from "preact/hooks";
import { EngineClient } from "./client";
import { loadPobFiles, type PobFilesProgress } from "./files";
import { POB_MANIFEST } from "./manifest";

type Phase = "idle" | "downloading" | "starting" | "ready" | "error";

const mb = (bytes: number) => (bytes / 1048576).toFixed(1);

/** Line of the debug panel: starts the calculation engine and shows start-up time, memory and the numbers of a build. */
export function EngineDebug() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [status, setStatus] = useState("Engine not started");
  const [result, setResult] = useState("");
  const client = useRef<EngineClient | undefined>(undefined);

  const start = async () => {
    try {
      setPhase("downloading");
      const files = await loadPobFiles({
        onProgress: (p: PobFilesProgress) =>
          setStatus(
            `Files ${p.done}/${p.total}, ${mb(p.bytes)} of ${mb(p.totalBytes)} MB (${p.cached} cached)`,
          ),
      });
      setPhase("starting");
      setStatus("Starting Path of Building 2");
      client.current?.terminate();
      client.current = EngineClient.spawn();
      const r = await client.current.init(files);
      setStatus(
        `Engine ready: start-up ${(r.startupMs / 1000).toFixed(2)} s, WebAssembly ${r.instantiateMs.toFixed(0)} ms, memory ${mb(r.memoryBytes)} MB, commit ${POB_MANIFEST.commit.slice(0, 8)}`,
      );
      setPhase("ready");
    } catch (e) {
      setPhase("error");
      setStatus(`Engine failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const calculate = async (file: File | undefined) => {
    if (!file || !client.current) return;
    try {
      const r = await client.current.loadBuild(await file.text());
      setResult(
        `${JSON.stringify(r.build.stats)}\ncalculation ${r.calcMs.toFixed(0)} ms, memory ${mb(r.memoryBytes)} MB`,
      );
    } catch (e) {
      setResult(`Calculation failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <div data-testid="engine-debug" data-state={phase}>
      <div class="debug-buttons">
        <button
          type="button"
          data-testid="engine-start"
          disabled={phase === "downloading" || phase === "starting"}
          onClick={() => void start()}
        >
          Start engine
        </button>
        <input
          type="file"
          accept=".xml,text/xml"
          data-testid="engine-build"
          aria-label="Build XML to calculate"
          disabled={phase !== "ready"}
          onChange={(e) => void calculate(e.currentTarget.files?.[0])}
        />
      </div>
      <p data-testid="engine-status">{status}</p>
      {result && <textarea readOnly data-testid="engine-result" value={result} rows={3} />}
    </div>
  );
}

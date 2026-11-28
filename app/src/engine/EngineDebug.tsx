import { useRef, useState } from "preact/hooks";
import { type AppEngineStart, appEngineStart } from "./app-session";
import { loadPobFiles, type PobFilesProgress } from "./files";
import { POB_MANIFEST } from "./manifest";
import { decodePobCode, encodePobCode } from "./pob-code";
import { detectPoolSize, EnginePool } from "./pool";
import type { BuildInfo, ResultMap } from "./protocol";
import { spawnEngineWorker } from "./spawn";

type Phase = "idle" | "downloading" | "starting" | "ready" | "error";

const mb = (bytes: number) => (bytes / 1048576).toFixed(1);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** What the debug panel shows of a loaded build: the numbers first (one line of JSON), then the build. */
function describeBuild(b: BuildInfo, load: number, calcMs: number, memoryBytes: number): string {
  const groups = b.skillGroups.map(
    (g) =>
      `  ${g.index}${g.index === b.mainSkillGroup ? "*" : " "} ${g.enabled ? "on " : "off"} ${g.label || "(no label)"}: ${g.skills.join(", ")}`,
  );
  return [
    JSON.stringify(b.stats),
    `${b.className}${b.ascendancyName ? ` / ${b.ascendancyName}` : ""}, level ${b.level}, ${b.nodes.length} passive nodes, ${b.skillGroups.length} skill groups (main: ${b.mainSkillGroup})`,
    ...groups,
    `load ${load}: calculation ${calcMs.toFixed(0)} ms, memory ${mb(memoryBytes)} MB`,
  ].join("\n");
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(2).padStart(6)} s`;

/**
 * The phases of the start, one line each, in the order they happen. `readMs` is the time to read the files (cache or
 * network), taken on the main thread; the rest comes from the worker (see worker.ts). The last line is the first
 * loadBuild, the slow one, once there was one.
 */
type PhaseFiles = { total: number; cached: number; bytes: number };

export function describePhases(
  readMs: number,
  files: PhaseFiles,
  info: ResultMap["init"],
  first?: { calcMs: number; compile?: { translateMs: number; compileMs: number } },
): string[] {
  const rest = Math.max(0, info.luaStartMs - info.translateMs - info.compileMs);
  const lines = [
    `${seconds(readMs)}  read ${files.total} files (${mb(files.bytes)} MB, ${files.cached} from the cache)`,
    `${seconds(info.instantiateMs)}  WebAssembly module and instance`,
    `${seconds(info.writeMs)}  write the files into the engine's file system`,
    `${seconds(info.translateMs)}  translate PoB2's syntax (${info.luaTranslated} of ${info.luaFiles} files, ${mb(info.luaTranslatedBytes)} MB)`,
    `${seconds(info.compileMs)}  compile the Lua text`,
    `${seconds(rest)}  rest of PoB2's start-up`,
  ];
  if (first) {
    const c = first.compile ? first.compile.translateMs + first.compile.compileMs : 0;
    lines.push(
      `${seconds(first.calcMs)}  first loadBuild${first.compile ? ` (${seconds(c).trim()} of it translating and compiling more files)` : ""}`,
    );
  }
  return lines;
}

/** The lines of the block for the app's own engine start: a summary, then the phases of the first worker. */
export function appStartLines(start: AppEngineStart, commit: string): string[] {
  const first = start.status()[0];
  const head = `App engine: start-up ${(start.totalMs / 1000).toFixed(2)} s, ${start.workers} worker${start.workers === 1 ? "" : "s"}, commit ${commit.slice(0, 8)}`;
  return first?.startInfo
    ? [head, ...describePhases(start.readMs, start.files, first.startInfo, first.firstLoad)]
    : [head];
}

/**
 * Line of the debug panel: starts the calculation engine (a pool of workers) and shows start-up time, memory and what
 * PoB2 makes of a build, given as XML file or as pasted PoB code.
 */
export function EngineDebug() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [status, setStatus] = useState("Engine not started");
  const [result, setResult] = useState("");
  const [code, setCode] = useState("");
  const [phases, setPhases] = useState<string[]>([]);
  const phaseInputs = useRef<{ readMs: number; files: PhaseFiles; info: ResultMap["init"] } | undefined>(
    undefined,
  );
  const pool = useRef<EnginePool | undefined>(undefined);
  const loads = useRef(0);

  const start = async () => {
    try {
      setPhase("downloading");
      setPhases([]);
      phaseInputs.current = undefined;
      const readStart = performance.now();
      let last: PobFilesProgress | undefined;
      const files = await loadPobFiles({
        onProgress: (p: PobFilesProgress) => {
          last = p;
          setStatus(
            `Files ${p.done}/${p.total}, ${mb(p.bytes)} of ${mb(p.totalBytes)} MB (${p.cached} cached)`,
          );
        },
      });
      const readMs = performance.now() - readStart;
      setPhase("starting");
      setStatus("Starting Path of Building 2");
      pool.current?.dispose();
      const t0 = performance.now();
      pool.current = await EnginePool.start({
        createWorker: spawnEngineWorker,
        files,
        size: detectPoolSize(),
      });
      const info = pool.current.status()[0]?.startInfo;
      if (info && last) {
        const files: PhaseFiles = { total: last.total, cached: last.cached, bytes: last.bytes };
        phaseInputs.current = { readMs, files, info };
        setPhases(describePhases(readMs, files, info));
      }
      setStatus(
        `Engine ready: start-up ${((performance.now() - t0) / 1000).toFixed(2)} s, ${pool.current.size} worker${pool.current.size === 1 ? "" : "s"}, commit ${POB_MANIFEST.commit.slice(0, 8)}`,
      );
      setPhase("ready");
    } catch (e) {
      setPhase("error");
      setStatus(`Engine failed: ${message(e)}`);
    }
  };

  const calculate = async (xml: string) => {
    if (!pool.current) return;
    try {
      const t0 = performance.now();
      const outcome = await pool.current.loadBuild(xml);
      if (outcome.status !== "ok") return;
      const status = pool.current.status()[0];
      const inputs = phaseInputs.current;
      if (inputs && status?.firstLoad)
        setPhases(describePhases(inputs.readMs, inputs.files, inputs.info, status.firstLoad));
      setResult(
        describeBuild(outcome.value, ++loads.current, performance.now() - t0, status?.memoryBytes ?? 0),
      );
    } catch (e) {
      setResult(`Calculation failed: ${message(e)}`);
    }
  };

  const calculateFile = async (file: File | undefined) => {
    if (file) await calculate(await file.text());
  };

  const calculateCode = async () => {
    try {
      await calculate(await decodePobCode(code));
    } catch (e) {
      setResult(`Calculation failed: ${message(e)}`);
    }
  };

  const exportCode = async () => {
    try {
      setCode(await encodePobCode(await (pool.current as EnginePool).exportBuild()));
    } catch (e) {
      setResult(`Export failed: ${message(e)}`);
    }
  };

  const appStart = appEngineStart.value;
  return (
    <div data-testid="engine-debug" data-state={phase}>
      {appStart && (
        <pre data-testid="app-engine-phases" class="engine-phases">
          {appStartLines(appStart, POB_MANIFEST.commit).join("\n")}
        </pre>
      )}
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
          onChange={(e) => void calculateFile(e.currentTarget.files?.[0])}
        />
      </div>
      <textarea
        data-testid="engine-code"
        aria-label="PoB code"
        placeholder="Paste a PoB code here"
        value={code}
        rows={2}
        disabled={phase !== "ready"}
        onInput={(e) => setCode(e.currentTarget.value)}
      />
      <div class="debug-buttons">
        <button
          type="button"
          data-testid="engine-code-go"
          disabled={phase !== "ready"}
          onClick={() => void calculateCode()}
        >
          Calculate code
        </button>
        <button
          type="button"
          data-testid="engine-export"
          disabled={phase !== "ready"}
          onClick={() => void exportCode()}
        >
          Export as code
        </button>
      </div>
      <p data-testid="engine-status">{status}</p>
      {phases.length > 0 && (
        <pre data-testid="engine-phases" class="engine-phases">
          {phases.join("\n")}
        </pre>
      )}
      {result && <textarea readOnly data-testid="engine-result" value={result} rows={8} />}
    </div>
  );
}

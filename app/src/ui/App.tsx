import { useEffect } from "preact/hooks";
import { TreeCanvas } from "../tree/TreeCanvas";
import { load, status } from "./state";

const number = new Intl.NumberFormat("en-US");

function Stat(props: { label: string; value: number; testId: string }) {
  return (
    <div class="stat">
      <dt>{props.label}</dt>
      <dd data-testid={props.testId}>{number.format(props.value)}</dd>
    </div>
  );
}

function Content() {
  const s = status.value;
  if (s.kind === "loading") {
    return <p data-testid="loading">Loading skill tree data...</p>;
  }
  if (s.kind === "error") {
    return (
      <div class="error" role="alert">
        <p data-testid="error-message">{s.message}</p>
        <button type="button" data-testid="retry" onClick={() => void load()}>
          Retry
        </button>
      </div>
    );
  }
  const { counts, data } = s;
  return (
    <>
      <dl class="stats">
        <Stat label="nodes" value={counts.nodes} testId="node-count" />
        <Stat label="connections" value={counts.edges} testId="edge-count" />
        <Stat label="classes" value={counts.classes} testId="class-count" />
      </dl>
      <p class="data-state" data-testid="data-state" data-origin={data.origin}>
        Data version <span data-testid="data-version">{data.version}</span> (commit{" "}
        <code data-testid="data-commit">{data.commit.slice(0, 7)}</code>), loaded{" "}
        <time data-testid="data-loaded-at" dateTime={data.loadedAt}>
          {new Date(data.loadedAt).toLocaleString("en-GB")}
        </time>{" "}
        from <span data-testid="data-origin">{data.origin === "network" ? "network" : "stored copy"}</span>.
      </p>
    </>
  );
}

export function App() {
  useEffect(() => {
    void load();
  }, []);

  return (
    <main>
      <h1>PoE2 Build Planner</h1>
      <Content />
      <TreeCanvas />
      <footer>
        <p data-testid="disclaimer">Not affiliated with or endorsed by Grinding Gear Games.</p>
      </footer>
    </main>
  );
}

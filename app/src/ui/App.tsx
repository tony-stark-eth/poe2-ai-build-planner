import { useEffect, useState } from "preact/hooks";
import { session } from "../engine/app-session";
import { DebugPanel } from "./DebugPanel";
import { Header } from "./Header";
import { ImportDialog } from "./ImportDialog";
import { NewBuildDialog } from "./NewBuildDialog";
import { focusSearch } from "./Search";
import { StatsBar } from "./StatsBar";
import {
  clearSearch,
  focusNode,
  load,
  searchQuery,
  selected,
  status,
  togglePin,
  toggleTarget,
} from "./state";
import { sceneSignal, TreeView } from "./TreeView";
import { UncountedSheet } from "./UncountedSheet";

const number = new Intl.NumberFormat("en-US");

function DataLine() {
  const s = status.value;
  if (s.kind !== "ready") return null;
  const { counts, data } = s;
  return (
    <p class="data-state" data-testid="data-state" data-origin={data.origin}>
      <span data-testid="node-count">{number.format(counts.nodes)}</span> nodes,{" "}
      <span data-testid="edge-count">{number.format(counts.edges)}</span> connections,{" "}
      <span data-testid="class-count">{number.format(counts.classes)}</span> classes. Data{" "}
      <span data-testid="data-version">{data.version}</span> (
      <code data-testid="data-commit">{data.commit.slice(0, 7)}</code>
      ), loaded{" "}
      <time data-testid="data-loaded-at" dateTime={data.loadedAt}>
        {new Date(data.loadedAt).toLocaleString("en-GB")}
      </time>{" "}
      from <span data-testid="data-origin">{data.origin === "network" ? "network" : "stored copy"}</span>.
    </p>
  );
}

function Content() {
  const s = status.value;
  if (s.kind === "loading") {
    return (
      <p class="message" data-testid="loading">
        Loading skill tree data...
      </p>
    );
  }
  if (s.kind === "error") {
    return (
      <div class="message error" role="alert">
        <p data-testid="error-message">{s.message}</p>
        <button type="button" data-testid="retry" onClick={() => void load()}>
          Retry
        </button>
      </div>
    );
  }
  return (
    <>
      <Header />
      <StatsBar />
      <TreeView />
      <ImportDialog />
      <UncountedSheet />
      <NewBuildDialog />
    </>
  );
}

export function App() {
  const [debug, setDebug] = useState(false);
  useEffect(() => {
    void load().then(() => void session.resume());
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target;
      const typing =
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement;
      if (e.key === "Escape" && !typing) {
        if (searchQuery.peek() !== "") clearSearch();
        else selected.value = -1;
      } else if (e.key.toLowerCase() === "t" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const node = focusNode.peek();
        if (node >= 0) toggleTarget(node);
      } else if (e.key.toLowerCase() === "k" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const node = focusNode.peek();
        if (node >= 0) togglePin(node);
      } else if ((e.key === "/" || (e.key === "f" && (e.ctrlKey || e.metaKey))) && !typing) {
        e.preventDefault();
        focusSearch();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div class="app">
      <Content />
      {debug && <DebugPanel onClose={() => setDebug(false)} />}
      <footer>
        <p data-testid="disclaimer">Not affiliated with or endorsed by Grinding Gear Games.</p>
        <DataLine />
        {sceneSignal.value && (
          <button type="button" class="link" data-testid="debug-toggle" onClick={() => setDebug((d) => !d)}>
            Debug
          </button>
        )}
      </footer>
    </div>
  );
}

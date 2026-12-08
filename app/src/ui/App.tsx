import { useEffect, useState } from "preact/hooks";
import { session } from "../engine/app-session";
import { AboutDialog } from "./AboutDialog";
import { AssistantNotice } from "./AssistantNotice";
import { BuildsDialog } from "./BuildsDialog";
import { DataLine, DataVersion, VersionSetting } from "./DataLine";
import { DebugPanel } from "./DebugPanel";
import { GuideCompareDialog } from "./GuideCompareDialog";
import { GuideDialog } from "./GuideDialog";
import { stepView } from "./guide-step-view";
import { Header } from "./Header";
import { ImportDialog } from "./ImportDialog";
import { ItemCheckDialog } from "./ItemCheckDialog";
import { NewBuildDialog } from "./NewBuildDialog";
import { OldBuildsNotice } from "./OldBuildsNotice";
import { isPhone } from "./phone";
import { focusSearch } from "./Search";
import { StatsBar } from "./StatsBar";
import {
  clearSearch,
  engineOn,
  focusNode,
  load,
  redoBuild,
  searchQuery,
  selected,
  status,
  togglePin,
  toggleTarget,
  undoBuild,
} from "./state";
import { sceneSignal, TreeView } from "./TreeView";
import { UncountedSheet } from "./UncountedSheet";
import { UpdateNotice } from "./UpdateNotice";
import { startUpdateCheck } from "./update";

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
      <div class="build-area">
        <StatsBar />
        <TreeView />
      </div>
      <ImportDialog />
      <BuildsDialog />
      <GuideDialog />
      <UncountedSheet />
      <ItemCheckDialog />
      <GuideCompareDialog />
      <NewBuildDialog />
    </>
  );
}

export function App() {
  const [debug, setDebug] = useState(false);
  useEffect(() => {
    void load().then(() => {
      if (engineOn.peek()) void session.resume();
      startUpdateCheck();
    });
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
      } else if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !typing &&
        e.key.toLowerCase() === "z" &&
        !e.shiftKey
      ) {
        e.preventDefault();
        undoBuild();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !typing &&
        (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))
      ) {
        e.preventDefault();
        redoBuild();
      } else if ((e.key === "/" || (e.key === "f" && (e.ctrlKey || e.metaKey))) && !typing) {
        e.preventDefault();
        focusSearch();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      class={[
        "app",
        stepView.value && "step-view",
        // the build rows give the tree room while a node is selected (phone; the CSS only acts on narrow screens)
        selected.value >= 0 && "build-folded",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <Content />
      {debug && <DebugPanel onClose={() => setDebug(false)} />}
      <AboutDialog />
      <AssistantNotice />
      <OldBuildsNotice />
      <UpdateNotice />
      <footer>
        <p data-testid="disclaimer">Not affiliated with or endorsed by Grinding Gear Games.</p>
        {isPhone.value ? (
          <DataVersion />
        ) : (
          <>
            <DataLine />
            <VersionSetting />
          </>
        )}
        {sceneSignal.value && (
          <button type="button" class="link" data-testid="debug-toggle" onClick={() => setDebug((d) => !d)}>
            Debug
          </button>
        )}
      </footer>
    </div>
  );
}

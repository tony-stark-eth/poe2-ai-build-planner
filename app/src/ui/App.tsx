import { useEffect, useState } from "preact/hooks";
import { session } from "../engine/app-session";
import { AboutDialog, aboutOpen } from "./AboutDialog";
import { AssistantNotice } from "./AssistantNotice";
import { BuildsDialog } from "./BuildsDialog";
import { DataLine, DataVersion, VersionSetting } from "./DataLine";
import { DebugPanel } from "./DebugPanel";
import { GuideDialog } from "./GuideDialog";
import { stepView } from "./guide-step-view";
import { Header } from "./Header";
import { ImportDialog } from "./ImportDialog";
import { NewBuildDialog } from "./NewBuildDialog";
import { isPhone } from "./phone";
import { buildHidden } from "./phone-fold";
import { focusSearch } from "./Search";
import { StatsBar } from "./StatsBar";
import {
  clearSearch,
  engineOn,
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
      <StatsBar />
      <TreeView />
      <ImportDialog />
      <BuildsDialog />
      <GuideDialog />
      <UncountedSheet />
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
        (buildHidden.value || selected.value >= 0) && "build-folded",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <Content />
      {debug && <DebugPanel onClose={() => setDebug(false)} />}
      <AboutDialog />
      <AssistantNotice />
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
        {!isPhone.value && (
          <button
            type="button"
            class="link"
            data-testid="about-open"
            onClick={() => (aboutOpen.value = true)}
          >
            About
          </button>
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

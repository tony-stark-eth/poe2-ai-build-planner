import { SearchToggle } from "./Search";
import { build, graph, redoable, redoBuild, undoable, undoBuild } from "./state";
import { sceneSignal } from "./TreeView";

/** Frames every allocated node (and the class start), clear of the row above the tree and of these buttons. */
function fitBuild(): void {
  const scene = sceneSignal.value;
  const b = build.value;
  const g = graph.value;
  if (!scene || !b || !g) return;
  const start = g.classes[b.classIndex]?.startNode;
  const nodes = [...b.allocated];
  if (start !== undefined && start >= 0) nodes.push(start);
  const host = scene.canvas.getBoundingClientRect();
  const row = document.querySelector(".heat-control")?.getBoundingClientRect();
  const floating = document.querySelector(".float-actions")?.getBoundingClientRect();
  const top = row ? Math.max(0, row.bottom - host.top) + 8 : 8;
  const below = floating ? Math.max(0, host.bottom - floating.top) + 8 : 24;
  scene.fitNodes(nodes, { left: 0, top, bottom: top + below });
}

/** Search, Undo and Redo as round buttons over the lower left corner of the tree (phone only). */
export function FloatActions() {
  return (
    <div class="float-actions">
      <SearchToggle class="round secondary" />
      <button
        type="button"
        class="round secondary"
        data-testid="fit"
        aria-label="Fit to my build"
        onClick={fitBuild}
      >
        <svg
          viewBox="0 0 24 24"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          stroke-width="2.2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <title>Fit to my build</title>
          <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
        </svg>
      </button>
      <button
        type="button"
        class="round secondary"
        data-testid="undo"
        aria-label="Undo"
        disabled={!undoable.value}
        onClick={undoBuild}
      >
        <svg
          viewBox="0 0 24 24"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          stroke-width="2.2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <title>Undo</title>
          <path d="M9 14L4 9l5-5" />
          <path d="M4 9h10a6 6 0 010 12h-3" />
        </svg>
      </button>
      <button
        type="button"
        class="round secondary"
        data-testid="redo"
        aria-label="Redo"
        disabled={!redoable.value}
        onClick={redoBuild}
      >
        <svg
          viewBox="0 0 24 24"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          stroke-width="2.2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <title>Redo</title>
          <path d="M15 14l5-5-5-5" />
          <path d="M20 9H10a6 6 0 000 12h3" />
        </svg>
      </button>
    </div>
  );
}

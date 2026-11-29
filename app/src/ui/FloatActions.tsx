import { SearchToggle } from "./Search";
import { redoable, redoBuild, undoable, undoBuild } from "./state";

/** Search, Undo and Redo as round buttons over the lower left corner of the tree (phone only). */
export function FloatActions() {
  return (
    <div class="float-actions">
      <SearchToggle class="round secondary" />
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

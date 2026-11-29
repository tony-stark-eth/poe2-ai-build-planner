import { signal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { session } from "../engine/app-session";
import { groupUncounted } from "./uncounted";

/** Whether the sheet with the uncounted lines is open. */
export const uncountedOpen = signal(false);

export function UncountedSheet() {
  const open = uncountedOpen.value;
  const lines = session.uncounted.value;
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  // the list went empty (another build): nothing to show
  useEffect(() => {
    if (lines.length === 0) uncountedOpen.value = false;
  }, [lines.length]);

  return (
    <dialog
      ref={dialog}
      class="import-dialog uncounted-sheet"
      data-testid="uncounted-sheet"
      aria-labelledby="uncounted-title"
      onClose={() => {
        uncountedOpen.value = false;
      }}
    >
      <h2 id="uncounted-title">Effects not counted</h2>
      <p class="uncounted-intro" data-testid="uncounted-intro">
        Path of Building does not calculate these lines yet, so the numbers leave them out.
      </p>
      <div class="uncounted-groups">
        {groupUncounted(lines).map((g) => (
          <section key={g.source} data-testid={`uncounted-${g.source}`}>
            <h3>{g.title}</h3>
            <ul>
              {g.lines.map((l) => (
                <li key={`${l.name}|${l.line}|${l.part ?? ""}`}>
                  <span class="uncounted-name">{l.name}</span>
                  <span class="uncounted-line">{l.line}</span>
                  {l.part && <span class="uncounted-part">{`Left out: "${l.part}"`}</span>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div class="dialog-buttons">
        <button
          type="button"
          class="secondary"
          data-testid="uncounted-close"
          onClick={() => {
            uncountedOpen.value = false;
          }}
        >
          Close
        </button>
      </div>
    </dialog>
  );
}

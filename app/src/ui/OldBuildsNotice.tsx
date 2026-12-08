import { oldBuildsHint } from "./old-builds";
import { oldBuildsText } from "./old-builds-view";
import { chooseVersion } from "./state";

/** Where the player lands on a new game version with an empty tree: their builds of an older version are kept, one tap away. */
export function OldBuildsNotice() {
  const hint = oldBuildsHint.value;
  if (!hint) return null;
  return (
    <p class="assistant-notice old-builds-notice" data-testid="old-builds-notice" role="status">
      <span class="assistant-notice-text" data-testid="old-builds-text">
        {oldBuildsText(hint)}
      </span>
      <button
        type="button"
        data-testid="old-builds-open"
        data-version={hint.version}
        onClick={() => void chooseVersion(hint.version)}
      >
        {hint.count === 1 ? "Open it" : "Open them"}
      </button>
    </p>
  );
}

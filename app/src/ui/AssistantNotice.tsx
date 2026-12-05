import { assistantNotice, closeAssistantNotice, closeTreeNotice, treeNotice } from "./assistant-notice";
import { undoAssistantNotice } from "./builds";

/** Tells the player what an assistant changed, with Undo; stays until it is closed. */
export function AssistantNotice() {
  const notice = assistantNotice.value;
  const tree = treeNotice.value;
  if (!notice && tree)
    return (
      <p class="assistant-notice" data-testid="tree-notice" role="status">
        <span class="assistant-notice-text">{tree}</span>
        <button type="button" class="secondary" data-testid="tree-notice-close" onClick={closeTreeNotice}>
          Close
        </button>
      </p>
    );
  if (!notice) return null;
  return (
    <p class="assistant-notice" data-testid="assistant-notice" role="status">
      <span class="assistant-notice-text" data-testid="assistant-notice-text">
        {notice.text}
      </span>
      <button type="button" data-testid="assistant-undo" onClick={() => void undoAssistantNotice()}>
        Undo
      </button>
      <button
        type="button"
        class="secondary"
        data-testid="assistant-notice-close"
        onClick={closeAssistantNotice}
      >
        Close
      </button>
    </p>
  );
}

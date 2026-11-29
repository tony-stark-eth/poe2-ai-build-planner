import { ExternalLink } from "./ExternalLink";
import { dismissNotice, updateNotice } from "./update";

/** One quiet line when a newer version exists. */
export function UpdateNotice() {
  const update = updateNotice.value;
  if (!update) return null;
  return (
    <p class="update-notice" data-testid="update-notice" role="status">
      <span>Version {update.version} is available.</span>
      <ExternalLink href={update.url} testId="update-link">
        Get it
      </ExternalLink>
      <button type="button" class="secondary" data-testid="update-dismiss" onClick={dismissNotice}>
        Dismiss
      </button>
    </p>
  );
}

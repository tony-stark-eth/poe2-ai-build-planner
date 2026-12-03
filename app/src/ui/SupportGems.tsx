import { useState } from "preact/hooks";
import { session } from "../engine/app-session";
import { listNames } from "./list-names";
import { SUPPORT_REASONS_TEXT, supportReason } from "./support-reasons";

/**
 * The support gems the planner chose for a made build, one button each to leave it out, and the gems left out, one button each
 * to take it back. One line by default; a tap on it opens the buttons, and they stay open over the engine's answers. The engine
 * chooses again after every tap; the buttons wait for its answer. A build saved before the gem ids were sent shows the line
 * only: nothing in it can be changed.
 */
export function SupportGems() {
  const assumed = session.assumedGear.value;
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState(false);
  if (!assumed) return null;
  const { supports, excluded } = assumed;
  if (supports.length === 0 && excluded.length === 0) return null;
  const changeable = supports.every((s) => s.id !== "");
  const shownError = error || session.repickError.value;
  const disabled = asking || session.engine.value.kind !== "ready";
  const ask = async (exclude: string[]) => {
    if (asking) return;
    setError("");
    session.repickError.value = "";
    setAsking(true);
    const result = await session.setSupports(exclude);
    setAsking(false);
    if (result.error) setError(result.error);
  };
  const leftOut = excluded.map((x) => x.id);
  const names = `Support gems: ${supports.length > 0 ? listNames(supports.map((s) => s.name)) : "none"}`;
  const leftOutCount = excluded.length > 0 ? ` · ${excluded.length} left out` : "";
  return (
    <div class="gear-supports-block">
      {changeable ? (
        <button
          type="button"
          class="secondary support-toggle"
          data-testid="supports-toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <span class="support-toggle-text">{names}</span>
          {leftOutCount && <span class="support-toggle-count">{leftOutCount}</span>}
          {assumed.repicked && (
            <span
              class="support-toggle-count"
              data-testid="supports-repicked"
              title="Picked again for the new tree"
            >
              · picked again
            </span>
          )}
          <span class="support-toggle-action">{open ? "Done" : "Change"}</span>
        </button>
      ) : (
        <span class="support-summary" data-testid="supports-summary">
          <span class="support-toggle-text">{names}</span>
          {leftOutCount && <span class="support-toggle-count">{leftOutCount}</span>}
        </span>
      )}
      {open && changeable && (
        <>
          {supports.length > 0 && (
            <div class="gear-supports" data-testid="gear-supports">
              <span class="gear-supports-label">Support gems</span>
              {supports.map((s) => (
                <button
                  key={s.id || s.name}
                  type="button"
                  class="secondary support-button"
                  data-testid={`support-${s.id}`}
                  aria-label={`Leave out ${s.name}`}
                  title={`Leave out ${s.name}`}
                  disabled={disabled || s.id === ""}
                  onClick={() => void ask([...leftOut, s.id])}
                >
                  {s.name}
                </button>
              ))}
              {supports.map((s) => {
                const why = supportReason(s);
                return why === undefined ? null : (
                  <span key={`why-${s.id}`} class="gear-supports-why" data-testid={`support-why-${s.id}`}>
                    {why}
                  </span>
                );
              })}
              <span class="gear-supports-text">{SUPPORT_REASONS_TEXT}</span>
            </div>
          )}
          {excluded.length > 0 && (
            <div class="gear-supports" data-testid="gear-left-out">
              <span class="gear-supports-label">Left out:</span>
              {excluded.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  class="secondary support-button"
                  data-testid={`support-back-${x.id}`}
                  aria-label={`Use ${x.name} again`}
                  title={`Use ${x.name} again`}
                  disabled={disabled}
                  onClick={() => void ask(leftOut.filter((id) => id !== x.id))}
                >
                  {x.name}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {shownError !== "" && (
        <span class="gear-tier-error" role="alert" data-testid="supports-error">
          {shownError}
        </span>
      )}
    </div>
  );
}

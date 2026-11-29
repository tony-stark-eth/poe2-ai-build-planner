import { useState } from "preact/hooks";
import { session } from "../engine/app-session";
import { companionDetail, HELPER_SKILLS_NOTE, lineText } from "./helper-skills";

/**
 * The helper skills (curse, mark, buff, offering) the planner chose for a made build, one button each to leave it out, and the
 * skills left out, one button each to take it back. Same form as the Support Gems line: one line, a tap opens the buttons, the
 * engine chooses again after every tap and the buttons wait for its answer. Shown only for a build made with the option.
 */
export function HelperSkills() {
  const assumed = session.assumedGear.value;
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState(false);
  if (!assumed || assumed.companions === undefined) return null;
  const chosen = assumed.companions;
  const rejected = assumed.companionsRejected ?? [];
  const excluded = assumed.companionsExcluded ?? [];
  const shownError = error || session.repickCompanionsError.value;
  const disabled = asking || session.engine.value.kind !== "ready";
  const ask = async (exclude: string[]) => {
    if (asking) return;
    setError("");
    session.repickCompanionsError.value = "";
    setAsking(true);
    const result = await session.setCompanions(exclude);
    setAsking(false);
    if (result.error) setError(result.error);
  };
  const leftOut = excluded.map((x) => x.id);
  const names = lineText(chosen, rejected);
  const leftOutCount = excluded.length > 0 ? ` · ${excluded.length} left out` : "";
  return (
    <div class="gear-supports-block" data-testid="helper-skills">
      <button
        type="button"
        class="secondary support-toggle"
        data-testid="helpers-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span class="support-toggle-text">{names}</span>
        {leftOutCount && <span class="support-toggle-count">{leftOutCount}</span>}
        {assumed.companionsRepicked && (
          <span
            class="support-toggle-count"
            data-testid="helpers-repicked"
            title="Picked again for the new tree"
          >
            · picked again
          </span>
        )}
        <span class="support-toggle-action">{open ? "Done" : "Change"}</span>
      </button>
      {open && (
        <>
          <div class="gear-supports" data-testid="gear-helpers">
            <span class="gear-supports-label">Helper skills</span>
            {chosen.map((c) => (
              <button
                key={c.id}
                type="button"
                class="secondary support-button"
                data-testid={`helper-${c.id}`}
                aria-label={`Leave out ${c.name}`}
                title={`Leave out ${c.name}`}
                disabled={disabled}
                onClick={() => void ask([...leftOut, c.id])}
              >
                {c.name}
                {companionDetail(c) !== "" && ` · ${companionDetail(c)}`}
              </button>
            ))}
            <span class="gear-supports-text">{HELPER_SKILLS_NOTE} Tap one to leave it out.</span>
          </div>
          {excluded.length > 0 && (
            <div class="gear-supports" data-testid="helpers-left-out">
              <span class="gear-supports-label">Left out:</span>
              {excluded.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  class="secondary support-button"
                  data-testid={`helper-back-${x.id}`}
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
        <span class="gear-tier-error" role="alert" data-testid="helpers-error">
          {shownError}
        </span>
      )}
    </div>
  );
}

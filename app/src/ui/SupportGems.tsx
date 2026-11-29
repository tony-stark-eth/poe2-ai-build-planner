import { useState } from "preact/hooks";
import { session } from "../engine/app-session";

/**
 * The support gems the planner chose for a made build, one button each to leave it out, and the gems left out, one button each
 * to take it back. The engine chooses again after every tap; the buttons wait for its answer.
 */
export function SupportGems() {
  const assumed = session.assumedGear.value;
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  if (!assumed) return null;
  const { supports, excluded } = assumed;
  const disabled = asking || session.engine.value.kind !== "ready";
  const ask = async (exclude: string[]) => {
    if (asking) return;
    setError("");
    setAsking(true);
    const result = await session.setSupports(exclude);
    setAsking(false);
    if (result.error) setError(result.error);
  };
  const leftOut = excluded.map((x) => x.id);
  return (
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
          <span class="gear-supports-text">
            Picked by calculated damage. Some only pay off under conditions the calculation does not check.
            Tap one to leave it out.
          </span>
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
      {error !== "" && (
        <span class="gear-tier-error" role="alert" data-testid="supports-error">
          {error}
        </span>
      )}
    </>
  );
}

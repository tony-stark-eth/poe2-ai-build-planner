import { heat, heatAvailable, optimise, optimiseAvailable } from "../engine/app-session";
import { openGuide } from "./guide-view";
import type { HeatMode } from "./heat";
import { isPhone } from "./phone";
import { buildHidden } from "./phone-fold";
import { selected } from "./state";

const CHOICES: readonly { mode: HeatMode; label: string }[] = [
  { mode: "off", label: "Off" },
  { mode: "damage", label: "Damage" },
  { mode: "defence", label: "Defence" },
];

/** Text next to the control while the values are being calculated. */
export function progressText(done: number, total: number): string {
  return total > 0
    ? `Calculating ${done.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}`
    : "Calculating";
}

/** Top left over the tree: switches the heat map of node value and says how far the calculation is. */
export function HeatControl() {
  const heatOn = heatAvailable.value;
  const canOptimise = optimiseAvailable.value;
  if (!heatOn && !canOptimise) return null;
  const mode = heat.mode.value;
  const h = heat.heat.value;
  return (
    <div class="heat-control">
      {heatOn && (
        <div class="heat-group" role="radiogroup" aria-labelledby="heat-label" data-testid="heat-control">
          <span class="heat-label" id="heat-label">
            Node value
          </span>
          {CHOICES.map((c) => (
            // biome-ignore lint/a11y/useSemanticElements: a styled button row, not a form control
            <button
              key={c.mode}
              type="button"
              role="radio"
              aria-checked={mode === c.mode}
              class={mode === c.mode ? "" : "secondary"}
              data-testid={`heat-${c.mode}`}
              onClick={() => {
                heat.mode.value = c.mode;
              }}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
      {canOptimise && (
        <button
          type="button"
          class="optimise-open"
          data-testid="optimise-open"
          aria-expanded={optimise.phase.value !== "closed"}
          onClick={() => (optimise.phase.value === "closed" ? optimise.open() : optimise.close())}
        >
          Optimise
        </button>
      )}
      {canOptimise && (
        <button
          type="button"
          class="secondary guide-open"
          data-testid="guide-open"
          aria-haspopup="dialog"
          onClick={openGuide}
        >
          {isPhone.value ? "Guide" : "Leveling guide"}
        </button>
      )}
      {canOptimise && isPhone.value && (
        <button
          type="button"
          class="secondary fold-toggle"
          data-testid="build-fold"
          aria-pressed={buildHidden.value || selected.value >= 0}
          onClick={() => {
            if (buildHidden.value || selected.value >= 0) {
              buildHidden.value = false;
              selected.value = -1;
            } else buildHidden.value = true;
          }}
        >
          {buildHidden.value || selected.value >= 0 ? "Show build" : "Hide build"}
        </button>
      )}
      {heatOn && mode !== "off" && heat.running.value && (
        <span class="heat-progress" role="status" data-testid="heat-progress">
          {progressText(h?.done ?? 0, h?.total ?? 0)}
        </span>
      )}
    </div>
  );
}

import { session } from "../engine/app-session";
import { triggerText } from "./helper-skills";

/**
 * The skill the planner chose to trigger the main skill (a main skill whose fact has `needs`, such as Raging Spirits and a Fire
 * Spell), as one line under the helper skills. Nothing for a build without one.
 */
export function TriggerSkill() {
  const trigger = session.assumedGear.value?.trigger;
  if (!trigger) return null;
  return (
    <div class="gear-supports-block" data-testid="trigger-skill">
      <span class="gear-supports-text">{triggerText(trigger)}</span>
    </div>
  );
}

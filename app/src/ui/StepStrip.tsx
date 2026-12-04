import { useMemo } from "preact/hooks";
import { guideSession } from "../engine/app-session";
import { guideBlocks, isMarkingLevel } from "../guide/blocks";
import { backToGuide, moveStepView } from "./guide-step-control";
import { endStepView, neighbourStep, stepPoints, stepView } from "./guide-step-view";
import { layoutGuide, stepSectionIndexes } from "./guide-view";
import { playerLevelOfOpen } from "./player-level";

/** The strip above the tree in the step view: which step, how many points, and the way on, back and out. */
export function StepStrip() {
  const view = stepView.value;
  const state = guideSession.guide.value;
  const kept = playerLevelOfOpen.value;
  const level = isMarkingLevel(kept) ? kept : null;
  const guide = state.kind === "ready" ? state.guide : null;
  // the heading is the one the guide shows for the step (with the player's level, "you are here" included)
  const headings = useMemo(() => {
    if (!guide) return null;
    const layout = layoutGuide(guideBlocks(guide, { playerLevel: level }));
    const at = stepSectionIndexes(guide.sections, layout);
    return at ? at.map((i) => layout.sections[i]?.heading ?? "") : null;
  }, [guide, level]);
  if (!view || !guide) return null;
  const section = guide.sections[view.step];
  const count = section ? stepPoints(section) : view.now.length;
  const canPrev = neighbourStep(guide.sections, view.step, -1) !== null;
  const canNext = neighbourStep(guide.sections, view.step, 1) !== null;
  return (
    <div class="step-strip" data-testid="guide-step-strip" data-step={view.step} data-count={count}>
      <button
        type="button"
        class="secondary"
        data-testid="guide-step-prev"
        aria-label="Previous step"
        disabled={!canPrev}
        onClick={() => moveStepView(-1)}
      >
        {"‹"}
      </button>
      <span class="step-strip-text">
        <strong data-testid="guide-step-heading">
          {headings?.[view.step] ?? guide.sections[view.step]?.label}
        </strong>
        <span class="step-strip-count" data-testid="guide-step-points">
          {count === 1 ? "1 point" : `${count} points`}
        </span>
      </span>
      <button
        type="button"
        class="secondary"
        data-testid="guide-step-next"
        aria-label="Next step"
        disabled={!canNext}
        onClick={() => moveStepView(1)}
      >
        {"›"}
      </button>
      <button type="button" data-testid="guide-step-back" onClick={backToGuide}>
        Back to the guide
      </button>
      <button
        type="button"
        class="secondary"
        data-testid="guide-step-close"
        aria-label="Close"
        onClick={endStepView}
      >
        {"×"}
      </button>
    </div>
  );
}

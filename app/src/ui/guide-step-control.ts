// Starting, moving and ending the step view, and its test hook. Entering it never writes anything.
import { effect } from "@preact/signals";
import { guideSession, optimise, session } from "../engine/app-session";
import { DIM } from "../tree/render/states";
import { aboutOpen } from "./AboutDialog";
import { buildsOpen } from "./builds";
import { endStepView, neighbourStep, splitSteps, stepView } from "./guide-step-view";
import { closeGuide, guideOpen, openGuideAtStep } from "./guide-view";
import { build, hovered, looks, selected } from "./state";
import { uncountedOpen } from "./UncountedSheet";

export interface StepViewFacts {
  step: number;
  /** Ids of this step's nodes, sorted. */
  now: number[];
  before: number;
  dimmed: number;
  /** Screen box of the nodes of the step in CSS pixels of the page; null when the step has none or the scene is not there. */
  box: { left: number; top: number; right: number; bottom: number } | null;
}

declare global {
  interface Window {
    __plannerStepView?: () => StepViewFacts | null;
  }
}

/** The build on screen when the view started: another one ends it. */
let enteredWith: unknown = null;
/** The phase of Optimise when the view started: another phase means the panel took over. */
let enteredPhase: string = "closed";

function readyGuide() {
  const state = guideSession.guide.value;
  return state.kind === "ready" && !guideSession.guideStale.value ? state.guide : null;
}

/** Shows step `step` of the guide on the tree and closes the guide's dialog. Returns false when it cannot. */
export function enterStepView(step: number): boolean {
  const guide = readyGuide();
  if (!guide?.sections[step]) return false;
  // a new build leaves the Optimise panel open on its set-up: it has nothing to say in this view
  if (optimise.phase.peek() === "setup" || optimise.phase.peek() === "notice") optimise.close();
  enteredWith = build.peek();
  enteredPhase = optimise.phase.peek();
  hovered.value = -1;
  selected.value = -1;
  closeGuide();
  stepView.value = { step, ...splitSteps(guide.sections, step) };
  return true;
}

/** Moves the view to another step (the one before or after). */
export function moveStepView(direction: 1 | -1): void {
  const v = stepView.peek();
  const guide = readyGuide();
  if (!v || !guide) return;
  const step = neighbourStep(guide.sections, v.step, direction);
  if (step === null) return;
  selected.value = -1;
  stepView.value = { step, ...splitSteps(guide.sections, step) };
}

/** Ends the view and opens the guide at the step that was shown. */
export function backToGuide(): void {
  const v = stepView.peek();
  endStepView();
  if (v) openGuideAtStep(v.step);
}

// The view ends when the guide is not ready or not the build's any more, when the build changes, and when another dialog or
// panel takes over.
effect(() => {
  const v = stepView.value;
  if (!v) return;
  const over =
    readyGuide() === null ||
    build.value !== enteredWith ||
    guideOpen.value ||
    buildsOpen.value ||
    aboutOpen.value ||
    uncountedOpen.value ||
    session.importOpen.value ||
    session.newBuildOpen.value ||
    optimise.phase.value !== enteredPhase;
  if (over) endStepView();
});

if (typeof window !== "undefined") {
  window.__plannerStepView = () => {
    const v = stepView.peek();
    if (!v) return null;
    let dimmed = 0;
    const nodes = looks.peek()?.nodes;
    if (nodes) for (const x of nodes) if ((x & DIM) !== 0) dimmed++;
    let box: StepViewFacts["box"] = null;
    for (const id of v.now) {
      const p = window.__planner?.nodeScreen(id);
      if (!p) continue;
      box = box
        ? {
            left: Math.min(box.left, p.x),
            top: Math.min(box.top, p.y),
            right: Math.max(box.right, p.x),
            bottom: Math.max(box.bottom, p.y),
          }
        : { left: p.x, top: p.y, right: p.x, bottom: p.y };
    }
    return { step: v.step, now: [...v.now].sort((a, b) => a - b), before: v.before.length, dimmed, box };
  };
}

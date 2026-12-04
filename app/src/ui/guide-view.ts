// The leveling guide on screen: whether its dialog is open, how the blocks of the guide are laid out in it and what the
// PDF is called. The words come from `guideBlocks`; nothing here formats a number.
import { signal } from "@preact/signals";
import type { UniqueFindings } from "../engine/unique-find";
import type { UniqueState } from "../engine/unique-session";
import {
  ABOUT_HEADING,
  ASSUMPTIONS_HEADING,
  formatGuideNumber,
  type GroupBlock,
  type GuideBlock,
} from "../guide/blocks";

/** The unique items to show in the guide: only findings measured for the build on screen, and never next to a guide of an older build. */
export function currentFindings(
  measured: UniqueState,
  uniquesStale: boolean,
  guideStale: boolean,
): UniqueFindings | null {
  return measured.kind === "ready" && !uniquesStale && !guideStale ? measured.findings : null;
}

/** Whether the dialog of the leveling guide is open. */
export const guideOpen = signal(false);

/** The step the dialog opens at (its section open and scrolled to), or null for the usual first view. */
export const guideFocusStep = signal<number | null>(null);

export function openGuide(): void {
  guideFocusStep.value = null;
  guideOpen.value = true;
}

/** Opens the dialog with this step open and scrolled to (from the step view's "Back to the guide"). */
export function openGuideAtStep(step: number): void {
  guideFocusStep.value = step;
  guideOpen.value = true;
}

export function closeGuide(): void {
  guideOpen.value = false;
}

export interface GuideListItem {
  text: string;
  marker: string;
  depth: 0 | 1;
}

/** What a section shows: sub-headings, paragraphs and runs of items (one list per run). */
export type GuidePart =
  | { kind: "h3"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: GuideListItem[] }
  /** A socket group: a card with the skill and its Support Gems. */
  | { kind: "group"; group: GroupBlock };

export interface GuideSectionView {
  heading: string;
  parts: GuidePart[];
}

export interface GuideLayout {
  title: string;
  /** The sections of the guide in order; the first one is shown open. */
  sections: GuideSectionView[];
  /** The technical list and the assumptions, shown collapsed at the end; empty when there are none. */
  about: GuidePart[];
}

/** Collects the blocks into parts; an h2 or title inside becomes a sub-heading, so no text is lost. */
function partsOf(blocks: readonly GuideBlock[]): GuidePart[] {
  const parts: GuidePart[] = [];
  for (const block of blocks) {
    if (block.kind === "group") parts.push({ kind: "group", group: block });
    else if (block.kind === "item") {
      const item: GuideListItem = { text: block.text, marker: block.marker, depth: block.depth };
      const last = parts[parts.length - 1];
      if (last?.kind === "list") last.items.push(item);
      else parts.push({ kind: "list", items: [item] });
    } else parts.push({ kind: block.kind === "paragraph" ? "paragraph" : "h3", text: block.text });
  }
  return parts;
}

/**
 * Lays the blocks out for the dialog: the title line, one section for every h2, and "About this guide" at the end with the
 * technical list and the section of assumptions.
 */
export function layoutGuide(blocks: readonly GuideBlock[]): GuideLayout {
  let title = "";
  const sections: { heading: string; blocks: GuideBlock[] }[] = [];
  for (const block of blocks) {
    if (block.kind === "title") title = block.text;
    else if (block.kind === "h2") sections.push({ heading: block.text, blocks: [] });
    else sections[sections.length - 1]?.blocks.push(block);
  }
  const isAbout = (s: { heading: string }) =>
    s.heading === ABOUT_HEADING || s.heading === ASSUMPTIONS_HEADING;
  const about = sections
    .filter(isAbout)
    .flatMap((s) => [
      ...(s.heading === ASSUMPTIONS_HEADING ? [{ kind: "h3" as const, text: s.heading }] : []),
      ...partsOf(s.blocks),
    ]);
  return {
    title,
    sections: sections
      .filter((s) => !isAbout(s))
      .map((s) => ({ heading: s.heading, parts: partsOf(s.blocks) })),
    about,
  };
}

const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** `leveling-guide-<class>-<skill>.pdf`: lower case, only a-z, 0-9 and dashes. */
export function guideFileName(className: string, skillName: string | null): string {
  const parts = ["leveling-guide", slug(className), slug(skillName ?? "")].filter((p) => p !== "");
  return `${parts.join("-")}.pdf`;
}

/** Whether the status line of the unique items job shows: only while a count above 0 runs, never as "0 of 0". */
export const showsUniquesProgress = (total: number): boolean => total > 0;

/** The one status line in the place of the block of unique items while the job runs. */
export function uniquesProgressText(
  done: number,
  total: number,
  phase: "measuring" | "fitting" = "measuring",
): string {
  if (phase === "fitting")
    return `Calculating the build with each of the best ${formatGuideNumber(total)}: ${formatGuideNumber(done)} done`;
  return `Measuring unique items: ${formatGuideNumber(done)} of ${formatGuideNumber(total)}`;
}

/**
 * Where each step of the guide stands among the sections of the layout, found by the step's own label (the wording stays in
 * `guideBlocks`): the steps come one after the other. Null when they cannot be found, then no button is offered.
 */
export function stepSectionIndexes(
  steps: readonly { label: string }[],
  layout: GuideLayout,
): number[] | null {
  const first = steps[0];
  if (!first) return null;
  const named = (heading: string, label: string) =>
    heading === label || heading.startsWith(`${label} (`) || heading.startsWith(`${label},`);
  const at = layout.sections.findIndex((x) => named(x.heading, first.label));
  if (at < 0) return null;
  const out: number[] = [];
  for (const [k, step] of steps.entries()) {
    if (!layout.sections[at + k] || !named((layout.sections[at + k] as GuideSectionView).heading, step.label))
      return null;
    out.push(at + k);
  }
  return out;
}

// The notice that tells the player an assistant changed a build, kept until the player closes it. Pure signals and
// wording; what "Undo" does lives in `builds.ts`, which knows the list and the engine.
import { signal } from "@preact/signals";
import type { AssistantChange } from "../tools/types";

export interface AssistantNotice {
  change: AssistantChange;
  text: string;
}

/** The notice on screen; null when there is none. */
export const assistantNotice = signal<AssistantNotice | null>(null);

/** The notice's words: what the assistant did, in plain English. */
export function noticeText(change: AssistantChange): string {
  if (change.kind === "made") return `The assistant made a new build: '${change.name}'`;
  return `The assistant changed '${change.name}': ${change.parts.join(", ")}.`;
}

export function showAssistantNotice(change: AssistantChange): void {
  assistantNotice.value = { change, text: noticeText(change) };
}

export function closeAssistantNotice(): void {
  assistantNotice.value = null;
}

/** A one-line notice that a stored build did not fit the tree and its old version was kept; null when there is none. */
export const treeNotice = signal<string | null>(null);

export const TREE_NOTICE_TEXT =
  "Some nodes of this build are not in this tree. The old version is kept: open Builds and choose 'Restore the version before'.";

export function closeTreeNotice(): void {
  treeNotice.value = null;
}

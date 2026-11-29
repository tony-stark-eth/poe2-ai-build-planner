import type { TreeSource } from "./sources";

/**
 * Which tree versions the app can offer numbers for, and where a build of each version is stored.
 * The rule lives here only; when it has to change (for example PoB2 names its folders differently),
 * this is the one place.
 */

/** The files of the engine that matter for the rule: a manifest with paths. */
export interface ManifestPaths {
  readonly files: readonly { readonly path: string }[];
}

/** The folder PoB2 keeps a tree in: export version "0.5.5" is "0_5". Null when the version has no such shape. */
export function pobTreeFolder(version: string): string | null {
  const match = /^(\d+)\.(\d+)(?:\.\d+)?$/.exec(version);
  return match ? `${match[1]}_${match[2]}` : null;
}

/** True when PoB2 at the pinned commit has the tree of this export, so its numbers fit the tree on screen. */
export function engineKnowsTree(source: TreeSource, manifest: ManifestPaths): boolean {
  const folder = pobTreeFolder(source.version);
  if (folder === null) return false;
  const wanted = `src/TreeData/${folder}/tree.lua`;
  return manifest.files.some((f) => f.path === wanted);
}

/** The version a build stored before builds were kept per version belongs to. */
export const LEGACY_BUILD_VERSION = "0.5.5";

/** Storage key of the build for a data version. */
export function buildKey(version: string): string {
  return `build:current:${version}`;
}

/** Storage key of the player's choice of game version. */
export const VERSION_CHOICE_KEY = "setting:game-version";

/** The source to use: the chosen one when the list has it, else the newest. */
export function pickSource(sources: readonly TreeSource[], chosen: unknown): TreeSource {
  return sources.find((s) => s.version === chosen) ?? (sources[0] as TreeSource);
}

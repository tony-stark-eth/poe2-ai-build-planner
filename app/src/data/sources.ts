/**
 * Where the passive tree export comes from. The app downloads it at run time;
 * no game data is stored in this repository.
 *
 * Switching to another export (for example the 1.0 launch) is a change to this file only.
 */
export interface TreeSource {
  /** Human readable name of the export version. */
  readonly version: string;
  /** Pinned commit of grindinggear/poe2-skilltree-export. */
  readonly commit: string;
  readonly baseUrl: string;
}

export const TREE_SOURCE: TreeSource = {
  version: "0.5.5",
  commit: "bd87e6512c92b868542eddfb1ba4ea8b6dc2da36",
  baseUrl: "https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export",
};

export function dataUrl(source: TreeSource = TREE_SOURCE): string {
  return `${source.baseUrl}/${source.commit}/data.json`;
}

/** Base URL for the atlas files (`assets/*.json`) of the same commit; used from M1 on. */
export function assetsUrl(source: TreeSource = TREE_SOURCE): string {
  return `${source.baseUrl}/${source.commit}/assets/`;
}

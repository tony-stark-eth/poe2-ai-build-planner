import manifestJson from "./pob-manifest.json";

export interface ManifestFile {
  path: string;
  size: number;
  /** Lower-case hex SHA-256 of the file's bytes. */
  sha256: string;
}

/** The files of Path of Building 2 the engine needs, at one pinned commit of the fork. See app/engine/make-manifest.sh. */
export interface PobManifest {
  format: 1;
  /** GitHub repository (owner/name) the files are downloaded from. */
  repo: string;
  /** The pinned commit of the fork's `planner` branch. */
  commit: string;
  /** The upstream commit the pinned commit is based on. */
  upstream: { repo: string; commit: string };
  /** Own patches on top of the upstream commit (subjects). */
  patches: string[];
  /**
   * A warning about the data, shipped with the app: set when a part of the pinned data is known to be behind (for example
   * the skill gems after a game version change). Written by `engine-manifest` only when DATA_NOTE is set; absent otherwise.
   */
  dataNote?: string;
  files: ManifestFile[];
  /** Paths PoB2 only probes for existence (tree images); never downloaded. */
  probes: string[];
}

export const POB_MANIFEST = manifestJson as PobManifest;

export function manifestBytes(manifest: PobManifest): number {
  return manifest.files.reduce((n, f) => n + f.size, 0);
}

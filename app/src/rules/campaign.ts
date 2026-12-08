import { sha256Hex } from "../engine/files";

/**
 * The campaign facts Path of Building 2 does not hold (level range of the acts, ascendancy trials, support sockets,
 * endgame entry): one hand-curated file per game version, each line in own words with its source. This is the third
 * exception to "no game data in the repository" (CLAUDE.md). A file of an older game version stays, so that a guide
 * made for it can be made again; a correction changes the file's id, which every answer names.
 * Every file of the folder counts, in the order of its name: a new game version is a new file there and nothing else,
 * the same folder the engine test reads when it asks for a file of the pinned tree version.
 */
const FILES: readonly string[] = Object.entries(
  import.meta.glob<string>("./campaign/*.json", { query: "?raw", import: "default", eager: true }),
)
  .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  .map(([, text]) => text);

export const CAMPAIGN_TOPICS = [
  "acts",
  "ascendancy",
  "endgame",
  "gems",
  "itemLevel",
  "spirit",
  "supportSockets",
] as const;

export type CampaignFact = {
  /** `topic.name` in lower case; the list is sorted by it. */
  id: string;
  topic: (typeof CAMPAIGN_TOPICS)[number];
  statement: string;
  /** The numbers of the statement, so that a program need not read the sentence. */
  values: Record<string, number>;
  source: string;
  /** The game patch the source speaks about, or "not stated". */
  sourcePatch: string;
  /** The date the source shows (YYYY-MM-DD), or "not shown". */
  sourceDate: string;
};

/** Something the sources do not settle. It is listed so that nobody fills the gap by guessing. */
export type CampaignGap = {
  id: string;
  topic: (typeof CAMPAIGN_TOPICS)[number];
  found: string;
  why: string;
  source: string;
};

export type CampaignFile = {
  gameVersion: string;
  /** The tree version as Path of Building 2 names it; it ties the file to the derived rules. */
  treeVersion: string;
  /** The day the sources were read (YYYY-MM-DD). */
  checked: string;
  facts: CampaignFact[];
  unconfirmed: CampaignGap[];
};

export type CampaignPack = {
  campaign: CampaignFile;
  /** The first 16 hex characters of the SHA-256 of the file's exact text. */
  campaignId: string;
};

/** The exact text of every stored file (for the test of their form). */
export const campaignFileTexts = (): readonly string[] => FILES;

const versionParts = (version: string): number[] => version.split(".").map(Number);

/** Whether game version `a` is newer than `b` ("0.5.10" is newer than "0.5.9"). */
function newer(a: string, b: string): boolean {
  const x = versionParts(a);
  const y = versionParts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}

/**
 * The facts for a tree version as Path of Building 2 names it ("0_5"): the file of the newest game version with that
 * tree, or null when none is stored. Never falls back to another version.
 */
export async function campaignPack(
  treeVersion: string | null,
  texts: readonly string[] = FILES,
): Promise<CampaignPack | null> {
  if (treeVersion === null) return null;
  let best: { text: string; file: CampaignFile } | null = null;
  for (const text of texts) {
    const file = JSON.parse(text) as CampaignFile;
    if (file.treeVersion !== treeVersion) continue;
    if (best === null || newer(file.gameVersion, best.file.gameVersion)) best = { text, file };
  }
  if (best === null) return null;
  const campaignId = (await sha256Hex(new TextEncoder().encode(best.text))).slice(0, 16);
  return { campaign: best.file, campaignId };
}

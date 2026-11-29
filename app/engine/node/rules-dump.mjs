// Prints the rules the pinned PoB2 holds (the engine command `rules`) as indented JSON, for comparing two pins with diff.
// The first line on stderr is the id the app shows for these rules (the first 16 hex characters of the SHA-256 of the
// engine's exact text). Usage: build.sh rules-dump <PoB2 clone> > rules.json   (node rules-dump.mjs <clone> <manifest.json>)
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pobEngine } from "./load.mjs";

const [clone, manifestPath] = process.argv.slice(2);
if (!clone || !manifestPath) {
  console.error("usage: rules-dump.mjs <clone> <manifest.json>");
  process.exit(2);
}
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const { pob } = await pobEngine({ clone, manifest });
const text = pob.engine.call("rules");
console.error(
  `rulesId ${createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16)} (PoB2 commit ${manifest.commit})`,
);
process.stdout.write(`${JSON.stringify(JSON.parse(text), null, 2)}\n`);

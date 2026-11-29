// The app version lives in three files and must be the same in all of them. With a tag as argument (v1.2.3) it must
// also equal the tag. Prints the version on success; exits 1 with a message otherwise.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");

function cargoVersion(text) {
  const section = text.split(/^\[/m).find((s) => s.startsWith("package]"));
  return section?.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
}

const found = {
  "app/package.json": JSON.parse(readFileSync(join(app, "package.json"), "utf8")).version,
  "app/src-tauri/tauri.conf.json": JSON.parse(readFileSync(join(app, "src-tauri/tauri.conf.json"), "utf8"))
    .version,
  "app/src-tauri/Cargo.toml": cargoVersion(readFileSync(join(app, "src-tauri/Cargo.toml"), "utf8")),
};

const version = found["app/package.json"];
const problems = [];
for (const [file, v] of Object.entries(found)) {
  if (v !== version) problems.push(`${file} says ${v ?? "nothing"}, app/package.json says ${version}`);
}
const tag = process.argv[2];
if (tag !== undefined && tag !== `v${version}`) {
  problems.push(`the tag is ${tag}, but the app version is ${version} (expected tag v${version})`);
}
if (problems.length > 0) {
  console.error(`Version mismatch:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(version);

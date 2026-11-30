// Lists the failing tests of a JUnit report (node --test --test-reporter=junit) for the issue that the sync workflow opens
// when our engine does not run on PoB2's head: one line per failing test, with its name and the first line of its error.
// Usage: node head-report.mjs <report.xml>   Prints Markdown; prints nothing when no test failed.
import { readFileSync } from "node:fs";

const decode = (s) =>
  s
    .replace(/&#10;/g, "\n")
    .replace(/&#9;/g, "\t")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

const xml = readFileSync(process.argv[2], "utf8");
const lines = [];
// one <testcase ...> ... </testcase> (or self-closing) at a time; only those with a <failure> inside are failures
for (const chunk of xml.split("<testcase ").slice(1)) {
  const body = chunk.split("</testcase>")[0];
  const failure = /<failure [^>]*?message="([^"]*)"/.exec(body);
  if (!failure) continue;
  const name = decode(/^name="([^"]*)"/.exec(body)?.[1] ?? "(unnamed)");
  const first = decode(failure[1]).split("\n")[0].trim().slice(0, 300);
  // a parent test that only says "n subtests failed" adds nothing to the lines of its children
  if (/^\d+ subtests? failed$/.test(first)) continue;
  lines.push(`- \`${name}\`: ${first.replace(/`/g, "'")}`);
}
if (lines.length > 0) console.log(lines.join("\n"));

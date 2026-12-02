// Writes the licence notices of the third-party code the app ships into src/legal/third-party-licenses.txt, which About
// shows. Usage (from app/, after npm ci): node scripts/licenses.mjs [--check]. --check writes nothing and exits 1 when the
// committed file differs from what the inputs give now. Needs `cargo` for the crates of the Tauri shell; ./build.sh
// licenses runs it in Docker. The same inputs give the same bytes: sorted by name, no dates, no absolute paths.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
export const OUTPUT = "src/legal/third-party-licenses.txt";

const MIT_BODY = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

const mit = (copyright) => `${copyright}\n\n${MIT_BODY}`;

/**
 * What the app ships besides npm packages and Rust crates. The copyright lines are those of the sources the engine build
 * downloads (app/public/engine/SOURCES.txt names them); Path of Building 2 is downloaded by the app at run time.
 */
export const FIXED = [
  {
    name: "Emscripten runtime (and the musl C library inside it)",
    version: "7.0.1",
    license: "MIT, University of Illinois/NCSA",
    source: "https://github.com/emscripten-core/emscripten",
    text: `${mit("Copyright (c) 2010-2014 Emscripten authors, see AUTHORS file.")}\n\nThe C library inside the runtime is musl, MIT, Copyright (c) 2005-2020 Rich Felker, et al.`,
  },
  {
    name: "Lua",
    version: "5.2.4",
    license: "MIT",
    source: "https://www.lua.org/",
    text: mit("Copyright (C) 1994-2015 Lua.org, PUC-Rio."),
  },
  {
    name: "LuaBitOp",
    version: "1.0.2",
    license: "MIT",
    source: "https://bitop.luajit.org/",
    text: mit("Copyright (C) 2008-2012 Mike Pall."),
  },
  {
    name: "luautf8",
    version: "0.3.0",
    license: "MIT",
    source: "https://github.com/starwing/luautf8",
    text: mit("Copyright (c) 2018 Xavier Wang"),
  },
  {
    name: "Cinzel (font, Latin subset)",
    version: "2.0",
    license: "SIL Open Font License 1.1",
    source: "https://github.com/NDISCOVER/Cinzel",
    text: `Copyright 2020 The Cinzel Project Authors (https://github.com/NDISCOVER/Cinzel)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded, 
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.`,
  },
  {
    name: "Source Sans 3 (font, Latin subset)",
    version: "3.052",
    license: "SIL Open Font License 1.1",
    source: "https://github.com/adobe-fonts/source-sans",
    text: `Copyright 2010-2020 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'. All Rights Reserved. Source is a trademark of Adobe in the United States and/or other countries.

This Font Software is licensed under the SIL Open Font License, Version 1.1.

This license is copied below, and is also available with a FAQ at: http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded, 
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.`,
  },
  {
    name: "Path of Building 2",
    version: "pinned commit, see About",
    license: "MIT",
    source: "https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2",
    text: `${mit("Copyright (c) 2016 David Gowor")}\n\nThe app does not contain Path of Building 2: it downloads it when it starts and runs it unchanged. The licence file of Path of Building 2 also names the libraries that belong to it; read it at https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/dev/LICENSE.md.`,
  },
];

/** Sorted by name, then version, in plain code-point order: no locale, so every machine gives the same order. */
export function sortEntries(entries) {
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return [...entries].sort((a, b) => cmp(a.name, b.name) || cmp(a.version, b.version));
}

const RULE = "-".repeat(78);

function entryBlock(e) {
  const lines = [`${e.name} ${e.version}`, `Licence: ${e.license || "not stated"}`];
  if (e.source) lines.push(`Source: ${e.source}`);
  if (e.text) lines.push("", e.text.trim());
  return lines.join("\n");
}

/** One text from the three kinds of entries. Pure: the same input gives the same bytes. */
export function formatNotices({ fixed, npm, crates }) {
  const parts = [
    "Third-party licences",
    "====================",
    "",
    "PoE2 Build Planner is licensed under the MIT licence. It contains, runs or downloads the code listed here. The packages and crates are those the app ships, not the tools that build or test it.",
    "",
    "# Engine and calculation",
    "",
    sortEntries(fixed).map(entryBlock).join(`\n\n${RULE}\n\n`),
    "",
    `# npm packages (${npm.length})`,
    "",
    sortEntries(npm).map(entryBlock).join(`\n\n${RULE}\n\n`),
    "",
    `# Rust crates of the desktop and phone shell (${crates.length})`,
    "",
    "The full texts are in each crate's repository; the licence names are those the crates state.",
    "",
    sortEntries(crates)
      .map((c) => `${c.name} ${c.version} - ${c.license || "not stated"}${c.source ? ` - ${c.source}` : ""}`)
      .join("\n"),
    "",
  ];
  return parts.join("\n");
}

const LICENSE_FILE = /^(licen[sc]e|copying|unlicense)([-._].*)?$/i;

/** The production packages of package-lock.json (lockfile version 3), with the licence text from node_modules. */
export function npmEntries(root = app) {
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  const out = [];
  for (const [key, pkg] of Object.entries(lock.packages)) {
    if (key === "" || pkg.dev || !key.includes("node_modules/")) continue;
    const name = pkg.name ?? key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length);
    const dir = join(root, key);
    let text = "";
    if (existsSync(dir)) {
      const files = readdirSync(dir)
        .filter((f) => LICENSE_FILE.test(f))
        .sort();
      if (files[0]) text = readFileSync(join(dir, files[0]), "utf8").replace(/\r\n/g, "\n");
    }
    const license = typeof pkg.license === "string" ? pkg.license : (pkg.license?.type ?? "");
    out.push({ name, version: pkg.version, license, source: "", text });
  }
  return out;
}

/** The crates of src-tauri that end up in the program (normal dependencies, not build or dev dependencies), from `cargo metadata`. */
export function crateEntries(root = app) {
  const raw = execFileSync(
    "cargo",
    ["metadata", "--format-version", "1", "--locked", "--manifest-path", join(root, "src-tauri/Cargo.toml")],
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  return cratesFromMetadata(JSON.parse(raw));
}

export function cratesFromMetadata(meta) {
  const byId = new Map(meta.packages.map((p) => [p.id, p]));
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const seen = new Set([meta.resolve.root]);
  const queue = [meta.resolve.root];
  while (queue.length > 0) {
    const node = nodes.get(queue.pop());
    for (const dep of node?.deps ?? []) {
      // dep_kinds: kind null is a normal dependency, "build" and "dev" are not shipped
      if (!dep.dep_kinds.some((k) => k.kind === null) || seen.has(dep.pkg)) continue;
      seen.add(dep.pkg);
      queue.push(dep.pkg);
    }
  }
  seen.delete(meta.resolve.root);
  return [...seen].map((id) => {
    const p = byId.get(id);
    return {
      name: p.name,
      version: p.version,
      license: p.license ?? (p.license_file ? "see the crate's licence file" : ""),
      source: p.repository ?? "",
      text: "",
    };
  });
}

function main() {
  const check = process.argv.includes("--check");
  const text = formatNotices({ fixed: FIXED, npm: npmEntries(), crates: crateEntries() });
  const file = join(app, OUTPUT);
  if (check) {
    const now = existsSync(file) ? readFileSync(file, "utf8") : "";
    if (now !== text) {
      console.error(`${OUTPUT} is out of date: run ./build.sh licenses (from app/) and commit the result.`);
      process.exit(1);
    }
    console.log(`${OUTPUT} is up to date.`);
    return;
  }
  writeFileSync(file, text);
  console.log(`${OUTPUT}: ${text.length} bytes`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

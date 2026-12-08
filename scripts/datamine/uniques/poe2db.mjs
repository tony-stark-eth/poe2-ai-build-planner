#!/usr/bin/env node
// Unique items from poe2db.tw (credit: poe2db.tw; the project owner decided on
// 2026-12-08 that it may be used) to Export/Uniques entries for PoB2.
//
// poe2db's page /us/Unique_item lists every unique item it knows with its
// mods and their ranges in one page, so one request serves all items. Every
// request goes through poe2db-fetch.mjs (robots.txt, User-Agent, one request
// every 2 seconds, a cache, a stop on 403, 429, 5xx or a challenge).
//
// usage:
//   node poe2db.mjs fetch --cache <dir> [<path> ...]     (default /us/Unique_item)
//   node poe2db.mjs entries --cache <dir> --mods <ModItemExclusive.lua> --old <PoB2 clone>
//                   [--bases <PoB2 clone>] [--dump <dir>] [--only-new] [<name> ...]
//
// `entries` reads the cached overview only (it fetches nothing) and prints one
// entry per item, as from-copy.mjs does for a copied item; --only-new keeps
// the items the --old PoB2 does not know. Items poe2db took from GGG's
// announcements of a coming version (no data behind them yet) are left out
// and named.
//
// The cache and the output are poe2db's content and game data: keep both out
// of the repository.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { convertItem, loadContext } from "./entry.mjs";
import { cacheName, createReader } from "./poe2db-fetch.mjs";

export const OVERVIEW = "/us/Unique_item";

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

// One mod's HTML to its text lines. A range "(a—b)" becomes "a(a-b)", the way
// the game's advanced copy writes a value with its range, so the matcher of
// lib.mjs reads both. A sign before the range stays in front of the value:
// "+(70—100)" -> "+70(70-100)", "(-12—-6)" -> "-12(-12--6)"; a range across
// zero is written without a sign, as PoB2 writes it: "(-30—30)" -> "30(-30-30)".
export function modLines(html) {
  const text = decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<span class="ndash">[^<]*<\/span>/g, "—")
      .replace(/<[^>]+>/g, ""),
  );
  return text
    .split("\n")
    .map((l) =>
      l
        .replace(/\((-?[\d.]+)\s*[—–]\s*(-?[\d.]+)\)/g, (_, a, b) => `${Number(a) < 0 && Number(b) > 0 ? a.slice(1) : a}(${a}-${b})`)
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((l) => l !== "");
}

function divs(html, cls) {
  return [...html.matchAll(new RegExp(`<div class="${cls}">([\\s\\S]*?)</div>`, "g"))].map((m) => m[1]);
}

// The overview page to items: { section, source, name, base, itemClass,
// reqLevel, implicits, lines, granted, corrupted, raw }. `source` is "data"
// for poe2db's own entries and "announcement" for items it took from GGG's
// announcements of a coming version (another layout, art from GGG's site).
// `raw` lists lines that are internal text, not what the game shows
// (a "[...]" placeholder or a stat id with its value).
export function parseUniqueOverview(html) {
  const sections = [...html.matchAll(/<div id="([A-Za-z]+)" class="tab-pane/g)].map((m) => ({ id: m[1], at: m.index }));
  const out = [];
  let at = 0;
  for (const chunk of html.split('<div class="col">')) {
    const start = at;
    at += chunk.length + '<div class="col">'.length;
    const section = sections.filter((s) => s.at <= start).at(-1)?.id ?? null;
    let name;
    let base;
    let itemClass;
    let source = "data";
    const data = chunk.match(/<span class="uniqueName">([^<]*)<\/span>\s*<span class="uniqueTypeLine">([^<]*)<\/span><\/a><\/div><div>([^<]*)<\/div>/);
    const announced = chunk.match(/<a class="UniqueItem"[^>]*data-hover="\?t=deferred[^"]*">([^<]*)<\/a>\s*<span class="uniqueTypeLine">([^<]*)<\/span><\/div><div><div class="property">([^<]*)<\/div>/);
    if (data) [, name, base, itemClass] = data;
    else if (announced) {
      [, name, base, itemClass] = announced;
      source = "announcement";
    } else continue;
    const item = {
      section,
      source,
      name: decodeEntities(name).trim(),
      base: decodeEntities(base).trim(),
      itemClass: decodeEntities(itemClass).trim(),
      reqLevel: null,
      implicits: [],
      lines: [],
      granted: [],
      corrupted: chunk.includes('<div class="corrupted">'),
      raw: [],
    };
    const req = divs(chunk, "requirements")[0];
    const level = req && decodeEntities(req.replace(/<[^>]+>/g, "")).match(/Level (\d+)/);
    if (level) item.reqLevel = Number(level[1]);
    for (const [cls, into] of [
      ["implicitMod", item.implicits],
      ["explicitMod", item.lines],
    ]) {
      for (const div of divs(chunk, cls)) {
        for (const line of modLines(div)) {
          if (line.startsWith("Grants Skill:")) item.granted.push(line);
          else {
            into.push(line);
            if (/\[[^\]]*\]/.test(line)) item.raw.push(line);
          }
        }
      }
    }
    out.push(item);
  }
  return out;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { values: args, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      cache: { type: "string" },
      mods: { type: "string" },
      old: { type: "string" },
      bases: { type: "string" },
      dump: { type: "string" },
      "only-new": { type: "boolean" },
    },
  });
  if (!args.cache || !["fetch", "entries"].includes(command)) {
    console.error("usage: node poe2db.mjs fetch --cache <dir> [<path> ...]\n       node poe2db.mjs entries --cache <dir> --mods <file> --old <clone> [--bases <clone>] [--dump <dir>] [--only-new] [<name> ...]");
    process.exit(2);
  }
  if (command === "fetch") {
    const reader = createReader({ cacheDir: args.cache, log: (l) => console.error(l) });
    for (const path of positionals.length ? positionals : [OVERVIEW]) {
      const page = await reader.fetchPage(path);
      console.log(`${path}: ${page.status}${page.cached ? " (cached)" : ""}`);
    }
    console.log(`requests made: ${reader.requests()}`);
    return;
  }
  if (!args.mods || !args.old) {
    console.error("entries needs --mods and --old");
    process.exit(2);
  }
  const file = join(args.cache, cacheName(OVERVIEW));
  if (!existsSync(file)) {
    console.error(`no cached overview; run: node poe2db.mjs fetch --cache ${args.cache}`);
    process.exit(2);
  }
  const ctx = loadContext(args);
  const wanted = new Set(positionals);
  const items = parseUniqueOverview(readFileSync(file, "utf8")).filter(
    (i) => (!wanted.size || wanted.has(i.name)) && (!args["only-new"] || !ctx.known.has(i.name)),
  );
  console.log("-- Made by scripts/datamine/uniques/poe2db.mjs from poe2db.tw (credit poe2db.tw). Game data: do not commit.\n");
  for (const item of items) {
    if (item.source !== "data") {
      console.log(`-- ${item.name}: taken by poe2db from an announcement of a coming version, left out\n`);
      continue;
    }
    const notes = item.raw.map((l) => `-- internal text on poe2db (not shown in game): ${l}`);
    console.log(`${[...notes, convertItem(item, ctx).text].join("\n")}\n`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

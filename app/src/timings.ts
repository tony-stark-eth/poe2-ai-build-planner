// The last measurements the Debug panel shows, and their text. Counts, seconds and percent only: nothing about the
// content of a build. The places that know a moment write here with `performance.now()` at start and end.
import { signal } from "@preact/signals";

/** What one part of a round cost: seconds, engine calls (a batch of candidates, a node power, a group listing), trees in them, whole-tree calculations. */
export interface PartTiming {
  seconds: number;
  /** Calls to the pool's evaluateMany, nodePower and powerGroups. */
  calls: number;
  /** Candidates (evaluateMany) or nodes (nodePower) in those calls. */
  trees: number;
  /** Whole-tree calculations: setTree (the check, the attribute re-choice) or the fit. */
  wholeTree: number;
}

/** The parts of a round by name, with the seconds the parts do not cover as "remainder". */
export type RoundParts = Record<string, PartTiming>;

export const addPart = (parts: RoundParts, name: string, part: Partial<PartTiming>): void => {
  const held = parts[name] ?? { seconds: 0, calls: 0, trees: 0, wholeTree: 0 };
  parts[name] = {
    seconds: held.seconds + (part.seconds ?? 0),
    calls: held.calls + (part.calls ?? 0),
    trees: held.trees + (part.trees ?? 0),
    wholeTree: held.wholeTree + (part.wholeTree ?? 0),
  };
};

/** One round of a search (see `createOptimise`): what it tried, what the check of its tree gave and why the run went on or ended. */
export interface RoundTiming {
  round: number;
  evaluations: number;
  /** The round's search and the check of its result. */
  seconds: number;
  /** The checked gain of the goal's figure against the build on screen, in per cent; null when no tree of the round was kept. */
  gain: number | null;
  /** The damage figure of the header for the round's checked tree; null when no tree was kept. */
  damage: number | null;
  /** Ascendancy points the round's checked tree spends; null when no tree was kept. */
  ascendancy: number | null;
  /** Points the clean-up took out of the tree and gave to takes; null when none ran. */
  cleaned: number | null;
  /** Why the run went on to another round, or ended: "next round", "fit repeated", "three rounds", "nothing better", "stopped", "no fit", "stopped early", "single". */
  next: string;
  /** True for the round whose tree the proposal shows. */
  shown: boolean;
  /** Where the round's seconds went; absent for a row that has no run behind it. */
  parts?: RoundParts;
}

export interface SearchTiming {
  goal: string;
  /** Allocated points the search was allowed to move. */
  move: number;
  free: number;
  seconds: number;
  evaluations: number;
  stopReason: string;
  /** Gain of the goal figure in per cent; null when it is not a plain ratio. */
  gain: number | null;
  helpers: number;
  /** The check of the proposal with setTree: how long it took and which stats differed from the search's own; null when none ran. */
  verify: { seconds: number; differed: readonly string[] } | null;
  /** The rounds of the run, in order; absent for a run of one search with nothing fitted. */
  rounds?: readonly RoundTiming[];
}

export interface HeatTiming {
  value: string;
  nodes: number;
  groups: number;
  seconds: number;
  finished: boolean;
}

export interface Timings {
  /** Seconds from pasting a code to the numbers on screen. */
  importSeconds: number | null;
  /** Seconds from opening another build of the library to its numbers on screen. */
  openSeconds: number | null;
  newBuild: { seconds: number; level: number } | null;
  search: SearchTiming | null;
  /** The last runs, newest first. */
  history: readonly SearchTiming[];
  heat: HeatTiming | null;
  applySeconds: number | null;
  /** The check which skills can be a main skill. */
  usable: { seconds: number; count: number; total: number; fromCache: boolean } | null;
  /** The engine's own text of the last error that the screen shows as a plain sentence (with its Lua trace). */
  problem: { what: string; text: string } | null;
}

export const HISTORY_LENGTH = 5;

export const timings = signal<Timings>({
  importSeconds: null,
  openSeconds: null,
  newBuild: null,
  search: null,
  history: [],
  heat: null,
  applySeconds: null,
  usable: null,
  problem: null,
});

const set = (part: Partial<Timings>): void => {
  timings.value = { ...timings.value, ...part };
};

const since = (t0: number): number => (performance.now() - t0) / 1000;

export const recordImport = (t0: number): void => set({ importSeconds: since(t0) });
export const recordOpen = (t0: number): void => set({ openSeconds: since(t0) });
export const recordNewBuild = (t0: number, level: number): void =>
  set({ newBuild: { seconds: since(t0), level } });
/** An answer that comes back at once was kept from an earlier run. */
const CACHE_ANSWER_SECONDS = 0.3;
export const recordUsable = (seconds: number, count: number, total: number): void =>
  set({ usable: { seconds, count, total, fromCache: seconds < CACHE_ANSWER_SECONDS } });
/** Keeps the engine's raw error text for the Debug panel while the screen shows a sentence. */
export const recordProblem = (what: string, text: string): void => set({ problem: { what, text } });
export const recordHeat = (heat: HeatTiming): void => set({ heat });
export function recordSearch(run: SearchTiming): void {
  set({ search: run, history: [run, ...timings.value.history].slice(0, HISTORY_LENGTH) });
}

/** Another proposal of the same search was checked with setTree when chosen: its time and differences join the search's. */
export function addCheck(check: { seconds: number; differed: readonly string[] }): void {
  const run = timings.value.search;
  if (!run) return;
  const was = run.verify;
  const joined = {
    seconds: (was?.seconds ?? 0) + check.seconds,
    differed: [...new Set([...(was?.differed ?? []), ...check.differed])],
  };
  const next = { ...run, verify: joined };
  set({ search: next, history: [next, ...timings.value.history.slice(1)] });
}

let applyStarted: number | null = null;
/** "Apply" was pressed; the next numbers of the engine close the measurement. */
export function startApply(): void {
  applyStarted = performance.now();
}
export function finishApply(): void {
  if (applyStarted === null) return;
  set({ applySeconds: since(applyStarted) });
  applyStarted = null;
}

export interface TimingsContext {
  /** Version and commit of the tree data, as the footer shows them. */
  treeData: { version: string; commit: string } | null;
  device: {
    userAgent: string;
    cores: number | null;
    memoryGb: number | null;
    viewport: string;
    pixelRatio: number;
  };
  /** Null until the engine has started. */
  engine: {
    seconds: number;
    fromCache: boolean;
    workers: number;
    /** The memory limit per worker, the peak of any worker and the replacements by reason (bytes, counts). */
    memory?: { limitBytes: number; peakBytes: number; restarts: { count: number; memory: number } };
  } | null;
}

const NONE = "-";
const sec = (s: number): string => `${s.toFixed(2)} s`;
const orNone = (n: number | null, f: (n: number) => string): string => (n === null ? NONE : f(n));
const percent = (p: number | null): string =>
  p === null ? NONE : `${p >= 0 ? "+" : "-"}${Math.abs(p).toFixed(1)} %`;

const mb = (bytes: number): string => `${Math.round(bytes / 1048576)} MB`;

function memoryLine(m: NonNullable<TimingsContext["engine"]>["memory"]): string {
  if (!m) return NONE;
  return `limit ${mb(m.limitBytes)}, peak ${mb(m.peakBytes)}, restarts ${m.restarts.count} by count and ${m.restarts.memory} by memory`;
}

function runLine(r: SearchTiming): string {
  const rate = r.seconds > 0 ? `${Math.round(r.evaluations / r.seconds)}/s` : NONE;
  return `goal ${r.goal}, ${sec(r.seconds)}, ${r.evaluations} evaluations (${rate}), ${r.stopReason}, gain ${percent(r.gain)}`;
}

function roundLine(r: RoundTiming): string {
  const cleaned = r.cleaned === null ? "no clean-up" : `clean-up moved ${r.cleaned} points`;
  const figure = r.damage === null ? "" : `, header damage ${Math.round(r.damage)}`;
  const spent = r.ascendancy === null ? "" : `, ascendancy ${r.ascendancy} points`;
  return `round ${r.round}: ${r.evaluations} evaluations, ${sec(r.seconds)}, checked gain ${percent(r.gain)}${figure}${spent}, ${cleaned}, ${r.next}${r.shown ? ", shown" : ""}`;
}

function verifyLine(v: SearchTiming["verify"]): string {
  if (!v) return NONE;
  return v.differed.length === 0
    ? `equal (${sec(v.seconds)})`
    : `differed (${sec(v.seconds)}): ${v.differed.join(", ")}`;
}

/** The text of the Timings section: one `key: value` per line, `-` where there is nothing yet. */
export function formatTimings(t: Timings, c: TimingsContext): string {
  const lines = [
    `app: tree data ${c.treeData ? `${c.treeData.version} (${c.treeData.commit.slice(0, 7)})` : NONE}`,
    `userAgent: ${c.device.userAgent}`,
    `cores: ${orNone(c.device.cores, String)}`,
    `deviceMemory: ${orNone(c.device.memoryGb, (n) => `${n} GB`)}`,
    `viewport: ${c.device.viewport}`,
    `devicePixelRatio: ${c.device.pixelRatio}`,
    `engine: ${c.engine ? `${sec(c.engine.seconds)} from start to ready (${c.engine.fromCache ? "from cache" : "first load"}), ${c.engine.workers} workers` : NONE}`,
    `worker memory: ${memoryLine(c.engine?.memory)}`,
    `usable skills: ${t.usable ? `${sec(t.usable.seconds)}, ${t.usable.count} of ${t.usable.total}, ${t.usable.fromCache ? "from cache" : "calculated"}` : NONE}`,
    `last problem: ${t.problem ? `${t.problem.what}: ${t.problem.text.replace(/\s*\n\s*/g, " | ").slice(0, 1500)}` : NONE}`,
    `import: ${orNone(t.importSeconds, sec)}`,
    `open build: ${orNone(t.openSeconds, sec)}`,
    `new build: ${t.newBuild ? `${sec(t.newBuild.seconds)}, level ${t.newBuild.level}` : NONE}`,
    `search: ${
      t.search
        ? `${runLine(t.search)}, move ${t.search.move}, free ${t.search.free}, helpers ${t.search.helpers}`
        : NONE
    }`,
    `verify: ${verifyLine(t.search?.verify ?? null)}`,
  ];
  for (const r of t.search?.rounds ?? []) lines.push(roundLine(r));
  if (t.history.length === 0) lines.push(`search history: ${NONE}`);
  else for (const [k, r] of t.history.entries()) lines.push(`search history ${k + 1}: ${runLine(r)}`);
  lines.push(
    `node value: ${
      t.heat
        ? `${t.heat.value}, ${t.heat.nodes} nodes, ${t.heat.groups} groups, ${sec(t.heat.seconds)}, ${t.heat.finished ? "finished" : "cancelled"}`
        : NONE
    }`,
    `apply: ${orNone(t.applySeconds, sec)}`,
  );
  return lines.join("\n");
}

// The last measurements the Debug panel shows, and their text. Counts, seconds and percent only: nothing about the
// content of a build. The places that know a moment write here with `performance.now()` at start and end.
import { signal } from "@preact/signals";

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
  /** Node values the search started from: kept fresh, kept stale, and not there (asked for during the run). */
  prior?: { fresh: number; stale: number; missing: number };
}

/** What the background job has calculated for the tree on screen. */
export interface PriorTiming {
  done: number;
  total: number;
  seconds: number;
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
  newBuild: { seconds: number; level: number } | null;
  search: SearchTiming | null;
  /** The last runs, newest first. */
  history: readonly SearchTiming[];
  heat: HeatTiming | null;
  /** Node values of the background job. */
  prior: PriorTiming | null;
  applySeconds: number | null;
  /** The check which skills can be a main skill. */
  usable: { seconds: number; count: number; total: number; fromCache: boolean } | null;
}

export const HISTORY_LENGTH = 5;

export const timings = signal<Timings>({
  importSeconds: null,
  newBuild: null,
  search: null,
  history: [],
  heat: null,
  prior: null,
  applySeconds: null,
  usable: null,
});

const set = (part: Partial<Timings>): void => {
  timings.value = { ...timings.peek(), ...part };
};

const since = (t0: number): number => (performance.now() - t0) / 1000;

export const recordImport = (t0: number): void => set({ importSeconds: since(t0) });
export const recordNewBuild = (t0: number, level: number): void =>
  set({ newBuild: { seconds: since(t0), level } });
/** An answer that comes back at once was kept from an earlier run. */
const CACHE_ANSWER_SECONDS = 0.3;
export const recordUsable = (seconds: number, count: number, total: number): void =>
  set({ usable: { seconds, count, total, fromCache: seconds < CACHE_ANSWER_SECONDS } });
export const recordPrior = (prior: PriorTiming | null): void => set({ prior });
export const recordHeat = (heat: HeatTiming): void => set({ heat });
export function recordSearch(run: SearchTiming): void {
  set({ search: run, history: [run, ...timings.value.history].slice(0, HISTORY_LENGTH) });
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
  engine: { seconds: number; fromCache: boolean; workers: number } | null;
}

const NONE = "-";
const sec = (s: number): string => `${s.toFixed(2)} s`;
const orNone = (n: number | null, f: (n: number) => string): string => (n === null ? NONE : f(n));
const percent = (p: number | null): string =>
  p === null ? NONE : `${p >= 0 ? "+" : "-"}${Math.abs(p).toFixed(1)} %`;

function runLine(r: SearchTiming): string {
  const rate = r.seconds > 0 ? `${Math.round(r.evaluations / r.seconds)}/s` : NONE;
  const values = r.prior
    ? `, values ${r.prior.fresh} fresh ${r.prior.stale} stale ${r.prior.missing} missing`
    : "";
  return `goal ${r.goal}, ${sec(r.seconds)}, ${r.evaluations} evaluations (${rate}), ${r.stopReason}, gain ${percent(r.gain)}${values}`;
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
    `usable skills: ${t.usable ? `${sec(t.usable.seconds)}, ${t.usable.count} of ${t.usable.total}, ${t.usable.fromCache ? "from cache" : "calculated"}` : NONE}`,
    `import: ${orNone(t.importSeconds, sec)}`,
    `new build: ${t.newBuild ? `${sec(t.newBuild.seconds)}, level ${t.newBuild.level}` : NONE}`,
    `search: ${
      t.search
        ? `${runLine(t.search)}, move ${t.search.move}, free ${t.search.free}, helpers ${t.search.helpers}`
        : NONE
    }`,
    `verify: ${verifyLine(t.search?.verify ?? null)}`,
  ];
  if (t.history.length === 0) lines.push(`search history: ${NONE}`);
  else for (const [k, r] of t.history.entries()) lines.push(`search history ${k + 1}: ${runLine(r)}`);
  lines.push(
    `node values: ${t.prior ? `${t.prior.done} of ${t.prior.total}, ${t.prior.seconds.toFixed(0)} s in the background` : NONE}`,
    `node value: ${
      t.heat
        ? `${t.heat.value}, ${t.heat.nodes} nodes, ${t.heat.groups} groups, ${sec(t.heat.seconds)}, ${t.heat.finished ? "finished" : "cancelled"}`
        : NONE
    }`,
    `apply: ${orNone(t.applySeconds, sec)}`,
  );
  return lines.join("\n");
}

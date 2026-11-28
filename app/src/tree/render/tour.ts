/** Camera tour benchmark: frame times as seen by requestAnimationFrame plus script time per frame. */
export interface TourResult {
  readonly avgFps: number;
  /** 1000 / mean of the slowest 1 % of frames. */
  readonly low1Fps: number;
  readonly worstMs: number;
  readonly frames: number;
  readonly durationMs: number;
  /** CPU time spent in JavaScript per frame (camera, culling, render submission). */
  readonly scriptMsAvg: number;
  readonly scriptMsMax: number;
}

export function percentileLow(frameMs: readonly number[]): number {
  if (frameMs.length === 0) return 0;
  const sorted = [...frameMs].sort((a, b) => b - a);
  const n = Math.max(1, Math.ceil(sorted.length * 0.01));
  let sum = 0;
  for (let i = 0; i < n; i++) sum += sorted[i] as number;
  return 1000 / (sum / n);
}

export function summarise(frameMs: readonly number[], scriptMs: readonly number[]): TourResult {
  const total = frameMs.reduce((a, b) => a + b, 0);
  const script = scriptMs.reduce((a, b) => a + b, 0);
  return {
    avgFps: total > 0 ? (frameMs.length * 1000) / total : 0,
    low1Fps: percentileLow(frameMs),
    worstMs: frameMs.length ? Math.max(...frameMs) : 0,
    frames: frameMs.length,
    durationMs: total,
    scriptMsAvg: scriptMs.length ? script / scriptMs.length : 0,
    scriptMsMax: scriptMs.length ? Math.max(...scriptMs) : 0,
  };
}

/** Calls `step(t)` with t from 0 to 1 once per animation frame for `durationMs`. */
export function runTour(durationMs: number, step: (t: number) => void): Promise<TourResult> {
  return new Promise((resolve) => {
    const frameMs: number[] = [];
    const scriptMs: number[] = [];
    const start = performance.now();
    let last = start;
    const frame = (now: number) => {
      if (now > last) frameMs.push(now - last);
      last = now;
      const t = (now - start) / durationMs;
      const s0 = performance.now();
      step(Math.min(1, t));
      scriptMs.push(performance.now() - s0);
      if (t >= 1) resolve(summarise(frameMs, scriptMs));
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

export function formatTour(r: TourResult, info: readonly string[]): string {
  return [
    ...info,
    `avg fps: ${r.avgFps.toFixed(1)}`,
    `1% low fps: ${r.low1Fps.toFixed(1)} (1000 / mean of slowest 1% frames)`,
    `worst frame: ${r.worstMs.toFixed(1)} ms`,
    `script per frame: ${r.scriptMsAvg.toFixed(2)} ms avg, ${r.scriptMsMax.toFixed(2)} ms max`,
    `frames: ${r.frames} in ${(r.durationMs / 1000).toFixed(2)} s`,
  ].join("\n");
}

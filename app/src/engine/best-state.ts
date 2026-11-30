import { signal } from "@preact/signals";

/** True while a best-build run holds the engine; Optimise, the guide and a ranking of an assistant wait for it. */
export const bestRunning = signal(false);

/** True while the run itself calls Optimise or the ranking, which must not be refused for the run's own sake. */
export const bestDriving: { value: boolean } = { value: false };

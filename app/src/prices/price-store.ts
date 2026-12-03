import { type ReadonlySignal, signal } from "@preact/signals";
import { type PricesFile, readPrices } from "./prices";

/** The price file on the project's own GitHub Pages; a workflow writes it (plan docs/plan/M6-preise.md). */
export const PRICES_URL = "https://tony-stark-eth.github.io/poe2-ai-build-planner/prices/uniques.json";

/** The time the app waits for the file. */
export const PRICES_TIMEOUT_MS = 8_000;

export type PricesState = "loading" | "none" | PricesFile;

/** The real fetch: `no-cache`, eight seconds at most, null on any error or an answer other than 200. */
export async function fetchPrices(): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PRICES_TIMEOUT_MS);
  try {
    const response = await fetch(PRICES_URL, { cache: "no-cache", signal: controller.signal });
    if (response.status !== 200) return null;
    return (await response.json()) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface PriceStore {
  state: ReadonlySignal<PricesState>;
  /** Asks for the file unless it is there or on its way. One request per app start; a failed one is asked again by the next call. Nothing is kept on the device. */
  ensure(): Promise<void>;
}

export function createPriceStore(fetchFile: () => Promise<unknown | null> = fetchPrices): PriceStore {
  const state = signal<PricesState>("loading");
  let inFlight: Promise<void> | null = null;
  let failed = false;
  let asked = false;
  return {
    state,
    ensure() {
      if (inFlight) return inFlight;
      if (asked && !failed) return Promise.resolve();
      asked = true;
      failed = false;
      state.value = "loading";
      inFlight = (async () => {
        let file: PricesFile | null = null;
        try {
          file = readPrices(await fetchFile());
        } catch {
          file = null;
        }
        failed = file === null;
        state.value = file ?? "none";
        inFlight = null;
      })();
      return inFlight;
    },
  };
}

const store = createPriceStore();

/** `loading`, `none`, or the file. */
export const uniquePrices: ReadonlySignal<PricesState> = store.state;
export const ensurePrices = (): Promise<void> => store.ensure();

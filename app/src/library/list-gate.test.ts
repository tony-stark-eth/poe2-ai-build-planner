import { describe, expect, it } from "vitest";
import { listSettled, trackListChange } from "./list-gate";

const later = () => {
  let release: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
};

describe("the list gate", () => {
  it("is settled at once when no change of the list runs", async () => {
    await expect(listSettled()).resolves.toBeUndefined();
  });

  it("waits for a running change and passes its result through", async () => {
    const job = later();
    const tracked = trackListChange(job.promise.then(() => 7));
    let settled = false;
    const waiting = listSettled().then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    job.release();
    expect(await tracked).toBe(7);
    await waiting;
    expect(settled).toBe(true);
  });

  it("does not reject when the change fails", async () => {
    const tracked = trackListChange(Promise.reject(new Error("boom")));
    const failed = expect(tracked).rejects.toThrow("boom");
    await expect(listSettled()).resolves.toBeUndefined();
    await failed;
  });

  it("also waits for a change that starts while it waits", async () => {
    const first = later();
    const second = later();
    trackListChange(first.promise);
    let settled = false;
    const waiting = listSettled().then(() => {
      settled = true;
    });
    trackListChange(second.promise);
    first.release();
    await first.promise;
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);
    second.release();
    await waiting;
    expect(settled).toBe(true);
  });
});

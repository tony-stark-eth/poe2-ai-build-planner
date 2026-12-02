import { describe, expect, it } from "vitest";
import { EngineClient, EngineError, type WorkerLike } from "./client";
import type { Reply, Request, WorkerMessage } from "./protocol";

function fakeWorker() {
  const sent: Request[] = [];
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (m) => sent.push(m),
    terminate: () => {},
  };
  const reply = (r: Reply) => worker.onmessage?.({ data: r } as MessageEvent<Reply>);
  return { worker, sent, reply };
}

describe("EngineClient", () => {
  it("numbers the requests and matches replies by id, in any order", async () => {
    const { worker, sent, reply } = fakeWorker();
    const client = new EngineClient(worker);
    const first = client.exportBuild();
    const second = client.exportBuild();
    expect(sent.map((m) => m.id)).toEqual([1, 2]);
    expect(sent[1]).toMatchObject({ type: "exportBuild" });
    const result = (n: number) => ({ xml: `<${n}/>`, calcMs: 1, memoryBytes: 2, luaKb: 3 });
    reply({ id: 2, ok: true, type: "exportBuild", result: result(2) });
    reply({ id: 1, ok: true, type: "exportBuild", result: result(1) });
    expect((await second).xml).toBe("<2/>");
    expect((await first).xml).toBe("<1/>");
  });

  it("turns an error reply into a rejection", async () => {
    const { worker, reply } = fakeWorker();
    const client = new EngineClient(worker);
    const p = client.init([]);
    reply({ id: 1, ok: false, type: "init", error: "boom" });
    await expect(p).rejects.toThrow(new EngineError("boom"));
  });

  it("rejects everything that is waiting when the worker dies", async () => {
    const { worker } = fakeWorker();
    const client = new EngineClient(worker);
    const p = client.loadBuild("<a/>");
    worker.onerror?.({ message: "out of memory" } as ErrorEvent);
    await expect(p).rejects.toThrow(/out of memory/);
  });

  it("ignores a reply nobody waits for", () => {
    const { worker, reply } = fakeWorker();
    new EngineClient(worker);
    expect(() => reply({ id: 99, ok: false, type: "init", error: "x" })).not.toThrow();
  });

  it("sends setSupports with the Support Gems the trigger skill never gets only when there are some", () => {
    const { worker, sent } = fakeWorker();
    const client = new EngineClient(worker);
    void client.setSupports(["a"]);
    void client.setSupports(["a"], false, []);
    void client.setSupports(["a"], true, ["Minion Pact I", "Minion Pact II"]);
    expect(sent.map(({ id: _id, ...m }) => m)).toEqual([
      { type: "setSupports", exclude: ["a"] },
      { type: "setSupports", exclude: ["a"] },
      {
        type: "setSupports",
        exclude: ["a"],
        onlyIfBetter: true,
        supportsExcluded: ["Minion Pact I", "Minion Pact II"],
      },
    ]);
  });

  it("sends evaluate, evaluateMany and nodePower with their bodies", async () => {
    const { worker, sent, reply } = fakeWorker();
    const client = new EngineClient(worker);
    const measure = { calcMs: 1, memoryBytes: 2, luaKb: 3 };
    const one = client.evaluate({ add: [1, 2], remove: [3] });
    const many = client.evaluateMany([{ add: [4], remove: [] }]);
    const power = client.nodePower("TotalDPS");
    const powerOf = client.nodePower("Life", [5, 6]);
    expect(sent.map(({ id: _id, ...m }) => m)).toEqual([
      { type: "evaluate", add: [1, 2], remove: [3] },
      { type: "evaluateMany", candidates: [{ add: [4], remove: [] }] },
      { type: "nodePower", stat: "TotalDPS" },
      { type: "nodePower", stat: "Life", nodeIds: [5, 6] },
    ]);
    reply({ id: 1, ok: true, type: "evaluate", result: { ...measure, stats: {} as never } });
    reply({ id: 2, ok: true, type: "evaluateMany", result: { ...measure, results: [null], errors: [] } });
    reply({
      id: 3,
      ok: true,
      type: "nodePower",
      result: { ...measure, base: {} as never, power: { "7": 1 }, attributes: null },
    });
    reply({ id: 4, ok: false, type: "nodePower", error: "unknown stat: Life2" });
    expect((await one).calcMs).toBe(1);
    expect((await many).results).toEqual([null]);
    expect((await power).power).toEqual({ "7": 1 });
    await expect(powerOf).rejects.toThrow("unknown stat");
  });

  it("tells its watchers about a sign of life and about every reply, and drops a watcher that stopped", () => {
    const { worker, reply } = fakeWorker();
    const client = new EngineClient(worker);
    let signs = 0;
    const stop = client.watch(() => signs++);
    worker.onmessage?.({ data: { type: "alive" } } as MessageEvent<WorkerMessage>);
    expect(signs).toBe(1);
    client.exportBuild();
    reply({ id: 1, ok: true, type: "exportBuild", result: { xml: "", calcMs: 1, memoryBytes: 2, luaKb: 3 } });
    expect(signs).toBe(2);
    stop();
    worker.onmessage?.({ data: { type: "alive" } } as MessageEvent<WorkerMessage>);
    expect(signs).toBe(2);
  });

  it("tells progress watchers only about an alive message that carries progress", () => {
    const { worker } = fakeWorker();
    const client = new EngineClient(worker);
    let progress = 0;
    let signs = 0;
    client.watch(() => signs++);
    const stop = client.watchProgress(() => progress++);
    worker.onmessage?.({ data: { type: "alive" } } as MessageEvent<WorkerMessage>);
    expect(progress).toBe(0);
    worker.onmessage?.({ data: { type: "alive", progress: true } } as MessageEvent<WorkerMessage>);
    expect([progress, signs]).toEqual([1, 2]);
    stop();
    worker.onmessage?.({ data: { type: "alive", progress: true } } as MessageEvent<WorkerMessage>);
    expect(progress).toBe(1);
  });

  it("hands a step report to its listeners, counts it as a sign of life, and stops after the listener is removed", () => {
    const { worker } = fakeWorker();
    const client = new EngineClient(worker);
    const steps: unknown[] = [];
    let signs = 0;
    client.watch(() => signs++);
    const stop = client.watchSteps((s) => steps.push(s));
    const post = (done: number) =>
      worker.onmessage?.({
        data: { type: "step", key: "gear", done, total: 9 },
      } as MessageEvent<WorkerMessage>);
    post(2);
    expect(steps).toEqual([{ key: "gear", done: 2, total: 9 }]);
    expect(signs).toBe(1);
    stop();
    post(3);
    expect(steps).toHaveLength(1);
  });
});

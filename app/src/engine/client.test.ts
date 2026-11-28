import { describe, expect, it } from "vitest";
import { EngineClient, EngineError, type WorkerLike } from "./client";
import type { Reply, Request } from "./protocol";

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
    const first = client.loadBuild("<a/>");
    const second = client.loadBuild("<b/>");
    expect(sent.map((m) => m.id)).toEqual([1, 2]);
    expect(sent[1]).toMatchObject({ type: "loadBuild", xml: "<b/>" });
    const result = (n: number) => ({ numbers: { Life: n }, calcMs: 1, memoryBytes: 2, luaKb: 3 });
    reply({ id: 2, ok: true, type: "loadBuild", result: result(2) });
    reply({ id: 1, ok: true, type: "loadBuild", result: result(1) });
    expect((await second).numbers.Life).toBe(2);
    expect((await first).numbers.Life).toBe(1);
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
});

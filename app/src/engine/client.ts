import type {
  CheckpointRequest,
  CreateBuildRequest,
  GearTier,
  NodeChange,
  PowerStat,
  Request,
  RequestMap,
  RequestType,
  ResultMap,
  StepKey,
  TreeSpec,
  UniqueSlot,
  UniqueWear,
  WearSlot,
  WorkerMessage,
} from "./protocol";

/** One step report of a running command: `done` of `total` parts of the step `key`. */
export interface StepInfo {
  key: StepKey;
  done: number;
  total: number;
}

/** The part of Worker that the client uses; tests pass a fake. */
export interface WorkerLike {
  postMessage(message: Request): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<WorkerMessage>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export class EngineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EngineError";
  }
}

/** The worker itself failed (crashed, ran out of memory) or was stopped; it can no longer be used. */
export class EngineWorkerError extends EngineError {
  constructor(message: string) {
    super(message);
    this.name = "EngineWorkerError";
  }
}

/** One engine worker, seen from the main thread: typed requests, answered by id. */
export class EngineClient {
  private nextId = 1;
  /** The answer to `init`: how the start-up went. */
  startInfo?: ResultMap["init"];
  /** The measure of the first loadBuild after the start (it is the slow one: PoB2 loads its data on first use). */
  firstLoad?: Omit<ResultMap["loadBuild"], "build">;
  private readonly signListeners = new Set<() => void>();
  private readonly progressListeners = new Set<() => void>();
  private readonly stepListeners = new Set<(step: StepInfo) => void>();
  private readonly pending = new Map<number, { resolve: (r: never) => void; reject: (e: Error) => void }>();

  constructor(private readonly worker: WorkerLike) {
    worker.onmessage = (event) => this.onReply(event.data);
    worker.onerror = (event) =>
      this.failAll(new EngineWorkerError(`The engine worker failed: ${event.message}`));
  }

  /** Calls `listener` at every sign of life of the worker (an `alive` message or any reply); returns a function that stops it. */
  watch(listener: () => void): () => void {
    this.signListeners.add(listener);
    return () => this.signListeners.delete(listener);
  }

  /** Calls `listener` whenever the worker says it moved on in what it loads (an `alive` message with `progress`); returns a function that stops it. */
  watchProgress(listener: () => void): () => void {
    this.progressListeners.add(listener);
    return () => this.progressListeners.delete(listener);
  }

  /** Calls `listener` at every step report of a running command; returns a function that stops it. */
  watchSteps(listener: (step: StepInfo) => void): () => void {
    this.stepListeners.add(listener);
    return () => this.stepListeners.delete(listener);
  }

  /** A client on a new bundled module worker. */
  static spawn(): EngineClient {
    return new EngineClient(
      new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }) as WorkerLike,
    );
  }

  request<K extends RequestType>(type: K, body: RequestMap[K]): Promise<ResultMap[K]> {
    const id = this.nextId++;
    return new Promise<ResultMap[K]>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (r: never) => void, reject });
      this.worker.postMessage({ id, type, ...body } as Request);
    });
  }

  init(files: Array<[string, Uint8Array]>) {
    return this.request("init", { files });
  }

  loadBuild(xml: string) {
    return this.request("loadBuild", { xml });
  }

  listSkills() {
    return this.request("listSkills", {});
  }

  usableSkills(ids?: string[]) {
    return this.request("usableSkills", ids ? { ids } : {});
  }

  listUniques(slots?: UniqueSlot[]) {
    return this.request("listUniques", slots ? { slots } : {});
  }

  rankUniques(request: { slots?: UniqueSlot[]; offset?: number; limit?: number } = {}) {
    return this.request("rankUniques", request);
  }

  measureWorn(request: { candidates: UniqueWear[]; tier?: GearTier }) {
    return this.request("measureWorn", request);
  }

  checkItem(request: { text: string; slot?: WearSlot }) {
    return this.request("checkItem", request);
  }

  rules() {
    return this.request("rules", {});
  }

  treeNodeIds(version?: string) {
    return this.request("treeNodeIds", version ? { version } : {});
  }

  classVariants(version?: string) {
    return this.request("classVariants", version ? { version } : {});
  }

  convertBuildXml(xml: string, to?: string) {
    return this.request("convertBuildXml", { xml, ...(to && { to }) });
  }

  skillRules(skill: string) {
    return this.request("skillRules", { skill });
  }

  createBuild(request: CreateBuildRequest) {
    return this.request("createBuild", request);
  }

  setGearTier(tier: GearTier) {
    return this.request("setGearTier", { tier });
  }

  checkpoint(request: CheckpointRequest) {
    return this.request("checkpoint", request);
  }

  setSupports(exclude: string[], onlyIfBetter?: boolean, supportsExcluded?: string[]) {
    return this.request("setSupports", {
      exclude,
      ...(onlyIfBetter && { onlyIfBetter }),
      ...(supportsExcluded?.length && { supportsExcluded }),
    });
  }

  setCompanions(exclude: string[]) {
    return this.request("setCompanions", { exclude });
  }

  setTree(tree: TreeSpec) {
    return this.request("setTree", { tree });
  }

  setMainSkill(index: number) {
    return this.request("setMainSkill", { index });
  }

  exportBuild() {
    return this.request("exportBuild", {});
  }

  evaluate(change: NodeChange) {
    return this.request("evaluate", {
      add: change.add,
      remove: change.remove,
      ...(change.attributes && { attributes: change.attributes }),
    });
  }

  evaluateMany(candidates: NodeChange[]) {
    return this.request("evaluateMany", { candidates });
  }

  uncounted() {
    return this.request("uncounted", {});
  }

  exportGameFile(name?: string) {
    return this.request("exportGameFile", name === undefined ? {} : { name });
  }

  powerGroups() {
    return this.request("powerGroups", {});
  }

  nodePower(stat: PowerStat, nodeIds?: number[], attributes?: boolean) {
    return this.request("nodePower", {
      stat,
      ...(nodeIds && { nodeIds }),
      ...(attributes === false && { attributes }),
    });
  }

  terminate(): void {
    this.worker.terminate();
    this.failAll(new EngineWorkerError("The engine was stopped"));
  }

  private onReply(reply: WorkerMessage): void {
    for (const listener of [...this.signListeners]) listener();
    if (reply.type === "alive") {
      if (reply.progress) for (const listener of [...this.progressListeners]) listener();
      return;
    }
    if (reply.type === "step") {
      const { key, done, total } = reply;
      for (const listener of [...this.stepListeners]) listener({ key, done, total });
      return;
    }
    const entry = this.pending.get(reply.id);
    if (!entry) return;
    this.pending.delete(reply.id);
    if (reply.ok && reply.type === "init") this.startInfo = reply.result;
    if (reply.ok && reply.type === "loadBuild" && !this.firstLoad) {
      const { build: _build, ...measure } = reply.result;
      this.firstLoad = measure;
    }
    if (reply.ok) entry.resolve(reply.result as never);
    else entry.reject(new EngineError(reply.error));
  }

  private failAll(error: Error): void {
    for (const entry of this.pending.values()) entry.reject(error);
    this.pending.clear();
  }
}

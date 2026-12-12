import { effect, signal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { type Atlas, loadAtlas } from "../data/atlas";
import { heat, optimise } from "../engine/app-session";
import { deallocationPreview, points as pointsOf } from "../tree/build";
import { UNREACHED } from "../tree/path";
import { FOCUS_SCALE } from "../tree/render/camera";
import { attachInput } from "../tree/render/input";
import { TreeScene } from "../tree/render/scene";
import { DIM } from "../tree/render/states";
import { formatTour } from "../tree/render/tour";
import { FloatActions } from "./FloatActions";
import "./guide-step-control";
import { freeArea } from "./free-area";
import { stepView } from "./guide-step-view";
import { HeatControl } from "./HeatControl";
import { SelectionBar, TargetBar, Tooltip } from "./NodeDetails";
import { KeptOrderCard, OptimisePanel } from "./OptimisePanel";
import { isPhone } from "./phone";
import { pins } from "./pins";
import { StepStrip } from "./StepStrip";
import {
  build,
  classJump,
  detachedIndices,
  focusInfo,
  graph,
  hovered,
  jump,
  looks,
  pending,
  pointer,
  points,
  reach,
  selected,
  source,
  status,
  textGraph,
  toggleNode,
} from "./state";

/** The running scene, for the debug panel and the test hook. */
export const sceneSignal = signal<TreeScene | null>(null);
export type CanvasState = "starting" | "ready" | "unavailable";

/** Debug hook for end-to-end tests: camera, node positions, build summary. */
export interface PlannerHook {
  camera(): { x: number; y: number; scale: number };
  /** Page coordinates (CSS pixels) of a node by skill id, null when unknown. */
  nodeScreen(id: number): { x: number; y: number } | null;
  focus(id: number, scale?: number): void;
  build(): {
    className: string;
    ascendancy: string | null;
    level: number;
    allocated: number[];
    passive: { used: number; max: number };
    ascendancyPoints: { used: number; max: number };
    /** Skill ids of nodes held without a connection (jewel effects). */
    detached: number[];
  } | null;
  idOf(name: string): number | null;
  atlas(): string;
  visibleChunks(): { frames: number; icons: number; total: number };
  fitAll(): void;
  /** Skill id of the main-tree notable that is cheapest to reach from the current build. */
  cheapestNotable(): number | null;
  tour(ms: number): Promise<string>;
  /** Width in CSS pixels of the frame of the node with this skill id. */
  frameWidth(id: number): number;
  /** Look of a node by skill id (NodeLook), -1 when unknown. */
  lookOf(id: number): number;
  /** Names drawn near the nodes right now. */
  labels(): string[];
  /** Skill ids of allocated main-tree nodes that can be removed on their own (nothing else hangs off them). */
  removableLeaves(): number[];
  /** Number of nodes drawn dimmed by the search. */
  dimmedNodes(): number;
  /** Number of heat glows drawn. */
  heatSprites(): number;
  /** Look of the heat glow of the node with this skill id (diameter in CSS pixels), null when it has none. */
  heatOf(id: number): { alpha: number; tint: number; diameter: number } | null;
}

declare global {
  interface Window {
    __planner?: PlannerHook;
  }
}

function installHook(scene: TreeScene): void {
  const g = scene.graph;
  window.__planner = {
    camera: () => ({ ...scene.camera }),
    nodeScreen(id) {
      const i = g.indexById.get(id);
      const p = i === undefined ? null : scene.nodeScreen(i);
      if (!p) return null;
      const r = scene.canvas.getBoundingClientRect();
      return { x: p.x + r.left, y: p.y + r.top };
    },
    focus(id, scale = FOCUS_SCALE) {
      const i = g.indexById.get(id);
      scene.setFreeArea(...freeAreaOf(scene));
      if (i !== undefined) scene.focus(i, scale);
      scene.draw();
    },
    build() {
      const b = build.value;
      if (!b) return null;
      const p = points.peek() ?? pointsOf(g, b);
      return {
        className: g.classes[b.classIndex]?.name ?? "",
        ascendancy: g.ascendancies[b.ascendancyIndex]?.name ?? null,
        level: b.level,
        allocated: [...b.allocated].map((i) => g.nodes[i]?.id ?? -1).sort((x, y) => x - y),
        passive: p.passive,
        ascendancyPoints: p.ascendancy,
        detached: [...detachedIndices.peek()].map((i) => g.nodes[i]?.id ?? -1).sort((x, y) => x - y),
      };
    },
    idOf(name) {
      return g.nodes.find((n) => n.name === name)?.id ?? null;
    },
    atlas: () => scene.info.atlas,
    visibleChunks: () => scene.visibleChunks(),
    fitAll() {
      scene.fitAll();
      scene.draw();
    },
    cheapestNotable() {
      const r = reach.peek();
      if (!r) return null;
      let best = -1;
      g.nodes.forEach((n, i) => {
        const c = r.cost[i] ?? UNREACHED;
        if (n.kind !== "notable" || n.ascendancy >= 0 || c === UNREACHED || c === 0) return;
        if (best < 0 || c < (r.cost[best] as number)) best = i;
      });
      return g.nodes[best]?.id ?? null;
    },
    lookOf(id) {
      const i = g.indexById.get(id);
      return i === undefined ? -1 : (looks.peek()?.nodes[i] ?? 0) & 7;
    },
    labels: () => scene.visibleLabels(),
    removableLeaves() {
      const b = build.peek();
      if (!b) return [];
      return [...b.allocated]
        .filter((i) => g.nodes[i]?.ascendancy === -1 && deallocationPreview(g, b, i).size === 1)
        .map((i) => g.nodes[i]?.id ?? -1)
        .sort((x, y) => x - y);
    },
    frameWidth(id) {
      const i = g.indexById.get(id);
      return i === undefined ? 0 : scene.frameScreenWidth(i);
    },
    dimmedNodes() {
      const nodes = looks.peek()?.nodes;
      let n = 0;
      if (nodes) for (const v of nodes) if ((v & DIM) !== 0) n++;
      return n;
    },
    heatSprites: () => scene.heatSprites(),
    heatOf(id) {
      const i = g.indexById.get(id);
      return i === undefined ? null : scene.heatOf(i);
    },
    async tour(ms) {
      const result = await scene.tour(ms);
      return formatTour(result, [`renderer: ${scene.info.renderer}`, `gpu: ${scene.info.gpu}`]);
    },
  };
}

async function tryAtlas(name: string): Promise<Atlas | null> {
  try {
    return await loadAtlas(name, { source: source.peek() });
  } catch {
    return null;
  }
}

const freeAreaOf = (scene: { canvas: HTMLCanvasElement }): [number, number] => {
  const f = freeArea(scene.canvas);
  return [f.top, f.bottom];
};

export function TreeView() {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<CanvasState>("starting");
  const [size, setSize] = useState({ width: 0, height: 0 });
  const g = graph.value;

  useEffect(() => {
    const el = host.current;
    if (!el || !g) return;
    const s = status.peek();
    const hiddenIds = s.kind === "ready" ? s.hiddenIds : new Set<number>();
    let scene: TreeScene | null = null;
    let cancelled = false;
    const cleanups: (() => void)[] = [];
    TreeScene.create(el, g, hiddenIds)
      .then((created) => {
        if (cancelled) {
          created.destroy();
          return;
        }
        scene = created;
        sceneSignal.value = created;
        created.onCameraChange = () =>
          setSize({ width: created.viewport.width, height: created.viewport.height });
        cleanups.push(
          attachInput(created, {
            hover(node, x, y) {
              pointer.value = { x, y };
              hovered.value = node;
            },
            select(node) {
              hovered.value = -1;
              selected.value = node;
            },
            tap(node, kind, _x, _y, shift) {
              if (kind === "touch" || shift || stepView.peek()) {
                hovered.value = -1;
                selected.value = node;
              } else {
                selected.value = -1;
                if (node >= 0) toggleNode(node);
              }
            },
            moved() {},
          }),
        );
        cleanups.push(
          effect(() => {
            const l = looks.value;
            if (l) created.setLooks(l);
          }),
        );
        cleanups.push(
          effect(() => {
            const names = textGraph.value;
            if (names) created.setNames(names);
          }),
        );
        cleanups.push(effect(() => created.setMarks(hovered.value, selected.value)));
        cleanups.push(effect(() => created.setTargets(pending.value)));
        cleanups.push(
          effect(() => {
            const ids = (set: ReadonlySet<number>) => [...set].flatMap((id) => g.indexById.get(id) ?? []);
            created.setPins(ids(pins.value.kept), ids(pins.value.avoided));
          }),
        );
        cleanups.push(
          effect(() => {
            const h = heat.heat.value;
            created.setHeat(h ? h.values : null, h ? h.max : 0);
          }),
        );
        // A new proposal or a selected step: show all the nodes it changes, clear of the panel.
        cleanups.push(
          effect(() => {
            const p = optimise.proposal.value;
            const step = optimise.selectedNodes.value;
            if (!p || p.empty) return;
            const narrow = window.matchMedia("(max-width: 640px)").matches;
            const inset = narrow
              ? { left: 0, top: 64, bottom: Math.round(created.viewport.height * 0.55) }
              : { left: 380, top: 0, bottom: 0 };
            created.fitNodes(step ?? [...p.added, ...p.removed], inset);
          }),
        );
        // A branch of the proposal was tapped: show it.
        let lastFocus = optimise.branchFocus.peek()?.seq ?? 0;
        cleanups.push(
          effect(() => {
            const f = optimise.branchFocus.value;
            if (!f || f.seq === lastFocus) return;
            lastFocus = f.seq;
            const narrow = window.matchMedia("(max-width: 640px)").matches;
            created.fitNodes(
              f.nodes,
              narrow
                ? { left: 0, top: 64, bottom: Math.round(created.viewport.height * 0.55) }
                : { left: 380, top: 0, bottom: 0 },
            );
          }),
        );
        // The step view of the leveling guide: frame the step's nodes, clear of the strip.
        cleanups.push(
          effect(() => {
            const v = stepView.value;
            if (!v) return;
            const at = v.now.flatMap((id) => g.indexById.get(id) ?? []);
            if (at.length === 0) return;
            // the page lays itself out again when the dialog closes: fit afterwards, clear of the strip above the tree and of
            // the floating buttons below it, both measured (the camera counts `top` as an offset only, so `bottom` carries it too)
            let frame = requestAnimationFrame(() => {
              frame = requestAnimationFrame(() => {
                const host = created.canvas.getBoundingClientRect();
                const strip = document.querySelector(".step-strip")?.getBoundingClientRect();
                const floating = document.querySelector(".float-actions")?.getBoundingClientRect();
                const top = strip ? Math.max(0, strip.bottom - host.top) + 8 : 8;
                const below = floating ? Math.max(0, host.bottom - floating.top) + 8 : 24;
                created.fitNodes(at, { left: 0, top, bottom: top + below });
              });
            });
            return () => cancelAnimationFrame(frame);
          }),
        );
        let lastJump = classJump.peek();
        cleanups.push(
          effect(() => {
            const jump = classJump.value;
            if (jump === lastJump) return;
            lastJump = jump;
            const b = build.peek();
            const i = b ? (g.classes[b.classIndex]?.startNode ?? -1) : -1;
            created.setFreeArea(...freeAreaOf(created));
            if (i >= 0) created.focus(i, FOCUS_SCALE / 2);
          }),
        );
        let lastSeq = jump.peek().seq;
        cleanups.push(
          effect(() => {
            const j = jump.value;
            if (j.seq === lastSeq) return;
            lastSeq = j.seq;
            created.setFreeArea(...freeAreaOf(created));
            created.focus(j.node);
          }),
        );
        installHook(created);
        setSize({ width: created.viewport.width, height: created.viewport.height });
        setState("ready");
        void Promise.all([tryAtlas("frame"), tryAtlas("skills")]).then(([frame, skills]) => {
          if (!cancelled) void created.setAtlases(frame, skills);
        });
      })
      .catch(() => setState("unavailable"));
    return () => {
      cancelled = true;
      for (const c of cleanups) c();
      scene?.destroy();
      sceneSignal.value = null;
      delete window.__planner;
    };
  }, [g]);

  const info = focusInfo.value;
  const touchSelection = selected.value >= 0;
  const phone = isPhone.value;
  const panelOpen = optimise.phase.value !== "closed";
  return (
    <div class="tree-area">
      <div ref={host} class="canvas-host" data-testid="canvas-host" data-state={state} />
      {state === "unavailable" && (
        <p class="canvas-message" role="alert">
          The tree cannot be drawn: WebGL is not available.
        </p>
      )}
      <HeatControl />
      {info && !touchSelection && hovered.value >= 0 && (
        <Tooltip info={info} width={size.width} height={size.height} />
      )}
      {phone
        ? !panelOpen && (
            <div class="tree-bottom">
              <FloatActions />
              {info && touchSelection && <SelectionBar info={info} />}
            </div>
          )
        : info && touchSelection && !panelOpen && <SelectionBar info={info} />}
      <StepStrip />
      {panelOpen ? <OptimisePanel /> : stepView.value ? null : <TargetBar />}
      {!panelOpen && <KeptOrderCard />}
    </div>
  );
}

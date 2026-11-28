import { engineReport, initEngineUi } from "./engine/ui";
import { Application, Container, Graphics, Sprite, Texture } from "pixi.js";

// ---------- synthetic data (fixed seed, no game data) ----------
const WORLD = 20000;
const NODE_COUNT = 5200;
const CLUSTERS = 1600;
const EDGE_TARGET = 6100;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface NodeData { x: number; y: number; size: 0 | 1 | 2; cluster: number; }

function generate() {
  const rnd = mulberry32(20261211);
  const nodes: NodeData[] = [];
  const clusterNodes: number[][] = [];
  const edges: [number, number][] = [];
  const edgeSet = new Set<number>();
  const addEdge = (a: number, b: number) => {
    if (a === b) return;
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const key = lo * 65536 + hi;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);
    edges.push([lo, hi]);
  };
  // cluster sizes: sum exactly NODE_COUNT, each 2..5
  const sizes = new Array<number>(CLUSTERS).fill(3);
  let total = CLUSTERS * 3;
  while (total !== NODE_COUNT) {
    const i = Math.floor(rnd() * CLUSTERS);
    if (total < NODE_COUNT && sizes[i] < 5) { sizes[i]++; total++; }
    else if (total > NODE_COUNT && sizes[i] > 2) { sizes[i]--; total--; }
  }
  for (let c = 0; c < CLUSTERS; c++) {
    const cx = 200 + rnd() * (WORLD - 400);
    const cy = 200 + rnd() * (WORLD - 400);
    const radius = 50 + rnd() * 40;
    const phase = rnd() * Math.PI * 2;
    const ids: number[] = [];
    for (let k = 0; k < sizes[c]; k++) {
      const ang = phase + (k / sizes[c]) * Math.PI * 2;
      const r = rnd();
      nodes.push({ x: cx + Math.cos(ang) * radius, y: cy + Math.sin(ang) * radius, size: r < 0.7 ? 0 : r < 0.93 ? 1 : 2, cluster: c });
      ids.push(nodes.length - 1);
    }
    clusterNodes.push(ids);
    for (let k = 0; k < ids.length; k++) addEdge(ids[k], ids[(k + 1) % ids.length]);
  }
  // inter-cluster edges via spatial hash until target reached
  const CELL = 400;
  const grid = new Map<number, number[]>();
  const cellKey = (cx: number, cy: number) => cx * 1000 + cy;
  nodes.forEach((n, i) => {
    const k = cellKey(Math.floor(n.x / CELL), Math.floor(n.y / CELL));
    const l = grid.get(k);
    if (l) l.push(i); else grid.set(k, [i]);
  });
  const order = nodes.map((_, i) => i).sort(() => rnd() - 0.5);
  for (const i of order) {
    if (edges.length >= EDGE_TARGET) break;
    const n = nodes[i];
    const gx = Math.floor(n.x / CELL), gy = Math.floor(n.y / CELL);
    let best = -1, bestD = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const l = grid.get(cellKey(gx + dx, gy + dy));
      if (!l) continue;
      for (const j of l) {
        if (nodes[j].cluster === n.cluster) continue;
        const d = (nodes[j].x - n.x) ** 2 + (nodes[j].y - n.y) ** 2;
        if (d < bestD) { bestD = d; best = j; }
      }
    }
    if (best >= 0) addEdge(i, best);
  }
  return { nodes, edges };
}

// ---------- helpers ----------
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const overlayEl = $<HTMLPreElement>("overlay");
const resultEl = $<HTMLTextAreaElement>("result");
const statusEl = $<HTMLSpanElement>("status");
const tourBtn = $<HTMLButtonElement>("tour");
const copyBtn = $<HTMLButtonElement>("copy");

interface TourResult { avgFps: number; low1Fps: number; worstMs: number; frames: number; durationMs: number; }
let tourResult: TourResult | null = null;
let staticInfo: string[] = [];

function percentileLow(frameMs: number[]): number {
  const sorted = [...frameMs].sort((a, b) => b - a);
  const n = Math.max(1, Math.ceil(sorted.length * 0.01));
  let sum = 0;
  for (let i = 0; i < n; i++) sum += sorted[i];
  return 1000 / (sum / n);
}

function buildReport(liveFps: number): string {
  const lines = [...staticInfo, `live fps: ${liveFps.toFixed(1)}`, engineReport()];
  if (tourResult) {
    lines.push(
      "--- tour result ---",
      `avg fps: ${tourResult.avgFps.toFixed(1)}`,
      `1% low fps: ${tourResult.low1Fps.toFixed(1)} (1000 / mean of slowest 1% frames)`,
      `worst frame: ${tourResult.worstMs.toFixed(1)} ms`,
      `frames: ${tourResult.frames} in ${(tourResult.durationMs / 1000).toFixed(2)} s`,
    );
  } else {
    lines.push("tour: not run yet");
  }
  return lines.join("\n");
}

async function main() {
  const app = new Application();
  await app.init({
    resizeTo: window,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
    antialias: false,
    background: 0x0b0b10,
  });
  $("stage").appendChild(app.canvas);

  // renderer info
  const r = app.renderer as unknown as {
    name: string;
    gl?: WebGLRenderingContext | WebGL2RenderingContext;
    context?: { webGLVersion?: number };
  };
  let rendererType = r.name;
  let unmasked = "n/a";
  if (r.name === "webgl" && r.gl) {
    const v = r.context?.webGLVersion ?? (typeof WebGL2RenderingContext !== "undefined" && r.gl instanceof WebGL2RenderingContext ? 2 : 1);
    rendererType = v >= 2 ? "webgl2" : "webgl";
    const ext = r.gl.getExtension("WEBGL_debug_renderer_info");
    unmasked = ext ? String(r.gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "extension unavailable";
  } else if (r.name === "webgpu") {
    unmasked = "n/a (webgpu)";
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  staticInfo = [
    `renderer: ${rendererType}`,
    `unmasked renderer: ${unmasked}`,
    `devicePixelRatio: ${window.devicePixelRatio}`,
    `canvas: ${app.canvas.width}x${app.canvas.height} px (css ${app.screen.width}x${app.screen.height})`,
    `userAgent: ${nav.userAgent}`,
    `hardwareConcurrency: ${nav.hardwareConcurrency}`,
    `deviceMemory: ${nav.deviceMemory ?? "n/a"}`,
    `WebAssembly: ${typeof WebAssembly === "object" ? "yes" : "no"}`,
    `Web Workers: ${typeof Worker === "function" ? "yes" : "no"}`,
  ];

  // textures shared by all sprites
  const radii = [10, 16, 26];
  const textures: Texture[] = radii.map((rad) => {
    const g = new Graphics();
    g.circle(0, 0, rad).fill(0xffffff).circle(0, 0, rad).stroke({ width: Math.max(2, rad / 5), color: 0x888888 });
    const t = app.renderer.generateTexture({ target: g, resolution: 2, antialias: true });
    g.destroy();
    return t;
  });

  const { nodes, edges } = generate();
  const world = new Container();
  app.stage.addChild(world);

  const lines = new Graphics();
  for (const [a, b] of edges) {
    lines.moveTo(nodes[a].x, nodes[a].y).lineTo(nodes[b].x, nodes[b].y);
  }
  lines.stroke({ width: 3, color: 0x556677, alpha: 0.9 });
  world.addChild(lines);

  const tints = [0x88aacc, 0xccaa66, 0xdd6655];
  const nodeLayer = new Container();
  for (const n of nodes) {
    const s = new Sprite(textures[n.size]);
    s.anchor.set(0.5);
    s.position.set(n.x, n.y);
    s.tint = tints[n.size];
    nodeLayer.addChild(s);
  }
  world.addChild(nodeLayer);

  // ---------- camera ----------
  let scale = 0.08;
  const MIN = 0.02, MAX = 4;
  const setCamera = (cx: number, cy: number, sc: number) => {
    scale = Math.min(MAX, Math.max(MIN, sc));
    world.scale.set(scale);
    world.position.set(app.screen.width / 2 - cx * scale, app.screen.height / 2 - cy * scale);
  };
  setCamera(WORLD / 2, WORLD / 2, scale);

  const zoomAt = (px: number, py: number, factor: number) => {
    const ns = Math.min(MAX, Math.max(MIN, scale * factor));
    const wx = (px - world.x) / scale, wy = (py - world.y) / scale;
    scale = ns;
    world.scale.set(ns);
    world.position.set(px - wx * ns, py - wy * ns);
  };

  const view = app.canvas as HTMLCanvasElement;
  const pointers = new Map<number, { x: number; y: number }>();
  let tourActive = false;
  view.addEventListener("pointerdown", (e) => {
    if (tourActive) return;
    view.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  view.addEventListener("pointermove", (e) => {
    const p = pointers.get(e.pointerId);
    if (!p || tourActive) return;
    if (pointers.size === 1) {
      world.x += e.clientX - p.x;
      world.y += e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
    } else if (pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const oldDist = Math.hypot(a.x - b.x, a.y - b.y);
      const oldMx = (a.x + b.x) / 2, oldMy = (a.y + b.y) / 2;
      p.x = e.clientX; p.y = e.clientY;
      const newDist = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      world.x += mx - oldMx;
      world.y += my - oldMy;
      if (oldDist > 1) zoomAt(mx, my, newDist / oldDist);
    }
  });
  const release = (e: PointerEvent) => { pointers.delete(e.pointerId); };
  view.addEventListener("pointerup", release);
  view.addEventListener("pointercancel", release);
  view.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (tourActive) return;
    zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });

  // ---------- frame timing + tour ----------
  let last = performance.now();
  let liveFps = 0;
  let fpsAcc = 0, fpsFrames = 0;
  let tourStart = 0;
  let tourFrames: number[] = [];
  const TOUR_MS = 10000;

  const tourCamera = (t: number) => {
    const u = t / TOUR_MS;
    const sc = Math.exp(Math.log(0.04) + (Math.log(1.2) - Math.log(0.04)) * (0.5 - 0.5 * Math.cos(u * Math.PI * 4)));
    const cx = WORLD / 2 + Math.sin(u * Math.PI * 6) * WORLD * 0.35;
    const cy = WORLD / 2 + Math.sin(u * Math.PI * 4 + 1) * WORLD * 0.35;
    setCamera(cx, cy, sc);
  };

  app.ticker.add(() => {
    const now = performance.now();
    const dt = now - last;
    last = now;
    fpsAcc += dt; fpsFrames++;
    if (fpsAcc >= 500) { liveFps = (fpsFrames * 1000) / fpsAcc; fpsAcc = 0; fpsFrames = 0; }

    if (tourActive) {
      const t = now - tourStart;
      tourFrames.push(dt);
      if (t >= TOUR_MS) {
        tourActive = false;
        const total = tourFrames.reduce((a, b) => a + b, 0);
        tourResult = {
          avgFps: (tourFrames.length * 1000) / total,
          low1Fps: percentileLow(tourFrames),
          worstMs: Math.max(...tourFrames),
          frames: tourFrames.length,
          durationMs: total,
        };
        tourBtn.disabled = false;
        statusEl.textContent = "tour done";
        resultEl.value = buildReport(liveFps);
      } else {
        tourCamera(t);
        statusEl.textContent = `tour ${(t / 1000).toFixed(1)} / 10 s`;
      }
    }
    const zoomTxt = `zoom: ${scale.toFixed(3)}  nodes: ${nodes.length}  edges: ${edges.length}`;
    overlayEl.textContent = [...staticInfo, `fps: ${liveFps.toFixed(1)}  ${zoomTxt}`].join("\n");
  });

  tourBtn.addEventListener("click", () => {
    if (tourActive) return;
    pointers.clear();
    tourFrames = [];
    tourStart = performance.now();
    last = tourStart;
    tourActive = true;
    tourBtn.disabled = true;
  });

  copyBtn.addEventListener("click", async () => {
    const text = buildReport(liveFps);
    resultEl.value = text;
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      try {
        resultEl.removeAttribute("readonly");
        resultEl.focus();
        resultEl.select();
        ok = document.execCommand("copy");
      } catch { /* ignore */ }
      resultEl.setAttribute("readonly", "");
    }
    statusEl.textContent = ok ? "copied" : "copy failed, select the text manually";
  });

  resultEl.value = buildReport(0);
}

main().catch((e) => {
  overlayEl.textContent = "init failed: " + String(e);
});

// Engine benchmark works independently of the scene; it only refreshes the report text.
initEngineUi(() => { resultEl.value = buildReport(0); });

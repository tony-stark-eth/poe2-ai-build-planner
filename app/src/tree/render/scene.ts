// The CSP of the Tauri shell forbids eval; this build of PixiJS compiles its shaders without it.
import "pixi.js/unsafe-eval";
import {
  autoDetectRenderer,
  BitmapText,
  Buffer,
  BufferUsage,
  Container,
  Geometry,
  Graphics,
  ImageSource,
  Mesh,
  Rectangle,
  type Renderer,
  Shader,
  Sprite,
  Texture,
  UniformGroup,
} from "pixi.js";
import type { Atlas } from "../../data/atlas";
import type { TreeGraph } from "../model";
import {
  type Camera,
  centerOn,
  FOCUS_SCALE,
  fitBounds,
  fitBoundsWithin,
  intersects,
  type Rect,
  sameCamera,
  type Viewport,
  visibleWorld,
  worldToScreen,
} from "./camera";
import { buildEdgeMesh, centerOf, type EdgeMesh, edgePolyline, paintEdge } from "./edges";
import { heatAlpha, heatLook, heatNodes, heatStrength, heatTint, topHeatNodes } from "./heat";
import { createHitGrid, type HitGrid, hitTest } from "./hit-grid";
import { chooseLabels, LABEL_FONT_PX, type LabelCandidate, labelRank, labelWidth } from "./labels";
import { BOOST_MAX_SCALE, detailFor, Emphasis, sizeBoost } from "./lod";
import { frameKey, iconKeys, iconTint, RADIUS, SHAPE_COLORS, type Shape, shapeOf } from "./looks";
import { DIM, EdgeLook, edgeColor, HIT, type Looks, lookOf, NodeLook } from "./states";
import { runTour, type TourResult } from "./tour";

/** Half width of a connection in tree units, and its minimum half width in CSS pixels. */
const EDGE_HALF_WIDTH = 9;
const EDGE_MIN_HALF_PX = 0.8;
/** Side of a culling chunk in tree units. */
const CHUNK = 3000;
/** Ring colour of nodes marked as targets. */
const TARGET_COLOR = 0xff9d3c;
/** Kept and avoided nodes: not the gold of allocation and not red. */
const PIN_KEPT_COLOR = 0x8ee6b0;
const PIN_AVOIDED_COLOR = 0xb48cff;
/** Opacity of nodes that the search does not match: owned ones and all others. */
const DIM_ALPHA_OWNED = 0.45;
const DIM_ALPHA = 0.16;
/** Minimum hit radius in CSS pixels: 44 px targets for touch, smaller for a mouse. */
export const TOUCH_HIT_RADIUS_PX = 22;
export const MOUSE_HIT_RADIUS_PX = 8;

const vertex = /* glsl */ `
in vec2 aPosition;
in vec2 aNormal;
in vec4 aColor;
out vec4 vColor;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform float uHalfWidth;
uniform float uMinHalfPx;

void main() {
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  float pxPerUnit = length(vec2(model[0][0], model[0][1]));
  float halfWidth = max(uHalfWidth, uMinHalfPx / pxPerUnit);
  vec2 p = aPosition + aNormal * halfWidth;
  gl_Position = vec4((uProjectionMatrix * model * vec3(p, 1.0)).xy, 0.0, 1.0);
  vColor = aColor;
}`;

const fragment = /* glsl */ `
in vec4 vColor;
out vec4 finalColor;

void main() {
  finalColor = vColor;
}`;

interface Chunk {
  readonly bounds: Rect;
  readonly frames: Container;
  readonly icons: Container;
}

interface NodeSprites {
  readonly shape: Shape;
  readonly chunk: Chunk;
  readonly frame: Sprite;
  icon: Sprite | null;
  /** Natural size of the frame in tree units. */
  baseWidth: number;
  baseHeight: number;
  /** Allocated or previewed (owned), or a search hit (marked): stays visible in the overview. */
  emphasis: Emphasis;
  target: boolean;
  /** Factor the frame is enlarged by at the current zoom (see `sizeBoost`). */
  boost: number;
}

export interface SceneInfo {
  renderer: string;
  gpu: string;
  atlas: "loading" | "ready" | "fallback";
}

export class TreeScene {
  readonly graph: TreeGraph;
  camera: Camera = { x: 0, y: 0, scale: 0.02 };
  private freeTop = 0;
  private freeBottom = 0;
  viewport: Viewport;
  readonly info: SceneInfo;
  /** Called after each drawn frame with the camera, for overlays such as the tooltip. */
  onCameraChange: ((cam: Camera) => void) | null = null;

  private readonly renderer: Renderer;
  private readonly host: HTMLElement;
  private readonly stage = new Container();
  private readonly world = new Container();
  private readonly highlight = new Graphics();
  private readonly mesh: EdgeMesh;
  private readonly colorBuffer: Buffer;
  private readonly chunks: Chunk[] = [];
  private readonly sprites: (NodeSprites | null)[];
  private readonly grid: HitGrid;
  private readonly resize: ResizeObserver;
  private looks: Looks | null = null;
  private textures = new Map<string, Texture>();
  private atlasScale = new Map<string, number>();
  private fallback = new Map<Shape, Texture>();
  private marks: { hover: number; selected: number } = { hover: -1, selected: -1 };
  /** Indices of the connections whose look is add or remove. */
  private changeEdges: number[] = [];
  private targetNodes: readonly number[] = [];
  /** Nodes the player marked as kept (a lock) or avoided (a strike-through) for the search. */
  private pinKept: readonly number[] = [];
  private pinAvoided: readonly number[] = [];
  /** Glows that show the value of nodes (the heat map): one pooled sprite per node that has one. */
  private readonly heatLayer = new Container();
  private readonly heatPool: Sprite[] = [];
  private readonly heatSpriteOf = new Map<number, Sprite>();
  private heatTexture: Texture | null = null;
  private heat: { values: Float32Array; max: number } | null = null;
  private heatDrawn: { node: number; t: number; top: boolean; frame: number }[] = [];
  /** Glows that are visible at the current zoom. */
  private heatVisible = 0;
  /** Graph indices of nodes whose connection is not drawn; they get no glow. */
  private readonly hiddenNodes = new Set<number>();
  /** Some frame is currently enlarged beyond its natural size. */
  private boosted = false;
  /** Names near the nodes: a fixed pool of text objects, reused from frame to frame. */
  private readonly labelLayer = new Container();
  private readonly labelPool: BitmapText[] = [];
  private labelNodes: number[] = [];
  private labelsDirty = true;
  /** The graph the labels read their names from: `graph` itself, or one whose nodes show the class's variant. */
  private nameGraph: TreeGraph;
  private readonly labelScale: number;
  private drawnCamera: Camera | null = null;
  private drawnDetail = "";
  private frameRequest = 0;
  private touring = false;

  static async create(
    host: HTMLElement,
    graph: TreeGraph,
    hiddenIds: ReadonlySet<number>,
  ): Promise<TreeScene> {
    const renderer = await autoDetectRenderer({
      preference: ["webgl"],
      width: Math.max(1, host.clientWidth),
      height: Math.max(1, host.clientHeight),
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      antialias: true,
      background: "#0f0d0b",
    });
    return new TreeScene(renderer, host, graph, hiddenIds);
  }

  private constructor(
    renderer: Renderer,
    host: HTMLElement,
    graph: TreeGraph,
    hiddenIds: ReadonlySet<number>,
  ) {
    this.renderer = renderer;
    this.host = host;
    this.graph = graph;
    this.nameGraph = graph;
    this.viewport = { width: renderer.screen.width, height: renderer.screen.height };
    this.info = { renderer: renderer.name, gpu: gpuName(renderer), atlas: "loading" };
    const canvas = renderer.canvas as HTMLCanvasElement;
    canvas.style.display = "block";
    canvas.style.touchAction = "none";
    host.appendChild(canvas);
    this.stage.addChild(this.world, this.labelLayer);
    // Glyphs are drawn at the screen's pixel density and shown at CSS size, so names stay sharp.
    this.labelScale = Math.min(window.devicePixelRatio || 1, 2);

    // Connections: one mesh, drawn when both ends are drawn, in the same region, and not hidden.
    const shapes = graph.nodes.map(shapeOf);
    this.mesh = buildEdgeMesh(graph, (e) => {
      const a = graph.nodes[e.from];
      const b = graph.nodes[e.to];
      return (
        !!a &&
        !!b &&
        shapes[e.from] !== null &&
        shapes[e.to] !== null &&
        a.ascendancy === b.ascendancy &&
        !hiddenIds.has(a.id) &&
        !hiddenIds.has(b.id)
      );
    });
    for (let e = 0; e < graph.edges.length; e++) paintEdge(this.mesh, e, edgeColor(EdgeLook.normal));
    this.colorBuffer = new Buffer({
      data: this.mesh.colors,
      usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
    });
    const geometry = new Geometry({
      attributes: {
        aPosition: { buffer: this.mesh.positions, format: "float32x2" },
        aNormal: { buffer: this.mesh.normals, format: "float32x2" },
        aColor: { buffer: this.colorBuffer, format: "unorm8x4" },
      },
      indexBuffer: this.mesh.indices,
    });
    const shader = Shader.from({
      gl: { vertex, fragment },
      resources: {
        edgeUniforms: new UniformGroup({
          uHalfWidth: { value: EDGE_HALF_WIDTH, type: "f32" },
          uMinHalfPx: { value: EDGE_MIN_HALF_PX, type: "f32" },
        }),
      },
    });
    this.world.addChild(new Mesh({ geometry, shader }), this.heatLayer);
    graph.nodes.forEach((node, i) => {
      if (hiddenIds.has(node.id)) this.hiddenNodes.add(i);
    });

    // Frames and icons, grouped in chunks so whole chunks can be skipped when off screen.
    const frameLayer = new Container();
    const iconLayer = new Container();
    // Icons are square; the round frame on top hides their corners, so icons go below the frames.
    this.world.addChild(iconLayer, frameLayer, this.highlight);
    const chunkOf = new Map<string, Chunk>();
    this.sprites = graph.nodes.map((node, i) => {
      const shape = shapes[i] ?? null;
      if (shape === null) return null;
      const key = `${Math.floor(node.x / CHUNK)}:${Math.floor(node.y / CHUNK)}`;
      let chunk = chunkOf.get(key);
      if (!chunk) {
        const cx = Math.floor(node.x / CHUNK) * CHUNK;
        const cy = Math.floor(node.y / CHUNK) * CHUNK;
        const pad = RADIUS.classStart;
        chunk = {
          bounds: { minX: cx - pad, minY: cy - pad, maxX: cx + CHUNK + pad, maxY: cy + CHUNK + pad },
          frames: new Container(),
          icons: new Container(),
        };
        chunkOf.set(key, chunk);
        this.chunks.push(chunk);
        frameLayer.addChild(chunk.frames);
        iconLayer.addChild(chunk.icons);
      }
      const frame = new Sprite();
      frame.anchor.set(0.5);
      frame.position.set(node.x, node.y);
      chunk.frames.addChild(frame);
      return {
        shape,
        chunk,
        frame,
        icon: null,
        baseWidth: 0,
        baseHeight: 0,
        emphasis: Emphasis.none,
        target: false,
        boost: 1,
      };
    });
    this.grid = createHitGrid(
      graph.nodes.map((node, i) => {
        const shape = shapes[i];
        return shape ? { x: node.x, y: node.y, radius: RADIUS[shape] } : null;
      }),
    );

    this.makeFallbackTextures();
    this.resize = new ResizeObserver(() => this.onResize());
    this.resize.observe(host);
    this.camera = fitBounds(this.viewport, graph.bounds);
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.canvas as HTMLCanvasElement;
  }

  /** Uses the export's atlases; `null` keeps the plain shapes. */
  async setAtlases(frame: Atlas | null, skills: Atlas | null): Promise<void> {
    for (const atlas of [frame, skills]) {
      if (!atlas) continue;
      const bitmap = await createImageBitmap(atlas.image);
      const source = new ImageSource({ resource: bitmap, autoGenerateMipmaps: true, scaleMode: "linear" });
      for (const [key, f] of atlas.data.frames) {
        this.textures.set(key, new Texture({ source, frame: new Rectangle(f.x, f.y, f.w, f.h) }));
        this.atlasScale.set(key, atlas.data.scale);
      }
    }
    this.info.atlas = frame ? "ready" : "fallback";
    // Icons exist only with the skills atlas.
    if (skills) {
      this.graph.nodes.forEach((node, i) => {
        const s = this.sprites[i];
        if (!s) return;
        const key = iconKeys(s.shape, node.icon).find((k) => this.textures.has(k));
        if (!key) return;
        const icon = new Sprite(this.textures.get(key));
        icon.anchor.set(0.5);
        icon.position.set(node.x, node.y);
        const scale = this.atlasScale.get(key) ?? 1;
        icon.width = icon.texture.frame.width / scale;
        icon.height = icon.texture.frame.height / scale;
        s.icon = icon;
        s.chunk.icons.addChild(icon);
      });
    }
    if (this.looks) this.paintNodes(this.looks, null);
    if (this.heat) this.refreshHeat();
    this.requestRender();
  }

  private makeFallbackTextures(): void {
    for (const shape of Object.keys(RADIUS) as Shape[]) {
      const r = 64;
      const g = new Graphics();
      if (shape === "classStart") {
        g.circle(0, 0, r)
          .fill({ color: 0x202020, alpha: 0.6 })
          .circle(0, 0, r - 6)
          .stroke({ width: 10, color: 0xffffff });
        g.circle(0, 0, r * 0.55).stroke({ width: 6, color: 0xffffff });
      } else {
        g.circle(0, 0, r)
          .fill(0x2a2a2a)
          .circle(0, 0, r - 8)
          .stroke({ width: shape === "small" ? 12 : 16, color: 0xffffff });
      }
      this.fallback.set(shape, this.renderer.generateTexture({ target: g, resolution: 1, antialias: true }));
      g.destroy();
    }
  }

  /** Takes the names of the labels from a graph with the same nodes (the text of the class's variants); the drawing is unchanged. */
  setNames(names: TreeGraph): void {
    if (names === this.nameGraph) return;
    this.nameGraph = names;
    this.labelsDirty = true;
    this.requestRender();
  }

  /** Applies new looks, repainting only what changed. */
  setLooks(looks: Looks): void {
    const previous = this.looks;
    this.looks = looks;
    this.changeEdges = [];
    for (let e = 0; e < looks.edges.length; e++) {
      const look = lookOf(looks.edges[e] as number);
      if (look === EdgeLook.add || look === EdgeLook.remove) this.changeEdges.push(e);
    }
    let edgesChanged = false;
    for (let e = 0; e < looks.edges.length; e++) {
      const look = looks.edges[e] as number;
      if (previous && previous.edges[e] === look) continue;
      if (paintEdge(this.mesh, e, edgeColor(look))) edgesChanged = true;
    }
    if (edgesChanged) this.colorBuffer.update();
    const ownedChanged = this.paintNodes(looks, previous);
    if (this.heat && ownedChanged) this.refreshHeat();
    this.drawMarks();
    this.labelsDirty = true;
    this.requestRender();
  }

  /** Returns whether a node became owned (allocated or about to be removed) or stopped being owned. */
  private paintNodes(looks: Looks, previous: Looks | null): boolean {
    let ownedChanged = previous === null;
    for (let i = 0; i < this.sprites.length; i++) {
      const s = this.sprites[i];
      if (!s) continue;
      const value = looks.nodes[i] ?? 0;
      if (previous && previous.nodes[i] === value) continue;
      const look = lookOf(value);
      if (previous && isOwned(lookOf(previous.nodes[i] ?? 0)) !== isOwned(look)) ownedChanged = true;
      const hit = (value & HIT) !== 0;
      // A search hit that is not in the build is drawn with the brighter frame, so it stands out.
      const frameLook = hit && look === NodeLook.normal ? NodeLook.canAllocate : look;
      const key = frameKey(s.shape, frameLook);
      const tex = key ? this.textures.get(key) : undefined;
      if (tex) {
        s.frame.texture = tex;
        const scale = this.atlasScale.get(key as string) ?? 1;
        s.baseWidth = tex.frame.width / scale;
        s.baseHeight = tex.frame.height / scale;
        s.frame.tint = look === NodeLook.remove ? 0xff8a80 : 0xffffff;
      } else {
        s.frame.texture = this.fallback.get(s.shape) ?? Texture.WHITE;
        s.baseWidth = s.baseHeight = RADIUS[s.shape] * 2;
        s.frame.tint = SHAPE_COLORS[frameLook];
      }
      // Nodes a click or a proposal would add or remove are drawn as large as a search hit, so they show in the overview.
      s.emphasis =
        hit || look === NodeLook.add || look === NodeLook.remove
          ? Emphasis.marked
          : look === NodeLook.allocated
            ? Emphasis.owned
            : Emphasis.none;
      s.boost = 0;
      this.sizeNode(s, this.camera.scale);
      // Dimmed by the search: owned nodes stay easier to see than the rest.
      const alpha = (value & DIM) === 0 ? 1 : look === NodeLook.allocated ? DIM_ALPHA_OWNED : DIM_ALPHA;
      s.frame.alpha = alpha;
      if (s.icon) {
        s.icon.tint = iconTint(look);
        s.icon.alpha = alpha;
      }
    }
    return ownedChanged;
  }

  /** Shows a glow on every node that has a value (see heat.ts); `null` removes them all. */
  setHeat(values: Float32Array | null, max: number): void {
    this.heat = values ? { values, max } : null;
    this.refreshHeat();
    this.requestRender();
  }

  /** Chooses the nodes that glow and places one pooled sprite on each. */
  private refreshHeat(): void {
    const data = this.heat;
    const nodes = data
      ? heatNodes(data.values, data.max, (i) => {
          const s = this.sprites[i];
          return !!s && !this.hiddenNodes.has(i) && !isOwned(lookOf(this.looks?.nodes[i] ?? 0));
        })
      : [];
    const top = data ? topHeatNodes(data.values, nodes) : new Set<number>();
    this.heatSpriteOf.clear();
    this.heatDrawn = [];
    nodes.forEach((i, k) => {
      const node = this.graph.nodes[i];
      const s = this.sprites[i];
      if (!data || !node || !s) return;
      let sprite = this.heatPool[k];
      if (!sprite) {
        sprite = new Sprite(this.heatDisc());
        sprite.anchor.set(0.5);
        sprite.blendMode = "add";
        this.heatPool.push(sprite);
        this.heatLayer.addChild(sprite);
      }
      const t = heatStrength(data.values[i] as number, data.max);
      sprite.position.set(node.x, node.y);
      sprite.tint = heatTint(t);
      sprite.alpha = heatAlpha(t);
      sprite.visible = true;
      this.heatSpriteOf.set(i, sprite);
      this.heatDrawn.push({
        node: i,
        t,
        top: top.has(i),
        frame: Math.max(s.baseWidth, s.baseHeight) || 2 * RADIUS[s.shape],
      });
    });
    for (let k = nodes.length; k < this.heatPool.length; k++) (this.heatPool[k] as Sprite).visible = false;
    this.sizeHeat(this.camera.scale);
  }

  /** Sizes the glows for the zoom and hides the tiny ones (see `heatLook`). */
  private sizeHeat(scale: number): void {
    let visible = 0;
    this.heatDrawn.forEach((h, k) => {
      const sprite = this.heatPool[k] as Sprite;
      const look = heatLook(h.frame, h.t, scale, h.top);
      sprite.width = look.diameter;
      sprite.height = look.diameter;
      sprite.alpha = look.alpha;
      sprite.visible = look.visible;
      if (look.visible) visible++;
    });
    this.heatVisible = visible;
  }

  /** The soft disc all glows share: white in the middle, transparent at the edge. Made once. */
  private heatDisc(): Texture {
    if (this.heatTexture) return this.heatTexture;
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      gradient.addColorStop(0, "rgba(255,255,255,1)");
      gradient.addColorStop(0.45, "rgba(255,255,255,0.55)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, size, size);
    }
    this.heatTexture = Texture.from(canvas);
    return this.heatTexture;
  }

  /**
   * Draws the frame of a node at least as large as its minimum on screen (see `sizeBoost`).
   * Only touches the sprite when the factor changed.
   */
  private sizeNode(s: NodeSprites, scale: number): void {
    const emphasis = s.target ? Emphasis.marked : s.emphasis;
    const boost = sizeBoost(s.shape, emphasis, scale, Math.max(s.baseWidth, s.baseHeight));
    if (boost === s.boost) return;
    s.boost = boost;
    if (boost > 1) this.boosted = true;
    s.frame.width = s.baseWidth * boost;
    s.frame.height = s.baseHeight * boost;
  }

  /** Applies the minimum sizes after a zoom change; nothing to do while zoomed in. */
  private sizeNodes(scale: number): void {
    const needed = scale < BOOST_MAX_SCALE;
    if (!needed && !this.boosted) return;
    this.boosted = false;
    for (const s of this.sprites) if (s) this.sizeNode(s, scale);
    this.boosted = this.boosted || needed;
  }

  /** The connections a preview or a proposal adds or removes, drawn over the thin mesh lines at least this wide on screen. */
  private drawChangedEdges(g: Graphics, px: number): void {
    const edges = this.looks?.edges;
    if (!edges) return;
    for (const e of this.changeEdges) {
      const edge = this.graph.edges[e];
      const a = edge && this.graph.nodes[edge.from];
      const b = edge && this.graph.nodes[edge.to];
      if (!edge || !a || !b) continue;
      const adding = lookOf(edges[e] as number) === EdgeLook.add;
      const line = edgePolyline(a.x, a.y, b.x, b.y, centerOf(edge));
      g.moveTo(line[0] as number, line[1] as number);
      for (let k = 2; k < line.length; k += 2) g.lineTo(line[k] as number, line[k + 1] as number);
      g.stroke({ width: Math.max(14, 3 * px), color: adding ? 0x7cc4ff : 0xe0685a, alpha: 0.95 });
    }
  }

  /** Rings around the hovered and the selected node. */
  setMarks(hover: number, selected: number): void {
    if (hover === this.marks.hover && selected === this.marks.selected) return;
    this.marks = { hover, selected };
    this.drawMarks();
    this.requestRender();
  }

  /** Rings around the nodes marked as targets. */
  setTargets(nodes: readonly number[]): void {
    const old = this.targetNodes;
    this.targetNodes = nodes;
    for (const i of old) {
      const s = this.sprites[i];
      if (s) s.target = false;
    }
    for (const i of nodes) {
      const s = this.sprites[i];
      if (s) s.target = true;
    }
    for (const i of [...old, ...nodes]) {
      const s = this.sprites[i];
      if (s) this.sizeNode(s, this.camera.scale);
    }
    this.drawMarks();
    this.requestRender();
  }

  /** Marks the nodes kept (a lock) and avoided (a strike-through) for the search. */
  setPins(kept: readonly number[], avoided: readonly number[]): void {
    this.pinKept = kept;
    this.pinAvoided = avoided;
    this.drawMarks();
    this.requestRender();
  }

  /** A coloured dot at the node's corner, readable at overview zoom; a lock inside it when it is large enough. */
  private drawPins(g: Graphics, px: number): void {
    const DARK = 0x0f0d0b;
    for (const [list, color, lock] of [
      [this.pinKept, PIN_KEPT_COLOR, true],
      [this.pinAvoided, PIN_AVOIDED_COLOR, false],
    ] as const) {
      for (const i of list) {
        const node = this.graph.nodes[i];
        const s = this.sprites[i];
        if (!node || !s) continue;
        const r = RADIUS[s.shape];
        const rd = Math.max(r * 0.55, 6 * px);
        const cx = node.x + r * 0.9;
        const cy = node.y - r * 0.9;
        if (!lock) {
          g.moveTo(node.x - r, node.y + r)
            .lineTo(node.x + r, node.y - r)
            .stroke({ width: Math.max(8, 2.5 * px), color, alpha: 0.95 });
        }
        g.circle(cx, cy, rd)
          .fill({ color, alpha: 1 })
          .stroke({ width: Math.max(3, px), color: DARK, alpha: 0.9 });
        if (lock && rd / px >= 8) {
          g.rect(cx - rd * 0.42, cy - rd * 0.05, rd * 0.84, rd * 0.55).fill({ color: DARK });
          g.arc(cx, cy - rd * 0.05, rd * 0.28, Math.PI, 0).stroke({ width: rd * 0.16, color: DARK });
        }
      }
    }
  }

  private drawMarks(): void {
    const g = this.highlight;
    g.clear();
    const px = 1 / this.camera.scale;
    this.drawChangedEdges(g, px);
    this.drawPins(g, px);
    for (const i of this.targetNodes) {
      const node = this.graph.nodes[i];
      const s = this.sprites[i];
      if (!node || !s) continue;
      const r = Math.max(RADIUS[s.shape] + 14, 6 * px);
      g.circle(node.x, node.y, r).stroke({ width: Math.max(10, 2.5 * px), color: TARGET_COLOR, alpha: 0.95 });
    }
    for (const [i, color] of [
      [this.marks.selected, 0x7cc4ff],
      [this.marks.hover, 0xfff2c0],
    ] as const) {
      const node = this.graph.nodes[i];
      const s = this.sprites[i];
      if (!node || !s) continue;
      const r = RADIUS[s.shape] + Math.max(10, 4 * px);
      g.circle(node.x, node.y, r).stroke({ width: Math.max(8, 3 * px), color, alpha: 0.95 });
    }
  }

  setCamera(cam: Camera): void {
    if (sameCamera(cam, this.camera)) return;
    this.camera = cam;
    this.requestRender();
  }

  fitAll(): void {
    this.setCamera(fitBounds(this.viewport, this.graph.bounds));
  }

  /** Moves the camera to show all of the nodes, clear of the strips covered by panels (left, top, bottom). */
  fitNodes(nodes: readonly number[], inset: { left: number; top: number; bottom: number }): void {
    let rect: Rect | null = null;
    for (const i of nodes) {
      const node = this.graph.nodes[i];
      if (!node) continue;
      rect = rect
        ? {
            minX: Math.min(rect.minX, node.x),
            minY: Math.min(rect.minY, node.y),
            maxX: Math.max(rect.maxX, node.x),
            maxY: Math.max(rect.maxY, node.y),
          }
        : { minX: node.x, minY: node.y, maxX: node.x, maxY: node.y };
    }
    if (rect) this.setCamera(fitBoundsWithin(this.viewport, rect, FOCUS_SCALE, inset));
  }

  /** The strips at the top and the bottom that panels cover: `focus` centres in what is left (the UI measures them). */
  setFreeArea(top: number, bottom: number): void {
    this.freeTop = Math.max(0, top);
    this.freeBottom = Math.max(0, bottom);
  }

  focus(i: number, scale = Math.max(this.camera.scale, FOCUS_SCALE)): void {
    const node = this.graph.nodes[i];
    if (!node) return;
    const free = {
      width: this.viewport.width,
      height: Math.max(1, this.viewport.height - this.freeTop - this.freeBottom),
    };
    const cam = centerOn(free, node.x, node.y, scale);
    this.setCamera({ ...cam, y: cam.y + this.freeTop });
  }

  /** Node under the CSS pixel position relative to the canvas, or -1. */
  hitTest(sx: number, sy: number, minRadiusPx: number): number {
    const wx = (sx - this.camera.x) / this.camera.scale;
    const wy = (sy - this.camera.y) / this.camera.scale;
    return hitTest(this.grid, wx, wy, minRadiusPx / this.camera.scale);
  }

  /** Screen position (CSS pixels relative to the canvas) of a node, or null. */
  nodeScreen(i: number): { x: number; y: number } | null {
    const node = this.graph.nodes[i];
    return node ? worldToScreen(this.camera, node.x, node.y) : null;
  }

  requestRender(): void {
    if (this.frameRequest !== 0 || this.touring) return;
    this.frameRequest = requestAnimationFrame(() => {
      this.frameRequest = 0;
      this.draw();
    });
  }

  /** Draws one frame now. */
  draw(): void {
    const cam = this.camera;
    this.world.position.set(cam.x, cam.y);
    this.world.scale.set(cam.scale);
    const detail = detailFor(cam.scale);
    const moved = !this.drawnCamera || !sameCamera(cam, this.drawnCamera);
    const detailKey = `${detail.icons}${detail.labels}`;
    if (moved || detailKey !== this.drawnDetail) {
      const view = visibleWorld(cam, this.viewport, 8);
      for (const c of this.chunks) {
        const on = intersects(c.bounds, view);
        c.frames.visible = on;
        c.icons.visible = on && detail.icons;
      }
      if (moved) this.drawMarks();
      this.drawnDetail = detailKey;
    }
    if (!this.drawnCamera || cam.scale !== this.drawnCamera.scale) {
      this.sizeNodes(cam.scale);
      this.sizeHeat(cam.scale);
    }
    if (moved || this.labelsDirty) this.updateLabels(detail.labels);
    this.renderer.render(this.stage);
    this.drawnCamera = cam;
    if (moved) this.onCameraChange?.(cam);
  }

  /**
   * Names near the nodes on screen, at close zoom only. Candidates are the nodes in view; the
   * choice (important nodes first, no overlaps, capped) is in `chooseLabels`. At most
   * `MAX_LABELS` (see labels.ts) text objects exist, created on demand and reused.
   */
  private updateLabels(on: boolean): void {
    this.labelsDirty = false;
    let placements: ReturnType<typeof chooseLabels> = [];
    if (on) {
      const { camera: cam, viewport: view } = this;
      const candidates: LabelCandidate[] = [];
      for (let i = 0; i < this.sprites.length; i++) {
        const s = this.sprites[i];
        const node = this.graph.nodes[i];
        if (!s || !node) continue;
        const x = node.x * cam.scale + cam.x;
        const y = node.y * cam.scale + cam.y;
        if (x < -40 || x > view.width + 40 || y < -20 || y > view.height + 40) continue;
        candidates.push({
          index: i,
          x,
          y,
          radius: RADIUS[s.shape] * cam.scale,
          rank: labelRank(s.shape, node.attribute),
          width: labelWidth(this.nameGraph.nodes[i]?.name ?? node.name),
        });
      }
      placements = chooseLabels(candidates, view);
    }
    this.labelNodes = placements.map((p) => p.index);
    placements.forEach((p, k) => {
      let text = this.labelPool[k];
      if (!text) {
        text = new BitmapText({
          text: "",
          style: {
            fontFamily: "system-ui, sans-serif",
            fontSize: LABEL_FONT_PX * this.labelScale,
            fill: 0xffffff,
            stroke: { color: 0x0f0d0b, width: 3 * this.labelScale },
          },
        });
        text.anchor.set(0.5, 0);
        text.scale.set(1 / this.labelScale);
        this.labelPool.push(text);
        this.labelLayer.addChild(text);
      }
      const name = this.nameGraph.nodes[p.index]?.name ?? "";
      if (text.text !== name) text.text = name;
      text.position.set(Math.round(p.x), Math.round(p.y));
      const value = this.looks?.nodes[p.index] ?? 0;
      const look = lookOf(value);
      text.tint = look === NodeLook.allocated || look === NodeLook.remove ? 0xe2b850 : 0xd8d4c6;
      text.alpha = (value & DIM) === 0 ? 1 : DIM_ALPHA_OWNED / 2;
      text.visible = true;
    });
    for (let k = placements.length; k < this.labelPool.length; k++) {
      (this.labelPool[k] as BitmapText).visible = false;
    }
  }

  /** Width of the frame of a node on screen in CSS pixels, for tests. */
  frameScreenWidth(i: number): number {
    const s = this.sprites[i];
    return s ? s.frame.width * this.camera.scale : 0;
  }

  /** Number of glows drawn right now, for tests. */
  heatSprites(): number {
    return this.heatVisible;
  }

  /** Look of the glow of a node (diameter in CSS pixels), null when it has none; for tests. */
  heatOf(i: number): { alpha: number; tint: number; diameter: number } | null {
    const sprite = this.heatSpriteOf.get(i);
    return sprite?.visible
      ? { alpha: sprite.alpha, tint: sprite.tint, diameter: sprite.width * this.camera.scale }
      : null;
  }

  /** Names drawn right now, for tests. */
  visibleLabels(): string[] {
    return this.labelNodes.map((i) => this.nameGraph.nodes[i]?.name ?? "");
  }

  /** Number of chunks currently drawn, for tests of the culling. */
  visibleChunks(): { frames: number; icons: number; total: number } {
    return {
      frames: this.chunks.filter((c) => c.frames.visible).length,
      icons: this.chunks.filter((c) => c.icons.visible).length,
      total: this.chunks.length,
    };
  }

  /** Camera tour benchmark (about 10 s). The view is restored afterwards. */
  async tour(durationMs = 10_000): Promise<TourResult> {
    if (this.touring) throw new Error("A tour is already running.");
    const before = this.camera;
    cancelAnimationFrame(this.frameRequest);
    this.frameRequest = 0;
    this.touring = true;
    try {
      return await runTour(durationMs, (t) => {
        this.camera = tourCamera(this.viewport, this.graph.bounds, t);
        this.draw();
      });
    } finally {
      this.touring = false;
      this.camera = before;
      this.requestRender();
    }
  }

  private onResize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    if (w === this.viewport.width && h === this.viewport.height) return;
    const old = this.viewport;
    this.renderer.resize(w, h);
    this.viewport = { width: w, height: h };
    // Keep the same world point in the middle.
    const cx = (old.width / 2 - this.camera.x) / this.camera.scale;
    const cy = (old.height / 2 - this.camera.y) / this.camera.scale;
    this.camera = centerOn(this.viewport, cx, cy, this.camera.scale);
    this.drawnCamera = null;
    this.requestRender();
  }

  destroy(): void {
    cancelAnimationFrame(this.frameRequest);
    this.resize.disconnect();
    this.renderer.destroy({ removeView: true });
    this.stage.destroy({ children: true });
  }
}

const isOwned = (look: NodeLook): boolean => look === NodeLook.allocated || look === NodeLook.remove;

/** Camera path of the tour: sweeps across the tree while zooming in and out three times. */
export function tourCamera(view: Viewport, bounds: Rect, t: number): Camera {
  const u = Math.min(1, Math.max(0, t));
  const all = fitBounds(view, bounds);
  const far = all.scale;
  const near = 0.35;
  const z = 0.5 - 0.5 * Math.cos(u * Math.PI * 6);
  const scale = Math.exp(Math.log(far) + (Math.log(near) - Math.log(far)) * z);
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const wx = cx + Math.sin(u * Math.PI * 4) * (bounds.maxX - bounds.minX) * 0.35;
  const wy = cy + Math.sin(u * Math.PI * 3 + 1) * (bounds.maxY - bounds.minY) * 0.35;
  return centerOn(view, wx, wy, scale);
}

function gpuName(renderer: Renderer): string {
  const gl = (renderer as unknown as { gl?: WebGLRenderingContext }).gl;
  if (!gl) return "n/a";
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "unknown";
}

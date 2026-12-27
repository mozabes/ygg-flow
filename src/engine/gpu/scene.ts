/** Films a scene that the engine tells about, mesh by mesh. */
import { COPY, SOFTER } from './filters.ts';
import { ADDS, OVER, image, layoutOf, list, numbers, sampler, vertices } from './layouts.ts';
import { FORMAT, type Passes, type Size, type Surfaces } from './passes.ts';
import { SCENE } from './sceneShader.ts';

const AROUND: Size = [512, 256];
const AROUND_LEVELS = 7;
const SHADOW = 2048;
/** What the numbers of a scene take: 164 of them. */
const VIEW_SLOTS = 3;
/** Where some of them are, as `View` in `scene.rt` writes them. */
const BACK = 36;
const SHADOWS = 41;
const SHOWS_AROUND = 157;
/** Where some of the numbers of a mesh are, as in `Stuff` of `value.rt`. */
const GLOW = 6;
const RELIEF = 8;
const TILES = 10;
const MIRROR = 11;
const CLEAR = 13;

export interface Draw {
  vertices: number;
  indices: number;
  count: number;
  copies: number;
  howMany: number;
  image: number;
  stuff: Float32Array;
  raisedBy: number;
  mirrors: number;
  shaded?: { code: number; images: number[]; heard: number; numbers: Float32Array };
}
export interface Scene {
  target: number;
  numbers: Float32Array;
  around: number;
  meshes: Draw[];
  points: { buffer: number; count: number; adds: boolean } | null;
}
/** A mesh with all that it is drawn with. */
interface Placed {
  it: Draw;
  pipelines: Surfaces;
  /** What its shader reads, and where its numbers are, for each set of bindings after the first. */
  groups: [GPUBindGroup, number][];
}

const POINTS = [vertices(0, ['float32x4', 'float32x4', 'float32x4'], true)];
const MESHES = [
  vertices(0, ['float32x3', 'float32x3', 'float32x2'], false),
  vertices(3, ['float32x4', 'float32x4', 'float32x4'], true),
];

export class Films {
  private shadow: GPUTextureView | null = null;
  private readonly noShadow: GPUTextureView;
  private readonly shadowSampler: GPUSampler;
  private readonly aroundSampler: GPUSampler;
  private readonly imageSampler: GPUSampler;
  private readonly tileSampler: GPUSampler;
  private readonly shadowLayout: GPUBindGroupLayout;
  private readonly viewLayout: GPUBindGroupLayout;
  private readonly imageLayout: GPUBindGroupLayout;
  /** For a person's own code on a mesh. */
  private readonly ownLayout: GPUBindGroupLayout;
  private readonly module: GPUShaderModule;
  private readonly plain: Surfaces;
  private readonly around: GPURenderPipeline;
  private readonly glow: GPURenderPipeline;
  private readonly ball: GPURenderPipeline;
  private readonly copy: GPURenderPipeline;
  private readonly softer: GPURenderPipeline;
  private aroundLevels: ReturnType<Passes['levels']> | null = null;
  private readonly tiled = new Map<number, ReturnType<Passes['levels']> & { drawn: number }>();
  private readonly surfaces = new Map<string, { color: GPUTextureView; depth: GPUTextureView }>();

  constructor(private readonly gpu: Passes) {
    const { device } = gpu;
    const { VERTEX, FRAGMENT } = GPUShaderStage;
    const both = VERTEX | FRAGMENT;
    const inFragment = <T extends object>(it: T) => ({ ...it, visibility: FRAGMENT });
    this.shadowLayout = layoutOf(device, both, [numbers(VIEW_SLOTS)]);
    this.viewLayout = layoutOf(device, both, [
      numbers(VIEW_SLOTS),
      ...[image('depth'), sampler('comparison'), image(), sampler()].map(inFragment),
    ]);
    this.imageLayout = layoutOf(device, both, [
      sampler(),
      inFragment(image()),
      numbers(),
      image(),
      inFragment(image()),
    ]);
    this.ownLayout = layoutOf(device, both, [numbers(), sampler(), image(), image(), list()]);

    const linear = { magFilter: 'linear', minFilter: 'linear' } as const;
    this.shadowSampler = device.createSampler({ ...linear, compare: 'less' });
    this.imageSampler = device.createSampler({ ...linear, addressModeU: 'repeat' });
    this.aroundSampler = device.createSampler({ ...linear, mipmapFilter: 'linear', addressModeU: 'repeat' });
    this.tileSampler = device.createSampler({
      ...linear,
      mipmapFilter: 'linear',
      maxAnisotropy: 8,
      addressModeU: 'mirror-repeat',
      addressModeV: 'mirror-repeat',
    });
    this.noShadow = this.depthMap(1);
    this.copy = gpu.filterPipeline(COPY);
    this.softer = gpu.filterPipeline(SOFTER);

    this.module = device.createShaderModule({ code: `const HAS_OWN = false;\n${SCENE}` });
    this.plain = this.surfacesOf();
    this.around = this.pipeline('around_vertex', 'around_fragment', { depthCompare: 'less-equal' });
    this.glow = this.pipeline('point_vertex', 'glow_fragment', { buffers: POINTS, blend: ADDS });
    this.ball = this.pipeline('point_vertex', 'ball_fragment', { buffers: POINTS, isSolid: true });
  }

  private pipeline(
    vertex: string,
    fragment: string,
    how: {
      buffers?: GPUVertexBufferLayout[];
      isSolid?: boolean;
      blend?: GPUBlendState;
      cullMode?: GPUCullMode;
      depthCompare?: GPUCompareFunction;
      layouts?: GPUBindGroupLayout[];
      module?: GPUShaderModule;
    },
  ) {
    const { buffers = [], isSolid = false, blend, cullMode, depthCompare = 'less', layouts = [] } = how;
    const { module = this.module } = how;
    return this.gpu.device.createRenderPipeline({
      layout: this.gpu.device.createPipelineLayout({ bindGroupLayouts: [this.viewLayout, ...layouts] }),
      vertex: { module, entryPoint: vertex, buffers },
      fragment: { module, entryPoint: fragment, targets: [{ format: FORMAT, blend }] },
      primitive: { topology: buffers === POINTS ? 'triangle-strip' : 'triangle-list', cullMode },
      depthStencil: { format: 'depth24plus', depthCompare, depthWriteEnabled: isSolid },
      multisample: { count: 4 },
    });
  }
  /** What meshes are drawn with, also with a person's own code. */
  surfacesOf(own?: GPUShaderModule): Surfaces {
    const module = own ?? this.module;
    const layouts = [this.imageLayout, ...(own ? [this.ownLayout] : [])];
    const mesh = (how: { isSolid?: boolean; blend?: GPUBlendState; cullMode?: GPUCullMode }) =>
      this.pipeline('mesh_vertex', 'mesh_fragment', { buffers: MESHES, layouts, module, ...how });
    return {
      mesh: mesh({ isSolid: true }),
      clearBacks: mesh({ blend: OVER, cullMode: 'front' }),
      clear: mesh({ blend: OVER, cullMode: 'back' }),
      shadow: this.gpu.device.createRenderPipeline({
        layout: this.gpu.device.createPipelineLayout({ bindGroupLayouts: [this.shadowLayout, ...layouts] }),
        vertex: { module, entryPoint: 'shadow_vertex', buffers: MESHES },
        primitive: { topology: 'triangle-list' },
        depthStencil: {
          format: 'depth32float',
          depthCompare: 'less',
          depthWriteEnabled: true,
          depthBias: 1,
          depthBiasSlopeScale: 1.5,
        },
      }),
    };
  }

  private depthMap(size: number) {
    const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    return this.gpu.device.createTexture({ size: [size, size], format: 'depth32float', usage }).createView();
  }
  /** What a picture of this size is drawn on, before its edges are smoothed. */
  private surfaceOf(size: Size) {
    const key = size.join(' ');
    let it = this.surfaces.get(key);
    if (!it) {
      if (this.surfaces.size > 6) this.surfaces.clear();
      const make = (format: GPUTextureFormat) =>
        this.gpu.device
          .createTexture({ size, format, sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT })
          .createView();
      this.surfaces.set(key, (it = { color: make(FORMAT), depth: make('depth24plus') }));
    }
    return it;
  }
  /** An image of all that is around a scene, softer from level to level, for what is rough. */
  private softened(image: number) {
    this.aroundLevels ??= this.gpu.levels(AROUND, AROUND_LEVELS);
    return this.gpu.fill(this.aroundLevels, image, this.copy, this.softer);
  }
  /** An image with smaller ones of it, for a mesh that goes far away. Without those it would flicker there. */
  private withLevels(number: number) {
    const kept = this.gpu.kept[number];
    if (!kept?.texture) return this.gpu.blank;
    const size = this.gpu.sizeOf(number);
    let it = this.tiled.get(number);
    if (!it || String(it.size) !== String(size)) {
      const count = Math.max(1, Math.min(7, Math.floor(Math.log2(Math.min(...size)))));
      this.tiled.set(number, (it = { ...this.gpu.levels(size, count), drawn: -1 }));
    }
    // Only a picture that was drawn here says when that was.
    if (kept.drawn && it.drawn === kept.drawn) return it.whole;
    it.drawn = kept.drawn ?? -1;
    return this.gpu.fill(it, number, this.copy);
  }
  forget(number: number) {
    this.tiled.delete(number);
  }

  /** What each mesh has on it. This also draws, so it comes before the passes. */
  private place(meshes: Draw[], [width, height]: Size): Placed[] {
    const { gpu } = this;
    const groups = new Map<string, GPUBindGroup>();
    const withLevels = new Map<number, GPUTextureView>();
    const levelsOf = (number: number) => {
      if (!withLevels.has(number)) withLevels.set(number, this.withLevels(number));
      return withLevels.get(number)!;
    };
    return meshes.map((it) => {
      const tiles = it.stuff[TILES] > 0.5;
      const key = `${it.image} ${it.raisedBy} ${it.mirrors} ${tiles}`;
      const viewOf = (number: number) => (tiles ? levelsOf(number) : gpu.viewOf(number));
      if (!groups.has(key)) {
        const sampler = tiles ? this.tileSampler : this.imageSampler;
        const images = [viewOf(it.raisedBy), gpu.viewOf(it.mirrors)];
        groups.set(key, gpu.bound(this.imageLayout, [sampler, viewOf(it.image), gpu.told(), ...images]));
      }
      const at = gpu.uniform((to) => {
        to.set(it.stuff);
        // Without its image, there is no relief.
        if (!gpu.kept[it.raisedBy]?.view) to[RELIEF] = 0;
        if (!gpu.kept[it.mirrors]?.view) to[MIRROR] = 0;
      });
      const placed: Placed = { it, pipelines: this.plain, groups: [[groups.get(key)!, at]] };
      // While its code is still being checked, it looks as it would without.
      const own = it.shaded && (gpu.kept[it.shaded.code]?.pipeline as Surfaces | null | undefined);
      if (own) {
        const { images, heard, numbers } = it.shaded!;
        const group = gpu.bound(this.ownLayout, [
          gpu.told(),
          this.tileSampler,
          ...images.map((image) => gpu.viewOf(image)),
          { buffer: gpu.bufferOf(heard) },
        ]);
        const mine = gpu.uniform((to) => {
          to[0] = gpu.time;
          to[2] = width / height;
          to.set(numbers, 4);
        });
        placed.pipelines = own;
        placed.groups.push([group, mine]);
      }
      return placed;
    });
  }

  /** What the light of a scene sees, for the shadows, and then the picture. */
  film({ target, numbers, around, meshes, points }: Scene) {
    const { gpu } = this;
    const size = gpu.sizeOf(target);
    const surface = this.surfaceOf(size);
    const soft = gpu.kept[around]?.view ? this.softened(around) : gpu.blank;
    const hasShadows = numbers[SHADOWS] > 0 && meshes.length > 0;
    // All numbers get their places first, as running out of them would end the pass.
    gpu.makeRoom(VIEW_SLOTS + meshes.length * 2 + 40);
    const offset = gpu.uniform((to) => to.set(numbers), VIEW_SLOTS);
    const placed = this.place(meshes, size);

    let now: GPURenderPipeline | null = null;
    const draw = (pass: GPURenderPassEncoder, { it, groups }: Placed, pipeline: GPURenderPipeline) => {
      if (now !== pipeline) pass.setPipeline((now = pipeline));
      groups.forEach(([group, at], i) => pass.setBindGroup(1 + i, group, [at]));
      pass.setVertexBuffer(0, gpu.bufferOf(it.vertices));
      pass.setVertexBuffer(1, gpu.bufferOf(it.copies));
      pass.setIndexBuffer(gpu.bufferOf(it.indices), 'uint32');
      pass.drawIndexed(it.count, it.howMany);
    };
    const isClear = ({ it }: Placed) => it.stuff[CLEAR] > 0;

    if (hasShadows) {
      this.shadow ??= this.depthMap(SHADOW);
      const pass = gpu.commands().beginRenderPass({
        colorAttachments: [],
        depthStencilAttachment: { view: this.shadow, depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 1 },
      });
      pass.setBindGroup(0, gpu.bound(this.shadowLayout, [gpu.told(VIEW_SLOTS)]), [offset]);
      // What glows makes no shadow, such as the bulb of a lamp.
      for (const it of placed) if (!it.it.stuff[GLOW] && !isClear(it)) draw(pass, it, it.pipelines.shadow);
      pass.end();
    }

    const [r, g, b, a] = numbers.subarray(BACK, BACK + 4);
    const pass = gpu.commands().beginRenderPass({
      colorAttachments: [
        {
          view: surface.color,
          resolveTarget: gpu.viewOf(target),
          loadOp: 'clear',
          storeOp: 'discard',
          clearValue: { r, g, b, a },
        },
      ],
      depthStencilAttachment: {
        view: surface.depth,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
        depthClearValue: 1,
      },
    });
    const shadow = hasShadows ? this.shadow! : this.noShadow;
    const seen = [gpu.told(VIEW_SLOTS), shadow, this.shadowSampler, soft, this.aroundSampler];
    pass.setBindGroup(0, gpu.bound(this.viewLayout, seen), [offset]);
    now = null;
    for (const it of placed) if (!isClear(it)) draw(pass, it, it.pipelines.mesh);
    if (numbers[SHOWS_AROUND] > 0.5) {
      pass.setPipeline((now = this.around));
      pass.draw(3);
    }
    // What is see-through comes after all that may be behind it.
    for (const it of placed.filter(isClear)) {
      // The side that is turned away is behind the other one.
      draw(pass, it, it.pipelines.clearBacks);
      draw(pass, it, it.pipelines.clear);
    }
    if (points) {
      pass.setPipeline(points.adds ? this.glow : this.ball);
      pass.setVertexBuffer(0, gpu.bufferOf(points.buffer));
      pass.draw(4, points.count);
    }
    pass.end();
  }
}

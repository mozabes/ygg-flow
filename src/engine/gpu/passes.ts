/**
 * The objects on the graphics card that the engine knows by number, and the passes that draw with them. Drawing is
 * collected until `submit`.
 */
import { PRELUDE } from './filters.ts';
import { SLOT, image, layoutOf, numbers, sampler } from './layouts.ts';

export const FORMAT: GPUTextureFormat = 'rgba16float';
const SLOTS = 4096;
export type Size = [number, number];

/** What a person's code for a mesh is drawn with. A mesh that isn't solid has two sides. */
export interface Surfaces {
  mesh: GPURenderPipeline;
  clearBacks: GPURenderPipeline;
  clear: GPURenderPipeline;
  shadow: GPURenderPipeline;
}
export type Pipelines = GPURenderPipeline | GPUComputePipeline | Surfaces;
export interface Kept {
  texture?: GPUTexture;
  view?: GPUTextureView;
  buffer?: GPUBuffer;
  room?: number;
  pipeline?: Pipelines | null;
  /** Whose pipeline it is, and what is wrong with it. */
  node?: number;
  problem?: string;
  /** How often something has drawn it. */
  drawn?: number;
}

export class Passes {
  time = 0;
  readonly kept: (Kept | null)[] = [null];
  private free: number[] = [];
  private encoder: GPUCommandEncoder | null = null;
  private unused: { destroy(): void }[] = [];
  /** Buffers to use again, by what they are for and their size. */
  private spare = new Map<string, GPUBuffer[]>();
  private readonly uniforms: GPUBuffer;
  private readonly staged = new Float32Array((SLOT / 4) * SLOTS);
  private slot = 0;
  private afterSubmit: (() => void)[] = [];
  /** What most shaders read: numbers, how to look an image up, and two images. */
  protected readonly layout: GPUBindGroupLayout;
  protected readonly smooth: GPUSampler;
  /** For an input that has no image. */
  readonly blank: GPUTextureView;
  /** For an input that has no list. */
  readonly nothing: GPUBuffer;

  constructor(readonly device: GPUDevice) {
    this.uniforms = device.createBuffer({
      size: SLOT * SLOTS,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.layout = layoutOf(device, GPUShaderStage.FRAGMENT, [numbers(), sampler(), image(), image()]);
    this.smooth = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.blank = device
      .createTexture({ size: [1, 1], format: FORMAT, usage: GPUTextureUsage.TEXTURE_BINDING })
      .createView();
    this.nothing = device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE });
  }

  // ── What is kept ──

  keep(it: Kept): number {
    const number = this.free.pop() ?? this.kept.length;
    this.kept[number] = it;
    return number;
  }
  texture(number: number): GPUTexture | undefined {
    return this.kept[number]?.texture;
  }
  /** The picture with this number, or an empty one. */
  viewOf(number: number): GPUTextureView {
    return this.kept[number]?.view ?? this.blank;
  }
  bufferOf(number: number): GPUBuffer {
    return this.kept[number]?.buffer ?? this.nothing;
  }
  sizeOf(number: number): Size {
    const { width, height } = this.kept[number]!.texture!;
    return [width, height];
  }
  makeTexture(width: number, height: number, format: GPUTextureFormat = FORMAT): number {
    const texture = this.device.createTexture({
      size: [width, height],
      format,
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.RENDER_ATTACHMENT |
        GPUTextureUsage.COPY_SRC |
        GPUTextureUsage.COPY_DST,
    });
    return this.keep({ texture, view: texture.createView() });
  }
  /** In powers of two, so that one that was let go of fits again: a mesh that changes needs new ones each frame. */
  makeBuffer(usage: number, size: number): Kept {
    const room = Math.max(256, 2 ** Math.ceil(Math.log2(size)));
    const full = usage | GPUBufferUsage.COPY_DST;
    const buffer = this.spare.get(`${full} ${room}`)?.pop() ?? this.device.createBuffer({ size: room, usage: full });
    return { buffer, room };
  }
  /** Writes into a buffer, or into a larger one in its place. */
  write(number: number, bytes: Uint8Array<ArrayBuffer>) {
    let it = this.kept[number]!;
    if (it.room! < bytes.length) {
      this.unused.push(it.buffer!);
      it = this.kept[number] = this.makeBuffer(it.buffer!.usage, bytes.length * 1.5);
    }
    if (bytes.length) this.device.queue.writeBuffer(it.buffer!, 0, bytes);
  }
  /** A texture for something else that draws with this device, once all that goes into it is on its way. */
  textureOf(number: number) {
    this.submit();
    return this.kept[number]!.texture!;
  }
  drop(number: number) {
    const it = this.kept[number];
    if (!it) return;
    // What an unsent pass uses can't be destroyed until it is sent.
    if (it.texture) this.unused.push(it.texture);
    if (it.buffer) this.unused.push(it.buffer);
    if (!this.encoder) this.destroyUnused();
    this.kept[number] = null;
    this.free.push(number);
  }
  private destroyUnused() {
    for (const it of this.unused.splice(0)) {
      if (!(it instanceof GPUBuffer)) {
        it.destroy();
        continue;
      }
      const key = `${it.usage} ${it.size}`;
      const spare = this.spare.get(key) ?? [];
      this.spare.set(key, spare);
      if (spare.length < 600 && it.size * spare.length < 64e6) spare.push(it);
      else it.destroy();
    }
  }

  // ── Drawing ──

  commands() {
    return (this.encoder ??= this.device.createCommandEncoder());
  }
  /** Sends what was collected, if it leaves no room for the numbers of this many more passes. */
  makeRoom(slots: number) {
    if (this.slot + slots > SLOTS) this.submit();
  }
  /** A place for a pass's numbers. They go to the GPU just before the passes do. */
  uniform(write: (to: Float32Array) => void, slots = 1): number {
    this.makeRoom(slots);
    const at = this.slot;
    this.slot += slots;
    const part = this.staged.subarray((at * SLOT) / 4, ((at + slots) * SLOT) / 4);
    part.fill(0);
    write(part);
    return at * SLOT;
  }
  /** The numbers of a pass, for its bindings. `uniform` says where they are. */
  told(slots = 1): GPUBufferBinding {
    return { buffer: this.uniforms, size: SLOT * slots };
  }
  /** What a shader reads, in the order of its bindings. */
  bound(layout: GPUBindGroupLayout, all: GPUBindingResource[]): GPUBindGroup {
    return this.device.createBindGroup({
      layout,
      entries: all.map((resource, binding) => ({ binding, resource })),
    });
  }
  /** A pass that draws on an image, which is empty before it unless `keeps` is set. */
  onto(view: GPUTextureView, draw?: (pass: GPURenderPassEncoder) => void, keeps = false) {
    const pass = this.commands().beginRenderPass({
      colorAttachments: [{ view, loadOp: keeps ? 'load' : 'clear', storeOp: 'store' }],
    });
    draw?.(pass);
    pass.end();
  }
  /** Draws a whole image anew. */
  draw(target: number, how: (pass: GPURenderPassEncoder) => void) {
    const it = this.kept[target]!;
    this.onto(it.view!, how);
    it.drawn = (it.drawn ?? 0) + 1;
  }
  /** The numbers that all code for images gets first. */
  protected frame = ([width, height]: Size) => [this.time, width / height, width, height];

  filterPipeline(
    code: string,
    format: GPUTextureFormat = FORMAT,
    module = this.device.createShaderModule({ code: PRELUDE + code }),
    layout = this.layout,
  ) {
    return this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module, entryPoint: 'vertex_main' },
      fragment: { module, entryPoint: 'fragment_main', targets: [{ format }] },
    });
  }
  /** Goes over all of an image, or over `part` of one that keeps the rest. */
  filter(
    target: GPUTextureView,
    size: Size,
    pipeline: GPURenderPipeline,
    a: number | GPUTextureView,
    b = 0,
    given: ArrayLike<number> = [],
    part?: [number, number, number, number],
  ) {
    const offset = this.uniform((to) => {
      to.set(this.frame(size));
      for (let i = 0; i < Math.min(given.length, 60); i++) to[4 + i] = given[i];
    });
    const image = typeof a === 'number' ? this.viewOf(a) : a;
    const group = this.bound(this.layout, [this.told(), this.smooth, image, this.viewOf(b)]);
    this.onto(
      target,
      (pass) => {
        if (part) pass.setViewport(...part, 0, 1);
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group, [offset]);
        pass.draw(3);
      },
      !!part,
    );
  }
  /** A texture with smaller ones of it, from level to level. */
  levels(size: Size, count: number) {
    const texture = this.device.createTexture({
      size,
      format: FORMAT,
      mipLevelCount: count,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const levels = Array.from({ length: count }, (_, i) => texture.createView({ baseMipLevel: i, mipLevelCount: 1 }));
    return { whole: texture.createView(), levels, size };
  }
  /** Fills them: the first is a copy of the image, and each other one is made from the one before. */
  fill(it: ReturnType<Passes['levels']>, from: number | GPUTextureView, copy: GPURenderPipeline, next = copy) {
    it.levels.forEach((level, i) => {
      const size = it.size.map((n) => Math.max(1, n >> i)) as Size;
      this.filter(level, size, i ? next : copy, i ? it.levels[i - 1] : from);
    });
    return it.whole;
  }

  submit() {
    if (!this.encoder) return;
    if (this.slot) this.device.queue.writeBuffer(this.uniforms, 0, this.staged, 0, (this.slot * SLOT) / 4);
    this.device.queue.submit([this.encoder.finish()]);
    this.encoder = null;
    this.slot = 0;
    this.destroyUnused();
    this.afterSubmit.splice(0).forEach((it) => it());
  }
  /** Does something once all that is drawn now is on its way. */
  afterwards(job: () => void) {
    this.afterSubmit.push(job);
  }
}

/** The page's half of `engine/src/gpu.rt`: it does what the engine asks, and shows what comes of it. */

import { hdrOf } from '../hdr.ts';
import { COPY, FIT, SHOW } from './filters.ts';
import { MOST, OVER, image, layoutOf, list, numbers, sampler, vertices } from './layouts.ts';
import { LINES, STAMPS } from './marks.ts';
import { FORMAT, Passes, type Kept, type Pipelines } from './passes.ts';
import { Films } from './scene.ts';

export { FORMAT } from './passes.ts';
export type OnPixels = (node: number, pixels: Uint8Array, columns: number, rows: number) => void;
export type OnPoints = (node: number, points: Uint8Array) => void;
/** What a point takes: 12 numbers. */
const POINT = 48;

export class Gpu extends Passes {
  readonly canvasFormat = navigator.gpu.getPreferredCanvasFormat();
  readonly films: Films;
  /** For a person's own code: images from four images and three signals, and points. */
  readonly shaderLayout: GPUBindGroupLayout;
  readonly pointsLayout: GPUBindGroupLayout;
  private readonly linePipeline: GPURenderPipeline;
  private readonly stampPipeline: GPURenderPipeline;
  private readonly stampSampler: GPUSampler;
  private readonly copyPipeline: GPURenderPipeline;
  private readonly readPipeline: GPURenderPipeline;
  private readonly fitPipeline: GPURenderPipeline;
  private readonly onePipeline: GPURenderPipeline;
  private readonly showPipeline: GPURenderPipeline;
  private readonly widePipeline: GPURenderPipeline;
  /** Canvases that can be brighter than white. */
  private readonly wide = new WeakSet<GPUCanvasContext>();
  /** The last code of each node that worked. */
  private readonly working = new Map<number, Pipelines>();
  /** Code of nodes that the browser is still checking. */
  private readonly checks = new Set<Promise<void>>();
  /** What is being read back, by its node. Points have their number below 0. */
  private readonly reads = new Map<number, Promise<void>>();
  /** Goes up with each project that is opened. */
  private project = 0;

  constructor(
    device: GPUDevice,
    private readonly onProblem: (node: number, text: string) => void,
    private readonly onPixels: OnPixels,
    private readonly onPoints: OnPoints,
  ) {
    super(device);
    const { FRAGMENT, COMPUTE } = GPUShaderStage;
    const pictures = [image(), image(), image(), image()];
    this.shaderLayout = layoutOf(device, FRAGMENT, [numbers(), sampler(), ...pictures, list()]);
    const lists = [list(), list('storage'), list(), list()];
    this.pointsLayout = layoutOf(device, COMPUTE, [numbers(), sampler(), image(), ...lists]);

    this.linePipeline = this.marks(LINES, 2, MOST);
    this.stampPipeline = this.marks(STAMPS, 3, OVER);
    this.stampSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat' });
    this.copyPipeline = this.filterPipeline(COPY);
    this.fitPipeline = this.filterPipeline(FIT);
    this.readPipeline = this.filterPipeline(COPY, 'rgba8unorm');
    this.onePipeline = this.filterPipeline(
      'fn color(uv: vec2f) -> vec4f { return a(vec2f(n(0), n(1))); }',
      'rgba8unorm',
    );
    const show = device.createShaderModule({ code: SHOW });
    this.showPipeline = this.filterPipeline('', this.canvasFormat, show);
    this.widePipeline = this.filterPipeline('', FORMAT, show);
    this.films = new Films(this);
  }
  /** Draws a square for each thing in a list, which has `fours` times four numbers. */
  private marks(code: string, fours: number, blend: GPUBlendState) {
    const module = this.device.createShaderModule({ code });
    return this.device.createRenderPipeline({
      layout: 'auto',
      primitive: { topology: 'triangle-strip' },
      vertex: {
        module,
        buffers: [
          vertices(
            0,
            Array.from({ length: fours }, () => 'float32x4' as const),
            true,
          ),
        ],
      },
      fragment: { module, targets: [{ format: FORMAT, blend }] },
    });
  }
  drop(number: number) {
    this.films.forget(number);
    super.drop(number);
  }

  // ── A person's own code ──

  /** Code of a node, which the browser checks while the last code that worked goes on. */
  codeOf(node: number, code: string, linesBefore: number, make: (module: GPUShaderModule) => Pipelines): number {
    const it: Kept = { pipeline: this.working.get(node) ?? null, node };
    const number = this.keep(it);
    this.device.pushErrorScope('validation');
    const module = this.device.createShaderModule({ code });
    const pipeline = make(module);
    const failed = this.device.popErrorScope();
    const check = Promise.all([module.getCompilationInfo(), failed])
      .then(([{ messages }, error]) => {
        // Its node may be gone by now, or have other code.
        if (this.kept[number] !== it) return;
        const problem = messages.find((m) => m.type === 'error');
        if (!problem && !error) {
          it.pipeline = pipeline;
          this.working.set(node, pipeline);
        }
        it.problem = problem
          ? `Line ${Math.max(1, problem.lineNum - linesBefore)}: ${problem.message}`
          : (error?.message ?? '');
        // A node can have several, and one that works says nothing about the others.
        this.onProblem(node, this.kept.find((other) => other?.node === node && other.problem)?.problem ?? '');
      })
      .finally(() => this.checks.delete(check));
    this.checks.add(check);
    return number;
  }
  shade(target: number, code: number, pictures: number[], heard: number, given: Float32Array) {
    const pipeline = this.kept[code]?.pipeline as GPURenderPipeline | null | undefined;
    if (!pipeline) return false;
    const offset = this.uniform((to) => {
      to.set(this.frame(this.sizeOf(target)));
      to.set(given, 4);
    });
    const images = pictures.map((it) => this.viewOf(it));
    const heardList = { buffer: this.bufferOf(heard) };
    const group = this.bound(this.shaderLayout, [this.told(), this.smooth, ...images, heardList]);
    this.draw(target, (pass) => {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group, [offset]);
      pass.draw(3);
    });
    return true;
  }
  movePoints(code: number, buffers: number[], count: number, picture: number, given: Float32Array) {
    const pipeline = this.kept[code]?.pipeline as GPUComputePipeline | null | undefined;
    if (!pipeline) return false;
    const offset = this.uniform((to) => to.set(given));
    const lists = buffers.map((it) => ({ buffer: this.bufferOf(it) }));
    const group = this.bound(this.pointsLayout, [this.told(), this.smooth, this.viewOf(picture), ...lists]);
    const pass = this.commands().beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group, [offset]);
    pass.dispatchWorkgroups(Math.ceil(count / 64));
    pass.end();
    return true;
  }

  // ── What the engine draws ──

  lines(target: number, pieces: number, count: number, width: number, glow: number) {
    this.drawMarks(target, this.linePipeline, pieces, count, [...this.sizeOf(target), width, glow]);
  }
  stamps(target: number, points: number, count: number, image: number, given: Float32Array) {
    const told = [...given, ...this.sizeOf(target), this.kept[image] ? 1 : 0];
    this.drawMarks(target, this.stampPipeline, points, count, told, [this.stampSampler, this.viewOf(image)]);
  }
  private drawMarks(
    target: number,
    pipeline: GPURenderPipeline,
    things: number,
    count: number,
    told: number[],
    more: GPUBindingResource[] = [],
  ) {
    if (!count) return this.draw(target, () => {});
    const offset = this.uniform((to) => to.set(told));
    const all = [{ ...this.told(), offset }, ...more];
    const group = this.bound(pipeline.getBindGroupLayout(0), all);
    this.draw(target, (pass) => {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.setVertexBuffer(0, this.bufferOf(things));
      pass.draw(4, count);
    });
  }
  /** False while the code of this step is still compiling, which leaves the last picture. */
  step(target: number, pipeline: number, a: number, b: number, given: Float32Array) {
    const it = this.kept[target]!;
    const code = this.kept[pipeline]?.pipeline as GPURenderPipeline | null | undefined;
    if (!code) return false;
    this.filter(it.view!, this.sizeOf(target), code, a, b, given);
    it.drawn = (it.drawn ?? 0) + 1;
    return true;
  }
  copy(from: number, to: number) {
    const [a, b] = [this.kept[from]!.texture!, this.kept[to]!.texture!];
    // What the ygga player and the charts draw has another format, which can't be copied as it is.
    if (a.format !== b.format) this.filter(this.viewOf(to), this.sizeOf(to), this.copyPipeline, from);
    else this.commands().copyTextureToTexture({ texture: a }, { texture: b }, this.sizeOf(to));
  }
  /** Puts an image into a part of another one. */
  put(from: number, to: number, part: [number, number, number, number]) {
    this.filter(this.viewOf(to), [part[2], part[3]], this.readPipeline, from, 0, [], part);
  }
  /** Puts a texture into another one with this scale, in the middle. */
  fit(from: number, to: number, across: number, up: number) {
    this.filter(this.viewOf(to), this.sizeOf(to), this.fitPipeline, from, 0, [1 / across, 1 / up]);
  }
  /** Puts a picture of the page into a texture of its size. */
  upload(source: GPUCopyExternalImageSource, number: number) {
    const texture = this.kept[number]!.texture!;
    this.device.queue.copyExternalImageToTexture({ source }, { texture, premultipliedAlpha: true }, [
      texture.width,
      texture.height,
    ]);
  }

  // ── Reading back ──

  /** The colors of an image in this many columns and rows, or of one place in it. */
  read(texture: number, node: number, columns: number, rows: number, at: [number, number]) {
    if (this.reads.has(node) || !this.kept[texture]) return;
    const small = this.device.createTexture({
      size: [columns, rows],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
    const row = Math.ceil((columns * 4) / 256) * 256;
    const buffer = this.nearBuffer(row * rows);
    const isOne = columns * rows === 1;
    const pipeline = isOne ? this.onePipeline : this.readPipeline;
    this.filter(small.createView(), [columns, rows], pipeline, texture, 0, isOne ? at : []);
    this.commands().copyTextureToBuffer({ texture: small }, { buffer, bytesPerRow: row }, [columns, rows]);
    this.afterwards(() => small.destroy());
    this.readLater(node, buffer, (all) => {
      const pixels = new Uint8Array(columns * rows * 4);
      for (let y = 0; y < rows; y++) pixels.set(all.subarray(y * row, y * row + columns * 4), y * columns * 4);
      this.onPixels(node, pixels, columns, rows);
    });
  }
  readPoints(number: number, node: number, count: number) {
    if (this.reads.has(-node) || !this.kept[number]) return;
    const buffer = this.nearBuffer(count * POINT);
    this.commands().copyBufferToBuffer(this.bufferOf(number), 0, buffer, 0, count * POINT);
    this.readLater(-node, buffer, (all) => this.onPoints(node, all));
  }
  /** A buffer that the page can read. */
  private nearBuffer(size: number) {
    return this.device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  }
  /** Gives what a buffer has to the engine, once the graphics card has written it. */
  private readLater(key: number, buffer: GPUBuffer, take: (all: Uint8Array) => void) {
    const { project } = this;
    const read = async () => {
      try {
        await buffer.mapAsync(GPUMapMode.READ);
        if (project === this.project) take(new Uint8Array(buffer.getMappedRange()));
      } catch {
        // The device is gone, and the page says so.
      }
      buffer.destroy();
      this.reads.delete(key);
    };
    this.reads.set(key, new Promise((done) => this.afterwards(() => void read().then(done))));
  }

  // ── Canvases ──

  /**
   * Shows a texture on a canvas, over all of it. `peak` is how many times as bright as white it can get, if the canvas
   * can.
   */
  show(number: number, context: GPUCanvasContext, peak = 1) {
    const { width, height } = context.canvas;
    const target = context.getCurrentTexture().createView();
    const picture = this.kept[number]?.texture;
    if (!picture) return this.onto(target);
    // A canvas may be wider or higher than the picture, which then keeps its shape in the middle of it.
    const scale = Math.min(width / picture.width, height / picture.height);
    let [w, h] = [picture.width * scale, picture.height * scale];
    if (Math.abs(w - width) <= 2 && Math.abs(h - height) <= 2) [w, h] = [width, height];
    const isWide = this.wide.has(context);
    const box = [(width - w) / 2, (height - h) / 2, w, h] as const;
    const offset = this.uniform((to) => {
      to.set(box);
      to[4] = isWide ? peak : 1;
    });
    const group = this.bound(this.layout, [this.told(), this.smooth, this.viewOf(number), this.blank]);
    this.onto(target, (pass) => {
      pass.setViewport(...box, 0, 1);
      pass.setPipeline(isWide ? this.widePipeline : this.showPipeline);
      pass.setBindGroup(0, group, [offset]);
      pass.draw(3);
    });
  }
  openCanvas(canvas: HTMLCanvasElement | OffscreenCanvas): GPUCanvasContext {
    const context = canvas.getContext('webgpu') as GPUCanvasContext;
    this.configure(context, false);
    return context;
  }
  configure(context: GPUCanvasContext, isWide: boolean, usage?: number) {
    context.configure({
      device: this.device,
      format: isWide ? FORMAT : this.canvasFormat,
      alphaMode: 'premultiplied',
      usage,
      ...(isWide && { toneMapping: { mode: 'extended' } }),
    });
    if (isWide) this.wide.add(context);
    else this.wide.delete(context);
  }
  /**
   * The same for a canvas that shows the result: it follows the screen that its window is on, which can start or stop
   * to show HDR.
   */
  openScreen(canvas: HTMLCanvasElement, view: Window = window) {
    const context = canvas.getContext('webgpu') as GPUCanvasContext;
    const media = hdrOf(view);
    const set = () => this.configure(context, media.matches);
    set();
    media.addEventListener('change', set);
    return { canvas, context, close: () => media.removeEventListener('change', set) };
  }

  /**
   * Makes whoever draws on this canvas with this device draw into a texture of ours. Copying from a
   * canvas makes the browser wait for the graphics card, about 10 ms each time.
   */
  drawInto(canvas: HTMLCanvasElement, width: number, height: number): number {
    const number = this.makeTexture(width, height, this.canvasFormat);
    const context = canvas.getContext('webgpu') as GPUCanvasContext;
    context.getCurrentTexture = () => this.kept[number]!.texture!;
    return number;
  }

  /** For another project: no code that worked for a node before, and no colors that are still on their way. */
  forget() {
    this.working.clear();
    this.project++;
  }
  /** Resolves once all code that nodes have so far works, or has a problem. */
  async compiled() {
    await Promise.all(this.checks);
  }
  /** Resolves once what was asked for with `gpu_read` has come. */
  async settled() {
    await Promise.all(this.reads.values());
  }
}

/** The page's half of `engine/src/gpu.rt`: it keeps the GPU's objects and does what the engine asks. */

export const FORMAT: GPUTextureFormat = 'rgba16float';

/** What comes before each image node's code. */
const PRELUDE = `struct In { time: f32, aspect: f32, size: vec2f, n: array<vec4f, 15> }
@group(0) @binding(0) var<uniform> given: In;
@group(0) @binding(1) var smooth_sampler: sampler;
@group(0) @binding(2) var image_a: texture_2d<f32>;
@group(0) @binding(3) var image_b: texture_2d<f32>;
var<private> time: f32; var<private> aspect: f32; var<private> size: vec2f;
var<private> x: f32; var<private> y: f32; var<private> z: f32; var<private> w: f32;
fn n(i: i32) -> f32 { return given.n[i / 4][i % 4]; }
fn a(uv: vec2f) -> vec4f { return textureSampleLevel(image_a, smooth_sampler, uv, 0.0); }
fn b(uv: vec2f) -> vec4f { return textureSampleLevel(image_b, smooth_sampler, uv, 0.0); }
struct Corner { @builtin(position) at: vec4f, @location(0) uv: vec2f }
@vertex fn vertex_main(@builtin(vertex_index) i: u32) -> Corner {
  let uv = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Corner(vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0), uv);
}
@fragment fn fragment_main(corner: Corner) -> @location(0) vec4f {
  time = given.time; aspect = given.aspect; size = given.size; x = n(0); y = n(1); z = n(2); w = n(3);
  return color(corner.uv);
}
`;
const PRELUDE_LINES = PRELUDE.split('\n').length - 1;
/** A picture that is this many times as large as what it goes into, across and up. Less than 0 mirrors it. */
const FIT = 'fn color(uv: vec2f) -> vec4f { let p = (uv - 0.5) * vec2f(n(0), n(1)) + 0.5; if any(p < vec2f(0.0)) || any(p > vec2f(1.0)) { return vec4f(0.0); } return a(p); }';
const COPY = 'fn color(uv: vec2f) -> vec4f { return a(uv); }';

const SCENE = `struct View { matrix: mat4x4f, eye: vec4f, light: vec4f, color: vec4f, across: vec4f, up: vec4f, back: vec4f }
@group(0) @binding(0) var<uniform> view: View;
@group(1) @binding(0) var image_sampler: sampler;
@group(1) @binding(1) var image: texture_2d<f32>;

struct Side { @builtin(position) at: vec4f, @location(0) place: vec3f, @location(1) normal: vec3f, @location(2) color: vec4f, @location(3) uv: vec2f }
@vertex fn mesh_vertex(
  @location(0) at: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f,
  @location(3) where_to: vec4f, @location(4) scale: vec4f, @location(5) color: vec4f,
) -> Side {
  let c = cos(where_to.w); let s = sin(where_to.w);
  let turn = mat3x3f(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  let place = turn * (at * scale.xyz) + where_to.xyz;
  return Side(view.matrix * vec4f(place, 1.0), place, turn * (normal / max(scale.xyz, vec3f(1e-5))), mix(vec4f(view.color.rgb, 1.0), color, scale.w), uv);
}
fn lit(color: vec3f, place: vec3f, normal: vec3f) -> vec3f {
  let to_eye = normalize(view.eye.xyz - place);
  let n = select(-normal, normal, dot(normal, to_eye) > 0.0);
  let sun = max(dot(n, view.light.xyz), 0.0);
  let sky = 0.6 + 0.4 * n.y;
  let shine = pow(max(dot(n, normalize(view.light.xyz + to_eye)), 0.0), 48.0) * view.light.w;
  let rim = pow(1.0 - max(dot(n, to_eye), 0.0), 4.0) * view.light.w * 0.4;
  return color * (view.eye.w * sky + (1.0 - view.eye.w) * sun) + shine + rim * color;
}
@fragment fn mesh_fragment(side: Side) -> @location(0) vec4f {
  // With no image, this one is clear and the color stays.
  let on_it = textureSample(image, image_sampler, vec2f(side.uv.x, 1.0 - side.uv.y));
  let color = side.color.rgb * (1.0 - on_it.a) + on_it.rgb;
  return vec4f(lit(color, side.place, normalize(side.normal)), 1.0);
}

struct Dot { @builtin(position) at: vec4f, @location(0) from_middle: vec2f, @location(1) color: vec4f, @location(2) place: vec3f }
@vertex fn point_vertex(@builtin(vertex_index) i: u32, @location(0) at: vec4f, @location(1) color: vec4f) -> Dot {
  let corner = vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0;
  let place = at.xyz + (view.across.xyz * corner.x + view.up.xyz * corner.y) * at.w * view.color.w;
  return Dot(view.matrix * vec4f(place, 1.0), corner, color, place);
}
@fragment fn glow_fragment(it: Dot) -> @location(0) vec4f {
  let far = length(it.from_middle);
  return vec4f(it.color.rgb * it.color.a * (1.0 - smoothstep(0.35, 1.0, far)), 0.0);
}
@fragment fn ball_fragment(it: Dot) -> @location(0) vec4f {
  let d = dot(it.from_middle, it.from_middle);
  if (d > 1.0) { discard; }
  let toward = cross(view.across.xyz, view.up.xyz);
  let normal = view.across.xyz * it.from_middle.x + view.up.xyz * it.from_middle.y + toward * sqrt(1.0 - d);
  return vec4f(lit(it.color.rgb * it.color.a, it.place, normal), 1.0);
}`;

const SHOW = `@group(0) @binding(1) var smooth_sampler: sampler;
@group(0) @binding(2) var image: texture_2d<f32>;
@vertex fn vertex_main(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, 1.0 - f32(i & 2u) * 2.0, 0.0, 1.0);
}
@group(0) @binding(0) var<uniform> box: vec4f;
@fragment fn fragment_main(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let it = clamp(textureSampleLevel(image, smooth_sampler, (at.xy - box.xy) / box.zw, 0.0), vec4f(0.0), vec4f(1.0));
  return vec4f(it.rgb, max(it.a, max(it.r, max(it.g, it.b))));
}`;

interface Kept { texture?: GPUTexture; view?: GPUTextureView; buffer?: GPUBuffer; room?: number; pipeline?: GPURenderPipeline | null }
export interface Memory { bytes(at: number, size: number): Uint8Array<ArrayBuffer>; floats(at: number, count: number): Float32Array }
export type OnPixels = (node: number, pixels: Uint8Array, columns: number, rows: number) => void;

const SLOT = 256, SLOTS = 4096;

export class Gpu {
  readonly device: GPUDevice;
  readonly canvasFormat = navigator.gpu.getPreferredCanvasFormat();
  time = 0;
  private kept: (Kept | null)[] = [null];
  private free: number[] = [];
  private encoder: GPUCommandEncoder | null = null;
  private pass: GPURenderPassEncoder | null = null;
  private unused: { destroy(): void }[] = [];
  /** Buffers to use again, by what they are for and their size. */
  private spare = new Map<string, GPUBuffer[]>();
  private uniforms: GPUBuffer;
  private staged = new Float32Array((SLOT / 4) * SLOTS);
  private slot = 0;
  private layout: GPUBindGroupLayout;
  private whole: GPUPipelineLayout;
  private sampler: GPUSampler;
  private blank: GPUTextureView;
  private working = new Map<number, GPURenderPipeline>();
  private copyPipeline: GPURenderPipeline;
  private readPipeline: GPURenderPipeline;
  private fitPipeline: GPURenderPipeline;
  private showPipeline: GPURenderPipeline;
  private viewLayout: GPUBindGroupLayout;
  private imageLayout: GPUBindGroupLayout;
  private imageSampler: GPUSampler;
  private noImage: GPUBindGroup;
  private scenes: Record<'mesh' | 'glow' | 'ball', GPURenderPipeline>;
  private surfaces = new Map<string, { color: GPUTextureView; depth: GPUTextureView }>();
  private reads = new Map<number, Promise<void>>();
  private afterSubmit: (() => void)[] = [];

  constructor(device: GPUDevice, private onProblem: (node: number, text: string) => void, private onPixels: OnPixels) {
    this.device = device;
    this.uniforms = device.createBuffer({ size: SLOT * SLOTS, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.layout = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { hasDynamicOffset: true, minBindingSize: SLOT } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: {} },
    ] });
    this.whole = device.createPipelineLayout({ bindGroupLayouts: [this.layout] });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.blank = device.createTexture({ size: [1, 1], format: FORMAT, usage: GPUTextureUsage.TEXTURE_BINDING }).createView();
    this.copyPipeline = this.filterPipeline(COPY, FORMAT);
    this.fitPipeline = this.filterPipeline(FIT, FORMAT);
    this.readPipeline = this.filterPipeline(COPY, 'rgba8unorm');
    const show = device.createShaderModule({ code: SHOW });
    this.showPipeline = device.createRenderPipeline({
      layout: this.whole, vertex: { module: show }, fragment: { module: show, targets: [{ format: this.canvasFormat }] },
    });

    this.viewLayout = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { hasDynamicOffset: true, minBindingSize: SLOT } },
    ] });
    this.imageLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} }, { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} }] });
    this.imageSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat' });
    this.noImage = this.imageGroup(this.blank);
    const module = device.createShaderModule({ code: SCENE });
    const four = (shaderLocation: number, offset: number): GPUVertexAttribute => ({ shaderLocation, offset, format: 'float32x4' });
    const scene = (vertex: string, fragment: string, buffers: GPUVertexBufferLayout[], solid: boolean) => device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: vertex === 'mesh_vertex' ? [this.viewLayout, this.imageLayout] : [this.viewLayout] }),
      vertex: { module, entryPoint: vertex, buffers },
      fragment: { module, entryPoint: fragment, targets: [{
        format: FORMAT, blend: solid ? undefined : { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } },
      }] },
      primitive: { topology: vertex === 'mesh_vertex' ? 'triangle-list' : 'triangle-strip' },
      depthStencil: { format: 'depth24plus', depthCompare: 'less', depthWriteEnabled: solid },
      multisample: { count: 4 },
    });
    const points: GPUVertexBufferLayout[] = [{ arrayStride: 48, stepMode: 'instance', attributes: [four(0, 0), four(1, 16)] }];
    this.scenes = {
      mesh: scene('mesh_vertex', 'mesh_fragment', [
        { arrayStride: 32, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32x2' }] },
        { arrayStride: 48, stepMode: 'instance', attributes: [four(3, 0), four(4, 16), four(5, 32)] },
      ], true),
      glow: scene('point_vertex', 'glow_fragment', points, false),
      ball: scene('point_vertex', 'ball_fragment', points, true),
    };
  }

  private imageGroup(resource: GPUTextureView) {
    return this.device.createBindGroup({ layout: this.imageLayout, entries: [{ binding: 0, resource: this.imageSampler }, { binding: 1, resource }] });
  }
  private filterPipeline(code: string, format: GPUTextureFormat, module = this.device.createShaderModule({ code: PRELUDE + code })) {
    return this.device.createRenderPipeline({
      layout: this.whole, vertex: { module, entryPoint: 'vertex_main' }, fragment: { module, entryPoint: 'fragment_main', targets: [{ format }] },
    });
  }

  private keep(it: Kept): number {
    const number = this.free.pop() ?? this.kept.length;
    this.kept[number] = it;
    return number;
  }
  private commands() {
    return (this.encoder ??= this.device.createCommandEncoder());
  }
  /** A place for a pass's numbers. They go to the GPU just before the passes do. */
  private uniform(write: (to: Float32Array) => void): number {
    if (this.slot === SLOTS) this.submit();
    const at = this.slot++;
    const part = this.staged.subarray((at * SLOT) / 4, ((at + 1) * SLOT) / 4);
    part.fill(0);
    write(part);
    return at * SLOT;
  }

  texture(number: number): GPUTexture | undefined {
    return this.kept[number]?.texture;
  }
  makeTexture(width: number, height: number, format: GPUTextureFormat = FORMAT): number {
    const texture = this.device.createTexture({
      size: [width, height], format,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST,
    });
    return this.keep({ texture, view: texture.createView() });
  }
  /** A texture for something else that draws with this device, once all that goes into it is on its way. */
  textureOf(number: number) {
    this.submit();
    return this.kept[number]!.texture!;
  }
  viewOf(number: number) {
    return this.kept[number]!.view!;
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
      if (!(it instanceof GPUBuffer)) { it.destroy(); continue; }
      const key = `${it.usage} ${it.size}`, spare = this.spare.get(key) ?? [];
      this.spare.set(key, spare);
      if (spare.length < 600 && it.size * spare.length < 64e6) spare.push(it);
      else it.destroy();
    }
  }

  filter(target: GPUTextureView, size: [number, number], pipeline: GPURenderPipeline, a: number, b: number, numbers: ArrayLike<number>, part?: [number, number, number, number]) {
    const offset = this.uniform((to) => {
      to.set([this.time, size[0] / size[1], size[0], size[1]]);
      for (let i = 0; i < Math.min(numbers.length, 60); i++) to[4 + i] = numbers[i];
    });
    const group = this.device.createBindGroup({ layout: this.layout, entries: [
      { binding: 0, resource: { buffer: this.uniforms, size: SLOT } }, { binding: 1, resource: this.sampler },
      { binding: 2, resource: this.kept[a]?.view ?? this.blank }, { binding: 3, resource: this.kept[b]?.view ?? this.blank },
    ] });
    const pass = this.commands().beginRenderPass({ colorAttachments: [{ view: target, loadOp: part ? 'load' : 'clear', storeOp: 'store' }] });
    if (part) pass.setViewport(...part, 0, 1);
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group, [offset]);
    pass.draw(3);
    pass.end();
  }

  /** Shows a texture on a canvas, over all of it. */
  show(number: number, context: GPUCanvasContext) {
    const { width, height } = context.canvas;
    const target = context.getCurrentTexture().createView();
    // A canvas may be wider or higher than the picture, which then keeps its shape in the middle of it.
    const picture = this.kept[number]?.texture, scale = picture ? Math.min(width / picture.width, height / picture.height) : 1;
    let [w, h] = picture ? [picture.width * scale, picture.height * scale] : [width, height];
    if (Math.abs(w - width) <= 2 && Math.abs(h - height) <= 2) [w, h] = [width, height];
    const box = [(width - w) / 2, (height - h) / 2, w, h] as const;
    const offset = this.uniform((to) => to.set(box));
    const pass = this.commands().beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }] });
    if (this.kept[number]?.view) {
      pass.setViewport(...box, 0, 1);
      pass.setPipeline(this.showPipeline);
      pass.setBindGroup(0, this.device.createBindGroup({ layout: this.layout, entries: [
        { binding: 0, resource: { buffer: this.uniforms, size: SLOT } }, { binding: 1, resource: this.sampler },
        { binding: 2, resource: this.kept[number]!.view! }, { binding: 3, resource: this.blank },
      ] }), [offset]);
      pass.draw(3);
    }
    pass.end();
  }
  openCanvas(canvas: HTMLCanvasElement | OffscreenCanvas): GPUCanvasContext {
    const context = canvas.getContext('webgpu') as GPUCanvasContext;
    context.configure({ device: this.device, format: this.canvasFormat, alphaMode: 'premultiplied' });
    return context;
  }

  /**
   * Makes whoever draws on this canvas with this device draw into a texture of ours. Copying from a
   * canvas makes the browser wait for the graphics card, about 10 ms each time.
   */
  drawInto(canvas: HTMLCanvasElement, width: number, height: number): number {
    const number = this.makeTexture(width, height, this.canvasFormat), context = canvas.getContext('webgpu') as GPUCanvasContext;
    context.getCurrentTexture = () => this.kept[number]!.texture!;
    return number;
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
  /** Resolves once what was asked for with `gpu_read` has come. */
  async settled() {
    await Promise.all(this.reads.values());
  }

  /** The functions that the engine imports. */
  imports(memory: Memory) {
    const text = (at: number, size: number) => new TextDecoder().decode(memory.bytes(at, size).slice());
    const sizeOf = (it: Kept): [number, number] => [it.texture!.width, it.texture!.height];
    const write = (it: Kept, from: number, size: number) => size && this.device.queue.writeBuffer(it.buffer!, 0, memory.bytes(from, size));
    const makeBuffer = (usage: number, size: number): Kept => {
      // In powers of two, so that one that was let go of fits again: a mesh that changes needs new ones each frame.
      const room = Math.max(256, 2 ** Math.ceil(Math.log2(size))), full = usage | GPUBufferUsage.COPY_DST;
      return { buffer: this.spare.get(`${full} ${room}`)?.pop() ?? this.device.createBuffer({ size: room, usage: full }), room };
    };

    return {
      gpu_texture: (width: number, height: number) => this.makeTexture(width, height),
      gpu_buffer: (kind: number, from: number, size: number) => {
        const it = makeBuffer(kind === 1 ? GPUBufferUsage.INDEX : GPUBufferUsage.VERTEX, size);
        write(it, from, size);
        return this.keep(it);
      },
      gpu_write: (number: number, from: number, size: number) => {
        let it = this.kept[number]!;
        if (it.room! < size) {
          this.unused.push(it.buffer!);
          it = this.kept[number] = makeBuffer(GPUBufferUsage.VERTEX, size * 1.5);
        }
        write(it, from, size);
        return number;
      },
      gpu_free: (number: number) => this.drop(number),
      gpu_pipeline: (node: number, at: number, size: number) => {
        const it: Kept = { pipeline: this.working.get(node) ?? null };
        this.device.pushErrorScope('validation');
        const module = this.device.createShaderModule({ code: PRELUDE + text(at, size) });
        const pipeline = this.filterPipeline('', FORMAT, module);
        const failed = this.device.popErrorScope();
        void Promise.all([module.getCompilationInfo(), failed]).then(([{ messages }, error]) => {
          const problem = messages.find((m) => m.type === 'error');
          if (!problem && !error) {
            it.pipeline = pipeline;
            this.working.set(node, pipeline);
          }
          this.onProblem(node, problem ? `Line ${Math.max(1, problem.lineNum - PRELUDE_LINES)}: ${problem.message}` : (error?.message ?? ''));
        });
        return this.keep(it);
      },
      gpu_filter: (target: number, pipeline: number, a: number, b: number, at: number, count: number) => {
        const it = this.kept[target]!, code = this.kept[pipeline]?.pipeline;
        // Code that is still compiling leaves the last picture.
        if (code) this.filter(it.view!, sizeOf(it), code, a, b, memory.floats(at, count));
      },
      gpu_copy: (from: number, to: number) => {
        const [a, b] = [this.kept[from]!, this.kept[to]!];
        // What the ygga player and the charts draw has another format, which can't be copied as it is.
        if (a.texture!.format !== b.texture!.format) return this.filter(b.view!, sizeOf(b), this.copyPipeline, from, 0, []);
        this.commands().copyTextureToTexture({ texture: a.texture! }, { texture: b.texture! }, sizeOf(b));
      },
      gpu_atlas: (width: number, height: number) => this.makeTexture(width, height, 'rgba8unorm'),
      gpu_part: (from: number, to: number, x: number, y: number, width: number, height: number) =>
        this.filter(this.kept[to]!.view!, [width, height], this.readPipeline, from, 0, [], [x, y, width, height]),
      gpu_clear: (target: number) => {
        this.commands().beginRenderPass({ colorAttachments: [{ view: this.kept[target]!.view!, loadOp: 'clear', storeOp: 'store' }] }).end();
      },
      gpu_scene: (target: number, at: number, count: number) => {
        const it = this.kept[target]!, [width, height] = sizeOf(it), numbers = memory.floats(at, count).slice();
        const key = `${width} ${height}`;
        let surface = this.surfaces.get(key);
        if (!surface) {
          if (this.surfaces.size > 6) this.surfaces.clear();
          const make = (format: GPUTextureFormat) =>
            this.device.createTexture({ size: [width, height], format, sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT }).createView();
          this.surfaces.set(key, (surface = { color: make(FORMAT), depth: make('depth24plus') }));
        }
        const offset = this.uniform((to) => to.set(numbers));
        const [r, g, b, a] = numbers.subarray(36, 40);
        this.pass = this.commands().beginRenderPass({
          colorAttachments: [{ view: surface.color, resolveTarget: it.view!, loadOp: 'clear', storeOp: 'discard', clearValue: { r, g, b, a } }],
          depthStencilAttachment: { view: surface.depth, depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 1 },
        });
        this.pass.setBindGroup(0, this.device.createBindGroup({ layout: this.viewLayout, entries: [{ binding: 0, resource: { buffer: this.uniforms, size: SLOT } }] }), [offset]);
      },
      gpu_scene_mesh: (vertices: number, indices: number, count: number, copies: number, howMany: number, image: number) => {
        const pass = this.pass!;
        pass.setPipeline(this.scenes.mesh);
        const view = this.kept[image]?.view;
        pass.setBindGroup(1, view ? this.imageGroup(view) : this.noImage);
        pass.setVertexBuffer(0, this.kept[vertices]!.buffer!);
        pass.setVertexBuffer(1, this.kept[copies]!.buffer!);
        pass.setIndexBuffer(this.kept[indices]!.buffer!, 'uint32');
        pass.drawIndexed(count, howMany);
      },
      gpu_scene_points: (points: number, count: number, adds: number) => {
        const pass = this.pass!;
        pass.setPipeline(adds ? this.scenes.glow : this.scenes.ball);
        pass.setVertexBuffer(0, this.kept[points]!.buffer!);
        pass.draw(4, count);
      },
      gpu_scene_end: () => {
        this.pass!.end();
        this.pass = null;
      },
      gpu_read: (texture: number, node: number, columns: number, rows: number, atX: number, atY: number) => {
        if (this.reads.has(node) || !this.kept[texture]) return;
        const small = this.device.createTexture({ size: [columns, rows], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
        const row = Math.ceil((columns * 4) / 256) * 256;
        const buffer = this.device.createBuffer({ size: row * rows, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        if (columns * rows === 1) this.readOne(texture, small, atX, atY);
        else this.filter(small.createView(), [columns, rows], this.readPipeline, texture, 0, []);
        this.commands().copyTextureToBuffer({ texture: small }, { buffer, bytesPerRow: row }, [columns, rows]);
        let come = () => {};
        this.reads.set(node, new Promise<void>((done) => (come = done)));
        this.afterSubmit.push(() => {
          buffer.mapAsync(GPUMapMode.READ).then(() => {
            const all = new Uint8Array(buffer.getMappedRange()), pixels = new Uint8Array(columns * rows * 4);
            for (let y = 0; y < rows; y++) pixels.set(all.subarray(y * row, y * row + columns * 4), y * columns * 4);
            this.onPixels(node, pixels, columns, rows);
          }, () => {}).finally(() => {
            buffer.destroy();
            small.destroy();
            this.reads.delete(node);
            come();
          });
        });
      },
    };
  }

  private onePipeline: GPURenderPipeline | null = null;
  private readOne(texture: number, target: GPUTexture, atX: number, atY: number) {
    this.onePipeline ??= this.filterPipeline('fn color(uv: vec2f) -> vec4f { return a(vec2f(n(0), n(1))); }', 'rgba8unorm');
    this.filter(target.createView(), [1, 1], this.onePipeline, texture, 0, [atX, atY]);
  }

  /** Puts a picture of the page into a texture of its size. */
  upload(source: GPUCopyExternalImageSource, number: number) {
    const texture = this.kept[number]!.texture!;
    this.device.queue.copyExternalImageToTexture({ source }, { texture, premultipliedAlpha: true }, [texture.width, texture.height]);
  }
  /** Puts a texture into another one with this scale, in the middle. */
  fit(from: number, to: number, across: number, up: number) {
    const { texture, view } = this.kept[to]!;
    this.filter(view!, [texture!.width, texture!.height], this.fitPipeline, from, 0, [1 / across, 1 / up]);
  }
  get copy() {
    return this.copyPipeline;
  }
}

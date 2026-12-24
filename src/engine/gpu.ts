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

const SCENE = `struct Light { at: vec4f, toward: vec4f, color: vec4f }
struct View {
  matrix: mat4x4f, eye: vec4f, light: vec4f, color: vec4f, across: vec4f, up: vec4f, back: vec4f,
  // How many lights, how dark the shadows are, how strong its own light is, and how bright what is around is.
  more: vec4f, sun: mat4x4f, lights: array<Light, 8>, has_around: vec4f,
}
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var shadow_map: texture_depth_2d;
@group(0) @binding(2) var shadow_sampler: sampler_comparison;
@group(0) @binding(3) var around: texture_2d<f32>;
@group(0) @binding(4) var around_sampler: sampler;
struct Stuff { color: vec4f, look: vec4f }
@group(1) @binding(0) var image_sampler: sampler;
@group(1) @binding(1) var image: texture_2d<f32>;
@group(1) @binding(2) var<uniform> stuff: Stuff;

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
@vertex fn shadow_vertex(@location(0) at: vec3f, @location(3) where_to: vec4f, @location(4) scale: vec4f) -> @builtin(position) vec4f {
  let c = cos(where_to.w); let s = sin(where_to.w);
  let it = at * scale.xyz;
  return view.sun * vec4f(vec3f(c * it.x + s * it.z, it.y, c * it.z - s * it.x) + where_to.xyz, 1.0);
}
// How much of the Render's own light comes here.
fn sunlit(place: vec3f, normal: vec3f) -> f32 {
  let texel = 1.0 / f32(textureDimensions(shadow_map).x);
  let lifted = place + normal * 2.5 * texel / max(length(vec3f(view.sun[0].x, view.sun[1].x, view.sun[2].x)), 1e-5);
  let it = view.sun * vec4f(lifted, 1.0);
  let uv = vec2f(it.x * 0.5 + 0.5, 0.5 - it.y * 0.5);
  var sum = 0.0;
  for (var i = 0; i < 16; i++) {
    let step = vec2f(f32(i % 4), f32(i / 4)) - 1.5;
    sum += textureSampleCompareLevel(shadow_map, shadow_sampler, uv + step * texel * 1.4, it.z - 0.0008);
  }
  if view.more.y <= 0.0 || any(uv < vec2f(0.0)) || any(uv > vec2f(1.0)) || it.z > 1.0 { return 1.0; }
  return mix(1.0, sum / 16.0, view.more.y);
}
// With no image, a dim room with a large soft light above and one at the side.
fn from_around(way: vec3f, rough: f32) -> vec3f {
  if view.has_around.x > 0.5 {
    let uv = vec2f(atan2(way.x, -way.z) / 6.283185 + 0.5, acos(clamp(way.y, -1.0, 1.0)) / 3.141593);
    return textureSampleLevel(around, around_sampler, uv, rough * f32(textureNumLevels(around) - 1u)).rgb * view.more.w;
  }
  let soft = 0.03 + rough * 0.7;
  let above = smoothstep(0.72 - soft, 0.72 + soft, dot(way, vec3f(0.35, 0.88, 0.32)));
  let beside = smoothstep(0.86 - soft, 0.86 + soft, dot(way, normalize(vec3f(-0.9, 0.15, 0.45))));
  let room = mix(vec3f(0.07, 0.07, 0.08), vec3f(0.5, 0.53, 0.6), smoothstep(-0.5, 0.9, way.y + 0.25 * way.x));
  return (room + vec3f(1.5, 1.45, 1.35) * above + vec3f(0.5, 0.6, 0.8) * beside) * view.more.w;
}
struct Ray { way: vec3f, color: vec3f }
// What a light gives a place, and from where.
fn ray(i: i32, place: vec3f) -> Ray {
  let it = view.lights[i];
  if it.at.w > 1.5 { return Ray(it.toward.xyz, it.color.rgb); }
  let gap = it.at.xyz - place; let far = max(length(gap), 1e-4);
  let near = clamp(1.0 - pow(far / it.color.w, 2.0), 0.0, 1.0);
  var power = near * near / (0.3 + far * far * 0.7);
  if it.at.w > 0.5 { power *= smoothstep(it.toward.w, mix(it.toward.w, 1.0, 0.35), dot(gap / far, it.toward.xyz)); }
  return Ray(gap / far, it.color.rgb * power);
}
fn glossy(n: vec3f, v: vec3f, l: vec3f, rough: f32, f0: vec3f) -> vec3f {
  let h = normalize(v + l); let a = max(rough * rough, 0.002); let nh = max(dot(n, h), 0.0); let nl = max(dot(n, l), 0.0); let nv = max(dot(n, v), 1e-3);
  let d = nh * nh * (a * a - 1.0) + 1.0;
  let k = a * 0.5;
  let seen = 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
  // A small spot that is too bright would flicker, and a glow would make it huge.
  let bright = a * a / (d * d) * seen;
  return (f0 + (1.0 - f0) * pow(1.0 - max(dot(v, h), 0.0), 5.0)) * bright / (1.0 + bright / 10.0);
}
fn lit(color: vec3f, place: vec3f, normal: vec3f, look: vec4f) -> vec3f {
  let to_eye = normalize(view.eye.xyz - place);
  let n = select(-normal, normal, dot(normal, to_eye) > 0.0);
  let sunny = sunlit(place, n) * view.more.z;
  let count = i32(view.more.x);
  if look.w < 0.5 {
    let sun = max(dot(n, view.light.xyz), 0.0) * sunny;
    let sky = 0.6 + 0.4 * n.y;
    var shine = pow(max(dot(n, normalize(view.light.xyz + to_eye)), 0.0), 48.0) * view.light.w * sunny * vec3f(1.0);
    let rim = pow(1.0 - max(dot(n, to_eye), 0.0), 4.0) * view.light.w * 0.4;
    var all = view.eye.w * sky + (1.0 - view.eye.w) * sun * vec3f(1.0);
    for (var i = 0; i < count; i++) {
      let it = ray(i, place);
      all += it.color * max(dot(n, it.way), 0.0);
      shine += it.color * pow(max(dot(n, normalize(it.way + to_eye)), 0.0), 48.0) * view.light.w;
    }
    return color * all + shine + rim * color;
  }
  let rough = clamp(look.x, 0.03, 1.0); let metal = look.y;
  let f0 = mix(vec3f(0.04), color, metal); let matt = color * (1.0 - metal);
  let nv = max(dot(n, to_eye), 1e-3);
  // How much of what is around comes back, after Karis.
  let r = rough * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04);
  let part = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  let back = f0 * (-1.04 * part + r.z) + 1.04 * part + r.w;
  // Corners that see little of the light see little of the room.
  var all = matt * from_around(n, 1.0) * (0.35 + 1.3 * view.eye.w) + from_around(reflect(-to_eye, n), rough) * back;
  all += (matt + 3.14 * glossy(n, to_eye, view.light.xyz, rough, f0)) * max(dot(n, view.light.xyz), 0.0) * sunny;
  for (var i = 0; i < count; i++) {
    let it = ray(i, place);
    all += (matt + 3.14 * glossy(n, to_eye, it.way, rough, f0)) * it.color * max(dot(n, it.way), 0.0);
  }
  return all + color * look.z;
}
@fragment fn mesh_fragment(side: Side) -> @location(0) vec4f {
  // With no image, this one is clear and the color stays.
  let on_it = textureSample(image, image_sampler, vec2f(side.uv.x, 1.0 - side.uv.y));
  let own = mix(side.color.rgb, stuff.color.rgb, stuff.color.a);
  let color = own * (1.0 - on_it.a) + on_it.rgb;
  return vec4f(lit(color, side.place, normalize(side.normal), stuff.look), 1.0);
}
struct Behind { @builtin(position) at: vec4f, @location(0) corner: vec2f }
@vertex fn around_vertex(@builtin(vertex_index) i: u32) -> Behind {
  let corner = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  return Behind(vec4f(corner, 1.0, 1.0), corner);
}
@fragment fn around_fragment(it: Behind) -> @location(0) vec4f {
  let way = normalize(view.across.xyz * it.corner.x * view.across.w + view.up.xyz * it.corner.y * view.up.w - cross(view.across.xyz, view.up.xyz));
  return vec4f(from_around(way, 0.0), 1.0);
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
  return vec4f(lit(it.color.rgb * it.color.a, it.place, normal, vec4f(0.0)), 1.0);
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

interface Kept { texture?: GPUTexture; view?: GPUTextureView; buffer?: GPUBuffer; room?: number; pipeline?: GPURenderPipeline | null; /** Whose pipeline it is, and what is wrong with it. */ node?: number; problem?: string }
export interface Memory { bytes(at: number, size: number): Uint8Array<ArrayBuffer>; floats(at: number, count: number): Float32Array }
export type OnPixels = (node: number, pixels: Uint8Array, columns: number, rows: number) => void;

/** Makes an image half as large and softer, for what is around a scene. It goes around from the right side to the left one. */
const SOFTER = `fn color(uv: vec2f) -> vec4f {
  var sum = vec4f(0.0); let step = 1.2 / vec2f(textureDimensions(image_a));
  for (var i = 0; i < 9; i++) {
    let at = uv + (vec2f(f32(i % 3), f32(i / 3)) - 1.0) * step;
    sum += a(vec2f(fract(at.x), clamp(at.y, 0.0, 1.0)));
  }
  return sum / 9.0;
}`;
const AROUND: [number, number] = [512, 256], AROUND_LEVELS = 7, SHADOW = 2048;

const SLOT = 256, SLOTS = 4096;
/** What the numbers of a scene take: 158 of them. */
const VIEW_SLOTS = 3;
interface Draw { vertices: number; indices: number; count: number; copies: number; howMany: number; image: number; stuff: Float32Array }

export class Gpu {
  readonly device: GPUDevice;
  readonly canvasFormat = navigator.gpu.getPreferredCanvasFormat();
  time = 0;
  private kept: (Kept | null)[] = [null];
  private free: number[] = [];
  private encoder: GPUCommandEncoder | null = null;
  /** The scene that the engine is telling about. */
  private scene: { target: number; numbers: Float32Array; around: number; meshes: Draw[]; points: { buffer: number; count: number; adds: boolean } | null } | null = null;
  private shadow: GPUTextureView | null = null;
  private noShadow: GPUTextureView;
  private shadowSampler: GPUSampler;
  private shadowPipeline: GPURenderPipeline;
  private shadowLayout: GPUBindGroupLayout;
  private softer: GPURenderPipeline;
  private aroundSampler: GPUSampler;
  private aroundLevels: { whole: GPUTextureView; levels: GPUTextureView[] } | null = null;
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
  private scenes: Record<'mesh' | 'glow' | 'ball' | 'around', GPURenderPipeline>;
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

    const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, numbers = { hasDynamicOffset: true, minBindingSize: SLOT };
    const view = { binding: 0, visibility: both, buffer: { ...numbers, minBindingSize: SLOT * VIEW_SLOTS } };
    this.shadowLayout = device.createBindGroupLayout({ entries: [view] });
    this.viewLayout = device.createBindGroupLayout({ entries: [
      view, { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } }, { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: {} }, { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
    ] });
    this.imageLayout = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} }, { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} }, { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: numbers },
    ] });
    this.noShadow = this.depthMap(1);
    this.shadowSampler = device.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' });
    this.aroundSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat' });
    this.softer = this.filterPipeline(SOFTER, FORMAT);
    this.imageSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat' });
    const module = device.createShaderModule({ code: SCENE });
    const four = (shaderLocation: number, offset: number): GPUVertexAttribute => ({ shaderLocation, offset, format: 'float32x4' });
    const scene = (vertex: string, fragment: string, buffers: GPUVertexBufferLayout[], solid: boolean) => device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: vertex === 'mesh_vertex' ? [this.viewLayout, this.imageLayout] : [this.viewLayout] }),
      vertex: { module, entryPoint: vertex, buffers },
      fragment: { module, entryPoint: fragment, targets: [{
        format: FORMAT, blend: solid || vertex === 'around_vertex' ? undefined : { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } },
      }] },
      primitive: { topology: vertex === 'point_vertex' ? 'triangle-strip' : 'triangle-list' },
      depthStencil: { format: 'depth24plus', depthCompare: vertex === 'around_vertex' ? 'less-equal' : 'less', depthWriteEnabled: solid },
      multisample: { count: 4 },
    });
    const points: GPUVertexBufferLayout[] = [{ arrayStride: 48, stepMode: 'instance', attributes: [four(0, 0), four(1, 16)] }];
    const meshes: GPUVertexBufferLayout[] = [
      { arrayStride: 32, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32x2' }] },
      { arrayStride: 48, stepMode: 'instance', attributes: [four(3, 0), four(4, 16), four(5, 32)] },
    ];
    this.shadowPipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.shadowLayout] }), vertex: { module, entryPoint: 'shadow_vertex', buffers: meshes },
      primitive: { topology: 'triangle-list' }, depthStencil: { format: 'depth32float', depthCompare: 'less', depthWriteEnabled: true, depthBias: 1, depthBiasSlopeScale: 1.5 },
    });
    this.scenes = {
      mesh: scene('mesh_vertex', 'mesh_fragment', meshes, true),
      around: scene('around_vertex', 'around_fragment', [], false),
      glow: scene('point_vertex', 'glow_fragment', points, false),
      ball: scene('point_vertex', 'ball_fragment', points, true),
    };
  }

  private depthMap(size: number) {
    return this.device.createTexture({ size: [size, size], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }).createView();
  }

  /** An image of all that is around a scene, softer from level to level, for what is rough. */
  private softened(image: GPUTextureView) {
    if (!this.aroundLevels) {
      const texture = this.device.createTexture({ size: AROUND, format: FORMAT, mipLevelCount: AROUND_LEVELS, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
      this.aroundLevels = { whole: texture.createView(), levels: Array.from({ length: AROUND_LEVELS }, (_, i) => texture.createView({ baseMipLevel: i, mipLevelCount: 1 })) };
    }
    const { whole, levels } = this.aroundLevels;
    levels.forEach((level, i) => this.filter(level, [AROUND[0] >> i, AROUND[1] >> i], i ? this.softer : this.copyPipeline, i ? levels[i - 1] : image, 0, []));
    return whole;
  }

  /** Draws the scene that the engine told about: what its light sees, for the shadows, and then the picture. */
  private film() {
    const { target, numbers, around, meshes, points } = this.scene!, it = this.kept[target]!, { width, height } = it.texture!;
    this.scene = null;
    const key = `${width} ${height}`;
    let surface = this.surfaces.get(key);
    if (!surface) {
      if (this.surfaces.size > 6) this.surfaces.clear();
      const make = (format: GPUTextureFormat) =>
        this.device.createTexture({ size: [width, height], format, sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT }).createView();
      this.surfaces.set(key, (surface = { color: make(FORMAT), depth: make('depth24plus') }));
    }
    const image = this.kept[around]?.view, soft = image && this.softened(image), hasShadows = numbers[41] > 0 && meshes.length > 0;
    // All numbers get their places first, as running out of them would end the pass.
    if (this.slot + VIEW_SLOTS + meshes.length > SLOTS) this.submit();
    const buffer = (slots: number) => ({ buffer: this.uniforms, size: SLOT * slots }), offset = this.uniform((to) => to.set(numbers), VIEW_SLOTS);
    const draw = (pass: GPURenderPassEncoder, { vertices, indices, count, copies, howMany }: Draw) => {
      pass.setVertexBuffer(0, this.kept[vertices]!.buffer!);
      pass.setVertexBuffer(1, this.kept[copies]!.buffer!);
      pass.setIndexBuffer(this.kept[indices]!.buffer!, 'uint32');
      pass.drawIndexed(count, howMany);
    };
    if (hasShadows) {
      this.shadow ??= this.depthMap(SHADOW);
      const pass = this.commands().beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: this.shadow, depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 1 } });
      pass.setPipeline(this.shadowPipeline);
      pass.setBindGroup(0, this.device.createBindGroup({ layout: this.shadowLayout, entries: [{ binding: 0, resource: buffer(VIEW_SLOTS) }] }), [offset]);
      // What glows makes no shadow, such as the bulb of a lamp.
      for (const it of meshes) if (!it.stuff[6]) draw(pass, it);
      pass.end();
    }
    const [r, g, b, a] = numbers.subarray(36, 40);
    const pass = this.commands().beginRenderPass({
      colorAttachments: [{ view: surface.color, resolveTarget: it.view!, loadOp: 'clear', storeOp: 'discard', clearValue: { r, g, b, a } }],
      depthStencilAttachment: { view: surface.depth, depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 1 },
    });
    pass.setBindGroup(0, this.device.createBindGroup({ layout: this.viewLayout, entries: [
      { binding: 0, resource: buffer(VIEW_SLOTS) }, { binding: 1, resource: hasShadows ? this.shadow! : this.noShadow }, { binding: 2, resource: this.shadowSampler },
      { binding: 3, resource: soft ?? this.blank }, { binding: 4, resource: this.aroundSampler },
    ] }), [offset]);
    if (meshes.length) pass.setPipeline(this.scenes.mesh);
    const groups = new Map<number, GPUBindGroup>();
    for (const it of meshes) {
      let group = groups.get(it.image);
      if (!group) groups.set(it.image, (group = this.device.createBindGroup({ layout: this.imageLayout, entries: [
        { binding: 0, resource: this.imageSampler }, { binding: 1, resource: this.kept[it.image]?.view ?? this.blank }, { binding: 2, resource: buffer(1) },
      ] })));
      pass.setBindGroup(1, group, [this.uniform((to) => to.set(it.stuff))]);
      draw(pass, it);
    }
    if (numbers[157] > 0.5) {
      pass.setPipeline(this.scenes.around);
      pass.draw(3);
    }
    if (points) {
      pass.setPipeline(points.adds ? this.scenes.glow : this.scenes.ball);
      pass.setVertexBuffer(0, this.kept[points.buffer]!.buffer!);
      pass.draw(4, points.count);
    }
    pass.end();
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
  private uniform(write: (to: Float32Array) => void, slots = 1): number {
    if (this.slot + slots > SLOTS) this.submit();
    const at = this.slot;
    this.slot += slots;
    const part = this.staged.subarray((at * SLOT) / 4, ((at + slots) * SLOT) / 4);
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

  filter(target: GPUTextureView, size: [number, number], pipeline: GPURenderPipeline, a: number | GPUTextureView, b: number, numbers: ArrayLike<number>, part?: [number, number, number, number]) {
    const offset = this.uniform((to) => {
      to.set([this.time, size[0] / size[1], size[0], size[1]]);
      for (let i = 0; i < Math.min(numbers.length, 60); i++) to[4 + i] = numbers[i];
    });
    const group = this.device.createBindGroup({ layout: this.layout, entries: [
      { binding: 0, resource: { buffer: this.uniforms, size: SLOT } }, { binding: 1, resource: this.sampler },
      { binding: 2, resource: typeof a === 'number' ? this.kept[a]?.view ?? this.blank : a }, { binding: 3, resource: this.kept[b]?.view ?? this.blank },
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
        const it: Kept = { pipeline: this.working.get(node) ?? null, node };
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
          it.problem = problem ? `Line ${Math.max(1, problem.lineNum - PRELUDE_LINES)}: ${problem.message}` : (error?.message ?? '');
          // A node can have several, and one that works says nothing about the others.
          this.onProblem(node, this.kept.find((other) => other?.node === node && other.problem)?.problem ?? '');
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
      gpu_scene: (target: number, at: number, count: number, around: number) => {
        this.scene = { target, numbers: memory.floats(at, count).slice(), around, meshes: [], points: null };
      },
      gpu_scene_mesh: (vertices: number, indices: number, count: number, copies: number, howMany: number, image: number, stuff: number) => {
        this.scene!.meshes.push({ vertices, indices, count, copies, howMany, image, stuff: memory.floats(stuff, 8).slice() });
      },
      gpu_scene_points: (buffer: number, count: number, adds: number) => {
        this.scene!.points = { buffer, count, adds: !!adds };
      },
      gpu_scene_end: () => this.film(),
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

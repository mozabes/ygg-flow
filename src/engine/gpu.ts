/** The page's half of `engine/src/gpu.rt`: it keeps the GPU's objects and does what the engine asks. */

import { pointCode, shaderCode, surfaceCode } from './code.ts';
import { BRIGHTER, hdrOf } from './hdr.ts';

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
const FIT =
  'fn color(uv: vec2f) -> vec4f { let p = (uv - 0.5) * vec2f(n(0), n(1)) + 0.5; if any(p < ' +
  'vec2f(0.0)) || any(p > vec2f(1.0)) { return vec4f(0.0); } return a(p); }';
const COPY = 'fn color(uv: vec2f) -> vec4f { return a(uv); }';

const SCENE = `struct Light { at: vec4f, toward: vec4f, color: vec4f }
struct View {
  matrix: mat4x4f, eye: vec4f, light: vec4f, color: vec4f, across: vec4f, up: vec4f, back: vec4f,
  // How many lights, how dark the shadows are, how strong its own light is, and how bright what is around is.
  more: vec4f, sun: mat4x4f, lights: array<Light, 8>, has_around: vec4f,
  // If this is what a mirror sees, and how high that lies.
  mirrored: vec4f,
}
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var shadow_map: texture_depth_2d;
@group(0) @binding(2) var shadow_sampler: sampler_comparison;
@group(0) @binding(3) var around: texture_2d<f32>;
@group(0) @binding(4) var around_sampler: sampler;
// The relief is how far it goes, and how bright its image is where it stays.
struct Stuff { color: vec4f, look: vec4f, relief: vec4f, mirror: vec4f }
@group(1) @binding(0) var image_sampler: sampler;
@group(1) @binding(1) var image: texture_2d<f32>;
@group(1) @binding(2) var<uniform> stuff: Stuff;
@group(1) @binding(3) var relief: texture_2d<f32>;
@group(1) @binding(4) var mirror_image: texture_2d<f32>;
fn raised(uv: vec2f) -> f32 {
  if stuff.relief.x == 0.0 { return 0.0; }
  // The corners of what goes far are wide apart, so they follow a softer image. Its small parts only turn the light.
  return (dot(textureSampleLevel(relief, image_sampler, vec2f(uv.x, 1.0 - uv.y), stuff.relief.z * 3.5).rgb,
    vec3f(0.3, 0.59, 0.11)) - stuff.relief.y) * stuff.relief.x;
}

struct Side {
  @builtin(position) at: vec4f, @location(0) place: vec3f, @location(1) normal: vec3f, @location(2) color: vec4f,
  @location(3) uv: vec2f, @location(4) own: vec3f, @location(5) @interpolate(flat) copy: f32 }
struct Shaped { at: vec3f, normal: vec3f }
fn shaped(at: vec3f, normal: vec3f, uv: vec2f) -> Shaped { return Shaped(at, normal); } // own
fn surfaced(side: Side, on_it: vec4f, normal: vec3f, mirrored: vec4f) -> vec4f { return vec4f(0.0); } // own
@vertex fn mesh_vertex(
  @location(0) at: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f,
  @location(3) where_to: vec4f, @location(4) scale: vec4f, @location(5) color: vec4f,
    @builtin(instance_index) copy: u32,
) -> Side {
  let it = shaped(at, normal, uv);
  let c = cos(where_to.w); let s = sin(where_to.w);
  let turn = mat3x3f(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  let place = turn * ((it.at + it.normal * raised(uv)) * scale.xyz) + where_to.xyz;
  return Side(view.matrix * vec4f(place, 1.0), place, turn * (it.normal / max(scale.xyz, vec3f(1e-5))),
    mix(vec4f(view.color.rgb, 1.0), color, scale.w), uv, at, f32(copy));
}
@vertex fn shadow_vertex(@location(0) at: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f,
  @location(3) where_to: vec4f, @location(4) scale: vec4f) -> @builtin(position) vec4f {
  let c = cos(where_to.w); let s = sin(where_to.w);
  let own = shaped(at, normal, uv); let it = (own.at + own.normal * raised(uv)) * scale.xyz;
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
  let edge = max(max(abs(uv.x - 0.5), abs(uv.y - 0.5)) * 2.0, it.z);
  return mix(1.0, sum / 16.0, view.more.y * (1.0 - smoothstep(0.88, 1.0, edge)));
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
  let h = normalize(v + l); let a = max(rough * rough, 0.002); let nh = max(dot(n, h), 0.0);
  let nl = max(dot(n, l), 0.0); let nv = max(dot(n, v), 1e-3);
  let d = nh * nh * (a * a - 1.0) + 1.0;
  let k = a * 0.5;
  let seen = 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
  // A small spot that is too bright would flicker, and a glow would make it huge.
  let bright = a * a / (d * d) * seen;
  return (f0 + (1.0 - f0) * pow(1.0 - max(dot(v, h), 0.0), 5.0)) * bright / (1.0 + bright / 10.0);
}
// The last one is what a mirror shows here, and how much of it.
fn lit(color: vec3f, place: vec3f, normal: vec3f, look: vec4f, mirrored: vec4f) -> vec3f {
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
  var all = matt * from_around(n, 1.0) * (0.35 + 1.3 * view.eye.w)
    + select(from_around(reflect(-to_eye, n), rough) * back, mirrored.rgb * min(back * mirrored.a, vec3f(1.0)),
    mirrored.a > 0.0);
  all += (matt + 3.14 * glossy(n, to_eye, view.light.xyz, rough, f0)) * max(dot(n, view.light.xyz), 0.0) * sunny;
  for (var i = 0; i < count; i++) {
    let it = ray(i, place);
    all += (matt + 3.14 * glossy(n, to_eye, it.way, rough, f0)) * it.color * max(dot(n, it.way), 0.0);
  }
  return all + color * look.z;
}
// What is far away takes the color of what is behind it.
fn foggy(color: vec3f, place: vec3f) -> vec3f {
  if view.has_around.z <= 0.0 { return color; }
  let gap = place - view.eye.xyz; let far = length(gap);
  let behind = select(view.back.rgb, from_around(gap / max(far, 1e-4), 0.4), view.has_around.y > 0.5);
  return mix(behind, color, exp(-max(far - view.has_around.w, 0.0) * view.has_around.z));
}
@fragment fn mesh_fragment(side: Side) -> @location(0) vec4f {
  // With no image, this one is clear and the color stays.
  let on_it = textureSample(image, image_sampler, vec2f(side.uv.x, 1.0 - side.uv.y));
  let own = mix(side.color.rgb, stuff.color.rgb, stuff.color.a);
  let clear = stuff.mirror.y;
  // What is see-through is as clear as its image, and has the image's color where that isn't.
  let color = select(own * (1.0 - on_it.a) + on_it.rgb, on_it.rgb / max(on_it.a, 1e-3), clear > 0.0);
  let shows = select(1.0, on_it.a * (1.0 - clear), clear > 0.0);
  var normal = normalize(side.normal);
  // How the relief leans, from what it is beside this pixel and below it.
  let s = dpdx(side.place); let t = dpdy(side.place); let uv = vec2f(side.uv.x, 1.0 - side.uv.y); let u = dpdx(uv);
  let v = dpdy(uv);
  if stuff.relief.x != 0.0 {
    let to_eye = normalize(view.eye.xyz - side.place); let face = cross(s, t);
    normal = select(-normal, normal, dot(normal, face) * dot(face, to_eye) > 0.0);
    let gray = vec3f(0.3, 0.59, 0.11);
    // At least as far apart as the image's own pixels are, or those would show as a grid from near by.
    let pixels = vec2f(textureDimensions(relief)); let p = u * max(1.0, 1.0 / max(length(u * pixels), 1e-4));
    let q = v * max(1.0, 1.0 / max(length(v * pixels), 1e-4));
    let right = dot(textureSampleGrad(relief, image_sampler, uv + p * 0.5, u, v).rgb
      - textureSampleGrad(relief, image_sampler, uv - p * 0.5, u, v).rgb, gray)
      * min(1.0, max(length(u * pixels), 1e-4));
    let below = dot(textureSampleGrad(relief, image_sampler, uv + q * 0.5, u, v).rgb
      - textureSampleGrad(relief, image_sampler, uv - q * 0.5, u, v).rgb, gray)
      * min(1.0, max(length(v * pixels), 1e-4));
    let a = cross(t, normal); let b = cross(normal, s); let size = dot(s, a);
    normal = normalize(abs(size) * normal - sign(size) * (right * a + below * b) * stuff.relief.x + normal * 1e-12);
    // What leans away from the eye would be lit from the other side.
    normal = normalize(normal + to_eye * max(0.06 - dot(normal, to_eye), 0.0));
  }
  var mirrored = vec4f(0.0);
  if stuff.relief.w > 0.0 {
    // It was filmed by the same camera, so it is at the same spot of the picture. Waves lean, and show what is beside
    // it.
    let up = select(-normal, normal, normal.y > 0.0) - vec3f(0.0, 1.0, 0.0);
    let seen = view.matrix * vec4f(side.place, 1.0);
    let spot = seen.xy / seen.w * vec2f(0.5, -0.5) + 0.5 + vec2f(dot(up, view.across.xyz),
      dot(up, cross(view.across.xyz, view.up.xyz)) * 1.6) * stuff.mirror.x * 0.5;
    mirrored = vec4f(textureSampleLevel(mirror_image, image_sampler, clamp(spot, vec2f(0.002), vec2f(0.998)), 0.0).rgb,
      stuff.relief.w);
  }
  if view.mirrored.x > 0.5 && side.place.y < view.mirrored.y { discard; }
  if HAS_OWN { return surfaced(side, on_it, normal, mirrored); }
  let shown = foggy(lit(color, side.place, normal, stuff.look, mirrored), side.place);
  return vec4f(shown * shows, shows);
}
struct Behind { @builtin(position) at: vec4f, @location(0) corner: vec2f }
@vertex fn around_vertex(@builtin(vertex_index) i: u32) -> Behind {
  let corner = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  return Behind(vec4f(corner, 1.0, 1.0), corner);
}
@fragment fn around_fragment(it: Behind) -> @location(0) vec4f {
  let way = normalize(view.across.xyz * it.corner.x * view.across.w + view.up.xyz * it.corner.y * view.up.w
    - cross(view.across.xyz, view.up.xyz));
  return vec4f(from_around(select(way, way * vec3f(1.0, -1.0, 1.0), view.mirrored.x > 0.5), 0.0), 1.0);
}

struct Dot {
  @builtin(position) at: vec4f, @location(0) from_middle: vec2f, @location(1) color: vec4f, @location(2) place: vec3f,
  @location(3) @interpolate(flat) long: f32 }
@vertex fn point_vertex(@builtin(vertex_index) i: u32, @location(0) at: vec4f, @location(1) color: vec4f,
  @location(2) speed: vec4f) -> Dot {
  let corner = vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0;
  // Along its way as it is seen from here, from where it was to where it is.
  let seen = vec2f(dot(speed.xyz, view.across.xyz), dot(speed.xyz, view.up.xyz)) * view.mirrored.z * 0.5;
  let r = at.w * view.color.w; let half = length(seen);
  if half > r * 0.05 {
    let way = (view.across.xyz * seen.x + view.up.xyz * seen.y) / half;
    let side = (view.up.xyz * seen.x - view.across.xyz * seen.y) / half;
    let place = at.xyz - way * half + way * corner.x * (half + r) + side * corner.y * r;
    return Dot(view.matrix * vec4f(place, 1.0), vec2f(corner.x * (half / r + 1.0), corner.y), color, place, half / r);
  }
  let place = at.xyz + (view.across.xyz * corner.x + view.up.xyz * corner.y) * at.w * view.color.w;
  return Dot(view.matrix * vec4f(place, 1.0), corner, color, place, 0.0);
}
@fragment fn glow_fragment(it: Dot) -> @location(0) vec4f {
  let far = length(vec2f(max(abs(it.from_middle.x) - it.long, 0.0), it.from_middle.y));
  let clear = select(1.0, exp(-max(length(it.place - view.eye.xyz) - view.has_around.w, 0.0) * view.has_around.z),
    view.has_around.z > 0.0);
  return vec4f(it.color.rgb * it.color.a * (1.0 - smoothstep(0.35, 1.0, far)) * clear, 0.0);
}
@fragment fn ball_fragment(it: Dot) -> @location(0) vec4f {
  let d = dot(it.from_middle, it.from_middle);
  if (d > 1.0) { discard; }
  let toward = cross(view.across.xyz, view.up.xyz);
  let normal = view.across.xyz * it.from_middle.x + view.up.xyz * it.from_middle.y + toward * sqrt(1.0 - d);
  return vec4f(foggy(lit(it.color.rgb * it.color.a, it.place, normal, vec4f(0.0), vec4f(0.0)), it.place), 1.0);
}`;

const SHOW = `${BRIGHTER}
@group(0) @binding(1) var smooth_sampler: sampler;
@group(0) @binding(2) var image: texture_2d<f32>;
@vertex fn vertex_main(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, 1.0 - f32(i & 2u) * 2.0, 0.0, 1.0);
}
struct Told { box: vec4f, peak: f32 }
@group(0) @binding(0) var<uniform> told: Told;
@fragment fn fragment_main(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let it = textureSampleLevel(image, smooth_sampler, (at.xy - told.box.xy) / told.box.zw, 0.0);
  let color = brighter(it.rgb, told.peak);
  return vec4f(color, clamp(max(it.a, max(color.r, max(color.g, color.b))), 0.0, 1.0));
}`;

/**
 * What a person's code for a mesh is drawn with: when it is solid, its two sides when it is not, and for its shadow.
 */
interface Surfaces {
  mesh: GPURenderPipeline;
  clearBacks: GPURenderPipeline;
  clear: GPURenderPipeline;
  shadow: GPURenderPipeline;
}
type Pipelines = GPURenderPipeline | GPUComputePipeline | Surfaces;
interface Kept {
  texture?: GPUTexture;
  view?: GPUTextureView;
  buffer?: GPUBuffer;
  room?: number;
  pipeline?: Pipelines | null;
  /** Whose pipeline it is, and what is wrong with it. */ node?: number;
  problem?: string;
  /** How often a filter has drawn it. */ drawn?: number;
}
export interface Memory {
  bytes(at: number, size: number): Uint8Array<ArrayBuffer>;
  floats(at: number, count: number): Float32Array;
}
export type OnPixels = (node: number, pixels: Uint8Array, columns: number, rows: number) => void;
export type OnPoints = (node: number, points: Uint8Array) => void;
/** What a point takes: 12 numbers. */
const POINT = 48;

/**
 * Pieces of a line, each a rectangle with round ends. told is the size of the image, how thick they are, and the glow.
 */
const LINES = `@group(0) @binding(0) var<uniform> told: vec4f;
struct Out {
  @builtin(position) at: vec4f, @location(0) place: vec2f, @location(1) @interpolate(flat) ends: vec4f,
  @location(2) @interpolate(flat) color: vec4f }
fn reach() -> f32 { return max(told.z * 0.5, 0.5 / told.y) + 3.0 / told.y; }
@vertex fn vertex_main(@builtin(vertex_index) i: u32, @location(0) ends: vec4f, @location(1) color: vec4f) -> Out {
  let corner = vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0; let gap = ends.zw - ends.xy; let far = length(gap);
  let way = select(vec2f(1.0, 0.0), gap / max(far, 1e-6), far > 1e-6); let out = reach() + told.w * 0.12;
  let place = (ends.xy + ends.zw) * 0.5 + way * corner.x * (far * 0.5 + out) + vec2f(-way.y, way.x) * corner.y * out;
  return Out(vec4f(place.x * told.y / told.x, place.y, 0.0, 1.0), place, ends, color);
}
@fragment fn fragment_main(it: Out) -> @location(0) vec4f {
  let gap = it.ends.zw - it.ends.xy; let from_start = it.place - it.ends.xy;
  let far = length(from_start - gap * clamp(dot(from_start, gap) / max(dot(gap, gap), 1e-12), 0.0, 1.0));
  // A line that is thinner than a pixel is as wide as one, and darker.
  let half = told.z * 0.5; let pixel = 2.0 / told.y; let thin = clamp(told.z / pixel, 0.0, 1.0);
  let line = (1.0 - smoothstep(max(half, pixel * 0.5) - pixel * 0.5, max(half, pixel * 0.5) + pixel * 0.5, far)) * thin;
  let edge = told.w * 0.12; let near = clamp(1.0 - max(far - half, 0.0) / max(edge, 1e-5), 0.0, 1.0);
  let glow = select(0.0, near * near * near * 0.45 * min(told.w, 1.0), edge > 0.0);
  let all = max(line, glow);
  return vec4f(it.color.rgb * all, all) * it.color.a;
}`;

/** A flat shape at each point. */
const STAMPS = `struct Told {
  size: f32, sides: f32, turn: f32, way: f32, adds: f32, inner: f32, outer: f32, own: f32, r: f32, g: f32, b: f32,
  zoom: f32, spin: f32, line: f32, line_r: f32, line_g: f32, line_b: f32, line_opacity: f32, width: f32, height: f32,
  has_image: f32 }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var image_sampler: sampler;
@group(0) @binding(2) var image: texture_2d<f32>;
struct Out {
  @builtin(position) at: vec4f, @location(0) from_middle: vec2f, @location(1) @interpolate(flat) color: vec4f,
  @location(2) @interpolate(flat) size_and_turn: vec2f }
@vertex fn vertex_main(@builtin(vertex_index) i: u32, @location(0) at: vec4f, @location(1) color: vec4f,
  @location(2) speed: vec4f) -> Out {
  let corner = vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0; let r = max(at.w * told.size, 0.0);
  let out = corner * (r + told.line + 4.0 / told.height);
  let turn = radians(told.turn) + select(0.0, atan2(speed.y, speed.x), told.way > 0.5 && dot(speed.xy, speed.xy) > 0.0);
  return Out(vec4f((at.x + out.x) * told.height / told.width, at.y + out.y, 0.0, 1.0), out, color, vec2f(r, turn));
}
@fragment fn fragment_main(it: Out) -> @location(0) vec4f {
  let r = it.size_and_turn.x; let part = 6.2831853 / max(round(told.sides), 3.0);
  let around = atan2(it.from_middle.y, it.from_middle.x) - it.size_and_turn.y; let far = length(it.from_middle);
  // How far out it is, on the way to the middle of the nearest side.
  let f = around - part * (floor(around / part) + 0.5); let side = r * cos(part * 0.5); let out = far * cos(f);
  let pixel = 2.0 / told.height;
  let inside = clamp((side - out) / pixel + 0.5, 0.0, 1.0); let t = clamp(out / max(side, 1e-6), 0.0, 1.0);
  var color = mix(it.color.rgb, select(it.color.rgb, vec3f(told.r, told.g, told.b), told.own > 0.5), t);
  var clear = it.color.a * mix(told.inner, told.outer, t);
  // All of the image around the middle, larger with the zoom.
  let turn = it.size_and_turn.y - radians(told.spin);
  let p = it.from_middle / max(r, 1e-6) * 0.5 / max(told.zoom, 0.01);
  let q = vec2f(p.x * cos(turn) + p.y * sin(turn), p.y * cos(turn) - p.x * sin(turn));
  let seen = textureSampleLevel(image, image_sampler, vec2f(q.x * told.height / told.width, -q.y) + 0.5, 0.0);
  if (told.has_image > 0.5) { color *= seen.rgb; clear *= seen.a; }
  let edge = clamp((told.line * 0.5 - abs(out - side)) / pixel + 0.5, 0.0, 1.0)
    * select(0.0, told.line_opacity * min(it.color.a * 4.0, 1.0), told.line > 0.0);
  let body = vec4f(color, 1.0) * clear * inside;
  let all = vec4f(told.line_r, told.line_g, told.line_b, 1.0) * edge + body * (1.0 - edge);
  return vec4f(all.rgb, all.a * (1.0 - told.adds));
}`;

/**
 * Makes an image half as large and softer, for what is around a scene. It goes around from the right side to the left
 * one.
 */
const SOFTER = `fn color(uv: vec2f) -> vec4f {
  var sum = vec4f(0.0); let step = 1.2 / vec2f(textureDimensions(image_a));
  for (var i = 0; i < 9; i++) {
    let at = uv + (vec2f(f32(i % 3), f32(i / 3)) - 1.0) * step;
    sum += a(vec2f(fract(at.x), clamp(at.y, 0.0, 1.0)));
  }
  return sum / 9.0;
}`;
/** Makes an image half as large, for what goes on and on into the distance. */
const HALF = 'fn color(uv: vec2f) -> vec4f { return a(uv); }';
const AROUND: [number, number] = [512, 256];
const AROUND_LEVELS = 7;
const SHADOW = 2048;

/** What a buffer is for, by the numbers that `gpu.rt` has for it. */
const usageOf = (kind: number) =>
  [
    GPUBufferUsage.VERTEX,
    GPUBufferUsage.INDEX,
    GPUBufferUsage.STORAGE,
    GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_SRC,
  ][kind];
const SLOT = 256;
const SLOTS = 4096;
/** What the numbers of a scene take: 164 of them. */
const VIEW_SLOTS = 3;
interface Draw {
  vertices: number;
  indices: number;
  count: number;
  copies: number;
  howMany: number;
  image: number;
  stuff: Float32Array;
  raisedBy: number;
  mirrors: number;
  shaded?: { code: number; images: [number, number]; heard: number; numbers: Float32Array };
}

export class Gpu {
  readonly device: GPUDevice;
  readonly canvasFormat = navigator.gpu.getPreferredCanvasFormat();
  time = 0;
  private kept: (Kept | null)[] = [null];
  private free: number[] = [];
  private encoder: GPUCommandEncoder | null = null;
  /** The scene that the engine is telling about. */
  private scene: {
    target: number;
    numbers: Float32Array;
    around: number;
    meshes: Draw[];
    points: { buffer: number; count: number; adds: boolean } | null;
  } | null = null;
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
  /** For a person's own code: images from four images and three signals, and points. */
  private shaderLayout: GPUBindGroupLayout;
  private pointsLayout: GPUBindGroupLayout;
  private nothing: GPUBuffer;
  private linePipeline: GPURenderPipeline;
  private stampPipeline: GPURenderPipeline;
  private working = new Map<number, Pipelines>();
  /** For a person's own code on a mesh. */
  private ownLayout: GPUBindGroupLayout;
  private surfacesOf: (module: GPUShaderModule) => Surfaces;
  /** Canvases that can be brighter than white, and what draws on them. */
  private wide = new WeakSet<GPUCanvasContext>();
  private widePipeline: GPURenderPipeline;
  private copyPipeline: GPURenderPipeline;
  private readPipeline: GPURenderPipeline;
  private fitPipeline: GPURenderPipeline;
  private showPipeline: GPURenderPipeline;
  private viewLayout: GPUBindGroupLayout;
  private imageLayout: GPUBindGroupLayout;
  private imageSampler: GPUSampler;
  private tileSampler: GPUSampler;
  private half: GPURenderPipeline;
  private tiled = new Map<
    number,
    { whole: GPUTextureView; levels: GPUTextureView[]; size: [number, number]; drawn: number }
  >();
  private scenes: Record<'mesh' | 'clearBacks' | 'clear' | 'glow' | 'ball' | 'around', GPURenderPipeline>;
  private surfaces = new Map<string, { color: GPUTextureView; depth: GPUTextureView }>();
  private reads = new Map<number, Promise<void>>();
  /** Code of nodes that the browser is still checking. */
  private checks = new Set<Promise<void>>();
  /** Goes up with each project that is opened. */
  private project = 0;
  private afterSubmit: (() => void)[] = [];

  constructor(
    device: GPUDevice,
    private onProblem: (node: number, text: string) => void,
    private onPixels: OnPixels,
    private onPoints: OnPoints,
  ) {
    this.device = device;
    this.uniforms = device.createBuffer({
      size: SLOT * SLOTS,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { hasDynamicOffset: true, minBindingSize: SLOT } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      ],
    });
    this.whole = device.createPipelineLayout({ bindGroupLayouts: [this.layout] });
    const picture = (binding: number, visibility: number): GPUBindGroupLayoutEntry => ({
      binding,
      visibility,
      texture: {},
    });
    const list = (
      binding: number,
      visibility: number,
      type: GPUBufferBindingType = 'read-only-storage',
    ): GPUBindGroupLayoutEntry => ({ binding, visibility, buffer: { type } });
    const { FRAGMENT, COMPUTE } = GPUShaderStage;
    this.shaderLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: FRAGMENT, buffer: { hasDynamicOffset: true, minBindingSize: SLOT } },
        { binding: 1, visibility: FRAGMENT, sampler: {} },
        ...[2, 3, 4, 5].map((it) => picture(it, FRAGMENT)),
        list(6, FRAGMENT),
      ],
    });
    this.pointsLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: COMPUTE, buffer: { hasDynamicOffset: true, minBindingSize: SLOT } },
        { binding: 1, visibility: COMPUTE, sampler: {} },
        picture(2, COMPUTE),
        list(3, COMPUTE),
        list(4, COMPUTE, 'storage'),
        list(5, COMPUTE),
        list(6, COMPUTE),
      ],
    });
    const lineModule = device.createShaderModule({ code: LINES });
    const most: GPUBlendComponent = { operation: 'max', srcFactor: 'one', dstFactor: 'one' };
    this.linePipeline = device.createRenderPipeline({
      layout: 'auto',
      primitive: { topology: 'triangle-strip' },
      fragment: {
        module: lineModule,
        entryPoint: 'fragment_main',
        targets: [{ format: FORMAT, blend: { color: most, alpha: most } }],
      },
      vertex: {
        module: lineModule,
        entryPoint: 'vertex_main',
        buffers: [
          {
            arrayStride: 32,
            stepMode: 'instance',
            attributes: [0, 1].map((it) => ({ shaderLocation: it, offset: it * 16, format: 'float32x4' as const })),
          },
        ],
      },
    });
    const stampModule = device.createShaderModule({ code: STAMPS });
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
    this.stampPipeline = device.createRenderPipeline({
      layout: 'auto',
      primitive: { topology: 'triangle-strip' },
      fragment: {
        module: stampModule,
        entryPoint: 'fragment_main',
        targets: [{ format: FORMAT, blend: { color: over, alpha: over } }],
      },
      vertex: {
        module: stampModule,
        entryPoint: 'vertex_main',
        buffers: [
          {
            arrayStride: POINT,
            stepMode: 'instance',
            attributes: [0, 1, 2].map((it) => ({ shaderLocation: it, offset: it * 16, format: 'float32x4' as const })),
          },
        ],
      },
    });
    this.nothing = device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.blank = device
      .createTexture({ size: [1, 1], format: FORMAT, usage: GPUTextureUsage.TEXTURE_BINDING })
      .createView();
    this.copyPipeline = this.filterPipeline(COPY, FORMAT);
    this.fitPipeline = this.filterPipeline(FIT, FORMAT);
    this.readPipeline = this.filterPipeline(COPY, 'rgba8unorm');
    const show = device.createShaderModule({ code: SHOW });
    [this.showPipeline, this.widePipeline] = [this.canvasFormat, FORMAT].map((format) =>
      device.createRenderPipeline({
        layout: this.whole,
        vertex: { module: show },
        fragment: { module: show, targets: [{ format }] },
      }),
    );

    const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    const numbers = { hasDynamicOffset: true, minBindingSize: SLOT };
    const view = { binding: 0, visibility: both, buffer: { ...numbers, minBindingSize: SLOT * VIEW_SLOTS } };
    this.shadowLayout = device.createBindGroupLayout({ entries: [view] });
    this.viewLayout = device.createBindGroupLayout({
      entries: [
        view,
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      ],
    });
    this.imageLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: both, sampler: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: both, buffer: numbers },
        { binding: 3, visibility: both, texture: {} },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      ],
    });
    this.noShadow = this.depthMap(1);
    this.shadowSampler = device.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' });
    this.aroundSampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      addressModeU: 'repeat',
    });
    this.softer = this.filterPipeline(SOFTER, FORMAT);
    this.imageSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat' });
    this.tileSampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      maxAnisotropy: 8,
      addressModeU: 'mirror-repeat',
      addressModeV: 'mirror-repeat',
    });
    this.half = this.filterPipeline(HALF, FORMAT);
    const module = device.createShaderModule({ code: `const HAS_OWN = false;\n${SCENE}` });
    this.ownLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: both, buffer: numbers },
        { binding: 1, visibility: both, sampler: {} },
        { binding: 2, visibility: both, texture: {} },
        { binding: 3, visibility: both, texture: {} },
        { binding: 4, visibility: both, buffer: { type: 'read-only-storage' } },
      ],
    });
    const four = (shaderLocation: number, offset: number): GPUVertexAttribute => ({
      shaderLocation,
      offset,
      format: 'float32x4',
    });
    const scene = (
      vertex: string,
      fragment: string,
      buffers: GPUVertexBufferLayout[],
      solid: boolean,
      over: GPUBlendFactor = 'one',
      cullMode: GPUCullMode = 'none',
      own?: GPUShaderModule,
    ) =>
      device.createRenderPipeline({
        layout: device.createPipelineLayout({
          bindGroupLayouts:
            vertex === 'mesh_vertex'
              ? [this.viewLayout, this.imageLayout, ...(own ? [this.ownLayout] : [])]
              : [this.viewLayout],
        }),
        vertex: { module: own ?? module, entryPoint: vertex, buffers },
        fragment: {
          module: own ?? module,
          entryPoint: fragment,
          targets: [
            {
              format: FORMAT,
              blend:
                solid || vertex === 'around_vertex'
                  ? undefined
                  : { color: { srcFactor: 'one', dstFactor: over }, alpha: { srcFactor: 'one', dstFactor: over } },
            },
          ],
        },
        primitive: { topology: vertex === 'point_vertex' ? 'triangle-strip' : 'triangle-list', cullMode },
        depthStencil: {
          format: 'depth24plus',
          depthCompare: vertex === 'around_vertex' ? 'less-equal' : 'less',
          depthWriteEnabled: solid,
        },
        multisample: { count: 4 },
      });
    const points: GPUVertexBufferLayout[] = [
      { arrayStride: 48, stepMode: 'instance', attributes: [four(0, 0), four(1, 16), four(2, 32)] },
    ];
    const meshes: GPUVertexBufferLayout[] = [
      {
        arrayStride: 32,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x3' },
          { shaderLocation: 2, offset: 24, format: 'float32x2' },
        ],
      },
      { arrayStride: 48, stepMode: 'instance', attributes: [four(3, 0), four(4, 16), four(5, 32)] },
    ];
    const shadow = (own?: GPUShaderModule) =>
      device.createRenderPipeline({
        layout: device.createPipelineLayout({
          bindGroupLayouts: [this.shadowLayout, this.imageLayout, ...(own ? [this.ownLayout] : [])],
        }),
        vertex: { module: own ?? module, entryPoint: 'shadow_vertex', buffers: meshes },
        primitive: { topology: 'triangle-list' },
        depthStencil: {
          format: 'depth32float',
          depthCompare: 'less',
          depthWriteEnabled: true,
          depthBias: 1,
          depthBiasSlopeScale: 1.5,
        },
      });
    this.shadowPipeline = shadow();
    this.surfacesOf = (own) => ({
      mesh: scene('mesh_vertex', 'mesh_fragment', meshes, true, 'one', 'none', own),
      clearBacks: scene('mesh_vertex', 'mesh_fragment', meshes, false, 'one-minus-src-alpha', 'front', own),
      clear: scene('mesh_vertex', 'mesh_fragment', meshes, false, 'one-minus-src-alpha', 'back', own),
      shadow: shadow(own),
    });
    this.scenes = {
      mesh: scene('mesh_vertex', 'mesh_fragment', meshes, true),
      clearBacks: scene('mesh_vertex', 'mesh_fragment', meshes, false, 'one-minus-src-alpha', 'front'),
      clear: scene('mesh_vertex', 'mesh_fragment', meshes, false, 'one-minus-src-alpha', 'back'),
      around: scene('around_vertex', 'around_fragment', [], false),
      glow: scene('point_vertex', 'glow_fragment', points, false),
      ball: scene('point_vertex', 'ball_fragment', points, true),
    };
  }

  private depthMap(size: number) {
    return this.device
      .createTexture({
        size: [size, size],
        format: 'depth32float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      })
      .createView();
  }

  /** An image of all that is around a scene, softer from level to level, for what is rough. */
  private softened(image: GPUTextureView) {
    if (!this.aroundLevels) {
      const texture = this.device.createTexture({
        size: AROUND,
        format: FORMAT,
        mipLevelCount: AROUND_LEVELS,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      this.aroundLevels = {
        whole: texture.createView(),
        levels: Array.from({ length: AROUND_LEVELS }, (_, i) =>
          texture.createView({ baseMipLevel: i, mipLevelCount: 1 }),
        ),
      };
    }
    const { whole, levels } = this.aroundLevels;
    levels.forEach((level, i) =>
      this.filter(
        level,
        [AROUND[0] >> i, AROUND[1] >> i],
        i ? this.softer : this.copyPipeline,
        i ? levels[i - 1] : image,
        0,
        [],
      ),
    );
    return whole;
  }

  /** An image with smaller ones of it, for a mesh that goes far away. Without those it would flicker there. */
  private withLevels(number: number) {
    const kept = this.kept[number];
    const from = kept?.texture;
    if (!from) return this.blank;
    let it = this.tiled.get(number);
    if (!it || it.size[0] !== from.width || it.size[1] !== from.height) {
      const size: [number, number] = [from.width, from.height];
      const mipLevelCount = Math.max(1, Math.min(7, Math.floor(Math.log2(Math.min(...size)))));
      const texture = this.device.createTexture({
        size,
        format: FORMAT,
        mipLevelCount,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      it = {
        whole: texture.createView(),
        size,
        drawn: -1,
        levels: Array.from({ length: mipLevelCount }, (_, i) =>
          texture.createView({ baseMipLevel: i, mipLevelCount: 1 }),
        ),
      };
      this.tiled.set(number, it);
    }
    const { whole, levels, size } = it;
    // Only a picture that a filter drew says when that was.
    if (kept.drawn && it.drawn === kept.drawn) return whole;
    it.drawn = kept.drawn ?? -1;
    levels.forEach((level, i) =>
      this.filter(
        level,
        [Math.max(1, size[0] >> i), Math.max(1, size[1] >> i)],
        i ? this.half : this.copyPipeline,
        i ? levels[i - 1] : number,
        0,
        [],
      ),
    );
    return whole;
  }

  /** Draws the scene that the engine told about: what its light sees, for the shadows, and then the picture. */
  private film() {
    const { target, numbers, around, meshes, points } = this.scene!;
    const it = this.kept[target]!;
    const { width, height } = it.texture!;
    this.scene = null;
    const key = `${width} ${height}`;
    let surface = this.surfaces.get(key);
    if (!surface) {
      if (this.surfaces.size > 6) this.surfaces.clear();
      const make = (format: GPUTextureFormat) =>
        this.device
          .createTexture({ size: [width, height], format, sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT })
          .createView();
      this.surfaces.set(key, (surface = { color: make(FORMAT), depth: make('depth24plus') }));
    }
    const image = this.kept[around]?.view;
    const soft = image && this.softened(image);
    const hasShadows = numbers[41] > 0 && meshes.length > 0;
    // All numbers get their places first, as running out of them would end the pass.
    if (this.slot + VIEW_SLOTS + meshes.length * 2 + 40 > SLOTS) this.submit();
    const buffer = (slots: number) => ({ buffer: this.uniforms, size: SLOT * slots });
    const offset = this.uniform((to) => to.set(numbers), VIEW_SLOTS);
    const draw = (pass: GPURenderPassEncoder, { vertices, indices, count, copies, howMany }: Draw) => {
      pass.setVertexBuffer(0, this.kept[vertices]!.buffer!);
      pass.setVertexBuffer(1, this.kept[copies]!.buffer!);
      pass.setIndexBuffer(this.kept[indices]!.buffer!, 'uint32');
      pass.drawIndexed(count, howMany);
    };
    // What each mesh has on it. This also draws, so it comes before the passes.
    const groups = new Map<string, GPUBindGroup>();
    const withLevels = new Map<number, GPUTextureView>();
    const placed = meshes.map((it) => {
      const tiles = it.stuff[10] > 0.5;
      const key = `${it.image} ${it.raisedBy} ${it.mirrors} ${tiles}`;
      const viewed = (number: number) => {
        if (!tiles || !this.kept[number]?.view) return this.kept[number]?.view ?? this.blank;
        if (!withLevels.has(number)) withLevels.set(number, this.withLevels(number));
        return withLevels.get(number)!;
      };
      let group = groups.get(key);
      if (!group)
        groups.set(
          key,
          (group = this.device.createBindGroup({
            layout: this.imageLayout,
            entries: [
              { binding: 0, resource: tiles ? this.tileSampler : this.imageSampler },
              { binding: 1, resource: viewed(it.image) },
              { binding: 2, resource: buffer(1) },
              { binding: 3, resource: viewed(it.raisedBy) },
              { binding: 4, resource: this.kept[it.mirrors]?.view ?? this.blank },
            ],
          })),
        );
      // While its code is still being checked, it looks as it would without.
      const own = it.shaded && (this.kept[it.shaded.code]?.pipeline as Surfaces | null | undefined);
      const mine = own && {
        group: this.device.createBindGroup({
          layout: this.ownLayout,
          entries: [
            { binding: 0, resource: buffer(1) },
            { binding: 1, resource: this.tileSampler },
            ...it.shaded!.images.map((image, i) => ({
              binding: 2 + i,
              resource: this.kept[image]?.view ?? this.blank,
            })),
            { binding: 4, resource: { buffer: this.kept[it.shaded!.heard]!.buffer! } },
          ],
        }),
        at: this.uniform((to) => {
          to[0] = this.time;
          to[2] = width / height;
          to.set(it.shaded!.numbers, 4);
        }),
      };
      // Without its image, there is no relief.
      return {
        it,
        group,
        own,
        mine,
        at: this.uniform((to) => {
          to.set(it.stuff);
          if (!this.kept[it.raisedBy]?.view) to[8] = 0;
          if (!this.kept[it.mirrors]?.view) to[11] = 0;
        }),
      };
    });
    if (hasShadows) {
      this.shadow ??= this.depthMap(SHADOW);
      const pass = this.commands().beginRenderPass({
        colorAttachments: [],
        depthStencilAttachment: { view: this.shadow, depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 1 },
      });
      pass.setPipeline(this.shadowPipeline);
      let now = this.shadowPipeline;
      pass.setBindGroup(
        0,
        this.device.createBindGroup({
          layout: this.shadowLayout,
          entries: [{ binding: 0, resource: buffer(VIEW_SLOTS) }],
        }),
        [offset],
      );
      // What glows makes no shadow, such as the bulb of a lamp.
      for (const { it, group, at, own, mine } of placed) {
        if (it.stuff[6] || it.stuff[13]) continue;
        if (now !== (own?.shadow ?? this.shadowPipeline)) pass.setPipeline((now = own?.shadow ?? this.shadowPipeline));
        if (mine) pass.setBindGroup(2, mine.group, [mine.at]);
        pass.setBindGroup(1, group, [at]);
        draw(pass, it);
      }
      pass.end();
    }
    const [r, g, b, a] = numbers.subarray(36, 40);
    const pass = this.commands().beginRenderPass({
      colorAttachments: [
        {
          view: surface.color,
          resolveTarget: it.view!,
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
    pass.setBindGroup(
      0,
      this.device.createBindGroup({
        layout: this.viewLayout,
        entries: [
          { binding: 0, resource: buffer(VIEW_SLOTS) },
          { binding: 1, resource: hasShadows ? this.shadow! : this.noShadow },
          { binding: 2, resource: this.shadowSampler },
          { binding: 3, resource: soft ?? this.blank },
          { binding: 4, resource: this.aroundSampler },
        ],
      }),
      [offset],
    );
    let now: GPURenderPipeline | null = null;
    for (const { it, group, at, own, mine } of placed) {
      if (it.stuff[13] > 0) continue;
      if (now !== (own ?? this.scenes).mesh) pass.setPipeline((now = (own ?? this.scenes).mesh));
      if (mine) pass.setBindGroup(2, mine.group, [mine.at]);
      pass.setBindGroup(1, group, [at]);
      draw(pass, it);
    }
    if (numbers[157] > 0.5) {
      pass.setPipeline(this.scenes.around);
      pass.draw(3);
    }
    // What is see-through comes after all that may be behind it.
    const clear = placed.filter(({ it }) => it.stuff[13] > 0);
    for (const { it, group, at, own, mine } of clear) {
      if (mine) pass.setBindGroup(2, mine.group, [mine.at]);
      pass.setBindGroup(1, group, [at]);
      // The side that is turned away is behind the other one.
      for (const side of [(own ?? this.scenes).clearBacks, (own ?? this.scenes).clear]) {
        pass.setPipeline(side);
        draw(pass, it);
      }
    }
    if (points) {
      pass.setPipeline(points.adds ? this.scenes.glow : this.scenes.ball);
      pass.setVertexBuffer(0, this.kept[points.buffer]!.buffer!);
      pass.draw(4, points.count);
    }
    pass.end();
  }

  private filterPipeline(
    code: string,
    format: GPUTextureFormat,
    module = this.device.createShaderModule({ code: PRELUDE + code }),
    layout = this.whole,
  ) {
    return this.device.createRenderPipeline({
      layout,
      vertex: { module, entryPoint: 'vertex_main' },
      fragment: { module, entryPoint: 'fragment_main', targets: [{ format }] },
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
  /** A texture for something else that draws with this device, once all that goes into it is on its way. */
  textureOf(number: number) {
    this.submit();
    return this.kept[number]!.texture!;
  }
  viewOf(number: number) {
    return this.kept[number]!.view!;
  }
  drop(number: number) {
    this.tiled.delete(number);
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

  filter(
    target: GPUTextureView,
    size: [number, number],
    pipeline: GPURenderPipeline,
    a: number | GPUTextureView,
    b: number,
    numbers: ArrayLike<number>,
    part?: [number, number, number, number],
  ) {
    const offset = this.uniform((to) => {
      to.set([this.time, size[0] / size[1], size[0], size[1]]);
      for (let i = 0; i < Math.min(numbers.length, 60); i++) to[4 + i] = numbers[i];
    });
    const group = this.device.createBindGroup({
      layout: this.layout,
      entries: [
        { binding: 0, resource: { buffer: this.uniforms, size: SLOT } },
        { binding: 1, resource: this.sampler },
        { binding: 2, resource: typeof a === 'number' ? (this.kept[a]?.view ?? this.blank) : a },
        { binding: 3, resource: this.kept[b]?.view ?? this.blank },
      ],
    });
    const pass = this.commands().beginRenderPass({
      colorAttachments: [{ view: target, loadOp: part ? 'load' : 'clear', storeOp: 'store' }],
    });
    if (part) pass.setViewport(...part, 0, 1);
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group, [offset]);
    pass.draw(3);
    pass.end();
  }

  /** Code of a node, which the browser checks while the last code that worked goes on. */
  private codeOf(
    node: number,
    code: string,
    linesBefore: number,
    make: (module: GPUShaderModule) => Pipelines,
  ): number {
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

  /**
   * Shows a texture on a canvas, over all of it. `peak` is how many times as bright as white it can get, if the canvas
   * can.
   */
  show(number: number, context: GPUCanvasContext, peak = 1) {
    const { width, height } = context.canvas;
    const target = context.getCurrentTexture().createView();
    // A canvas may be wider or higher than the picture, which then keeps its shape in the middle of it.
    const picture = this.kept[number]?.texture;
    const scale = picture ? Math.min(width / picture.width, height / picture.height) : 1;
    let [w, h] = picture ? [picture.width * scale, picture.height * scale] : [width, height];
    if (Math.abs(w - width) <= 2 && Math.abs(h - height) <= 2) [w, h] = [width, height];
    const isWide = this.wide.has(context);
    const box = [(width - w) / 2, (height - h) / 2, w, h] as const;
    const offset = this.uniform((to) => {
      to.set(box);
      to[4] = isWide ? peak : 1;
    });
    const pass = this.commands().beginRenderPass({
      colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }],
    });
    if (this.kept[number]?.view) {
      pass.setViewport(...box, 0, 1);
      pass.setPipeline(isWide ? this.widePipeline : this.showPipeline);
      pass.setBindGroup(
        0,
        this.device.createBindGroup({
          layout: this.layout,
          entries: [
            { binding: 0, resource: { buffer: this.uniforms, size: SLOT } },
            { binding: 1, resource: this.sampler },
            { binding: 2, resource: this.kept[number]!.view! },
            { binding: 3, resource: this.blank },
          ],
        }),
        [offset],
      );
      pass.draw(3);
    }
    pass.end();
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

  /** The functions that the engine imports. */
  imports(memory: Memory) {
    const text = (at: number, size: number) => new TextDecoder().decode(memory.bytes(at, size).slice());
    const sizeOf = (it: Kept): [number, number] => [it.texture!.width, it.texture!.height];
    const write = (it: Kept, from: number, size: number) =>
      size && this.device.queue.writeBuffer(it.buffer!, 0, memory.bytes(from, size));
    const makeBuffer = (usage: number, size: number): Kept => {
      // In powers of two, so that one that was let go of fits again: a mesh that changes needs new ones each frame.
      const room = Math.max(256, 2 ** Math.ceil(Math.log2(size)));
      const full = usage | GPUBufferUsage.COPY_DST;
      return {
        buffer: this.spare.get(`${full} ${room}`)?.pop() ?? this.device.createBuffer({ size: room, usage: full }),
        room,
      };
    };

    return {
      gpu_texture: (width: number, height: number) => this.makeTexture(width, height),
      gpu_buffer: (kind: number, from: number, size: number) => {
        const it = makeBuffer(usageOf(kind), size);
        write(it, from, size);
        return this.keep(it);
      },
      gpu_write: (number: number, from: number, size: number) => {
        let it = this.kept[number]!;
        if (it.room! < size) {
          this.unused.push(it.buffer!);
          it = this.kept[number] = makeBuffer(it.buffer!.usage, size * 1.5);
        }
        write(it, from, size);
        return number;
      },
      gpu_free: (number: number) => this.drop(number),
      gpu_pipeline: (node: number, at: number, size: number) =>
        this.codeOf(node, PRELUDE + text(at, size), PRELUDE_LINES, (module) => this.filterPipeline('', FORMAT, module)),
      gpu_code: (node: number, what: number, at: number, size: number) => {
        if (what === 3) {
          const { code, before } = surfaceCode(`const HAS_OWN = true;\n${SCENE}`, text(at, size));
          return this.codeOf(node, code, before, (module) => this.surfacesOf(module));
        }
        const { code, before } = what === 2 ? pointCode(text(at, size)) : shaderCode(PRELUDE, text(at, size));
        const layout = this.device.createPipelineLayout({
          bindGroupLayouts: [what === 2 ? this.pointsLayout : this.shaderLayout],
        });
        return this.codeOf(node, code, before, (module) =>
          what === 2
            ? this.device.createComputePipeline({ layout, compute: { module, entryPoint: 'points_main' } })
            : this.filterPipeline('', FORMAT, module, layout),
        );
      },
      gpu_shade: (target: number, code: number, pictures: number, heard: number, at: number, count: number) => {
        const it = this.kept[target]!;
        const pipeline = this.kept[code]?.pipeline as GPURenderPipeline | null | undefined;
        if (!pipeline) return 0;
        const numbers = memory.floats(at, count);
        const offset = this.uniform((to) => {
          to.set([this.time, it.texture!.width / it.texture!.height, it.texture!.width, it.texture!.height]);
          to.set(numbers, 4);
        });
        const images = [...new Uint32Array(memory.bytes(pictures, 16).slice().buffer)];
        const group = this.device.createBindGroup({
          layout: this.shaderLayout,
          entries: [
            { binding: 0, resource: { buffer: this.uniforms, size: SLOT } },
            { binding: 1, resource: this.sampler },
            ...images.map((image, i) => ({ binding: 2 + i, resource: this.kept[image]?.view ?? this.blank })),
            { binding: 6, resource: { buffer: this.kept[heard]!.buffer! } },
          ],
        });
        const pass = this.commands().beginRenderPass({
          colorAttachments: [{ view: it.view!, loadOp: 'clear', storeOp: 'store' }],
        });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group, [offset]);
        pass.draw(3);
        pass.end();
        it.drawn = (it.drawn ?? 0) + 1;
        return 1;
      },
      gpu_move: (code: number, buffers: number, count: number, picture: number, at: number, howMany: number) => {
        const pipeline = this.kept[code]?.pipeline as GPUComputePipeline | null | undefined;
        if (!pipeline) return 0;
        const numbers = memory.floats(at, howMany);
        const offset = this.uniform((to) => to.set(numbers));
        const [old, next, coming, heard] = [...new Uint32Array(memory.bytes(buffers, 16).slice().buffer)].map(
          (it) => this.kept[it]?.buffer ?? this.nothing,
        );
        const pass = this.commands().beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(
          0,
          this.device.createBindGroup({
            layout: this.pointsLayout,
            entries: [
              { binding: 0, resource: { buffer: this.uniforms, size: SLOT } },
              { binding: 1, resource: this.sampler },
              { binding: 2, resource: this.kept[picture]?.view ?? this.blank },
              ...[old, next, coming, heard].map((buffer, i) => ({ binding: 3 + i, resource: { buffer } })),
            ],
          }),
          [offset],
        );
        pass.dispatchWorkgroups(Math.ceil(count / 64));
        pass.end();
        return 1;
      },
      gpu_lines: (target: number, pieces: number, count: number, width: number, glow: number) => {
        const it = this.kept[target]!;
        const pass = this.commands().beginRenderPass({
          colorAttachments: [{ view: it.view!, loadOp: 'clear', storeOp: 'store' }],
        });
        if (count) {
          const offset = this.uniform((to) => to.set([it.texture!.width, it.texture!.height, width, glow]));
          pass.setPipeline(this.linePipeline);
          pass.setBindGroup(
            0,
            this.device.createBindGroup({
              layout: this.linePipeline.getBindGroupLayout(0),
              entries: [{ binding: 0, resource: { buffer: this.uniforms, offset, size: 16 } }],
            }),
          );
          pass.setVertexBuffer(0, this.kept[pieces]!.buffer!);
          pass.draw(4, count);
        }
        pass.end();
        it.drawn = (it.drawn ?? 0) + 1;
      },
      gpu_stamps: (target: number, points: number, count: number, image: number, at: number, howMany: number) => {
        const it = this.kept[target]!;
        const numbers = memory.floats(at, howMany);
        const pass = this.commands().beginRenderPass({
          colorAttachments: [{ view: it.view!, loadOp: 'clear', storeOp: 'store' }],
        });
        if (count) {
          const offset = this.uniform((to) => {
            to.set(numbers);
            to.set([it.texture!.width, it.texture!.height, this.kept[image] ? 1 : 0], howMany);
          });
          pass.setPipeline(this.stampPipeline);
          pass.setBindGroup(
            0,
            this.device.createBindGroup({
              layout: this.stampPipeline.getBindGroupLayout(0),
              entries: [
                { binding: 0, resource: { buffer: this.uniforms, offset, size: 96 } },
                { binding: 1, resource: this.imageSampler },
                { binding: 2, resource: this.kept[image]?.view ?? this.blank },
              ],
            }),
          );
          pass.setVertexBuffer(0, this.kept[points]!.buffer!);
          pass.draw(4, count);
        }
        pass.end();
        it.drawn = (it.drawn ?? 0) + 1;
      },
      gpu_room: (kind: number, size: number) => this.keep(makeBuffer(usageOf(kind), size)),
      gpu_read_points: (number: number, node: number, count: number) => {
        // Pixels of a node have its own number here.
        if (this.reads.has(-node) || !this.kept[number]) return;
        const size = count * POINT;
        const buffer = this.device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        this.commands().copyBufferToBuffer(this.kept[number]!.buffer!, 0, buffer, 0, size);
        this.readLater(
          -node,
          buffer,
          (all) => this.onPoints(node, all),
          () => buffer.destroy(),
        );
      },
      gpu_filter: (target: number, pipeline: number, a: number, b: number, at: number, count: number) => {
        const it = this.kept[target]!;
        const code = this.kept[pipeline]?.pipeline as GPURenderPipeline | null | undefined;
        // Code that is still compiling leaves the last picture.
        if (code) {
          this.filter(it.view!, sizeOf(it), code, a, b, memory.floats(at, count));
          it.drawn = (it.drawn ?? 0) + 1;
        }
        return code ? 1 : 0;
      },
      gpu_copy: (from: number, to: number) => {
        const [a, b] = [this.kept[from]!, this.kept[to]!];
        // What the ygga player and the charts draw has another format, which can't be copied as it is.
        if (a.texture!.format !== b.texture!.format)
          return this.filter(b.view!, sizeOf(b), this.copyPipeline, from, 0, []);
        this.commands().copyTextureToTexture({ texture: a.texture! }, { texture: b.texture! }, sizeOf(b));
      },
      gpu_atlas: (width: number, height: number) => this.makeTexture(width, height, 'rgba8unorm'),
      gpu_part: (from: number, to: number, x: number, y: number, width: number, height: number) =>
        this.filter(this.kept[to]!.view!, [width, height], this.readPipeline, from, 0, [], [x, y, width, height]),
      gpu_clear: (target: number) => {
        this.commands()
          .beginRenderPass({
            colorAttachments: [{ view: this.kept[target]!.view!, loadOp: 'clear', storeOp: 'store' }],
          })
          .end();
      },
      gpu_scene: (target: number, at: number, count: number, around: number) => {
        this.scene = { target, numbers: memory.floats(at, count).slice(), around, meshes: [], points: null };
      },
      gpu_scene_mesh: (
        vertices: number,
        indices: number,
        count: number,
        copies: number,
        howMany: number,
        image: number,
        stuff: number,
        raisedBy: number,
        mirrors: number,
      ) => {
        this.scene!.meshes.push({
          vertices,
          indices,
          count,
          copies,
          howMany,
          image,
          stuff: memory.floats(stuff, 16).slice(),
          raisedBy,
          mirrors,
        });
      },
      gpu_scene_shader: (code: number, a: number, b: number, heard: number, at: number) => {
        this.scene!.meshes.at(-1)!.shaded = { code, images: [a, b], heard, numbers: memory.floats(at, 4).slice() };
      },
      gpu_scene_points: (buffer: number, count: number, adds: number) => {
        this.scene!.points = { buffer, count, adds: !!adds };
      },
      gpu_scene_end: () => this.film(),
      gpu_read: (texture: number, node: number, columns: number, rows: number, atX: number, atY: number) => {
        if (this.reads.has(node) || !this.kept[texture]) return;
        const small = this.device.createTexture({
          size: [columns, rows],
          format: 'rgba8unorm',
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
        });
        const row = Math.ceil((columns * 4) / 256) * 256;
        const buffer = this.device.createBuffer({
          size: row * rows,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        if (columns * rows === 1) this.readOne(texture, small, atX, atY);
        else this.filter(small.createView(), [columns, rows], this.readPipeline, texture, 0, []);
        this.commands().copyTextureToBuffer({ texture: small }, { buffer, bytesPerRow: row }, [columns, rows]);
        this.readLater(
          node,
          buffer,
          (all) => {
            const pixels = new Uint8Array(columns * rows * 4);
            for (let y = 0; y < rows; y++) pixels.set(all.subarray(y * row, y * row + columns * 4), y * columns * 4);
            this.onPixels(node, pixels, columns, rows);
          },
          () => {
            buffer.destroy();
            small.destroy();
          },
        );
      },
    };
  }

  /** Gives what a buffer has to the engine, once the graphics card has written it. */
  private readLater(key: number, buffer: GPUBuffer, take: (all: Uint8Array) => void, end: () => void) {
    let come = () => {};
    const { project } = this;
    this.reads.set(key, new Promise<void>((done) => (come = done)));
    this.afterSubmit.push(() => {
      buffer
        .mapAsync(GPUMapMode.READ)
        .then(
          () => {
            if (project === this.project) take(new Uint8Array(buffer.getMappedRange()));
          },
          () => {},
        )
        .finally(() => {
          end();
          this.reads.delete(key);
          come();
        });
    });
  }

  private onePipeline: GPURenderPipeline | null = null;
  private readOne(texture: number, target: GPUTexture, atX: number, atY: number) {
    this.onePipeline ??= this.filterPipeline(
      'fn color(uv: vec2f) -> vec4f { return a(vec2f(n(0), n(1))); }',
      'rgba8unorm',
    );
    this.filter(target.createView(), [1, 1], this.onePipeline, texture, 0, [atX, atY]);
  }

  /** Puts a picture of the page into a texture of its size. */
  upload(source: GPUCopyExternalImageSource, number: number) {
    const texture = this.kept[number]!.texture!;
    this.device.queue.copyExternalImageToTexture({ source }, { texture, premultipliedAlpha: true }, [
      texture.width,
      texture.height,
    ]);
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

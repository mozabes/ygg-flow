/** What a person's own WGSL can use, in Shader and in Points by shader. The catalog's help texts say the same. */

/**
 * Numbers, a spectrum and a wave in one list: how many of each there are, and of how many sides, and then all of them.
 */
const HEARD = `
fn heard_count(which: i32) -> i32 { return i32(heard[which]); }
/** Between two of \`count\` numbers that start at \`first\`. */
fn heard_at(first: i32, count: i32, t: f32) -> f32 {
  if (count < 1) { return 0.0; }
  let place = clamp(t, 0.0, 1.0) * f32(count - 1); let i = i32(place);
  return mix(heard[first + i], heard[first + min(i + 1, count - 1)], place - f32(i));
}`;
const HEARS: Record<string, string> = {
  num: 'fn num(i: i32) -> f32 { if (i < 0 || i >= heard_count(0)) { return 0.0; } return heard[4 + i]; }',
  band: 'fn band(t: f32) -> f32 { return heard_at(4 + heard_count(0), heard_count(1), t); }',
  wave: 'fn wave(t: f32) -> f32 { return heard_at(4 + heard_count(0) + heard_count(1), heard_count(2), t); }',
  sides:
    'fn sides(t: f32) -> vec2f { let first = 4 + heard_count(0) + heard_count(1); let n = ' +
    'heard_count(2); return vec2f(heard_at(first, n, t), heard_at(first + select(0, n, heard_count(3) ' +
    '> 1), n, t)); }',
};

/** Someone may have a function of their own with one of these names, and theirs goes first. */
function helpers(all: Record<string, string>, code: string) {
  return Object.entries(all)
    .filter(([name]) => !new RegExp(`\\b(fn|const|struct|alias|override|var\\s*<[^>]*>)\\s+${name}\\b`).test(code))
    .map(([, text]) => text)
    .join('\n');
}
const lines = (text: string) => text.split('\n').length - 1;

/** What comes after the usual start of an image's code, for Shader. */
const MORE = `@group(0) @binding(4) var image_c: texture_2d<f32>;
@group(0) @binding(5) var image_d: texture_2d<f32>;
@group(0) @binding(6) var<storage, read> heard: array<f32>;${HEARD}
`;
const MORE_IMAGES = {
  c: 'fn c(uv: vec2f) -> vec4f { return textureSampleLevel(image_c, smooth_sampler, uv, 0.0); }',
  d: 'fn d(uv: vec2f) -> vec4f { return textureSampleLevel(image_d, smooth_sampler, uv, 0.0); }',
};

/** Randomness, and smooth noise with how it rises in each direction. */
const NOISE = `fn points_random(a: u32, b: u32) -> f32 {
  var n = (a * 0x9e3779b1u) ^ (b * 0x85ebca77u);
  n ^= n >> 15u; n *= 0x2c1b3c6du; n ^= n >> 12u; n *= 0x297a2d39u; n ^= n >> 15u;
  return f32(n >> 8u) / 16777216.0;
}
fn points_corner(i: vec3i) -> f32 { return points_random(u32(i.x) + u32(i.y) * 7919u, u32(i.z)) * 2.0 - 1.0; }
/** Smooth noise, and how it rises in each direction. */
fn points_noise(p: vec3f) -> vec4f {
  let i = vec3i(floor(p)); let f = fract(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); let du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  let a = points_corner(i); let b = points_corner(i + vec3i(1, 0, 0)); let c = points_corner(i + vec3i(0, 1, 0));
  let d = points_corner(i + vec3i(1, 1, 0));
  let e = points_corner(i + vec3i(0, 0, 1)); let g = points_corner(i + vec3i(1, 0, 1));
  let h = points_corner(i + vec3i(0, 1, 1)); let j = points_corner(i + vec3i(1, 1, 1));
  let k1 = b - a; let k2 = c - a; let k3 = e - a; let k4 = a - b - c + d; let k5 = a - c - e + h;
  let k6 = a - b - e + g; let k7 = -a + b + c - d + e - g - h + j;
  return vec4f(du * vec3f(k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z, k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x, k3 + k6
    * u.x + k5 * u.y + k7 * u.x * u.y),
    a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z);
}
`;

const POINTS = `struct Point { at: vec3f, size: f32, color: vec4f, speed: vec3f, random: f32 }
struct Told {
  time: f32, dt: f32, aspect: f32, event: f32, count: f32, had: f32, coming: f32, frame: f32, x: f32, y: f32, z: f32,
  w: f32 }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var smooth_sampler: sampler;
@group(0) @binding(2) var image_a: texture_2d<f32>;
@group(0) @binding(3) var<storage, read> points_before: array<Point>;
@group(0) @binding(4) var<storage, read_write> points_after: array<Point>;
@group(0) @binding(5) var<storage, read> points_coming: array<Point>;
@group(0) @binding(6) var<storage, read> heard: array<f32>;
var<private> time: f32; var<private> dt: f32; var<private> aspect: f32; var<private> event: f32;
var<private> frame: f32;
var<private> x: f32; var<private> y: f32; var<private> z: f32; var<private> w: f32;
var<private> count: u32; var<private> is_new: bool;${HEARD}
${NOISE}@compute @workgroup_size(64) fn points_main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; count = u32(told.count);
  if (i >= count) { return; }
  time = told.time; dt = told.dt; aspect = told.aspect; event = told.event; frame = told.frame; x = told.x; y = told.y;
  z = told.z; w = told.w;
  is_new = i >= u32(told.had);
  var last = Point(vec3f(0.0), 1.0, vec4f(1.0), vec3f(0.0), points_random(i, 0u));
  if (!is_new) { last = points_before[i]; } else if (told.coming > 0.0) { last = points_coming[i]; }
  points_after[i] = point(last, i);
}
`;
const POINT_HELPERS = {
  before: 'fn before(i: u32) -> Point { return points_before[min(i, max(u32(told.had), 1u) - 1u)]; }',
  coming: 'fn coming(i: u32) -> Point { return points_coming[min(i, max(u32(told.coming), 1u) - 1u)]; }',
  image: 'fn image(uv: vec2f) -> vec4f { return textureSampleLevel(image_a, smooth_sampler, uv, 0.0); }',
  random: 'fn random(i: u32, which: u32) -> f32 { return points_random(i, which + 1u); }',
  noise: 'fn noise(at: vec3f) -> f32 { return points_noise(at).w; }',
  curl:
    'fn curl(at: vec3f) -> vec3f { let a = points_noise(at).xyz; let b = points_noise(at.yzx + ' +
    'vec3f(31.4, 17.2, 47.8)).xyz; return cross(a, b.zxy); }',
};

/** The whole code, and how many lines come before the person's own. */
export function shaderCode(prelude: string, code: string) {
  const start = `${prelude}${MORE}${helpers({ ...MORE_IMAGES, ...HEARS }, code)}\n`;
  return { code: start + code, before: lines(start) };
}
export function pointCode(code: string) {
  const start = `${POINTS}${helpers({ ...POINT_HELPERS, ...HEARS }, code)}\n`;
  return { code: start + code, before: lines(start) };
}

/** What a person's code for a mesh gets, in place of the lines of the scene's own code that end with "// own". */
const SURFACE = `struct Surface {
  color: vec3f, opacity: f32, glow: vec3f, rough: f32, normal: vec3f, metal: f32, at: vec3f, lit: f32, place: vec3f,
  copy: f32, to_eye: vec3f, uv: vec2f }
struct OwnTold { time: f32, spare: f32, aspect: f32, more: f32, four: vec4f }
@group(2) @binding(0) var<uniform> own_told: OwnTold;
@group(2) @binding(1) var smooth_sampler: sampler;
@group(2) @binding(2) var image_a: texture_2d<f32>;
@group(2) @binding(3) var image_b: texture_2d<f32>;
@group(2) @binding(4) var<storage, read> heard: array<f32>;
var<private> time: f32; var<private> x: f32; var<private> y: f32; var<private> z: f32; var<private> w: f32;${HEARD}
${NOISE}fn own_start() { time = own_told.time; x = own_told.four.x; y = own_told.four.y; z = own_told.four.z;
  w = own_told.four.w; }
fn surfaced(side: Side, on_it: vec4f, normal: vec3f, mirrored: vec4f) -> vec4f {
  own_start();
  let start = mix(side.color.rgb, stuff.color.rgb, stuff.color.a) * (1.0 - on_it.a) + on_it.rgb;
  let is_set = stuff.look.w > 0.5;
  let it = surface(Surface(start, 1.0 - stuff.mirror.y, start * stuff.look.z, select(0.5, stuff.look.x, is_set), normal,
    select(0.0, stuff.look.y, is_set),
    side.own, 1.0, side.place, side.copy, normalize(view.eye.xyz - side.place), vec2f(side.uv.x, 1.0 - side.uv.y)));
  let facing = it.normal / max(length(it.normal), 1e-6);
  let shown = mix(it.color, lit(it.color, side.place, facing, vec4f(it.rough, it.metal, 0.0, 1.0), mirrored), it.lit)
    + it.glow;
  if stuff.mirror.y <= 0.0 { if it.opacity < 0.5 { discard; } return vec4f(foggy(shown, side.place), 1.0); }
  // What glows does so however clear it is.
  let o = clamp(it.opacity, 0.0, 1.0);
  return vec4f(foggy(shown, side.place) * o + it.glow * (1.0 - o), o);
}
`;
/** The way that a changed shape faces, from two places right beside each one. */
const SHAPED = `fn shaped(at: vec3f, normal: vec3f, uv: vec2f) -> Shaped {
  own_start();
  let across = normalize(cross(normal, select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(normal.y) > 0.9)));
  let up = cross(normal, across);
  let here = shape(at, normal, uv);
  let n = cross(shape(at + across * 0.004, normal, uv) - here, shape(at + up * 0.004, normal, uv) - here);
  return Shaped(here, select(normal, normalize(n), dot(n, n) > 1e-20));
}
`;
const UNSHAPED = 'fn shaped(at: vec3f, normal: vec3f, uv: vec2f) -> Shaped { return Shaped(at, normal); }\n';
const SURFACE_HELPERS = {
  a: 'fn a(uv: vec2f) -> vec4f { return textureSampleLevel(image_a, smooth_sampler, uv, 0.0); }',
  b: 'fn b(uv: vec2f) -> vec4f { return textureSampleLevel(image_b, smooth_sampler, uv, 0.0); }',
  noise: POINT_HELPERS.noise,
  curl: POINT_HELPERS.curl,
};
const DECLARED = /\b(?:fn|struct|const|alias|override|var\s*(?:<[^>]*>)?)\s+([A-Za-z_]\w*)/g;
/** The scene has names of its own, such as `ray`. Where a person has the same one, theirs becomes another in here. */
export function surfaceCode(scene: string, code: string) {
  const top = (text: string) => {
    let deep = 0;
    let out = '';
    for (const c of text.replace(/\/\/.*$/gm, '')) {
      if (c === '{') deep++;
      if (!deep) out += c;
      if (c === '}') deep--;
    }
    return new Set([...out.matchAll(DECLARED)].map((it) => it[1]));
  };
  const mine = top(code);
  const hasShape = mine.has('shape');
  const start = `${scene.replace(/^.*\/\/ own$/gm, '')}${SURFACE}` + `${hasShape ? SHAPED : UNSHAPED}`;
  const taken = [...top(start)].filter((it) => mine.has(it));
  const theirs = taken.length ? code.replace(new RegExp(`(?<![.\\w])(${taken.join('|')})\\b`, 'g'), 'their_$1') : code;
  const whole = `${start}${helpers({ ...SURFACE_HELPERS, ...HEARS }, code)}\n`;
  return { code: whole + theirs, before: lines(whole), hasShape };
}

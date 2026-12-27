/** The shaders that go over a whole image, and those that show one on a canvas. */
import { BRIGHTER } from '../hdr.ts';

/** What comes before each image node's code. */
export const PRELUDE = `struct In { time: f32, aspect: f32, size: vec2f, n: array<vec4f, 15> }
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
export const PRELUDE_LINES = PRELUDE.split('\n').length - 1;

/** A picture that is this many times as large as what it goes into, across and up. Less than 0 mirrors it. */
export const FIT =
  'fn color(uv: vec2f) -> vec4f { let p = (uv - 0.5) * vec2f(n(0), n(1)) + 0.5; if any(p < ' +
  'vec2f(0.0)) || any(p > vec2f(1.0)) { return vec4f(0.0); } return a(p); }';
export const COPY = 'fn color(uv: vec2f) -> vec4f { return a(uv); }';

/**
 * Makes an image half as large and softer, for what is around a scene. It goes around from the right side to the left
 * one.
 */
export const SOFTER = `fn color(uv: vec2f) -> vec4f {
  var sum = vec4f(0.0); let step = 1.2 / vec2f(textureDimensions(image_a));
  for (var i = 0; i < 9; i++) {
    let at = uv + (vec2f(f32(i % 3), f32(i / 3)) - 1.0) * step;
    sum += a(vec2f(fract(at.x), clamp(at.y, 0.0, 1.0)));
  }
  return sum / 9.0;
}`;

export const SHOW = `${BRIGHTER}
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

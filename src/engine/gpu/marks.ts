/** The shaders that draw many small things at once: lines, and an image at each point. */

/**
 * Pieces of a line, each a rectangle with round ends. told is the size of the image, how thick they are, and the glow.
 */
export const LINES = `@group(0) @binding(0) var<uniform> told: vec4f;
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
export const STAMPS = `struct Told {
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

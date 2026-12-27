/**
 * Writes "Moss": a field of coiled ferns that unroll wherever somebody stands or moves before the camera. Run it with
 * `node --experimental-strip-types scripts/moss.ts`.
 */
import { writeFileSync } from 'node:fs';
import { KINDS } from '../nodes/catalog.ts';
import * as edits from '../src/flow/edits.ts';
import { canConnect, emptyFlow, portsOf, type Flow, type SettingValue } from '../src/flow/types.ts';

/** Four times the song, so the music doesn't jump when the timeline starts over. */
const LENGTH = 128;

const NOISE = `fn chance(p: vec2f) -> f32 { var q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z); }
fn cloud(p: vec2f) -> f32 {
  let i = floor(p); let f = p - i; let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(chance(i), chance(i + vec2f(1.0, 0.0)), u.x),
    mix(chance(i + vec2f(0.0, 1.0)), chance(i + 1.0), u.x), u.y);
}
fn clouds(p: vec2f) -> f32 {
  return cloud(p) * 0.52 + cloud(p * 2.03 + 17.0) * 0.27 + cloud(p * 4.1 + 5.0) * 0.14 + cloud(p * 8.3 + 41.0) * 0.07; }
`;

/**
 * What each shader with a memory needs: its last pixel remembers the time, so that all is as fast on every screen. a is
 * the frame before.
 */
const CLOCK = `fn before(uv: vec2f) -> vec4f { return a((floor(uv * size) + 0.5) / size) + 0.0008; }
fn passed() -> f32 { let it = a((size - 0.5) / size) + 0.0008; let t = time - round(it.r) - it.g;
  if (t < 0.0 || t > 0.1) { return 1.0 / 60.0; } return t; }
fn is_new() -> bool { return a((size - 0.5) / size).a < 0.5; }
fn is_clock(uv: vec2f) -> bool { return all(floor(uv * size) == size - 1.0); }
fn clock() -> vec4f { return vec4f(floor(time), fract(time), 0.0, 1.0); }
`;

const WHO = `// Red is where people are, and green is where something moves.
fn color(uv: vec2f) -> vec4f { return vec4f(a(uv).r, b(uv).r, 0.0, 1.0); }`;

const STEADY = `// The shape of a person without its flicker. a is the frame before, and b is who and what moves.
// Red is the person, and green what moves on them or close by.
// The first pixel is another: its blue is how much of a person there is at all.
${CLOCK}
fn color(uv: vec2f) -> vec4f {
  if (is_clock(uv)) { return clock(); }
  let dt = passed(); let old = before(uv) * f32(!is_new()); let now = b(uv);
  // It comes a little faster than it goes, and what hardly changes is no change.
  let person = smoothstep(0.30, 0.70, now.r); let rate = select(1.0 / 0.25, 1.0 / 0.07, person > old.r);
  let red = old.r + (person - old.r) * (1.0 - exp(-dt * rate)) * smoothstep(0.02, 0.10, abs(person - old.r));
  // Beside a person, a lamp or a curtain that moves is nobody. When nobody was found, all that moves counts.
  var moves = smoothstep(0.12, 0.45, now.g);
  if (moves > 0.0) {
    var close = max(red, now.r); for (var i = 0; i < 6; i++) { let t = f32(i) * 1.0472;
      close = max(close, a(uv + 0.075 * vec2f(cos(t) / aspect, sin(t))).r); }
    moves *= mix(1.0, smoothstep(0.25, 0.60, close), a(vec2f(0.5) / size).b);
  }
  let green = max(moves, old.g * exp(-dt / 0.10));
  // One pixel counts them, and the others read it there.
  var many = 0.0;
  if (all(floor(uv * size) == vec2f(0.0))) {
    var sum = 0.0; for (var j = 0; j < 9; j++) { for (var i = 0; i < 16; i++) {
        sum += smoothstep(0.4, 0.6, b((vec2f(f32(i), f32(j)) + 0.5) / vec2f(16.0, 9.0)).r); } }
    many = old.b + (smoothstep(1.5, 5.0, sum) - old.b) * (1.0 - exp(-dt / 0.35));
  }
  return vec4f(red, green, many, 1.0);
}`;

const DIRECTION = `// Which way things move before the camera: blue is to the right and alpha down. a is the frame
// before, and b the camera.
// Red is how bright it was a moment ago. Where that differs from now, the slope of the brightness says which way it
// went.
${CLOCK}
fn bright(uv: vec2f) -> f32 {
  let e = vec2f(0.006 / aspect, 0.006);
  return dot(b(uv + e).rgb + b(uv - e).rgb + b(uv + vec2f(e.x, -e.y)).rgb + b(uv + vec2f(-e.x, e.y)).rgb,
    vec3f(0.075, 0.148, 0.027));
}
fn color(uv: vec2f) -> vec4f {
  if (is_clock(uv)) { return clock(); }
  let now = bright(uv); if (is_new()) { return vec4f(now, 0.0, 0.0, 0.0); }
  let was = before(uv).r; let late = was + (now - was) * (1.0 - exp(-passed() / 0.09));
  let e = vec2f(0.012 / aspect, 0.012);
  let slope = vec2f(bright(uv + vec2f(e.x, 0.0)) - bright(uv - vec2f(e.x, 0.0)), bright(uv + vec2f(0.0, e.y))
    - bright(uv - vec2f(0.0, e.y))) / 0.024;
  let way = -(now - late) * slope / (dot(slope, slope) + 0.35);
  return vec4f(late, 0.0, way * min(1.0, 0.15 / max(length(way), 1e-4)));
}`;

const SEEN = `// All that the camera says, in one image: red is a person, green what moves, blue and alpha which way. a
// is the steady shape, and b the directions.
// The blue of the first pixel is how much of a person there is at all.
fn color(uv: vec2f) -> vec4f {
  let it = a(uv); if (all(floor(uv * size) == vec2f(0.0))) { return it; }
  if (it.g < 0.004) { return vec4f(it.rg, 0.0, 0.0); }
  // The direction around here, as a single spot says little.
  var way = b(uv).ba; for (var i = 0; i < 12; i++) { let t = f32(i) * 2.39996; let far = 0.012 + 0.0032 * f32(i);
    way += b(uv + far * vec2f(cos(t) / aspect, sin(t))).ba; }
  return vec4f(it.rg, way / 13.0 * it.g);
}`;

const FIELD = `// How far the ferns unroll, in red, and how much light falls on them, in green. Blue and alpha are which
// way they are pushed, around 0.5.
// a is the frame before, and b what the camera saw. x and y are the hand, and z and w which way it goes.
${NOISE}${CLOCK}
fn color(uv: vec2f) -> vec4f {
  if (is_clock(uv)) { return clock(); }
  let p = (uv - 0.5) * vec2f(aspect, 1.0); let dt = passed(); let seen = b(uv); let someone = b(vec2f(0.5) / size).b;
  // With nobody there, they unroll in patches that drift.
  let turn = time * 6.2831853 / ${LENGTH}.0; let drift = 0.9 * vec2f(cos(turn) - 1.0, sin(turn));
  var alone = 0.0; if (someone < 0.995) { alone = smoothstep(0.50, 0.60, clouds(p * 1.9 + 11.0 + drift)); }
  let hand = (p - vec2f(x, -y) * 0.5 * vec2f(aspect, 1.0)) / 0.17; let pull = vec2f(z, -w);
  let brush = min(1.0, 1.5 * exp(-dot(hand, hand))) * smoothstep(0.01, 0.10, length(pull));
  let wants = max(max(alone * (1.0 - someone), seen.r), max(seen.g, brush));
  if (is_new()) { return vec4f(wants, wants, 0.5, 0.5); }
  let old = before(uv);
  // Most of it comes at once, and the rest in a few seconds. Where somebody was, it takes a while to roll up again.
  var open = old.r; if (wants > open) {
    open += (wants - open) * (1.0 - exp(-dt / select(1.4, 0.13, open < 0.72 * wants))); } else {
    open += (wants - open) * (1.0 - exp(-dt / 1.3)); }
  let lit = old.g + (wants - old.g) * (1.0 - exp(-dt / select(0.70, 0.06, wants > old.g)));
  let push = old.ba - 0.5; let to = clamp(seen.ba * 9.0 + pull * brush * 1.2, vec2f(-0.45), vec2f(0.45));
  let now = push + (to - push) * (1.0 - exp(-dt / select(0.45, 0.06, length(to) > length(push))));
  return vec4f(open, lit, now + 0.5);
}`;

const GUST = `// The wind, as strips that go from left to right. a is the frame before, and x how hard the kick blows.
// It comes in at the left side.
${CLOCK}
fn color(uv: vec2f) -> vec4f {
  if (is_clock(uv)) { return clock(); }
  let step_ = passed() * 0.95; if (is_new()) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  if (uv.x < step_) { return vec4f(x, 0.0, 0.0, 1.0); }
  return vec4f(a(uv - vec2f(step_, 0.0)).r, 0.0, 0.0, 1.0);
}`;

/** Where each fern stands: three sizes, each in its own turned grid. Both shaders below have to agree on it. */
const PLACES = `const CELLS = array<f32, 3>(0.230, 0.118, 0.062); const UP = array<f32, 3>(0.040, 0.018, 0.0);
fn turned(t: f32) -> vec2f { return vec2f(cos(t), sin(t)); }
fn times(m: vec2f, n: vec2f) -> vec2f { return vec2f(m.x * n.x - m.y * n.y, m.x * n.y + m.y * n.x); }
`;

const EACH = `// How each fern is right now, worked out once for each and not for each pixel. A fern has three pixels
// beside each other:
// where it is and which way it lies; its size, how it is wound, how much more at the tip and how open; its hue, how
// high it lies, its kind and how bent.
// a is the field, and b the wind. x is which kind of fern it is, y how far that kind has come, z the breath, and w how
// quiet the music is.
${NOISE}${PLACES}
fn wrap(t: f32) -> f32 { return t - 6.2831853 * round(t / 6.2831853); }
fn color(uv: vec2f) -> vec4f {
  let pixel = floor(uv * size); if (pixel.x >= 144.0 || pixel.y >= 144.0) { return vec4f(0.0); }
  let l = i32(pixel.y) / 48; let part = i32(pixel.x) % 3;
  let id = vec2f(floor(pixel.x / 3.0), pixel.y - 48.0 * f32(l)) - 24.0; let cell = CELLS[l];
  let wide = vec2f(aspect, 1.0);
  let one = chance(id + 31.0 * f32(l)); if (l == 0 && one > 0.42) { return vec4f(0.0); }
  let two = chance(id.yx + 57.0 + 31.0 * f32(l)); let three = chance(id + 113.0 + 7.0 * f32(l));
  let middle = times((id + 0.5 + 0.55 * (vec2f(two, three) - 0.5)) * cell, turned(-0.35 - 1.1 * f32(l)));
  let at = middle / wide + 0.5; let it = a(at); let blow = b(at).r;
  // A new kind creeps in from one side: each fern rolls up, and unrolls as the other kind.
  let start = vec2f(0.75 * cos(x * 2.4 + 0.6), 0.42 * sin(x * 2.4 + 0.6));
  let due = 0.80 * clamp(length(middle - start) / 1.9 + 0.22 * (three - 0.5), 0.0, 1.0);
  let changing = clamp((y - due) / 0.20, 0.0, 1.0);
  let which = (i32(round(x)) + select(2, 0, changing > 0.5)) % 3;
  let dip = smoothstep(0.0, 1.0, 1.0 - abs(2.0 * changing - 1.0));
  var open = smoothstep(0.0, 1.0, clamp(it.r * 1.2 - 0.20 * fract(one * 71.0), 0.0, 1.0));
  // Without drums, even those in the dark unroll halfway.
  open = max(open, w * (0.20 + 0.42 * fract(one * 23.0)));
  // Which way it lies. What moves takes it along, and so does the wind.
  let rest = 1.5708 + 3.4 * (cloud(middle * 1.5 + 21.0 + 5.0 * f32(which)) - 0.5) + 1.1 * (three - 0.5);
  let push = it.ba - 0.5 + vec2f(-0.08 * blow, 0.025 * blow);
  let angle = rest + wrap(atan2(sin(rest) - 5.0 * push.y, cos(rest) - 5.0 * push.x) - rest) * open + (1.0 - open)
    * 6.2831853 * (fract(two * 13.0 + three * 5.0) - 0.5) + 0.35 * blow * (1.0 - open);
  // An open fern is only as long as there is room for it in the shape.
  let axis = turned(angle) * cell * 0.75; let one_end = a(at + axis / wide).r; let other_end = a(at - axis / wide).r;
  let room = min(one_end, other_end);
  open *= 1.0 - 0.95 * dip;
  // Some of the smallest stay coils below the open ferns, so the ground is never bare.
  if (l == 2 && fract(one * 53.0) < 0.22) { open *= 1.0 - smoothstep(0.55, 0.9, room); }
  let hand = select(-1.0, 1.0, two > 0.5); let bent = hand * dot(push, turned(angle + 1.5708)) * 2.2 * open;
  let wind = mix(8.2 - 2.6 * z - 1.8 * blow, 0.10, pow(open, 0.45)) + bent;
  let more = mix(0.0, 0.55 - 0.35 * w, open) + 3.2 * open * (1.0 - open);
  // A large coil makes room where the shape of somebody begins.
  let beside = vec2f(-axis.y, axis.x) / wide;
  let most = max(max(one_end, other_end), max(a(at + beside).r, a(at - beside).r));
  let edge = 1.0 - array<f32, 3>(0.80, 0.50, 0.0)[l] * smoothstep(0.15, 0.6, most - min(room, it.r))
    * mix(1.0, 0.4, open);
  let long = cell * mix(0.62, 2.3 * mix(0.62, 1.0, smoothstep(0.1, 0.7, room)), open)
    * mix(0.75, 1.1, fract(three * 17.0)) * (1.0 + 0.16 * z + 0.12 * w) * edge;
  if (part == 0) { return vec4f(middle, turned(angle)); }
  if (part == 1) { return vec4f(min(long, 2.4 * cell) * hand, wind, more, open); }
  return vec4f(0.30 * f32(which) + 0.28 * fract(one * 37.0), UP[l] * mix(0.45, 1.0, open) + 0.02 * open + 0.05 * three
    * cell, f32(which), abs(bent));
}`;

const FERNS = `// The ferns, each a coil that unrolls. Red is how high it is there, green how near the edge of a leaf,
// blue how open, and alpha its hue.
// a is how each fern is, and b the field.
${PLACES}
// What differs between the kinds: how close the leaves are, how broad, how much they lean, and how long.
const KINDS = array<vec4f, 3>(vec4f(0.080, 0.21, 1.08, 0.40), vec4f(0.125, 0.42, 1.15, 0.29),
  vec4f(0.054, 0.13, 0.74, 0.46));
var<private> kind: vec4f;
fn wrap(t: f32) -> f32 { return t - 6.2831853 * round(t / 6.2831853); }
// How high a frond is at q, and how near the end of a leaf. Its foot is at 1 and its tip at 0.
// The stem winds around the tip: by wind everywhere, and by more, the closer to the tip.
fn frond(q: vec2f, wind: f32, more: f32, leafy: f32) -> vec2f {
  let far = length(q); if (far > 1.35 || far < 0.012) { return vec2f(-1.0, 0.0); }
  let r = min(log(far), 0.0); let c = wind - more * r; let m = sqrt(1.0 + c * c);
  let side = wrap(atan2(q.y, q.x) - (wind * r - 0.5 * more * r * r)); let s = select(-1.0, 1.0, side > 0.0);
  let v = abs(side); let off = v / m * far;
  let thick = far * mix(0.030, 0.105, smoothstep(0.5, 5.0, c)) + 0.012;
  var best = vec2f(-1.0, 0.0);
  let coiled = smoothstep(0.5, 5.0, c); let foot = mix(1.0, smoothstep(1.0, 0.62, far), 1.0 - coiled);
  let body = thick * (0.35 + 0.65 * foot);
  if (off < body && far < 1.02) {
    let t = off / body; let ring = abs(fract(r * m * 5.0 - 0.6 * t) - 0.5) * 2.0; let groove = smoothstep(0.30, 0.0, t);
    best = vec2f((0.42 * sqrt(far) * mix(0.30, 1.0, coiled) * (sqrt(1.0 - t * t) * (0.90 + 0.10 * ring * coiled) - 0.10
      * groove) + 0.05) * (0.3 + 0.7 * foot), 0.55 * t * t + 0.25 * ring * t * coiled);
  }
  let STEP = kind.x * mix(1.0, 0.34, coiled); let lean = kind.z;
  let dir0 = times(-vec2f(1.0, c) / m, turned(-s * lean)); let t0 = v / max(abs(dir0.y - c * dir0.x), 0.3);
  let at = -(r - t0 * dir0.x) / STEP;
  let wide = min(kind.w, 2.5 / m) * leafy;
  for (var i = 0; i < 2; i++) {
    let k = floor(at) + f32(i); if (k < 1.0) { continue; }
    let rk = -k * STEP; let size = exp(rk); let ck = wind - more * rk;
    let z = times(q, turned(-(wind * rk - 0.5 * more * rk * rk))) / size;
    let dir = times(-normalize(vec2f(1.0, ck)), turned(-s * lean));
    let long = wide * smoothstep(-0.02, mix(0.62, 0.2, coiled), -rk);
    let o = (z - vec2f(1.0, 0.0)) / long; let u = dot(o, dir);
    let bow = dot(o, vec2f(-dir.y, dir.x)) * s + 0.22 * u * u; if (u < -0.05 || u > 1.0) { continue; }
    let half = 1.15 * kind.y * pow(1.0 - u, select(0.6, 0.38, kind.y > 0.3)) * smoothstep(-0.10, 0.10, u)
      * min(0.36 / wide, 1.7); let n = abs(bow) / half; if (n > 1.0) { continue; }
    // The lobes of the leaf, each a little pillow.
    let lobe = fract((u - abs(bow) * 0.75) * 11.0) - 0.5;
    let pillow = sqrt(max(1.0 - n * n, 0.0)) * (1.0 - 1.1 * lobe * lobe * smoothstep(0.1, 0.5, n));
    let h = size * long * (0.62 * pillow - 0.18 * smoothstep(0.22, 0.0, n) * (1.0 - u)) * 0.62 + 0.10 * u * size * long;
    if (h > best.x) { best = vec2f(h, max(n * 0.8, u)); }
  }
  return best;
}
fn color(uv: vec2f) -> vec4f {
  let p = (uv - 0.5) * vec2f(aspect, 1.0); let lit = b(uv).g; var best = vec4f(-0.03, 0.0, 0.55 * lit, 0.5);
  for (var l = 0; l < 3; l++) {
    let cell = CELLS[l]; let c = floor(times(p, turned(0.35 + 1.1 * f32(l))) / cell);
    for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
      let pixel = vec2f((c.x + f32(i) + 24.0) * 3.0, c.y + f32(j) + 24.0 + 48.0 * f32(l)) + 0.5;
      let how = a((pixel + vec2f(1.0, 0.0)) / size); let long = abs(how.x); if (long < 0.001) { continue; }
      let place = a(pixel / size); let open = how.w; let o = p - place.xy;
      if (dot(o, o) > long * long * mix(1.2, 0.36, open)) { continue; }
      // It turns around the middle of its coil, or of its stem when it is open.
      var q = times(o / long, vec2f(place.z, -place.w)); q.y *= sign(how.x); q += vec2f(0.5 * open, 0.0);
      let more = a((pixel + vec2f(2.0, 0.0)) / size);
      if (more.y + mix(0.27, 0.10, open) * long < best.x || (open > 0.92 && abs(q.y) > 0.40 + 0.3 * more.w)) {
        continue; }
      kind = KINDS[i32(more.z + 0.5)];
      let h = frond(q, how.y, how.z, mix(0.75, 1.0, open)); if (h.x < 0.0) { continue; }
      let high = h.x * long * mix(0.55, 0.42, open) + more.y;
      if (high > best.x) { best = vec4f(high, h.y, mix(0.35 * open, max(open, 0.62), lit), more.x); }
    } }
  }
  return best;
}`;

const LIGHT = `// One low, warm sun. a is the ferns, and b the same but soft, which says what lies deeper than its
// surroundings.
// x is how much the leaves glint, and y another number for each hi-hat, which chooses the ferns.
${NOISE}
fn color(uv: vec2f) -> vec4f {
  let wide = vec2f(aspect, 1.0); let p = (uv - 0.5) * wide; let e = 1.0 / size; let it = a(uv); let h = it.r;
  let slope = vec2f(a(uv + vec2f(e.x, 0.0)).r - a(uv - vec2f(e.x, 0.0)).r, a(uv + vec2f(0.0, e.y)).r
    - a(uv - vec2f(0.0, e.y)).r) * size.y * 0.5;
  let up = normalize(vec3f(-slope * 0.9, 1.0)); let sun = normalize(vec3f(-0.66, -0.60, 0.62));
  let way = normalize(sun.xy); let low = sun.z / length(sun.xy);
  var shade = 1.0; let start = chance(floor(uv * size));
  for (var k = 0; k < 13; k++) { let s = f32(k) + 0.3 + start; let far = 0.0013 * s * (1.0 + 0.22 * s);
    let over = a(uv + way * far / wide).r - h - far * low;
    shade = min(shade, 1.0 - clamp(over / (0.003 + far * 0.35), 0.0, 1.0)); }
  let deep = clamp(0.55 + (h - b(uv).r) * 20.0, 0.03, 1.4); let open = it.b; let tip = it.g;
  let hue = clamp(0.75 * it.a + 0.6 * cloud(p * 1.6 + 4.0) - 0.15, 0.0, 1.0);
  let coil = mix(vec3f(0.010, 0.060, 0.030), vec3f(0.050, 0.110, 0.018), hue);
  let leaf = mix(vec3f(0.030, 0.17, 0.035), vec3f(0.17, 0.30, 0.025), hue);
  let edge = mix(vec3f(0.24, 0.52, 0.12), vec3f(0.66, 0.72, 0.17), hue);
  var c = mix(coil, leaf, open); 
  let own = fract(it.a * 57.0); c = mix(c, c * mix(vec3f(0.40, 0.60, 0.75), vec3f(1.25, 1.12, 0.8), own), open);
  c = mix(c, mix(coil * 3.0, edge * mix(0.50, 1.1, own), open), smoothstep(0.35, 1.0, tip) * 0.8);
  let face = max(dot(up, sun), 0.0); let rim = pow(1.0 - up.z, 2.0);
  var light = c * (vec3f(1.0, 0.90, 0.66) * mix(1.7, 4.8, open) * face * shade + vec3f(0.34, 0.50, 0.32) * deep
    * mix(0.7, 1.2, open)) + c * vec3f(0.8, 1.0, 0.6) * rim * deep * 1.2;
  // A hi-hat lights up the edges of a few ferns.
  let chosen = step(fract(it.a * 91.0 + y), 0.16);
  light += x * chosen * smoothstep(0.3, 0.7, open) * c * vec3f(1.1, 1.0, 0.9) * (0.5 + 3.5 * smoothstep(0.35, 0.9, tip))
  * (0.35 + 0.65 * face * shade);
  light *= mix(mix(0.22, 0.55, open), 1.0, smoothstep(-0.03, 0.012, h));
  light = light * (1.0 + light * 0.2) / (1.0 + light);
  return vec4f(pow(clamp(light * 1.4, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}`;
const LENS = `// Softens the edges, and darkens the corners a little.
fn color(uv: vec2f) -> vec4f {
  let e = 0.5 / size; let p = (uv - 0.5) * vec2f(aspect, 1.0);
  let it = 0.25 * (a(uv + e) + a(uv - e) + a(uv + vec2f(e.x, -e.y)) + a(uv + vec2f(-e.x, e.y)));
  return vec4f(it.rgb * (1.0 - 0.30 * smoothstep(0.5, 1.05, length(p))), 1.0);
}`;

let flow: Flow = { ...emptyFlow('Moss'), length: LENGTH, width: 1920, height: 1080 };
type Ref = number | [number, number];
const wireOf = (it: Ref) => (typeof it === 'number' ? { node: it, output: 0 } : { node: it[0], output: it[1] });
function wire(it: Ref, to: number, input: number) {
  if (!canConnect(edits.byId(flow), wireOf(it), to, input))
    throw new Error(`${JSON.stringify(it)} doesn't fit into input ${input} of ${to}.`);
  flow = edits.connect(flow, wireOf(it), to, input);
}
function add(
  kind: string,
  name: string,
  settings: Record<string, SettingValue | string> = {},
  inputs: (Ref | null)[] = [],
) {
  const known = KINDS.get(kind)!;
  const [next, id] = edits.add(flow, kind, 0, 0);
  flow = edits.change(next, id, { name });
  for (const [key, value] of Object.entries(settings)) {
    const it = known.settings.find((s) => s.key === key);
    if (!it) throw new Error(`${kind} has no ${key}.`);
    flow = edits.set(flow, id, key, it.kind === 'choice' ? it.options.indexOf(value as string) : value);
  }
  inputs.forEach((it, i) => it !== null && wire(it, id, i));
  return id;
}
const none = { x: 0, y: 0, z: 0, w: 0 };

const drive = (to: number, key: string, it: Ref, channel: number, amount = 1) => {
  flow = edits.drive(flow, to, { key, part: 0, from: wireOf(it), channel, amount });
};
const RANGE = 'From lowest to highest';

const music = add('audio', 'Music', { file: './examples/night-loop.ogg' });

// The kick sends a gust that crosses the picture. The bass has the same pitch, but never comes near the top of the
// range.
const thump = add('spectrum', 'Thump', { bands: 1, low: 110, high: 200, gain: 1.4, fall: 0.05 }, [music]);
const thumpRange = add('overTime', 'Thump, 0 to 1', { how: RANGE, seconds: 12 }, [thump]);
const kick = add('beat', 'Kick', { jump: 1.05, gap: 0.2, floor: 0.75 }, [thumpRange]);
const blow = add('envelope', 'Gust', { rise: 0.05, fall: 0.22, curve: 1.3 }, [kick]);

// Without drums the ferns stretch wide. When the drums are back, they let go at once.
const drumming = add('envelope', 'Drums go on', { rise: 0.02, stay: 1.1, fall: 0.5, curve: 1 }, [kick]);
const quiet = add('formula', 'Quiet', { code: 'x = 1 - a' }, [drumming]);
const stretch = add('smooth', 'Stretch', { rise: 1.1, fall: 0.12 }, [quiet]);

// The bass makes all coils swell, like breathing.
const low = add('spectrum', 'Bass', { bands: 1, low: 35, high: 110, gain: 1.4, fall: 0.15 }, [music]);
const lowRange = add('overTime', 'Bass, 0 to 1', { how: RANGE, seconds: 12 }, [low]);
const slowBass = add('smooth', 'Bass, slower', { rise: 0.45, fall: 0.7 }, [lowRange]);
const slowRange = add('overTime', 'Bass, slower, 0 to 1', { how: RANGE, seconds: 10 }, [slowBass]);
const breath = add('smooth', 'Breath', { rise: 0.45, fall: 0.7 }, [slowRange]);

// When the harmony changes, it is another kind of fern's turn. The notes of the last moment are held against those of
// the last seconds,
// each by how loud the strongest is, so the level of the music doesn't matter.
const pitches = add('spectrum', 'Pitches', { bands: 24, low: 240, high: 1100, gain: 2, fall: 0.3 }, [music]);
const pitchesSlow = add('smooth', 'Pitches, slower', { rise: 0.4, fall: 1.5 }, [pitches]);
const top = add('channels', 'Strongest pitch', { how: 'Largest', first: 1, count: 24 }, [pitchesSlow]);
const each = (line: (i: number) => string) => Array.from({ length: 24 }, (_, i) => line(i + 1));
const notes = add('formula', 'Notes', { code: each((i) => `n${i} = a${i} / max(b, 0.02)`).join('\n') }, [pitches, top]);
const nowNotes = add('smooth', 'Notes now', { rise: 0.8, fall: 0.8 }, [notes]);
const lateNotes = add('smooth', 'Notes of the last seconds', { rise: 2.5, fall: 2.5 }, [notes]);
const turning = add(
  'formula',
  'How different they are',
  { code: `x = (${each((i) => `abs(a${i} - b${i})`).join(' + ')}) / 6` },
  [nowNotes, lateNotes],
);
const changes = add('beat', 'New harmony', { jump: 1.3, gap: 2.4, floor: 0.1 }, [turning]);
const turns = add('count', 'Harmonies so far', { until: 0, step: 1 }, [changes]);
const creep = add('timer', 'The next kind comes', { seconds: 3.2, curve: 'Straight' }, [changes]);
const turn = add('formula', 'Whose turn it is', { code: 'kind = a - 3 * floor(a / 3)\ncome = max(b, 1 - min(1, a))' }, [
  turns,
  creep,
]);

// The hi-hats light up the edges of a few ferns, and other ones each time.
const hiss = add('spectrum', 'Hi-hats', { bands: 1, low: 7000, high: 15000, gain: 3, fall: 0.03 }, [music]);
const hissRange = add('overTime', 'Hi-hats, 0 to 1', { how: RANGE, seconds: 12 }, [hiss]);
const hat = add('beat', 'Hi-hat', { jump: 1.2, gap: 0.09, floor: 0.2 }, [hissRange]);
const glint = add('envelope', 'Glint', { rise: 0.01, fall: 0.16, curve: 1.5 }, [hat]);
const chosen = add('count', 'Which ferns', { step: 0.618034, until: 1 }, [hat]);

// The camera is a mirror, and its picture is never shown: only where a person is, and where they move.
const camera = add('camera', 'Camera, as a mirror', { fit: 'Fill', mirror: 1 });
const people = add('people', 'Where people are', { keep: 'White where they are', soft: 0.3 }, [camera]);
const movement = add('movement', 'What moves', { least: 0.07, seconds: 0.12, show: 'White where it moves' }, [camera]);
const both = add('shader', 'People and movement', { code: WHO, ...none }, [people, movement]);
const who = add('blur', 'With soft edges', { size: 0.012 }, [both]);
const shapeBefore = add('feedback', 'Shape before', { keep: 1, zoom: 1 });
const shape = add('shader', 'Steady shape', { code: STEADY, ...none }, [shapeBefore, who]);
wire(shape, shapeBefore, 0);
const directionBefore = add('feedback', 'Direction before', { keep: 1, zoom: 1 });
const direction = add('shader', 'Which way it moves', { code: DIRECTION, ...none }, [directionBefore, camera]);
wire(direction, directionBefore, 0);
const seen = add('shader', 'What the camera says', { code: SEEN, ...none }, [shape, direction]);

const mouse = add('mouse', 'Mouse');
const hand = add('smooth', 'Hand', { rise: 0.05, fall: 0.05 }, [mouse]);
const late = add('smooth', 'Hand, a moment ago', { rise: 0.08, fall: 0.08 }, [hand]);
const brush = add('formula', 'Brush', { code: 'x = a\ny = a2\nacross = (a - b) * 14\nup = (a2 - b2) * 14' }, [
  hand,
  late,
]);

const fieldBefore = add('feedback', 'Field before', { keep: 1, zoom: 1 });
const field = add('shader', 'Field', { code: FIELD, ...none }, [fieldBefore, seen]);
wire(field, fieldBefore, 0);
['x', 'y', 'z', 'w'].forEach((key, i) => drive(field, key, brush, i));
const gustBefore = add('feedback', 'Wind before', { keep: 1, zoom: 1 });
const gust = add('shader', 'Wind', { code: GUST, ...none }, [gustBefore]);
wire(gust, gustBefore, 0);
drive(gust, 'x', blow, 0);

const postures = add('shader', 'Each fern', { code: EACH, ...none }, [field, gust]);
drive(postures, 'x', turn, 0);
drive(postures, 'y', turn, 1);
drive(postures, 'z', breath, 0);
drive(postures, 'w', stretch, 0);
const ferns = add('shader', 'Ferns', { code: FERNS, ...none }, [postures, field]);
const soft = add('blur', 'Ferns, softer', { size: 0.014 }, [ferns]);
const light = add('shader', 'Light', { code: LIGHT, ...none }, [ferns, soft]);
drive(light, 'x', glint, 0);
drive(light, 'y', chosen, 0);
const lens = add('shader', 'Lens', { code: LENS, ...none }, [light]);
add('screen', 'Screen', {}, [lens]);
add('speaker', 'Speaker', { volume: 0.7 }, [music]);
add('record', 'Record', {}, [lens, music]);

const nodes = () => edits.byId(flow);
flow = edits.tidy(flow, undefined, (node) => {
  const { inputs, outputs } = portsOf(nodes(), node);
  return edits.HEADER + edits.previewOf(node) + Math.max(inputs.length, outputs.length) * edits.PORT + 10;
});
writeFileSync(process.env.MOSS_OUT ?? 'public/examples/moss.yggf', `${JSON.stringify(flow, null, 1)}\n`);

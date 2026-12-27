/**
 * Writes "Loom": a cloth of thousands of threads that the music weaves. What plays now is woven at the near edge, and
 * what played before goes away over the hills. Run it with `node --experimental-strip-types scripts/loom.ts`.
 */
import { writeFileSync } from 'node:fs';
import { KINDS } from '../nodes/catalog.ts';
import * as edits from '../src/flow/edits.ts';
import { canConnect, emptyFlow, portsOf, type Flow, type SettingValue } from '../src/flow/types.ts';

/** Four times the song, so the music doesn't jump when the timeline starts over. */
const LENGTH = 128;

/**
 * The cloth lies on the ground: x goes across it, and z goes away from us. Its rows are counted from 0 to 1023 and then
 * again, which is more
 * than can be seen. HEAD is the row that is woven now, and it lies at FRONT. Nearer to us there are only the long
 * threads.
 *
 * Rows is an image that remembers, with 0.0008 less in each frame. Its first line has a pixel for each row, with what
 * was heard when it was woven:
 * how thick, which harmony (0 to 4, and then again), where the melody was, and whether the kick beat it in. The second
 * line has the kick of the last 8 seconds.
 * The third has the row and the time of the last frame, and what everything needs to know now.
 *
 * Hills is an image with the cloth seen from above: how high it lies, how far the finger has pulled it across and away,
 * and how much light gets there.
 */
const SHARED = `const FINE = 62.0; const MANY = 1024.0; const FRONT = -0.5; const TURN = 6.2831853;
const CORNER = vec2f(-2.6, -1.4); const PER = 64.0; const MAP = vec2f(912.0, 832.0);
fn chance(p: vec2f) -> f32 { var q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z); }
fn cloud(p: vec2f) -> f32 {
  let i = floor(p); let f = p - i; let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(chance(i), chance(i + vec2f(1.0, 0.0)), u.x),
    mix(chance(i + vec2f(0.0, 1.0)), chance(i + 1.0), u.x), u.y);
}
`;

const HEARD = `// What the rows will remember: how heavy the bass is, the harmony, the melody, and how silent it is.
fn color(uv: vec2f) -> vec4f { return vec4f(x, y, z, w); }`;

const ROWS = `// Remembers what was heard when each row was woven. a is this image in the frame before, and b is what is
// heard now.
// x is the row that is woven now, y is the kick, z is the hi-hats with the number of the last one, and w is how loose
// the cloth is.
${SHARED}
fn color(uv: vec2f) -> vec4f {
  let at = vec2i(uv * size); if (at.y > 2) { return vec4f(0.0); }
  let was = textureLoad(image_a, at, 0) + 0.0008; let last = textureLoad(image_a, vec2i(0, 2), 0) + 0.0008;
  let begun = textureLoad(image_a, vec2i(1, 2), 0).r > 0.5;
  if (at.y == 2) {
    if (at.x == 0) { return vec4f(floor(x) / MANY, fract(x), floor(time) / 256.0, fract(time)); }
    if (at.x == 1) { return vec4f(1.0, w, z, 0.0); }
    return vec4f(0.0);
  }
  if (at.y == 1) {
    if (at.x > 511) { return vec4f(0.0); }
    let before = floor((round(last.b * 256.0) + last.a) * 60.0 + 0.02); let now = floor(time * 60.0 + 0.02);
    let new_ = now - before;
    let mine = (f32(at.x) - before - 1.0) - 512.0 * floor((f32(at.x) - before - 1.0) / 512.0);
    if (!begun) { return vec4f(0.0); }
    if (new_ > 0.0 && new_ < 60.0 && mine < new_) { return vec4f(y, 0.0, 0.0, 1.0); }
    return round(was * 1024.0) / 1024.0;
  }
  let id = f32(at.x); if (id >= MANY) { return vec4f(0.0); }
  let before = round(last.r * MANY); let new_ = floor(x) - before - MANY * floor((floor(x) - before) / MANY);
  let mine = (id - before - 1.0) - MANY * floor((id - before - 1.0) / MANY);
  let isNew = begun && new_ < 200.0 && mine < new_;
  if (begun && !isNew) { return round(was * 1024.0) / 1024.0; }
  let heard = b(uv);
  // Without music the loom goes on, and makes up a song.
  let k = id / MANY * TURN; let part = floor(id / 128.0); let share = smoothstep(0.0, 0.5, fract(id / 128.0));
  let own = vec4f(0.42 + 0.36 * sin(k * 5.0 + 1.0) * sin(k * 3.0), fract((part + share) / 4.0), 0.5 + 0.28
    * sin(k * 9.0) + 0.17 * sin(k * 22.0 + 1.0), step(fract(id / 32.0), 0.3));
  let song = vec4f(heard.r, fract(heard.g / 4.0), heard.b, step(0.12, y));
  let it = select(song, own, !begun || heard.a > 0.5);
  return round(clamp(it, vec4f(0.0), vec4f(0.999)) * 1024.0) / 1024.0;
}`;

const HILLS = `// The cloth from above: how high it lies, how far it is pulled, and how much light reaches it. a is this
// image in the frame before, and b is Rows.
// x and y are the finger on the picture, z is whether it touches, and w is how far the folds have moved by themselves.
${SHARED}
const EYE = vec3f(0.3, 2.35, -2.3);
fn line(i: i32) -> vec4f { return textureLoad(image_b, vec2i(i, 2), 0) + 0.0008; }
fn kick_at(ago: f32) -> f32 {
  let clock = line(0); let i = (round(clock.b * 256.0) + clock.a - ago) * 60.0 - 0.5 + 512.0; let k = floor(i);
  return mix(textureLoad(image_b, vec2i(i32(k) % 512, 1), 0).r, textureLoad(image_b, vec2i((i32(k) + 1) % 512, 1), 0).r,
    i - k);
}
fn bass_of(row: f32) -> f32 { return textureLoad(image_b, vec2i(i32(row - MANY * floor(row / MANY)), 0), 0).r; }
fn high(p: vec2f, head: f32, loose: f32) -> f32 {
  // The folds are in the cloth and go along with it. Each goes around a whole number of times in 1024 rows.
  let k = TURN / (MANY / FINE); let v = p.y - FRONT - head / FINE;
  let q = vec2f(p.x + 0.35 * sin(v * 2.0 * k + 1.0 + w), 0.35 * sin(p.x * 0.7)); let slow = 0.5 * sin(w + p.x * 0.3);
  let one = sin(q.x * 1.25 + (v + q.y) * 2.0 * k + 0.5 + slow);
  let two = sin((v + q.y) * 5.0 * k - q.x * 0.6 + 1.9 * sin(q.x * 0.35 + w));
  let ripple = sin(q.x * 5.1 + (v + q.y) * 6.0 * k + 2.0 * sin(v * 3.0 * k));
  // Slack cloth lies in deeper folds, and tight cloth is flatter.
  let deep = 0.80 + 0.42 * loose;
  var h = (0.40 * one * abs(one) + 0.28 * (1.0 - sqrt(two * two + 0.012)) * (0.6 + 0.4 * sin(q.x * 0.8 + w)) + 0.05
    * ripple) * deep;
  // Near the loom it is held straight.
  h = mix(-0.02, h, smoothstep(-0.3, 1.5, p.y - FRONT));
  // The wave of each kick goes from the loom to the far end, slower at the sides.
  let far = max(p.y - FRONT + 0.10 * (p.x - 1.5) * (p.x - 1.5) * 0.4 + 0.12 * sin(p.x * 2.1), 0.0); let ago = far / 6.5;
  // Rows with much bass in them are thick, so the cloth swells there.
  let row = head - (p.y - FRONT) * FINE - 0.5; var heavy = 0.0;
  for (var i = -2.0; i < 2.5; i += 1.0) { let r = floor(row + i * 1.5); let it = row + i * 1.5 - r;
    heavy += mix(bass_of(r), bass_of(r + 1.0), it) * 0.2; }
  h += 0.045 * smoothstep(0.15, 0.9, heavy) * smoothstep(0.0, 0.25, p.y - FRONT) * (1.0 - 0.7 * loose);
  return h + 0.10 * kick_at(ago) * smoothstep(0.0, 0.5, p.y - FRONT) * exp(-far * 0.07);
}
fn before(p: vec2f) -> vec4f { return a(clamp((p - CORNER) * PER, vec2f(1.0), MAP - 1.0) / size); }
fn color(uv: vec2f) -> vec4f {
  let at = floor(uv * size); let clock = line(0); let head = round(clock.r * MANY) + clock.g; let loose = line(1).g;
  let memory = vec2i(920, 0); let hit = textureLoad(image_a, memory, 0) + 0.0008;
  let old = textureLoad(image_a, memory + vec2i(1, 0), 0) + 0.0008;
  if (at.y < 1.0 && at.x >= 920.0) {
    if (at.x > 922.0) { return vec4f(0.0); }
    if (at.x == 921.0) { return hit; }
    if (at.x == 922.0) { return vec4f(clock.r, clock.g, 0.0, 1.0); }
    // Where the finger is on the cloth.
    let s = (vec2f(x, y) - 0.5) * vec2f(aspect, -1.0); let ahead = normalize(vec3f(0.35, -0.72, 1.0));
    let right = normalize(cross(vec3f(0.12, 1.0, 0.0), ahead));
    let ray = normalize(ahead * 1.45 + right * s.x + cross(ahead, right) * s.y); var t = 1.3 / max(-ray.y, 0.05);
    for (var i = 0; i < 60; i++) { let p = EYE + ray * t; let gap = p.y - before(p.xz).r + 1.0; if (gap < 0.004) {
        break; } t += gap * 0.5; }
    let p = (EYE + ray * t).xz; return vec4f((p + 4.0) / 16.0, z, 1.0);
  }
  if (any(at >= MAP)) { return vec4f(0.0); }
  let p = CORNER + (at + 0.5) / PER; let press = length(p - hit.rg * 16.0 + 4.0);
  // The finger also presses the cloth down.
  let h = high(p, head, loose) - 0.13 * exp(-press * press / 0.10) * hit.b;
  // What is pulled goes along with the cloth, spreads a little and goes back.
  let last = textureLoad(image_a, memory + vec2i(2, 0), 0) + 0.0008; var moved = head - round(last.r * MANY) - last.g;
  moved -= MANY * round(moved / MANY);
  if (last.a < 0.5 || abs(moved) > 60.0) { return vec4f(h + 1.0, 0.75, 0.75, 1.0); }
  let o = p - vec2f(0.0, moved / FINE); let e = 1.6 / PER;
  let center = round((before(o).gb + 0.0008) * 2048.0) / 2048.0;
  let around = 0.25 * (before(o + vec2f(e, 0.0)).gb + before(o - vec2f(e, 0.0)).gb + before(o + vec2f(0.0, e)).gb
    + before(o - vec2f(0.0, e)).gb) + 0.0008;
  var pull = (mix(center, around, 0.10) - 0.75) * 2.0; pull *= 0.986;
  pull -= sign(pull) * min(abs(pull), vec2f(0.0012));
  let finger = hit.rg * 16.0 - 4.0; let from_ = old.rg * 16.0 - 4.0; let touch = min(hit.b, old.b);
  if (touch > 0.02) {
    let way = finger - from_; let away = p - finger; let far = length(away);
    pull += clamp(way, vec2f(-0.3), vec2f(0.3)) * 0.9 * exp(-far * far / 0.16) * touch;
    // The threads part around it.
    // The long threads are pushed aside, and the rows stretch over the gap.
    let slit = length(away * vec2f(1.0, 0.62)) / (0.21 + 0.05 * sin(p.x * 31.0 + p.y * 17.0));
    let part = away * vec2f(0.93, 0.35) * exp(-pow(slit, 4.0));
    pull += (part - pull) * 0.13 * exp(-pow(slit, 4.0)) * touch;
  }
  pull = clamp(pull, vec2f(-0.48), vec2f(0.48));
  // The shadows of the hills, by the heights of the frame before.
  let sun = normalize(vec3f(-0.75, 0.62, 0.35)); var shade = 1.0;
  for (var i = 0; i < 22; i++) { let far = 0.05 + 0.075 * f32(i); let q = vec3f(p.x, h, p.y) + sun * far;
    if (q.y > 1.1) { break; }
    shade = min(shade, clamp(0.5 + (q.y + 1.0 - before(q.xz).r) / (0.18 * far + 0.01), 0.0, 1.0)); }
  return vec4f(h + 1.0, pull * 0.5 + 0.75, shade);
}`;

const CLOTH = `// The picture. For each pixel: where it hits the cloth, and which threads lie there. a is Hills, and b
// is Rows.
${SHARED}
const EYE = vec3f(0.3, 2.35, -2.3); const SUN = vec3f(-0.7252, 0.5995, 0.3384);
const YELLOW = vec3f(0.92, 0.36, 0.004); const INK = vec3f(0.018, 0.012, 0.060); const FIRE = vec3f(0.70, 0.050, 0.010);
const WINE = vec3f(0.20, 0.006, 0.055); const LILAC = vec3f(0.50, 0.24, 0.90);
var<private> head: f32; var<private> loose: f32; var<private> plucked: f32; var<private> which: f32;
fn land(p: vec2f) -> vec4f { return a(clamp((p - CORNER) * PER, vec2f(1.0), MAP - 1.0) / size); }
fn high(p: vec2f) -> f32 { return land(p).r - 1.0; }
fn row_of(r: f32) -> vec4f { return textureLoad(image_b, vec2i(i32(r - MANY * floor(r / MANY)), 0), 0) + 0.0008; }
fn again(r: f32) -> f32 { return r - MANY * floor(r / MANY); }
// Which way threads go over each other. Each harmony has a weave of its own: diamonds, long floats, ribs and steps.
fn over(row: f32, warp: f32, kind: f32) -> f32 {
  var it = 0.0;
  // What the kick pushes in lies on top, as a band of one color.
  if (kind > 3.5) { it = step(fract((row * 3.0 + warp) * 0.125 + 0.01), 0.87); }
  else if (kind < 0.5) { it = step(fract((row + abs(warp - 24.0 * round(warp / 24.0))) * 0.125), 0.5); }
  else if (kind < 1.5) { it = step(fract((row * 3.0 + warp) * 0.125 + 0.01), 0.75); }
  else if (kind < 2.5) {
    it = step(fract((abs(row - 16.0 * round(row / 16.0)) + abs(warp - 16.0 * round(warp / 16.0))) * 0.125), 0.5); }
  else { it = step(fract((row + warp) * 0.25), 0.5); }
  return it * 2.0 - 1.0;
}
fn middle(k: f32, s: f32) -> f32 { return 0.5 + 0.34 * (chance(vec2f(k, s)) - 0.5); }
fn thick(k: f32, s: f32) -> f32 { let c = chance(vec2f(k, s + 9.0)); return 0.84 + 0.30 * c + 0.22 * step(0.94, c); }
fn row_dye(row: f32, it: vec4f, kind: f32) -> vec3f {
  let main = array<vec3f, 4>(YELLOW, FIRE, YELLOW, WINE)[i32(kind) % 4];
  let beat = array<vec3f, 4>(INK, YELLOW, FIRE, YELLOW)[i32(kind) % 4];
  return select(main, beat, it.a > 0.5) * (0.72 + 0.56 * chance(vec2f(row, 8.0)));
}
fn warp_dye(warp: f32, row: f32, kind: f32) -> vec3f {
  let edge = sin(warp * 0.021 + 0.9) + 0.6 * sin(warp * 0.052 + row * TURN / MANY * 3.0) + 0.35
    * (chance(vec2f(warp, 6.0)) - 0.5);
  let one = array<vec3f, 4>(INK, INK, WINE, INK)[i32(kind) % 4];
  let two = array<vec3f, 4>(YELLOW, YELLOW, INK, FIRE)[i32(kind) % 4];
  return select(one, two, edge > 0.1) * (0.72 + 0.56 * chance(vec2f(warp, 18.0)));
}
fn weave(row: f32) -> f32 { let it = row_of(row);
  return select(0.0, 4.0, it.a > 0.5) + floor(fract(it.g + chance(vec2f(again(row), 71.0)) * 0.2499) * 4.0); }
struct Hit { z: f32, d: f32, along: f32, kind: f32, id: f32, dye: vec3f }
// The threads at a place, in threads across and rows along. grow is how far they are pulled apart there.
fn threads(c: vec2f, grow: vec2f) -> Hit {
  var best = Hit(-2.0, 0.0, 0.0, 0.0, 0.0, vec3f(0.0)); let row = floor(c.y); let warp = floor(c.x);
  let woven = row < head;
  let mine = row_of(row);
  let kind = select(0.0, 4.0, mine.a > 0.5) + floor(fract(mine.g + chance(vec2f(again(row), 71.0)) * 0.2499) * 4.0);
  // Slack threads are thin and lie anywhere. The bass makes them thick.
  let slack = loose * smoothstep(0.1, 0.7, cloud(c * 0.045 + vec2f(0.0, 0.0)) * 0.8 + loose * 0.55);
  let size_ = mix(0.22 + 0.44 * smoothstep(0.2, 0.85, mine.r), 0.20, slack);
  let sway = slack * 0.26;
  if (woven) {
    let l = c.x - 0.5; let j = floor(l);
    let up = mix(over(row, j, kind), over(row, j + 1.0, kind), smoothstep(0.1, 0.9, l - j));
    let half = size_ * thick(again(row), 1.0) * min(grow.y, 1.0)
      * (1.0 + 0.3 * (cloud(vec2f(c.x * 0.23, again(row) * 3.7)) - 0.5));
    let d = (c.y - row - middle(again(row), 1.0) - sway * sin(c.x * 0.31 + again(row) * 2.4)) / half;
    if (abs(d) < 1.0) { let z = 0.34 * up + 1.2 * half * sqrt(1.0 - d * d);
      best = Hit(z, d, c.x, 1.0, again(row), row_dye(again(row), mine, kind)); }
  }
  let l = c.y - 0.5; let j = floor(l); let f = smoothstep(0.1, 0.9, l - j);
  var up = 0.55 * (2.0 * step(fract(warp * 0.5), 0.25) - 1.0); 
  if (woven) { up = -mix(over(j, warp, weave(j)), over(j + 1.0, warp, weave(j + 1.0)), f); }
  let near = floor(fract(mine.g + chance(vec2f(warp, 72.0)) * 0.2499) * 4.0);
  let half = select(0.30, size_, woven) * thick(warp, 2.0) * min(grow.x, 1.0)
    * (1.0 + 0.3 * (cloud(vec2f(again(row) * 0.0 + c.y * 0.23, warp * 3.7)) - 0.5));
  let d = (c.x - warp - middle(warp, 2.0) - sway * sin(c.y * 0.29 + warp * 2.1)) / half;
  if (abs(d) < 1.0) { let z = 0.34 * up + 1.2 * half * sqrt(1.0 - d * d); if (z > best.z) {
      best = Hit(z, d, c.y, 0.0, warp, warp_dye(warp, again(row),
      select(floor(row_of(floor(head)).g * 4.0), near, woven))); } }
  best.z += 0.09 * sin((best.along * 0.9 + best.d * 0.62 + chance(vec2f(best.id, 2.0))) * TURN * 1.0)
    * step(-1.0, best.z);
  return best;
}
// How far the melody is from here, on which side, and how far along.
fn melody(c: vec2f) -> vec3f {
  var best = vec3f(99.0, 0.0, 0.0); let first = floor(c.y - 0.5) - 4.0;
  var from_ = vec2f(row_of(first).b * 104.0 - 8.0, first + 0.5);
  for (var i = 1.0; i < 11.0; i += 1.0) {
    if (first + i + 1.0 > head) { break; }
    let to = vec2f(row_of(first + i).b * 104.0 - 8.0, first + i + 0.5); let way = to - from_; let o = c - from_;
    let near = o - way * clamp(dot(o, way) / dot(way, way), 0.0, 1.0); let far = length(near);
    if (far < abs(best.x)) { let turn = normalize(vec2f(way.y, -way.x)); best = vec3f(far, near / max(far, 0.001)); }
    from_ = to;
  }
  return best;
}
struct Yarn { dye: vec3f, normal: vec3f, dark: f32, clear: f32 }
fn yarn(c: vec2f, grow: vec2f, clear: f32) -> Yarn {
  let hit = threads(c, grow); let e = 0.07;
  var bump = vec2f(threads(c + vec2f(e, 0.0), grow).z - hit.z, threads(c + vec2f(0.0, e), grow).z - hit.z) / e;
  bump = clamp(bump, vec2f(-2.2), vec2f(2.2)) * 0.62 * clear;
  var it = Yarn(hit.dye, vec3f(-bump.x, 1.0, bump.y), 1.0, step(-1.5, hit.z));
  // Fibers go around the thread, and the edges of a thread are darker.
  let fiber = cloud(vec2f(hit.along * 2.2 + hit.d * 1.5, hit.d * 5.0 + hit.id * 7.0));
  it.dye *= mix(1.0, 0.74 + 0.52 * fiber, clear);
  it.dark = mix(1.0, (0.35 + 0.65 * smoothstep(-0.45, 0.6, hit.z)) * (0.6 + 0.4 * smoothstep(1.0, 0.5, abs(hit.d))),
    clear);
  // The shadow of a higher thread beside it.
  for (var i = 1; i < 3; i++) { let far = 0.36 * f32(i);
    it.dark *= 1.0 - 0.45 * clamp(threads(c + vec2f(-0.9, -0.42) * far, grow).z - hit.z - far * 0.55, 0.0, 1.0)
    * clear; }
  let top = max(hit.z, -0.6);
  // A few loose threads lie on the cloth, and the hi-hats pluck them.
  if (c.y < head) { for (var k = 0; k < 5; k++) {
    let n_ = f32(k);
    let mine = step(0.36, chance(vec2f(n_, floor(which) + 13.0)));
    let hum = plucked * mine * 9.0 * sin((head - c.y) * 0.085 * (1.0 + 0.2 * n_)) * sin(time * TURN * (11.0 + n_) + n_);
    let u = -36.0 + 78.0 * n_ + 9.0 * sin(c.y * TURN / MANY * (5.0 + n_) + n_ * 2.0) + hum; let d = (c.x - u) / 0.62;
    let lift = 1.0 * sin((c.y + n_ * 19.0) * TURN / 64.0) + 1.25 + 1.5 * plucked * mine;
    if (abs(d) < 1.0 && lift + 0.6 * sqrt(1.0 - d * d) > top) {
      it.dye = mix(FIRE, vec3f(1.0, 0.80, 0.55), sqrt(plucked) * mine);
      it.normal = vec3f(d * 0.9, 1.0, 0.3 * sin((c.y * 0.7 + d * 0.6) * TURN) * clear); it.dark = 1.0; it.clear = 1.0; }
    else if (abs(d - 1.1) < 1.0 && lift > top) { it.dark *= 0.55; }
  } }
  // The melody.
  if (c.y < head) {
    let line = melody(c); let d = line.x / 1.15; let lift = 1.1 * sin(c.y * TURN / 32.0) + 1.5;
    if (d < 1.0 && lift + 0.9 * sqrt(1.0 - d * d) > top) {
      let ply = sin((dot(c, vec2f(0.33, 0.36)) + dot(line.yz, vec2f(0.4, -0.4)) * d) * TURN);
      it.dye = LILAC * (1.0 - 0.40 * smoothstep(0.2, -0.9, ply)) * (0.8 + 0.4 * fiber);
      it.normal = vec3f(line.y * d * 1.2, 1.0, -line.z * d * 1.2) + vec3f(0.2, 0.0, -0.2) * ply;
      it.dark = 0.5 + 0.5 * smoothstep(1.0, 0.5, d); it.clear = 1.0;
    } else if (d < 2.0 && line.y > -0.3) { it.dark *= mix(0.45, 1.0, smoothstep(0.9, 2.0, d)); }
  }
  return it;
}
fn seen(uv: vec2f) -> vec3f {
  let s = (uv - 0.5) * vec2f(aspect, -1.0); let ahead = normalize(vec3f(0.35, -0.72, 1.0));
  let right = normalize(cross(vec3f(0.12, 1.0, 0.0), ahead)); let up = cross(ahead, right);
  let ray = normalize(ahead * 1.45 + right * s.x + up * s.y);
  var t = (EYE.y - 1.0) / max(-ray.y, 0.05); var last = t;
  for (var i = 0; i < 70; i++) { let p = EYE + ray * t; let gap = p.y - high(p.xz); if (gap < 0.0008 * t) { break; }
    last = t; t += gap * 0.5; }
  let p = EYE + ray * t; let e = 1.5 / PER; let here = land(p.xz);
  let r = land(p.xz + vec2f(e, 0.0)); let l = land(p.xz - vec2f(e, 0.0)); let f = land(p.xz + vec2f(0.0, e));
  let n_ = land(p.xz - vec2f(0.0, e));
  let slope = vec2f(r.r - l.r, f.r - n_.r) / (2.0 * e); let big = normalize(vec3f(-slope.x, 1.0, -slope.y));
  let grow = clamp(1.0 - vec2f(r.g - l.g, f.b - n_.b) / e, vec2f(0.02), vec2f(3.0));
  // Four places in the pixel, on the plane that the cloth is in there.
  let from_eye = dot(p - EYE, big);
  let px = normalize(ahead * 1.45 + right * (s.x + 1.0 / size.y) + up * s.y);
  let py = normalize(ahead * 1.45 + right * s.x + up * (s.y + 1.0 / size.y));
  let dx = clamp((px * from_eye / min(dot(px, big), -0.02) - ray * t).xz * FINE, vec2f(-6.0), vec2f(6.0));
  let dy = clamp((py * from_eye / min(dot(py, big), -0.02) - ray * t).xz * FINE, vec2f(-6.0), vec2f(6.0));
  let foot = max(length(dx), length(dy)); let clear = 1.0 - smoothstep(0.7, 2.6, foot);
  let z_ = p.z - (here.b - 0.75) * 2.0 - FRONT; let k = TURN / (MANY / FINE); let v = z_ - head / FINE;
  let bend = 0.035 * vec2f(sin(v * 6.0 * k + p.x * 1.7), sin(p.x * 2.3 + v * 4.0 * k)) * smoothstep(0.0, 0.6, z_);
  let c = vec2f(p.x - (here.g - 0.75) * 2.0 + 0.13 * slope.x + bend.x, z_ + (0.13 * slope.y + bend.y)
    * smoothstep(0.0, 0.5, z_)) * FINE;
  var sum = vec3f(0.0);
  for (var i = 0; i < 3; i++) {
    let o = array<vec2f, 3>(vec2f(-0.18, 0.36), vec2f(0.18, 0.0), vec2f(-0.05, -0.38))[i];
    let q = c + dx * o.x + dy * o.y;
    let it = yarn(vec2f(q.x, head - q.y), grow, clear);
    let n = normalize(vec3f(-slope.x, 1.0, -slope.y) + vec3f(it.normal.x, 0.0, it.normal.z));
    let lit = max(dot(n, SUN), 0.0); let hollow = 0.4 + 0.6 * smoothstep(-0.5, 0.45, here.r - 1.0);
    let light = vec3f(1.0, 0.95, 0.86) * lit * here.a * 1.4 + vec3f(0.62, 0.66, 0.92) * (0.18 * hollow + 0.10 * n.y);
    let shine = pow(max(dot(n, normalize(SUN - ray)), 0.0), 22.0) * 0.06 * here.a;
    // Where there is no thread, light comes through from below.
    let below = mix(vec3f(0.010, 0.006, 0.020), mix(vec3f(1.0, 0.26, 0.03), vec3f(1.0, 0.70, 0.24),
      cloud(c * vec2f(0.016, 0.02) + 3.0) * 0.8 + 0.25 * cloud(c * 0.05)) * 1.1,
      smoothstep(0.05, 0.55, max(loose, 1.0 - min(grow.x, grow.y))));
    let glow = it.dye * vec3f(1.0, 0.75, 0.5) * 0.35 * loose;
    let one = mix(below, (it.dye * light + shine) * it.dark + glow, it.clear);
    sum += pow(clamp(one, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
  }
  return sum / 3.0;
}
fn color(uv: vec2f) -> vec4f {
  let clock = textureLoad(image_b, vec2i(0, 2), 0) + 0.0008; let now = textureLoad(image_b, vec2i(1, 2), 0) + 0.0008;
  head = round(clock.r * MANY) + clock.g + MANY; loose = now.g; which = floor(now.b); plucked = fract(now.b) / 0.98;
  time = given.time;
  return vec4f(0.5 * (seen(uv + vec2f(-0.25, 0.12) / size) + seen(uv + vec2f(0.25, -0.12) / size)), 1.0);
}`;

let flow: Flow = { ...emptyFlow('Loom'), length: LENGTH, width: 1920, height: 1080 };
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
const drive = (to: number, key: string, it: Ref, channel: number, amount = 1) => {
  flow = edits.drive(flow, to, { key, part: 0, from: wireOf(it), channel, amount });
};
const RANGE = 'From lowest to highest';

const music = add('audio', 'Music', { file: './examples/night-loop.ogg' });

// Whether there is any music at all. Without it, the loom makes up its own.
const loud = add('loudness', 'Loudness', { gain: 3 }, [music]);
const loudest = add('overTime', 'Loudest lately', { how: 'Highest', seconds: 3 }, [loud]);
const silent = add('formula', 'Silence', { code: 'x = step(a, 0.01)' }, [loudest]);

// The kick. The bass has the same pitch, but never comes near the top of the range.
const thump = add('spectrum', 'Thump', { bands: 1, low: 110, high: 200, gain: 1.4, fall: 0.05 }, [music]);
const thumpRange = add('overTime', 'Thump, 0 to 1', { how: RANGE, seconds: 12 }, [thump]);
const kick = add('beat', 'Kick', { jump: 1.05, gap: 0.2, floor: 0.75 }, [thumpRange]);
const push = add('envelope', 'Push', { rise: 0.02, fall: 0.2, curve: 1.6 }, [kick]);
const drumming = add('envelope', 'Drums go on', { rise: 0.05, stay: 0.7, fall: 1.2, curve: 1 }, [kick]);

const low = add('spectrum', 'Bass', { bands: 1, low: 35, high: 110, gain: 1.4, fall: 0.15 }, [music]);
const lowRange = add('overTime', 'Bass, 0 to 1', { how: RANGE, seconds: 12 }, [low]);
const bass = add('smooth', 'Bass, softer', { rise: 0.05, fall: 0.35 }, [lowRange]);

// Without drums the cloth goes slack, and when they come back it is pulled tight at once. Without any music it stays as
// it is.
const wants = add('formula', 'Slack', { code: 'x = (1 - a) * (1 - b)' }, [drumming, silent]);
const loose = add('smooth', 'Loose', { rise: 1.4, fall: 0.12 }, [wants]);

// How many rows are woven a second. Each kick pushes a band in at once.
const speed = add('formula', 'Rows a second', { code: 'x = 14 + 8 * b + 150 * a' }, [push, loose]);
const row = add('accumulate', 'Row', { times: 1, wrap: 1024 }, [speed]);

const hiss = add('spectrum', 'Hi-hats', { bands: 1, low: 7000, high: 15000, gain: 3, fall: 0.03 }, [music]);
const hissTop = add('overTime', 'Loudest hi-hat', { how: 'Highest', seconds: 12 }, [hiss]);
const hissRange = add('formula', 'Hi-hats, 0 to 1', { code: 'x = a / max(b, 0.1)' }, [hiss, hissTop]);
const tick = add('beat', 'Each hi-hat', { jump: 1.15, gap: 0.1, floor: 0.3 }, [hissRange]);
const pluck = add('envelope', 'Pluck', { rise: 0.01, fall: 0.4, curve: 1.8 }, [tick]);
const strand = add('count', 'Which threads', { step: 1, until: 16 }, [tick]);
const shiver = add('formula', 'Shiver', { code: 'x = b + 0.98 * a' }, [pluck, strand]);

// The harmony: how much of the sound each pitch has, now and lately. When those two differ the most, the chord has
// changed.
const pitches = add('spectrum', 'Pitches', { bands: 24, low: 240, high: 640, gain: 2, fall: 0.3 }, [music]);
const chord = add('smooth', 'Chord', { rise: 0.3, fall: 0.3 }, [pitches]);
const whole = add('channels', 'All pitches', { how: 'Sum', first: 1, count: 24 }, [chord]);
const pitch = Array.from({ length: 24 }, (_, i) => i + 1);
const share = add('formula', 'Share of each', { code: pitch.map((i) => `n${i} = a${i} / max(b, 0.05)`).join('\n') }, [
  chord,
  whole,
]);
const lately = add('smooth', 'Lately', { rise: 1.5, fall: 1.5 }, [share]);
const differs = add('formula', 'How different', { code: `x = ${pitch.map((i) => `abs(a${i} - b${i})`).join(' + ')}` }, [
  share,
  lately,
]);
const most = add('overTime', 'Most lately', { how: 'Highest', seconds: 4 }, [differs]);
const isNew = add('formula', 'Is it new?', { code: 'x = step(max(0.12, 0.7 * b), a)' }, [differs, most]);
const turnsNew = add('logic', 'It is new', { test: 'A is more than B', b: 0.5 }, [isNew]);
const changes = add('someEvents', 'New harmony', { every: 1, chance: 1, gap: 3.2 }, [[turnsNew, 1]]);
const harmonies = add('count', 'Harmonies', { step: 1, until: 4 }, [changes]);
const taking = add('timer', 'Taking over', { seconds: 2.5, curve: 'Straight' }, [changes]);
const harmony = add('formula', 'Harmony', { code: 'x = b + 3 + min(a, 0.999)' }, [taking, harmonies]);

// The melody: where the loudest notes are, from low to high.
const tune = add('spectrum', 'Tune', { bands: 16, low: 480, high: 1400, gain: 3, fall: 0.06 }, [music]);
const sixteen = Array.from({ length: 16 }, (_, i) => i + 1);
const tuneTop = add('channels', 'Loudest note', { how: 'Largest', first: 1, count: 16 }, [tune]);
const note = add(
  'formula',
  'Which note',
  {
    code:
      `up = ${sixteen.map((i) => `${((i - 0.5) / 16).toFixed(3)} * pow(a${i} / max(b, 0.001), 5)`).join(' + ')}` +
      `\nall = ${sixteen.map((i) => `pow(a${i} / max(b, 0.001), 5)`).join(' + ')}`,
  },
  [tune, tuneTop],
);
const place = add('formula', 'Note, 0 to 1', { code: 'x = (a + 0.05) / (a2 + 0.1)' }, [note]);
// The line follows the way the notes go, not each of them, and uses the whole width of what they did lately.
const way = add('smooth', 'Which way it goes', { rise: 0.5, fall: 0.5 }, [place]);
const highest = add('overTime', 'Highest note', { how: 'Highest', seconds: 10 }, [way]);
const lowest = add('overTime', 'Lowest note', { how: 'Lowest', seconds: 10 }, [way]);
const both = add('mix', 'Highest and lowest', { how: 'Side by side' }, [highest, lowest]);
const wide = add('formula', 'As wide as it goes', { code: 'x = 0.08 + 0.84 * (a - b2) / max(b - b2, 0.2)' }, [
  way,
  both,
]);
const line = add('smooth', 'Melody', { rise: 0.12, fall: 0.12 }, [wide]);

const mouse = add('mouse', 'Mouse');
const under = add(
  'formula',
  'Finger',
  { code: 'x = a * 0.5 + 0.5\ny = 0.5 - a2 * 0.5\ntouch = min(1, (abs(a) + abs(a2)) * 1000)' },
  [mouse],
);
const drift = add('formula', 'Folds', { code: `x = 0.9 * sin(t * 6.2831853 / ${LENGTH} * 3)` });

const none = { x: 0, y: 0, z: 0, w: 0 };
const heard = add('shader', 'What is heard', { code: HEARD, ...none });
drive(heard, 'x', bass, 0);
drive(heard, 'y', harmony, 0);
drive(heard, 'z', line, 0);
drive(heard, 'w', silent, 0);
const rowsBefore = add('feedback', 'Rows before', { keep: 1, zoom: 1 });
const rows = add('shader', 'Rows', { code: ROWS, ...none }, [rowsBefore, heard]);
wire(rows, rowsBefore, 0);
drive(rows, 'x', row, 0);
drive(rows, 'y', push, 0);
drive(rows, 'z', shiver, 0);
drive(rows, 'w', loose, 0);
const hillsBefore = add('feedback', 'Hills before', { keep: 1, zoom: 1 });
const hills = add('shader', 'Hills', { code: HILLS, ...none }, [hillsBefore, rows]);
wire(hills, hillsBefore, 0);
drive(hills, 'x', under, 0);
drive(hills, 'y', under, 1);
drive(hills, 'z', under, 2);
drive(hills, 'w', drift, 0);
const cloth = add('shader', 'Cloth', { code: CLOTH, ...none }, [hills, rows]);
add('screen', 'Screen', {}, [cloth]);
add('speaker', 'Speaker', { volume: 0.7 }, [music]);
add('record', 'Record', {}, [cloth, music]);

const nodes = () => edits.byId(flow);
flow = edits.tidy(flow, undefined, (node) => {
  const { inputs, outputs } = portsOf(nodes(), node);
  return edits.HEADER + edits.previewOf(node) + Math.max(inputs.length, outputs.length) * edits.PORT + 10;
});
writeFileSync('public/examples/loom.yggf', `${JSON.stringify(flow, null, 1)}\n`);

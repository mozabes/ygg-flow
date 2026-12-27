/**
 * Writes "Ember": a ball of cooling rock whose cracks shine when the music is loud, brighter than white on a screen
 * that shows HDR.
 */
import { Build } from './parts.ts';

const ROCK = `// num(0) is how hot it is, num(1) how far the bass pushes, and num(2) where the heat wanders.
fn plates(p: vec3f) -> vec2f {
  // How far it is to the nearest border between two plates, and which plate it is.
  let q = p * 2.3 + 0.35 * vec3f(noise(p * 3.0), noise(p * 3.0 + 7.1), noise(p * 3.0 + 13.7)); let i = floor(q);
  var first = 9.0; var second = 9.0; var which = 0.0;
  for (var k = 0; k < 27; k++) {
    let c = i + vec3f(f32(k % 3), f32((k / 3) % 3), f32(k / 9)) - 1.0;
    let h = fract(sin(vec3f(dot(c, vec3f(127.1, 311.7, 74.7)), dot(c, vec3f(269.5, 183.3, 246.1)),
      dot(c, vec3f(113.5, 271.9, 124.6)))) * 43758.5453);
    let d = distance(q, c + 0.15 + 0.7 * h);
    if d < first { second = first; first = d; which = h.x; } else if d < second { second = d; }
  }
  return vec2f(second - first, which);
}
fn shape(at: vec3f, normal: vec3f, uv: vec2f) -> vec3f {
  let it = plates(at);
  // Plates stand above the cracks, and some of them rise with the bass.
  let up = smoothstep(0.0, 0.22, it.x) * (0.07 + 0.12 * num(1) * smoothstep(0.55, 1.0, it.y));
  return at * (1.0 + up + 0.012 * noise(at * 14.0));
}
fn surface(it: Surface) -> Surface {
  var s = it; let p = plates(it.at); let grain = noise(it.at * 26.0) * 0.5 + noise(it.at * 61.0) * 0.25;
  let heat = clamp(num(0) * (0.75 + 0.7 * noise(it.at * 1.4 + vec3f(0.0, num(2), 0.0))), 0.0, 1.6);
  let crack = 1.0 - smoothstep(0.0, 0.13, p.x); let near = exp(-p.x * 9.0);
  s.color = mix(vec3f(0.035, 0.032, 0.036), vec3f(0.11, 0.085, 0.075), clamp(0.5 + grain, 0.0, 1.0))
    * (0.7 + 0.6 * p.y);
  s.rough = 0.42 + 0.35 * clamp(grain + 0.3, 0.0, 1.0); s.metal = 0.0;
  // From a deep red at the sides of a crack to nearly white in it.
  s.glow = vec3f(1.0, 0.16, 0.03) * near * heat * 0.75 + vec3f(1.0, 0.52, 0.16) * crack * crack * heat * 1.5
    + vec3f(1.0, 0.85, 0.6) * pow(crack, 5.0) * heat * heat * 1.1;
  return s;
}`;

const b = new Build('Ember');
const music = b.add('audio', { file: './examples/night-loop.ogg' }, [], 'Music');
const levels = b.add('levels', { rise: 0.12, fall: 0.5 }, [music]);
const moves = b.formula(
  'Heat, push and drift',
  {
    hot: 'hot + (clamp(0.55 + 0.45 * b4, 0.6, 1.5) - hot) * min(dt * 2.5, 1)',
    push: 'push + (clamp(b1 - 0.5, 0, 1.4) - push) * min(dt * 5, 1)',
    drift: 'drift + dt * (0.05 + 0.08 * push)',
    turn: 'turn + dt * (5 + 5 * push)',
  },
  [levels, [levels, 1]],
);
const ball = b.add('shapes', { shape: 'Ball', width: 1.9, height: 1.9, depth: 1.9, detail: 160 }, [], 'A ball');
const rock = b.add('shaderMaterial', { code: ROCK }, [ball, null, null, moves], 'Cracked rock');
// Sparks go up from it.
const sparks = b.add(
  'drift',
  {
    count: 900,
    life: 6,
    width: 2,
    depth: 2,
    out: 0.25,
    gravity: -0.12,
    wander: 0.5,
    size: 0.35,
    young: '#ffb45e',
    old: '#ff2a08',
    light: 1.6,
  },
  [],
  'Sparks',
);
const film = b.add(
  'render',
  {
    distance: 3.5,
    lens: 40,
    above: 12,
    light: 110,
    shade: 0.12,
    power: 0.9,
    back: '#050304',
    mirrors: 0.5,
    points: 1,
    streaks: 0.03,
  },
  [rock, null, sparks],
);
b.drive(film, 'around', moves, 1, 3);
const glow = b.add('blur', { size: 0.045, glow: 0.55 }, [film], 'Glow');
b.add('screen', { hdr: true, bright: 5 }, [b.add('style', { how: 'Dark corners', amount: 0.35 }, [glow])]);
b.add('speaker', {}, [music]);
b.write('ember');

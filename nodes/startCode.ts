/** The code that a new node starts with. */

export const SHADER = `// Called for each pixel. uv goes from 0 to 1, with 0, 0 at the top left.
// a(uv) and b(uv) read the images. time is in seconds, and x, y, z, w are the settings.
fn color(uv: vec2f) -> vec4f {
  let p = (uv - 0.5) * vec2f(aspect, 1.0);
  let d = length(p);
  let rings = 0.5 + 0.5 * sin(d * 40.0 * (0.2 + x) - time * 3.0);
  return vec4f(mix(vec3f(0.05, 0.1, 0.3), vec3f(1.0, 0.5, 0.3), rings) * (1.0 - d), 1.0);
}`;

/** What Points by shader starts with. */
export const POINT_SHADER = `// Called for each point in each frame, on the graphics card.
// last is the point as this left it a frame ago, and i is its number.
// is_new is true for its first frame. x, y, z and w are the settings.
fn point(last: Point, i: u32) -> Point {
  var p = last;
  if is_new {
    let around = random(i, 1u) * 6.2832; let up = random(i, 2u) * 2.0 - 1.0;
    let out = sqrt(1.0 - up * up);
    p.at = vec3f(cos(around) * out, up, sin(around) * out) * (0.3 + 0.9 * random(i, 3u));
  }
  // It goes along with a current, and is pulled back to a ball.
  let home = -p.at * max(length(p.at) - 1.1, 0.0) * 2.0;
  let wanted = curl(p.at * (0.6 + x) + time * 0.05) * 0.5 + home;
  p.speed = mix(p.speed, wanted, 1.0 - exp(-dt * 4.0));
  p.at += p.speed * dt;
  p.size = 0.25 + 0.35 * p.random;
  p.color = vec4f(mix(vec3f(0.1, 0.35, 1.0), vec3f(1.0, 0.4, 0.2), smoothstep(0.1, 0.9, length(p.speed))), 0.35);
  return p;
}`;

/** What Material by shader starts with. */
export const SURFACE_SHADER = `// Called for each spot of the mesh that is seen. it has what it would look like, and
// what comes back is shown.
// Leave out shape to keep the mesh as it is. x, y, z and w are the settings.
fn shape(at: vec3f, normal: vec3f, uv: vec2f) -> vec3f {
  return at + normal * noise(at * 2.5 + time * 0.3) * 0.25 * x;
}
fn surface(it: Surface) -> Surface {
  var s = it;
  // Bands along the relief, colored by how much they face you.
  let bands = smoothstep(0.35, 0.65, 0.5 + 0.5 * sin(noise(it.at * 2.5 + time * 0.3) * 24.0));
  let edge = pow(1.0 - abs(dot(it.normal, it.to_eye)), 3.0);
  s.color = mix(vec3f(0.02, 0.05, 0.12), 0.5 + 0.5 * cos(6.2832 * (edge + vec3f(0.0, 0.33, 0.67))), bands);
  s.rough = mix(0.6, 0.12, bands);
  s.metal = bands;
  s.glow = vec3f(1.0, 0.45, 0.2) * edge * (1.0 - bands) * 3.0;
  return s;
}`;

/** What Move by formula starts with. */
export const MOVE_FORMULA = 'zoom = 1.01 + 0.02 * far\nturn = 1.5 * sin(far * 6 - t)\nlight = 0.97';

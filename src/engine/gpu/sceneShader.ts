/** The shader of a scene: meshes with their light and shadow, points, and what is around them. */

export const SCENE = `struct Light { at: vec4f, toward: vec4f, color: vec4f }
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

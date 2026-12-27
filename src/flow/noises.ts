/**
 * Noise as MilkDrop's pictures of it: worked out where it is needed, and going around at the same size. For what comes
 * from .milk and .drop files.
 */
const noise2 = (
  name: string,
  size: number,
  seed: number,
) => `fn ${name}(uv: vec2f) -> vec4f { let p = uv * ${size}.0 - 0.5; let i = vec2i(floor(p)); let f = fract(p);
  return mix(mix(drop_grain(vec3i(i, 0), ${size}, ${seed}), drop_grain(vec3i(i + vec2i(1, 0), 0), ${size}, ${seed}),
    f.x), mix(drop_grain(vec3i(i + vec2i(0, 1), 0), ${size}, ${seed}), drop_grain(vec3i(i + 1, 0), ${size}, ${seed}),
    f.x), f.y); }`;
const noise3 = (name: string, size: number, seed: number) => `fn ${name}(at: vec3f) -> vec4f { let p = at * ${size}.0
  - 0.5; let i = vec3i(floor(p)); let f = fract(p); var sum = vec4f(0.0);
  for (var k = 0; k < 8; k++) { let c = vec3i(k & 1, (k >> 1) & 1, k >> 2); let part = mix(1.0 - f, f, vec3f(c));
    sum += part.x * part.y * part.z * drop_grain(i + c, ${size}, ${seed}); }
  return sum; }`;
export const NOISES: Record<string, string> = {
  noise_lq: noise2('noise_lq', 256, 1),
  noise_mq: noise2('noise_mq', 64, 2),
  noise_hq: noise2('noise_hq', 16, 3),
  noisevol_lq: noise3('noisevol_lq', 32, 4),
  noisevol_hq: noise3('noisevol_hq', 8, 5),
};
export const GRAIN = `fn drop_grain(at: vec3i, size: i32, seed: u32) -> vec4f {
  let p = vec3u(((at % size) + size) % size);
  var h = (p.x * 1597334677u) ^ (p.y * 3812015801u) ^ (p.z * 2798796415u) ^ (seed * 2654435761u);
  h = (h ^ (h >> 16u)) * 2246822519u; h = (h ^ (h >> 13u)) * 3266489917u; h ^= h >> 16u;
  return vec4f(vec4u(h, h >> 8u, h >> 16u, h >> 24u) & vec4u(255u)) / 255.0;
}`;

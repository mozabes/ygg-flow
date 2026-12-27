/** Points by shader and the inputs of Shader, on the real graphics card. The dev server has to run. */
import assert from 'node:assert/strict';
import { openApp } from '../scripts/browser.ts';
import type { Flow } from '../src/flow/types.ts';
import { flowOf } from './fake.ts';

const { browser, page, problems } = await openApp('/?example=swarm');
await page.evaluate(() => { (window as any).flow.isPaused = true; });
/** Runs a project, and gives the points or the colors that `node` has, and what is wrong. */
const run = (flow: Flow, node: number, frames = 6, dt = 0.1) => page.evaluate(async (flow, node, frames, dt) => {
  const { engine, store } = (window as any).flow, { gpu } = engine;
  store.open(flow);
  const ids = flow.nodes.map((it: any) => it.id);
  // The browser first has to look at the code.
  engine.run(ids, 0, 0); gpu.submit(); await gpu.compiled(); engine.restart();
  let points = 0, pixels: number[] = [];
  for (let i = 0; i < frames; i++) { engine.run(ids, i * dt, dt); gpu.submit(); await gpu.settled(); }
  const summary = engine.summary(node);
  if (summary.type === 'points') points = summary.count;
  if (summary.type === 'image') {
    const texture = gpu.texture(engine.image(node)), row = Math.ceil((texture.width * 8) / 256) * 256;
    const buffer = gpu.device.createBuffer({ size: row * texture.height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), encoder = gpu.device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: row }, [texture.width, texture.height]);
    gpu.device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const half = new Uint16Array(buffer.getMappedRange()), real = (h: number) => { const e = (h >> 10) & 31, f = h & 1023; return (h >> 15 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024)); };
    for (let y = 0; y < texture.height; y++) for (let x = 0; x < texture.width * 4; x++) pixels.push(real(half[y * (row / 2) + x]));
    buffer.destroy();
  }
  return { points, pixels, problem: engine.problemOf(node) as string | undefined };
}, flow as any, node, frames, dt);
const small = (...nodes: Parameters<typeof flowOf>) => ({ ...flowOf(...nodes), width: 32, height: 16 });
const near = (a: number, b: number, off: number, what: string) => assert.ok(Math.abs(a - b) <= off, `${what}: ${a} should be ${b}`);
/** Code that does this to each point. */
const still = (body: string) => `fn point(last: Point, i: u32) -> Point { var p = last; ${body} return p; }`;

const checks: Record<string, () => Promise<void>> = {
  async 'it remembers, so a speed becomes a place, and the engine can have the points'() {
    // Six frames of 0.1 seconds at a speed of 1. A box at the only point is then right of the middle.
    const flow = small(['shaderPoints', { count: 1, code: still('if (is_new) { p.at = vec3f(-0.6, 0.0, 0.0); } p.at.x += dt; p.size = 1.0;') }], ['shapes', {}], ['copies', {}, [[2, 0], [1, 0]]], ['render', { distance: 4 }, [[3, 0]]]);
    const { pixels, problem } = await run(flow, 4, 7);
    assert.equal(problem, undefined);
    const lit = Array.from({ length: 32 }, (_, x) => pixels[(8 * 32 + x) * 4 + 3]);
    assert.ok(lit[16] > 0.5, `there is no box in the middle: ${lit}`);
  },
  async 'a million points are drawn'() {
    const { pixels } = await run(small(['shaderPoints', { count: 1_000_000 }], ['render', {}, [null, null, [1, 0]]]), 2, 3);
    assert.ok(pixels.some((it) => it > 0.1), 'nothing is seen');
    assert.equal((await run(small(['shaderPoints', { count: 1_000_000 }]), 1, 2)).points, 1_000_000);
  },
  async 'points come in, go through two of them, and keep their number'() {
    const pass = still('p.at.y += 0.0;');
    assert.equal((await run(small(['grid', { columns: 20, rows: 10, layers: 1 }], ['shaderPoints', { code: pass }, [[1, 0]]], ['shaderPoints', { code: pass }, [[2, 0]]]), 3)).points, 200);
  },
  async 'a mistake is told with its own line, and the last code goes on'() {
    const { problem } = await run(small(['shaderPoints', { code: 'fn point(last: Point, i: u32) -> Point {\n  var p = last;\n  p.at = nothing;\n  return p;\n}' }]), 1);
    assert.match(problem ?? '', /^Line 3: /);
    assert.match((await run(small(['shader', { code: 'fn color(uv: vec2f) -> vec4f {\n  return nothing;\n}' }]), 1)).problem ?? '', /^Line 2: /);
  },
  async 'a shader has four images, numbers, a spectrum and a wave'() {
    const code = `fn color(uv: vec2f) -> vec4f {
      if (uv.x < 0.25) { return vec4f(a(uv).r, b(uv).g, c(uv).b, d(uv).r); }
      if (uv.x < 0.5) { return vec4f(num(0), num(1), num(2), num(9)); }
      if (uv.x < 0.75) { return vec4f(band(0.0), band(0.5), band(1.0), 0.0); }
      return vec4f(wave(0.0), wave(1.0), sides(0.0)); }`;
    const flow = small(['shader', { code: 'fn color(uv: vec2f) -> vec4f { return vec4f(0.1, 0.2, 0.3, 1.0); }' }], ['formula', { code: '0.5\n0.25\n0.75' }], ['shader', { code }, [[1, 0], [1, 0], [1, 0], [1, 0], [2, 0], [2, 0], [2, 0]]]);
    const { pixels, problem } = await run(flow, 3);
    assert.equal(problem, undefined);
    const at = (x: number) => pixels.slice((8 * 32 + x) * 4, (8 * 32 + x) * 4 + 4);
    [[4, [0.1, 0.2, 0.3, 0.1]], [12, [0.5, 0.25, 0.75, 0]], [20, [0.5, 0.25, 0.75, 0]], [28, [0.5, 0.5, 0.5, 0.25]]].forEach(([x, wanted]) => at(x as number).forEach((it, i) => near(it, (wanted as number[])[i], 0.002, `pixel ${x}, part ${i}`)));
  },
  async 'a shader without the time follows its numbers'() {
    const flow = small(['formula', { code: 'floor(t * 10 + 0.5)' }], ['shader', { code: 'fn color(uv: vec2f) -> vec4f { return vec4f(num(0) / 10.0); }' }, [null, null, null, null, [1, 0]]]);
    near((await run(flow, 2, 4)).pixels[0], 0.3, 0.001, 'after four frames');
  },
  async 'older code with functions of the same names still works'() {
    const { pixels, problem } = await run(small(['shader', { code: 'fn wave(t: f32) -> f32 { return 0.5; }\nfn c(q: f32) -> f32 { return q; }\nfn color(uv: vec2f) -> vec4f { let d = wave(1.0); return vec4f(c(d)); }' }]), 1);
    assert.equal(problem, undefined);
    near(pixels[0], 0.5, 0.001, 'its color');
  },
  async 'an exact Feedback loses nothing'() {
    for (const [exact, wanted] of [[1, 0.5], [0, 0.44]]) {
      const flow = small(['feedback', { keep: 1, zoom: 1, exact }, [[2, 0]]], ['shader', { code: 'fn color(uv: vec2f) -> vec4f { return max(a(uv), vec4f(select(0.0, 0.5, time < 0.05))); }' }, [[1, 0]]]);
      near((await run(flow, 2, 65)).pixels[0], wanted, 0.01, `exact ${exact}`);
    }
  },
};
let failed = 0;
for (const [name, check] of Object.entries(checks)) await check().then(() => console.log(`ok  ${name}`), (error) => { failed++; console.log(`FAIL ${name}\n     ${(error as Error).message}`); });
for (const it of new Set(problems)) { failed++; console.log(`- ${it}`); }
await browser.close();
process.exitCode = failed ? 1 : 0;

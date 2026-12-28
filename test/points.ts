/**
 * What Shader, Points by shader, Drift, Signal line, Move by formula, Distance and Fluid make, on the real graphics
 * card. The dev server has to run.
 */
import assert from 'node:assert/strict';
import { engineOf, openApp } from '../scripts/browser.ts';
import type { Flow } from '../src/flow/types.ts';
import { flowOf } from './fake.ts';

const { browser, page, problems } = await openApp('/?example=swarm');
const worker = await engineOf(page);
await worker.evaluate(() => {
  (self as any).flow.isPaused = true;
});
/** Runs a project, and gives the points or the colors that `node` has, and what is wrong. */
const run = (flow: Flow, node: number, frames = 6, dt = 0.1) =>
  worker.evaluate(
    async (flow, node, frames, dt) => {
      const session = (self as any).flow;
      const { engine } = session;
      const { gpu } = engine;
      session.open(flow);
      const ids = flow.nodes.map((it: any) => it.id);
      // The browser first has to look at the code.
      engine.run(ids, 0, 0);
      gpu.submit();
      await gpu.compiled();
      engine.restart();
      let points = 0;
      let pixels: number[] = [];
      for (let i = 0; i < frames; i++) {
        engine.run(ids, i * dt, dt);
        gpu.submit();
        await gpu.settled();
      }
      const summary = engine.summary(node);
      if (summary.type === 'points') points = summary.count;
      if (summary.type === 'image') {
        const texture = gpu.texture(engine.image(node));
        const row = Math.ceil((texture.width * 8) / 256) * 256;
        const buffer = gpu.device.createBuffer({
          size: row * texture.height,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const encoder = gpu.device.createCommandEncoder();
        encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: row }, [texture.width, texture.height]);
        gpu.device.queue.submit([encoder.finish()]);
        await buffer.mapAsync(GPUMapMode.READ);
        const half = new Uint16Array(buffer.getMappedRange());
        const real = (h: number) => {
          const e = (h >> 10) & 31;
          const f = h & 1023;
          return (h >> 15 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024));
        };
        for (let y = 0; y < texture.height; y++)
          for (let x = 0; x < texture.width * 4; x++) pixels.push(real(half[y * (row / 2) + x]));
        buffer.destroy();
      }
      return { points, pixels, problem: engine.problemOf(node) as string | undefined };
    },
    flow as any,
    node,
    frames,
    dt,
  );
const small = (...nodes: Parameters<typeof flowOf>) => ({ ...flowOf(...nodes), width: 32, height: 16 });
const near = (a: number, b: number, off: number, what: string) =>
  assert.ok(Math.abs(a - b) <= off, `${what}: ${a} should be ${b}`);
/** Code that does this to each point. */
const still = (body: string) => `fn point(last: Point, i: u32) -> Point { var p = last; ${body} return p; }`;

const checks: Record<string, () => Promise<void>> = {
  async 'it remembers, so a speed becomes a place, and the engine can have the points'() {
    // Six frames of 0.1 seconds at a speed of 1. A box at the only point is then right of the middle.
    const flow = small(
      [
        'shaderPoints',
        { count: 1, code: still('if (is_new) { p.at = vec3f(-0.6, 0.0, 0.0); } p.at.x += dt; p.size = 1.0;') },
      ],
      ['shapes', {}],
      [
        'copies',
        {},
        [
          [2, 0],
          [1, 0],
        ],
      ],
      ['render', { distance: 4 }, [[3, 0]]],
    );
    const { pixels, problem } = await run(flow, 4, 7);
    assert.equal(problem, undefined);
    const lit = Array.from({ length: 32 }, (_, x) => pixels[(8 * 32 + x) * 4 + 3]);
    assert.ok(lit[16] > 0.5, `there is no box in the middle: ${lit}`);
  },
  async 'a million points are drawn'() {
    const { pixels } = await run(
      small(['shaderPoints', { count: 1_000_000 }], ['render', {}, [null, null, [1, 0]]]),
      2,
      3,
    );
    assert.ok(
      pixels.some((it) => it > 0.1),
      'nothing is seen',
    );
    assert.equal((await run(small(['shaderPoints', { count: 1_000_000 }]), 1, 2)).points, 1_000_000);
  },
  async 'points come in, go through two of them, and keep their number'() {
    const pass = still('p.at.y += 0.0;');
    assert.equal(
      (
        await run(
          small(
            ['grid', { columns: 20, rows: 10, layers: 1 }],
            ['shaderPoints', { code: pass }, [[1, 0]]],
            ['shaderPoints', { code: pass }, [[2, 0]]],
          ),
          3,
        )
      ).points,
      200,
    );
  },
  async 'a mistake is told with its own line, and the last code goes on'() {
    const { problem } = await run(
      small([
        'shaderPoints',
        { code: 'fn point(last: Point, i: u32) -> Point {\n  var p = last;\n  p.at = nothing;\n  return p;\n}' },
      ]),
      1,
    );
    assert.match(problem ?? '', /^Line 3: /);
    assert.match(
      (await run(small(['shader', { code: 'fn color(uv: vec2f) -> vec4f {\n  return nothing;\n}' }]), 1)).problem ?? '',
      /^Line 2: /,
    );
  },
  async 'a shader has four images, numbers, a spectrum and a wave'() {
    const code = `fn color(uv: vec2f) -> vec4f {
      if (uv.x < 0.25) { return vec4f(a(uv).r, b(uv).g, c(uv).b, d(uv).r); }
      if (uv.x < 0.5) { return vec4f(num(0), num(1), num(2), num(9)); }
      if (uv.x < 0.75) { return vec4f(band(0.0), band(0.5), band(1.0), 0.0); }
      return vec4f(wave(0.0), wave(1.0), sides(0.0)); }`;
    const flow = small(
      ['shader', { code: 'fn color(uv: vec2f) -> vec4f { return vec4f(0.1, 0.2, 0.3, 1.0); }' }],
      ['formula', { code: '0.5\n0.25\n0.75' }],
      [
        'shader',
        { code },
        [
          [1, 0],
          [1, 0],
          [1, 0],
          [1, 0],
          [2, 0],
          [2, 0],
          [2, 0],
        ],
      ],
    );
    const { pixels, problem } = await run(flow, 3);
    assert.equal(problem, undefined);
    const at = (x: number) => pixels.slice((8 * 32 + x) * 4, (8 * 32 + x) * 4 + 4);
    [
      [4, [0.1, 0.2, 0.3, 0.1]],
      [12, [0.5, 0.25, 0.75, 0]],
      [20, [0.5, 0.25, 0.75, 0]],
      [28, [0.5, 0.5, 0.5, 0.25]],
    ].forEach(([x, wanted]) =>
      at(x as number).forEach((it, i) => near(it, (wanted as number[])[i], 0.002, `pixel ${x}, part ${i}`)),
    );
  },
  async 'a shader without the time follows its numbers'() {
    const flow = small(
      ['formula', { code: 'floor(t * 10 + 0.5)' }],
      [
        'shader',
        { code: 'fn color(uv: vec2f) -> vec4f { return vec4f(num(0) / 10.0); }' },
        [null, null, null, null, [1, 0]],
      ],
    );
    near((await run(flow, 2, 4)).pixels[0], 0.3, 0.001, 'after four frames');
  },
  async 'older code with functions of the same names still works'() {
    const { pixels, problem } = await run(
      small([
        'shader',
        {
          code:
            'fn wave(t: f32) -> f32 { return 0.5; }\n' +
            'fn c(q: f32) -> f32 { return q; }\n' +
            'fn color(uv: vec2f) -> vec4f { let d = wave(1.0); return vec4f(c(d)); }',
        },
      ]),
      1,
    );
    assert.equal(problem, undefined);
    near(pixels[0], 0.5, 0.001, 'its color');
  },
  async 'Move by formula does what Feedback does with the same numbers, and shows its mistakes'() {
    const paint = 'fn color(uv: vec2f) -> vec4f { return vec4f(uv, 0.5 + 0.5 * sin(uv.x * 9.0), 1.0); }';
    const formula = await run(
      small(
        ['shader', { code: paint }],
        ['formula', { code: '1.1\n7' }],
        [
          'formulaMove',
          { edges: 0, code: 'zoom = a1\nturn = a2\nacross = 0.05\nup = 0.02 + 0 * log(0)' },
          [
            [1, 0],
            [2, 0],
          ],
        ],
      ),
      3,
    );
    // Feedback shows the frame before, which is the same here.
    const feedback = await run(
      small(
        ['shader', { code: paint }],
        ['feedback', { keep: 1, zoom: 1.1, turn: 7, x: 0.05, y: 0.02, exact: 1 }, [[1, 0]]],
      ),
      2,
    );
    formula.pixels.forEach((it, i) => near(it, feedback.pixels[i], 0.004, `number ${i}`));
    assert.ok(formula.pixels.some((it) => it > 0.3));
    assert.match(
      (await run(small(['gradient', {}], ['formulaMove', { code: 'zoom = 1\nturn = nothing' }, [[1, 0]]]), 2))
        .problem ?? '',
      /^Line 2: /,
    );
    // Each function of a Formula, each sign, and an odd power of what is below 0.
    const all =
      'light = 0.1 * (sin(x) + cos(x) + tan(x) + abs(x) + floor(x) + ceil(x) + round(x) + fract(x) + ' +
      'sqrt(x) + exp(x) + log(x) + sign(x) + min(x, y) + max(x, y) + pow(x, 2) + step(x, y) + random(x) ' +
      '+ noise(x) + mix(x, y, 0.5) + clamp(x, 1, 0) + smoothstep(0, 1, x) + (x < y) + (x > y) + x % 0.3 ' +
      '+ x / 0 + (0 - 2) ^ 3)';
    assert.equal((await run(small(['gradient', {}], ['formulaMove', { code: all }, [[1, 0]]]), 2)).problem, undefined);
  },
  async 'Distance is how far the nearest bright place is'() {
    // One bright column at the left edge, and 1 is as far as the image is high.
    const flow = {
      ...flowOf(
        ['shader', { code: 'fn color(uv: vec2f) -> vec4f { return vec4f(vec3f(step(uv.x, 0.02)), 1.0); }' }],
        ['distance', { show: 1, reach: 2 }, [[1, 0]]],
      ),
      width: 200,
      height: 100,
    };
    const { pixels } = await run(flow, 2);
    for (const x of [20, 60, 100, 180]) near(pixels[(50 * 200 + x) * 4] * 2, (x - 3) / 100, 0.03, `at ${x}`);
  },
  async 'water stays on its side of a wall, and the flow goes with it'() {
    const ink = 'fn color(uv: vec2f) -> vec4f { return vec4f(1.0) * step(distance(uv, vec2f(0.25, 0.5)), 0.12); }';
    const wall = 'fn color(uv: vec2f) -> vec4f { return vec4f(1.0) * step(abs(uv.x - 0.5), 0.06); }';
    const right = async (isWalled: boolean) => {
      const flow = {
        ...flowOf(
          ['shader', { code: ink }],
          ['formula', { code: 'fract(t * 2) * 1.2 - 0.9\n0' }],
          ['shader', { code: wall }],
          ['fluid', { stays: 1, rise: 0, stir: 3, reach: 0.2 }, [[1, 0], [2, 0], isWalled ? [3, 0] : null]],
        ),
        width: 160,
        height: 90,
      };
      const { pixels } = await run(flow, 4, 90, 1 / 30);
      let sum = 0;
      for (let y = 0; y < 90; y++) for (let x = 95; x < 160; x++) sum += pixels[(y * 160 + x) * 4];
      return sum;
    };
    const [open, walled] = [await right(false), await right(true)];
    assert.ok(open > 100 && walled < open * 0.02, `${open} went over without a wall, and ${walled} with one`);
  },
  async 'Drift is carried by a flow, and a still image doesn’t move it'() {
    const at = async (red: number) => {
      const flow = small(
        ['shader', { code: `fn color(uv: vec2f) -> vec4f { return vec4f(${red}, 0.5, 0.5, 1.0); }` }],
        [
          'drift',
          { count: 2000, life: 60, width: 0.1, depth: 0.1, out: 0, wander: 0, drag: 20, light: 1 },
          [null, [1, 0]],
        ],
        ['movePoints', {}, [[2, 0]]],
        ['render', { distance: 4, points: 20, around: 0, above: 0, opacity: 0 }, [null, null, [3, 0]]],
      );
      const { pixels } = await run(flow, 4, 12);
      let sum = 0;
      let all = 0;
      for (let i = 0; i < pixels.length / 4; i++) {
        sum += (i % 32) * pixels[4 * i + 1];
        all += pixels[4 * i + 1];
      }
      return sum / all;
    };
    near(await at(0.5), 15.5, 0.7, 'without a flow');
    const [right, left] = [await at(0.6), await at(0.4)];
    assert.ok(right > 18 && left < 13, `it is carried to ${right} and ${left}`);
  },
  async 'Material by shader says what a mesh looks like, and its shape'() {
    // The middle of a picture that a box or a ball fills, without any light.
    const middle = async (
      body: string,
      settings = {},
      {
        more = [],
        inputs = [],
        before = '',
        shape = 0,
      }: { more?: Parameters<typeof flowOf>; inputs?: any[]; before?: string; shape?: number } = {},
    ) => {
      const code = `${before}\nfn surface(it: Surface) -> Surface { var s = it; s.lit = 0.0; ${body} return s; }`;
      const flow = small(
        ['shapes', { shape, width: 2, height: 2, depth: 2 }],
        ['shaderMaterial', { code, ...settings }, [[1, 0], ...inputs]],
        ['render', { back: [0, 0, 0], around: 0, above: 0 }, [[2, 0]]],
        ...more,
      );
      const it = await run(flow, 3, 3);
      assert.equal((await run(flow, 2, 1)).problem ?? '', '');
      return {
        at: it.pixels.slice((8 * 32 + 16) * 4, (8 * 32 + 16) * 4 + 4),
        lit: it.pixels.filter((v, i) => i % 4 === 0 && v > 0.1).length,
      };
    };
    near((await middle('s.color = vec3f(0.25, 3.0, x);')).at[1], 3, 0.01, 'brighter than white');
    near(
      (
        await middle(
          's.color = vec3f(num(0), wave(0.0), band(0.0));',
          {},
          {
            more: [
              ['formula', { code: '0.4' }],
              ['formula', { code: '0.7' }],
            ],
            inputs: [null, null, [4, 0], [5, 0]],
          },
        )
      ).at[2],
      0.7,
      0.01,
      'the spectrum',
    );
    near(
      (
        await middle(
          's.color = a(vec2f(0.5)).rgb;',
          {},
          {
            more: [['shader', { code: 'fn color(uv: vec2f) -> vec4f { return vec4f(0.1, 0.6, 0.3, 1.0); }' }]],
            inputs: [[4, 0]],
          },
        )
      ).at[1],
      0.6,
      0.01,
      'an image',
    );
    // What is below a half is cut out. When it is see-through, it is as clear as it says.
    assert.equal((await middle('s.opacity = 0.4;')).lit, 0);
    near(
      (await middle('s.color = vec3f(1.0); s.opacity = 0.5;', { clear: 1 })).at[0],
      0.75,
      0.02,
      'two sides at a half',
    );
    // Names that the scene has too, in a function, a constant and a local.
    near(
      (
        await middle(
          'let view = ray(0.2); s.color = vec3f(view + image);',
          {},
          { before: 'const image = 0.1; fn ray(lit: f32) -> f32 { return lit * 2.0; }' },
        )
      ).at[0],
      0.5,
      0.01,
      'its own names',
    );
    const [plain, wide] = [
      await middle('s.color = vec3f(1.0);'),
      await middle(
        's.color = vec3f(1.0);',
        {},
        { before: 'fn shape(at: vec3f, normal: vec3f, uv: vec2f) -> vec3f { return at * vec3f(0.4, 1.0, 1.0); }' },
      ),
    ];
    assert.ok(wide.lit < plain.lit * 0.7, `${wide.lit} is narrower than ${plain.lit}`);
    // A shape that doesn't change it is lit as if it weren't there.
    const lit = async (shape: string) =>
      (
        await run(
          small(
            ['shapes', { width: 2, height: 2, depth: 2 }],
            ['shaderMaterial', { code: `${shape} fn surface(it: Surface) -> Surface { return it; }` }, [[1, 0]]],
            ['render', { shadows: 1 }, [[2, 0]]],
          ),
          3,
          3,
        )
      ).pixels;
    const [without, same] = [
      await lit(''),
      await lit('fn shape(at: vec3f, normal: vec3f, uv: vec2f) -> vec3f { return at; }'),
    ];
    without.forEach((v, i) => near(same[i], v, 0.04, `number ${i}`));
    const { problem } = await run(
      small(
        ['shapes', {}],
        ['shaderMaterial', { code: 'fn surface(it: Surface) -> Surface {\n  return nothing;\n}' }, [[1, 0]]],
        ['render', {}, [[2, 0]]],
      ),
      2,
      2,
    );
    assert.match(problem ?? '', /^Line 2: /);
  },
  async 'Signal line draws where the signal is'() {
    const line = (settings: object, code = '0.5\n0.5\n0.5') =>
      run(
        {
          ...flowOf(['formula', { code }], ['signalLine', { height: 1, glow: 0, line: 0.05, ...settings }, [[1, 0]]]),
          width: 100,
          height: 100,
        },
        2,
      ).then(
        ({ pixels }) =>
          (x: number, y: number) =>
            pixels[(y * 100 + x) * 4 + 3],
      );
    // Up is from -1 to 1, so that a half is a quarter from the top.
    const across = await line({});
    near(across(50, 25), 1, 0.01, 'the line');
    near(across(50, 40), 0, 0.01, 'beside it');
    const bars = await line({ how: 3 });
    near(bars(16, 40), 1, 0.01, 'a bar');
    near(bars(33, 40), 0, 0.01, 'between two bars');
    near(bars(16, 70), 0, 0.01, 'below it');
    const ring = await line({ how: 1, long: 0.3 }, Array(64).fill('0.1').join('\n'));
    near(ring(70, 50), 1, 0.01, 'the ring');
    near(ring(50, 50), 0, 0.01, 'its middle');
  },
  async 'points draw streaks'() {
    const lit = async (streaks: number) =>
      (
        await run(
          {
            ...flowOf(
              [
                'shaderPoints',
                { count: 1, code: still('p.at = vec3f(0.0); p.speed = vec3f(2.0, 0.0, 0.0); p.size = 6.0;') },
              ],
              ['render', { around: 0, above: 0, streaks }, [null, null, [1, 0]]],
            ),
            width: 160,
            height: 90,
          },
          2,
        )
      ).pixels.filter((it, i) => i % 4 === 0 && it > 0.05).length;
    const [dot, streak] = [await lit(0), await lit(0.5)];
    assert.ok(streak > dot * 3, `${dot} places are lit, and ${streak} with a streak`);
  },
  async 'an exact Feedback loses nothing'() {
    for (const [exact, wanted] of [
      [1, 0.5],
      [0, 0.44],
    ]) {
      const flow = small(
        ['feedback', { keep: 1, zoom: 1, exact }, [[2, 0]]],
        [
          'shader',
          { code: 'fn color(uv: vec2f) -> vec4f { return max(a(uv), vec4f(select(0.0, 0.5, time < 0.05))); }' },
          [[1, 0]],
        ],
      );
      near((await run(flow, 2, 65)).pixels[0], wanted, 0.01, `exact ${exact}`);
    }
  },
};
let failed = 0;
for (const [name, check] of Object.entries(checks))
  await check().then(
    () => console.log(`ok  ${name}`),
    (error) => {
      failed++;
      console.log(`FAIL ${name}\n     ${(error as Error).message}`);
    },
  );
for (const it of new Set(problems)) {
  failed++;
  console.log(`- ${it}`);
}
await browser.close();
process.exitCode = failed ? 1 : 0;

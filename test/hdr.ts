/** What is brighter than white, on a canvas and in a video. The dev server has to run. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { engineOf, openApp } from '../scripts/browser.ts';
import { flowOf } from './fake.ts';

const { browser, page, problems } = await openApp('/?example=swarm');
const worker = await engineOf(page);
// Five fields: black, half, white, three times what white has, and red alone far above it.
const fields =
  'fn color(uv: vec2f) -> vec4f { let i = i32(uv.x * 5.0); return vec4f(select(vec3f(array(0.0, ' +
  '0.5, 1.0, 1.6)[min(i, 3)]), vec3f(9.0, 0.5, 0.0), i == 4), 1.0); }';
const flow = {
  ...flowOf(
    ['shader', { code: fields }],
    ['screen', {}, [[1, 0]]],
    ['record', { hdr: 1, bright: 4, fps: 0, quality: 20 }, [[1, 0]]],
  ),
  width: 640,
  height: 360,
  length: 1,
};
let bad = 0;
const check = async (name: string, go: () => Promise<void>) => {
  try {
    await go();
    console.log(`ok   ${name}`);
  } catch (error) {
    bad++;
    console.log(`FAIL ${name}: ${(error as Error).message}`);
  }
};
const near = (a: number, b: number, off: number, what: string) =>
  assert.ok(Math.abs(a - b) <= off, `${what}: ${a} should be ${b}`);
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const brighter = (v: number, peak: number) => {
  const it = linear(v);
  return it <= 1 ? it : 1 + (peak - 1) * (1 - Math.exp((1 - it) / (peak - 1)));
};

await check('a wide canvas goes above white, and all else is as it was', async () => {
  const all = await worker.evaluate(async (flow) => {
    const session = (self as any).flow;
    const { engine } = session;
    const { gpu } = engine;
    const out: Record<string, number[]> = {};
    session.isPaused = true;
    session.open(flow);
    engine.run([2], 0, 0);
    gpu.submit();
    await gpu.compiled();
    engine.restart();
    engine.run([2], 0, 1 / 60);
    for (const [name, isWide, peak] of [
      ['plain', false, 4],
      ['wide', true, 4],
      ['off', true, 1],
    ] as const) {
      const canvas = new OffscreenCanvas(320, 180);
      const context = canvas.getContext('webgpu') as any;
      gpu.configure(context, isWide, GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC);
      if (isWide && context.getConfiguration().toneMapping.mode !== 'extended') throw new Error('It is not extended.');
      gpu.show(engine.imageInto(2), context, peak);
      const texture = context.getCurrentTexture();
      const row = 2560;
      const buffer = gpu.device.createBuffer({ size: row, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      gpu.submit();
      const encoder = gpu.device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture, origin: [0, 90] }, { buffer, bytesPerRow: row }, [320, 1]);
      gpu.device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      const real = (h: number) => {
        const e = (h >> 10) & 31;
        return e ? 2 ** (e - 15) * (1 + (h & 1023) / 1024) : 0;
      };
      const bytes = buffer.getMappedRange();
      const half = new Uint16Array(bytes);
      const byte = new Uint8Array(bytes);
      const isBgr = gpu.canvasFormat.startsWith('bgra');
      out[name] = [0, 1, 2, 3, 4].flatMap((i) =>
        [0, 1, 2].map((c) => {
          const at = (32 + i * 64) * 4;
          return isWide ? real(half[at + c]) : byte[at + (isBgr ? 2 - c : c)] / 255;
        }),
      );
    }
    return out;
  }, flow as any);
  const given = [0, 0, 0, 0.5, 0.5, 0.5, 1, 1, 1, 1.6, 1.6, 1.6, 9, 0.5, 0];
  given.forEach((v, i) => {
    near(all.plain[i], Math.min(v, 1), 0.003, `plain ${i}`);
    near(all.off[i], Math.min(v, 1), 0.002, `off ${i}`);
    near(linear(all.wide[i]), brighter(v, 4), 0.01, `wide ${i}`);
  });
});

await check('the output follows its monitor in and out of HDR', async () => {
  const worker = await engineOf(page);
  // A monitor that a test can turn HDR on for, and the canvas that the engine then has.
  const id = await page.evaluate(() => {
    const { engine } = (window as any).flow;
    const media = Object.assign(new EventTarget(), { matches: false });
    const canvas = document.createElement('canvas');
    Object.assign(window, { media, stop: engine.screen(canvas, { matchMedia: () => media }) });
    return engine.view(canvas) as number;
  });
  const look = () =>
    worker.evaluate((id) => {
      const { engine, views } = (self as any).flow;
      const it = views.get(id);
      if (!it) return 'gone';
      const { format, toneMapping } = it.context.getConfiguration();
      return `${format} ${toneMapping.mode}`.replace(engine.gpu.canvasFormat, '8 bits');
    }, id);
  const seen = [await look()];
  for (const matches of [true, false, true]) {
    await page.evaluate((matches) => {
      const { media } = window as any;
      media.matches = matches;
      media.dispatchEvent(new Event('change'));
    }, matches);
    seen.push(await look());
  }
  await page.evaluate(() => (window as any).stop());
  seen.push(await look());
  assert.deepEqual(seen, [
    '8 bits standard',
    'rgba16float extended',
    '8 bits standard',
    'rgba16float extended',
    'gone',
  ]);
});

await check('a video is HDR10, and says how bright each place is', async () => {
  const bytes = await worker.evaluate(async (flow) => {
    const { engine } = (self as any).flow;
    const { record } = await import('/src/engine/record.ts' as string);
    const blob = await record(engine, flow, flow.nodes[2], () => {}, new AbortController().signal);
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, flow as any);
  const file = join(mkdtempSync(join(tmpdir(), 'flow-hdr-')), 'it.mp4');
  writeFileSync(file, Uint8Array.from(bytes));
  const stream = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-count_frames', '-of', 'json', file]).toString(),
  ).streams[0];
  assert.deepEqual(
    [
      stream.pix_fmt,
      stream.color_space,
      stream.color_transfer,
      stream.color_primaries,
      stream.color_range,
      Number(stream.nb_read_frames),
    ],
    ['yuv420p10le', 'bt2020nc', 'smpte2084', 'bt2020', 'tv', 24],
  );
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'yuv420p10le', '-'],
    { maxBuffer: 1e8 },
  );
  const number = (i: number) => raw.readUInt16LE(i * 2);
  const nits = (e: number) => {
    const p = Math.max(e, 0) ** (1 / 78.84375);
    return 10000 * (Math.max(p - 0.8359375, 0) / (18.8515625 - 18.6875 * p)) ** (1 / 0.1593017578125);
  };
  [0, 0.5, 1, 1.6].forEach((v, i) => {
    const y = (number(180 * 640 + 64 + i * 128) - 64) / 876;
    const wanted = brighter(v, 4) * 203;
    near(nits(y), wanted, wanted * 0.03 + 0.1, `field ${i}, in nits`);
  });
  // Red at four times white, with some green, from the formulas of BT.2020 and PQ.
  const at = 90 * 320 + 288;
  near(number(640 * 360 + 320 * 180 + at), 597, 8, 'V of red');
  near(number(640 * 360 + at), 418, 8, 'U of red');
});

for (const it of new Set(problems)) {
  bad++;
  console.log(`- ${it}`);
}
await browser.close();
process.exitCode = bad ? 1 : 0;

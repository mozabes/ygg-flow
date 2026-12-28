/**
 * Opens MilkDrop presets as projects and runs each on the real graphics card. FOLDER has others than test/milk,
 * PART=1/3 does a third, and SHEET=folder keeps a picture of each. The dev server has to run.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { engineOf, openApp } from '../scripts/browser.ts';
import { readMilk, readMilks } from '../src/flow/milk.ts';

const folder = process.env.FOLDER ?? 'test/milk';
const [part, parts] = (process.env.PART ?? '1/1').split('/').map(Number);
const show = process.env.CODE;
const { browser, page, problems } = await openApp('/?example=swarm');
const worker = await engineOf(page);
let bad = 0;
let count = 0;
await worker.evaluate(() => {
  (self as any).flow.isPaused = true;
});
for (const [i, name] of (readdirSync(folder, { recursive: true }) as string[])
  .filter((it) => it.toLowerCase().endsWith('.milk'))
  .sort()
  .entries()) {
  if (i % parts !== part - 1) continue;
  count++;
  let opened: ReturnType<typeof readMilk>;
  try {
    opened = readMilk(name.replace(/^.*\/|\.milk$/gi, ''), readFileSync(join(folder, name), 'latin1'));
  } catch (error) {
    bad++;
    console.log(`FAIL ${name}: ${(error as Error).message}`);
    continue;
  }
  if (show) for (const it of opened.flow.nodes) if (it.settings.code) console.log(`── ${it.name}\n${it.settings.code}`);
  const { problem, bright, moves, picture, ms } = await worker.evaluate(async (flow) => {
    const session = (self as any).flow;
    const { engine } = session;
    const { gpu } = engine;
    session.open(flow);
    const screen = flow.nodes.find((it: any) => it.kind === 'screen').id;
    const small = new OffscreenCanvas(320, 180);
    const whole = new OffscreenCanvas(flow.width, flow.height);
    const context = small.getContext('2d', { willReadFrequently: true })!;
    engine.run([screen], 0, 0);
    gpu.submit();
    await gpu.compiled();
    await engine.sources.loaded();
    engine.restart();
    const look = () => {
      gpu.show(engine.imageInto(screen), gpu.openCanvas(whole));
      gpu.submit();
      context.drawImage(whole, 0, 0, 320, 180);
      return context.getImageData(0, 0, 320, 180).data;
    };
    let ms = 0;
    let before = new Uint8ClampedArray(0);
    for (let i = 0; i < 300; i++) {
      await engine.sources.prepare(i / 60);
      if (i === 240) {
        await gpu.device.queue.onSubmittedWorkDone();
        before = look();
        await gpu.device.queue.onSubmittedWorkDone();
        ms = performance.now();
      }
      engine.run([screen], i / 60, 1 / 60);
      gpu.submit();
      await gpu.settled();
      if (i % 30 === 0) await gpu.device.queue.onSubmittedWorkDone();
    }
    await gpu.device.queue.onSubmittedWorkDone();
    ms = (performance.now() - ms) / 60;
    const pixels = look();
    let bright = 0;
    let moves = 0;
    for (let k = 0; k < pixels.length; k += 4) {
      bright += (pixels[k] + pixels[k + 1] + pixels[k + 2]) / 765;
      moves += Math.abs(pixels[k + 1] - before[k + 1]) / 255;
    }
    const bytes = new Uint8Array(await (await small.convertToBlob({ type: 'image/png' })).arrayBuffer());
    return {
      problem: [...engine.problems.values()].join(' | '),
      bright: bright / 57600,
      moves: moves / 57600,
      ms,
      picture: btoa(Array.from(bytes, (it) => String.fromCharCode(it)).join('')),
    };
  }, opened.flow as any);
  const is =
    problem ||
    (bright < 0.002 ? 'It is black.' : bright > 0.97 ? 'It is white.' : moves < 0.0005 ? 'Nothing moves.' : '');
  if (is) bad++;
  console.log(
    `${is ? 'FAIL' : 'ok  '} ${name} ${opened.flow.nodes.length} nodes, ${ms.toFixed(1)} ms, ` +
      `${(bright * 100).toFixed(1)}% bright ${is}` +
      `${opened.missing.length ? `\n     without: ${opened.missing.join('; ')}` : ''}`,
  );
  if (process.env.SHEET)
    writeFileSync(join(process.env.SHEET, `${name.replace(/\W+/g, '-')}.png`), Buffer.from(picture, 'base64'));
}
// All of them in one project, long enough to see each of the first ones go to the next.
if (part === 1) {
  const files = (readdirSync(folder, { recursive: true }) as string[])
    .filter((it) => it.toLowerCase().endsWith('.milk'))
    .sort()
    .slice(0, 4)
    .map((name) => ({ name, text: readFileSync(join(folder, name), 'latin1') }));
  const { problem, seen } = await worker.evaluate(
    async (flow) => {
      const session = (self as any).flow;
      const { engine } = session;
      const { gpu } = engine;
      session.open(flow);
      const screen = flow.nodes.find((it: any) => it.kind === 'screen').id;
      const small = new OffscreenCanvas(64, 36);
      const context = small.getContext('2d', { willReadFrequently: true })!;
      const seen: number[] = [];
      engine.run([screen], 0, 0);
      gpu.submit();
      await gpu.compiled();
      await engine.sources.loaded();
      engine.restart();
      for (let i = 0; i < 1500; i++) {
        await engine.sources.prepare(i / 30);
        engine.run([screen], i / 30, 1 / 30);
        gpu.submit();
        await gpu.settled();
        if (i % 30 === 0) await gpu.device.queue.onSubmittedWorkDone();
        if (i % 600 !== 450) continue;
        const whole = new OffscreenCanvas(flow.width, flow.height);
        gpu.show(engine.imageInto(screen), gpu.openCanvas(whole));
        gpu.submit();
        context.drawImage(whole, 0, 0, 64, 36);
        seen.push(
          [...context.getImageData(0, 0, 64, 36).data].reduce((sum, it, k) => sum + (k % 4 < 3 ? it : 0), 0) /
            2304 /
            765,
        );
      }
      return { problem: [...engine.problems.values()].join(' | '), seen };
    },
    readMilks(files).flow as any,
  );
  const is = problem || (seen.some((it) => it < 0.002) ? 'One of them is black.' : '');
  if (is) bad++;
  console.log(
    `${is ? 'FAIL' : 'ok  '} ${files.length} in one project: ` +
      `${seen.map((it) => `${(it * 100).toFixed(1)}%`).join(', ')} bright ${is}`,
  );
}
for (const it of new Set(problems)) {
  bad++;
  console.log(`- ${it}`);
}
console.log(`${count} presets, ${bad} with a problem`);
await browser.close();
process.exitCode = bad ? 1 : 0;

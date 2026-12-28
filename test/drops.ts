/**
 * Runs every preset of ygg-drop as a project of nodes on the real graphics card: PART=1/3 does a third. SHEET=folder
 * keeps a picture of each. The dev server has to run.
 */
import { writeFileSync } from 'node:fs';
import { convert, dropsOf } from '../scripts/drops.ts';
import { engineOf, openApp } from '../scripts/browser.ts';

const [part, parts] = (process.env.PART ?? '1/1').split('/').map(Number);
const { browser, page, problems } = await openApp('/?example=swarm');
const worker = await engineOf(page);
let bad = 0;
let count = 0;
await worker.evaluate(() => {
  (self as any).flow.isPaused = true;
});
for (const [i, { pack, name }] of dropsOf().entries()) {
  if (i % parts !== part - 1) continue;
  count++;
  const { problem, bright, picture, ms } = await worker.evaluate(
    async (flow) => {
      const session = (self as any).flow;
      const { engine } = session;
      const { gpu } = engine;
      session.open(flow);
      const screen = flow.nodes.find((it: any) => it.kind === 'screen').id;
      engine.run([screen], 0, 0);
      gpu.submit();
      await gpu.compiled();
      await engine.sources.loaded();
      engine.restart();
      let ms = 0;
      for (let i = 0; i < 420; i++) {
        await engine.sources.prepare(i / 60);
        if (i === 360) {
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
      const whole = new OffscreenCanvas(flow.width, flow.height);
      const small = new OffscreenCanvas(320, 180);
      gpu.show(engine.imageInto(screen), gpu.openCanvas(whole));
      gpu.submit();
      const context = small.getContext('2d')!;
      context.drawImage(whole, 0, 0, 320, 180);
      const pixels = context.getImageData(0, 0, 320, 180).data;
      let bright = 0;
      for (let k = 0; k < pixels.length; k += 4) bright += (pixels[k] + pixels[k + 1] + pixels[k + 2]) / 765;
      const bytes = new Uint8Array(await (await small.convertToBlob({ type: 'image/png' })).arrayBuffer());
      return {
        problem: [...engine.problems.values()].join(' | '),
        bright: bright / (320 * 180),
        ms,
        picture: btoa(Array.from(bytes, (it) => String.fromCharCode(it)).join('')),
      };
    },
    convert(pack, name) as any,
  );
  const is = problem || (bright < 0.003 ? 'It is black.' : bright > 0.97 ? 'It is white.' : '');
  if (is) bad++;
  console.log(
    `${is ? 'FAIL' : 'ok  '} ${pack}/${name} ${ms.toFixed(1)} ms, ${(bright * 100).toFixed(1)}% bright ${is}`,
  );
  if (process.env.SHEET) writeFileSync(`${process.env.SHEET}/${name}.png`, Buffer.from(picture, 'base64'));
}
for (const it of new Set(problems)) {
  bad++;
  console.log(`- ${it}`);
}
console.log(`${count} presets, ${bad} with a problem`);
await browser.close();
process.exitCode = bad ? 1 : 0;

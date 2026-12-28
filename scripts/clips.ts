/**
 * Records examples as videos, with the app's own recorder: `node --experimental-strip-types scripts/clips.ts <folder>
 * <seconds> <name>...`
 * The pointer goes along a slow path, for those that follow it. The dev server has to run.
 */
import { writeFileSync } from 'node:fs';
import { engineOf, openApp } from './browser.ts';

const [folder, seconds, ...names] = process.argv.slice(2);
if (!names.length) throw new Error('Say which folder, how many seconds and which examples.');
await Promise.all(
  names.map(async (name) => {
    const { browser, page, problems } = await openApp(`/?example=${name}`, 800, 600);
    const worker = await engineOf(page);
    const video = await worker.evaluate(async (length) => {
      const session = (self as any).flow;
      const { engine } = session;
      const { record } = await import('/src/engine/record.ts' as string);
      session.isPaused = true;
      const { nodes, ...rest } = session.flow;
      const flow = {
        ...rest,
        length,
        nodes: nodes.map((it: any) =>
          it.kind === 'record' ? { ...it, settings: { ...it.settings, fps: 1, quality: 40 } } : it,
        ),
      };
      const { mouse } = engine.sources.inputs;
      const run = engine.run;
      engine.run = (wanted: number[], time: number, dt: number) => {
        Object.assign(mouse, { x: 0.55 * Math.sin(time * 0.9), y: 0.4 * Math.sin(time * 1.3 + 0.6) });
        run.call(engine, wanted, time, dt);
      };
      const blob: Blob = await record(
        engine,
        flow,
        flow.nodes.find((it: any) => it.kind === 'record'),
        () => {},
        new AbortController().signal,
      );
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let text = '';
      for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(text);
    }, Number(seconds));
    writeFileSync(`${folder}/${name}.mp4`, Buffer.from(video, 'base64'));
    console.log(`${name}: ${Math.round((video.length * 0.75) / 1e6)} MB`, ...new Set(problems));
    await browser.close();
  }),
);

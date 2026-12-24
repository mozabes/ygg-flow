/** Takes a small picture of each example, for the list of them. The dev server has to run. `npm run examples` then lists the pictures. */
import { readFileSync, writeFileSync } from 'node:fs';
import { openApp } from './browser.ts';

const only = process.argv.slice(2), list: { file: string }[] = JSON.parse(readFileSync('public/examples/list.json', 'utf8'));
// A camera shows whoever sits there.
const names = list.map((it) => it.file.replace('.yggf', '')).filter((it) => it !== 'camera' && (!only.length || only.includes(it)));
const { browser, page } = await openApp('/');
for (const name of names) {
  await page.goto(new URL(`/editor/?example=${name}`, page.url()).href);
  await page.waitForFunction('window.flow');
  // There is no other tab here, so the examples' own music stands in for one.
  await page.evaluate(async () => {
    const { store, engine } = (window as any).flow, tab = store.flow.nodes.find((it: any) => it.kind === 'tabSound');
    if (!tab) return;
    const context = new AudioContext(), out = context.createMediaStreamDestination();
    const buffer = await context.decodeAudioData(await (await fetch('./examples/night-loop.ogg')).arrayBuffer());
    const music = new AudioBufferSourceNode(context, { buffer, loop: true });
    music.connect(out);
    music.start();
    navigator.mediaDevices.getDisplayMedia = async () => out.stream;
    await engine.sources.chooseTab(tab.id);
  });
  await new Promise((done) => setTimeout(done, 7000));
  const picture = await page.evaluate(async () => {
    const { store, engine } = (window as any).flow, { width, height, nodes } = store.flow;
    const whole = new OffscreenCanvas(width, height), small = new OffscreenCanvas(480, Math.round((480 * height) / width));
    engine.gpu.show(engine.imageInto(nodes.find((it: any) => it.kind === 'screen').id), engine.gpu.openCanvas(whole));
    engine.gpu.submit();
    const context = small.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(whole, 0, 0, small.width, small.height);
    const bytes = new Uint8Array(await (await small.convertToBlob({ type: 'image/webp', quality: 0.82 })).arrayBuffer());
    return btoa(String.fromCharCode(...bytes));
  });
  writeFileSync(`public/examples/${name}.webp`, Buffer.from(picture, 'base64'));
  console.log(`${name}: ${Math.round((picture.length * 0.75) / 1024)} KB`);
}
await browser.close();

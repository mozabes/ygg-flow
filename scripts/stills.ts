/**
 * Takes the pictures that the landing page shows in a browser without WebGPU, from the page itself. The dev server has
 * to run. Do it again after a change to how the graph, the previews or the page's own project look.
 */
import { execFileSync } from 'node:child_process';
import type { ElementHandle } from 'puppeteer-core';
import { SHOWN } from '../src/landing/shown.ts';
import { SHARP, STEPS } from '../src/landing/story.ts';
import { ADDRESS, openApp } from './browser.ts';

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const { browser, page } = await openApp('/');

/** Opens the page with only these parts of it seen, and `css` for where they are. */
async function open(width: number, height: number, sharp: number, css: string) {
  await page.setViewport({ width, height, deviceScaleFactor: sharp });
  await page.goto(ADDRESS);
  await page.addStyleTag({
    content: `html { scroll-behavior: auto !important; } html, body, .film, .stage { background: none !important; }
      .film, .stage, .stage-timeline { overflow: visible !important; }
      .film-bar, .film-shade, .stage-shade, .hero, .inside-words, .steps li > * { visibility: hidden !important; }
      .wire-preview [class*='_note'] { visibility: hidden !important; }
      ${css}`,
  });
}
async function take(selector: string | ElementHandle<Element>, name: string) {
  const it = typeof selector === 'string' ? (await page.waitForSelector(selector))! : selector;
  await it.screenshot({
    path: `public/stills/${name}.webp`,
    type: 'webp',
    quality: 82,
    omitBackground: true,
    // Otherwise the window grows for the picture, and what stays in place while the page scrolls moves away.
    captureBeyondViewport: false,
  });
  console.log(name);
}
const step = (i: number) =>
  page.evaluate((i) => document.querySelector(`[data-step="${i}"]`)!.scrollIntoView({ block: 'center' }), i);

// What the first screen shows, each at the moment when the page cuts from the picture to it.
for (const { file, settle } of SHOWN) {
  await page.goto(`${ADDRESS}/editor/?example=${file}`);
  await page.waitForFunction('window.flow');
  const picture = await page.evaluate(async (seconds) => {
    const { flow } = window as any;
    flow.pause(true);
    await flow.settle(seconds);
    const { store, engine } = flow;
    const canvas = new OffscreenCanvas(store.flow.width, store.flow.height);
    const screen = store.flow.nodes.find((it: any) => it.kind === 'screen');
    engine.gpu.show(engine.imageInto(screen.id), engine.gpu.openCanvas(canvas));
    engine.gpu.submit();
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
    return Array.from(bytes, (it) => String.fromCharCode(it)).join('');
  }, settle);
  // WebP takes the color out of fine grains, which then jumps at the cut.
  execFileSync(
    'magick',
    ['png:-', '-define', 'heic:chroma=444', '-define', 'heic:speed=2', '-quality', '80', `public/stills/${file}.avif`],
    { input: Buffer.from(picture, 'latin1') },
  );
  console.log(file);
}

// The graph behind Opal. What can't be seen doesn't run, so the window has room for all of it.
await open(
  4800,
  2400,
  SHARP,
  `.film-picture { opacity: 0 !important; }
   .along { opacity: 1 !important; inset: 0 !important; height: auto !important; }
   .along-graph { transform: none !important; top: 0 !important; }`,
);
await page.evaluate(() => document.querySelector('#inside')!.scrollIntoView());
await wait(7000);
await take('.along-graph', 'graph');

// The project that the page builds.
await open(1600, 900, 1, '.stage-room { visibility: hidden !important; }');
for (const i of STEPS.keys()) {
  await step(i);
  await wait(3500);
  await take('.stage-picture', `picture-${i}`);
}
await open(
  3600,
  1800,
  SHARP,
  `.stage-picture { opacity: 0 !important; } .stage-camera { transform: none !important; }
   .stage-room { inset: 0 !important; }`,
);
for (const i of STEPS.keys()) {
  await step(i);
  await wait(3000);
  await take('.stage-camera > *', `step-${i}`);
}
await open(1600, 900, 2, '');
await step(STEPS.length - 1);
await wait(3500);
await take('.stage-timeline > *', 'timeline');

// One preview for each kind of wire.
for (const it of await page.$$('.wire-list li')) {
  await it.scrollIntoView();
  await wait(1500);
  const type = await it.evaluate((li) => li.getAttribute('data-type'));
  await take((await it.$('.wire-preview > *'))!, `wire-${type}`);
}
await browser.close();

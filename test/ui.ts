/** Uses the editor as a person would, with a mouse and keys. The dev server has to run. */
import assert from 'node:assert/strict';
import { openApp } from '../scripts/browser.ts';

const { browser, page, problems } = await openApp('/?example=night-city');
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const flow = () => page.evaluate(() => {
  const { store } = (window as any).flow;
  return { ...store.flow, files: Object.keys(store.flow.files), selected: [...store.selected], within: store.within };
});
const count = async () => (await flow()).nodes.length;
const middleOf = async (selector: string): Promise<[number, number]> => {
  const it = await page.waitForSelector(selector, { timeout: 4000 }), box = (await it!.boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2];
};
/** The dot of a port, which is at the edge of the node. */
const port = async (node: number, side: string, index: number): Promise<[number, number]> => {
  const all = await page.$$(`[data-node="${node}"] [data-side="${side}"]`), box = (await all[index].boundingBox())!;
  return [side === 'input' ? box.x : box.x + box.width, box.y + box.height / 2];
};
const drag = async (from: [number, number], to: [number, number]) => {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 3 });
  await page.mouse.move(...to, { steps: 3 });
  await page.mouse.up();
  await wait(60);
};
const press = async (...keys: string[]) => {
  const held = keys.slice(0, -1);
  for (const it of held) await page.keyboard.down(it as any);
  await page.keyboard.press(keys[keys.length - 1] as any);
  for (const it of held) await page.keyboard.up(it as any);
  await wait(60);
};
const button = async (text: string) => {
  await page.evaluate((name) => {
    const all = [...document.querySelectorAll<HTMLElement>('button, [role=menuitem]')];
    const it = all.find((b) => b.offsetParent && (b.textContent?.trim() === name || b.getAttribute('aria-label') === name));
    if (!it) throw new Error(`There is no button ${name}.`);
    it.click();
  }, text);
  await wait(120);
};
const nodeOf = async (kind: string) => (await flow()).nodes.find((it: any) => it.kind === kind);

const steps: [string, () => Promise<void>][] = [
  ['a new project is empty', async () => {
    await button('File');
    await button('New');
    assert.equal(await count(), 0);
  }],
  ['Tab adds a node', async () => {
    await press('Tab');
    await page.keyboard.type('noise');
    await wait(100);
    await press('Enter');
    const it = await flow();
    assert.equal(it.nodes[0]?.kind, 'noise');
    assert.deepEqual(it.selected, [1]);
  }],
  ['a wire dropped on empty space asks for what fits, and wires it', async () => {
    const at = await port(1, 'output', 0);
    await drag(at, [at[0] + 160, at[1]]);
    const offered = await page.$$eval('[role=option]', (all) => all.map((it) => it.textContent ?? ''));
    assert.ok(offered.length > 3 && !offered.some((it) => it.startsWith('Spectrum')), offered.join());
    await page.keyboard.type('blur');
    await wait(100);
    await press('Enter');
    const it = await flow();
    assert.equal(it.nodes[1].kind, 'blur');
    assert.deepEqual(it.nodes[1].inputs, { 0: { node: 1, output: 0 } });
  }],
  ['a wire from port to port', async () => {
    await page.click('[aria-label="Library"] button[title^="What Show"]');
    await wait(80);
    await button('Tidy');
    await drag(await port(2, 'output', 0), await port(3, 'input', 0));
    assert.deepEqual((await flow()).nodes[2].inputs, { 0: { node: 2, output: 0 } });
  }],
  ['a signal dropped on a node drives a setting', async () => {
    await drag(await port(1, 'output', 1), await middleOf('[data-node="2"] header'));
    await page.keyboard.type('size');
    await wait(100);
    await press('Enter');
    const [it] = (await flow()).nodes[1].drives;
    assert.equal(it.key, 'size');
    assert.deepEqual(it.from, { node: 1, output: 1 });
  }],
  ['undo and redo', async () => {
    await press('Control', 'z');
    assert.equal((await flow()).nodes[1].drives.length, 0);
    await press('Control', 'Shift', 'Z');
    assert.equal((await flow()).nodes[1].drives.length, 1);
  }],
  ['a slider, and a key on the timeline', async () => {
    await page.mouse.click(...(await middleOf('[data-node="1"] header')));
    await wait(80);
    const slider = await page.waitForSelector('aside input[type=range]', { timeout: 4000 }), box = (await slider!.boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);
    await wait(80);
    const { scale } = (await flow()).nodes[0].settings;
    assert.ok(scale > 15, `scale is ${scale}`);
    await button('Scale: add a key');
    assert.equal((await flow()).nodes[0].keys.scale.length, 1);
    assert.ok(await page.$('[aria-label="Timeline"] [aria-label^="Key at"]'));
  }],
  ['moving a node', async () => {
    const [x, y] = await middleOf('[data-node="3"] header'), before = (await flow()).nodes[2].y;
    await drag([x, y], [x, y + 60]);
    assert.ok((await flow()).nodes[2].y > before + 30);
  }],
  ['copy, paste, duplicate and delete', async () => {
    await press('Control', 'c');
    await press('Control', 'v');
    assert.equal(await count(), 4);
    await press('Control', 'd');
    assert.equal(await count(), 5);
    await press('Delete');
    assert.equal(await count(), 4);
    for (let i = 0; i < 3; i++) await press('Control', 'z');
    assert.equal(await count(), 3);
  }],
  ['group, go in, and come out', async () => {
    await page.mouse.click(...(await middleOf('[data-node="2"] header')));
    await press('Control', 'g');
    const it = await flow(), { id } = await nodeOf('group');
    assert.equal(it.nodes.find((n: any) => n.id === 2).within, id);
    assert.equal((await page.$$('[data-node]')).length, 3);
    const [x, y] = await middleOf(`[data-node="${id}"] header`);
    await page.mouse.click(x, y, { count: 2 });
    await wait(100);
    assert.equal((await flow()).within, id);
    assert.ok(await page.$('[data-node="2"]'));
    await press('Escape');
    await press('Escape');
    assert.equal((await flow()).within, undefined);
  }],
  ['play, pause and the ruler', async () => {
    const time = () => page.evaluate(() => (window as any).flow.time);
    await press('Space');
    const before = await time();
    await wait(120);
    assert.equal(await time(), before);
    const [x, y] = await middleOf('[aria-label="Timeline"] [class*=ruler]');
    await page.mouse.click(x, y);
    await wait(50);
    assert.ok(Math.abs((await time()) - 15) < 1);
    await press('Space');
  }],
  ['a file dropped as a table', async () => {
    const n = await count();
    await page.evaluate(() => {
      const data = new DataTransfer(), graph = document.querySelector('[aria-label=Graph]')!, at = graph.getBoundingClientRect();
      data.items.add(new File(['a,b\n1,2\n3,4'], 'mine.csv', { type: 'text/csv' }));
      graph.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, clientX: at.left + 300, clientY: at.top + 400 }));
    });
    await wait(300);
    const it = await flow(), made = await nodeOf('table');
    assert.equal(it.nodes.length, n + 1);
    assert.deepEqual(it.files, ['mine.csv']);
    assert.deepEqual(await page.evaluate((id) => (window as any).flow.engine.summary(id), made.id), { type: 'table', rows: 2, columns: 2 });
  }],
  ['what was open is there after a reload', async () => {
    await wait(800);
    const n = await count();
    await page.goto(new URL('/', page.url()).href);
    await page.waitForFunction('window.flow');
    assert.equal(await count(), n);
  }],
  ['a recording has all of its frames and its sound', async () => {
    const it = await page.evaluate(async () => {
      const session = (window as any).flow, path = '/src/engine/record.ts';
      const { record } = await import(path);
      const project = await (await fetch('/examples/night-city.yggf')).json();
      Object.assign(project, { width: 640, height: 360, length: 2 });
      session.isPaused = true;
      session.store.open(project);
      const node = project.nodes.find((n: any) => n.kind === 'record');
      const blob: Blob = await record(session.engine, project, node, () => {}, new AbortController().signal);
      session.isPaused = false;
      const video = document.createElement('video');
      video.src = URL.createObjectURL(blob);
      await new Promise((done, fail) => {
        video.onloadedmetadata = done;
        video.onerror = () => fail(new Error('It does not play.'));
      });
      const sound = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await blob.arrayBuffer());
      let loud = 0;
      for (const v of sound.getChannelData(0)) loud = Math.max(loud, Math.abs(v));
      return { size: blob.size, width: video.videoWidth, height: video.videoHeight, duration: video.duration, sound: sound.duration, loud };
    });
    assert.deepEqual([it.width, it.height], [640, 360]);
    assert.ok(Math.abs(it.duration - 2) < 0.06 && Math.abs(it.sound - 2) < 0.1 && it.loud > 0.05, JSON.stringify(it));
  }],
];

let failed = 0;
for (const [name, step] of steps) {
  const from = performance.now();
  try {
    await step();
    console.log(`ok   ${name} (${Math.round(performance.now() - from)} ms)`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${name}: ${(error as Error).message.slice(0, 500)}`);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fail-${failed}.png` as any });
  }
}
for (const it of new Set(problems)) console.log(`console: ${it.slice(0, 600)}`);
await browser.close();
process.exitCode = failed || problems.length ? 1 : 0;

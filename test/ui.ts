/**
 * Uses the editor as a person would, with a mouse and keys. The dev server has to run. `PART=1` to `PART=5` runs only
 * one of its parts, each of which starts with a new browser, so that `npm run check:all` can run them beside each
 * other.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { engineOf, openApp } from '../scripts/browser.ts';
import type { Summary } from '../src/engine/engine.ts';

const { browser, page, problems } = await openApp('/?example=night-city');
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const flow = () =>
  page.evaluate(() => {
    const { store } = (window as any).flow;
    return { ...store.flow, files: Object.keys(store.flow.files), selected: [...store.selected], within: store.within };
  });
/** Runs this in the worker, where `flow` is the engine's half of the session. */
const inEngine = async <A extends unknown[], R>(run: (...args: A) => R, ...args: A) =>
  (await (await engineOf(page)).evaluate(run as (...args: unknown[]) => R, ...args)) as Awaited<R>;
const summary = (id: number): Promise<Summary & { last: number[] }> =>
  inEngine((id) => (self as any).flow.engine.summary(id), id);
const wrong = (): Promise<[number, string][]> => inEngine(() => [...(self as any).flow.engine.problems]);
const count = async () => (await flow()).nodes.length;
const middleOf = async (selector: string): Promise<[number, number]> => {
  const it = await page.waitForSelector(selector, { timeout: 4000 });
  const box = (await it!.boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2];
};
/** The number field of a setting on the side, by the name of its row. */
const fieldOf = async (name: string): Promise<[number, number]> => {
  const it = await page.waitForSelector(`aside ::-p-aria([name="${name}"][role="spinbutton"])`, { timeout: 4000 });
  await it!.evaluate((one) => one.scrollIntoView({ block: 'center' }));
  const box = (await it!.boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2];
};
/** The dot of a port, which is at the edge of the node. */
const port = async (node: number, side: string, index: number): Promise<[number, number]> => {
  const all = await page.$$(`[data-node="${node}"] [data-side="${side}"]`);
  const box = (await all[index].boundingBox())!;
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
    const it = all.find(
      (b) => b.offsetParent && (b.textContent?.trim() === name || b.getAttribute('aria-label') === name),
    );
    if (!it) throw new Error(`There is no button ${name}.`);
    it.click();
  }, text);
  await wait(120);
};
const nodeOf = async (kind: string) => (await flow()).nodes.find((it: any) => it.kind === kind);

const steps: [string, () => Promise<void>][] = [
  [
    'a new project is empty',
    async () => {
      await button('File');
      await button('New');
      assert.equal(await count(), 0);
    },
  ],
  [
    'Tab adds a node',
    async () => {
      await press('Tab');
      await page.keyboard.type('noise');
      await wait(100);
      await press('Enter');
      const it = await flow();
      assert.equal(it.nodes[0]?.kind, 'noise');
      assert.deepEqual(it.selected, [1]);
    },
  ],
  [
    'a wire dropped on empty space asks for what fits, and wires it',
    async () => {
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
    },
  ],
  [
    'a wire from port to port',
    async () => {
      await page.click('[aria-label="Library"] button[title^="What Show"]');
      await wait(80);
      await button('Tidy');
      await drag(await port(2, 'output', 0), await port(3, 'input', 0));
      assert.deepEqual((await flow()).nodes[2].inputs, { 0: { node: 2, output: 0 } });
    },
  ],
  [
    'a signal dropped on a node drives a setting',
    async () => {
      await drag(await port(1, 'output', 1), await middleOf('[data-node="2"] header'));
      await page.keyboard.type('size');
      await wait(100);
      await press('Enter');
      const [it] = (await flow()).nodes[1].drives;
      assert.equal(it.key, 'size');
      assert.deepEqual(it.from, { node: 1, output: 1 });
    },
  ],
  [
    'undo and redo',
    async () => {
      await press('Control', 'z');
      assert.equal((await flow()).nodes[1].drives.length, 0);
      await press('Control', 'Shift', 'Z');
      assert.equal((await flow()).nodes[1].drives.length, 1);
    },
  ],
  [
    'a setting that is dragged, and a key on the timeline',
    async () => {
      await page.mouse.click(...(await middleOf('[data-node="1"] header')));
      await wait(80);
      const { scale: before } = (await flow()).nodes[0].settings;
      const [x, y] = await fieldOf('Scale');
      await drag([x, y], [x + 80, y]);
      const { scale } = (await flow()).nodes[0].settings;
      assert.ok(scale > before + 1, `scale went from ${before} to ${scale}`);
      await button('Scale: add a key');
      assert.equal((await flow()).nodes[0].keys.scale.length, 1);
      assert.ok(await page.$('[aria-label="Timeline"] [aria-label^="Key at"]'));
    },
  ],
  [
    'keys on the timeline: add, move, change, delete',
    async () => {
      const at = '[aria-label="Timeline"] [aria-label^="Key at"]';
      const keys = async () => (await flow()).nodes[0].keys.scale;
      const before = (await keys())[0];
      const [x, y] = await middleOf(at);
      await page.mouse.click(x + 300, y, { count: 2 });
      await wait(80);
      assert.equal((await keys()).length, 2);
      const second = (await keys())[1].time;
      assert.equal((await keys())[1].value, before.value);
      await drag([x + 300, y], [x + 450, y]);
      const moved = (await keys())[1].time;
      assert.ok(Math.abs((moved - before.time) / (second - before.time) - 1.5) < 0.05, `${second} went to ${moved}`);
      await page.click('[aria-label="Timeline"] input[aria-label="Value"]', { count: 3 });
      await page.keyboard.type('5');
      await page.keyboard.press('Enter');
      await wait(80);
      assert.equal((await keys())[1].value, 5);
      await page.mouse.click(x + 450, y);
      await page.keyboard.press('Delete');
      await wait(80);
      assert.equal((await keys()).length, 1);
      // With a key chosen and then a node clicked, Delete is for the node.
      const all = await count();
      await page.mouse.click(...(await middleOf(at)));
      await page.mouse.click(...(await middleOf('[data-node="1"] header')));
      await page.keyboard.press('Delete');
      await wait(80);
      assert.equal(await count(), all - 1);
      await press('Control', 'z');
      assert.equal((await keys()).length, 1);
      await page.mouse.click(...(await middleOf('[data-node="1"] header')));
      await wait(80);
    },
  ],
  [
    'a clip: drag it, drag its end, and undo one drag at a time',
    async () => {
      await button('Only run for a part of the timeline');
      const clip = async () => (await flow()).nodes[0].clip;
      const first = await clip();
      const box = async () => (await (await page.$('[aria-label="Timeline"] [class*=clip]'))!.boundingBox())!;
      let it = await box();
      await drag([it.x + 40, it.y + it.height / 2], [it.x + 140, it.y + it.height / 2]);
      const second = await clip();
      assert.ok(
        second[0] > 0.5 && Math.abs(second[1] - second[0] - first[1] + first[0]) < 0.02,
        JSON.stringify(second),
      );
      it = await box();
      await drag([it.x + 40, it.y + it.height / 2], [it.x + 90, it.y + it.height / 2]);
      const third = await clip();
      assert.ok(third[0] > second[0]);
      it = await box();
      await drag([it.x + it.width - 2, it.y + it.height / 2], [it.x + it.width - 60, it.y + it.height / 2]);
      assert.ok((await clip())[1] < third[1] && (await clip())[0] === third[0]);
      await press('Control', 'z');
      assert.deepEqual(await clip(), third);
      await press('Control', 'z');
      assert.deepEqual(await clip(), second);
      await button('Always run');
      assert.equal(await clip(), undefined);
    },
  ],
  [
    'moving a node',
    async () => {
      const [x, y] = await middleOf('[data-node="3"] header');
      const before = (await flow()).nodes[2].y;
      await drag([x, y], [x, y + 60]);
      assert.ok((await flow()).nodes[2].y > before + 30);
    },
  ],
  [
    'copy, paste, duplicate and delete',
    async () => {
      await press('Control', 'c');
      await press('Control', 'v');
      assert.equal(await count(), 4);
      await press('Control', 'd');
      assert.equal(await count(), 5);
      await press('Delete');
      assert.equal(await count(), 4);
      for (let i = 0; i < 3; i++) await press('Control', 'z');
      assert.equal(await count(), 3);
    },
  ],
  [
    'group, go in, and come out',
    async () => {
      await page.mouse.click(...(await middleOf('[data-node="2"] header')));
      await press('Control', 'g');
      const it = await flow();
      const { id } = await nodeOf('group');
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
    },
  ],
  [
    'play, pause and the ruler',
    async () => {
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
    },
  ],
  [
    'a file dropped as a table',
    async () => {
      const n = await count();
      await page.evaluate(() => {
        const data = new DataTransfer();
        const graph = document.querySelector('[aria-label=Graph]')!;
        const at = graph.getBoundingClientRect();
        data.items.add(new File(['a,b\n1,2\n3,4'], 'mine.csv', { type: 'text/csv' }));
        graph.dispatchEvent(
          new DragEvent('drop', { dataTransfer: data, bubbles: true, clientX: at.left + 300, clientY: at.top + 400 }),
        );
      });
      await wait(300);
      const it = await flow();
      const made = await nodeOf('table');
      assert.equal(it.nodes.length, n + 1);
      assert.deepEqual(it.files, ['mine.csv']);
      assert.deepEqual(await summary(made.id), {
        type: 'table',
        rows: 2,
        columns: 2,
      });
    },
  ],
  [
    'a MilkDrop preset dropped on the graph opens as a project',
    async () => {
      const before = await page.evaluate(() => {
        const { store } = (window as any).flow;
        store.markSaved();
        return store.flow;
      });
      await page.evaluate(() => {
        const data = new DataTransfer();
        const graph = document.querySelector('[aria-label=Graph]')!;
        const at = graph.getBoundingClientRect();
        data.items.add(new File(['[preset00]\nfDecay=0.9\nper_frame_1=zoom = 1 + 0.1*bass;'], 'Slow one.milk'));
        graph.dispatchEvent(
          new DragEvent('drop', { dataTransfer: data, bubbles: true, clientX: at.left + 300, clientY: at.top + 400 }),
        );
      });
      await page.waitForFunction(() => (window as any).flow.store.flow.name === 'Slow one', undefined, {
        timeout: 5000,
      });
      assert.ok(await nodeOf('formulaMove'));
      await page.evaluate((flow) => (window as any).flow.store.open(flow, false), before);
      await wait(200);
    },
  ],
  [
    'what was open is there after a reload',
    async () => {
      await wait(800);
      const n = await count();
      await page.goto(new URL('/editor/', page.url()).href);
      await page.waitForFunction('window.flow');
      assert.equal(await count(), n);
      assert.equal(await page.evaluate(() => (window as any).flow.store.isSaved), false);
    },
  ],
  [
    'a recording has all of its frames and its sound',
    async () => {
      const it = await page.evaluate(async () => {
        const session = (window as any).flow;
        const project = await (await fetch('/examples/night-city.yggf')).json();
        Object.assign(project, { width: 640, height: 360, length: 2 });
        session.pause(true);
        session.store.open(project);
        const node = project.nodes.find((n: any) => n.kind === 'record');
        const blob: Blob = await session.engine.record(node.id, () => {}, new AbortController().signal);
        session.pause(false);
        const video = document.createElement('video');
        video.src = URL.createObjectURL(blob);
        await new Promise((done, fail) => {
          video.onloadedmetadata = done;
          video.onerror = () => fail(new Error('It does not play.'));
        });
        const sound = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await blob.arrayBuffer());
        let loud = 0;
        for (const v of sound.getChannelData(0)) loud = Math.max(loud, Math.abs(v));
        return {
          size: blob.size,
          width: video.videoWidth,
          height: video.videoHeight,
          duration: video.duration,
          sound: sound.duration,
          loud,
        };
      });
      assert.deepEqual([it.width, it.height], [640, 360]);
      assert.ok(Math.abs(it.duration - 2) < 0.06 && Math.abs(it.sound - 2) < 0.1 && it.loud > 0.05, JSON.stringify(it));
    },
  ],
];

steps.push([
  'live sound, without gaps',
  async () => {
    await page.goto(new URL('/editor/?example=night-city', page.url()).href);
    await page.waitForFunction('window.flow');
    await page.mouse.click(700, 100);
    await wait(1200);
    const it = await page.evaluate(async () => {
      const { sound } = (window as any).flow.engine;
      const context = sound.context as AudioContext;
      const [speaker] = sound.speakers.values();
      const code =
        `registerProcessor('tap', class extends AudioWorkletProcessor { process([i]) { if (i[0]) ` +
        'this.port.postMessage(i[0].slice()); return true; } })';
      await context.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
      const tap = new AudioWorkletNode(context, 'tap');
      const all: number[] = [];
      tap.port.onmessage = (e) => all.push(...e.data);
      speaker.connect(tap);
      await new Promise((done) => setTimeout(done, 2000));
      let run = 0;
      let gaps = 0;
      let loud = 0;
      for (const v of all) {
        loud = Math.max(loud, Math.abs(v));
        if (v === 0) run++;
        else {
          if (run > 32) gaps++;
          run = 0;
        }
      }
      return { gaps, loud, seconds: all.length / 48000 };
    });
    assert.ok(it.gaps === 0 && it.loud > 0.05 && it.seconds > 1.5, JSON.stringify(it));
  },
]);
steps.push([
  'the picture and the sound go on while the page is busy',
  async () => {
    const frames = () => inEngine(() => (self as any).flow.count as number);
    const before = await frames();
    const gaps = await page.evaluate(async () => {
      const { sound } = (window as any).flow.engine;
      const [speaker] = sound.speakers.values();
      const code =
        `registerProcessor('gaps', class extends AudioWorkletProcessor { constructor() { super(); ` +
        `[this.run, this.gaps] = [0, 0]; this.port.onmessage = () => this.port.postMessage(this.gaps); } ` +
        `process([i]) { for (const v of i[0] ?? []) if (v) this.run = 0; else if (++this.run === 32) this.gaps++; ` +
        `return true; } })`;
      const { context } = sound;
      await context.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
      const count = new AudioWorkletNode(context, 'gaps');
      speaker.connect(count);
      await new Promise((done) => setTimeout(done, 200));
      const until = performance.now() + 1000;
      while (performance.now() < until);
      const gaps = await new Promise<number>((done) => {
        count.port.onmessage = (e) => done(e.data);
        count.port.postMessage(null);
      });
      count.disconnect();
      return gaps;
    });
    const ran = (await frames()) - before;
    assert.ok(ran > 50 && gaps === 0, `${ran} frames, ${gaps} gaps`);
  },
]);
steps.push([
  'sound has no seams, and Record is silent until it records',
  async () => {
    await page.evaluate(() => (window as any).flow.seek(25));
    await wait(50);
    const it = await inEngine(async () => {
      const { flow, engine } = (self as any).flow;
      const { sound, sources } = engine;
      const { nodes } = flow;
      const id = (kind: string) => nodes.find((n: any) => n.kind === kind).id;
      const parts: Float32Array[] = [];
      const ids = new Set<number>();
      const speak = sound.speak;
      sound.speak = function (node: number, left: Float32Array, right: Float32Array, volume: number) {
        ids.add(node);
        parts.push(left);
        return speak.call(this, node, left, right, volume);
      };
      await new Promise((done) => setTimeout(done, 2500));
      sound.speak = speak;
      const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      const file = sources.soundOf(id('audio')).channels[0];
      const gain = nodes.find((n: any) => n.kind === 'audio').settings.gain ?? 1;
      let at = 0;
      for (const p of parts) {
        all.set(p, at);
        at += p.length;
      }
      let start = 0;
      let best = Infinity;
      for (let from = 25 * 48000 - 4800; from < 25 * 48000 + 9600; from++) {
        let e = 0;
        for (let i = 0; i < 400 && e < best; i++) e += Math.abs(all[i] - file[from + i] * gain);
        if (e < best) [best, start] = [e, from];
      }
      let wrong = 0;
      for (let i = 0; i < all.length; i++)
        wrong = Math.max(wrong, Math.abs(all[i] - file[(start + i) % file.length] * gain));
      return { wrong, seconds: all.length / 48000, ids: [...ids], speaker: id('speaker') };
    });
    assert.ok(it.wrong < 1e-4 && it.seconds > 2 && it.seconds < 3, JSON.stringify(it));
    assert.deepEqual(it.ids, [it.speaker]);
  },
]);
steps.push([
  'a live sound comes whole, and late frames only fade it',
  async () => {
    const it = await page.evaluate(async () => {
      const { sound } = (window as any).flow.engine;
      const context = sound.context as AudioContext;
      const rest = (ms: number) => new Promise((done) => setTimeout(done, ms));
      const tone = new OscillatorNode(context, { frequency: 200 });
      const out = context.createMediaStreamDestination();
      tone.connect(out);
      tone.start();
      // Both halves of it, on one side.
      const { Ear, Sound } = await import('/src/engine/sound.ts' as string);
      const { port1, port2 } = new MessageChannel();
      await sound.listenToTab(-1, -1, out.stream, port2);
      const ear = new Ear(port1);
      const speaking = new Sound({ tell: (what: string, ...it: unknown[]) => sound[what](...it) }, () => {});
      speaking.isAllowed = true;
      const heard: number[] = [];
      await rest(600);
      // Frames of uneven length, as they come.
      let last = performance.now();
      for (let i = 0; i < 60; i++) {
        await rest(8 + (i % 3) * 8);
        const now = performance.now();
        heard.push(...ear.hear(1, Math.round((now - last) * 48), 1, true));
        last = now;
      }
      sound.endTab(-1);
      /** The largest corner in a tone. A click has one far above that of the tone itself. */
      const corner = (list: number[]) => {
        let most = 0;
        for (let i = 2; i < list.length; i++) most = Math.max(most, Math.abs(list[i] - 2 * list[i - 1] + list[i - 2]));
        return most;
      };
      // A speaker of our own, which gets nothing for a while in the middle.
      const code =
        `registerProcessor('tap2', class extends AudioWorkletProcessor { process([i]) { if (i[0]) ` +
        'this.port.postMessage(i[0].slice()); return true; } })';
      await context.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
      let place = 0;
      const give = (n: number) => {
        const p = Float32Array.from({ length: n }, () => Math.sin((place++ * 2 * Math.PI * 200) / 48000) * 0.5);
        speaking.speak(-7, p, p, 1);
      };
      give(800);
      const tap = new AudioWorkletNode(context, 'tap2');
      const played: number[] = [];
      tap.port.onmessage = (e) => {
        for (const v of e.data) played.push(v);
      };
      sound.speakers.get(-7).connect(tap);
      const start = performance.now();
      let given = 0;
      while (performance.now() - start < 2000) {
        await rest(12);
        const now = performance.now() - start;
        if (now > 900 && now < 1020) continue;
        const n = Math.round(Math.min(100, now - given) * 48);
        give(n);
        given = now;
      }
      sound.endSpeaker(-7);
      return {
        heard: corner(heard),
        loud: Math.max(...heard),
        played: corner(played),
        loudest: Math.max(...played),
        seconds: played.length / 48000,
      };
    });
    assert.ok(it.loud > 0.5 && it.heard < 0.01, JSON.stringify(it));
    assert.ok(it.loudest > 0.45 && it.seconds > 1.5 && it.played < 0.02, JSON.stringify(it));
  },
]);
steps.push([
  'pictures, videos, models and animations from files',
  async () => {
    const { samples, model } = await page.evaluate(async () => {
      const session = (window as any).flow;
      const { store } = session;
      const path = '/src/ui/files.ts';
      const edits = await import('/src/flow/edits.ts' as string);
      const { dropFiles } = await import(path);
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      store.open({ ...emptyFlow(), width: 320, height: 180 });
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [320, 180];
      const context = canvas.getContext('2d')!;
      const paint = () => {
        context.fillStyle = '#ff8000';
        context.fillRect(0, 0, 320, 180);
      };
      paint();
      const png = await new Promise<Blob>((done) => canvas.toBlob((it) => done(it!)));
      const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm' });
      const parts: Blob[] = [];
      recorder.ondataavailable = (e) => parts.push(e.data);
      recorder.start();
      for (let i = 0; i < 20; i++) {
        paint();
        await new Promise((done) => setTimeout(done, 33));
      }
      await new Promise((done) => {
        recorder.onstop = done;
        recorder.stop();
      });
      // The smallest model: one triangle.
      const corners = new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0]);
      const json = JSON.stringify({
        asset: { version: '2.0' },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
        buffers: [{ byteLength: 36 }],
        bufferViews: [{ buffer: 0, byteLength: 36 }],
        accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-1, -1, 0], max: [1, 1, 0] }],
      });
      const text = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4));
      const glb = new ArrayBuffer(12 + 8 + text.length + 8 + 36);
      const view = new DataView(glb);
      [0x46546c67, 2, glb.byteLength, text.length, 0x4e4f534a].forEach((v, i) => view.setUint32(i * 4, v, true));
      new Uint8Array(glb).set(text, 20);
      view.setUint32(20 + text.length, 36, true);
      view.setUint32(24 + text.length, 0x004e4942, true);
      new Uint8Array(glb).set(new Uint8Array(corners.buffer), 28 + text.length);
      const orbits = await (await fetch('/examples/orbits.yggab')).blob();
      await dropFiles(
        store,
        [
          new File([png], 'a.png'),
          new File(parts, 'b.webm'),
          new File([glb], 'c.glb'),
          new File([orbits], 'd.yggab'),
          new File(['?'], 'e.xyz'),
        ],
        [0, 0],
      );
      const samples: [string, number][] = [];
      for (const it of store.flow.nodes)
        if (it.kind !== 'model')
          store.edit((flow: any) => {
            const [next, id] = edits.add(flow, 'sample', 300, it.y);
            samples.push([it.kind, id]);
            return edits.connect(next, { node: it.id, output: 0 }, id, 0);
          });
      return { samples, model: store.flow.nodes.find((n: any) => n.kind === 'model').id as number };
    });
    await wait(100);
    const kinds = (await inEngine(
      async (samples, model) => {
        const session = (self as any).flow;
        const { engine } = session;
        session.isPaused = true;
        for (let i = 0; i < 90; i++) {
          engine.run([...samples.map((it) => it[1]), model], i / 60, 1 / 60);
          engine.gpu.submit();
          await new Promise((done) => setTimeout(done, 16));
        }
        const answer: Record<string, unknown> = {
          model: engine.summary(model).triangles,
          problems: [...engine.problems.values()],
        };
        for (const [kind, id] of samples)
          answer[kind] = engine.summary(id).last?.map((v: number) => Math.round(v * 10) / 10);
        session.isPaused = false;
        return answer;
      },
      samples,
      model,
    )) as any;
    assert.deepEqual(kinds.problems, []);
    assert.equal(kinds.model, 1);
    assert.deepEqual(kinds.picture.slice(0, 3), [1, 0.5, 0]);
    assert.ok(kinds.video[0] > 0.8 && kinds.video[2] < 0.3, JSON.stringify(kinds));
    assert.ok(kinds.animation[0] > 0.8, JSON.stringify(kinds));
  },
]);

const openPanels = () =>
  page.evaluate(() => ({
    library: !!document.querySelector(
      'section[aria-label="Library"], nav[aria-label="Library"], div[aria-label="Library"]',
    ),
    settings: !!document.querySelector('aside'),
    play:
      !!document.querySelector('button[aria-label="Pause"], button[aria-label="Play"]') &&
      [...document.querySelectorAll('button[aria-label="Pause"], button[aria-label="Play"]')].some((it) =>
        (it as HTMLElement).checkVisibility({ visibilityProperty: true }),
      ),
    graph: document.querySelector('[aria-label=Graph]')!.getBoundingClientRect().height,
  }));
steps.push([
  'the library, settings and timeline open and close, and it is remembered',
  async () => {
    const before = await openPanels();
    assert.ok(before.library && before.settings);
    await button('Library');
    await button('Output and settings');
    await button('Timeline');
    await wait(400);
    const closed = await openPanels();
    assert.ok(
      !closed.library && !closed.settings && closed.play && closed.graph > before.graph + 40,
      JSON.stringify([before, closed]),
    );
    await page.reload();
    await page.waitForFunction('window.flow');
    await wait(200);
    assert.equal((await openPanels()).library, false);
    const isFilled = () =>
      page.evaluate(() => {
        const it = document.querySelector('canvas[aria-label="Output"][aria-hidden="true"]')!;
        const a = it.getBoundingClientRect();
        const b = it.parentElement!.getBoundingClientRect();
        return (
          b.width > 300 &&
          a.left <= b.left + 1 &&
          a.right >= b.right - 1 &&
          a.top <= b.top + 1 &&
          a.bottom >= b.bottom - 1
        );
      });
    assert.ok(await isFilled());
    await press('[');
    await press(']');
    await press('t');
    await wait(400);
    const open = await openPanels();
    assert.ok(open.library && open.settings && open.graph < closed.graph - 40, JSON.stringify(open));
    assert.ok(await isFilled());
    await press('b');
  },
]);
steps.push([
  'the timeline is as high as its content, and a click on its bar closes and opens it',
  async () => {
    const look = () =>
      page.evaluate(() => {
        const all = [...document.querySelectorAll<HTMLElement>('[aria-label="Timeline"]')].filter(
          (it) => it.tagName === 'SECTION' && it.checkVisibility({ visibilityProperty: true }),
        );
        const it = all[0];
        const bar = it.firstElementChild!.getBoundingClientRect();
        const rows = it.querySelector('[class*=names]')?.lastElementChild?.getBoundingClientRect().bottom ?? 0;
        return {
          count: all.length,
          isOpen: !!rows,
          x: bar.x + bar.width / 2,
          y: bar.y + bar.height / 2,
          left: innerHeight - rows,
        };
      });
    await page.goto(page.url().split('?')[0] + '?example=mountain-badge');
    await page.waitForFunction('window.flow');
    await wait(600);
    const open = await look();
    assert.ok(open.count === 1 && open.isOpen && open.left >= 0 && open.left < 24, JSON.stringify(open));
    const time = await page.evaluate(() => {
      const it = document.querySelector('section[aria-label="Timeline"] [data-keep]')!.getBoundingClientRect();
      return [it.x + it.width / 2, it.y + it.height / 2];
    });
    await page.mouse.click(time[0], time[1]);
    await wait(200);
    assert.ok((await look()).isOpen, 'the time closed it');
    await page.mouse.click(open.x, open.y);
    await wait(300);
    const closed = await look();
    assert.ok(closed.count === 1 && !closed.isOpen, JSON.stringify(closed));
    await page.mouse.click(closed.x, closed.y);
    await wait(300);
    const again = await look();
    assert.ok(again.isOpen && Math.abs(again.left - open.left) < 2, JSON.stringify([open, again]));
    await button('Close the timeline');
    assert.ok(!(await look()).isOpen);
    await button('Open the timeline');
    assert.ok((await look()).isOpen);
  },
]);
steps.push([
  'the settings and the timeline get another size by dragging, and the timeline has a limit',
  async () => {
    const sizes = () =>
      page.evaluate(() => {
        const it = [...document.querySelectorAll('section[aria-label="Timeline"]')].find((all) =>
          all.checkVisibility({ visibilityProperty: true }),
        )!;
        return {
          side: document.querySelector('aside')!.getBoundingClientRect().width,
          timeline: it.getBoundingClientRect().height,
          window: [innerWidth, innerHeight],
          isWhole: document.documentElement.scrollHeight <= innerHeight,
        };
      });
    const side = '[aria-label="Resize the output and settings"]';
    const edge = '[aria-label="Resize the timeline"]';
    const first = await sizes();
    const [x, y] = await middleOf(side);
    await drag([x, y], [x - 150, y]);
    const wide = await sizes();
    assert.ok(Math.abs(wide.side - first.side - 150) < 3, JSON.stringify([first, wide]));
    await drag([x - 150, y], [100, y]);
    assert.ok(Math.abs((await sizes()).side - first.window[0] / 2) < 3, JSON.stringify(await sizes()));
    await drag(await middleOf(side), [first.window[0] - 5, y]);
    assert.ok(Math.abs((await sizes()).side - 280) < 3, JSON.stringify(await sizes()));
    // The content is lower than a third of the window here, so it can't get higher than that.
    let at = await middleOf(edge);
    await drag(at, [at[0], at[1] - 200]);
    assert.ok(Math.abs((await sizes()).timeline - first.timeline) < 2, JSON.stringify([first, await sizes()]));
    await drag(at, [at[0], at[1] + 40]);
    assert.ok(Math.abs((await sizes()).timeline - first.timeline + 40) < 3, JSON.stringify([first, await sizes()]));
    // With many rows, a third of the window is the limit.
    await page.evaluate(() => {
      const { store } = (window as any).flow;
      const node = store.flow.nodes[0];
      store.edit((it: any) => ({
        ...it,
        nodes: [...it.nodes, ...Array.from({ length: 30 }, (_, i) => ({ ...node, id: 9000 + i, clip: [0, 1] }))],
      }));
    });
    await wait(200);
    at = await middleOf(edge);
    await drag(at, [at[0], 100]);
    const full = await sizes();
    assert.ok(Math.abs(full.timeline - full.window[1] / 3) < 3 && full.isWhole, JSON.stringify(full));
    await press('Control', 'z');
  },
]);
steps.push([
  'the play icon is in the middle of its button',
  async () => {
    const off = await page.evaluate(() => {
      const it = [...document.querySelectorAll('button[aria-label="Pause"], button[aria-label="Play"]')].find(
        (b) => (b as HTMLElement).offsetParent,
      )!;
      const [a, b] = [it, it.querySelector('svg')!].map((x) => x.getBoundingClientRect());
      return [a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2];
    });
    assert.ok(
      off.every((it) => Math.abs(it) < 0.6),
      off.join(),
    );
  },
]);
steps.push([
  'a slider, a pad, a button and steps are used on their nodes',
  async () => {
    await page.evaluate(async () => {
      const { store } = (window as any).flow;
      const edits = await import('/src/flow/edits.ts' as string);
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      let it = emptyFlow();
      for (const [i, kind] of ['slider', 'pad', 'button', 'steps', 'count'].entries())
        [it] = edits.add(it, kind, (i % 3) * 300, Math.floor(i / 3) * 300);
      store.open(edits.connect(it, { node: 3, output: 1 }, 5, 0));
    });
    await wait(300);
    await press('h');
    const of = async (id: number) => (await flow()).nodes.find((it: any) => it.id === id);
    const places = JSON.stringify((await flow()).nodes.map((it: any) => [it.x, it.y]));
    const range = (await (await page.$('[data-node="1"] input[type=range]'))!.boundingBox())!;
    await page.mouse.click(range.x + range.width * 0.8, range.y + range.height / 2);
    assert.ok((await of(1)).settings.value > 0.6, JSON.stringify((await of(1)).settings));
    const pad = (await (await page.$('[data-node="2"] [data-slot=xy-pad] [role=group]'))!.boundingBox())!;
    await drag([pad.x + pad.width / 2, pad.y + pad.height / 2], [pad.x + pad.width * 0.75, pad.y + pad.height * 0.25]);
    const at = (await of(2)).settings;
    assert.ok(Math.abs(at.x - 0.5) < 0.05 && Math.abs(at.y - 0.5) < 0.05, JSON.stringify(at));
    await press('Control', 'z');
    assert.notEqual((await of(2)).settings.x, at.x);
    const [bx, by] = await middleOf('[data-node="3"] button');
    for (let i = 0; i < 2; i++) {
      await page.mouse.click(bx, by);
      await wait(100);
    }
    assert.equal((await summary(5)).last[0], 2);
    const was = (await of(4)).settings.steps;
    await page.mouse.click(...(await middleOf('[data-step="0.1"]')));
    await wait(60);
    assert.notEqual((await of(4)).settings.steps, was);
    assert.equal(JSON.stringify((await flow()).nodes.map((it: any) => [it.x, it.y])), places);
  },
]);
steps.push([
  'a skipped node passes on what it gets',
  async () => {
    await page.evaluate(async () => {
      const { store } = (window as any).flow;
      const edits = await import('/src/flow/edits.ts' as string);
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      let it = emptyFlow();
      for (const [i, kind] of ['slider', 'math', 'math'].entries()) [it] = edits.add(it, kind, i * 300, 0);
      it = edits.set(edits.set(it, 1, 'value', 0.5), 2, 'b', 10);
      it = edits.connect(edits.connect(it, { node: 1, output: 0 }, 2, 0), { node: 2, output: 0 }, 3, 0);
      store.open(it);
      store.select([2]);
    });
    await wait(150);
    assert.equal((await summary(3)).last[0], 5);
    await press('x');
    await wait(150);
    assert.equal((await summary(3)).last[0], 0.5);
  },
]);

steps.push([
  'messages, a gamepad, the clock, a window and the sound of a tab',
  async () => {
    // The least of a WebSocket server: it says one thing five times a second.
    const server = createServer().on('upgrade', (request, socket) => {
      const key = createHash('sha1')
        .update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest('base64');
      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
          `Sec-WebSocket-Accept: ${key}\r\n\r\n`,
      );
      const text = Buffer.from('{"a":0.25,"b":[1,2]}');
      const timer = setInterval(() => socket.write(Buffer.concat([Buffer.from([0x81, text.length]), text])), 200);
      socket.on('close', () => clearInterval(timer)).on('error', () => clearInterval(timer));
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
      const hour = await page.evaluate(
        async (port) => {
          const { store, engine } = (window as any).flow;
          const edits = await import('/src/flow/edits.ts' as string);
          const { emptyFlow } = await import('/src/flow/types.ts' as string);
          navigator.getGamepads = () =>
            [
              {
                axes: [0.5, -1, 0, 0],
                buttons: Array.from({ length: 8 }, (_, i) => ({ pressed: i === 7, value: i === 7 ? 0.75 : 0 })),
              },
            ] as any;
          const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 180 });
          const context = canvas.getContext('2d')!;
          const timer = setInterval(() => {
            context.fillStyle = '#00ff00';
            context.fillRect(0, 0, 320, 180);
          }, 30);
          navigator.mediaDevices.getDisplayMedia = async () => canvas.captureStream(30);
          let it = emptyFlow();
          for (const [i, kind] of [
            'messages',
            'count',
            'gamepad',
            'clock',
            'window',
            'sample',
            'tabSound',
            'loudness',
          ].entries())
            [it] = edits.add(it, kind, i * 300, 0);
          it = edits.set(it, 1, 'url', `ws://127.0.0.1:${port}`);
          it = edits.connect(edits.connect(it, { node: 1, output: 1 }, 2, 0), { node: 5, output: 0 }, 6, 0);
          it = edits.connect(it, { node: 7, output: 0 }, 8, 0);
          store.open(it);
          await new Promise((done) => setTimeout(done, 100));
          // What can't be seen doesn't run.
          [...document.querySelectorAll('button')].find((it) => it.textContent === 'Fit' && !it.ariaLabel)!.click();
          await engine.films.choose(5);
          const speaker = new AudioContext();
          const tone = new OscillatorNode(speaker);
          const out = speaker.createMediaStreamDestination();
          tone.connect(out);
          tone.start();
          navigator.mediaDevices.getDisplayMedia = async () => out.stream;
          await engine.chooseTab(7);
          await new Promise((done) => setTimeout(done, 1500));
          clearInterval(timer);
          return new Date().getHours();
        },
        (server.address() as { port: number }).port,
      );
      const [messages, many, pad, clock, , sample, , tab] = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map(summary));
      const seen = { count: many.last[0], tab: tab.last[0], window: sample.last };
      assert.deepEqual(await wrong(), []);
      assert.deepEqual(messages.last, [0.25, 1, 2]);
      assert.ok(seen.count >= 4 && seen.count <= 10, `${seen.count} messages`);
      assert.deepEqual(pad.last, [0.5, 1, 0, 0, 0, 0.75].slice(0, pad.last.length));
      assert.equal(clock.last[0], hour);
      assert.ok(seen.tab > 0.5, `the tab is ${seen.tab} loud`);
      assert.ok(seen.window[1] > 0.8 && seen.window[0] < 0.3, JSON.stringify(seen.window));
    } finally {
      server.closeAllConnections();
      server.close();
    }
  },
]);

steps.push([
  'a node without its preview is smaller, and only runs when something needs it',
  async () => {
    await page.evaluate(async () => {
      const { store } = (window as any).flow;
      const edits = await import('/src/flow/edits.ts' as string);
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      let it = emptyFlow();
      for (const [i, kind] of ['star', 'fill'].entries()) [it] = edits.add(it, kind, i * 300, 0);
      store.open(edits.connect(it, { node: 1, output: 0 }, 2, 0));
      await new Promise((done) => setTimeout(done, 700));
      store.select([1, 2]);
    });
    /** How many shapes are drawn while the star turns, and how high the second node is. */
    const drawn = () => inEngine(() => (self as any).flow.engine.sources.shapes.drawn as number);
    const look = async () => {
      const from = await drawn();
      const height = await page.evaluate(async () => {
        const { store } = (window as any).flow;
        const edits = await import('/src/flow/edits.ts' as string);
        for (let i = 1; i <= 6; i++) {
          store.edit((flow: any) => edits.set(flow, 1, 'turn', i * 7 + Math.random()));
          await new Promise((done) => setTimeout(done, 60));
        }
        return document.querySelector('[data-node="2"]')!.getBoundingClientRect().height;
      });
      return { drawn: (await drawn()) - from, height };
    };
    const before = await look();
    await press('v');
    await new Promise((done) => setTimeout(done, 200));
    const after = await look();
    assert.ok(before.drawn > 3 && after.drawn === 0 && after.height < before.height, JSON.stringify({ before, after }));
  },
]);
steps.push([
  'a large graph opens large enough to read, Fit shows all of it, and arrows go from node to node',
  async () => {
    await page.goto(new URL('/editor/?example=slipstream', page.url()).href);
    await page.waitForFunction('window.flow');
    await wait(600);
    const width = () => page.$eval('[data-node]', (it) => it.getBoundingClientRect().width);
    const opened = await width();
    await page.focus('[aria-label=Graph]');
    const chosen = () => page.evaluate(() => [...(window as any).flow.store.selected]);
    await press('ArrowRight');
    const [first] = await chosen();
    await press('ArrowRight');
    const [second] = await chosen();
    const said = await page.$eval('[aria-label=Graph]', (it) => it.getAttribute('aria-activedescendant'));
    assert.ok(first && second && first !== second, JSON.stringify([first, second]));
    assert.equal(said, `node-${second}`);
    await press('h');
    const whole = await width();
    assert.ok(opened > 150 && whole < opened * 0.7, JSON.stringify({ opened, whole }));
  },
]);
steps.push([
  'a key that is dragged stays in its row',
  async () => {
    await page.goto(new URL('/editor/?example=opal', page.url()).href);
    await page.waitForFunction('window.flow');
    await wait(600);
    const rows = () =>
      page.evaluate(() =>
        (window as any).flow.store.flow.nodes.flatMap((it: any) =>
          Object.keys(it.keys).map((key) => `${it.id} ${key}`),
        ),
      );
    const before = await rows();
    const [x, y] = await middleOf('[aria-label="Timeline"] [aria-label^="Key at 0:30"]');
    assert.ok(before.length > 1);
    await drag([x, y], [x + 60, y]);
    assert.deepEqual(await rows(), before);
    const at = await page.evaluate(() => {
      const it = document.querySelector('[aria-label="Timeline"] [data-chosen]')!.getBoundingClientRect();
      return [it.x + it.width / 2, it.y + it.height / 2];
    });
    assert.ok(Math.abs(at[0] - x - 60) < 2 && Math.abs(at[1] - y) < 1, JSON.stringify([x, y, at]));
  },
]);
steps.push([
  'a key that is dragged stops at the playhead and at other keys, but not with Alt',
  async () => {
    await page.evaluate(async () => {
      const { store } = (window as any).flow;
      const edits = await import('/src/flow/edits.ts' as string);
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      let it = { ...emptyFlow('Stops'), length: 60 };
      for (const [i, time] of [10, 40.123].entries()) {
        [it] = edits.add(it, 'blur', i * 300, 0);
        it = edits.setKey(it, i + 1, 'amount', { time, value: 1, ease: 'smooth' });
      }
      store.open(it);
      (window as any).flow.play(false);
      (window as any).flow.seek(20.456);
    });
    await wait(300);
    const time = async () => (await flow()).nodes[0].keys.amount[0].time;
    const xOf = (at: number) =>
      page.evaluate((at) => {
        const it = document.querySelector('[aria-label="Timeline"] [class*=area]')!.getBoundingClientRect();
        return it.left + (at / 60) * it.width;
      }, at);
    const [, y] = await middleOf('[aria-label="Timeline"] [aria-label^="Key at"]');
    await drag([await xOf(10), y], [(await xOf(20.456)) + 4, y]);
    assert.equal(await time(), 20.456);
    await drag([await xOf(20.456), y], [(await xOf(40.123)) - 4, y]);
    assert.equal(await time(), 40.123);
    await drag([await xOf(40.123), y], [(await xOf(20.456)) + 12, y]);
    const past = await time();
    assert.ok(past > 20.6, `${past}`);
    await page.keyboard.down('Alt');
    await drag([await xOf(past), y], [(await xOf(20.456)) + 4, y]);
    await page.keyboard.up('Alt');
    const free = await time();
    assert.ok(free !== 20.456 && Math.abs(free - 20.456) < 0.4, `${free}`);
    await page.goto(new URL('/editor/?example=opal', page.url()).href);
    await page.waitForFunction('window.flow');
    await wait(600);
  },
]);
steps.push([
  'Ctrl and the wheel zooms the timeline where the pointer is, and not the page',
  async () => {
    const look = (x: number) =>
      page.evaluate((x) => {
        const it = document.querySelector('[aria-label="Timeline"] [class*=area]')!.getBoundingClientRect();
        return {
          wide: it.width,
          part: (x - it.left) / it.width,
          page: devicePixelRatio,
          isStopped: (window as any).isStopped,
        };
      }, x);
    await page.evaluate(() =>
      addEventListener('wheel', (e) => {
        (window as any).isStopped = e.defaultPrevented;
      }),
    );
    const [x, y] = await middleOf('[aria-label="Timeline"] [class*=ruler]');
    const turn = async (by: number, times: number) => {
      await page.keyboard.down('Control');
      for (let i = 0; i < times; i++) await page.mouse.wheel({ deltaY: by });
      await page.keyboard.up('Control');
      await wait(150);
    };
    await page.mouse.move(x + 200, y);
    const before = await look(x + 200);
    await turn(-120, 4);
    const near = await look(x + 200);
    assert.ok(
      near.isStopped &&
        near.page === before.page &&
        near.wide > before.wide * 2 &&
        Math.abs(near.part - before.part) < 0.002,
      JSON.stringify([before, near]),
    );
    // On the bar and the names too, where the page would zoom otherwise.
    await page.evaluate(() => {
      (window as any).isStopped = false;
    });
    await page.mouse.move(...(await middleOf('[aria-label="Timeline"] [class*=names]')));
    await turn(120, 8);
    const far = await look(x + 200);
    assert.ok(far.isStopped && Math.abs(far.wide - before.wide) < 2, JSON.stringify([before, far]));
  },
]);
steps.push([
  'the timeline zooms with its buttons, goes along with the playhead, and keeps its ruler',
  async () => {
    await page.evaluate(async () => {
      const { store } = (window as any).flow;
      const edits = await import('/src/flow/edits.ts' as string);
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      let it = { ...emptyFlow('Long'), length: 60 };
      for (let i = 1; i <= 30; i++) {
        [it] = edits.add(it, 'slider', 0, i * 200);
        it = edits.change(it, i, { clip: [0, 30] });
      }
      store.open(it);
    });
    const go = (time: number, isPlaying: boolean) =>
      page.evaluate(
        (time, isPlaying) => {
          const it = (window as any).flow;
          it.play(isPlaying);
          it.seek(time);
        },
        time,
        isPlaying,
      );
    const look = () =>
      page.evaluate(() => {
        const box = document.querySelector<HTMLElement>('[aria-label="Timeline"] [class*=body]')!;
        const all = box.getBoundingClientRect();
        const at = (name: string) => box.querySelector(`[class*=${name}]`)!.getBoundingClientRect();
        return {
          left: at('names').right,
          right: all.left + box.clientWidth,
          top: at('ruler').top - all.top,
          names: at('names').left - all.left,
          head: at('head').left,
          wide: at('area').width,
          x: box.scrollLeft,
          y: box.scrollTop,
        };
      });
    await go(30, false);
    await wait(300);
    const whole = await look();
    const apart = await page.evaluate(() => {
      const at = (name: string) =>
        [...document.querySelectorAll(`[aria-label="Timeline"] [class*=${name}]`)].at(-1)!.getBoundingClientRect()
          .bottom;
      return at('lane') - at('names');
    });
    assert.ok(Math.abs(apart) < 1, `the last row is ${apart} pixels from its name`);
    for (let i = 0; i < 5; i++) await button('Zoom in');
    const near = await look();
    assert.ok(near.wide > whole.wide * 7 && Math.abs(near.head - whole.head) < 2, JSON.stringify([whole, near]));
    // Plain scrolling is up and down through the rows.
    await page.mouse.move(
      near.left + 200,
      near.right && (await middleOf('[aria-label="Timeline"] [class*=ruler]'))[1] + 60,
    );
    await page.mouse.wheel({ deltaY: 300 });
    await wait(300);
    const down = await look();
    assert.ok(
      down.y > 100 &&
        down.x === near.x &&
        Math.abs(down.top - near.top) < 1 &&
        Math.abs(down.names) < 1 &&
        down.wide === near.wide,
      JSON.stringify([near, down]),
    );
    // It turns the page at the edge.
    await go(30 + ((near.right - near.head) / near.wide) * 60 - 0.15, true);
    await wait(700);
    const turned = await look();
    assert.ok(
      turned.x > near.x + 300 && turned.head >= turned.left && turned.head < turned.left + 300,
      JSON.stringify([near, turned]),
    );
    // Someone who scrolls away stays there, until Play.
    await page.evaluate(() => {
      document.querySelector('[aria-label="Timeline"] [class*=body]')!.scrollLeft = 0;
    });
    await wait(400);
    assert.equal((await look()).x, 0);
    await page.evaluate(() => {
      const it = (window as any).flow;
      it.play(false);
    });
    await wait(100);
    await page.evaluate(() => {
      const it = (window as any).flow;
      it.play(true);
    });
    await wait(300);
    const again = await look();
    assert.ok(again.x > 300 && again.head >= again.left && again.head <= again.right, JSON.stringify(again));
    await button('Fit the timeline');
    await wait(100);
    const fits = await look();
    assert.ok(Math.abs(fits.wide - whole.wide) < 2, JSON.stringify([whole, fits]));
  },
]);
steps.push([
  'all previews go off and on from the top bar, and the project stays as it is',
  async () => {
    await page.evaluate(async () => {
      const { store } = (window as any).flow;
      const edits = await import('/src/flow/edits.ts' as string);
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      let it = emptyFlow();
      for (const [i, kind] of ['gradient', 'blur', 'slider'].entries()) [it] = edits.add(it, kind, i * 300, 0);
      store.open(edits.connect(it, { node: 1, output: 0 }, 2, 0));
      store.select([2]);
    });
    await wait(700);
    const look = () =>
      page.evaluate(() => {
        const { store, previews } = (window as any).flow;
        const high = (id: number) => (document.querySelector(`[data-node="${id}"]`) as HTMLElement).offsetHeight;
        const wire = document.querySelector('[data-into="2.0"]')!.getAttribute('d')!;
        return {
          previews: previews.size,
          blur: high(2),
          slider: high(3),
          wire,
          isSaved: store.isSaved,
          hidden: store.flow.nodes.filter((it: any) => it.hidesPreview).length,
        };
      });
    const before = await look();
    await button('Previews');
    await wait(200);
    const off = await look();
    assert.ok(before.previews >= 3 && off.previews === 0, JSON.stringify({ before, off }));
    assert.ok(
      off.blur < before.blur && off.slider === before.slider && off.wire !== before.wire,
      JSON.stringify({ before, off }),
    );
    assert.deepEqual([off.isSaved, off.hidden], [before.isSaved, 0]);
    await press('Shift', 'V');
    await wait(200);
    assert.deepEqual(await look(), before);
  },
]);
steps.push([
  'Repeat comes with something in it, and R repeats what is selected',
  async () => {
    await page.evaluate(async () => {
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      (window as any).flow.store.open(emptyFlow('Repeats'));
    });
    await wait(200);
    await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('nav[aria-label="Library"] button')]
        .find((it) => it.textContent === 'Repeat')!
        .click(),
    );
    await wait(700);
    const seen = await page.evaluate(() => {
      const { store } = (window as any).flow;
      const it = store.flow.nodes.find((n: any) => n.kind === 'repeat');
      return {
        title: document.querySelector(`[data-node="${it.id}"]`)!.textContent,
        panel: document.querySelector('aside')!.textContent,
        inside: store.flow.nodes.length,
      };
    });
    const made = await inEngine(() => {
      const { engine, flow } = (self as any).flow;
      const it = flow.nodes.find((n: any) => n.kind === 'repeat');
      return engine.summary(engine.outputOf({ node: it.shows.outputs[0].node, output: 0 }, it.id).node);
    });
    assert.deepEqual([made.type, made.count, seen.inside], ['shape', 6, 3]);
    assert.ok(
      seen.title!.includes('6 times') && seen.panel!.includes('Later, each') && !seen.panel!.includes('Side by side'),
      JSON.stringify(seen),
    );
    // A node becomes a Repeat, a Repeat a group, and that a Repeat again.
    await page.evaluate(async () => {
      const { store } = (window as any).flow;
      const edits = await import('/src/flow/edits.ts' as string);
      let id = 0;
      store.edit((it: any) => {
        const [next, made] = edits.add(it, 'noise', 500, 0);
        id = made;
        return next;
      });
      store.select([id]);
    });
    await wait(100);
    const kinds: string[] = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('r');
      await wait(250);
      kinds.push(
        await page.evaluate(() => {
          const { store } = (window as any).flow;
          return store.node([...store.selected][0]).kind;
        }),
      );
    }
    assert.deepEqual(kinds, ['repeat', 'group', 'repeat']);
    const button = await page.evaluateHandle(() =>
      [...document.querySelectorAll('aside button')].find((it) => it.textContent === 'Add a Which copy node'),
    );
    await (button as any).click();
    await wait(250);
    assert.deepEqual(
      await page.evaluate(() => {
        const { store } = (window as any).flow;
        return [
          store.node(store.within).kind,
          store.flow.nodes
            .filter((n: any) => n.within === store.within)
            .map((n: any) => n.kind)
            .sort(),
        ];
      }),
      ['repeat', ['noise', 'whichCopy']],
    );
    await page.evaluate(() => (window as any).flow.store.enter(undefined));
    await wait(150);
  },
]);
steps.push([
  'Scenes are chosen on the panel and with number keys, without a change of the project',
  async () => {
    await page.evaluate(async () => {
      const { store } = (window as any).flow;
      const edits = await import('/src/flow/edits.ts' as string);
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      let flow = emptyFlow('Set');
      for (const kind of ['noise', 'cells', 'scenes', 'screen']) [flow] = edits.add(flow, kind, 0, 0);
      flow = edits.set(
        edits.connect(
          edits.connect(edits.connect(flow, { node: 1, output: 0 }, 3, 0), { node: 2, output: 0 }, 3, 1),
          { node: 3, output: 0 },
          4,
          0,
        ),
        3,
        'seconds',
        0.2,
      );
      store.open(flow);
    });
    await wait(500);
    const now = () => inEngine(() => (self as any).flow.engine.recall(3, 1) as number);
    const button = await page.evaluateHandle(() =>
      [...document.querySelectorAll('aside button')].find((it) => it.textContent === '2  Cells'),
    );
    await (button as any).click();
    await wait(400);
    assert.equal(await now(), 1);
    assert.equal(
      await page.evaluate(() => document.querySelector('aside button[aria-pressed="true"]')?.textContent),
      '2  Cells',
    );
    await page.keyboard.press('1');
    await wait(400);
    assert.equal(await now(), 0);
    assert.equal(await page.evaluate(() => (window as any).flow.store.isSaved), true);
  },
]);
steps.push([
  'people are looked for on this computer, and nothing gets out',
  async () => {
    await page.evaluate(async () => {
      const { store } = (window as any).flow;
      const edits = await import('/src/flow/edits.ts' as string);
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      let flow = emptyFlow('Look');
      for (const kind of ['noise', 'people', 'hands', 'screen']) [flow] = edits.add(flow, kind, 0, 0);
      flow = edits.connect(
        edits.connect(edits.connect(flow, { node: 1, output: 0 }, 2, 0), { node: 1, output: 0 }, 3, 0),
        { node: 2, output: 0 },
        4,
        0,
      );
      store.open(flow);
    });
    const isLooking = () =>
      inEngine(() => [2, 3].every((id) => (self as any).flow.engine.sources.keeper.find(id)?.looker?.done > 2));
    for (let i = 0; i < 200 && !(await isLooking()); i++) await wait(100);
    assert.ok(await isLooking());
    assert.deepEqual(await wrong(), []);
    // The workers that the engine's worker started, which only the browser's own protocol gets to.
    const { client } = await engineOf(page);
    const inside: string[] = [];
    client.on('Target.attachedToTarget', (it) => inside.push(it.sessionId));
    client.on('Target.detachedFromTarget', (it) => inside.splice(inside.indexOf(it.sessionId), 1));
    for (const autoAttach of [false, true])
      await client.send('Target.setAutoAttach', { autoAttach, waitForDebuggerOnStart: false, flatten: true });
    await wait(200);
    assert.equal(inside.length, 2);
    for (const it of inside) {
      const { result } = await client
        .connection()!
        .session(it)!
        .send('Runtime.evaluate', {
          expression:
            `fetch('https://odml.pa.googleapis.com/v1/log', { method: 'POST' })` +
            `.then(() => 'It got out.', (error) => error.message)`,
          awaitPromise: true,
        });
      assert.equal(result.value, 'Nothing leaves this computer.');
    }
    await page.evaluate(async () => {
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      (window as any).flow.store.open(emptyFlow('Empty'));
    });
    await wait(300);
    assert.equal(inside.length, 0);
  },
]);
steps.push([
  'settings in groups: find one, put one back, and a group that stays closed',
  async () => {
    const before = await flow();
    const id = await page.evaluate(async () => {
      const edits = await import('/src/flow/edits.ts' as any);
      const { store } = (window as any).flow;
      let id = 0;
      store.edit((it: any) => {
        const [next, added] = edits.add(it, 'render', 0, 0, store.within);
        id = added;
        return next;
      });
      store.select([id]);
      return id;
    });
    const at = async (key: string) => (await flow()).nodes.find((it: any) => it.id === id).settings[key];
    const said = () => page.$eval('aside', (it) => (it as HTMLElement).innerText);
    const first = await at('distance');
    const [x, y] = await fieldOf('Camera distance');
    await drag([x, y], [x + 40, y]);
    assert.equal(await at('distance'), first + 2);
    assert.match(await said(), /1 changed/);
    await button(`Camera distance: back to ${first}`);
    assert.equal(await at('distance'), first);
    assert.doesNotMatch(await said(), /changed/);
    await page.click('aside input[aria-label="Find a setting"]');
    await page.keyboard.type('shadow');
    await wait(80);
    assert.match(await said(), /Light in shadows[^]*Shadows/);
    assert.doesNotMatch(await said(), /Lens/);
    await page.keyboard.press('Escape');
    await page.$eval('aside input[aria-label="Find a setting"]', (it) => (it as HTMLInputElement).select());
    await page.keyboard.press('Backspace');
    await wait(80);
    const toggle = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('aside h3 button')]
          .find((it) => it.textContent!.startsWith('Camera'))!
          .click(),
      );
    await toggle();
    await wait(80);
    assert.doesNotMatch(await said(), /Lens/);
    await page.evaluate(() => (window as any).flow.store.select([]));
    await wait(80);
    await page.evaluate((id) => (window as any).flow.store.select([id]), id);
    await wait(80);
    assert.doesNotMatch(await said(), /Lens/);
    await toggle();
    await wait(80);
    assert.match(await said(), /Lens/);
    await page.evaluate(() => (window as any).flow.store.undo());
    while ((await count()) > before.nodes.length) await page.evaluate(() => (window as any).flow.store.undo());
  },
]);
steps.push([
  'a number changes as it is dragged, and one undo takes the drag back',
  async () => {
    await page.evaluate(() => {
      (document.activeElement as HTMLElement).blur();
      (window as any).flow.store.select([]);
    });
    await wait(200);
    const { length } = await flow();
    const id = await page.evaluate(() =>
      [...document.querySelectorAll('aside label')]
        .find((it) => it.textContent === 'Length, in seconds')!
        .getAttribute('for'),
    );
    await page.$eval(`[id="${id}"]`, (it) => it.scrollIntoView({ block: 'center' }));
    const [x, y] = await middleOf(`[id="${id}"]`);
    await drag([x, y], [x + 40, y]);
    assert.equal((await flow()).length, length + 10);
    await page.evaluate(() => (window as any).flow.store.undo());
    assert.equal((await flow()).length, length);
  },
]);
steps.push([
  'a project gets its own size',
  async () => {
    await page.evaluate(() => (window as any).flow.store.select([]));
    await wait(200);
    const choose = await page.evaluateHandle(() =>
      [...document.querySelectorAll('aside select')].find((it) => it.textContent!.includes('Full HD')),
    );
    await (choose as any).select('-1');
    await wait(150);
    for (const [label, value] of [
      ['Width', '1000'],
      ['Height', '401'],
    ]) {
      const id = await page.evaluate(
        (name) =>
          [...document.querySelectorAll('aside label')].find((it) => it.textContent === name)!.getAttribute('for'),
        label,
      );
      await page.click(`[id="${id}"]`, { count: 3 });
      await page.keyboard.type(value);
      await page.keyboard.press('Tab');
      await wait(150);
    }
    const { width, height } = await flow();
    const seen = await page.evaluate(() => {
      const it = document.querySelector('canvas[aria-label="Output"]')!.getBoundingClientRect();
      return it.width / it.height;
    });
    assert.deepEqual([width, height], [1000, 401]);
    assert.ok(Math.abs(seen - 1000 / 401) < 0.05, String(seen));
    await (choose as any).select('0');
    await wait(150);
    assert.deepEqual([(await flow()).width, (await flow()).height], [1280, 720]);
  },
]);
steps.push([
  'words follow a signal, and an SVG file keeps its colors',
  async () => {
    const counts = await inEngine(async () => {
      const session = (self as any).flow;
      const { shapes } = session.engine.sources;
      const edits = await import('/src/flow/edits.ts' as string);
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      const { readShape } = await import('/src/flow/shape.ts' as string);
      let it = emptyFlow();
      for (const [i, kind] of ['slider', 'words'].entries()) [it] = edits.add(it, kind, i * 300, 0);
      it = edits.set(edits.connect(it, { node: 1, output: 0 }, 2, 0), 2, 'text', '{1}');
      const look = async (value: number) => {
        session.isPaused = true;
        session.open(edits.set(it, 1, 'value', value));
        let last: any;
        const real = shapes.draw;
        shapes.draw = (node: number, numbers: Float32Array, isSmall: boolean) => {
          last = readShape(numbers);
          return real.call(shapes, node, numbers, isSmall);
        };
        // The font has to come first.
        for (let i = 0; i < 30; i++) {
          session.engine.run([2], i / 60, 1 / 60);
          session.engine.smallView(2);
          session.engine.gpu.submit();
          await new Promise((done) => setTimeout(done, 30));
        }
        shapes.draw = real;
        return last.source[5] as number;
      };
      const counts = [await look(1), await look(8)];
      session.isPaused = false;
      return counts;
    });
    const seen = await page.evaluate(async () => {
      const { svgAsDrawing } = await import('/src/engine/drawings.ts' as string);
      const drawing = svgAsDrawing(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
        <style>.a{fill:#f00}</style>
        <defs><path id="p" d="M0 0h1v1z"/></defs>
      <g opacity=".5"><rect class="a" width="4" height="2" transform="translate(1 2) scale(2)"/></g>
        <use xlink:href="#p" x="5" style="fill:none;stroke:currentColor;stroke-width:2"/>
        <circle r="3" display="none"/>
        <script>window.wasRun = 1</script></svg>`);
      return { rows: drawing.split('\n'), wasRun: !!(window as any).wasRun };
    });
    assert.deepEqual(
      seen,
      {
        rows: ['fitted', '2 0 0 2 1 2|1 0 0 0.5 0||M0 0h4v2h-4z', '1 0 0 1 5 0||1 1 1 1 2 0 0|M0 0h1v1z'],
        wasRun: false,
      },
      JSON.stringify(seen),
    );
    assert.deepEqual(counts, [1, 3]);
  },
]);
steps.push([
  'a chart of a table, drawn from left to right',
  async () => {
    await page.evaluate(async () => {
      const { store } = (window as any).flow;
      const edits = await import('/src/flow/edits.ts' as string);
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      let it = emptyFlow();
      for (const [i, kind] of ['table', 'chart', 'sample', 'screen'].entries()) [it] = edits.add(it, kind, i * 300, 0);
      it = edits.set(edits.set(it, 1, 'rows', 'name,value\nA,10\nB,10'), 2, 'words', 0);
      it = edits.connect(
        edits.connect(edits.connect(it, { node: 1, output: 0 }, 2, 0), { node: 2, output: 0 }, 3, 0),
        { node: 2, output: 0 },
        4,
        0,
      );
      // In the middle of the second bar.
      it = edits.set(it, 3, 'x', 0.5);
      store.open(it);
    });
    await wait(500);
    const whole = (await summary(3)).last;
    await page.evaluate(async () => {
      const edits = await import('/src/flow/edits.ts' as string);
      (window as any).flow.store.edit((flow: any) => edits.set(flow, 2, 'share', 0.5));
    });
    await wait(500);
    const half = (await summary(3)).last;
    assert.deepEqual(await wrong(), []);
    assert.ok(whole[2] > 0.5 && half[2] < 0.05, JSON.stringify({ whole, half }));
  },
]);
steps.push([
  'a node dropped on a wire goes into it',
  async () => {
    await page.evaluate(async () => {
      const { store } = (window as any).flow;
      const edits = await import('/src/flow/edits.ts' as string);
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      let it = emptyFlow();
      for (const [kind, x, y] of [
        ['noise', 0, 0],
        ['screen', 700, 0],
        ['blur', 300, 400],
      ] as const)
        [it] = edits.add(it, kind, x, y);
      store.open(edits.connect(it, { node: 1, output: 0 }, 2, 0));
    });
    await wait(200);
    const [a, b] = [await port(1, 'output', 0), await port(2, 'input', 0)];
    const middle: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const wiresNow = async () => (await flow()).nodes.map((it: any) => it.inputs);
    await drag(await middleOf('[data-node="3"] header'), middle);
    assert.deepEqual(await wiresNow(), [{}, { 0: { node: 3, output: 0 } }, { 0: { node: 1, output: 0 } }]);
    await press('Control', 'z');
    assert.deepEqual((await wiresNow())[1], { 0: { node: 1, output: 0 } });
    await page.evaluate(([x, y]) => {
      const data = new DataTransfer();
      data.setData('text/x-flow-node', 'color');
      document
        .elementFromPoint(x, y)!
        .dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, clientX: x, clientY: y }));
    }, middle);
    await wait(100);
    const all = (await flow()).nodes;
    const color = all.find((it: any) => it.kind === 'color');
    assert.deepEqual(all[1].inputs, { 0: { node: color.id, output: 0 } });
    assert.deepEqual(color.inputs, { 0: { node: 1, output: 0 } });
  },
]);
steps.push([
  'every example opens from its picture, and runs without a problem',
  async () => {
    const titles = (await page.evaluate(async () => (await fetch('/examples/list.json')).json())) as {
      name: string;
      picture?: string;
      file: string;
    }[];
    await page.evaluate(() => ((window as any).flow.store.isSaved = true));
    await button('Examples');
    await wait(300);
    const shown = await page.evaluate(
      async () => (await import('/src/ui/files.ts' as string)).SECTIONS.flatMap((it: any) => it.examples).length,
    );
    assert.equal((await page.$$('dialog[open] [data-slot="media-tile"]')).length, shown);
    const broken = await page.$$eval(
      'dialog[open] img',
      (all) => all.filter((it) => it.complete && !it.naturalWidth).length,
    );
    assert.equal(broken, 0);
    await page.keyboard.press('Escape');
    for (const it of titles) {
      await page.evaluate(async (file) => {
        const { openExample } = await import('/src/ui/files.ts' as string);
        (window as any).flow.store.open(await openExample(file));
      }, it.file);
      await wait(500);
      assert.deepEqual(await wrong(), [], it.name);
    }
  },
]);

steps.push([
  'another project starts with nothing of the one before, though its nodes have the same ids',
  async () => {
    const [kept, swapped] = await inEngine(async () => {
      const session = (self as any).flow;
      const { engine } = session;
      const { emptyFlow, newNode } = await import('/src/flow/types.ts' as string);
      const edits = await import('/src/flow/edits.ts' as string);
      // A Shader's color goes around in a loop that never fades.
      const loop = (color: string) => {
        let it = {
          ...emptyFlow('Loop'),
          width: 320,
          height: 180,
          nodes: [
            newNode('shader', 1, 0, 0),
            newNode('feedback', 2, 0, 200),
            newNode('blend', 3, 300, 0),
            newNode('screen', 4, 600, 0),
          ],
        };
        it = edits.set(it, 1, 'code', `fn color(uv: vec2f) -> vec4f { return vec4f(${color}, 1.0); }`);
        it = edits.set(edits.set(it, 2, 'keep', 1), 3, 'mode', 1);
        for (const [from, to, input] of [
          [2, 3, 0],
          [1, 3, 1],
          [3, 2, 0],
          [3, 4, 0],
        ])
          it = edits.connect(it, { node: from, output: 0 }, to, input);
        return it;
      };
      const wait = () => new Promise((done) => setTimeout(done, 700));
      const red = async () => {
        const whole = new OffscreenCanvas(8, 8);
        const flat = new OffscreenCanvas(8, 8).getContext('2d')!;
        engine.gpu.show(engine.imageInto(4), engine.gpu.openCanvas(whole));
        engine.gpu.submit();
        flat.drawImage(whole, 0, 0);
        return flat.getImageData(4, 4, 1, 1).data[0];
      };
      session.open(loop('1.0, 0.0, 0.0'));
      await wait();
      // A change of the same project keeps what goes around.
      session.flow = loop('0.0, 0.0, 0.1');
      engine.setFlow(session.flow);
      await wait();
      const kept = await red();
      session.open(loop('0.0, 0.1, 0.0'));
      await wait();
      return [kept, await red()];
    });
    assert.ok(kept > 200, `${kept}`);
    assert.equal(swapped, 0);
  },
]);

steps.push([
  'the volume and the mute button, which are still so after a reload',
  async () => {
    const open = async () => {
      await page.goto(new URL('/editor/?example=night-city', page.url()).href);
      await page.waitForFunction('window.flow');
      await page.mouse.click(700, 100);
      await wait(900);
    };
    // What goes to the ears, and what the project makes.
    const heard = () =>
      page.evaluate(async () => {
        const { sound } = (window as any).flow.engine;
        const all = [sound.loudness, sound.speakers.values().next().value].map((from: AudioNode) => {
          const it = new AnalyserNode(sound.context, { fftSize: 8192 });
          from.connect(it);
          return it;
        });
        let most = [0, 0];
        for (let i = 0; i < 8; i++) {
          await new Promise((done) => setTimeout(done, 150));
          most = all.map((it, k) => {
            const part = new Float32Array(8192);
            it.getFloatTimeDomainData(part);
            return Math.max(most[k], ...part.map(Math.abs));
          });
        }
        return most;
      });
    const slider = () => page.$eval('input[aria-label=Volume]', (it) => Number((it as HTMLInputElement).value));
    await open();
    assert.equal(await slider(), 1);
    let [ears, made] = await heard();
    assert.ok(made > 0.05 && Math.abs(ears / made - 1) < 0.05, `${ears} of ${made}`);
    await page.focus('input[aria-label=Volume]');
    for (let i = 0; i < 50; i++) await page.keyboard.press('ArrowLeft');
    await wait(200);
    assert.equal(await slider(), 0.5);
    [ears, made] = await heard();
    assert.ok(Math.abs(ears / made - 0.25) < 0.03, `${ears} of ${made}`);
    await button('Mute');
    await wait(200);
    [ears, made] = await heard();
    assert.ok(ears < 1e-3 && made > 0.05, `${ears} of ${made}`);
    await open();
    assert.equal(await slider(), 0);
    await button('Unmute');
    assert.equal(await slider(), 0.5);
    await page.focus('input[aria-label=Volume]');
    await page.keyboard.press('Home');
    assert.ok(await page.$('[aria-label=Unmute]'));
    await page.evaluate(() => localStorage.removeItem('ygg-flow.volume'));
  },
]);

steps.push([
  'the output in its own window, and a tapped tempo',
  async () => {
    await page.goto(new URL('/editor/?example=kaleidoscope', page.url()).href);
    await page.waitForFunction('window.flow');
    await wait(500);
    const opened = new Promise<any>((done) => page.once('popup', done));
    await press('w');
    const other = await opened;
    await wait(700);
    const lit = await other.evaluate(async () => {
      const canvas = document.querySelector('canvas')!;
      const small = new OffscreenCanvas(64, 36);
      const context = small.getContext('2d')!;
      // A WebGPU canvas can only be read in the frame that drew it.
      let most = 0;
      for (let i = 0; i < 20; i++) {
        await new Promise((done) => (opener as Window).requestAnimationFrame(done));
        context.drawImage(canvas, 0, 0, 64, 36);
        most = Math.max(most, ...context.getImageData(0, 0, 64, 36).data.filter((_, k) => k % 4 !== 3));
      }
      return { most, width: canvas.width };
    });
    assert.ok(lit.width === 1280 && lit.most > 60, JSON.stringify(lit));
    await other.close();
    await wait(500);
    // The one beside the graph, and the backdrop.
    assert.equal(await inEngine(() => (self as any).flow.screens.size as number), 2);
    const time = await nodeOf('time');
    await page.mouse.click(...(await middleOf(`[data-node="${time.id}"] header`)));
    await wait(100);
    const [x, y] = await page.evaluate(() => {
      const it = [...document.querySelectorAll('aside button')]
        .find((b) => b.textContent === 'Tap the tempo')!
        .getBoundingClientRect();
      return [it.x + 20, it.y + 10] as [number, number];
    });
    for (let i = 0; i < 5; i++) {
      await page.mouse.click(x, y);
      await wait(400);
    }
    const { tempo } = (await nodeOf('time')).settings;
    assert.ok(tempo > 125 && tempo < 152, `${tempo}`);
  },
]);

steps.push([
  'a camera or a microphone that comes too late is turned off',
  async () => {
    const seen = await page.evaluate(async () => {
      const { store } = (window as any).flow;
      const edits = await import('/src/flow/edits.ts' as string);
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      const states: string[] = [];
      for (const kind of ['camera', 'microphone']) {
        // The person takes a while to answer, and has deleted the node by then.
        let answer = () => {};
        let stream: MediaStream | undefined;
        const answered = new Promise<void>((done) => (answer = done));
        navigator.mediaDevices.getUserMedia = async (it) => {
          await answered;
          return (stream = await real(it));
        };
        store.open(edits.add(emptyFlow(), kind, 0, 0)[0]);
        await new Promise((done) => setTimeout(done, 300));
        store.open(emptyFlow());
        answer();
        await new Promise((done) => setTimeout(done, 900));
        states.push(`${kind} ${stream?.getTracks().map((it) => it.readyState)}`);
      }
      navigator.mediaDevices.getUserMedia = real;
      return states;
    });
    assert.deepEqual(seen, ['camera ended', 'microphone ended']);
  },
]);
steps.push([
  'keys stay with the Examples window while it is open',
  async () => {
    await page.evaluate(async () => {
      const { store } = (window as any).flow;
      const edits = await import('/src/flow/edits.ts' as string);
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      store.open(edits.add(emptyFlow(), 'noise', 0, 0)[0]);
      store.select([1]);
    });
    await button('Examples');
    await press('Delete');
    assert.equal(await count(), 1);
    await press('Escape');
    await wait(300);
    await press('Delete');
    assert.equal(await count(), 0);
  },
]);
steps.push([
  'a recording has the first frame of a clip, and a small SVG can’t be endless',
  async () => {
    const seen = await inEngine(async () => {
      const session = (self as any).flow;
      const { engine } = session;
      const edits = await import('/src/flow/edits.ts' as string);
      const { emptyFlow } = await import('/src/flow/types.ts' as string);
      const { record } = await import('/src/engine/record.ts' as string);
      const white = new OffscreenCanvas(16, 16);
      const context = white.getContext('2d')!;
      context.fillStyle = '#fff';
      context.fillRect(0, 0, 16, 16);
      const data = btoa(String.fromCharCode(...new Uint8Array(await (await white.convertToBlob()).arrayBuffer())));
      let it = {
        ...emptyFlow('Clip'),
        width: 320,
        height: 180,
        length: 0.5,
        files: { 'white.png': { type: 'image/png', data } },
      };
      for (const kind of ['picture', 'record']) [it] = edits.add(it, kind, 0, 0);
      it = edits.connect(edits.set(edits.set(it, 1, 'file', 'white.png'), 1, 'fit', 2), { node: 1, output: 0 }, 2, 0);
      it = edits.change(it, 1, { clip: [0.2, 0.5] });
      session.isPaused = true;
      session.open(it);
      const shown: boolean[] = [];
      const real = engine.gpu.show;
      engine.gpu.show = (texture: number, to: any) => {
        shown.push(texture > 0);
        return real.call(engine.gpu, texture, to);
      };
      await record(engine, it, it.nodes[1], () => {}, new AbortController().signal);
      engine.gpu.show = real;
      session.isPaused = false;
      const fps = shown.length / 0.5;
      return {
        early: shown[Math.round(0.2 * fps) - 1],
        first: shown[Math.round(0.2 * fps)],
        last: shown.at(-1),
      };
    });
    assert.deepEqual([seen.early, seen.first, seen.last], [false, true, true]);
    const spent = await page.evaluate(async () => {
      const { svgAsDrawing } = await import('/src/engine/drawings.ts' as string);
      const from = performance.now();
      // Each part uses the next one ten times.
      const parts = Array.from(
        { length: 12 },
        (_, i) => `<g id="g${i}">${`<use href="#g${i + 1}"/>`.repeat(10)}</g>`,
      ).join('');
      try {
        svgAsDrawing(`<svg xmlns="http://www.w3.org/2000/svg">${parts}</svg>`);
      } catch {
        /* There are no shapes in it. */
      }
      return performance.now() - from;
    });
    assert.ok(spent < 3000, `${spent} ms`);
  },
]);

steps.push([
  'WGSL has colors, undo of its own, and a mark where it is wrong',
  async () => {
    await page.evaluate(async () => {
      const path = '/src/flow/types.ts';
      const { emptyFlow, newNode } = await import(path);
      const { store } = (window as any).flow;
      store.open({ ...emptyFlow('Code'), nodes: [newNode('shader', 1, 0, 0)] });
      store.select([1]);
    });
    const code = async () => (await flow()).nodes[0].settings.code as string;
    const at = '[contenteditable][aria-label=WGSL]';
    await page.waitForSelector(at, { timeout: 8000 });
    const first = await code();
    const colors = await page.$$eval(`${at} span`, (all) => new Set(all.map((it) => getComputedStyle(it).color)).size);
    assert.ok(colors >= 5, `${colors} colors`);
    await page.click(at);
    await press('Control', 'End');
    await page.keyboard.type('\nfn mine() -> f32 {\nreturn nothing;', { delay: 5 });
    await press('Escape');
    assert.ok((await code()).endsWith('fn mine() -> f32 {\n  return nothing;\n}'), await code());
    // Halfway through, something else was wrong.
    await page.waitForFunction(() => document.querySelector('.cm-lintRange-error')?.textContent?.includes('return'), {
      timeout: 5000,
    });
    // Keys that do something to the graph are only letters in here.
    await press('Control', 'a');
    await press('Backspace');
    assert.deepEqual([await count(), await code()], [1, '']);
    for (let i = 0; i < 40 && (await code()) !== first; i++) await press('Control', 'z');
    assert.equal(await code(), first);
    // The project's undo shows here as well, and can be taken back.
    await page.evaluate(() => {
      const { store } = (window as any).flow;
      (document.activeElement as HTMLElement).blur();
      store.edit((it: any) => ({
        ...it,
        nodes: it.nodes.map((n: any) => ({ ...n, settings: { ...n.settings, code: 'other' } })),
      }));
    });
    await wait(60);
    assert.equal(await page.$eval(at, (it) => it.textContent), 'other');
    await press('Control', 'z');
    assert.ok((await page.$eval(at, (it) => it.textContent!)).startsWith('// Called for each pixel'));
    await press('Control', 'y');
    assert.equal(await code(), 'other');
    await press('Control', 'z');
  },
]);

steps.push([
  'on a phone, the menus are in a drawer and a node opens its settings in a sheet',
  async () => {
    const isOpen = () => page.evaluate(() => !!document.querySelector('[aria-label="Settings"]:popover-open'));
    await page.setViewport({ width: 390, height: 780 });
    await wait(200);
    assert.equal(await page.$('[role=menubar]'), null);
    await button('Menu');
    await button('New');
    // It asks first if the project before was never saved.
    await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('dialog[open] button')]
        .find((it) => it.textContent === 'Leave it')
        ?.click(),
    );
    await wait(200);
    assert.equal(await count(), 0);
    await button('Add');
    await page.keyboard.type('noise');
    await wait(100);
    await press('Enter');
    const { id } = await nodeOf('noise');
    assert.equal(await page.$(`[data-node="${id}"] canvas`), null);
    assert.equal(await isOpen(), false);
    await page.mouse.click(...(await middleOf(`[data-node="${id}"] header`)));
    await wait(300);
    assert.equal(await isOpen(), true);
    await button('Close the settings');
    assert.equal(await isOpen(), false);
    await page.setViewport({ width: 1600, height: 1000 });
    await wait(200);
    assert.ok(await page.$('[role=menubar]'));
  },
]);

let failed = 0;
/**
 * Where a part starts. The first one is a single long session, and the examples take as long as all the others
 * together.
 */
const STARTS = [
  'a new project is empty',
  'live sound, without gaps',
  'people are looked for on this computer, and nothing gets out',
  'every example opens from its picture, and runs without a problem',
  'another project starts with nothing of the one before, though its nodes have the same ids',
];
const places = [...STARTS.map((name) => steps.findIndex((it) => it[0] === name)), steps.length];
const part = Number(process.env.PART ?? 0);
if (places.includes(-1) || part >= places.length) throw new Error('There is no such part.');
for (const [name, step] of part ? steps.slice(places[part - 1], places[part]) : steps) {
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

/** Runs a project in a headless browser, frame by frame from the start, and makes one picture of several moments. */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { kindOf, outputType, type Flow } from '../src/flow/types.ts';
import { byId } from '../src/flow/edits.ts';
import { handlesOf } from '../src/flow/text.ts';

export interface Look {
  flow: Flow;
  times: number[];
  /** Handles of nodes, or `null` for the screen. */ nodes: string[] | null;
  /** How wide each picture is. */ size: number;
}
export interface Seen {
  png: Buffer;
  problems: string[];
  /**
   * Of each picture of the screen: how bright it is, how much it varies, how much of it is white, and how far it is
   * from the one before.
   */
  frames: { time: number; bright: number; varies: number; white: number; moved: number }[];
  /** The lowest and highest value of each channel while it ran. */
  signals: { handle: string; ranges: [number, number][] }[];
}
const FPS = 60;
const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The dev server if it runs, or one of our own for as long as this takes. */
async function server(): Promise<() => Promise<void>> {
  const at = process.env.FLOW_URL ?? 'http://localhost:5206';
  const isThere = await fetch(`${at}/editor/`).then(
    async (it) => it.ok && (await it.text()).includes('ygg-flow'),
    () => false,
  );
  if (isThere) return async () => {};
  if (process.env.FLOW_URL) throw new Error(`Nothing answers at ${at}.`);
  if (!existsSync(`${ROOT}public/engine.wasm`)) throw new Error('The engine isn’t built: npm run engine');
  const { createServer } = await import('vite');
  const it = await createServer({
    root: ROOT,
    configFile: `${ROOT}vite.config.ts`,
    logLevel: 'error',
    server: { port: 5299, strictPort: false, hmr: false },
  });
  await it.listen();
  const address = it.httpServer!.address();
  process.env.FLOW_URL = `http://localhost:${typeof address === 'object' && address ? address.port : 5299}`;
  return () => it.close();
}

export async function look({ flow, times, nodes, size }: Look): Promise<Seen> {
  const handles = handlesOf(flow);
  const all = byId(flow);
  const ids = new Map([...handles].map(([id, handle]) => [handle, id]));
  const screen = flow.nodes.find((it) => it.kind === 'screen');
  if (!nodes && !screen) throw new Error('There is no screen to look at. Name a node with --node.');
  const wanted = (nodes ?? []).map((handle) => {
    const id = ids.get(handle);
    if (id === undefined) throw new Error(`There is no node ${handle}.`);
    return id;
  });
  const typeOf = (id: number, output = 0) => outputType(all, { node: id, output });
  const cells = nodes
    ? wanted
        .filter((id) => ['image', 'shape', 'points', 'mesh'].includes(typeOf(id)))
        .map((id) => ({ id, type: typeOf(id) as string, handle: handles.get(id)! }))
    : [{ id: screen!.id, type: 'screen', handle: '' }];
  const signals = (nodes ? wanted : flow.nodes.map((it) => it.id)).flatMap((id) =>
    kindOf(all.get(id)!).outputs.flatMap((_, output) => (typeOf(id, output) === 'signal' ? [{ id, output }] : [])),
  );
  const close = await server();
  try {
    const { openApp } = await import('./browser.ts');
    const { browser, page, problems } = await openApp('/?example=swarm');
    try {
      const got = await page.evaluate(
        async ({ flow, times, cells, signals, size, FPS, end }) => {
          const session = (window as any).flow;
          const { engine, store } = session;
          const { gpu, sources } = engine;
          session.isPaused = true;
          store.open(flow);
          engine.problems.clear();
          const tab = flow.nodes.find((it) => it.kind === 'tabSound');
          if (tab) {
            // There is no other tab here, so the examples' own music stands in for one.
            const context = new AudioContext();
            const out = context.createMediaStreamDestination();
            const buffer = await context.decodeAudioData(
              await (await fetch('./examples/night-loop.ogg')).arrayBuffer(),
            );
            const music = new AudioBufferSourceNode(context, { buffer, loop: true });
            music.connect(out);
            music.start();
            navigator.mediaDevices.getDisplayMedia = async () => out.stream;
            await sources.chooseTab(tab.id);
          }
          const run = [
            ...new Set([
              ...cells.map((it) => it.id),
              ...signals.map((it) => it.id),
              ...flow.nodes.filter((it) => it.kind === 'screen').map((it) => it.id),
            ]),
          ];
          const found = new Map<number, string>();
          const listen = () => {
            for (const [id, text] of engine.problems) found.set(id, text);
          };
          gpu.device.pushErrorScope('validation');
          // As a recording does it: first all that has to load, also of nodes with a clip, and then from the start.
          engine.sound.captured = { left: [], right: [] };
          sources.isRecording = true;
          engine.setFlow({ ...flow, nodes: flow.nodes.map((it) => ({ ...it, clip: undefined })) });
          for (let i = 0; i < 4; i++) {
            engine.run(run, 0, 0);
            gpu.submit();
            await Promise.all([sources.loaded(), gpu.compiled()]);
            await gpu.device.queue.onSubmittedWorkDone();
          }
          listen();
          engine.setFlow(flow);
          engine.restart();

          const wide = size;
          const high = Math.round((size * flow.height) / flow.width);
          const isOne = cells.length === 1;
          const count = isOne ? times.length : cells.length;
          const columns = Math.min(count, wide > 600 ? 2 : count === 4 ? 2 : 3);
          const LABEL = 22;
          const sheet = new OffscreenCanvas(
            columns * (wide + 4) - 4,
            Math.max(1, Math.ceil(count / columns)) * (high + LABEL),
          );
          const paper = sheet.getContext('2d')!;
          paper.fillStyle = '#808080';
          paper.fillRect(0, 0, sheet.width, sheet.height);
          paper.font = '14px sans-serif';
          paper.imageSmoothingQuality = 'high';
          const whole = new OffscreenCanvas(flow.width, flow.height);
          const view = gpu.openCanvas(whole);
          const tiny = new OffscreenCanvas(64, 36).getContext('2d', { willReadFrequently: true })!;
          const frames: { time: number; bright: number; varies: number; white: number; moved: number }[] = [];
          const ranges = signals.map(() => [] as [number, number][]);
          let before: Uint8ClampedArray | null = null;
          let cell = 0;
          const last = Math.round(end * FPS);
          const stops = new Set(times.map((it) => Math.round(it * FPS)));
          for (let i = 0; i <= last; i++) {
            await sources.prepare(i / FPS);
            engine.run(run, i / FPS, 1 / FPS);
            gpu.submit();
            await gpu.settled();
            engine.sound.captured.left.length = engine.sound.captured.right.length = 0;
            if (i % 6 === 0 || stops.has(i))
              signals.forEach(({ id, output }, n) => {
                const it = engine.summary(id, output);
                if (it.type !== 'signal') return;
                it.last.forEach((value: number, c: number) => {
                  const range = (ranges[n][c] ??= [value, value]);
                  range[0] = Math.min(range[0], value);
                  range[1] = Math.max(range[1], value);
                });
              });
            if (i % 30 === 0) {
              await gpu.device.queue.onSubmittedWorkDone();
              listen();
            }
            if (!stops.has(i) || (!isOne && i !== last)) continue;
            for (const it of cells) {
              gpu.show(
                it.type === 'screen'
                  ? engine.imageInto(it.id)
                  : it.type === 'image'
                    ? engine.image(it.id, 0)
                    : it.type === 'shape'
                      ? engine.smallView(it.id)
                      : engine.smallView(it.id, 20, 20, 4),
                view,
              );
              gpu.submit();
              const x = (cell % columns) * (wide + 4);
              const y = Math.floor(cell / columns) * (high + LABEL);
              // What is see-through is on black.
              paper.fillStyle = '#000000';
              paper.fillRect(x, y + LABEL, wide, high);
              paper.drawImage(whole, x, y + LABEL, wide, high);
              paper.fillText(
                [it.handle, isOne ? `${(i / FPS).toFixed(2)} s` : ''].filter(Boolean).join(', '),
                x + 4,
                y + 16,
              );
              cell++;
              if (it.type !== 'screen') continue;
              tiny.drawImage(whole, 0, 0, 64, 36);
              const now = tiny.getImageData(0, 0, 64, 36).data;
              const light = Array.from(
                { length: 64 * 36 },
                (_, p) => (now[p * 4] * 0.21 + now[p * 4 + 1] * 0.72 + now[p * 4 + 2] * 0.07) / 255,
              );
              const bright = light.reduce((a, b) => a + b, 0) / light.length;
              frames.push({
                time: i / FPS,
                bright,
                varies: Math.sqrt(light.reduce((a, b) => a + (b - bright) ** 2, 0) / light.length),
                white: light.filter((v) => v > 0.98).length / light.length,
                moved: before ? now.reduce((sum, v, p) => sum + Math.abs(v - before![p]), 0) / now.length / 255 : 1,
              });
              before = now;
            }
          }
          const wrong = await gpu.device.popErrorScope();
          listen();
          const bytes = new Uint8Array(await (await sheet.convertToBlob({ type: 'image/png' })).arrayBuffer());
          let text = '';
          for (let i = 0; i < bytes.length; i += 30000) text += String.fromCharCode(...bytes.subarray(i, i + 30000));
          // A copy in a Repeat has a node of the project that it is a copy of.
          const owner = (id: number) =>
            flow.nodes.find((it) => it.id === id || engine.copiesOf(it.id).includes(id))?.id ?? id;
          return {
            png: btoa(text),
            frames,
            ranges,
            found: [...found].map(([id, it]) => [owner(id), it] as const),
            wrong: wrong?.message.slice(0, 600),
          };
        },
        { flow, times, cells, signals, size, FPS, end: Math.max(...times) },
      );
      const told = [...new Set(got.found.map(([id, it]) => `${handles.get(id) ?? id}: ${it}`))];
      return {
        png: Buffer.from(got.png, 'base64'),
        frames: got.frames,
        problems: [
          ...told,
          ...(got.wrong && !told.length ? [got.wrong] : []),
          ...new Set(
            problems.filter((it) => !told.length || !/WGSL|shader|pipeline/i.test(it)).map((it) => it.slice(0, 400)),
          ),
        ],
        signals: signals.map(({ id, output }, i) => ({
          handle: `${handles.get(id)}${output ? `.${kindOf(all.get(id)!).outputs[output].name.toLowerCase()}` : ''}`,
          ranges: got.ranges[i],
        })),
      };
    } finally {
      await browser.close();
    }
  } finally {
    await close();
  }
}

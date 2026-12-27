/** How long frames take on this computer, without waiting for the screen. The dev server has to run. */
import * as edits from '../src/flow/edits.ts';
import { emptyFlow, type Flow } from '../src/flow/types.ts';
import { openApp } from '../scripts/browser.ts';

/** Words to only run the lines that have them, as in `npm run bench -- blur editor`. */
const only = process.argv.slice(2);
const isAsked = (name: string) => !only.length || only.some((it) => name.toLowerCase().includes(it));
const { browser, page } = await openApp('/?example=swarm');
/** A chain of nodes, each one after the one before it. */
const chain = (length: number, first: string, next: string, settings: Record<string, number> = {}): Flow => {
  let flow = { ...emptyFlow(), length: 60 };
  let last = 0;
  for (let i = 0; i < length; i++) {
    const [made, id] = edits.add(flow, i ? next : first, (i % 20) * 280, Math.floor(i / 20) * 260);
    flow = i ? edits.connect(made, { node: last, output: 0 }, id, 0) : made;
    for (const [key, value] of Object.entries(settings)) flow = edits.set(flow, id, key, value);
    last = id;
  }
  const [made, id] = edits.add(flow, 'screen', 0, 0);
  return first === 'wave' ? flow : edits.connect(made, { node: last, output: 0 }, id, 0);
};
const swarm = (count: number): Flow => {
  let flow = { ...emptyFlow(), length: 60 };
  const add = (kind: string) => {
    const [next, id] = edits.add(flow, kind, 0, 0);
    flow = next;
    return id;
  };
  const a = add('scatter');
  const b = add('push');
  const c = add('render');
  const d = add('screen');
  flow = edits.set(flow, a, 'count', count);
  flow = edits.connect(
    edits.connect(edits.connect(flow, { node: a, output: 0 }, b, 0), { node: b, output: 0 }, c, 2),
    { node: c, output: 0 },
    d,
    0,
  );
  return flow;
};
const list: [string, Flow | string, number[]?][] = [
  ['Night city', 'night-city'],
  ['Night city at 1080p', 'night-city', [1920, 1080]],
  ['Swarm', 'swarm'],
  ['Kaleidoscope', 'kaleidoscope'],
  ['Kaleidoscope at 4K', 'kaleidoscope', [3840, 2160]],
  ['Ribbons', 'ribbons'],
  ['Butterfly', 'butterfly'],
  ['Constellation', 'constellation'],
  ['Coral', 'coral'],
  ['Ink', 'ink'],
  ['Fireworks', 'fireworks'],
  ['Planet', 'planet'],
  ['Beat machine', 'beat-machine'],
  ['Stained glass', 'stained-glass'],
  ['Earthquakes', 'earthquakes'],
  ['Animation', 'animation'],
  ['Living room', 'living-room'],
  ['Charts', 'charts'],
  ['Mountain badge', 'mountain-badge'],
  ['Shape shift', 'shape-shift'],
  ['50,000 pushed points', swarm(50_000)],
  ['200,000 pushed points', swarm(200_000)],
  ['20 blurs in a row', chain(21, 'noise', 'blur')],
  ['200 signal nodes', chain(200, 'wave', 'smooth')],
];
console.log('| Project | Engine, ms | Whole frame with the graphics card, ms | 99% under, ms |\n|---|---|---|---|');
for (const [name, project, size] of list) {
  if (!isAsked(name)) continue;
  const it = await page.evaluate(
    async (project, size) => {
      const session = (window as any).flow;
      const { engine, store } = session;
      const flow = typeof project === 'string' ? await (await fetch(`/examples/${project}.yggf`)).json() : project;
      if (size) [flow.width, flow.height] = size;
      session.isPaused = true;
      store.open(flow);
      const last = flow.nodes.filter((n: any) => ['screen', 'speaker'].includes(n.kind)).map((n: any) => n.id);
      if (!last.length) last.push(flow.nodes.at(-1).id);
      const frame = (i: number) => {
        const from = performance.now();
        engine.run(last, i / 60, 1 / 60);
        engine.gpu.submit();
        return performance.now() - from;
      };
      for (let i = 0; i < 20; i++) {
        frame(i);
        await engine.gpu.device.queue.onSubmittedWorkDone();
      }
      await engine.sources.loaded();
      await new Promise((d) => setTimeout(d, 400));
      let spent = 0;
      const whole: number[] = [];
      const until = performance.now() + 2200;
      for (let i = 20; performance.now() < until; i++) {
        const from = performance.now();
        spent += frame(i);
        await engine.gpu.device.queue.onSubmittedWorkDone();
        whole.push(performance.now() - from);
      }
      const sorted = [...whole].sort((a, b) => a - b);
      return {
        engine: spent / whole.length,
        whole: sorted[sorted.length >> 1],
        slow: sorted[Math.floor(sorted.length * 0.99)],
      };
    },
    project as any,
    size as any,
  );
  console.log(`| ${name} | ${it.engine.toFixed(1)} | ${it.whole.toFixed(1)} | ${it.slow.toFixed(1)} |`);
}
// What the editor itself takes: the page's frames with 200 signal nodes and all that can be seen of them.
if (isAsked('editor')) {
  const editor = await page.evaluate(
    async (flow) => {
      const session = (window as any).flow;
      session.store.open(flow);
      await new Promise((d) => setTimeout(d, 2500));
      session.isPaused = false;
      const times: number[] = [];
      let last = performance.now();
      await new Promise<void>((done) => {
        const step = (now: number) => {
          times.push(now - last);
          last = now;
          if (times.length < 180) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      });
      const sorted = times.slice(10).sort((a, b) => a - b);
      return {
        middle: sorted[sorted.length >> 1],
        slow: sorted[Math.floor(sorted.length * 0.99)],
        charts: document.querySelectorAll('[data-node] canvas, [data-node] svg').length,
        engine: session.stats.engine,
      };
    },
    chain(200, 'wave', 'smooth') as any,
  );
  console.log(
    `\n` +
      `The editor with 200 signal nodes and their charts: ${editor.middle.toFixed(1)} ms between frames, ` +
      `99% under ${editor.slow.toFixed(1)} ms, ${editor.engine.toFixed(1)} ms of it for running and ` +
      `drawing (${editor.charts} charts).`,
  );
}
await browser.close();

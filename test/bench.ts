/**
 * How long the frames of every example take on this computer, without waiting for the screen, and then how the editor
 * keeps up. The dev server has to run, and nothing else that uses the graphics card.
 */
import { readFileSync } from 'node:fs';
import * as edits from '../src/flow/edits.ts';
import { emptyFlow, type Flow } from '../src/flow/types.ts';
import { engineOf, openApp } from '../scripts/browser.ts';

/** Words to only run the lines that have them, as in `npm run bench -- blur editor`. */
const only = process.argv.slice(2);
const isAsked = (name: string) => !only.length || only.some((it) => name.toLowerCase().includes(it));
const { browser, page } = await openApp('/?example=swarm');
const worker = await engineOf(page);
const examples: { file: string; name: string }[] = JSON.parse(readFileSync('public/examples/list.json', 'utf8'));
const openExample = (file: string): Flow => JSON.parse(readFileSync(`public/examples/${file}`, 'utf8'));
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
const sized = (file: string, width: number, height: number) => ({ ...openExample(file), width, height });
const list: [string, Flow][] = [
  ...examples.map((it): [string, Flow] => [it.name, openExample(it.file)]),
  ['Night city, larger', sized('night-city.yggf', 1920, 1080)],
  ['Kaleidoscope, larger', sized('kaleidoscope.yggf', 3840, 2160)],
  ['50,000 pushed points', swarm(50_000)],
  ['200,000 pushed points', swarm(200_000)],
  ['20 blurs in a row', chain(21, 'noise', 'blur')],
  ['200 signal nodes', chain(200, 'wave', 'smooth')],
];
console.log('| Project | Size | Engine, ms | Whole frame, ms | 99% under, ms |\n|---|---|---|---|---|');
for (const [name, project] of list) {
  if (!isAsked(name)) continue;
  const it = await worker.evaluate(async (flow) => {
    const session = (self as any).flow;
    const { engine } = session;
    session.isPaused = true;
    session.open(flow);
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
    const until = performance.now() + 1000;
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
  }, project as any);
  const times = [it.engine, it.whole, it.slow].map((ms) => ms.toFixed(1));
  console.log(`| ${[name, `${project.width} × ${project.height}`, ...times].join(' | ')} |`);
}
/** The editor while it shows a project: how busy the page's thread is, and how even its frames are. */
const EDITOR: [string, Flow][] = [
  ['200 signal nodes', chain(200, 'wave', 'smooth')],
  ...['Charts', 'Living room', 'Slipstream'].map((name): [string, Flow] => [
    name,
    openExample(examples.find((it) => it.name === name)!.file),
  ]),
];
if (isAsked('editor')) {
  console.log('\n| In the editor | Page busy, ms a frame | Between frames, ms | 99% under, ms |\n|---|---|---|---|');
  await worker.evaluate(() => {
    (self as any).flow.isPaused = false;
  });
  for (const [name, flow] of EDITOR) {
    await page.evaluate((flow) => (window as any).flow.store.open(flow), flow as any);
    await new Promise((done) => setTimeout(done, 2500));
    const before = await page.metrics();
    const times = await page.evaluate(
      () =>
        new Promise<number[]>((done) => {
          const times: number[] = [];
          let last = performance.now();
          const step = (now: number) => {
            times.push(now - last);
            last = now;
            if (times.length < 180) requestAnimationFrame(step);
            else done(times);
          };
          requestAnimationFrame(step);
        }),
    );
    const busy = (((await page.metrics()).TaskDuration! - before.TaskDuration!) * 1000) / times.length;
    const sorted = times.slice(10).sort((a, b) => a - b);
    const row = [busy, sorted[sorted.length >> 1], sorted[Math.floor(sorted.length * 0.99)]];
    console.log(`| ${[name, ...row.map((ms) => ms.toFixed(1))].join(' | ')} |`);
  }
}
await browser.close();

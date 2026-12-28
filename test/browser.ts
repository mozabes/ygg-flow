/**
 * Runs every kind of node on the real graphics card, and says which ones the browser complains about. The dev server
 * has to run.
 */
import { CATALOG } from '../nodes/catalog.ts';
import * as edits from '../src/flow/edits.ts';
import { emptyFlow, type Flow } from '../src/flow/types.ts';
import { engineOf, openApp } from '../scripts/browser.ts';

const SOURCES: Record<string, [string, number]> = {
  signal: ['wave', 0],
  event: ['time', 1],
  image: ['gradient', 0],
  points: ['grid', 0],
  mesh: ['shapes', 0],
  shape: ['star', 0],
  table: ['table', 0],
  any: ['gradient', 0],
};
const { browser, page, problems } = await openApp('/?example=swarm');
const worker = await engineOf(page);
/** Each choice of a node is a project of its own, as each can be another shader. */
const tests: { name: string; flow: Flow; id: number; type: string }[] = [];
for (const kind of CATALOG) {
  if (['midi', 'microphone', 'tabSound'].includes(kind.kind)) continue;
  const choices = kind.settings.flatMap((it) =>
    it.kind === 'choice'
      ? it.options.map((_, i) => ({ key: it.key, value: i }))
      : it.kind === 'toggle'
        ? [
            { key: it.key, value: 0 },
            { key: it.key, value: 1 },
          ]
        : [],
  );
  for (const isWired of kind.inputs.length ? [false, true] : [false])
    for (const choice of [null, ...(isWired || !kind.inputs.length ? choices : [])]) {
      let flow = { ...emptyFlow(), width: 320, height: 180 };
      const inputs = kind.inputs.map((port) => {
        const [source, output] = SOURCES[port.type];
        const [next, id] = edits.add(flow, source, 0, 0);
        flow = next;
        return { node: id, output };
      });
      const [next, id] = edits.add(flow, kind.kind, 300, 0);
      flow = next;
      if (isWired)
        inputs.forEach((from, i) => {
          flow = edits.connect(flow, from, id, i);
        });
      if (choice) flow = edits.set(flow, id, choice.key, choice.value);
      tests.push({
        name: `${kind.kind}${isWired ? ' wired' : ''}${choice ? ` ${choice.key}=${choice.value}` : ''}`,
        flow,
        id,
        type: kind.outputs[0]?.type ?? 'none',
      });
    }
}
const bad = await worker.evaluate(async (list) => {
  const session = (self as any).flow;
  const bad: string[] = [];
  const { engine } = session;
  const { device } = engine.gpu;
  session.isPaused = true;
  const canvas = new OffscreenCanvas(64, 36);
  const context = engine.gpu.openCanvas(canvas);
  for (const it of list) {
    device.pushErrorScope('validation');
    engine.problems.clear();
    session.open(it.flow);
    for (let i = 0; i < 4; i++) {
      engine.run([it.id], i / 60, 1 / 60);
      engine.gpu.show(
        it.type === 'points' || it.type === 'mesh'
          ? engine.smallView(it.id, 20, 20, 4)
          : it.type === 'shape'
            ? engine.smallView(it.id)
            : engine.image(it.id, 0),
        context,
      );
      engine.gpu.submit();
      await new Promise((d) => setTimeout(d, 4));
    }
    await engine.gpu.settled();
    const error = await device.popErrorScope();
    if (error) bad.push(`${it.name}: ${error.message.slice(0, 400)}`);
    for (const [, text] of engine.problems) bad.push(`${it.name}: ${text}`);
  }
  return bad;
}, tests as any);
const others = [...new Set(problems)];
console.log(`${tests.length} projects, ${bad.length} with a problem`);
for (const it of [...bad, ...others]) console.log(`- ${it}`);
await browser.close();
process.exitCode = bad.length || others.length ? 1 : 0;

/** What `yggf look` sees on the real graphics card: a project that moves, and mistakes that only show there. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { look } from '../scripts/look.ts';
import { apply } from '../src/flow/text.ts';
import { readFlow } from '../src/flow/types.ts';

const text = (it: string) => {
  const { flow, problems } = apply(null, it);
  assert.deepEqual(problems, []);
  return flow;
};
const at = (flow: ReturnType<typeof text>, nodes: string[] | null = null) =>
  look({ flow, times: [0.5, 1], nodes, size: 160 });
const [fireworks, again, broken, row] = await Promise.all([
  ...[0, 1].map(() =>
    at(readFlow(readFileSync(new URL('../public/examples/fireworks.yggf', import.meta.url), 'utf8'))),
  ),
  at(text('a = shader() code="fn color(uv: vec2f) -> vec4f { return vec4f(foo, 1.0); }"\nscreen = screen(a)')),
  at(text('which = whichCopy()\nwave = wave() low=-1 high=1\nshapes = shapes()\nscreen = screen()'), [
    'wave',
    'shapes',
  ]),
]);
assert.deepEqual(fireworks.problems, []);
assert.ok(fireworks.frames.length === 2 && fireworks.frames[1].moved > 0.001 && fireworks.frames[1].varies > 0.01);
assert.ok(Math.abs(fireworks.frames[1].bright - again.frames[1].bright) < 0.002, 'the same project looks the same');
assert.match(broken.problems.join(), /^a: .*foo/);
const [low, high] = row.signals[0].ranges[0];
assert.ok(low < high && low >= -1.001 && high <= 1.001);
console.log('look: ok');

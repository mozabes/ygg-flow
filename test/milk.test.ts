/** The two languages of a MilkDrop preset, and the project that comes out. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstValues, readEel, writeFormula } from '../src/flow/eel.ts';
import { wgslOf } from '../src/flow/hlsl.ts';
import { readMilk, readMilks } from '../src/flow/milk.ts';

const lines = (code: string, first: Record<string, number> = {}) =>
  writeFormula(readEel(code), { first, given: (it) => ({ bass: 'a1', time: 't' })[it] });
const shader = (code: string) =>
  wgslOf(code, { names: { uv: { code: 'md_uv', n: 2 } }, calls: {}, sample: (_, uv) => `a(${uv})` });
const code = (text: string) => shader(`shader_body { ${text} }`);

test('equations become lines of a Formula', () => {
  assert.deepEqual(lines('x = x*0.9 + bass; // more\nq1 = -x;').lines, [
    'my_x = ((my_x * 0.9) + a1)',
    'q1 = (0 - my_x)',
  ]);
  assert.deepEqual(lines('a += 1; a *= 2').lines, ['my_a = (my_a + 1)', 'my_a = (my_a * 2)']);
  assert.deepEqual(lines('a = 1 + 2 + 3 - 4;').lines, ['my_a = (1 + 2 + 3 - 4)']);
});
test('what starts at a number does so once', () =>
  assert.deepEqual(lines('v = v + 1', { v: 5 }).lines, ['v = (mix(5, v, began) + 1)', 'began = 1']));
test('a change inside of an if only counts when it is true', () =>
  assert.deepEqual(lines('if(above(bass,1), k = 2, 0)').lines, ['if1 = (a1 > 1)', 'k = mix(k, 2, if1)']));
test('what isn’t there is told, and the rest goes on', () => {
  const it = lines('megabuf(3) = 5; k = megabuf(3) + 1;');
  assert.deepEqual([[...it.left], it.lines], [['megabuf'], ['k = (0 + 1)']]);
});
test('start values are worked out', () => {
  const it = firstValues(readEel('n = 3; m = if(equal(n,3), sqr(n) + 1, 0); loop(2, 0); p = 7 % 4'), {});
  assert.deepEqual([it.n, it.m, it.p], [3, 10, 3]);
});

test('HLSL becomes WGSL', () => {
  assert.match(code('ret = tex2D(sampler_main, uv);'), /my_ret = \(a\(md_uv\)\)\.xyz;/);
  assert.match(
    code('float2 p = 1; p.yx *= uv; ret = p.x;'),
    /var my_p: vec2f = vec2f\(1\.0\);\nlet part1 = .*my_p\.y = part1\.x; my_p\.x = part1\.y;/,
  );
  assert.match(code('ret = mul(uv, float2x2(1,0,0,1)).xyx;'), /mat2x2f\(1\.0, 0\.0, 0\.0, 1\.0\) \* md_uv/);
  assert.match(
    shader('#define TWICE(a) (a*2)\nstatic const float k = TWICE(3);\nshader_body { ret = k; }'),
    /my_k = \(\(3\.0 \* 2\.0\)\);/,
  );
  assert.match(code('for (int i = 0; i < 4; i++) ret += i;'), /loop \{ if \(!\(\(my_i\) < \(4\.0\)\)/);
  assert.throws(() => code('ret = wobble(uv);'), /no function wobble/);
});

test('a preset becomes a project, and several become one', () => {
  const text =
    '[preset00]\nfDecay=0.9\nzoom=1.1\nper_frame_1=zoom = zoom + 0.1*bass;\nwarp_1=`shader_body { ret = nope(uv); }';
  const { flow, missing } = readMilk('One', text);
  assert.ok(flow.nodes.some((it) => it.kind === 'feedback') && flow.nodes.some((it) => it.kind === 'screen'));
  assert.equal(missing.length, 1);
  // Its shader can't be read, so the picture moves without it.
  assert.equal(flow.nodes.find((it) => it.kind === 'formulaMove')!.settings.gives, 0);
  const both = readMilks([
    { name: 'One', text },
    { name: 'Two', text },
    { name: 'Not one', text: 'hello' },
  ]);
  const scenes = both.flow.nodes.find((it) => it.kind === 'scenes')!;
  assert.deepEqual(
    [
      both.flow.nodes.filter((it) => it.kind === 'group').length,
      both.flow.nodes.filter((it) => it.kind === 'audio').length,
      Object.keys(scenes.inputs).length,
    ],
    [2, 1, 3],
  );
  assert.throws(() => readMilk('x', 'hello'), /isn’t a MilkDrop preset/);
});

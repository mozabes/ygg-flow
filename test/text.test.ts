/** Projects as text: each example goes there and back, and a mistake is told with its line. */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { apply, doubts, fitPart, lost, show, type Applied } from '../src/flow/text.ts';
import { forEngine, isFold, readFlow, type Flow } from '../src/flow/types.ts';

const folder = new URL('../public/examples/', import.meta.url);
const examples = readdirSync(folder)
  .filter((it) => it.endsWith('.yggf'))
  .map((name) => ({ name, flow: readFlow(readFileSync(new URL(name, folder), 'utf8')) }));
const good = (it: Applied) => {
  assert.deepEqual(it.problems, []);
  return it.flow;
};
const wrong = (it: Applied) => it.problems.map((p) => `${p.line}: ${p.text}`);
/** Without empty lists of keys, and what is undefined. */
const plain = (flow: Flow) =>
  JSON.parse(
    JSON.stringify({
      ...flow,
      nodes: flow.nodes.map((it) => ({
        ...it,
        keys: Object.fromEntries(Object.entries(it.keys).filter(([, keys]) => keys.length)),
      })),
    }),
  );
/** What the engine gets, with ids that count from 1 in the order of the text. */
const inOrder = (flow: Flow) => {
  const out: Flow['nodes'] = [];
  const take = (within?: number) =>
    flow.nodes
      .filter((it) => it.within === within)
      .forEach((it) => {
        out.push(it);
        if (isFold(it)) take(it.id);
      });
  take();
  const ids = new Map(out.map((it, i) => [it.id, i + 1]));
  const from = (it: { node: number; output: number }) => ({ ...it, node: ids.get(it.node)! });
  return forEngine({
    ...flow,
    nodes: out.map((it) => ({
      ...it,
      id: ids.get(it.id)!,
      inputs: Object.fromEntries(Object.entries(it.inputs).map(([i, f]) => [i, from(f)])),
      drives: it.drives.map((d) => ({ ...d, from: from(d.from) })),
    })),
  });
};

for (const { name, flow } of examples) {
  test(`${name} goes to text and back`, () => {
    const text = show(flow, { isFull: true });
    const made = good(apply(null, text));
    assert.equal(show(made, { isFull: true }), text);
    assert.equal(inOrder(made), inOrder(flow));
    // Over itself, nothing changes: not the places, nor the ids. Code may stay as ~.
    for (const it of [text, show(flow)]) {
      const again = apply(flow, it);
      assert.deepEqual(plain(good(again)), plain(flow));
      assert.deepEqual([again.added, again.changed, again.gone, again.renamed], [[], [], [], []]);
    }
  });
}

const SMALL = `project "Small" 640x360 10s
where = formula() code="x = sin(t)"
dot = flat() size=0.1 x+=where*0.5
glow = blur(dot) size=0.05
screen = screen(glow)
`;
test('an edit changes only what it says, and nodes keep their places', () => {
  const before = good(apply(null, SMALL));
  const at = new Map(before.nodes.map((it) => [it.name ?? it.kind, [it.x, it.y]]));
  const { flow, added, changed, gone } = apply(
    before,
    'glow size=0.1 size@0:0.1,5:0.2:straight\ncolors = recolor(glow)\nscreen(colors)\ndot -x',
    { isEdit: true },
  );
  assert.deepEqual([added, changed, gone], [['colors'], ['glow', 'screen', 'dot'], []]);
  for (const it of flow.nodes) if (it.name !== 'Colors') assert.deepEqual([it.x, it.y], at.get(it.name ?? it.kind));
  assert.match(show(flow), /glow = blur\(dot\) size=0\.1 size@0:0\.1,5:0\.2:straight\n/);
  assert.match(show(flow), /dot = flat\(\) size=0\.1\n/);
  assert.match(show(flow), /screen = screen\(colors\)/);
  const boxes = flow.nodes.map((it) => [it.x, it.y]);
  assert.equal(new Set(boxes.map(String)).size, boxes.length);
  assert.ok(!show(good(apply(flow, 'delete colors', { isEdit: true }))).includes('colors'));
});
test('a node of another kind takes the wires of the one before', () => {
  const flow = good(apply(good(apply(null, SMALL)), 'glow = edges(dot)', { isEdit: true }));
  assert.match(show(flow), /glow = edges\(dot\)\nscreen|screen = screen\(glow\)/);
  assert.deepEqual(doubts(flow), []);
});
test('nodes go into a group, and it shows what is wired to the outside', () => {
  const flow = good(
    apply(
      null,
      'look = group {\n' +
        '  dot = flat() size=0.1\n' +
        '  glow = blur(dot)\n' +
        '}\n' +
        'screen = screen(glow)\n' +
        'row = repeat count=3 {\n' +
        '  which = whichCopy()\n' +
        '  star = star() x+=which[2]\n' +
        '}\n',
    ),
  );
  const group = flow.nodes.find((it) => it.name === 'Look')!;
  const glow = flow.nodes.find((it) => it.name === 'Glow')!;
  assert.deepEqual(group.shows, { inputs: [], outputs: [{ node: glow.id, output: 0 }], settings: [] });
  assert.equal(flow.nodes.find((it) => it.kind === 'star')!.drives[0].channel, 1);
});
test('the same text finds its nodes again, whatever they are called', () => {
  const text = 'bg "Sky, at night" = flat()\np1 = blur(bg)\nblur7 = blur(p1)\nscreen = screen(blur7)\n';
  const { flow, renamed } = apply(null, text);
  const again = apply(flow, text);
  assert.deepEqual(renamed, [['bg', 'skyAtNight']]);
  assert.deepEqual([again.added, again.changed, again.gone], [[], [], []]);
});
test('code has its lines as they were, also in a group', () => {
  const flow = good(
    apply(null, 'g = group {\n  f = formula() code="""\n    x = 1\n      y = "2"\n\n    z = 3\n    """\n}'),
  );
  assert.equal(flow.nodes.find((it) => it.kind === 'formula')!.settings.code, 'x = 1\n  y = "2"\n\nz = 3');
});
test('files are read, and put into the project', () => {
  const read = (path: string) => ({ text: 'fn color() {}\n', name: path, asset: { type: 'image/png', data: 'AAAA' } });
  const flow = good(apply(null, 'a = shader() code=@a.wgsl\nb = picture() file=@b.png', { read }));
  assert.equal(flow.nodes[0].settings.code, 'fn color() {}');
  assert.deepEqual(
    [flow.nodes[1].settings.file, flow.files],
    ['b.png', { 'b.png': { type: 'image/png', data: 'AAAA' } }],
  );
});
test('mistakes have a line and a way out', () => {
  assert.deepEqual(wrong(apply(null, 'a = blurr()')), ['1: There is no blurr. Did you mean blur?']);
  assert.match(wrong(apply(null, '\na = noise() sclae=5'))[0], /^2: noise has no sclae\. Did you mean scale\?/);
  assert.match(wrong(apply(null, 'a = noise()\nb = render(a)'))[0], /^2: a gives an image, and Mesh of b takes a mesh/);
  assert.match(
    wrong(apply(null, 'a = time()\nb = blur()\nc = flat() x+=a.beat'))[0],
    /^3: Only a signal can drive x.*envelope/,
  );
  assert.match(wrong(apply(null, 'a = blur(b)\nb = blur(a)'))[0], /closes a circle/);
  assert.match(
    wrong(apply(null, 'a = blend(b) mode=Lightr\nb = blur()'))[0],
    /^1: blend's mode has no "Lightr"\. Did you mean/,
  );
  assert.match(wrong(apply(null, 'a = blur() size = 4'))[0], /no spaces around the =/);
  assert.match(wrong(apply(null, 'a = blur(noise())'))[0], /line of its own/);
  assert.match(wrong(apply(null, 'a = flat() color=red'))[0], /a color such as #/);
  assert.match(wrong(apply(null, 'a = group {\nb = blur()'))[0], /^1: The \{ of a has no \}/);
  assert.match(wrong(apply(null, 'a = shader() code=~'))[0], /isn't in it yet/);
});
test('what a project loses when it opens is told', () => {
  const raw = JSON.stringify({
    format: 'yggf',
    nodes: [
      { id: 1, kind: 'noise', settings: { sclae: 5 } },
      { id: 2, kind: 'blurr' },
      { id: 3, kind: 'screen', inputs: { 0: { node: 2, output: 0 } } },
    ],
  });
  assert.equal(lost(raw).length, 3);
});

test('each part fits into a project, also twice', () => {
  const parts = new URL('../parts/', import.meta.url);
  for (const name of readdirSync(parts)) {
    const text = readFileSync(new URL(name, parts), 'utf8');
    let flow = good(apply(null, 'music = audio()\nthing = shapes()\npicture = flat()\nscreen = screen(picture)'));
    assert.equal(fitPart(text, flow, {}).needs.length, 1, name);
    for (let i = 0; i < 2; i++) {
      const { parsed, needs } = fitPart(text, flow, { music: 'music', thing: 'thing', picture: 'picture' });
      assert.deepEqual(needs, []);
      flow = good(apply(flow, parsed, { isEdit: true }));
    }
    assert.deepEqual(
      doubts(flow).filter((it) => /nothing in|usually/.test(it)),
      [],
    );
  }
});

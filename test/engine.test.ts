import assert from 'node:assert/strict';
import test from 'node:test';
import { CATALOG } from '../nodes/catalog.ts';
import { flowOf, openFake, type Given } from './fake.ts';

const near = (a: number, b: number, off = 0.01) => assert.ok(Math.abs(a - b) <= off, `${a} should be ${b}`);
const RATE = 48000;
const tone =
  (hertz: number, loud = 0.5) =>
  (_: number, time: number, dt: number): Given => ({
    rate: RATE,
    channels: [
      Array.from({ length: Math.round(dt * RATE) }, (_, i) => loud * Math.sin(2 * Math.PI * hertz * (time + i / RATE))),
    ],
  });

/** A source for each type of wire. */
const SOURCES: Record<string, [string, number]> = {
  signal: ['wave', 0],
  event: ['time', 1],
  image: ['gradient', 0],
  points: ['grid', 0],
  mesh: ['shapes', 0],
  shape: ['star', 0],
  table: ['table', 0],
  any: ['wave', 0],
};

test('every kind of node runs, with and without its inputs, and frees what it made', async () => {
  const it = await openFake((_, time, dt) => tone(220)(_, time, dt));
  for (const kind of CATALOG) {
    for (const isWired of [false, true]) {
      const kinds = [...new Set(kind.inputs.map((p) => SOURCES[p.type][0]))];
      const flow = flowOf(...kinds.map((k) => [k] as [string]), [
        kind.kind,
        {},
        isWired ? kind.inputs.map((p) => [kinds.indexOf(SOURCES[p.type][0]) + 1, SOURCES[p.type][1]]) : [],
      ]);
      const id = kinds.length + 1;
      it.setFlow(flow);
      for (let i = 0; i < 40; i++) it.run([id], i / 60);
      it.run([id], 2, 0);
      it.program.small_view(it.app, id, 20, 20, 4);
      it.list(id);
      it.names(id);
      it.program.restart(it.app);
      it.run([id], 0);
      if (
        isWired &&
        kind.outputs.length &&
        ![
          'camera',
          'window',
          'picture',
          'video',
          'animation',
          'text',
          'model',
          'chart',
          'words',
          'svg',
          'people',
        ].includes(kind.kind)
      )
        assert.notEqual(it.list(id)[0], 0, `${kind.kind} has nothing`);
    }
  }
  it.setFlow(flowOf());
  assert.equal(it.live.size, 0, 'something on the GPU was left');
});

test('signals', async () => {
  const it = await openFake();
  it.setFlow(
    flowOf(
      ['formula', { code: 'x = t * 2\ny = x + 1 # and more\nz = clamp(-2^2, -10, 10) + max(1, 3) % 2' }],
      ['math', { does: 0, b: 10 }, [[1, 0]]],
      ['remap', { fromHigh: 2, toLow: 10, toHigh: 20 }, [[1, 0]]],
      ['smooth', { rise: 1 }, [[1, 0]]],
      ['delay', { seconds: 0.5 }, [[1, 0]]],
      ['accumulate', { times: 2 }, [[1, 0]]],
      ['logic', { b: 1 }, [[1, 0]]],
      [
        'mix',
        { how: 2 },
        [
          [1, 0],
          [2, 0],
        ],
      ],
    ),
  );
  for (let i = 0; i <= 60; i++) it.run([2, 3, 4, 5, 6, 7, 8], i / 60);
  const x = it.values(1);
  assert.equal(it.names(1), 'x\ny\nz');
  near(x[0], 2);
  near(x[1], 3);
  near(x[2], -3);
  near(it.values(2)[0], 12);
  near(it.values(3)[0], 20);
  assert.ok(it.values(4)[0] > 1 && it.values(4)[0] < 2);
  near(it.values(5)[0], 1, 0.04);
  near(it.values(6)[0], 2, 0.1);
  assert.deepEqual(it.values(7).slice(0, 2), [1, 1]);
  assert.equal(it.values(8).length, 6);
});

test('steps, timers and events', async () => {
  const it = await openFake();
  // At 120 beats a minute there are 2 beats a second.
  it.setFlow(
    flowOf(
      ['time', { tempo: 120 }],
      ['steps', { steps: '1 0 0.5\n0 1 0' }, [[1, 1]]],
      ['count', {}, [[2, 1]]],
      ['timer', { seconds: 0.25, curve: 0 }, [[1, 1]]],
      ['count', {}, [[4, 1]]],
      ['someEvents', { every: 2 }, [[1, 1]]],
      ['count', {}, [[6, 0]]],
      ['count', {}, [[1, 1]]],
      [
        'either',
        {},
        [
          [1, 1],
          [6, 0],
        ],
      ],
      ['count', {}, [[9, 0]]],
    ),
  );
  const seen = new Set<string>();
  for (let i = 0; i < 360; i++) {
    it.run([2, 3, 5, 7, 8, 10], i / 60);
    seen.add(it.values(2).join());
    const progress = it.values(4)[0];
    assert.ok(progress >= 0 && progress <= 1, `${progress}`);
  }
  assert.ok(
    ['1,0', '0,1', '0.5,0'].every((x) => seen.has(x)),
    [...seen].join(' '),
  );
  const beats = it.values(8)[0];
  assert.ok(beats >= 11 && beats <= 13, `${beats} beats`);
  near(it.values(5)[0], beats, 1);
  near(it.values(7)[0], beats / 2, 1);
  assert.equal(it.values(10)[0], beats + it.values(7)[0]);
});

test('sounds: a tone has its pitch, a filter keeps a part, an echo comes back', async () => {
  const it = await openFake();
  it.setFlow(
    flowOf(
      ['tone', { shape: 0, note: 69, volume: 0.5 }],
      ['soundFilter', { how: 0, pitch: 60, ring: 0 }, [[1, 0]]],
      ['soundFilter', { how: 1, pitch: 60, ring: 0 }, [[1, 0]]],
      ['loudness', { gain: 1 }, [[1, 0]]],
      ['loudness', { gain: 1 }, [[2, 0]]],
      ['loudness', { gain: 1 }, [[3, 0]]],
      ['spectrum', { bands: 1, low: 400, high: 480 }, [[1, 0]]],
      ['spectrum', { bands: 1, low: 1500, high: 3000 }, [[1, 0]]],
    ),
  );
  for (let i = 0; i < 60; i++) it.run([4, 5, 6, 7, 8], i / 60);
  const [all, low, high] = [4, 5, 6].map((id) => it.values(id)[0]);
  assert.ok(all > 0.2 && low < all * 0.3 && high > all * 0.8, `${all} ${low} ${high}`);
  assert.ok(it.values(7)[0] > it.values(8)[0] * 5, 'A is at 440 hertz');
  // A short sound at the start, and half a second later it comes back.
  const flow = flowOf(
    ['tone', { shape: 0, note: 69, volume: 0.5 }],
    ['echo', { seconds: 0.5, keep: 0.5, amount: 1 }, [[1, 0]]],
    ['loudness', { gain: 1 }, [[2, 0]]],
  );
  it.setFlow(flow);
  for (let i = 0; i < 6; i++) it.run([3], i / 60);
  flow.nodes[0].settings.volume = 0;
  it.setFlow(flow);
  const loud: number[] = [];
  for (let i = 6; i < 45; i++) {
    it.run([3], i / 60);
    loud.push(it.values(3)[0]);
  }
  assert.ok(Math.max(...loud.slice(24, 34)) > 3 * loud[18], loud.map((x) => x.toFixed(2)).join(' '));
});

test('change, over time, and joined points', async () => {
  const it = await openFake();
  it.setFlow(
    flowOf(
      ['formula', { code: 't * 3' }],
      ['change', { amount: 1 }, [[1, 0]]],
      ['overTime', { how: 1, seconds: 1 }, [[1, 0]]],
      ['overTime', { how: 2, seconds: 1 }, [[1, 0]]],
      ['scatter', { count: 20 }],
      ['scatter', { count: 30 }],
      [
        'joinPoints',
        {},
        [
          [5, 0],
          [6, 0],
        ],
      ],
      ['tube', { count: 1, sides: 6 }, [[5, 0]]],
    ),
  );
  for (let i = 0; i <= 120; i++) it.run([2, 3, 4, 7, 8], i / 60);
  near(it.values(2)[0], 3, 0.1);
  near(it.values(3)[0], 6, 0.05);
  near(it.values(4)[0], 3, 0.15);
  assert.equal(it.list(7)[1], 50);
  // 19 parts, 6 sides, 2 triangles for each.
  assert.ok(it.list(8)[1] >= 19 * 6 * 2, `${it.list(8)[1]} triangles`);
});

test('emitted points are born, die, and come back the same after a restart', async () => {
  const it = await openFake();
  it.setFlow(
    flowOf(
      ['time', { tempo: 60 }],
      ['emit', { rate: 100, burst: 0, life: 1 }],
      ['emit', { rate: 0, burst: 50, life: 0.4 }, [null, [1, 1]]],
    ),
  );
  const counts = () => {
    const all: number[] = [];
    const bursts: number[] = [];
    for (let i = 0; i < 300; i++) {
      it.run([2, 3], i / 60);
      all.push(it.list(2)[1]);
      bursts.push(it.list(3)[1]);
    }
    return { all, bursts };
  };
  const first = counts();
  // They live from half a second to a second, so about 75 are there at a time.
  assert.ok(first.all[299] > 60 && first.all[299] < 90, `${first.all[299]}`);
  assert.ok(Math.max(...first.bursts) >= 45 && Math.min(...first.bursts.slice(60)) === 0, first.bursts.join());
  it.program.restart(it.app);
  assert.deepEqual(counts(), first);
});

test('a formula with a mistake says where, and the last good one goes on', async () => {
  const it = await openFake();
  const flow = flowOf(['formula', { code: '5' }]);
  it.setFlow(flow);
  it.run([1], 0);
  flow.nodes[0].settings.code = 'x = 1\ny = sin(2';
  it.setFlow(flow);
  it.run([1], 0);
  assert.equal(it.problems.get(1), 'Line 2: A ) is missing');
  assert.deepEqual(it.values(1), [5]);
  for (const code of [
    '(('.repeat(500),
    '1 +',
    'foo(1)',
    'a0',
    '3..4',
    '=',
    '^',
    '-'.repeat(1000) + '1',
    'sin()',
    'é = 2',
    '2 ^ '.repeat(300) + '1',
  ]) {
    flow.nodes[0].settings.code = code;
    it.setFlow(flow);
    it.run([1], 0);
  }
});

test('keys, drives and clips', async () => {
  const it = await openFake();
  const flow = flowOf(['wave', { low: 3, high: 3 }], ['math', { does: 0, b: 0, add: 1 }, [[1, 0]]]);
  flow.nodes[1].keys.add = [
    { time: 1, value: 10, ease: 'straight' },
    { time: 2, value: 20, ease: 'hold' },
    { time: 3, value: 0, ease: 'smooth' },
  ];
  flow.nodes[1].drives = [{ key: 'b', part: 0, from: { node: 1, output: 0 }, channel: 0, amount: 100 }];
  it.setFlow(flow);
  for (const [time, value] of [
    [0, 313],
    [1.5, 318],
    [2.9, 323],
    [4, 303],
  ]) {
    it.run([2], time);
    near(it.values(2)[0], value, 0.02);
  }
  flow.nodes[1].clip = [1, 2];
  it.setFlow(flow);
  it.run([2], 0.5);
  assert.equal(it.list(2)[0], 0);
  it.run([2], 1.5);
  near(it.values(2)[0], 318);
});

test('events: beats of the timeline, envelopes and counts', async () => {
  const it = await openFake();
  it.setFlow(
    flowOf(
      ['time', { tempo: 120 }],
      ['envelope', { rise: 0, fall: 0.25, curve: 1 }, [[1, 1]]],
      ['count', { until: 4 }, [[1, 1]]],
    ),
  );
  const peaks: number[] = [];
  for (let i = 0; i < 180; i++) {
    it.run([2, 3], i / 60);
    if (it.values(2)[0] === 1) peaks.push(i);
  }
  assert.deepEqual(peaks, [0, 30, 60, 90, 120, 150]);
  assert.equal(it.values(3)[0], 2);
});

test('sound: a tone is in its band, and a jump is a beat', async () => {
  const it = await openFake((node, time, dt) =>
    tone(1000, node === 1 || time % 0.5 < 0.05 ? 0.8 : 0.01)(node, time, dt),
  );
  it.setFlow(
    flowOf(
      ['audio'],
      ['spectrum', { bands: 8, low: 100, high: 10000 }, [[1, 0]]],
      ['microphone'],
      ['beat', {}, [[3, 0]]],
      ['count', {}, [[4, 0]]],
      ['speaker', {}, [[1, 0]]],
    ),
  );
  for (let i = 0; i < 240; i++) it.run([2, 5, 6], i / 60);
  const bands = it.values(2);
  assert.equal(bands.indexOf(Math.max(...bands)), 4 - (bands[3] > bands[4] ? 1 : 0));
  assert.ok(Math.max(...bands) > 0.5 && bands[0] < 0.2);
  assert.ok([7, 8].includes(it.values(5)[0]), `${it.values(5)[0]} beats`);
  assert.equal(it.spoken.length, 240 * 800);
});

test('tables', async () => {
  const it = await openFake();
  it.setFlow(
    flowOf(
      ['table', { rows: 'city,people\n"Oslo, Norway","709,000"\nRome,2800000\nBern,134000' }],
      ['table', { rows: 'city,food\nRome,pasta\nBern,rösti' }],
      ['filter', { column: 'people', test: 3, value: '500,000' }, [[1, 0]]],
      ['sort', { column: 'people' }, [[3, 0]]],
      [
        'join',
        { column: 'city' },
        [
          [4, 0],
          [2, 0],
        ],
      ],
      ['sample', { column: 'people', row: 1.5 }, [[4, 0]]],
      ['pointsFromTable', { y: 'people' }, [[1, 0]]],
    ),
  );
  it.run([5, 6, 7], 0);
  assert.deepEqual(it.table(5), [
    ['city', 'people', 'food'],
    ['Rome', '2800000', 'pasta'],
    ['Oslo, Norway', '709,000', ''],
  ]);
  near(it.values(6)[0], 1754500, 1);
  assert.deepEqual(it.list(7), [4, 3]);
});

test('a loop through Feedback runs, and one without it leaves its nodes out', async () => {
  const it = await openFake();
  it.setFlow(
    flowOf(
      ['gradient'],
      ['feedback', {}, [[3, 0]]],
      [
        'blend',
        {},
        [
          [2, 0],
          [1, 0],
        ],
      ],
    ),
  );
  for (let i = 0; i < 5; i++) it.run([3], i / 60);
  assert.equal(it.list(3)[0], 3);
  assert.equal(it.calls.get('gpu_copy'), 5);
  it.setFlow(flowOf(['wave'], ['math', {}, [[3, 0]]], ['math', {}, [[2, 0]]], ['math', {}, [[1, 0]]]));
  it.run([3, 4], 0);
  assert.equal(it.list(3)[0], 0);
  assert.equal(it.list(4)[0], 1);
});

test('nodes only run if something needs them, and stay as they were through a change of the graph', async () => {
  const it = await openFake();
  const flow = flowOf(['wave', { speed: 0, low: 1, high: 1 }], ['accumulate', {}, [[1, 0]]], ['wave']);
  it.setFlow(flow);
  for (let i = 0; i < 60; i++) it.run([2], i / 60);
  assert.equal(it.list(3)[0], 0);
  flow.nodes.unshift(...flowOf(['gradient']).nodes.map((n) => ({ ...n, id: 9 })));
  it.setFlow(flow);
  it.run([2], 1);
  near(it.values(2)[0], 61 / 60);
});

test('Spring goes past, then settles; Channels takes some', async () => {
  const it = await openFake();
  it.setFlow(
    flowOf(
      ['formula', { code: 'x = clamp((t - 0.1) * 1000, 0, 1)\ny = 4\nz = 7' }],
      ['spring', { speed: 2, bounce: 0.7 }, [[1, 0]]],
      ['channels', { how: 0, first: 2, count: 2 }, [[1, 0]]],
      ['channels', { how: 1, first: 2, count: 9 }, [[1, 0]]],
      ['channels', { how: 0, first: 9 }, [[1, 0]]],
    ),
  );
  let most = 0;
  for (let i = 0; i < 400; i++) {
    it.run([2, 3, 4, 5], i / 60);
    most = Math.max(most, it.values(2)[0]);
  }
  assert.ok(most > 1.2 && most < 2, `went to ${most}`);
  near(it.values(2)[0], 1);
  assert.deepEqual([...it.values(3)], [4, 7]);
  near(it.values(4)[0], 5.5);
  near(it.values(5)[0], 0);
});

test('a chart gets a table once, and the names of a signal once', async () => {
  const it = await openFake();
  it.setFlow(
    flowOf(
      ['table', { rows: 'day,sold\nMon,3\nTue,7' }],
      ['chart', {}, [[1, 0]]],
      ['wave', { channels: 3 }],
      ['chart', {}, [null, [3, 0]]],
    ),
  );
  for (let i = 0; i < 5; i++) it.run([2, 4], i / 60);
  assert.deepEqual(it.words, [
    [2, 'day\x1fsold\x1e' + 'Mon\x1f3\x1eTue\x1f7'],
    [4, '1\x1f2\x1f3'],
  ]);
});

test('a sound times a control glides, and does not step from frame to frame', async () => {
  const it = await openFake((_, _time, dt) => ({ rate: RATE, channels: [new Array(Math.round(dt * RATE)).fill(1)] }));
  it.setFlow(
    flowOf(
      ['audio', { file: 'x' }],
      ['formula', { code: 'x = clamp(t, 0, 1)' }],
      [
        'math',
        { does: 2 },
        [
          [1, 0],
          [2, 0],
        ],
      ],
      ['speaker', { volume: 1 }, [[3, 0]]],
    ),
  );
  for (let i = 0; i < 50; i++) it.run([4], i / 60);
  const all = it.spoken;
  let most = 0;
  for (let i = 1; i < all.length; i++) most = Math.max(most, Math.abs(all[i] - all[i - 1]));
  // One frame is 1/60 more than the one before, in 800 small steps.
  assert.ok(
    all.length === 40_000 && all.at(-1)! > 0.7 && most < 0.0001,
    `${all.length} samples up to ${all.at(-1)}, by ${most}`,
  );
});

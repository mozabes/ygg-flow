import assert from 'node:assert/strict';
import test from 'node:test';
import { flowOf, openFake, type Given } from './fake.ts';

const RATE = 48000;
const near = (a: number, b: number, off: number, what = '') =>
  assert.ok(Math.abs(a - b) <= off, `${what} ${a} should be ${b}`);
/** A song of tones: [hertz, how loud at this time]. */
const song =
  (parts: [number, (time: number) => number][]) =>
  (_: number, time: number, dt: number): Given => ({
    rate: RATE,
    channels: [
      Array.from({ length: Math.round(dt * RATE) }, (_, i) => {
        const t = time + i / RATE;
        return parts.reduce((sum, [hertz, loud]) => sum + loud(t) * Math.sin(2 * Math.PI * hertz * t), 0);
      }),
    ],
  });

test('music levels are beside what is usual, however loud the song is', async () => {
  const seen: number[][] = [];
  for (const volume of [0.5, 0.02]) {
    // The bass is three times as strong from 6 seconds on.
    const it = await openFake(
      song([
        [80, (t) => volume * (t > 6 ? 0.6 : 0.2)],
        [1000, () => volume * 0.2],
        [8000, () => volume * 0.2],
      ]),
    );
    it.setFlow(flowOf(['microphone'], ['levels', {}, [[1, 0]]]));
    for (let i = 0; i < 350; i++) it.run([2], i / 60);
    const before = it.values(2);
    const smooth = it.values(2, 1);
    before.forEach((x, i) => near(x, 1, 0.08, `part ${i} at ${volume}`));
    smooth.forEach((x, i) => near(x, 1, 0.08, `smooth ${i}`));
    for (let i = 350; i < 370; i++) it.run([2], i / 60);
    const [bass, middle, treble] = it.values(2);
    assert.ok(bass > 2, `the bass is ${bass}`);
    near(middle, 1, 0.1);
    near(treble, 1, 0.1);
    seen.push([bass, middle, treble]);
  }
  seen[0].forEach((x, i) => near(x, seen[1][i], 0.01, 'a quiet song'));
  const silent = await openFake(song([]));
  silent.setFlow(flowOf(['microphone'], ['levels', {}, [[1, 0]]]));
  for (let i = 0; i < 60; i++) silent.run([2], i / 60);
  assert.deepEqual(silent.values(2), [0, 0, 0, 0]);
});

test('a steady wave holds still, and keeps both sides in step when asked', async () => {
  // 110 hertz doesn't fit a whole number of times into a frame, so the plain wave runs away.
  const both = (_: number, time: number, dt: number): Given => {
    const mono = song([
      [110, () => 0.5],
      [220, () => 0.2],
    ])(_, time, dt).channels[0];
    const late = song([[110, () => 0.5]])(_, time - 1 / 440, dt).channels[0];
    return { rate: RATE, channels: [mono, late] };
  };
  const moves = async (how: number) => {
    const it = await openFake(both);
    it.setFlow(flowOf(['microphone'], ['steadyWave', { how }, [[1, 0]]]));
    let last: number[] = [];
    let most = 0;
    for (let i = 0; i < 90; i++) {
      it.run([2], i / 60);
      // Its lines are 120 places of the wave of each side.
      const list = it.list(2);
      const now = list.slice(3 + list[2] + 1, 3 + list[2] + 1 + 120);
      if (i > 30) most = Math.max(most, ...now.map((x, k) => Math.abs(x - last[k])));
      last = now;
    }
    return { most, list: it.list(2) };
  };
  const [each, together, free] = await Promise.all([moves(0), moves(1), moves(2)]);
  assert.ok(free.most > 0.3, `it should run away by itself: ${free.most}`);
  assert.ok(each.most < 0.03, `it moved by ${each.most}`);
  assert.ok(together.most < 0.03, `together it moved by ${together.most}`);
  assert.equal(each.list[1], 2);
});

test('a spectrum of many bands goes from one to the next without stairs', async () => {
  const it = await openFake(song([[100, () => 0.5]]));
  it.setFlow(
    flowOf(
      ['microphone'],
      ['spectrum', { bands: 512, low: 30, high: 300 }, [[1, 0]]],
      ['channels', { first: 200, count: 60 }, [[2, 0]]],
    ),
  );
  for (let i = 0; i < 30; i++) it.run([3], i / 60);
  const bands = it.values(3);
  assert.ok(new Set(bands).size > 55, 'neighbours are the same');
});

test('a formula remembers what its lines were', async () => {
  const it = await openFake();
  const code = 'far = far + 2 * dt\nis = clock + 0.37 > 1\nclock = clock + 0.37 - is * 1\nlast = far';
  const flow = flowOf(['formula', { code }]);
  it.setFlow(flow);
  for (let i = 0; i < 60; i++) it.run([1], i / 60);
  near(it.values(1)[0], 2, 0.001, 'far');
  assert.equal(it.values(1)[3], it.values(1)[0]);
  near(it.values(1)[2], (60 * 0.37) % 1, 0.01, 'clock');
  // A pause changes nothing, and neither does another line. A restart does.
  for (let i = 0; i < 5; i++) it.run([1], 1, 0);
  it.run([1], 1);
  near(it.values(1)[0], 2 + 2 / 60, 0.001, 'after a pause');
  it.setFlow(flowOf(['formula', { code: `new = 5\n${code}` }]));
  it.run([1], 1);
  near(it.values(1)[1], 2 + 4 / 60, 0.001, 'with another line');
  it.program.restart(it.app);
  it.run([1], 0);
  near(it.values(1)[1], 2 / 60, 0.001, 'after a restart');
  it.setFlow(flowOf(['formula', { code: 'x = nothing + 1' }]));
  it.run([1], 0);
  assert.match(it.problems.get(1)!, /nothing called nothing/);
});

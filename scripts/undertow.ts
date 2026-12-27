/** Writes "Undertow": a loop that the music moves, as MilkDrop has them, without a line of shader code. */
import { Build } from './parts.ts';

function undertow() {
  const b = new Build('Undertow');
  const music = b.add('audio', { file: './examples/night-loop.ogg' }, [], 'Music');
  const levels = b.add('levels', {}, [music]);
  // The loop: what was there a frame ago is moved, gets darker, and the new line goes on top.
  const before = b.add('feedback', { keep: 1, zoom: 1, exact: true }, [], 'The frame before');
  const drifts = b.formula(
    'Where it drifts',
    {
      push: 'push + dt * (0.25 + 0.5 * b1)',
      sway: 'sin(push * 0.31)',
      lean: 'cos(push * 0.23)',
      beat: 'max(beat * (1 - 3 * dt), clamp(a1 - 1.15, 0, 1))',
    },
    [levels, [levels, 1]],
  );
  const moved = b.add(
    'formulaMove',
    {
      edges: 'Mirror',
      code: [
        'near = exp(0 - far * far * 1.6)',
        'wave = sin(far * 7 - a1 * 2.2 + 2 * sin(angle * 3 + a1 * 0.4))',
        'zoom = 1.006 + 0.012 * far + 0.01 * a4 * near',
        'turn = 0.55 * wave * (0.3 + far) + 0.5 * a2 * near',
        'across = 0.0012 * a2 + 0.0016 * sin(y * 5 + a1)',
        'up = 0.0012 * a3 + 0.0016 * cos(x * 6 - a1 * 0.7)',
        'light = 0.982',
      ].join('\n'),
    },
    [before, drifts],
    'The current',
  );
  const wave = b.add('steadyWave', { length: 14, gain: 1.1 }, [music]);
  const ring = b.add(
    'signalLine',
    { how: 'A ring', long: 0.34, height: 0.22, line: 0.0045, glow: 0.25, color: '#ff7a3c', last: '#ffd9a0' },
    [wave],
    'The sound as a ring',
  );
  b.drive(ring, 'long', drifts, 0.16, 3);
  const bands = b.add('spectrum', { bands: 96, low: 40, high: 9000, gain: 1.6, fall: 0.25 }, [music]);
  const rays = b.add(
    'signalLine',
    { how: 'Bars around a ring', long: 0.62, height: 0.3, gap: 0.72, glow: 0, color: '#1c6bff', last: '#19d3c5' },
    [bands],
    'Its pitches around it',
  );
  b.drive(rays, 'turned', drifts, 20);
  const both = b.add(
    'layers',
    { mode: 'Lighter', first: 1, second: 0.55, third: 0.9 },
    [moved, rays, ring],
    'New on top of old',
  );
  b.flow = {
    ...b.flow,
    nodes: b.flow.nodes.map((it) => (it.id === before ? { ...it, inputs: { 0: { node: both, output: 0 } } } : it)),
  };
  const rich = b.add('color', { contrast: 1.12, saturation: 1.2, gamma: 0.92 }, [both]);
  const glow = b.add('blur', { size: 0.035, glow: 1 }, [rich], 'Glow');
  b.add('screen', {}, [
    b.add('style', { how: 'Dark corners', amount: 0.5 }, [
      b.add('blend', { mode: 'Screen', amount: 0.35 }, [rich, glow]),
    ]),
  ]);
  b.add('speaker', {}, [music]);
  return b;
}

undertow().write('undertow');

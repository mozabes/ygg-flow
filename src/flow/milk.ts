/** Makes a project of nodes out of a MilkDrop preset, a `.milk` file. */
import { KINDS } from '../../nodes/catalog.ts';
import * as edits from './edits.ts';
import { firstValues, readEel, show, writeFormula, type Names, type Tree } from './eel.ts';
import { wgslOf, type Shades } from './hlsl.ts';
import { GRAIN, NOISES } from './noises.ts';
import { canConnect, emptyFlow, portsOf, type Flow, type SettingValue } from './types.ts';

/** The colors of the four corners, which MilkDrop calls the hue shader. */
const CORNERS = `fn md_corner(i: f32) -> vec3f {
  let speeds = time * 30.0 * vec3f(0.0143, 0.0107, 0.0129);
  let it = 0.6 + 0.3 * sin(speeds + vec3f(3.0, 1.0, 6.0) + i * vec3f(21.0, 13.0, 9.0));
  return 0.5 + 0.5 * it / max(max(it.r, it.g), it.b);
}
fn md_hue(uv: vec2f) -> vec3f {
  return mix(mix(md_corner(0.0), md_corner(1.0), uv.x), mix(md_corner(2.0), md_corner(3.0), uv.x), uv.y);
}`;
/** The turning matrices that a preset can use, each at its own speed. */
const TURNED = `fn md_turned(which: f32, speed: f32) -> mat3x3f {
  let it = which * vec3f(1.7, 2.9, 4.3) + time * speed * vec3f(1.0, 0.73, 0.57); let c = cos(it); let s = sin(it);
  return mat3x3f(1.0, 0.0, 0.0, 0.0, c.x, s.x, 0.0, -s.x, c.x) * mat3x3f(c.y, 0.0, -s.y, 0.0, 1.0, 0.0, s.y, 0.0, c.y)
    * mat3x3f(c.z, s.z, 0.0, -s.z, c.z, 0.0, 0.0, 0.0, 1.0);
}`;

type Wire = number | [node: number, output: number];

/** What a preset has if it doesn't say: its name in the file, the name in its equations, and the number. */
const KNOBS: [file: string, name: string, usual: number][] = [
  ['fGammaAdj', 'gamma', 2],
  ['fDecay', 'decay', 0.98],
  ['fVideoEchoZoom', 'echo_zoom', 2],
  ['fVideoEchoAlpha', 'echo_alpha', 0],
  ['nVideoEchoOrientation', 'echo_orient', 0],
  ['nWaveMode', 'wave_mode', 0],
  ['bAdditiveWaves', 'wave_additive', 0],
  ['bWaveDots', 'wave_usedots', 0],
  ['bWaveThick', 'wave_thick', 0],
  ['bMaximizeWaveColor', 'wave_brighten', 1],
  ['bTexWrap', 'wrap', 1],
  ['bDarkenCenter', 'darken_center', 0],
  ['bBrighten', 'brighten', 0],
  ['bDarken', 'darken', 0],
  ['bSolarize', 'solarize', 0],
  ['bInvert', 'invert', 0],
  ['fWaveAlpha', 'wave_a', 0.8],
  ['fWaveParam', 'wave_mystery', 0],
  ['fZoomExponent', 'zoomexp', 1],
  ['zoom', 'zoom', 1],
  ['rot', 'rot', 0],
  ['cx', 'cx', 0.5],
  ['cy', 'cy', 0.5],
  ['dx', 'dx', 0],
  ['dy', 'dy', 0],
  ['warp', 'warp', 0.01],
  ['sx', 'sx', 1],
  ['sy', 'sy', 1],
  ['wave_r', 'wave_r', 1],
  ['wave_g', 'wave_g', 1],
  ['wave_b', 'wave_b', 1],
  ['wave_x', 'wave_x', 0.5],
  ['wave_y', 'wave_y', 0.5],
  ['ob_size', 'ob_size', 0.01],
  ['ob_r', 'ob_r', 0],
  ['ob_g', 'ob_g', 0],
  ['ob_b', 'ob_b', 0],
  ['ob_a', 'ob_a', 0],
  ['ib_size', 'ib_size', 0.01],
  ['ib_r', 'ib_r', 0.25],
  ['ib_g', 'ib_g', 0.25],
  ['ib_b', 'ib_b', 0.25],
  ['ib_a', 'ib_a', 0],
];
/** The two outputs of Music levels, as A and B of a Formula. */
const MUSIC: Record<string, string> = {
  bass: 'a1',
  mid: 'a2',
  treb: 'a3',
  vol: 'a4',
  bass_att: 'b1',
  mid_att: 'b2',
  treb_att: 'b3',
  vol_att: 'b4',
};
const Q = Array.from({ length: 32 }, (_, i) => `q${i + 1}`);
const T = Array.from({ length: 8 }, (_, i) => `t${i + 1}`);

/** The parts of the file: single numbers, and code, which has a line for each of its numbers. */
function parts(text: string) {
  const numbers = new Map<string, number>();
  const code = new Map<string, [number, string][]>();
  for (const line of text.split(/\r?\n/)) {
    const found = /^\s*(\w+)\s*=(.*)$/.exec(line);
    if (!found) continue;
    const key = found[1].toLowerCase();
    const piece =
      /^(per_frame_init_|per_frame_|per_pixel_|warp_|comp_|(?:wave|shape)_\d+_(?:init|per_frame|per_point))(\d+)$/.exec(
        key,
      );
    if (piece) code.set(piece[1], [...(code.get(piece[1]) ?? []), [Number(piece[2]), found[2].replace(/^`/, '')]]);
    else numbers.set(key, Number.parseFloat(found[2]) || 0);
  }
  return {
    number: (key: string, usual: number) => numbers.get(key.toLowerCase()) ?? usual,
    code: (key: string) =>
      (code.get(key) ?? [])
        .sort((a, b) => a[0] - b[0])
        .map((it) => it[1])
        .join('\n'),
    isEmpty: !numbers.size && !code.size,
  };
}

export interface Opened {
  flow: Flow;
  /** What the preset has that this project doesn't do, in plain words. */ missing: string[];
}

export function readMilk(name: string, text: string, sound = './examples/night-loop.ogg'): Opened {
  const file = parts(text);
  const missing = new Set<string>();
  if (file.isEmpty) throw new Error('This isn’t a MilkDrop preset');
  let flow: Flow = { ...emptyFlow(name), length: 128 };
  const wide = flow.width / flow.height;
  const tall = 1 / wide;

  // ── Adding nodes ──
  const wire = (from: Wire, to: number, input: number) => {
    const source = typeof from === 'number' ? { node: from, output: 0 } : { node: from[0], output: from[1] };
    if (!canConnect(edits.byId(flow), source, to, input))
      throw new Error(`Input ${input} of ${edits.byId(flow).get(to)?.name} doesn’t take that`);
    flow = edits.connect(flow, source, to, input);
  };
  const add = (
    kind: string,
    label: string,
    settings: Record<string, SettingValue | boolean> = {},
    inputs: (Wire | null)[] = [],
  ) => {
    const [next, id] = edits.add(flow, kind, 0, 0);
    flow = edits.change(next, id, { name: label });
    for (const [key, value] of Object.entries(settings)) {
      const it = KINDS.get(kind)!.settings.find((s) => s.key === key);
      if (!it) throw new Error(`${kind} has no ${key}`);
      flow = edits.set(
        flow,
        id,
        key,
        it.kind === 'choice' && typeof value === 'string'
          ? it.options.indexOf(value)
          : typeof value === 'boolean'
            ? Number(value)
            : value,
      );
    }
    inputs.forEach((from, input) => {
      if (from !== null) wire(from, id, input);
    });
    return id;
  };

  // ── What the preset works out in each frame ──
  const read = (code: string, where: string): Tree[] => {
    try {
      return readEel(code);
    } catch (error) {
      missing.add(`${where}: ${(error as Error).message}`);
      return [];
    }
  };
  const write = (list: Tree[], names: Names, where: string) => {
    const it = writeFormula(list, names);
    for (const name of it.left) missing.add(`${where}: ${name}()`);
    return it;
  };
  const knobs = Object.fromEntries(KNOBS.map(([key, name, usual]) => [name, file.number(key, usual)]));
  const always: Record<string, string> = {
    time: 't',
    frame: 'floor(t * 60)',
    fps: '(1 / max(dt, 0.001))',
    progress: `(t / ${flow.length})`,
    meshx: '48',
    meshy: '36',
    pixelsx: String(flow.width),
    pixelsy: String(flow.height),
    aspectx: '1',
    aspecty: show(wide),
    monitor: '0',
  };
  const init = read(file.code('per_frame_init_'), 'Its start');
  const first = firstValues(init, {
    ...knobs,
    meshx: 48,
    meshy: 36,
    pixelsx: flow.width,
    pixelsy: flow.height,
    aspectx: 1,
    aspecty: wide,
  });
  const isReset = (name: string) => name in knobs || Q.includes(name);
  const frame = write(
    read(file.code('per_frame_'), 'In each frame'),
    {
      first,
      given: (name) =>
        always[name] ??
        MUSIC[name] ??
        (isReset(name) ? show(name in knobs ? knobs[name] : (first[name] ?? 0)) : undefined),
    },
    'In each frame',
  );
  const isSet = (name: string) => frame.now.has(name);
  const music = add('audio', 'Music', { file: sound });
  const levels = add('levels', 'Music levels', {}, [music]);
  const inFrame = add('formula', 'In each frame', {}, [
    [levels, 0],
    [levels, 1],
  ]);
  const given = add('formula', 'What the other parts get', {}, [inFrame, null]);
  const passed: string[] = [];
  /** Which channel of "What the other parts get" has it. */
  const channel = (name: string) => {
    if (!passed.includes(name)) passed.push(name);
    return passed.indexOf(name);
  };
  const isAlive = (name: string) => isSet(name) || name in MUSIC;
  /** A name of the preset, for the formulas that come after: a number, or a channel of the input `a` or `b`. */
  const from =
    (input: 'a' | 'b') =>
    (name: string): string | undefined => {
      if (name === 'fps') return '60';
      if (always[name] && !isSet(name)) return always[name];
      if (isAlive(name)) return `${input}${channel(name) + 1}`;
      return isReset(name)
        ? show(name in knobs ? knobs[name] : (first[name] ?? 0))
        : /^reg\d\d$/.test(name)
          ? show(first[name] ?? 0)
          : undefined;
    };
  const a = from('a');
  const b = from('b');
  const drive = (node: number, key: string, name: string, amount = 1) => {
    if (isAlive(name))
      flow = edits.drive(edits.set(flow, node, key, 0), node, {
        key,
        part: 0,
        from: { node: given, output: 0 },
        channel: channel(name),
        amount,
      });
    else flow = edits.set(flow, node, key, knobs[name] * amount);
  };

  // ── Sounds as lines ──
  const sounds = new Map<string, number>();
  const heard = (which: 'wave' | 'later' | 'spectrum', make: () => number) =>
    sounds.get(which) ?? (sounds.set(which, make()), sounds.get(which)!);
  const wave = () =>
    heard('wave', () => add('steadyWave', 'The wave', { length: 12, how: 'Both sides together' }, [music]));
  /** The right side beside the left one a little later, which is what makes round shapes of two lines. */
  const later = () =>
    heard('later', () =>
      add('steadyWave', 'Right, and left a little later', { length: 12, how: 'Both sides together' }, [
        add('mix', 'Side by side', { how: 'Side by side' }, [
          add('channels', 'Right', { first: 2 }, [music]),
          add('delay', 'A little later', { seconds: 0.0007 }, [add('channels', 'Left', { first: 1 }, [music])]),
        ]),
      ]),
    );
  const bands = () =>
    heard('spectrum', () =>
      add('spectrum', 'Its pitches', { bands: 512, low: 20, high: 16000, fall: 0.1, along: true }, [music]),
    );

  // ── What goes on top of the picture, in MilkDrop's order ──
  const before = add('feedback', 'The frame before', { keep: 1, zoom: 1, exact: true, stops: true });
  let picture = 0;
  const tops: { image: number; mode: 'Over' | 'Add' }[] = [];
  const line = (
    label: string,
    points: number,
    { isThick = false, isDots = false, adds = false, closed = false, each = 0 },
  ) => {
    tops.push({
      mode: adds ? 'Add' : 'Over',
      image: add(
        'pointLine',
        label,
        { line: ((isThick ? 2 : 1) / flow.height) * (isDots ? 1.6 : 1.1), dots: isDots, closed, each },
        [points],
      ),
    });
  };

  const shapes = () => {
    for (let k = 0; k < 16; k++) {
      const get = (key: string, usual: number) => file.number(`shapecode_${k}_${key}`, usual);
      const label = `Shape ${k + 1}`;
      if (!get('enabled', 0)) continue;
      const base: Record<string, number> = {
        sides: 4,
        additive: 0,
        thick: 0,
        textured: 0,
        instances: 1,
        num_inst: 1,
        x: 0.5,
        y: 0.5,
        rad: 0.1,
        ang: 0,
        tex_ang: 0,
        tex_zoom: 1,
        r: 1,
        g: 0,
        b: 0,
        a: 1,
        r2: 0,
        g2: 1,
        b2: 0,
        a2: 0,
        border_r: 1,
        border_g: 1,
        border_b: 1,
        border_a: 0.1,
      };
      for (const key of Object.keys(base)) base[key] = get(key, base[key]);
      base.thick = get('thickoutline', base.thick);
      const count = Math.max(1, Math.min(1024, Math.round(base.num_inst)));
      const start = firstValues(read(file.code(`shape_${k}_init`), label), { ...first, ...base });
      const code = read(file.code(`shape_${k}_per_frame`), label);
      const names = (instance: string): Names => ({
        first: start,
        given: (it) =>
          it === 'instance' ? instance : it in base ? show(base[it]) : T.includes(it) ? show(start[it] ?? 0) : a(it),
      });
      // The first one says what all of them have in common.
      const one = write(code, names('0'), label);
      const value = (it: string) => one.now.get(it) ?? show(base[it]);
      const common = [
        'sides',
        'ang',
        'tex_ang',
        'tex_zoom',
        'r2',
        'g2',
        'b2',
        'a',
        'a2',
        'border_r',
        'border_g',
        'border_b',
        'border_a',
        'x',
        'y',
        'rad',
        'r',
        'g',
        'b',
      ];
      const all = add(
        'formula',
        label,
        { code: [...one.lines, ...common.map((it) => `its_${it} = ${value(it)}`)].join('\n') },
        [given],
      );
      const place = (it: string) => one.lines.length + common.indexOf(it);
      const its = (it: string) => `a${place(it) + 1}`;
      const last = (now: (it: string) => string) => [
        `x = (${now('x')} * 2 - 1) * ${show(wide)}`,
        `y = 1 - ${now('y')} * 2`,
        `size = ${now('rad')}`,
        ...['r', 'g', 'b'].map((it) => `${it} = clamp(${now(it)}, 0, 1)`),
      ];
      let points: number;
      if (count === 1)
        points = add('formulaPoints', `Where ${label.toLowerCase()} is`, { count: 1, code: last(its).join('\n') }, [
          null,
          all,
        ]);
      else {
        const many = write(code, names('n'), label);
        const now = (it: string) => many.now.get(it) ?? show(base[it]);
        points = add(
          'formulaPoints',
          `${count} of ${label.toLowerCase()}`,
          {
            count,
            code: [
              ...many.lines,
              `way = ${now('ang')}`,
              `clear = clamp(${now('a')}, 0, 1)`,
              ...last(now),
              'dx = cos(way)',
              'dy = sin(way)',
              'opacity = clear',
            ].join('\n'),
          },
          [null, given],
        );
      }
      const stamp = add(
        'stamps',
        `Draws ${label.toLowerCase()}`,
        {
          size: 1,
          way: count > 1,
          adds: base.additive > 0.5,
          own: true,
          inner: 1,
          line: (base.thick > 0.5 ? 4 : 2) / flow.height,
          turn: 45,
          spin: 45,
        },
        [points, base.textured > 0.5 ? before : null],
      );
      const to = (key: string, it: string, amount = 1, part = 0) => {
        if (one.now.has(it)) {
          if (KINDS.get('stamps')!.settings.find((s) => s.key === key)!.kind === 'color') {
            const now = [...(edits.byId(flow).get(stamp)!.settings[key] as number[])];
            now[part] = 0;
            flow = edits.set(flow, stamp, key, now as [number, number, number]);
          } else if (key !== 'turn' && key !== 'spin') flow = edits.set(flow, stamp, key, 0);
          flow = edits.drive(flow, stamp, { key, part, from: { node: all, output: 0 }, channel: place(it), amount });
        } else if (key === 'edge' || key === 'lineColor') {
          const now = [...(edits.byId(flow).get(stamp)!.settings[key] as number[])];
          now[part] = base[it];
          flow = edits.set(flow, stamp, key, now as [number, number, number]);
        } else flow = edits.set(flow, stamp, key, base[it] * amount + (key === 'turn' || key === 'spin' ? 45 : 0));
      };
      const degrees = 180 / Math.PI;
      to('sides', 'sides');
      if (count === 1) {
        to('turn', 'ang', degrees);
        to('inner', 'a');
      }
      to('outer', 'a2');
      to('zoom', 'tex_zoom');
      to('spin', 'tex_ang', degrees);
      to('lineOpacity', 'border_a');
      (['r', 'g', 'b'] as const).forEach((c, i) => {
        to('edge', `${c}2`, 1, i);
        to('lineColor', `border_${c}`, 1, i);
      });
      tops.push({ image: stamp, mode: 'Over' });
    }
  };

  const waves = () => {
    for (let k = 0; k < 16; k++) {
      const get = (key: string, usual: number) => file.number(`wavecode_${k}_${key}`, usual);
      const label = `Wave ${k + 1}`;
      if (!get('enabled', 0)) continue;
      const base: Record<string, number> = {
        samples: get('samples', 512),
        r: get('r', 1),
        g: get('g', 1),
        b: get('b', 1),
        a: get('a', 1),
      };
      const isSpectrum = get('bSpectrum', 0) > 0.5;
      const isDots = get('bUseDots', 0) > 0.5;
      const start = firstValues(read(file.code(`wave_${k}_init`), label), { ...first, ...base });
      const one = write(
        read(file.code(`wave_${k}_per_frame`), label),
        { first: start, given: (it) => (it in base ? show(base[it]) : T.includes(it) ? show(start[it] ?? 0) : a(it)) },
        label,
      );
      const extra: string[] = [];
      const value = (it: string) =>
        one.now.get(it) ?? (it in base ? show(base[it]) : T.includes(it) ? show(start[it] ?? 0) : a(it));
      const told = (it: string) => {
        const now = value(it);
        if (now === undefined || /^[\d.]+$/.test(now) || now === 't') return now;
        if (!extra.includes(it)) extra.push(it);
        return `b${one.lines.length + extra.indexOf(it) + 1}`;
      };
      const mult = get('scaling', 1) * file.number('fWaveScale', 1) * (isSpectrum ? 1 : 0.5);
      const sound = (side: number) => `(a${isSpectrum ? '' : side} * ${show(mult)})`;
      const at = write(
        read(file.code(`wave_${k}_per_point`), label),
        {
          first: {},
          given: (it) =>
            ({ sample: 'i', value1: sound(1), value2: sound(2), x: `(0.5 + ${sound(1)})`, y: `(0.5 + ${sound(2)})` })[
              it
            ] ?? told(it),
        },
        label,
      );
      const now = (it: string) =>
        at.now.get(it) ?? { x: `(0.5 + ${sound(1)})`, y: `(0.5 + ${sound(2)})` }[it] ?? told(it)!;
      const code = [
        ...at.lines,
        `x = (${now('x')} * 2 - 1) * ${show(wide)}`,
        `y = (1 - ${now('y')} * 2) * ${show(wide)}`,
        ...['r', 'g', 'b'].map((it) => `${it} = clamp(${now(it)}, 0, 1)`),
        `opacity = clamp(${now('a')}, 0, 1)`,
      ].join('\n');
      const count = one.now.has('samples')
        ? one.lines.length + (extra.includes('samples') ? extra.indexOf('samples') : extra.push('samples') - 1)
        : -1;
      const all = add(
        'formula',
        label,
        { code: [...one.lines, ...extra.map((it) => `its_${it} = ${value(it)}`)].join('\n') || 'nothing = 0' },
        [given],
      );
      const points = add(
        'formulaPoints',
        `Where ${label.toLowerCase()} goes`,
        { count: Math.max(2, Math.min(512, Math.round(base.samples))), code },
        [null, isSpectrum ? bands() : wave(), all],
      );
      if (count >= 0)
        flow = edits.drive(edits.set(flow, points, 'count', 0), points, {
          key: 'count',
          part: 0,
          from: { node: all, output: 0 },
          channel: count,
          amount: 1,
        });
      line(`Draws ${label.toLowerCase()}`, points, {
        isThick: get('bDrawThick', 0) > 0.5,
        isDots,
        adds: get('bAdditive', 0) > 0.5,
      });
    }
  };

  /** The line that every preset has, in one of eight ways. */
  const mainWave = () => {
    if (!isSet('wave_a') && knobs.wave_a <= 0.001) return;
    if (isSet('wave_mode')) missing.add('The way that its wave is drawn changes with the music');
    const mode = ((Math.round(knobs.wave_mode) % 8) + 8) % 8;
    const scale = show(file.number('fWaveScale', 1));
    const it = (key: string) => b(key)!;
    const X = `(${it('wave_x')} * 2 - 1) * ${show(wide)}`;
    const Y = `${it('wave_y')} * 2 - 1`;
    const L = `a1 * ${scale}`;
    const R = `a2 * ${scale}`;
    const way = `${it('wave_mystery')}`;
    const isRound = mode === 0;
    const isTwo = mode === 7;
    const both =
      `(${R}) * 0.25 * (i < 0.5) + (${L}) * 0.25 * (i > 0.5) + ` + `((i > 0.5) * 2 - 1) * pow(${it('wave_y')}, 2)`;
    const slanted = [
      `turned = 1.57 * (${way})`,
      `along = ${isTwo ? 'fract(i * 1.999)' : 'i'} * 2 - 1`,
      `side = ${isTwo ? both : `(${L}) * 0.25`}`,
      `x = along * 2 * cos(turned) * ${show(wide)} - side * sin(turned) + ${isTwo ? '0' : X}`,
      `y = along * 2 * sin(turned) + side * cos(turned) + ${isTwo ? '0' : Y}`,
    ];
    const places = [
      [
        `far_out = 0.5 + 0.4 * mix(${R}, ${L}, smoothstep(0.9, 1, i)) + ${way}`,
        'turned = i * 2 * pi + t * 0.2',
        `x = far_out * cos(turned) + ${X}`,
        `y = far_out * sin(turned) + ${Y}`,
      ],
      [
        `far_out = 0.53 + 0.43 * (${R}) + ${way}`,
        `turned = (${L}) * 1.57 + t * 2.3`,
        `x = far_out * cos(turned) + ${X}`,
        `y = far_out * sin(turned) + ${Y}`,
      ],
      [`x = (${R}) + ${X}`, `y = (${L}) + ${Y}`],
      [`x = (${R}) + ${X}`, `y = (${L}) + ${Y}`],
      [`x = (i * 2 - 1 + 0.44 * (${R})) * ${show(wide)} + ${X}`, `y = (${L}) * 0.47 + ${Y}`],
      [
        `one = 2 * (${R}) * (${L})`,
        `two = pow(${R}, 2) - pow(${L}, 2)`,
        `x = one * cos(t * 0.3) - two * sin(t * 0.3) + ${X}`,
        `y = one * sin(t * 0.3) + two * cos(t * 0.3) + ${Y}`,
      ],
      slanted,
      slanted,
    ][mode];
    // From here on, `a` is the sound and `b` is what the preset worked out.
    const most =
      knobs.wave_brighten > 0.5 ? `max(max(max(${it('wave_r')}, ${it('wave_g')}), ${it('wave_b')}), 0.01)` : '1';
    const [low, high] = [file.number('fModWaveAlphaStart', 0.75), file.number('fModWaveAlphaEnd', 0.95)];
    const byVolume =
      file.number('bModWaveAlphaByVolume', 0) > 0.5
        ? ` * clamp(((${b('bass')} + ${b('mid')} + ${b('treb')}) / 3 - ${show(low)}) / ${show(high - low || 1)}, 0, 1)`
        : '';
    const weak =
      mode === 1 ? ' * 1.25' : mode === 2 || mode === 5 ? ' * 0.2' : mode === 3 ? ` * 0.22 * pow(${b('treb')}, 2)` : '';
    const isDots = knobs.wave_usedots > 0.5;
    const points = add(
      'formulaPoints',
      'Where its line goes',
      {
        count: isTwo ? 480 : 400,
        code: [
          `most = ${most}`,
          ...places,
          ...['r', 'g', 'b'].map((c) => `${c} = clamp(${it(`wave_${c}`)} / most, 0, 1)`),
          `opacity = clamp(${it('wave_a')}${byVolume}${weak}, 0, 1)`,
        ].join('\n'),
      },
      [null, mode === 1 || mode === 2 || mode === 3 || mode === 5 ? later() : wave(), given],
    );
    line('Draws its line', points, {
      isThick: knobs.wave_thick > 0.5,
      isDots,
      adds: knobs.wave_additive > 0.5,
      closed: isRound,
      each: isTwo ? 240 : 0,
    });
  };

  const borders = () => {
    if (knobs.darken_center > 0.5)
      tops.push({
        mode: 'Over',
        image: add('stamps', 'Darkens the middle', { size: 0.05, sides: 4, inner: 3 / 32, outer: 0 }, [
          add('formulaPoints', 'The middle', { count: 1, code: 'x = 0\ny = 0\nr = 0\ng = 0\nb = 0' }),
        ]),
      });
    for (const [key, label, inside] of [
      ['ob', 'Outer border', '0'],
      ['ib', 'Inner border', b('ob_size')!],
    ] as const) {
      if (!isSet(`${key}_a`) && knobs[`${key}_a`] <= 0.001) continue;
      if (!isSet(`${key}_size`) && knobs[`${key}_size`] <= 0) continue;
      const it = (name: string) => b(`${key}_${name}`)!;
      const points = add(
        'formulaPoints',
        `${label}, its corners`,
        {
          count: 4,
          code: [
            `from_edge = ${inside} + ${it('size')} * 0.5`,
            `x = ((n > 0.5) * (n < 2.5) * 2 - 1) * (1 - from_edge) * ${show(wide)}`,
            'y = ((n > 1.5) * 2 - 1) * (1 - from_edge)',
            ...['r', 'g', 'b'].map((c) => `${c} = ${it(c)}`),
            `opacity = clamp(${it('a')}, 0, 1)`,
          ].join('\n'),
        },
        [null, null, given],
      );
      const image = add('pointLine', label, { closed: true, glow: 0 }, [points]);
      // A line of 1 is as high as the image, and a border of 1 only half as high.
      drive(image, 'line', `${key}_size`, 0.5);
      tops.push({ mode: 'Over', image });
    }
    if (file.number('mv_a', file.number('bMotionVectorsOn', 0)) > 0.001 && file.number('nMotionVectorsX', 12) >= 1)
      missing.add('The dots that show how it moves');
  };

  // ── Where each place of the picture comes from ──
  const comp = file.code('comp_').trim();
  const warp = file.code('warp_').trim();
  const pixel = file.code('per_pixel_');
  const move = () => {
    const X = '((x + 1) * 0.5)';
    const Y = `(0.5 - y * ${show(tall / 2)})`;
    const own: Record<string, string> = { x: X, y: Y, rad: 'its_rad', ang: 'its_ang' };
    const it = write(
      read(pixel, 'At each place'),
      { first: {}, isForgetful: true, given: (key) => own[key] ?? a(key) },
      'At each place',
    );
    const now = (key: string) => it.now.get(key) ?? a(key)!;
    const is = (key: string, number: number) => now(key) === show(number);
    const speed = file.number('fWarpAnimSpeed', 1);
    const one = show(1 / (file.number('fWarpScale', 1) || 1));
    const lines = [
      `its_rad = sqrt(x * x + y * y * ${show(tall * tall)})`,
      `its_ang = atan2(y * ${show(tall)}, x)`,
      'its_ang = its_ang + 2 * pi * (its_ang < 0)',
      ...it.lines,
    ];
    lines.push(
      is('zoomexp', 1)
        ? `its_zoom = ${now('zoom')}`
        : `its_zoom = pow(max(${now('zoom')}, 0.0001), pow(max(${now('zoomexp')}, 0.0001), its_rad * 2 - 1))`,
      'u = x * 0.5 / its_zoom + 0.5',
      `v = 0.5 - y * ${show(tall / 2)} / its_zoom`,
    );
    if (!is('sx', 1)) lines.push(`u = (u - ${now('cx')}) / ${now('sx')} + ${now('cx')}`);
    if (!is('sy', 1)) lines.push(`v = (v - ${now('cy')}) / ${now('sy')} + ${now('cy')}`);
    if (!is('warp', 0)) {
      const at = `t * ${show(speed)}`;
      lines.push(
        `f0 = 11.68 + 4 * cos(${at} * 1.413 + 10)`,
        `f1 = 8.77 + 3 * cos(${at} * 1.113 + 7)`,
        `f2 = 10.54 + 3 * cos(${at} * 1.233 + 3)`,
        `f3 = 11.49 + 4 * cos(${at} * 0.933 + 5)`,
        `u = u + ${now('warp')} * 0.0035 * (sin(${at} * 0.333 + ${one} * (x * f0 - y * f3)) + cos(${at} * ` +
          `0.753 - ${one} * (x * f1 - y * f2)))`,
        `v = v + ${now('warp')} * 0.0035 * (cos(${at} * 0.375 - ${one} * (x * f2 + y * f1)) + sin(${at} * ` +
          `0.825 + ${one} * (x * f0 + y * f3)))`,
      );
    }
    if (!is('rot', 0))
      lines.push(
        `right = u - ${now('cx')}`,
        `down = v - ${now('cy')}`,
        `u = right * cos(${now('rot')}) - down * sin(${now('rot')}) + ${now('cx')}`,
        `v = right * sin(${now('rot')}) + down * cos(${now('rot')}) + ${now('cy')}`,
      );
    if (!is('dx', 0)) lines.push(`u = u - ${now('dx')}`);
    if (!is('dy', 0)) lines.push(`v = v - ${now('dy')}`);
    lines.push(`v = (v - 0.5) * ${show(wide)} + 0.5`);
    const wraps = knobs.wrap > 0.5;
    const edge = (text: string) => (wraps || warp ? text : `clamp(${text}, -0.999, 0.999)`);
    lines.push(`from_x = ${edge('u * 2 - 1')}`, `from_y = ${edge('1 - v * 2')}`);
    if (!warp) lines.push(`light = ${a('decay')}`);
    return add(
      'formulaMove',
      warp ? 'Where each place comes from' : 'Moves the picture',
      { code: lines.join('\n'), edges: 'Repeat', gives: warp ? 'How far each place is moved' : 'The image' },
      [before, given],
    );
  };

  // ── Shaders of the preset ──
  const real = (it: number) => (Number.isInteger(it) ? `${it}.0` : String(it));
  const shader = (label: string, code: string, image: number, moved: number | null): number | null => {
    const used = [1, 2, 3].filter((k) => new RegExp(`(GetBlur${k}|sampler_blur${k})\\b`, 'i').test(code));
    const room = moved === null ? 3 : 2;
    // An image has room for four, so the middle blur is made of the other two.
    const blurs = used.length > room ? [1, 3] : used;
    const letter = (k: number) => 'abcd'[(moved === null ? 1 : 2) + blurs.indexOf(k)];
    const blur = (k: number, uv: string) =>
      blurs.includes(k)
        ? `${letter(k)}(${uv})`
        : k === 2 && blurs.length === 2
          ? `mix(${letter(1)}(${uv}), ${letter(3)}(${uv}), 0.5)`
          : `a(${uv})`;
    const number = (key: string) => (isAlive(key) ? `num(${channel(key)})` : real(first[key] ?? 0));
    const noises = new Set<string>();
    const names: Shades['names'] = {
      uv: { code: 'md_uv', n: 2 },
      uv_orig: { code: 'md_uv_orig', n: 2 },
      rad: { code: 'md_rad', n: 1 },
      ang: { code: 'md_ang', n: 1 },
      hue_shader: { code: 'md_hue(md_uv_orig)', n: 3 },
      time: { code: 'time', n: 1 },
      fps: { code: '60.0', n: 1 },
      frame: { code: 'floor(time * 60.0)', n: 1 },
      progress: { code: `(time / ${real(flow.length)})`, n: 1 },
      texsize: { code: 'vec4f(size, 1.0 / size)', n: 4 },
      aspect: { code: `vec4f(1.0, ${real(tall)}, 1.0, ${real(wide)})`, n: 4 },
      rand_frame: { code: 'drop_grain(vec3i(i32(time * 60.0), 7, 3), 65536, 9u)', n: 4 },
      rand_preset: { code: 'vec4f(0.37, 0.81, 0.14, 0.62)', n: 4 },
      m_pi: { code: '3.14159265', n: 1 },
      m_pi_2: { code: '6.28318531', n: 1 },
      m_inv_pi_2: { code: '0.15915494', n: 1 },
      ...Object.fromEntries(
        ['slow_roam_cos', 'roam_cos', 'slow_roam_sin', 'roam_sin'].map((key) => [
          key,
          {
            code:
              `(0.5 + 0.5 * ${key.slice(-3)}(time * ` +
              `${key.startsWith('slow') ? 'vec4f(0.005, 0.008, 0.013, 0.022)' : 'vec4f(0.3, 1.3, 5.0, 20.0)'}))`,
            n: 4,
          },
        ]),
      ),
      ...Object.fromEntries(
        ['lq', 'mq', 'hq'].map((it) => [
          `texsize_noise_${it}`,
          { code: 'vec4f(256.0, 256.0, 0.00390625, 0.00390625)', n: 4 },
        ]),
      ),
      texsize_noise_lq_lite: { code: 'vec4f(32.0, 32.0, 0.03125, 0.03125)', n: 4 },
      ...Object.fromEntries(
        [
          ['s', 0],
          ['d', 0.06],
          ['f', 0.5],
          ['vf', 1.8],
          ['uf', 6],
        ].flatMap(([kind, speed]) =>
          [1, 2, 3, 4].map((k) => [`rot_${kind}${k}`, { code: `md_turned(${k}.0, ${real(Number(speed))})`, n: 33 }]),
        ),
      ),
      ...Object.fromEntries(
        ['lq', 'hq'].map((it) => [`texsize_noisevol_${it}`, { code: 'vec4f(32.0, 32.0, 0.03125, 0.03125)', n: 4 }]),
      ),
    };
    for (const key of [...Q, ...Object.keys(MUSIC)])
      Object.defineProperty(names, key, { enumerable: true, get: () => ({ code: number(key), n: 1 }) });
    'abcdefgh'.split('').forEach((c, i) =>
      Object.defineProperty(names, `_q${c}`, {
        enumerable: true,
        get: () => ({ code: `vec4f(${[1, 2, 3, 4].map((k) => number(`q${i * 4 + k}`)).join(', ')})`, n: 4 }),
      }),
    );
    let body: string;
    try {
      body = wgslOf(code, {
        names,
        calls: {
          getmain: { name: 'md_main', takes: [2], gives: 3 },
          getpixel: { name: 'md_main', takes: [2], gives: 3 },
          getblur1: { name: 'md_blur1', takes: [2], gives: 3 },
          getblur2: { name: 'md_blur2', takes: [2], gives: 3 },
          getblur3: { name: 'md_blur3', takes: [2], gives: 3 },
          lum: { name: 'md_lum', takes: [3], gives: 1 },
        },
        sample: (sampler, uv, is3d) => {
          const it = sampler.toLowerCase().replace(/^sampler_/, '');
          const k = Number(/^blur([123])$/.exec(it)?.[1] ?? 0);
          if (k) return blur(k, uv);
          const [, way, which] = /^(?:(f[wc]|p[wc])_)?(.*)$/.exec(it)!;
          if (which === 'main')
            return way === 'fc'
              ? `a(${uv})`
              : way === 'pc'
                ? `md_sharp(${uv})`
                : way === 'pw'
                  ? `md_sharp(fract(${uv}))`
                  : moved === null && !way
                    ? `a(${uv})`
                    : `a(fract(${uv}))`;
          const noise = which.replace(/_lite$/, '');
          if (NOISES[noise] && is3d === noise.startsWith('noisevol')) {
            noises.add(noise);
            return `${noise}(${uv})`;
          }
          missing.add(`${label}: its picture “${which}”. It gets noise in its place`);
          noises.add(is3d ? 'noisevol_hq' : 'noise_hq');
          return is3d ? `noisevol_hq(${uv})` : `noise_hq(${uv})`;
        },
      });
    } catch (error) {
      missing.add(`${label}: its shader, as it can’t be read. ${(error as Error).message}`);
      return null;
    }
    const uses = (word: string) => new RegExp(`\\b${word}\\b`).test(body);
    const all = [
      '// Made from the HLSL of the preset.',
      body.trim(),
      '',
      '// What MilkDrop has for its presets.',
      'var<private> md_uv: vec2f; var<private> md_uv_orig: vec2f; var<private> md_rad: f32; var<private> md_ang: f32;',
      'fn md_main(uv: vec2f) -> vec3f { return a(uv).rgb; }',
      'fn md_lum(it: vec3f) -> f32 { return dot(it, vec3f(0.32, 0.49, 0.29)); }',
      'fn md_sharp(uv: vec2f) -> vec4f { return a((floor(uv * size) + 0.5) / size); }',
      ...[1, 2, 3]
        .filter((k) => uses(`md_blur${k}`))
        .map((k) => `fn md_blur${k}(uv: vec2f) -> vec3f { return ${blur(k, 'uv')}.rgb; }`),
      ...(uses('md_hue') ? [CORNERS] : []),
      ...(uses('md_turned') ? [TURNED] : []),
      ...[...noises].map((it) => NOISES[it]),
      ...(noises.size || uses('drop_grain') ? [GRAIN] : []),
      `fn color(uv: vec2f) -> vec4f {
  let p = (uv * 2.0 - 1.0) * vec2f(1.0, ${real(-tall)});
  md_uv_orig = uv; md_uv = uv${moved === null ? '' : ' + b(uv).xy'};
  md_rad = length(p); md_ang = atan2(p.y, p.x); if (md_ang < 0.0) { md_ang += 6.28318531; }
  return vec4f(clamp(preset(), vec3f(0.0), vec3f(1.0)), 1.0);
}`,
    ].join('\n');
    const images = blurs.map((k) => add('blur', `Blur ${k}`, { size: [0.0106, 0.0236, 0.049][k - 1] }, [image]));
    const inputs = [image, ...(moved === null ? [] : [moved]), ...images];
    return add('shader', label, { code: all }, [
      ...Array.from({ length: 4 }, (_, i) => inputs[i] ?? null),
      /\bnum\(/.test(all) ? given : null,
    ]);
  };

  const place = move();
  const made = warp ? shader('Moves the picture', warp, before, place) : null;
  if (warp && made === null) flow = edits.set(flow, place, 'gives', 0);
  // The first frame is empty, and what is moved gets fainter, so there is black below.
  picture =
    made ??
    add('blend', 'On black', { mode: 'Over' }, [
      add('gradient', 'Black', { from: [0, 0, 0], middle: [0, 0, 0], to: [0, 0, 0] }),
      place,
    ]);
  shapes();
  waves();
  mainWave();
  borders();
  // Those next to each other that go on in the same way are one node.
  while (tops.length) {
    const { mode } = tops[0];
    const these: number[] = [];
    while (tops[0]?.mode === mode && these.length < 3) these.push(tops.shift()!.image);
    picture = add(these.length === 1 ? 'blend' : 'layers', 'New on top of old', { mode }, [picture, ...these]);
  }
  wire(picture, before, 0);

  // ── How it is shown ──
  let shown = comp ? shader('Shows it', comp, picture, null) : null;
  if (shown === null) {
    shown = picture;
    if (isSet('echo_alpha') || knobs.echo_alpha > 0.001) {
      const turned = Math.round(knobs.echo_orient) % 4;
      const z = a('echo_zoom')!;
      const echo = add(
        'formulaMove',
        'Its echo',
        {
          edges: 'Repeat',
          code:
            `from_x = ${turned % 2 ? '0 - ' : ''}x / max(${z}, 0.01)\n` +
            `from_y = ${turned > 1 ? '0 - ' : ''}y / max(${z}, 0.01)`,
        },
        [picture, given],
      );
      shown = add('blend', 'With its echo', { mode: 'Over' }, [picture, echo]);
      drive(shown, 'amount', 'echo_alpha');
    }
    // Two steps, as the second one starts from what the first one gives.
    const looks = add('color', 'Brighter', { invert: 0 }, [shown]);
    drive(looks, 'brightness', 'gamma');
    shown = looks;
    if (knobs.brighten > 0.5) shown = add('color', 'Brightens dark places', { gamma: 2 }, [shown]);
    if (knobs.darken > 0.5) shown = add('color', 'Darkens', { gamma: 0.5 }, [shown]);
    if (knobs.solarize > 0.5)
      shown = add('color', 'Twice as bright', { brightness: 4 }, [
        add('blend', 'Dark where it is bright', { mode: 'Multiply' }, [
          shown,
          add('color', 'Turned around', { invert: 1 }, [shown]),
        ]),
      ]);
    if (knobs.invert > 0.5) shown = add('color', 'Inverted', { invert: 1 }, [shown]);
  }
  add('screen', 'Screen', {}, [shown]);
  add('speaker', 'Speaker', {}, [music]);

  flow = edits.set(flow, inFrame, 'code', frame.lines.join('\n') || 'nothing = 0');
  // What the preset doesn't change itself comes from the music, which the first formula has.
  const heardHere = passed.filter((it) => !isSet(it));
  if (heardHere.length)
    flow = edits.set(
      flow,
      inFrame,
      'code',
      [...frame.lines, ...heardHere.map((it) => `${it} = ${MUSIC[it]}`)].join('\n'),
    );
  const lineOf = (it: string) => {
    const own = frame.now.get(it);
    if (own === undefined) return frame.lines.length + heardHere.indexOf(it);
    return frame.lines.map((one) => one.startsWith(`${own} = `)).lastIndexOf(true);
  };
  flow = edits.set(
    flow,
    given,
    'code',
    passed.map((it) => `${it === 't' ? 'its_t' : it} = a${lineOf(it) + 1}`).join('\n') || 'nothing = 0',
  );

  return { flow: tidied(flow), missing: [...missing] };
}

function tidied(flow: Flow, within?: number) {
  const nodes = edits.byId(flow);
  return edits.tidy(flow, within, (node) => {
    const { inputs, outputs } = portsOf(nodes, node);
    return edits.HEADER + edits.previewOf(node) + Math.max(inputs.length, outputs.length) * edits.PORT + 10;
  });
}

/** Up to eight presets in one project: each is a group, and Scenes goes from one to the next on a beat. */
export function readMilks(files: { name: string; text: string }[], sound?: string): Opened {
  const missing: string[] = [];
  const all = files.slice(0, 8).flatMap((it) => {
    try {
      return [{ ...it, ...readMilk(it.name, it.text, sound) }];
    } catch (error) {
      missing.push(`${it.name}: ${(error as Error).message}`);
      return [];
    }
  });
  if (files.length > 8) missing.push(`${files.length - 8} more, as Scenes takes eight`);
  if (!all.length) throw new Error(missing.join('; '));
  let flow: Flow = { ...emptyFlow('Presets'), length: 128 };
  const music = all[0].flow.nodes.find((it) => it.kind === 'audio')!;
  const first = music.id;
  flow = { ...flow, nodes: [music] };
  const groups = all.map((it) => {
    missing.push(...it.missing.map((one) => `${it.name}: ${one}`));
    const up = edits.nextId(flow);
    const id = (old: number) => (it.flow.nodes.find((one) => one.id === old)!.kind === 'audio' ? first : old + up);
    const ends = ['audio', 'screen', 'speaker'];
    const nodes = it.flow.nodes
      .filter((one) => !ends.includes(one.kind))
      .map((one) => ({
        ...one,
        id: id(one.id),
        inputs: Object.fromEntries(
          Object.entries(one.inputs).map(([key, from]) => [key, { ...from, node: id(from.node) }]),
        ),
        drives: one.drives.map((d) => ({ ...d, from: { ...d.from, node: id(d.from.node) } })),
      }));
    const shown = id(it.flow.nodes.find((one) => one.kind === 'screen')!.inputs[0].node);
    // Its picture leaves the group because something outside looks at it.
    flow = { ...flow, nodes: [...flow.nodes, ...nodes] };
    const [next, screen] = edits.add(flow, 'screen', 0, 0);
    const [made, group] = edits.group(
      edits.connect(next, { node: shown, output: 0 }, screen, 0),
      new Set(nodes.map((one) => one.id)),
      it.name,
    );
    const image = edits.byId(made).get(screen)!.inputs[0];
    flow = tidied({ ...made, nodes: made.nodes.filter((one) => one.id !== screen) }, group);
    return image;
  });
  const add = (kind: string, name: string, settings: Record<string, SettingValue>, inputs: Record<number, Wire>) => {
    const [next, id] = edits.add(flow, kind, 0, 0);
    flow = edits.change(next, id, (it) => ({ name, settings: { ...it.settings, ...settings } }));
    for (const [input, from] of Object.entries(inputs))
      flow = edits.connect(
        flow,
        typeof from === 'number' ? { node: from, output: 0 } : { node: from[0], output: from[1] },
        id,
        Number(input),
      );
    return id;
  };
  const next = add(
    'someEvents',
    'Every 20 seconds or so',
    { gap: 20 },
    { 0: add('beat', 'On a beat', {}, { 0: first }) },
  );
  const scenes = add(
    'scenes',
    'One after the other',
    { seconds: 3 },
    { ...Object.fromEntries(groups.map((it, i) => [i, [it.node, it.output] as Wire])), 8: next },
  );
  add('screen', 'Screen', {}, { 0: scenes });
  add('speaker', 'Speaker', {}, { 0: first });
  return { flow: tidied(flow), missing };
}

/**
 * Makes a project of plain nodes out of each preset of ygg-drop, the MilkDrop-like visualizer beside this folder.
 * Its frame code becomes a Formula, its loop a Feedback, its blurs Blurs, and its two shaders Shaders.
 *
 *     npm run drops -- [folder to write to] [only these presets]
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { KINDS } from '../nodes/catalog.ts';
import * as edits from '../src/flow/edits.ts';
import { canConnect, emptyFlow, portsOf, type Flow, type SettingValue } from '../src/flow/types.ts';

const DROP = new URL('../../ygg-drop/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, DROP), 'utf8');

/** What a preset starts with, as in ygg-drop's `src/gpu/uniforms.ts`. */
const FIRST: Record<string, number> = {
  decay: 0.98, zoom: 1, zoomexp: 1, rot: 0, warp: 0, warpanimspeed: 1, warpscale: 1, cx: 0.5, cy: 0.5, dx: 0, dy: 0, sx: 1, sy: 1,
  wave_mode: 1, wave_r: 1, wave_g: 1, wave_b: 1, wave_a: 0.8, wave_scale: 1, wave_x: 0.5, wave_y: 0.5, wave_thick: 2, wave_additive: 0,
  ...Object.fromEntries(Array.from({ length: 32 }, (_, i) => [`q${i + 1}`, 0])),
};
/** The two outputs of Music levels, as the inputs A and B of a Formula. */
const MUSIC: Record<string, string> = { bass: 'a1', mid: 'a2', treb: 'a3', vol: 'a4', bass_att: 'b1', mid_att: 'b2', treb_att: 'b3', vol_att: 'b4', time: 't', fps: '(1 / dt)', PI: 'pi', TAU: '(2 * pi)' };
const SAME = new Set(['sin', 'cos', 'tan', 'abs', 'floor', 'ceil', 'round', 'fract', 'sqrt', 'exp', 'log', 'sign', 'min', 'max', 'pow', 'mix', 'clamp', 'smoothstep']);

/** An expression of the frame code in the words of a Formula, which has no `&&` and no `? :`. */
function expression(text: string, name: (it: string) => string): string {
  const parts = text.match(/\d*\.?\d+(?:e[+-]?\d+)?|[A-Za-z_]\w*|&&|\|\||[<>]=?|[-+*/%()?:,]/g) ?? [];
  let at = 0;
  const take = (it: string) => (parts[at] === it ? (at++, true) : false);
  const need = (it: string) => { if (!take(it)) throw new Error(`${it} is missing in: ${text}`); };
  const choice = (): string => {
    const test = or();
    if (!take('?')) return test;
    const yes = choice();
    need(':');
    return `mix(${choice()}, ${yes}, ${test})`;
  };
  const or = (): string => { let it = and(); while (take('||')) it = `max(${it}, ${and()})`; return it; };
  const and = (): string => { let it = compare(); while (take('&&')) it = `(${it}) * (${compare()})`; return it; };
  const compare = (): string => { const it = sum(); return take('>') || take('>=') ? `(${it} > ${sum()})` : take('<') || take('<=') ? `(${it} < ${sum()})` : it; };
  const chain = (next: () => string, signs: string[]) => (): string => { let it = next(); while (signs.includes(parts[at])) it = `${it} ${parts[at++]} ${next()}`; return it; };
  const sign = (): string => (take('-') ? `-${sign()}` : take('+') ? sign() : atom());
  const product = chain(sign, ['*', '/', '%']), sum = chain(product, ['+', '-']);
  const atom = (): string => {
    const it = parts[at++];
    if (it === undefined) throw new Error(`Something is missing in: ${text}`);
    if (it === '(') { const inner = choice(); need(')'); return `(${inner})`; }
    if (/^[\d.]/.test(it)) return String(Number(it));
    if (!take('(')) return name(it);
    const all: string[] = [];
    if (!take(')')) { do all.push(choice()); while (take(',')); need(')'); }
    if (it === 'above') return `(${all[0]} > ${all[1]})`;
    if (it === 'below') return `(${all[0]} < ${all[1]})`;
    if (!SAME.has(it)) throw new Error(`There is no ${it} in a Formula.`);
    return `${it}(${all.join(', ')})`;
  };
  const result = choice();
  if (at < parts.length) throw new Error(`Didn’t expect ${parts[at]} in: ${text}`);
  return result;
}
const assignments = (code: string) => code.replace(/\/\/.*$/gm, '').split(';').map((it) => it.trim()).filter(Boolean).map((it) => {
  const found = /^([A-Za-z_]\w*)\s*=\s*([^=][\s\S]*)$/.exec(it);
  if (!found) throw new Error(`This isn’t a plain “name = value”: ${it}`);
  return [found[1], found[2]] as const;
});

/** Two parts of ygg-drop's own prelude: what a pixel and a motion are, and how the picture moves. */
const PRELUDE = read('src/gpu/prelude.ts');
const between = (from: string, to: string) => PRELUDE.slice(PRELUDE.indexOf(from), PRELUDE.indexOf(to));
const PIXELS = between('struct Pixel {', '// ── sampling') + between('// ── helpers', 'struct VOut');
const noise2 = (name: string, size: number, seed: number) => `fn ${name}(uv: vec2f) -> vec4f { let p = uv * ${size}.0 - 0.5; let i = vec2i(floor(p)); let f = fract(p);
  return mix(mix(drop_grain(vec3i(i, 0), ${size}, ${seed}), drop_grain(vec3i(i + vec2i(1, 0), 0), ${size}, ${seed}), f.x), mix(drop_grain(vec3i(i + vec2i(0, 1), 0), ${size}, ${seed}), drop_grain(vec3i(i + 1, 0), ${size}, ${seed}), f.x), f.y); }`;
const noise3 = (name: string, size: number, seed: number) => `fn ${name}(at: vec3f) -> vec4f { let p = at * ${size}.0 - 0.5; let i = vec3i(floor(p)); let f = fract(p); var sum = vec4f(0.0);
  for (var k = 0; k < 8; k++) { let c = vec3i(k & 1, (k >> 1) & 1, k >> 2); let part = mix(1.0 - f, f, vec3f(c)); sum += part.x * part.y * part.z * drop_grain(i + c, ${size}, ${seed}); }
  return sum; }`;
/** ygg-drop has pictures of noise. Here it is worked out where it is needed, and goes around at the same size. */
const NOISES: Record<string, string> = { noise_lq: noise2('noise_lq', 256, 1), noise_mq: noise2('noise_mq', 64, 2), noise_hq: noise2('noise_hq', 16, 3), noisevol_lq: noise3('noisevol_lq', 32, 4), noisevol_hq: noise3('noisevol_hq', 8, 5) };
const GRAIN = `fn drop_grain(at: vec3i, size: i32, seed: u32) -> vec4f {
  let p = vec3u(((at % size) + size) % size); var h = (p.x * 1597334677u) ^ (p.y * 3812015801u) ^ (p.z * 2798796415u) ^ (seed * 2654435761u);
  h = (h ^ (h >> 16u)) * 2246822519u; h = (h ^ (h >> 13u)) * 3266489917u; h ^= h >> 16u;
  return vec4f(vec4u(h, h >> 8u, h >> 16u, h >> 24u) & vec4u(255u)) / 255.0;
}`;
const SOUNDS = `// Spectrum has the square root of how loud it is, and presets want decibels.
fn spectrum(t: f32) -> f32 { return clamp((40.0 * log(max(band(t), 1e-4)) / log(10.0) + 76.4) / 70.0, 0.0, 1.0); }`;

/** Draws the line of a wave or a spectrum over the picture. Each pixel only looks at the pieces of it that are near. */
const waveCode = (mode: number, adds: boolean) => {
  const isRound = mode === 2 || mode === 4, isSpectrum = mode === 3 || mode === 4;
  const level = (t: string) => (isSpectrum ? `spectrum(${t})` : `wave(${t})`);
  return `${isSpectrum ? `${SOUNDS}\n` : ''}const PIECES = 511.0;
fn level(t: f32) -> f32 { return ${isRound ? `mix(${level('t')}, ${level('1.0 - t')}, smoothstep(0.75, 1.0, t))` : level('t')}; }
// Where the line is, in pixels from the middle of the picture.
fn place(i: f32) -> vec2f {
  ${isRound ? `let t = fract(i / PIECES);
  let r = (${mode === 2 ? '0.4 + level(t) * 0.2' : '0.25 + level(t) * 0.35'} * u.wave_scale) * size.y * 0.5;
  return vec2f(cos(t * 6.2831853), sin(t * 6.2831853)) * r;` : `let t = i / PIECES;
  return vec2f(t * 2.0 - 1.0, u.wave_y * 2.0 - 1.0 + level(t) * ${mode === 3 ? '0.6' : '0.3'} * u.wave_scale) * size * 0.5;`}
}
fn color(uv: vec2f) -> vec4f {
  let below = a(uv); let half = max(u.wave_thick, 0.5) * 0.5;
  let p = (uv - 0.5) * vec2f(size.x, -size.y)${isRound ? ' - (vec2f(u.wave_x, u.wave_y) - 0.5) * size' : ''};
  let here = ${isRound ? 'fract(atan2(p.y, p.x) / 6.2831853) * PIECES' : '(p.x / size.x + 0.5) * PIECES'};
  let reach = i32(min(ceil((half + 1.0) * PIECES / ${isRound ? 'max(6.2831853 * length(p), 1.0)' : 'size.x'}) + 1.0, 12.0));
  var far = 1e6;
  for (var k = -reach; k <= reach; k++) {
    let i = floor(here) + f32(k);
    ${isRound ? '' : 'if (i < 0.0 || i >= PIECES) { continue; }\n    '}let from_ = place(i); let along = place(i + 1.0) - from_;
    far = min(far, length(p - from_ - along * clamp(dot(p - from_, along) / max(dot(along, along), 1e-6), 0.0, 1.0)));
  }
  let amount = clamp(half + 0.5 - far, 0.0, 1.0) * clamp(u.wave_a, 0.0, 1.0);
  let line = vec3f(u.wave_r, u.wave_g, u.wave_b);
  return vec4f(${adds ? 'below.rgb + line * amount' : 'mix(below.rgb, line, amount)'}, 1.0);
}`;
};

export function dropsOf(): { pack: string; name: string }[] {
  return readdirSync(new URL('packs/', DROP)).sort().flatMap((pack) => readdirSync(new URL(`packs/${pack}/`, DROP)).filter((it) => it.endsWith('.drop')).sort().map((it) => ({ pack, name: it.slice(0, -5) })));
}

export function convert(pack: string, name: string): Flow {
  const sections: Record<string, string> = { header: '' };
  let now = 'header';
  for (const line of read(`packs/${pack}/${name}.drop`).split(/\r?\n/)) {
    const found = /^@(init|frame|warp|comp)\s*$/.exec(line);
    if (found) sections[(now = found[1])] = '';
    else sections[now] += `${line}\n`;
  }
  const base = { ...FIRST };
  for (const [key, value] of assignments(sections.init ?? '')) base[key] = Number(value);

  // The frame code, line by line. What isn't a knob keeps its value from frame to frame, as a line of a Formula does.
  const frame = assignments(sections.frame ?? ''), set = new Set(frame.map(([key]) => key)), done = new Set<string>();
  const renamed = (it: string) => (/^([ab]\d*|t|time|dt|pi)$/.test(it) ? `${it}_now` : it);
  const lines = frame.map(([key, value]) => {
    const it = `${renamed(key)} = ${expression(value, (word) => {
      if (MUSIC[word] && !set.has(word)) return MUSIC[word];
      if (set.has(word) && (done.has(word) || !(word in FIRST))) return renamed(word);
      return String(base[word] ?? 0);
    })}`;
    done.add(key);
    return it;
  });
  const places = new Map(frame.map(([key], i) => [key, i]));

  const real = (it: number) => (Number.isInteger(it) ? `${it}.0` : String(it));
  /** `u.zoom` and the like: a number of the Formula, or what the preset set once. */
  const told = (code: string) => code.replace(/\bu\.([a-z_]\w*)/g, (_, key: string) => {
    if (places.has(key)) return `num(${places.get(key)})`;
    if (key in base) return base[key] < 0 ? `(${real(base[key])})` : real(base[key]);
    const other = { time: 'time', texsize: 'vec4f(size, 1.0 / size)', aspect: 'vec4f(aspect, 1.0 / aspect, 1.0, 1.0)', frame: 'floor(time * 60.0)', rand_frame: 'drop_grain(vec3i(i32(time * 60.0), 7, 3), 65536, 9u)' }[key];
    if (!other) throw new Error(`There is no u.${key} here.`);
    return other;
  });
  const flow = (() => {
    let it: Flow = { ...emptyFlow(name.replace(/^./, (c) => c.toUpperCase()).replace(/-/g, ' ')), length: 128 };
    const wire = (from: [number, number] | number, to: number, input: number) => {
      const source = typeof from === 'number' ? { node: from, output: 0 } : { node: from[0], output: from[1] };
      if (!canConnect(edits.byId(it), source, to, input)) throw new Error(`${source.node} doesn’t fit into input ${input} of ${to}.`);
      it = edits.connect(it, source, to, input);
    };
    const add = (kind: string, label: string | undefined, settings: Record<string, SettingValue> = {}, inputs: ([number, number] | number | null)[] = []) => {
      const [next, id] = edits.add(it, kind, 0, 0);
      it = label ? edits.change(next, id, { name: label }) : next;
      for (const [key, value] of Object.entries(settings)) {
        if (!KINDS.get(kind)!.settings.some((s) => s.key === key)) throw new Error(`${kind} has no ${key}.`);
        it = edits.set(it, id, key, value);
      }
      inputs.forEach((from, input) => { if (from !== null) wire(from, id, input); });
      return id;
    };
    const music = add('audio', 'Music', { file: './examples/night-loop.ogg' });
    const code = { warp: sections.warp ?? '', comp: sections.comp ?? '' };
    const library = (text: string) => { const names = new Set<string>(); const go = (part: string) => { for (const [, one] of part.matchAll(/^\s*#include\s+"(\w+)"/gm)) if (!names.has(one)) { names.add(one); go(read(`lib/${one}.wgsl`)); } }; go(text); return [...names].map((one) => read(`lib/${one}.wgsl`)).join('\n'); };
    const all = { warp: library(code.warp) + code.warp, comp: library(code.comp) + code.comp }, mode = base.wave_mode;
    const uses = (text: string, word: string) => new RegExp(`\\b${word}\\b`).test(text);
    let numbers: number | null = null, spectrum: number | null = null, wave: number | null = null;
    if (lines.length) {
      const levels = lines.some((line) => /\b[ab][1-4]\b/.test(line)) ? add('levels', undefined, {}, [music]) : null;
      numbers = add('formula', 'In each frame', { code: lines.join('\n') }, levels === null ? [] : [[levels, 0], [levels, 1]]);
    }
    if (uses(all.warp + all.comp, 'spectrum') || mode > 2) spectrum = add('spectrum', undefined, { bands: 512, low: 20, high: 16000, fall: 0.4 }, [music]);
    if (uses(all.warp + all.comp, 'wave') || mode === 1 || mode === 2) wave = add('steadyWave', undefined, { length: 10.5 }, [music]);

    const shader = (label: string, text: string, end: string, from: number | null, more = '') => {
      const blurs = [1, 2, 3].filter((k) => uses(text, `blur${k}`));
      const images = from === null ? [] : blurs.map((k) => add('blur', `Blur ${k}`, { size: [0.0106, 0.0236, 0.049][k - 1] }, [from]));
      const start = [
        'const PI: f32 = 3.14159265; const TAU: f32 = 6.28318531;', PIXELS,
        'fn tex_main(uv: vec2f) -> vec3f { return a(fract(uv)).rgb; }', 'fn tex_main_clamp(uv: vec2f) -> vec3f { return a(uv).rgb; }',
        ...blurs.map((k, i) => `fn blur${k}(uv: vec2f) -> vec3f { return ${'bcd'[i]}(uv).rgb; }`),
        ...(uses(text, 'spectrum') ? [SOUNDS] : []), ...Object.entries(NOISES).filter(([key]) => uses(text, key)).map(([, it]) => it), GRAIN,
      ].join('\n');
      const whole = told(`${text.replace(/^\s*#include.*$/gm, '').replace(/\bt_main\b/g, 'image_a').trim()}\n${more}\n${end}\n\n// What ygg-drop has for its presets.\n${start}`);
      return add('shader', label, { code: whole }, [from, images[0] ?? null, images[1] ?? null, images[2] ?? null, uses(whole, 'num') ? numbers : null, uses(whole, 'band') ? spectrum : null, uses(whole, 'wave') ? wave : null]);
    };
    // Some only draw anew in each frame.
    const loops = !!code.warp.trim() || mode > 0;
    let picture: number | null = null;
    if (loops) {
      const before = add('feedback', 'The frame before', { keep: 1, zoom: 1, exact: 1 });
      const stubs = `${/\bfn\s+motion\b/.test(all.warp) ? '' : 'fn motion(m: Motion, p: Pixel) -> Motion { return m; }\n'}${/\bfn\s+warp\b/.test(all.warp) ? '' : 'fn warp(p: Pixel) -> vec3f { return tex_main(p.uv); }\n'}`;
      picture = shader('Moves the picture', all.warp, `fn color(uv: vec2f) -> vec4f {
  var p = make_pixel(uv);
  p.uv = apply_motion(motion(base_motion(), p), p);
  return vec4f(clamp(warp(p) * u.decay, vec3f(0.0), vec3f(64.0)), 1.0);
}`, before, stubs);
      if (mode > 0) picture = add('shader', mode > 2 ? 'Spectrum line' : 'Wave line', { code: told(waveCode(mode, base.wave_additive > 0.5)) }, [picture, null, null, null, numbers, spectrum, mode > 2 ? null : wave]);
      wire(picture, before, 0);
    }
    const shown = shader('Shows it', all.comp, 'fn color(uv: vec2f) -> vec4f { return vec4f(comp(make_pixel(uv)), 1.0); }', picture, /\bfn\s+comp\b/.test(all.comp) ? '' : 'fn comp(p: Pixel) -> vec3f { return tex_main_clamp(p.uv); }');
    add('screen', undefined, {}, [shown]);
    add('speaker', undefined, {}, [music]);
    // The library may name a sound that the preset never asks for.
    for (let unused = true; unused;) {
      const heard = new Set(it.nodes.flatMap((node) => Object.values(node.inputs).map((from) => from.node)));
      const nodes = it.nodes.filter((node) => heard.has(node.id) || node.kind === 'screen' || node.kind === 'speaker');
      unused = nodes.length < it.nodes.length;
      it = { ...it, nodes };
    }
    return it;
  })();
  const nodes = edits.byId(flow);
  return edits.tidy(flow, undefined, (node) => {
    const { inputs, outputs } = portsOf(nodes, node);
    return edits.HEADER + edits.previewOf(node) + Math.max(inputs.length, outputs.length) * edits.PORT + 10;
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [folder = 'drops', ...only] = process.argv.slice(2);
  mkdirSync(folder, { recursive: true });
  let count = 0;
  for (const { pack, name } of dropsOf()) {
    if (only.length && !only.includes(name)) continue;
    try {
      writeFileSync(join(folder, `${name}.yggf`), `${JSON.stringify(convert(pack, name), null, 1)}\n`);
      count++;
    } catch (error) { console.log(`${pack}/${name}: ${(error as Error).message}`); process.exitCode = 1; }
  }
  console.log(`${count} projects in ${folder}`);
}

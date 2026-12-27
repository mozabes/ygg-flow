/**
 * MilkDrop's shaders are HLSL. This makes WGSL of the part of it that presets use. Whole numbers are f32s here too, as
 * presets mix them freely.
 */
interface It {
  code: string;
  /** How many numbers: 1 to 4, or 22, 33 and 44 for a matrix. */ n: number;
  isTest?: boolean;
}
const wgslType = (n: number) => (n === 1 ? 'f32' : n > 4 ? `mat${n % 10}x${n % 10}f` : `vec${n}f`);
const TYPE = /^(?:float|half|double|int|uint|bool|min16float)([1-4])?(?:x([1-4]))?$/;
const sizeOf = (word: string) => {
  const it = TYPE.exec(word);
  return !it ? 0 : it[2] ? Number(it[2]) * 11 : Number(it[1] ?? 1);
};
const SETS = new Set(['=', '+=', '-=', '*=', '/=', '%=']);

export interface Shades {
  /** Names that the preset can use: their WGSL and how many numbers they have. */
  names: Record<string, It>;
  /** Reads a picture, by the name of its sampler. */
  sample(sampler: string, uv: string, is3d: boolean): string;
  /** What a preset calls that isn't in HLSL. */
  calls: Record<string, { name: string; takes: number[]; gives: number }>;
}

const split = (code: string) =>
  code.match(/(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?[fhlu]?\b|[A-Za-z_]\w*|&&|\|\||\+\+|--|[=!<>+\-*/%]=|\S/gi) ?? [];

/** Puts what `#define` says in its place, and leaves the other lines that start with # out. */
function defined(text: string): string[] {
  const words = new Map<string, { takes: string[] | null; to: string[] }>();
  const rest: string[] = [];
  for (const line of text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/.*$/gm, '')
    .replace(/\\\r?\n/g, ' ')
    .split('\n')) {
    const it = /^\s*#\s*define\s+(\w+)(\(([^)]*)\))?\s*(.*)$/.exec(line);
    if (it) words.set(it[1], { takes: it[2] ? it[3].split(',').map((one) => one.trim()) : null, to: split(it[4]) });
    else if (!/^\s*#/.test(line)) rest.push(line);
  }
  const put = (parts: string[], inside: string[]): string[] => {
    const out: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      const it = words.get(parts[i]);
      if (!it || inside.includes(parts[i]) || (it.takes && parts[i + 1] !== '(')) {
        out.push(parts[i]);
        continue;
      }
      const name = parts[i];
      const given: string[][] = [[]];
      if (it.takes) {
        for (let deep = 1, k = i + 2; ; k++) {
          if (k >= parts.length) throw new Error(`${name} has no end`);
          if (parts[k] === '(') deep++;
          if (parts[k] === ')' && --deep === 0) {
            i = k;
            break;
          }
          if (parts[k] === ',' && deep === 1) given.push([]);
          else given.at(-1)!.push(parts[k]);
        }
      }
      out.push(
        ...put(
          it.to.flatMap((one) => {
            const k = it.takes?.indexOf(one) ?? -1;
            return k < 0 ? [one] : (given[k] ?? []);
          }),
          [...inside, name],
        ),
      );
    }
    return out;
  };
  return put(split(rest.join('\n')), []);
}

/** Gives functions and names of the preset, and `fn preset() -> vec3f`, which has its `shader_body`. */
export function wgslOf(text: string, { names, sample, calls }: Shades): string {
  const parts = defined(text);
  let at = 0;
  let extra = 0;
  const scopes: Map<string, It>[] = [new Map()];
  const functions = new Map<string, { takes: number[]; gives: number }>();
  const before: string[] = [];
  const take = (it: string) => (parts[at] === it ? (at++, true) : false);
  const need = (it: string) => {
    if (!take(it)) throw new Error(`${it} is missing before “${parts.slice(at, at + 4).join(' ')}”`);
  };
  const find = (name: string) => {
    for (let i = scopes.length - 1; i >= 0; i--) {
      const it = scopes[i].get(name);
      if (it) return it;
    }
    return names[name] ?? names[name.toLowerCase()];
  };
  const own = (name: string, n: number) => {
    const it = { code: `my_${name}`, n };
    scopes.at(-1)!.set(name, it);
    return it;
  };

  const value = (it: It): It => (it.isTest ? { code: `select(0.0, 1.0, ${it.code})`, n: 1 } : it);
  const test = (it: It) => (it.isTest ? it.code : `(${as(it, 1)} != 0.0)`);
  /** As many numbers as are wanted: one becomes several of the same, and too many are cut off. */
  const as = (given: It, n: number): string => {
    const it = value(given);
    if (it.n === n || (it.n > 4 && n > 4)) return it.code;
    if (it.n > 4) throw new Error('A matrix is used as a number');
    if (it.n === 1)
      return n > 4
        ? `mat${n % 10}x${n % 10}f(${Array.from({ length: (n % 10) ** 2 }, () => it.code).join(', ')})`
        : `vec${n}f(${it.code})`;
    if (n > 4) throw new Error('A vector is used as a matrix');
    return it.n > n ? `(${it.code}).${'xyzw'.slice(0, n)}` : `vec${n}f(${it.code}${', 0.0'.repeat(n - it.n)})`;
  };
  const together = (all: It[]) => {
    const many = all.map((it) => value(it).n).filter((n) => n !== 1);
    return many.length ? Math.min(...many) : 1;
  };

  const expression = (): It => {
    const it = either();
    if (!take('?')) return it;
    const yes = expression();
    need(':');
    const no = expression();
    const n = together([yes, no]);
    if (!it.isTest && it.n > 1)
      return { code: `select(${as(no, it.n)}, ${as(yes, it.n)}, ${it.code} != vec${it.n}f(0.0))`, n: it.n };
    return { code: `select(${as(no, n)}, ${as(yes, n)}, ${test(it)})`, n };
  };
  const either = (): It => {
    let it = both();
    while (take('||')) it = { code: `(${test(it)} || ${test(both())})`, n: 1, isTest: true };
    return it;
  };
  const both = (): It => {
    let it = compare();
    while (take('&&')) it = { code: `(${test(it)} && ${test(compare())})`, n: 1, isTest: true };
    return it;
  };
  const compare = (): It => {
    let it = sum();
    while (['<', '>', '<=', '>=', '==', '!='].includes(parts[at])) {
      const sign = parts[at++];
      const other = sum();
      const n = together([it, other]);
      // In brackets, or WGSL reads a < as the start of a type.
      const code = `((${as(it, n)}) ${sign} (${as(other, n)}))`;
      it = n === 1 ? { code, n: 1, isTest: true } : { code: `select(vec${n}f(0.0), vec${n}f(1.0), ${code})`, n };
    }
    return it;
  };
  const math = (a: It, sign: string, b: It): It => {
    const [x, y] = [value(a), value(b)];
    if (x.n > 4 || y.n > 4) {
      if (sign === '*' && (x.n === 1 || y.n === 1)) return { code: `(${x.code} * ${y.code})`, n: Math.max(x.n, y.n) };
      if (sign === '/' && y.n === 1) return { code: `(${x.code} * (1.0 / ${y.code}))`, n: x.n };
      if (x.n !== y.n || sign === '*' || sign === '/')
        throw new Error('Two matrices can only be added, or go into mul');
    }
    const n = x.n > 4 ? x.n : together([x, y]);
    const [p, q] = [as(x, n), as(y, n)];
    return { code: sign === '%' ? `(${p} - ${q} * trunc(${p} / ${q}))` : `(${p} ${sign} ${q})`, n };
  };
  const sum = (): It => {
    let it = product();
    while (parts[at] === '+' || parts[at] === '-') {
      const sign = parts[at++];
      it = math(it, sign, product());
    }
    return it;
  };
  const product = (): It => {
    let it = signed();
    while (['*', '/', '%'].includes(parts[at])) {
      const sign = parts[at++];
      it = math(it, sign, signed());
    }
    return it;
  };
  const signed = (): It => {
    if (take('-')) {
      const it = value(signed());
      return { code: `(-${it.code})`, n: it.n };
    }
    if (take('+')) return signed();
    if (take('!')) return { code: `!${test(signed())}`, n: 1, isTest: true };
    if (parts[at] === '(' && sizeOf(parts[at + 1] ?? '') && parts[at + 2] === ')') {
      const n = sizeOf(parts[at + 1]);
      const isWhole = /^u?int/.test(parts[at + 1]);
      at += 3;
      const code = as(signed(), n);
      return { code: isWhole ? `trunc(${code})` : code, n };
    }
    return after(atom());
  };
  const after = (given: It): It => {
    let it = given;
    for (;;) {
      if (take('.')) {
        const word = parts[at++].replace(/[rgba]/g, (c) => 'xyzw'['rgba'.indexOf(c)]);
        it = value(it);
        if (!/^[xyzw]{1,4}$/.test(word)) throw new Error(`There is no .${word}`);
        it =
          it.n === 1
            ? { code: word.length === 1 ? it.code : `vec${word.length}f(${it.code})`, n: word.length }
            : { code: `${it.code}.${word}`, n: word.length };
      } else if (take('[')) {
        const place = as(expression(), 1);
        need(']');
        it = { code: `${it.code}[i32(${place})]`, n: it.n > 4 ? it.n % 10 : 1 };
      } else return it;
    }
  };
  const list = (end: string) => {
    const all: It[] = [];
    if (!take(end)) {
      do all.push(expression());
      while (take(','));
      need(end);
    }
    return all;
  };
  /** Each number of a vector, as code. */
  const numbersOf = (it: It) =>
    it.n === 1 ? [it.code] : Array.from({ length: it.n }, (_, k) => `(${it.code}).${'xyzw'[k]}`);
  const made = (n: number, all: It[]): It => {
    if (all.length === 1 && !(n === 22 && all[0].n === 4)) return { code: as(all[0], n), n };
    const wanted = n > 4 ? (n % 10) ** 2 : n;
    const flat = all.map(value);
    const has = flat.reduce((sum, it) => sum + (it.n > 4 ? (it.n % 10) ** 2 : it.n), 0);
    if (n > 4 && has === wanted)
      return {
        code: `${wgslType(n)}` + `(${flat.flatMap((it) => (it.n > 4 ? [] : numbersOf(it))).join(', ')}` + ')',
        n,
      };
    if (has === wanted) return { code: `${wgslType(n)}(${flat.map((it) => it.code).join(', ')})`, n };
    if (has > wanted && n <= 4) {
      const bits = flat.flatMap(numbersOf);
      return { code: `vec${n}f(${bits.slice(0, n).join(', ')})`, n };
    }
    throw new Error(`${wanted} numbers are needed, and there are ${has}`);
  };
  const atom = (): It => {
    const it = parts[at++];
    if (it === undefined) throw new Error('Something is missing at the end');
    if (it === '(') {
      let inner = expression();
      while (take(',')) inner = expression();
      need(')');
      return inner.isTest ? inner : { code: `(${inner.code})`, n: inner.n };
    }
    if (/^(\d|\.\d)/.test(it)) {
      const number = Number(it.replace(/[fhlu]$/i, ''));
      return { code: Number.isInteger(number) && Math.abs(number) < 1e15 ? `${number}.0` : String(number), n: 1 };
    }
    if (it === 'true' || it === 'false') return { code: it, n: 1, isTest: true };
    if (take('(')) return called(it);
    const known = find(it);
    if (!known) throw new Error(`There is nothing called ${it}`);
    return known;
  };
  const EACH: Record<string, string> = {
    abs: 'abs',
    sin: 'sin',
    cos: 'cos',
    tan: 'tan',
    asin: 'asin',
    acos: 'acos',
    atan: 'atan',
    sinh: 'sinh',
    cosh: 'cosh',
    tanh: 'tanh',
    exp: 'exp',
    exp2: 'exp2',
    floor: 'floor',
    ceil: 'ceil',
    round: 'round',
    trunc: 'trunc',
    sign: 'sign',
    frac: 'fract',
    radians: 'radians',
    degrees: 'degrees',
    min: 'min',
    max: 'max',
    atan2: 'atan2',
    clamp: 'clamp',
    step: 'step',
    smoothstep: 'smoothstep',
    lerp: 'mix',
    ddx: 'dpdx',
    ddy: 'dpdy',
    reflect: 'reflect',
    fwidth: 'fwidth',
  };
  const called = (name: string): It => {
    if (/^tex(2D|3D)/i.test(name)) {
      const sampler = parts[at++];
      const is3d = /^tex3D/i.test(name);
      need(',');
      const [where] = list(')');
      return { code: sample(sampler, as(where, is3d ? 3 : 2), is3d), n: 4 };
    }
    const all = list(')');
    const size = sizeOf(name);
    const flat = all.map(value);
    const n = all.length ? together(all) : 1;
    const own = functions.get(name);
    const known = calls[name] ?? calls[name.toLowerCase()];
    if (size) return made(size, all);
    if (own) return { code: `my_${name}(${own.takes.map((size, i) => as(all[i], size)).join(', ')})`, n: own.gives };
    if (known)
      return { code: `${known.name}(${known.takes.map((size, i) => as(all[i], size)).join(', ')})`, n: known.gives };
    if (EACH[name]) return { code: `${EACH[name]}(${flat.map((it) => as(it, n)).join(', ')})`, n };
    const a = flat[0] && as(flat[0], n);
    const b = flat[1] && flat[1].n < 5 && flat[0].n < 5 ? as(flat[1], n) : '';
    const all1 = wgslType(n);
    switch (name) {
      case 'saturate':
        return { code: `clamp(${a}, ${all1}(0.0), ${all1}(1.0))`, n };
      // What isn't a number in HLSL is black there. Here it would spread over the picture.
      case 'pow':
        return { code: `pow(max(abs(${a}), ${all1}(1e-12)), ${b})`, n };
      case 'sqrt':
        return { code: `sqrt(abs(${a}))`, n };
      case 'rsqrt':
        return { code: `inverseSqrt(max(abs(${a}), ${all1}(1e-12)))`, n };
      case 'log':
      case 'log2':
        return { code: `${name}(max(${a}, ${all1}(1e-12)))`, n };
      case 'log10':
        return { code: `(log(max(${a}, ${all1}(1e-12))) * 0.4342945)`, n };
      case 'rcp':
        return { code: `(1.0 / ${a})`, n };
      case 'fmod':
        return { code: `(${a} - ${b} * trunc(${a} / ${b}))`, n };
      case 'mad':
        return { code: `(${a} * ${b} + ${as(flat[2], n)})`, n };
      case 'length':
        return { code: n === 1 ? `abs(${a})` : `length(${a})`, n: 1 };
      case 'distance':
        return { code: `distance(${a}, ${b})`, n: 1 };
      case 'dot':
        return { code: n === 1 ? `(${a} * ${b})` : `dot(${a}, ${b})`, n: 1 };
      case 'cross':
        return { code: `cross(${as(flat[0], 3)}, ${as(flat[1], 3)})`, n: 3 };
      case 'normalize':
        return { code: n === 1 ? `sign(${a})` : `(${a} / max(length(${a}), 1e-12))`, n };
      case 'any':
        return { code: `(${flat[0].n === 1 ? a : `dot(abs(${a}), ${all1}(1.0))`} != 0.0)`, n: 1, isTest: true };
      case 'all':
        return { code: flat[0].n === 1 ? `(${a} != 0.0)` : `all(${a} != ${all1}(0.0))`, n: 1, isTest: true };
      case 'transpose':
        return { code: `transpose(${flat[0].code})`, n: flat[0].n };
      case 'determinant':
        return { code: `determinant(${flat[0].code})`, n: 1 };
      case 'mul': {
        // A row there is a column here, so the order turns around.
        const [x, y] = flat;
        const m = x.n > 4 ? x.n : y.n;
        const size = m % 10;
        if (x.n < 5 && y.n < 5) return x.n === 1 || y.n === 1 ? math(x, '*', y) : { code: `dot(${a}, ${b})`, n: 1 };
        return x.n > 4 && y.n > 4
          ? { code: `(${y.code} * ${x.code})`, n: m }
          : x.n > 4
            ? { code: `(${as(y, size)} * ${x.code})`, n: size }
            : { code: `(${y.code} * ${as(x, size)})`, n: size };
      }
      default:
        throw new Error(`There is no function ${name}`);
    }
  };

  const setting = (target: It, sign: string, to: It): string => {
    const next = sign === '=' ? to : math(target, sign[0], to);
    const code = as(next, target.n);
    const swizzle = /^(.*)\.([xyzw]{2,4})$/.exec(target.code);
    if (!swizzle) return `${target.code} = ${code};`;
    const name = `part${++extra}`;
    return (
      `let ${name} = ${code}; ` +
      `${[...swizzle[2]].map((c, i) => `${swizzle[1]}.${c} = ${name}.${'xyzw'[i]};`).join(' ')}`
    );
  };
  /** A change of something, such as `x += 1` or `i++`. */
  const change = (): string => {
    for (const sign of ['++', '--'])
      if (take(sign)) return setting(after(atom()), `${sign[0]}=`, { code: '1.0', n: 1 });
    if (parts[at] === 'sincos' && parts[at + 1] === '(') {
      at += 2;
      const [angle, sin, cos] = list(')');
      return (
        `${setting(sin, '=', { code: `sin(${value(angle).code})`, n: value(angle).n })} ` +
        `${setting(cos, '=', { code: `cos(${value(angle).code})`, n: value(angle).n })}`
      );
    }
    const target = expression();
    if (take('++')) return setting(target, '+=', { code: '1.0', n: 1 });
    if (take('--')) return setting(target, '-=', { code: '1.0', n: 1 });
    if (!SETS.has(parts[at])) return `_ = ${value(target).code};`;
    const sign = parts[at++];
    // Several at once, as in `a = b = 1`.
    const start = at;
    const second = expression();
    if (SETS.has(parts[at])) {
      at = start;
      const first = change();
      at = start;
      const again = expression();
      at = parts.indexOf(';', at) < 0 ? at : parts.indexOf(';', at);
      return `${first} ${setting(target, sign, again)}`;
    }
    return setting(target, sign, second);
  };
  /** `isOutside` for what belongs to the whole code. */
  const names1 = (n: number, isWhole: boolean, isOutside: boolean): string => {
    const out: string[] = [];
    do {
      const name = parts[at++];
      if (take('[')) throw new Error('A list of numbers');
      if (take(':')) at++;
      let to: string | null = null;
      if (take('=')) {
        to = take('{') ? made(n, list('}')).code : as(expression(), n);
        if (isWhole) to = `trunc(${to})`;
      }
      const it = own(name, n);
      if (isOutside) {
        before.push(`var<private> ${it.code}: ${wgslType(n)};`);
        if (to) starts.push(`${it.code} = ${to};`);
      } else out.push(`var ${it.code}: ${wgslType(n)}${to ? ` = ${to}` : ''};`);
    } while (take(','));
    need(';');
    return out.join(' ');
  };
  const starts: string[] = [];
  let gives = 0;
  const body = (): string => {
    scopes.push(new Map());
    const it = take('{') ? inside() : statement();
    scopes.pop();
    return `{\n${it}\n}`;
  };
  const inside = (): string => {
    const all: string[] = [];
    while (!take('}')) {
      if (at >= parts.length) throw new Error('} is missing at the end');
      all.push(statement());
    }
    return all.join('\n');
  };
  const statement = (): string => {
    if (take(';')) return '';
    if (parts[at] === '[' && /^[a-z]/i.test(parts[at + 1] ?? '')) at = parts.indexOf(']', at) + 1;
    if (parts[at] === '{') return body();
    while (['const', 'static', 'uniform'].includes(parts[at])) at++;
    if (sizeOf(parts[at] ?? '') && parts[at + 1] !== '(') {
      const word = parts[at++];
      return names1(sizeOf(word), /^u?int/.test(word), false);
    }
    if (take('if')) {
      need('(');
      const it = test(expression());
      need(')');
      const yes = body();
      return `if (${it}) ${yes}${take('else') ? ` else ${body()}` : ''}`;
    }
    if (take('while')) {
      need('(');
      const it = test(expression());
      need(')');
      return guarded('', it, '', body());
    }
    if (take('do')) {
      const all = body();
      need('while');
      need('(');
      const it = test(expression());
      need(')');
      need(';');
      return guarded('', 'true', `if (!${it}) { break; }`, all);
    }
    if (take('for')) {
      need('(');
      scopes.push(new Map());
      const first = statement();
      const it = parts[at] === ';' ? 'true' : test(expression());
      need(';');
      const steps: string[] = [];
      if (parts[at] !== ')')
        do steps.push(change());
        while (take(','));
      need(')');
      const all = guarded(first, it, steps.join(' '), body());
      scopes.pop();
      return all;
    }
    if (take('return')) {
      const it = parts[at] === ';' ? '' : gives ? as(expression(), gives) : as(expression(), 3);
      need(';');
      return gives ? `return ${it};` : it ? `return ${it};` : 'return my_ret;';
    }
    if (take('break')) {
      need(';');
      return 'break;';
    }
    if (take('continue')) {
      need(';');
      return 'continue;';
    }
    if (take('discard')) {
      need(';');
      return 'return my_ret;';
    }
    const all = [change()];
    while (take(',')) all.push(change());
    need(';');
    return all.join(' ');
  };
  /** No loop of a preset may hold up the graphics card. */
  const guarded = (first: string, it: string, step: string, all: string) => {
    const name = `turns${++extra}`;
    return (
      `{ ${first} var ${name} = 0; loop { if (!${it} || ${name} >= 512) { break; } ${all} continuing { ` +
      `${name}++; ${step.includes('break') ? '' : step} } } }`
    );
  };

  const code: string[] = [];
  let main = '';
  while (at < parts.length) {
    if (take(';')) continue;
    while (['const', 'static', 'uniform', 'extern', 'shared'].includes(parts[at])) at++;
    if (/^sampler/i.test(parts[at]) || /^texture/i.test(parts[at])) {
      while (at < parts.length && !take(';')) {
        if (take('{')) while (!take('}')) at++;
        else at++;
      }
      continue;
    }
    if (parts[at] === 'shader_body') {
      at++;
      need('{');
      gives = 0;
      scopes.push(new Map());
      scopes.at(-1)!.set('ret', { code: 'my_ret', n: 3 });
      main = inside();
      scopes.pop();
      continue;
    }
    const word = parts[at++];
    const n = sizeOf(word);
    if (!n && word !== 'void') throw new Error(`Didn’t expect ${word}`);
    if (parts[at + 1] !== '(') {
      names1(n, /^u?int/.test(word), true);
      continue;
    }
    const name = parts[at];
    at += 2;
    scopes.push(new Map());
    const takes: number[] = [];
    const given: string[] = [];
    const copies: string[] = [];
    if (!take(')')) {
      do {
        while (['in', 'const', 'uniform'].includes(parts[at])) at++;
        if (parts[at] === 'out' || parts[at] === 'inout') throw new Error(`${name} changes what it is given`);
        const size = sizeOf(parts[at++]);
        const it = own(parts[at++], size);
        takes.push(size);
        given.push(`${it.code}_: ${wgslType(size)}`);
        copies.push(`var ${it.code} = ${it.code}_;`);
      } while (take(','));
      need(')');
    }
    functions.set(name, { takes, gives: n || 1 });
    gives = n || 1;
    need('{');
    const all = inside();
    scopes.pop();
    code.push(
      `fn my_${name}(${given.join(', ')}) -> ${wgslType(gives)} {\n${copies.join(' ')}\n${all}\n` +
        `${/^return [^\n]*$/.test(all.split('\n').at(-1)!) ? '' : `return ${wgslType(gives)}();\n`}}`,
    );
  }
  return (
    `${before.join('\n')}\n${code.join('\n')}\nvar<private> my_ret: vec3f;\nfn preset() -> vec3f {\n` +
    `${starts.join('\n')}\n${main}\nreturn my_ret;\n}`
  );
}

/** The language of MilkDrop's equations, read into a tree and written out as lines of a Formula. */
export type Tree =
  | { is: 'number'; value: number }
  | { is: 'name'; name: string }
  | { is: 'call'; name: string; all: Tree[] }
  | { is: 'set'; name: string; to: Tree }
  | { is: 'both'; all: Tree[] };

const number = (value: number): Tree => ({ is: 'number', value });
const call = (name: string, ...all: Tree[]): Tree => ({ is: 'call', name, all });
const LEVELS: string[][] = [
  ['||'],
  ['&&'],
  ['==', '!=', '<', '>', '<=', '>='],
  ['|'],
  ['&'],
  ['+', '-'],
  ['*', '/', '%'],
];

export function readEel(code: string): Tree[] {
  const parts =
    code
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .match(/(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[A-Za-z_]\w*|&&|\|\||[=!<>+\-*/%|&^]=|\S/gi) ?? [];
  let at = 0;
  const take = (it: string) => (parts[at] === it ? (at++, true) : false);
  const need = (it: string) => {
    if (!take(it)) throw new Error(`${it} is missing before ${parts[at] ?? 'the end'}`);
  };
  /** Several, one after the other, as in `(a = 1; b)`. The last one is the value. */
  const many = (end: string[]): Tree => {
    const all: Tree[] = [];
    while (at < parts.length && !end.includes(parts[at])) {
      if (!take(';')) all.push(whole());
    }
    return all.length === 1 ? all[0] : { is: 'both', all: all.length ? all : [number(0)] };
  };
  const whole = (): Tree => {
    const left = level(0);
    if (take('?')) {
      const yes = whole();
      need(':');
      return call('if', left, yes, whole());
    }
    const sign = parts[at];
    if (!/^([+\-*/%|&^])?=$/.test(sign ?? '')) return left;
    at++;
    const to = whole();
    // A place in a long list, such as megabuf(5). It is told as something that is missing.
    if (left.is !== 'name') return { is: 'both', all: [left, to] };
    return { is: 'set', name: left.name, to: sign === '=' ? to : call(sign[0], left, to) };
  };
  const level = (k: number): Tree => {
    if (k === LEVELS.length) return power();
    let it = level(k + 1);
    while (LEVELS[k].includes(parts[at])) {
      const sign = parts[at++];
      it = call(sign, it, level(k + 1));
    }
    return it;
  };
  const power = (): Tree => {
    const it = signed();
    return take('^') ? call('pow', it, power()) : it;
  };
  const signed = (): Tree =>
    take('-') ? call('-', number(0), signed()) : take('+') ? signed() : take('!') ? call('bnot', signed()) : atom();
  const atom = (): Tree => {
    const it = parts[at++];
    if (it === undefined) throw new Error('Something is missing at the end');
    if (it === '$') {
      const word = (parts[at++] ?? '').toLowerCase();
      return number(word === 'pi' ? Math.PI : word === 'e' ? Math.E : word === 'phi' ? 1.618034 : 0);
    }
    if (it === '(') {
      const inner = many([')']);
      need(')');
      return inner;
    }
    if (/^[\d.]/.test(it)) return number(Number(it));
    if (!/^[A-Za-z_]/.test(it)) throw new Error(`Didn’t expect ${it}`);
    const name = it.toLowerCase();
    if (!take('(')) return { is: 'name', name };
    const all: Tree[] = [];
    if (!take(')')) {
      do all.push(many([',', ')']));
      while (take(','));
      need(')');
    }
    return call(name, ...all);
  };
  const list: Tree[] = [];
  while (at < parts.length) if (!take(';')) list.push(whole());
  return list;
}

const SAME = new Set([
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'abs',
  'floor',
  'ceil',
  'sqrt',
  'exp',
  'log',
  'sign',
  'min',
  'max',
]);
/** Names that mean something else in a Formula. */
const TAKEN = new Set(
  (
    't time pi dt i n x y z r g b far angle size random ' +
    'dx dy dz opacity zoom turn across up wide high light from_x from_y began'
  ).split(' '),
);
const own = (name: string) => (TAKEN.has(name) || /^[ab]\d*$/.test(name) ? `my_${name}` : name);

/** Works the start values out, where a preset can't know anything yet. */
export function firstValues(list: Tree[], given: Record<string, number>, seed = 1): Record<string, number> {
  const now: Record<string, number> = { ...given };
  let chance = seed;
  const go = (it: Tree): number => {
    if (it.is === 'number') return it.value;
    if (it.is === 'name') return now[it.name] ?? 0;
    if (it.is === 'set') return (now[it.name] = go(it.to));
    if (it.is === 'both') return it.all.reduce((_, one) => go(one), 0);
    if (it.name === 'if') return go(it.all[0]) ? go(it.all[1]) : go(it.all[2]);
    const [a = 0, b = 0] = it.all.map(go);
    switch (it.name) {
      case '+':
        return a + b;
      case '-':
        return a - b;
      case '*':
        return a * b;
      case '/':
        return b ? a / b : 0;
      case '%':
        return Math.trunc(b) ? Math.trunc(a) % Math.trunc(b) : 0;
      case '<':
      case 'below':
        return Number(a < b);
      case '>':
      case 'above':
        return Number(a > b);
      case '<=':
        return Number(a <= b);
      case '>=':
        return Number(a >= b);
      case '==':
      case 'equal':
        return Number(Math.abs(a - b) < 1e-5);
      case '!=':
        return Number(Math.abs(a - b) >= 1e-5);
      case '&&':
      case 'band':
        return Number(!!a && !!b);
      case '||':
      case 'bor':
        return Number(!!a || !!b);
      case 'bnot':
        return Number(!a);
      case '|':
        return a | b;
      case '&':
        return a & b;
      case 'rand':
        chance = (Math.imul(chance, 1664525) + 1013904223) >>> 0;
        return Math.floor((chance / 2 ** 32) * Math.max(1, Math.floor(a)));
      case 'sqr':
        return a * a;
      case 'int':
        return Math.trunc(a);
      case 'sigmoid':
        return 1 / (1 + Math.exp(-a * b));
      case 'log10':
        return Math.log10(a);
      case 'pow':
        return a ** b || 0;
      default:
        return SAME.has(it.name) ? Number((Math as any)[it.name](a, b)) || 0 : 0;
    }
  };
  list.forEach(go);
  return now;
}

export interface Names {
  /**
   * What a name is before this code sets it, as part of a formula. `undefined` says that it keeps its value from frame
   * to frame.
   */
  given(name: string): string | undefined;
  /** Where a name that keeps its value starts. */
  first: Record<string, number>;
  /** Code that runs thousands of times in a frame can't keep anything. */
  isForgetful?: boolean;
}
const plain = (it: number) => {
  const text = Number.isFinite(it) ? String(Number(it.toPrecision(7))) : '0';
  return text.includes('e') ? it.toFixed(12).replace(/0+$/, '0') : text;
};
export const show = (it: number) => (it < 0 ? `-${plain(-it)}` : plain(it));

/** The lines, and which name of the Formula each name of the preset has in the end. */
export function writeFormula(
  list: Tree[],
  names: Names,
): { lines: string[]; now: Map<string, string>; left: Set<string> } {
  const lines: string[] = [];
  const now = new Map<string, string>();
  const left = new Set<string>();
  let begins = false;
  let dice = 0;
  let extra = 0;
  const read = (name: string): string => {
    const known = now.get(name) ?? names.given(name);
    if (known !== undefined) return known;
    const first = names.first[name] ?? 0;
    if (names.isForgetful || !sets.has(name)) return show(first);
    if (!first) return own(name);
    begins = true;
    return `mix(${show(first)}, ${own(name)}, began)`;
  };
  const line = (name: string, text: string) => {
    lines.push(`${name} = ${text}`);
    return name;
  };
  /** `when` is what has to be true for this part to run at all. */
  const go = (it: Tree, when: string | null): string => {
    if (it.is === 'number') return show(it.value);
    if (it.is === 'name') return read(it.name);
    if (it.is === 'both') return it.all.reduce((_, one) => go(one, when), '0');
    if (it.is === 'set') {
      const value = go(it.to, when);
      const text = when ? `mix(${read(it.name)}, ${value}, ${when})` : value;
      line(own(it.name), text);
      now.set(it.name, own(it.name));
      return own(it.name);
    }
    const { name, all } = it;
    if (name === 'if') {
      let test = go(all[0], when);
      const setsSomething = (one?: Tree): boolean =>
        !!one && (one.is === 'set' || ((one.is === 'both' || one.is === 'call') && one.all.some(setsSomething)));
      if (!setsSomething(all[1]) && !setsSomething(all[2]))
        return `mix(${go(all[2] ?? number(0), when)}, ${go(all[1] ?? number(0), when)}, ${truth(test)})`;
      test = line(`if${++extra}`, truth(test));
      const both = (one: string) => (when ? `${when} * ${one}` : one);
      const yes = go(all[1] ?? number(0), both(test));
      const no = go(all[2] ?? number(0), both(`(1 - ${test})`));
      return `mix(${no}, ${yes}, ${test})`;
    }
    if (name === 'loop' && all[0]?.is === 'number' && all[1] && all[0].value <= 64) {
      for (let i = 0; i < all[0].value; i++) go(all[1], when);
      return '0';
    }
    const [a = '0', b = '0', ...more] = all.map((one) => go(one, when));
    // `a + b + c` without the brackets, as a Formula takes only so many.
    const bare = (signs: string[]) => {
      const first = all[0];
      return first.is === 'call' && signs.includes(first.name) && a.startsWith('(') ? a.slice(1, -1) : a;
    };
    switch (name) {
      case '+':
      case '-':
        return a === '0' && name === '-'
          ? all[1].is === 'number'
            ? show(-all[1].value)
            : `(0 - ${b})`
          : `(${bare(['+', '-'])} ${name} ${b})`;
      case '*':
      case '/':
        return `(${bare(['*', '/'])} ${name} ${b})`;
      case '%':
        return `(${whole(a)} - ${whole(b)} * ${whole(`(${whole(a)} / ${whole(b)})`)})`;
      case '<':
      case 'below':
        return `(${a} < ${b})`;
      case '>':
      case 'above':
        return `(${a} > ${b})`;
      case '<=':
        return `(1 - (${a} > ${b}))`;
      case '>=':
        return `(1 - (${a} < ${b}))`;
      case '==':
      case 'equal':
        return `(abs(${a} - ${b}) < 0.00001)`;
      case '!=':
        return `(abs(${a} - ${b}) > 0.00001)`;
      case '&&':
      case 'band':
        return `(${truth(a)} * ${truth(b)})`;
      case '||':
      case 'bor':
        return `max(${truth(a)}, ${truth(b)})`;
      case 'bnot':
        return `(1 - ${truth(a)})`;
      case 'rand':
        return `floor(random(t + ${++dice}${names.isForgetful ? ' + n * 0.37' : ''}) * max(1, floor(${a})))`;
      case 'sqr':
        return `pow(${a}, 2)`;
      case 'pow':
        return `pow(${a}, ${b})`;
      case 'int':
        return whole(a);
      case 'sigmoid':
        return `(1 / (1 + exp(0 - ${a} * ${b})))`;
      case 'log10':
        return `(log(${a}) * 0.4342945)`;
      case 'invsqrt':
        return `(1 / sqrt(${a}))`;
      case 'exec2':
        return b;
      case 'exec3':
        return more[0] ?? b;
      default:
        if (SAME.has(name))
          return `${name}(${name === 'atan2' || name === 'min' || name === 'max' ? `${a}, ${b}` : a})`;
        left.add(name);
        return '0';
    }
  };
  const whole = (it: string) => (/^\d+$/.test(it) ? it : `(sign(${it}) * floor(abs(${it})))`);
  const truth = (it: string) =>
    /^\([^()]* [<>] [^()]*\)$/.test(it) || /^if\d+$/.test(it) ? it : `(abs(${it}) > 0.00001)`;
  const sets = new Set<string>();
  const find = (it: Tree) => {
    if (it.is === 'set') {
      sets.add(it.name);
      find(it.to);
    } else if (it.is === 'both' || it.is === 'call') it.all.forEach(find);
  };
  list.forEach(find);
  list.forEach((it) => go(it, null));
  if (begins) lines.push('began = 1');
  return { lines, now, left };
}

/**
 * Words and SVG files as drawings for the engine (`read_drawing` in `engine/src/shape.rt`): a first line that
 * says whether it is `fitted`, and then a line for each part with a matrix, a fill, an outline and a path.
 */
import anton from '@fontsource/anton/files/anton-latin-400-normal.woff?url';
import inter from '@fontsource/inter/files/inter-latin-400-normal.woff?url';
import interBold from '@fontsource/inter/files/inter-latin-700-normal.woff?url';
import mono from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff?url';
import pacifico from '@fontsource/pacifico/files/pacifico-latin-400-normal.woff?url';
import playfair from '@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff?url';
import grotesk from '@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff?url';
import type { Font } from 'opentype.js';

/** In the order of `FONTS` in the catalog. */
const FILES = [inter, interBold, anton, grotesk, playfair, mono, pacifico];
const known = new Map<string, Promise<Font>>();

export async function readFont(bytes: ArrayBuffer): Promise<Font> {
  const { default: opentype } = await import('opentype.js');
  try {
    return opentype.parse(bytes);
  } catch {
    throw new Error('That font can’t be read. A .ttf, .otf or .woff works, and a .woff2 doesn’t.');
  }
}
export function ownFont(which: number): Promise<Font> {
  const url = FILES[which] ?? FILES[1];
  if (!known.has(url))
    known.set(
      url,
      fetch(url).then(async (it) => readFont(await it.arrayBuffer())),
    );
  return known.get(url)!;
}

/** Words at a size of 1, with their middle at 0, 0. */
export function wordsAsDrawing(font: Font, text: string, spacing: number, align: number): string {
  const UNIT = 1000;
  const options = { kerning: true, letterSpacing: spacing };
  const lines = text.split('\n');
  const os2 = font.tables.os2 as { sCapHeight?: number } | undefined;
  const capital = ((os2?.sCapHeight || font.unitsPerEm * 0.7) / font.unitsPerEm) * UNIT;
  const rows = lines.map((line, i) => {
    const width = font.getAdvanceWidth(line, UNIT, options) - (line ? spacing * UNIT : 0);
    const y = (i - (lines.length - 1) / 2) * 1.15 * UNIT + capital / 2;
    return font.getPath(line, (-width * align) / 2, y, UNIT, options).toPathData(1);
  });
  return `as it is\n${1 / UNIT} 0 0 ${1 / UNIT} 0 0|||${rows.join('')}`;
}

// ── SVG ──

type Matrix = [number, number, number, number, number, number];
const times = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];
function matrixOf(text: string): Matrix {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  for (const [, name, list] of text.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const n = (list.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    const [a = 0, b] = n;
    const turn = (a * Math.PI) / 180;
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
    if (name === 'matrix' && n.length === 6) m = times(m, n as Matrix);
    else if (name === 'translate') m = times(m, [1, 0, 0, 1, a, b ?? 0]);
    else if (name === 'scale') m = times(m, [a, 0, 0, b ?? a, 0, 0]);
    else if (name === 'rotate') {
      const [, x = 0, y = 0] = n;
      m = times(times(times(m, [1, 0, 0, 1, x, y]), [cos, sin, -sin, cos, 0, 0]), [1, 0, 0, 1, -x, -y]);
    } else if (name === 'skewX') m = times(m, [1, 0, Math.tan(turn), 1, 0, 0]);
    else if (name === 'skewY') m = times(m, [1, Math.tan(turn), 0, 1, 0, 0]);
  }
  return m;
}

/** The outline of one of SVG's shapes, as a path. */
function pathOf(it: Element): string {
  const n = (name: string) => parseFloat(it.getAttribute(name) ?? '') || 0;
  switch (it.localName) {
    case 'path':
      return (it.getAttribute('d') ?? '').replace(/[\n|]/g, ' ');
    case 'rect': {
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(n);
      const own = [it.getAttribute('rx'), it.getAttribute('ry')].map((r) => (r === null ? null : parseFloat(r) || 0));
      const rx = Math.min(own[0] ?? own[1] ?? 0, w / 2);
      const ry = Math.min(own[1] ?? own[0] ?? 0, h / 2);
      if (!w || !h) return '';
      if (!rx || !ry) return `M${x} ${y}h${w}v${h}h${-w}z`;
      const corner = (dx: number, dy: number) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`;
      return (
        `M${x + rx} ${y}h${w - 2 * rx}${corner(rx, ry)}v${h - 2 * ry}${corner(-rx, ry)}h${2 * rx - w}` +
        `${corner(-rx, -ry)}v${2 * ry - h}${corner(rx, -ry)}z`
      );
    }
    case 'circle':
    case 'ellipse': {
      const [cx, cy] = [n('cx'), n('cy')];
      const [rx, ry] = it.localName === 'circle' ? [n('r'), n('r')] : [n('rx'), n('ry')];
      return rx && ry ? `M${cx} ${cy - ry}a${rx} ${ry} 0 0 1 0 ${2 * ry}a${rx} ${ry} 0 0 1 0 ${-2 * ry}z` : '';
    }
    case 'line':
      return `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`;
    case 'polyline':
    case 'polygon': {
      const points = (it.getAttribute('points') ?? '').trim();
      return points ? `M${points.replace(/[\n|]/g, ' ')}${it.localName === 'polygon' ? 'z' : ''}` : '';
    }
    default:
      return '';
  }
}

/** What goes on from an element to those inside it. */
interface Style {
  [name: string]: string;
}
const PASSED = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'fill-rule',
  'fill-opacity',
  'stroke-opacity',
  'color',
  'display',
  'visibility',
];
const LEFT_OUT = new Set([
  'defs',
  'symbol',
  'clipPath',
  'mask',
  'pattern',
  'marker',
  'linearGradient',
  'radialGradient',
  'filter',
  'style',
  'script',
  'title',
  'desc',
  'metadata',
  'foreignObject',
  'text',
  'image',
]);
const amount = (text: string | undefined, other: number) => {
  const n = parseFloat(text ?? '');
  return Number.isFinite(n) ? (text!.trim().endsWith('%') ? n / 100 : n) : other;
};

export function svgAsDrawing(text: string): string {
  // This is only read and never put on the page, so nothing in it can run.
  const page = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = page.documentElement;
  if (root.localName !== 'svg') throw new Error('That isn’t an SVG file.');
  const rules: { selector: string; style: CSSStyleDeclaration }[] = [];
  for (const it of page.querySelectorAll('style')) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(it.textContent ?? '');
    for (const rule of sheet.cssRules)
      if (rule instanceof CSSStyleRule) rules.push({ selector: rule.selectorText, style: rule.style });
  }
  const context = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
  /** A color as four numbers from 0 to 1, or null for none. */
  const colorOf = (value: string, current: string): number[] | null => {
    let color = value.trim();
    if (color === 'none' || color === 'transparent') return null;
    const link = /^url\(["']?#([^"')]+)/.exec(color);
    if (link) {
      // A gradient is the color in its middle.
      let it = page.getElementById(link[1]);
      const from = it?.getAttribute('href') ?? it?.getAttribute('xlink:href');
      if (it && !it.querySelector('stop') && from) it = page.getElementById(from.slice(1));
      const stops = [...(it?.querySelectorAll('stop') ?? [])];
      const stop = stops[Math.floor((stops.length - 1) / 2)];
      if (!stop) return null;
      color = ownStyle(stop)['stop-color'] || '#000';
    }
    // What takes the color of the page around it is white here, like every shape without a color.
    if (/^currentcolor$/i.test(color)) color = current || '#fff';
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = '#000';
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a].map((c) => c / 255);
  };
  const ownStyle = (it: Element): Style => {
    const own: Style = {};
    const names = [...PASSED, 'opacity', 'stop-color'];
    for (const name of names) if (it.hasAttribute(name)) own[name] = it.getAttribute(name)!;
    for (const { selector, style } of rules) {
      let isFor = false;
      try {
        isFor = it.matches(selector);
      } catch {
        /* One that this browser doesn't know. */
      }
      if (isFor) for (const name of names) if (style.getPropertyValue(name)) own[name] = style.getPropertyValue(name);
    }
    for (const part of (it.getAttribute('style') ?? '').split(';')) {
      const [name, ...value] = part.split(':');
      if (names.includes(name.trim()) && value.length)
        own[name.trim()] = value.join(':').replace('!important', '').trim();
    }
    return own;
  };
  const isColored = /(?:fill|stroke)\s*[=:]/.test(text);
  const rows: string[] = [];
  // Parts that use parts that use parts can be billions in a small file.
  let visits = 0;
  const walk = (it: Element, m: Matrix, above: Style, opacity: number, depth: number) => {
    if (LEFT_OUT.has(it.localName) || depth > 40 || rows.length > 5000 || visits++ > 50_000) return;
    const own = ownStyle(it);
    const style = { ...above, ...own };
    if (own.display === 'none') return;
    const seen = opacity * amount(own.opacity, 1);
    m = times(m, matrixOf(it.getAttribute('transform') ?? ''));
    if (it.localName === 'use') {
      const goal = page.getElementById((it.getAttribute('href') ?? it.getAttribute('xlink:href') ?? '').slice(1));
      const moved = times(m, [
        1,
        0,
        0,
        1,
        parseFloat(it.getAttribute('x') ?? '') || 0,
        parseFloat(it.getAttribute('y') ?? '') || 0,
      ]);
      if (goal?.localName === 'symbol')
        for (const inner of goal.children) walk(inner, moved, { ...style, ...ownStyle(goal) }, seen, depth + 1);
      else if (goal) walk(goal, moved, style, seen, depth + 1);
      return;
    }
    const path = pathOf(it);
    if (path && !['hidden', 'collapse'].includes(style.visibility)) {
      const round = (n: number) => Number(n.toFixed(5));
      const fill = isColored ? colorOf(style.fill || '#000', style.color) : null;
      const line = style.stroke ? colorOf(style.stroke, style.color) : null;
      const width = amount(style['stroke-width'], 1);
      const fills =
        fill && it.localName !== 'line'
          ? [
              ...fill.slice(0, 3),
              fill[3] * seen * amount(style['fill-opacity'], 1),
              style['fill-rule'] === 'evenodd' ? 1 : 0,
            ]
          : [];
      const lines =
        line && width > 0
          ? [
              ...line.slice(0, 3),
              line[3] * seen * amount(style['stroke-opacity'], 1),
              width,
              Math.max(0, ['butt', 'round', 'square'].indexOf(style['stroke-linecap'])),
              Math.max(0, ['miter', 'round', 'bevel'].indexOf(style['stroke-linejoin'])),
            ]
          : [];
      if (!isColored || fills.length || lines.length)
        rows.push(
          [m.map((n) => Number(n.toPrecision(8))), fills.map(round), lines.map(round)]
            .map((list) => list.join(' '))
            .join('|') + `|${path}`,
        );
    }
    for (const inner of it.children) walk(inner, m, style, seen, depth + 1);
  };
  walk(root, [1, 0, 0, 1, 0, 0], {}, 1, 0);
  if (!rows.length) throw new Error('There are no shapes in that file.');
  return ['fitted', ...rows].join('\n');
}

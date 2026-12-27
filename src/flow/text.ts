/**
 * A project as short text, for agents and other people who write: `show` writes it and `apply` reads it.
 * The text leaves out places, ids and settings that have their first value. AGENTS.md explains how it looks.
 */
import { KINDS, hex, isWords, rgb, type NodeKind, type Setting } from '../../nodes/catalog.ts';
import { findKind, findSetting, meant, misfit, tidied, valueOf, heightIn } from './build.ts';
import * as edits from './edits.ts';
import {
  EASES,
  GROUP,
  REPEAT,
  dependsOn,
  emptyFlow,
  isFold,
  kindOf,
  newNode,
  outputType,
  type Asset,
  type Drive,
  type Ease,
  type Flow,
  type FlowNode,
  type From,
  type Key,
  type SettingValue,
  type Shows,
} from './types.ts';

// --- Names -----------------------------------------------------------------------------------------------------------

/** "Raked lines" is `rakedLines`. */
export const camel = (words: string) =>
  words
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((it, i) => (i ? it[0].toUpperCase() + it.slice(1) : it.toLowerCase()))
    .join('');
const spoken = (handle: string) => {
  const it = handle
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replace(/_+/g, ' ')
    .trim()
    .toLowerCase();
  return it.charAt(0).toUpperCase() + it.slice(1);
};
const TAKEN = new Set(['project', 'delete', 'shows', 'skipped', 'nopreview', 'clip', '_']);
const isHandle = /^[A-Za-z_]\w*$/;

/** All nodes in the order of the text, where a group comes right before what is in it. */
export function inTextOrder(flow: Flow): FlowNode[] {
  const out: FlowNode[] = [];
  const there = new Set(flow.nodes.map((it) => it.id));
  const inside = new Map<number | undefined, FlowNode[]>();
  for (const it of flow.nodes) {
    const at = it.within !== undefined && there.has(it.within) ? it.within : undefined;
    inside.set(at, [...(inside.get(at) ?? []), it]);
  }
  const take = (at: number | undefined) => {
    for (const it of inside.get(at) ?? []) {
      out.push(it);
      if (isFold(it)) take(it.id);
    }
  };
  take(undefined);
  return out;
}
/**
 * What each node is called in the text. Of those with one name, the first has no number, and groups come last as no
 * wire says theirs.
 */
export function handlesOf(flow: Flow): Map<number, string> {
  const all = new Map<number, string>();
  const used = new Set(TAKEN);
  const list = inTextOrder(flow);
  for (const it of [...list.filter((n) => !isFold(n)), ...list.filter(isFold)]) {
    let base = camel(it.name || kindOf(it).label);
    if (!isHandle.test(base)) base = base ? `n${base}` : it.kind;
    let name = base;
    for (let n = 2; used.has(name); n++) name = base + n;
    used.add(name);
    all.set(it.id, name);
  }
  return all;
}
/** The name in the editor that a handle gives a node: none when it only says the kind, as `blur` and `blur2` do. */
function nameFrom(handle: string, kind: NodeKind): string | undefined {
  const base = camel(kind.label);
  if (handle === base || (handle.startsWith(base) && /^([2-9]|[1-9]\d+)$/.test(handle.slice(base.length))))
    return undefined;
  const name = spoken(handle);
  return name === kind.label ? undefined : name;
}
const LABEL: Record<string, NodeKind> = { [GROUP]: { ...kindOf({ kind: GROUP } as FlowNode) } };
const kindFor = (kind: string) => (kind === GROUP ? LABEL[GROUP] : findKind(kind));

// --- Writing it ------------------------------------------------------------------------------------------------------

const PARTS = ['r', 'g', 'b'];
const same = (a: unknown, b: unknown) =>
  a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((it, i) => it === b[i]));
const bare = (it: string) => (/^[A-Za-z][\w./:-]*$/.test(it) ? it : JSON.stringify(it));
const LONG = 600;

function valueText(it: Setting, value: SettingValue, indent: string, isFull: boolean): string {
  if (it.kind === 'color' && Array.isArray(value))
    return same(rgb(hex(value)), value) ? hex(value) : `rgb(${value.join(',')})`;
  if (it.kind === 'choice')
    return it.options[Number(value)] === undefined ? String(value) : bare(it.options[Number(value)]);
  if (it.kind === 'toggle' && (value === 0 || value === 1)) return value ? 'on' : 'off';
  if (typeof value !== 'string') return Array.isArray(value) ? `rgb(${value.join(',')})` : String(value);
  if (!isFull && value.length > LONG) return '~';
  if (!value.includes('\n') || value.includes('"""') || value.includes('\r')) return JSON.stringify(value);
  return `"""\n${value
    .split('\n')
    .map((line) => (line ? indent + line : line))
    .join('\n')}\n${indent}"""`;
}

/** The parts that a group shows when nobody chose them: as `edits.group` does it. */
function usualShows(flow: Flow, id: number): Shows {
  const inside = edits.withInside(flow, [id]);
  inside.delete(id);
  const shows: Shows = { inputs: [], outputs: [], settings: [] };
  const used = new Map<string, boolean>();
  for (const it of flow.nodes)
    for (const from of [...Object.values(it.inputs), ...it.drives.map((d) => d.from)]) {
      const key = `${from.node}.${from.output}`;
      used.set(key, used.get(key) || !inside.has(it.id));
    }
  for (const it of flow.nodes) {
    if (!inside.has(it.id)) continue;
    kindOf(it).inputs.forEach((port, input) => {
      const from = it.inputs[input];
      if (from ? !inside.has(from.node) : !port.optional) shows.inputs.push({ node: it.id, input });
    });
    kindOf(it).outputs.forEach((_, output) => {
      const isOutside = used.get(`${it.id}.${output}`);
      if (isOutside || (isOutside === undefined && output === 0)) shows.outputs.push({ node: it.id, output });
    });
  }
  return shows;
}
const isUsual = (flow: Flow, node: FlowNode) => {
  const list = (it: Shows | undefined) =>
    it &&
    JSON.stringify([
      it.inputs.map((p) => [p.node, p.input]),
      it.outputs.map((p) => [p.node, p.output]),
      it.settings.map((p) => [p.node, p.key]),
    ]);
  return list(node.shows) === list(usualShows(flow, node.id));
};

export interface ShowOptions {
  /** Only these nodes. A group comes with all that is in it. */ only?: string[];
  /** Long code too, which is `~` otherwise. */ isFull?: boolean;
}
export function show(flow: Flow, { only = [], isFull = false }: ShowOptions = {}): string {
  const handles = handlesOf(flow);
  const nodes = edits.byId(flow);
  const out: string[] = [];
  const ref = (from: From) => {
    const source = nodes.get(from.node);
    const port = source && kindOf(source).outputs[from.output];
    return `${handles.get(from.node) ?? '_'}${from.output ? `.${port ? camel(port.name) : from.output}` : ''}`;
  };
  const one = (node: FlowNode, indent: string) => {
    const kind = kindOf(node);
    const handle = handles.get(node.id)!;
    const bits: string[] = [];
    const name = (node.name || undefined) === nameFrom(handle, kind) ? '' : ` ${JSON.stringify(node.name ?? '')}`;
    const wires = Object.entries(node.inputs)
      .filter(([, from]) => nodes.has(from.node))
      .map(([input, from]) => {
        const port = kind.inputs[Number(input)];
        return Number(input) === 0 || !port ? ref(from) : `${camel(port.name)}: ${ref(from)}`;
      });
    if (wires.length && !node.inputs[0]) wires[0] = wires[0].includes(':') ? wires[0] : `_, ${wires[0]}`;
    for (const it of kind.settings) {
      const value = node.settings[it.key];
      if (value !== undefined && !same(value, it.value)) bits.push(`${it.key}=${valueText(it, value, indent, isFull)}`);
    }
    for (const it of node.drives) {
      const isColor = kind.settings.find((s) => s.key === it.key)?.kind === 'color';
      bits.push(
        `${it.key}${isColor ? `.${PARTS[it.part]}` : ''}+=${ref(it.from)}` +
          `${it.channel ? `[${it.channel + 1}]` : ''}${it.amount === 1 ? '' : `*${it.amount}`}`,
      );
    }
    for (const [key, all] of Object.entries(node.keys))
      if (all.length)
        bits.push(
          `${key}@${all.map((k) => `${k.time}:${k.value}${k.ease === 'smooth' ? '' : `:${camel(k.ease)}`}`).join(',')}`,
        );
    if (node.clip) bits.push(`clip=${node.clip.join('..')}`);
    if (node.isSkipped) bits.push('skipped');
    if (node.hidesPreview) bits.push('nopreview');
    const head = `${indent}${handle}${name} = ${node.kind}${isFold(node) ? '' : `(${wires.join(', ')})`}`;
    // A long node goes on in the next lines.
    let text = head;
    let wide = head.length;
    for (const it of bits) {
      if (wide + it.length > 150 && wide > indent.length + 2) {
        text += `\n${indent}  ${it}`;
        wide = indent.length + 2 + it.length;
      } else {
        text += ` ${it}`;
        wide += it.length + 1;
      }
      if (it.includes('\n')) wide = 4;
    }
    if (!isFold(node)) {
      out.push(text);
      return;
    }
    out.push(`${text} {`);
    if (!isUsual(flow, node)) {
      const it = node.shows ?? { inputs: [], outputs: [], settings: [] };
      const there = <T extends { node: number }>(list: T[]) => list.filter((p) => nodes.has(p.node));
      const portName = (id: number, side: 'inputs' | 'outputs', i: number) =>
        camel(kindOf(nodes.get(id)!)[side][i]?.name ?? '') || i;
      out.push(
        `${indent}  shows inputs=${there(it.inputs)
          .map((p) => `${handles.get(p.node)}.${portName(p.node, 'inputs', p.input)}`)
          .join(',')} outputs=${there(it.outputs)
          .map((p) => `${handles.get(p.node)}.${portName(p.node, 'outputs', p.output)}`)
          .join(',')} settings=${there(it.settings)
          .map((p) => `${handles.get(p.node)}.${p.key}`)
          .join(',')}`,
      );
    }
    for (const inner of flow.nodes) if (inner.within === node.id) one(inner, `${indent}  `);
    out.push(`${indent}}`);
  };
  if (only.length) {
    const ids = new Map([...handles].map(([id, handle]) => [handle, id]));
    for (const it of only) {
      const id = ids.get(it);
      if (id === undefined) throw new Error(`There is no node ${it}.${meant(it, [...ids.keys()])}`);
      one(nodes.get(id)!, '');
    }
  } else {
    out.push(`project ${JSON.stringify(flow.name)} ${flow.width}x${flow.height} ${flow.length}s`);
    for (const it of flow.nodes) if (it.within === undefined || !nodes.has(it.within)) one(it, '');
  }
  return `${out.join('\n')}\n`;
}

// --- Reading it ------------------------------------------------------------------------------------------------------

interface TextRef {
  handle: string;
  output?: string;
  channel: number;
  line: number;
}
type Change = { line: number; key: string } & (
  | { how: 'set'; value: string; isText: boolean }
  | { how: 'keep' }
  | { how: 'load'; path: string }
  | { how: 'reset' }
  | { how: 'drive'; part?: string; from: TextRef; amount: number }
  | { how: 'keys'; keys: Key[] }
);
interface Statement {
  line: number;
  handle: string;
  name?: string;
  /** Without one it changes a node that is there. */
  kind?: string;
  inputs?: { port?: string; from: TextRef | null; line: number }[];
  changes: Change[];
  clip?: [number, number];
  flags: Set<string>;
  body?: Statement[];
  shows?: Record<'inputs' | 'outputs' | 'settings', TextRef[]>;
}
export interface Parsed {
  project?: { name?: string; width?: number; height?: number; length?: number };
  list: Statement[];
  gone: { handle: string; line: number }[];
}

export class TextError extends Error {
  readonly line: number;
  constructor(line: number, message: string) {
    super(message);
    this.line = line;
  }
}
const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const easeOf = new Map(EASES.map((it) => [camel(it), it]));

export function parse(text: string): Parsed {
  let at = 0;
  let isLineStart = true;
  const line = (where = at) => {
    let n = 1;
    for (let i = 0; i < where; i++) if (text[i] === '\n') n++;
    return n;
  };
  const fail = (message: string): never => {
    throw new TextError(line(), message);
  };
  /** Goes past spaces, new lines and remarks. */
  const space = () => {
    for (; at < text.length; at++) {
      if (text[at] === '\n') isLineStart = true;
      else if (text[at] === '#') {
        while (at + 1 < text.length && text[at + 1] !== '\n') at++;
      } else if (!/\s/.test(text[at])) return;
    }
  };
  const match = (rule: RegExp): string | null => {
    const it = new RegExp(rule.source, 'y');
    it.lastIndex = at;
    const found = it.exec(text);
    if (!found) return null;
    at += found[0].length;
    isLineStart = false;
    return found[0];
  };
  const sees = (rule: RegExp) => {
    const it = new RegExp(rule.source, 'y');
    it.lastIndex = at;
    return it.test(text);
  };
  const near = () => JSON.stringify(text.slice(at, at + 24).split('\n')[0]);
  const need = (rule: RegExp, what: string): string => match(rule) ?? fail(`Here should be ${what}, not ${near()}.`);
  const quoted = (): string => {
    const it = need(/"(?:[^"\\\n]|\\.)*"/, 'a text in quotes');
    try {
      return JSON.parse(it) as string;
    } catch {
      return fail(`${it} isn’t a text: a backslash is written twice.`);
    }
  };
  const handle = () => need(/[A-Za-z_]\w*/, 'the name of a node');
  const ref = (): TextRef => {
    const it: TextRef = { line: line(), handle: handle(), channel: 0 };
    if (match(/\./)) it.output = need(/\w+/, 'the name of an output');
    if (match(/\[/)) {
      it.channel = Number(need(/\d+/, 'the number of a channel, from 1')) - 1;
      if (it.channel < 0) fail('Channels count from 1.');
      need(/\]/, 'a ]');
    }
    return it;
  };
  const number = (what: string) => Number(need(NUMBER, what));
  const block = (): string => {
    const from = at;
    match(/"""[^\S\n]*\n/);
    const end = text.slice(at).match(/(^|\n)([^\S\n]*)"""/);
    if (!end) {
      at = from;
      return fail('This """ has no end.');
    }
    const lines = text.slice(at, at + end.index!);
    const indent = end[2];
    at += end.index! + end[0].length;
    isLineStart = false;
    return lines
      .split('\n')
      .map((it) => (indent && it.startsWith(indent) ? it.slice(indent.length) : it))
      .join('\n');
  };
  const change = (): Change => {
    const from = line();
    if (match(/-/)) return { line: from, key: need(/\w+/, 'a setting'), how: 'reset' };
    const key = need(/[A-Za-z_]\w*/, 'a setting');
    const base = { line: from, key };
    if (match(/@/)) {
      const keys: Key[] = [];
      do {
        const time = number('a time in seconds');
        need(/:/, 'a : and a value');
        const value = number('a value');
        const word = match(/:[A-Za-z]+/)?.slice(1);
        if (word && !easeOf.has(word)) fail(`There is no way to go ${word}.${meant(word, [...easeOf.keys()])}`);
        keys.push({ time, value, ease: (word ? easeOf.get(word) : 'smooth') as Ease });
      } while (match(/,/));
      return { ...base, how: 'keys', keys };
    }
    const part = match(/\.\w+/)?.slice(1);
    if (part && !PARTS.includes(part)) fail(`A color has the parts r, g and b, not ${part}.`);
    if (match(/\+=/)) {
      const source = ref();
      return { ...base, how: 'drive', part, from: source, amount: match(/\*/) ? number('how many times') : 1 };
    }
    if (sees(/\s+\+?=/)) fail(`Settings have no spaces around the =: ${key}=…`);
    need(/=/, `a = after ${key}`);
    if (part) fail(`Only a signal moves one part of a color: ${key}.${part}+=…`);
    if (sees(/"""[^\S\n]*\n/)) return { ...base, how: 'set', value: block(), isText: true };
    if (sees(/"/)) return { ...base, how: 'set', value: quoted(), isText: true };
    if (match(/~/)) return { ...base, how: 'keep' };
    if (match(/@/))
      return { ...base, how: 'load', path: sees(/"/) ? quoted() : need(/[^\s{}]+/, 'the path of a file') };
    return {
      ...base,
      how: 'set',
      value: match(/rgb\([^)\n]*\)/) ?? need(/[^\s{}]+/, `a value for ${key}`),
      isText: false,
    };
  };
  const statement = (): Statement => {
    const it: Statement = { line: line(), handle: handle(), changes: [], flags: new Set() };
    if (TAKEN.has(it.handle)) fail(`${it.handle} can’t be the name of a node.`);
    match(/[^\S\n]+(?=")/);
    if (sees(/"/)) it.name = quoted();
    if (match(/\s*=\s+/)) it.kind = need(/[A-Za-z]\w*/, 'the kind of a node');
    else if (sees(/=/)) fail(`A node is written with spaces around its =: ${it.handle} = blur(…)`);
    if (match(/[^\S\n]*\(/)) {
      it.inputs = [];
      for (space(); !match(/\)/); space()) {
        const from = line();
        const port = match(/\w+(?=\s*:)/) ?? undefined;
        if (port) {
          match(/\s*:/);
          space();
        }
        if (match(/_(?!\w)/)) it.inputs.push({ port, from: null, line: from });
        else {
          const source = ref();
          if (sees(/\s*\(/)) fail(`${source.handle}(…) can’t be inside another node: give it a line of its own.`);
          it.inputs.push({ port, from: source, line: from });
        }
        space();
        if (!match(/,/) && !sees(/\)/)) fail(`Here should be a , or a ), not ${near()}.`);
      }
    }
    for (;;) {
      isLineStart = false;
      space();
      if (at >= text.length) return it;
      if (sees(/\{/)) {
        match(/\{/);
        it.body = [];
        for (isLineStart = true, space(); !match(/\}/); space()) {
          if (at >= text.length) throw new TextError(it.line, `The { of ${it.handle} has no }.`);
          if (match(/shows(?=\s)/)) it.shows = showing();
          else it.body.push(statement());
        }
        return it;
      }
      const flag = match(/(?:skipped|nopreview)(?![\w=+@.(])/);
      if (flag) {
        it.flags.add(flag);
        continue;
      }
      const isChange = sees(/-?[A-Za-z_]\w*(?:\.\w+)?(?:\+?=\S|@)|-[A-Za-z_]\w*/);
      if (!isChange && (isLineStart || sees(/\}/))) return it;
      if (match(/clip=/)) {
        const from = number('when the clip starts');
        need(/\.\./, '.. and when the clip ends');
        it.clip = [from, number('when the clip ends')];
      } else it.changes.push(change());
    }
  };
  const showing = (): Statement['shows'] => {
    const it = { inputs: [] as TextRef[], outputs: [] as TextRef[], settings: [] as TextRef[] };
    for (;;) {
      match(/[^\S\n]+/);
      const side = match(/(?:inputs|outputs|settings)=/)?.slice(0, -1) as keyof typeof it | undefined;
      if (!side) return it;
      while (sees(/[A-Za-z_]/) && !sees(/(?:inputs|outputs|settings)=/)) {
        it[side].push(ref());
        if (!match(/,/)) break;
      }
    }
  };

  const out: Parsed = { list: [], gone: [] };
  for (space(); at < text.length; space()) {
    if (match(/project(?=\s+["\d])/)) {
      out.project = {};
      for (;;) {
        match(/[^\S\n]+/);
        if (sees(/"/)) out.project.name = quoted();
        else if (sees(/\d+x\d+/))
          [out.project.width, out.project.height] = match(/\d+x\d+/)!
            .split('x')
            .map(Number);
        else if (sees(/[\d.]+s/)) out.project.length = Number(match(/[\d.]+s/)!.slice(0, -1));
        else break;
      }
    } else if (match(/delete(?=\s+\w)/)) {
      do {
        match(/[^\S\n]+/);
        out.gone.push({ line: line(), handle: handle() });
      } while (match(/[^\S\n]*,|[^\S\n]+(?=\w)/));
    } else out.list.push(statement());
  }
  return out;
}

// --- Making a project of it ------------------------------------------------------------------------------------------

/** A part with the project's own names for what it needs, and other names where the project has its names already. */
export function fitPart(text: string, flow: Flow, given: Record<string, string>): { parsed: Parsed; needs: string[] } {
  const parsed = parse(text);
  const used = new Set(handlesOf(flow).values());
  const mine = new Map<string, string>();
  const needs = new Set<string>();
  const each = (list: Statement[], what: (it: Statement) => void) => {
    for (const it of list) {
      what(it);
      if (it.body) each(it.body, what);
    }
  };
  each(parsed.list, (it) => {
    let name = it.handle;
    for (let n = 2; used.has(name); n++) name = it.handle + n;
    used.add(name);
    mine.set(it.handle, name);
  });
  const fit = (it: TextRef) => {
    const [handle, output] = (given[it.handle] ?? '').split('.');
    if (!mine.has(it.handle) && !handle) needs.add(it.handle);
    it.handle = mine.get(it.handle) ?? (handle || it.handle);
    it.output ??= output;
  };
  each(parsed.list, (it) => {
    it.handle = mine.get(it.handle)!;
    for (const wire of it.inputs ?? []) if (wire.from) fit(wire.from);
    for (const c of it.changes) if (c.how === 'drive') fit(c.from);
    if (it.shows) Object.values(it.shows).flat().forEach(fit);
  });
  return { parsed, needs: [...needs] };
}

export interface Problem {
  line?: number;
  isError: boolean;
  text: string;
}
export interface Applied {
  flow: Flow;
  problems: Problem[];
  added: string[];
  changed: string[];
  gone: string[];
  /** Nodes that have another handle in the project than in the text. */
  renamed: [string, string][];
}
export interface ApplyOptions {
  /** The nodes that the text doesn't have stay as they are. Otherwise the text is the whole project. */
  isEdit?: boolean;
  /** Reads a file for `@path`: as text, or to put into the project. */
  read?: (path: string) => { text: string; asset: Asset; name: string };
}

/** Puts what the text says into a project, or makes a new one. Nodes that were there keep their place and id. */
export function apply(
  before: Flow | null,
  text: string | Parsed,
  { isEdit = false, read }: ApplyOptions = {},
): Applied {
  const flow: Flow = before ? structuredClone(before) : emptyFlow();
  const problems: Problem[] = [];
  const oldNodes = new Map((before?.nodes ?? []).map((it) => [it.id, it]));
  const nothing = { flow, problems, added: [], changed: [], gone: [], renamed: [] };
  const error = (line: number | undefined, message: string) => {
    problems.push({ line, isError: true, text: message });
  };
  let parsed: Parsed;
  try {
    parsed = typeof text === 'string' ? parse(text) : text;
  } catch (e) {
    if (!(e instanceof TextError)) throw e;
    error(e.line, e.message);
    return nothing;
  }
  Object.assign(flow, Object.fromEntries(Object.entries(parsed.project ?? {}).filter(([, it]) => it !== undefined)));
  if (flow.width < 16 || flow.height < 16 || flow.width > 7680 || flow.height > 7680)
    error(1, 'A project is from 16x16 to 7680x7680.');
  if (!(flow.length >= 0.1 && flow.length <= 86400)) error(1, 'A project is from 0.1s to 86400s long.');

  const oldHandles = handlesOf(flow);
  const ids = new Map<string, number>([...oldHandles].map(([id, handle]) => [handle, id]));
  const usual = new Set(flow.nodes.filter((it) => isFold(it) && isUsual(flow, it)).map((it) => it.id));
  const nodes = edits.byId(flow);
  const order: FlowNode[] = [];
  const mine = new Map<string, FlowNode>();
  const handles = new Map<number, string>(isEdit ? oldHandles : []);
  const statements: { it: Statement; node: FlowNode; isNew: boolean }[] = [];
  let next = edits.nextId(flow);

  // First all nodes, as a wire may go to one that is written further down.
  const take = (list: Statement[], within: number | undefined) => {
    for (const it of list) {
      if (mine.has(it.handle)) {
        error(it.line, `There are two nodes ${it.handle}.`);
        continue;
      }
      let node: FlowNode | undefined;
      let isNew = false;
      if (it.kind === undefined) {
        node = isEdit ? nodes.get(ids.get(it.handle) ?? -1) : undefined;
        if (!node) {
          error(
            it.line,
            isEdit
              ? `There is no node ${it.handle}.${meant(it.handle, [...ids.keys()])} A new one is written ${it.handle}` +
                  ' = kind(…).'
              : `${it.handle} has no kind: ${it.handle} = kind(…).`,
          );
          continue;
        }
        if (it.name !== undefined) node.name = it.name || undefined;
      } else {
        let kind: NodeKind;
        try {
          kind = kindFor(it.kind);
        } catch (e) {
          error(it.line, (e as Error).message);
          continue;
        }
        const byName = it.name
          ? flow.nodes.filter((n) => n.name === it.name && n.kind === it.kind && ![...mine.values()].includes(n))
          : [];
        const old = nodes.get(ids.get(it.handle) ?? -1) ?? (byName.length === 1 ? byName[0] : undefined);
        const isSame = old && (old.kind === it.kind || (isFold(old) && (it.kind === GROUP || it.kind === REPEAT)));
        const made = newNode(it.kind, isSame ? old.id : next++, old?.x ?? 0, old?.y ?? 0);
        if (isSame) {
          node = old;
          // In the order that it had, so that the file changes as little as possible.
          node.settings = {
            ...Object.fromEntries(
              Object.keys(node.settings)
                .filter((key) => key in made.settings)
                .map((key) => [key, made.settings[key]]),
            ),
            ...made.settings,
          };
          node.kind = it.kind;
          [node.inputs, node.drives, node.keys] = [{}, [], {}];
          for (const key of ['clip', 'isSkipped', 'hidesPreview'] as const) delete node[key];
        } else {
          node = made;
          nodes.set(node.id, node);
          isNew = true;
          // Another kind in the place of one that is there: wires to its handle go to the new one.
          if (old) nodes.delete(old.id);
        }
        const name = it.name !== undefined ? it.name || undefined : nameFrom(it.handle, kind);
        if (name) node.name = name;
        else delete node.name;
        if (!isEdit || isNew || within !== undefined) {
          if (within === undefined) delete node.within;
          else node.within = within;
        }
      }
      if (it.body && !isFold(node)) error(it.line, `Only a group and a repeat have { }, not ${node.kind}.`);
      if (!it.body && it.kind !== undefined && isFold(node)) error(it.line, `${it.handle} needs its nodes in { }.`);
      mine.set(it.handle, node);
      handles.set(node.id, it.handle);
      statements.push({ it, node, isNew });
      if (isNew) order.push(node);
      if (it.body) take(it.body, node.id);
    }
  };
  take(parsed.list, undefined);

  // What stays, and what is new after it.
  const replaced = flow.nodes.filter((it) => !nodes.has(it.id)).map((it) => it.id);
  const given = new Set([...mine.values()].map((it) => it.id));
  flow.nodes = [...flow.nodes.filter((it) => (isEdit ? !replaced.includes(it.id) : given.has(it.id))), ...order];
  const swapped = new Map(replaced.map((id) => [id, mine.get(oldHandles.get(id)!)!.id]));
  if (swapped.size)
    for (const it of flow.nodes) {
      for (const from of [...Object.values(it.inputs), ...it.drives.map((d) => d.from)])
        from.node = swapped.get(from.node) ?? from.node;
      if (it.within !== undefined) it.within = swapped.get(it.within) ?? it.within;
    }
  const gone = isEdit
    ? []
    : (before?.nodes ?? [])
        .filter((it) => !given.has(it.id) && !swapped.has(it.id))
        .map((it) => oldHandles.get(it.id)!);
  for (const it of parsed.gone) {
    const id = ids.get(it.handle);
    if (id === undefined || !flow.nodes.some((n) => n.id === id))
      error(it.line, `There is no node ${it.handle}.${meant(it.handle, [...ids.keys()])}`);
    else if (given.has(id)) error(it.line, `${it.handle} is both changed and deleted.`);
    else {
      flow.nodes = edits.remove(flow, [id]).nodes;
      gone.push(it.handle);
    }
  }
  // `edits.remove` makes new objects of nodes that lose a wire.
  const now = edits.byId(flow);
  const find = new Map([...handles].filter(([id]) => now.has(id)).map(([id, handle]) => [handle, id]));
  const call = (id: number) => handles.get(id) ?? now.get(id)?.name ?? String(id);

  const resolve = (it: TextRef): From | null => {
    const id = find.get(it.handle);
    if (id === undefined) {
      error(it.line, `There is no node ${it.handle}.${meant(it.handle, [...find.keys()])}`);
      return null;
    }
    const source = now.get(id)!;
    const { outputs } = kindOf(source);
    if (isFold(source)) {
      error(it.line, `${it.handle} is a group. Wires go to the nodes in it, by their own names.`);
      return null;
    }
    if (!outputs.length) {
      error(it.line, `${it.handle} gives nothing: ${source.kind} is an end.`);
      return null;
    }
    if (it.output === undefined) return { node: id, output: 0 };
    const output = portAt(outputs, it.output);
    if (output < 0) {
      error(
        it.line,
        `${it.handle} has no output ${it.output}.${meant(
          it.output,
          outputs.map((p) => camel(p.name)),
        )}`,
      );
      return null;
    }
    return { node: id, output };
  };

  const lines = new Map<string, number>();
  for (const {
    it,
    node: { id },
  } of statements) {
    const node = now.get(id);
    if (!node) continue;
    const kind = kindOf(node);
    let place = 0;
    if (it.inputs)
      for (const wire of it.inputs) {
        const input = wire.port === undefined ? place : portAt(kind.inputs, wire.port);
        if (input < 0 || input >= kind.inputs.length) {
          error(
            wire.line,
            wire.port === undefined
              ? `${node.kind} has ${kind.inputs.length || 'no'} input${kind.inputs.length === 1 ? '' : 's'}.`
              : `${node.kind} has no input ${wire.port}.${meant(
                  wire.port,
                  kind.inputs.map((p) => camel(p.name)),
                )}`,
          );
          continue;
        }
        place = input + 1;
        const from = wire.from && resolve(wire.from);
        if (from) {
          node.inputs[input] = from;
          lines.set(`${id} ${input}`, wire.line);
        } else if (!wire.from) delete node.inputs[input];
      }
    // A drive or keys in an edit take the place of the ones that were there.
    for (const c of it.changes) {
      let setting: Setting;
      try {
        setting = findSetting(kind, c.key);
      } catch (e) {
        error(c.line, (e as Error).message);
        continue;
      }
      const moves = () => {
        if (
          (setting.kind === 'number' && !setting.isFixed) ||
          (setting.kind === 'color' && c.how === 'drive') ||
          setting.kind === 'toggle' ||
          setting.kind === 'choice'
        )
          return true;
        error(c.line, `${node.kind}'s ${c.key} can't be ${c.how === 'drive' ? 'driven' : 'on the timeline'}.`);
        return false;
      };
      try {
        if (c.how === 'reset') {
          node.settings[c.key] = setting.value;
          node.drives = node.drives.filter((d) => d.key !== c.key);
          delete node.keys[c.key];
        } else if (c.how === 'set')
          node.settings[c.key] = valueOf(kind, setting, readValue(setting, c.value, c.isText));
        else if (c.how === 'keep') {
          const old = oldNodes.get(id)?.settings[c.key];
          if (old === undefined) error(c.line, `~ keeps what is in the project, and ${it.handle} isn't in it yet.`);
          else node.settings[c.key] = old;
        } else if (c.how === 'load') {
          if (!isWords(setting)) {
            error(c.line, `${node.kind}'s ${c.key} doesn't take a file.`);
            continue;
          }
          if (!read) {
            error(c.line, 'Files can’t be read here.');
            continue;
          }
          const file = read(c.path);
          if (setting.kind !== 'file') node.settings[c.key] = file.text.replace(/\n$/, '');
          else {
            let name = file.name;
            for (let n = 2; flow.files[name] && flow.files[name].data !== file.asset.data; n++)
              name = file.name.replace(/(\.[^.]*)?$/, ` ${n}$1`);
            flow.files[name] = file.asset;
            node.settings[c.key] = name;
          }
        } else if (c.how === 'keys') {
          if (moves()) node.keys[c.key] = [...c.keys].sort((a, b) => a.time - b.time);
        } else if (c.how === 'drive' && moves()) {
          if (setting.kind === 'color' && !c.part) {
            error(c.line, `A color is driven by its parts: ${c.key}.r+=…, ${c.key}.g+=…, ${c.key}.b+=…`);
            continue;
          }
          if (setting.kind !== 'color' && c.part) {
            error(c.line, `${c.key} isn't a color, so it has no ${c.part}.`);
            continue;
          }
          const from = resolve(c.from);
          if (!from) continue;
          const drive: Drive = {
            key: c.key,
            part: c.part ? PARTS.indexOf(c.part) : 0,
            from,
            channel: c.from.channel,
            amount: c.amount,
          };
          if (it.kind !== undefined && node.drives.some((d) => d.key === drive.key && d.part === drive.part))
            error(c.line, `${c.key} has two drives. Add the signals up in a math or a formula first.`);
          node.drives = [...node.drives.filter((d) => d.key !== drive.key || d.part !== drive.part), drive];
          lines.set(`${id} ${drive.key} ${drive.part}`, c.line);
        }
      } catch (e) {
        error(c.line, (e as Error).message);
      }
    }
    if (it.clip) {
      if (it.clip[1] > it.clip[0]) node.clip = it.clip;
      else error(it.line, 'A clip ends after it starts.');
    }
    if (it.flags.has('skipped')) node.isSkipped = true;
    if (it.flags.has('nopreview')) node.hidesPreview = true;
  }

  // Now that all is there: does it fit?
  for (const node of flow.nodes) {
    for (const [input, from] of Object.entries(node.inputs)) {
      const wrong = misfit(now, from, node.id, Number(input), call);
      if (wrong) {
        error(lines.get(`${node.id} ${input}`), wrong);
        delete node.inputs[Number(input)];
      }
    }
    for (const it of [...node.drives]) {
      const type = outputType(now, it.from);
      const isCircle = dependsOn(now, it.from.node, node.id);
      if (type === 'signal' && !isCircle) continue;
      error(
        lines.get(`${node.id} ${it.key} ${it.part}`),
        isCircle
          ? `${call(it.from.node)} driving ${it.key} of ${call(node.id)} closes a circle.`
          : `Only a signal can drive ${it.key}, and ${call(it.from.node)} gives ${type}` +
              `.${type === 'event' ? ' Put an envelope between them.' : ''}`,
      );
      node.drives = node.drives.filter((d) => d !== it);
    }
  }
  for (const node of flow.nodes) {
    if (!isFold(node)) continue;
    const wanted = statements.find((s) => s.node.id === node.id)?.it;
    if (wanted?.shows) {
      const shows: Shows = { inputs: [], outputs: [], settings: [] };
      for (const side of ['inputs', 'outputs', 'settings'] as const)
        for (const it of wanted.shows[side]) {
          const id = find.get(it.handle);
          const inner = id === undefined ? undefined : now.get(id);
          const what = it.output ?? '';
          if (!inner) {
            error(it.line, `There is no node ${it.handle}.${meant(it.handle, [...find.keys()])}`);
            continue;
          }
          if (side === 'settings') {
            if (kindOf(inner).settings.some((s) => s.key === what)) shows.settings.push({ node: inner.id, key: what });
            else error(it.line, `${inner.kind} has no ${what}.`);
            continue;
          }
          const which = portAt(kindOf(inner)[side], what);
          if (which < 0)
            error(
              it.line,
              `${it.handle} has no ${side.slice(0, -1)} ${what}.${meant(
                what,
                kindOf(inner)[side].map((p) => camel(p.name)),
              )}`,
            );
          else if (side === 'inputs') shows.inputs.push({ node: inner.id, input: which });
          else shows.outputs.push({ node: inner.id, output: which });
        }
      node.shows = shows;
    } else if (!node.shows || usual.has(node.id) || wanted?.kind !== undefined) node.shows = usualShows(flow, node.id);
  }

  const result = place(edits.withoutUnusedFiles(flow), new Set(order.map((it) => it.id)), swapped);
  // A name that would give another handle is spelled out, so that the same text finds its nodes again.
  const settled = () => handlesOf(result);
  let after = settled();
  for (const { it, node } of statements) {
    const mineNow = result.nodes.find((n) => n.id === node.id);
    if (mineNow && it.kind !== undefined && it.name === undefined && after.get(node.id) !== it.handle)
      mineNow.name = spoken(it.handle);
  }
  after = settled();
  const renamed = statements.flatMap(({ it, node }): [string, string][] => {
    const to = after.get(node.id);
    return to && to !== it.handle ? [[it.handle, to]] : [];
  });
  const added = statements.filter((s) => s.isNew).map((s) => s.it.handle);
  const changed = statements
    .filter(
      (s) =>
        !s.isNew &&
        JSON.stringify(sorted(oldNodes.get(s.node.id))) !==
          JSON.stringify(sorted(result.nodes.find((n) => n.id === s.node.id))),
    )
    .map((s) => s.it.handle);
  return { flow: result, problems, added, changed, gone, renamed };
}
const sorted = (it: unknown): unknown =>
  it && typeof it === 'object' && !Array.isArray(it)
    ? Object.fromEntries(
        Object.entries(it)
          .filter(([, v]) => v !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([k, v]) => [k, sorted(v)]),
      )
    : Array.isArray(it)
      ? it.map(sorted)
      : it;

/** An input or an output by its name, or by its number from 0. */
function portAt(ports: { name: string }[], name: string): number {
  const at = ports.findIndex((it) => camel(it.name).toLowerCase() === name.toLowerCase());
  return at >= 0 || !/^\d+$/.test(name) || !ports[Number(name)] ? at : Number(name);
}
function readValue(it: Setting, value: string, isText: boolean): SettingValue | boolean {
  if (isText || isWords(it)) return value;
  if (it.kind === 'color') {
    const parts = value
      .match(/^rgb\((.*)\)$/)?.[1]
      .split(',')
      .map(Number);
    return parts ? (parts as [number, number, number]) : value;
  }
  if (it.kind === 'toggle')
    return /^(on|yes|true)$/i.test(value) ? true : /^(off|no|false)$/i.test(value) ? false : value;
  if (it.kind === 'choice' && it.options.some((o) => o.toLowerCase() === value.toLowerCase())) return value;
  return value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : value;
}

/** Finds a place for new nodes. A project that is all new is laid out as Tidy does it. */
function place(flow: Flow, added: Set<number>, swapped: Map<number, number>): Flow {
  const settled = new Set(swapped.values());
  const nodes = edits.byId(flow);
  const outer = (id: number, within: number | undefined): FlowNode | undefined => {
    for (let it = nodes.get(id); it; it = it.within === undefined ? undefined : nodes.get(it.within))
      if (it.within === within) return it;
    return undefined;
  };
  for (const within of new Set(flow.nodes.map((it) => it.within))) {
    const here = flow.nodes.filter((it) => it.within === within);
    if (here.every((it) => added.has(it.id))) {
      flow = tidied(flow, within);
      continue;
    }
    const high = heightIn(flow);
    const all = edits.byId(flow);
    const put = here.filter((it) => !added.has(it.id) || settled.has(it.id)).map((it) => all.get(it.id)!);
    const left = here.filter((it) => added.has(it.id) && !settled.has(it.id)).map((it) => all.get(it.id)!);
    while (left.length) {
      const isPut = (id: number) => put.find((p) => p.id === outer(id, within)?.id);
      const beside = (it: FlowNode) => {
        const inside = edits.withInside(flow, [it.id]);
        const wires = flow.nodes.flatMap((n) =>
          [...Object.values(n.inputs), ...n.drives.map((d) => d.from)].map((from) => ({ from: from.node, to: n.id })),
        );
        return {
          before: wires.filter((w) => inside.has(w.to)).flatMap((w) => isPut(w.from) ?? []),
          after: wires.filter((w) => inside.has(w.from)).flatMap((w) => isPut(w.to) ?? []),
        };
      };
      // One that has a neighbour first, so that a chain of new ones grows from what is there.
      const at = Math.max(
        0,
        left.findIndex((it) => {
          const { before, after } = beside(it);
          return before.length || after.length;
        }),
      );
      const [it] = left.splice(at, 1);
      const { before, after } = beside(it);
      const step = edits.WIDTH + 64;
      if (before.length) [it.x, it.y] = [Math.max(...before.map((p) => p.x)) + step, before[0].y];
      else if (after.length) [it.x, it.y] = [Math.min(...after.map((p) => p.x)) - step, after[0].y];
      else [it.x, it.y] = [Math.min(...put.map((p) => p.x)), Math.max(...put.map((p) => p.y + high(p))) + 40];
      for (
        let hit;
        (hit = put.find(
          (p) => Math.abs(p.x - it.x) < edits.WIDTH + 20 && it.y < p.y + high(p) + 20 && p.y < it.y + high(it) + 20,
        ));
      )
        it.y = Math.round(hit.y + high(hit) + 40);
      put.push(it);
    }
  }
  return flow;
}

/** What a project has that nobody would want, though it opens. Of what was there `before`, it says nothing. */
export function doubts(flow: Flow, before?: Flow | null): string[] {
  const { idle, ...now } = doubtsOf(flow);
  const old = before && doubtsOf(before);
  const had = new Set(old?.idle.map((it) => it.id));
  const first = idle.filter((it) => !had.has(it.id));
  const handles = handlesOf(flow);
  const names = first
    .slice(0, 10)
    .map((it) => handles.get(it.id))
    .join(', ');
  return [
    ...now.out.filter((it) => !old?.out.includes(it)),
    ...(first.length
      ? [`These lead nowhere: ${names}${first.length > 10 ? ` and ${first.length - 10} more` : ''}.`]
      : []),
  ];
}
function doubtsOf(flow: Flow): { out: string[]; idle: FlowNode[] } {
  const nodes = edits.byId(flow);
  const handles = handlesOf(flow);
  const out: string[] = [];
  const call = (it: FlowNode) => handles.get(it.id)!;
  const ends = flow.nodes.filter((it) => ['screen', 'speaker', 'record'].includes(it.kind));
  const seen = new Set<number>();
  const walk = (id: number) => {
    const it = nodes.get(id);
    if (!it || seen.has(id)) return;
    seen.add(id);
    for (const from of [...Object.values(it.inputs), ...it.drives.map((d) => d.from)]) walk(from.node);
  };
  ends.forEach((it) => walk(it.id));
  if (!flow.nodes.some((it) => it.kind === 'screen')) out.push('There is no screen, so nothing is shown.');
  const idle = ends.length ? flow.nodes.filter((it) => !seen.has(it.id) && !isFold(it) && it.kind !== 'note') : [];
  for (const it of flow.nodes) {
    const kind = kindOf(it);
    const empty = kind.inputs.filter((port, i) => !port.optional && !it.inputs[i]);
    if (empty.length)
      out.push(`${call(it)} (${it.kind}) has nothing in ${empty.map((p) => camel(p.name)).join(' and ')}.`);
    // A bit past its range is fine, and often meant.
    for (const s of kind.settings) {
      const value = it.settings[s.key];
      if (
        s.kind === 'number' &&
        typeof value === 'number' &&
        Math.abs(value) > 5 * Math.max(Math.abs(s.min), Math.abs(s.max))
      )
        out.push(`${call(it)} has ${s.key}=${value}. It usually goes from ${s.min} to ${s.max}.`);
      if (s.kind === 'file' && value && !flow.files[String(value)] && !/^(\.?\/|https?:)/.test(String(value)))
        out.push(`${call(it)} uses the file ${value}, which isn't in the project.`);
    }
  }
  return { out, idle };
}
/** What `readFlow` leaves out of a project without a word. */
export function lost(raw: string): string[] {
  const it = JSON.parse(raw) as { nodes?: unknown };
  const out: string[] = [];
  const nodes = (Array.isArray(it.nodes) ? it.nodes : []) as Partial<FlowNode>[];
  const ids = new Set<number>();
  const all = new Map(
    nodes.filter((n) => n && (n.kind === GROUP || KINDS.has(n.kind ?? ''))).map((n) => [n.id!, n as FlowNode]),
  );
  for (const n of nodes) {
    if (!n || !Number.isInteger(n.id)) {
      out.push(`A node has no id: ${JSON.stringify(n).slice(0, 80)}`);
      continue;
    }
    if (ids.has(n.id!)) out.push(`Two nodes have the id ${n.id}.`);
    ids.add(n.id!);
    let kind: NodeKind;
    try {
      kind = kindFor(String(n.kind));
    } catch (e) {
      out.push(`Node ${n.id}: ${(e as Error).message}`);
      continue;
    }
    const say = (text: string) => out.push(`Node ${n.id} (${n.name ?? n.kind}): ${text}`);
    for (const key of Object.keys(n.settings ?? {}))
      try {
        findSetting(kind, key);
      } catch (e) {
        say((e as Error).message);
      }
    for (const from of [...Object.values(n.inputs ?? {}), ...(n.drives ?? []).map((d) => d?.from)])
      if (!all.has(from?.node)) say(`a wire comes from node ${from?.node}, which isn't there.`);
    for (const d of n.drives ?? [])
      try {
        findSetting(kind, d?.key);
      } catch (e) {
        say((e as Error).message);
      }
  }
  return out;
}

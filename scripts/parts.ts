/** What the script of Poster is built with: adding nodes by name, folding parts into groups, and listening to the music. */
import { writeFileSync } from 'node:fs';
import { KINDS } from '../nodes/catalog.ts';
import * as edits from '../src/flow/edits.ts';
import { canConnect, emptyFlow, portsOf, type Ease, type Flow, type SettingValue } from '../src/flow/types.ts';

/** Four times the song, so the music doesn't jump when the timeline starts over. */
export const LENGTH = 128;
export type Ref = number | [number, number];
const wireOf = (it: Ref) => (typeof it === 'number' ? { node: it, output: 0 } : { node: it[0], output: it[1] });

export class Build {
  flow: Flow;
  constructor(name: string) { this.flow = { ...emptyFlow(name), length: LENGTH, width: 1920, height: 1080 }; }
  /** A color is written as `#rrggbb`, and a choice as its words. */
  add(kind: string, settings: Record<string, SettingValue | boolean> = {}, inputs: (Ref | null)[] = [], name?: string): number {
    const known = KINDS.get(kind);
    if (!known) throw new Error(`There is no ${kind}.`);
    const [flow, id] = edits.add(this.flow, kind, 0, 0);
    this.flow = name ? edits.change(flow, id, { name }) : flow;
    for (const [key, value] of Object.entries(settings)) {
      const it = known.settings.find((s) => s.key === key);
      if (!it) throw new Error(`${kind} has no ${key}.`);
      const to = it.kind === 'color' ? rgb(value as string) : it.kind === 'choice' ? it.options.indexOf(value as string) : typeof value === 'boolean' ? Number(value) : value;
      if (it.kind === 'choice' && to === -1) throw new Error(`${kind}.${key} has no ${value}.`);
      this.flow = edits.set(this.flow, id, key, to);
    }
    inputs.forEach((it, i) => {
      if (it === null) return;
      if (!canConnect(edits.byId(this.flow), wireOf(it), id, i)) throw new Error(`${JSON.stringify(it)} doesn't fit into input ${i} of ${name ?? kind}.`);
      this.flow = edits.connect(this.flow, wireOf(it), id, i);
    });
    return id;
  }
  drive(to: number, key: string, it: Ref, channel = 0, amount = 1, part = 0) { this.flow = edits.drive(this.flow, to, { key, part, from: wireOf(it), channel, amount }); return to; }
  keys(to: number, key: string, list: [number, number][], ease: Ease = 'smooth') { this.flow = edits.setKeys(this.flow, to, key, list.map(([time, value]) => ({ time, value, ease }))); return to; }
  formula(name: string, lines: Record<string, string>, inputs: (Ref | null)[] = []) { return this.add('formula', { code: Object.entries(lines).map(([key, it]) => `${key} = ${it}`).join('\n') }, inputs, name); }
  /** Folds all that `make` adds into a group with this name. */
  part<T>(name: string, make: () => T): T {
    const had = new Set(this.flow.nodes.map((it) => it.id)), out = make();
    const mine = this.flow.nodes.filter((it) => !had.has(it.id) && it.within === undefined).map((it) => it.id);
    if (mine.length > 1) {
      const [flow, id] = edits.group(this.flow, new Set(mine), name);
      this.flow = edits.tidy(flow, id, this.height(flow));
    }
    return out;
  }
  private height(flow: Flow) {
    const nodes = edits.byId(flow);
    return (node: Flow['nodes'][number]) => {
      const { inputs, outputs } = portsOf(nodes, node);
      return edits.HEADER + edits.previewOf(node) + Math.max(inputs.length, outputs.length) * edits.PORT + 10;
    };
  }
  write(file: string) {
    if (this.flow.nodes.some((it) => it.kind === 'shader')) throw new Error('This one is made without shaders.');
    this.flow = edits.tidy(this.flow, undefined, this.height(this.flow));
    writeFileSync(`public/examples/${file}.yggf`, `${JSON.stringify(this.flow, null, 1)}\n`);
  }
}
export const rgb = (it: string) => [1, 3, 5].map((i) => parseInt(it.slice(i, i + 2), 16) / 255) as [number, number, number];

/** Each part of the music as a signal of its own, by what the song did in the last seconds, so that other music works too. */
export function listen(b: Build, music: number) {
  const RANGE = 'From lowest to highest', list = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
  const silent = b.part('Is it silent?', () => b.formula('Silence', { x: 'step(a, 0.01)' }, [b.add('overTime', { how: 'Highest', seconds: 3 }, [b.add('loudness', { gain: 3 }, [music])])]));
  const [kick, kicks] = b.part('Kick', () => {
    const thump = b.add('overTime', { how: RANGE, seconds: 12 }, [b.add('spectrum', { bands: 1, low: 110, high: 200, gain: 1.4, fall: 0.05 }, [music], 'Thump')]);
    const beat = b.add('beat', { jump: 1.05, gap: 0.2, floor: 0.75 }, [thump], 'Each kick');
    return [b.add('envelope', { rise: 0.02, fall: 0.3, curve: 1.6 }, [beat], 'Push'), beat];
  });
  const calm = b.part('Quiet part', () => b.add('smooth', { rise: 1.4, fall: 0.15 }, [b.formula('No drums', { x: '(1 - a) * (1 - b)' }, [b.add('envelope', { rise: 0.05, stay: 0.7, fall: 1.2, curve: 1 }, [kicks], 'Drums go on'), silent])], 'Calm'));
  const bass = b.part('Bass', () => b.add('smooth', { rise: 0.05, fall: 0.3 }, [b.add('overTime', { how: RANGE, seconds: 12 }, [b.add('spectrum', { bands: 1, low: 35, high: 110, gain: 1.4, fall: 0.15 }, [music], 'Low notes')])], 'How heavy'));
  const hats = b.part('Hi-hats', () => {
    const hiss = b.add('spectrum', { bands: 1, low: 7000, high: 15000, gain: 3, fall: 0.03 }, [music], 'Hiss');
    const range = b.formula('0 to 1', { x: 'a / max(b, 0.1)' }, [hiss, b.add('overTime', { how: 'Highest', seconds: 12 }, [hiss])]);
    return b.add('envelope', { rise: 0.01, fall: 0.35, curve: 1.6 }, [b.add('beat', { jump: 1.15, gap: 0.1, floor: 0.3 }, [range], 'Each hi-hat')], 'Shiver');
  });
  // How much of the sound each pitch has, now and lately. When those differ the most, the chord has changed.
  const harmony = b.part('Harmony', () => {
    const chord = b.add('smooth', { rise: 0.3, fall: 0.3 }, [b.add('spectrum', { bands: 24, low: 240, high: 640, gain: 2, fall: 0.3 }, [music], 'Pitches')], 'Chord');
    const share = b.formula('Share of each', Object.fromEntries(list(24).map((i) => [`n${i}`, `a${i} / max(b, 0.05)`])), [chord, b.add('channels', { how: 'Sum', first: 1, count: 24 }, [chord])]);
    const differs = b.formula('How different', { x: list(24).map((i) => `abs(a${i} - b${i})`).join(' + ') }, [share, b.add('smooth', { rise: 1.5, fall: 1.5 }, [share], 'Lately')]);
    const isNew = b.formula('Is it new?', { x: 'step(max(0.12, 0.7 * b), a)' }, [differs, b.add('overTime', { how: 'Highest', seconds: 4 }, [differs])]);
    const turns = b.add('logic', { test: 'A is more than B', b: 0.5 }, [isNew]);
    const count = b.add('count', { step: 1, until: 4 }, [b.add('someEvents', { gap: 3.2 }, [[turns, 1]], 'New chord')], 'Which of four');
    // Without music it goes on by itself.
    return b.formula('One of four', { x: 'a * (1 - b) + b * (floor(t / 6) - 4 * floor(t / 24))' }, [count, silent]);
  });
  const melody = b.part('Melody', () => {
    const tune = b.add('spectrum', { bands: 16, low: 480, high: 1400, gain: 3, fall: 0.06 }, [music], 'Tune'), top = b.add('channels', { how: 'Largest', first: 1, count: 16 }, [tune]);
    const loud = (i: number) => `pow(a${i} / max(b, 0.001), 5)`;
    const note = b.formula('Which note', { up: list(16).map((i) => `${((i - 0.5) / 16).toFixed(3)} * ${loud(i)}`).join(' + '), all: list(16).map(loud).join(' + ') }, [tune, top]);
    const way = b.add('smooth', { rise: 0.12, fall: 0.12 }, [b.formula('Note, 0 to 1', { x: '(a + 0.05) / (a2 + 0.1)' }, [note])], 'Which way it goes');
    const both = b.add('mix', { how: 'Side by side' }, [b.add('overTime', { how: 'Highest', seconds: 10 }, [way]), b.add('overTime', { how: 'Lowest', seconds: 10 }, [way])]);
    // Without music it wanders.
    return b.formula('As wide as it goes', { x: 'clamp((a - b2) / max(b - b2, 0.2), 0, 1)' }, [way, both]);
  });
  const tune = b.formula('Melody, or wandering', { x: 'mix(a, 0.5 + 0.4 * sin(t * 0.7), b)' }, [melody, silent]);
  return { kick, bass, harmony, melody: tune, hats, calm, silent };
}
/** The number that belongs to the harmony, out of four. */
export const oneOf = (it: number[]) => it.map((v, i) => `${v} * step(abs(a - ${i}), 0.5)`).join(' + ');

/** What a kind of node is, and short ways to write down its settings. */
export type Wire = 'signal' | 'event' | 'image' | 'shape' | 'points' | 'mesh' | 'table';
export type Port = { name: string; type: Wire | 'any'; optional?: boolean };

export type Setting =
  | {
      key: string;
      label: string;
      kind: 'number';
      value: number;
      min: number;
      max: number;
      step: number;
      help?: string;
      /** It can't be driven, or have keys. */ isFixed?: boolean;
    }
  | { key: string; label: string; kind: 'choice'; value: number; options: string[]; help?: string }
  | { key: string; label: string; kind: 'toggle'; value: number; help?: string }
  | { key: string; label: string; kind: 'color'; value: [number, number, number]; help?: string }
  | { key: string; label: string; kind: 'text' | 'code' | 'column'; value: string; help?: string }
  | { key: string; label: string; kind: 'file'; value: string; accept: string; help?: string };

export const GROUPS = [
  'Sources',
  'Signals',
  'Images',
  'Shapes',
  'Points and meshes',
  'Tables',
  'Repeat',
  'Code',
  'Output',
  'Notes',
] as const;
export type Group = (typeof GROUPS)[number];

export interface NodeKind {
  kind: string;
  label: string;
  group: Group;
  about: string;
  inputs: Port[];
  outputs: Port[];
  settings: Setting[];
  /** The order in which the inputs are shown, when it isn't the engine's. */
  shown?: number[];
}

/** The kinds of one group, each without its name. */
export type Kinds = Omit<NodeKind, 'group'>[];

export const num = (
  key: string,
  label: string,
  value: number,
  min: number,
  max: number,
  step = 0.01,
  help?: string,
): Setting => ({ key, label, kind: 'number', value, min, max, step, help });
export const whole = (key: string, label: string, value: number, min: number, max: number, help?: string): Setting =>
  num(key, label, value, min, max, 1, help);
export const choice = (key: string, label: string, options: string[], value = 0, help?: string): Setting => ({
  key,
  label,
  kind: 'choice',
  value,
  options,
  help,
});
export const toggle = (key: string, label: string, value: boolean, help?: string): Setting => ({
  key,
  label,
  kind: 'toggle',
  value: value ? 1 : 0,
  help,
});
export const color = (key: string, label: string, hex: string): Setting => ({
  key,
  label,
  kind: 'color',
  value: rgb(hex),
});
export const text = (key: string, label: string, value = '', help?: string): Setting => ({
  key,
  label,
  kind: 'text',
  value,
  help,
});
export const code = (key: string, label: string, value: string, help?: string): Setting => ({
  key,
  label,
  kind: 'code',
  value,
  help,
});
export const column = (key: string, label: string, value = '', help?: string): Setting => ({
  key,
  label,
  kind: 'column',
  value,
  help,
});
export const file = (accept: string, value = '', help?: string, label = 'File'): Setting => ({
  key: 'file',
  label,
  kind: 'file',
  value,
  accept,
  help,
});

export function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export const hex = (c: readonly number[]) =>
  '#' +
  c
    .slice(0, 3)
    .map((it) =>
      Math.round(Math.min(1, Math.max(0, it)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');

export const isWords = (it: Setting): it is Extract<Setting, { value: string }> => typeof it.value === 'string';
/** Where a setting's numbers start in the engine's list, or its words in the list of those. */
export function slotOf(kind: NodeKind, key: string): number {
  const wanted = kind.settings.find((it) => it.key === key);
  if (!wanted) return -1;
  let at = 0;
  for (const it of kind.settings) {
    if (it === wanted) return at;
    if (isWords(it) === isWords(wanted)) at += it.kind === 'color' ? 3 : 1;
  }
  return -1;
}

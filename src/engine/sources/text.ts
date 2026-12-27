/** What files, sites and messages say, as a blob, a table or numbers. */
import type { Asset } from '../../flow/types.ts';

export function blobOf({ type, data }: Asset): Blob {
  const text = atob(data);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return new Blob([bytes], { type });
}

const csv = (rows: unknown[][]) =>
  rows
    .map((row) =>
      row
        .map((it) => {
          const cell = it == null ? '' : typeof it === 'object' ? JSON.stringify(it) : String(it);
          return /[",\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
        })
        .join(','),
    )
    .join('\n');

/** JSON as CSV: a list of objects or of lists, or the first list found inside an object. */
export function tableText(text: string): string {
  if (!/^\s*[[{]/.test(text)) return text;
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    return text;
  }
  const find = (it: any, depth = 0): any[] | null => {
    if (Array.isArray(it)) return it;
    if (it && typeof it === 'object' && depth < 5)
      for (const inner of Object.values(it)) {
        const found = find(inner, depth + 1);
        if (found) return found;
      }
    return null;
  };
  const list = find(json) ?? [json];
  if (list.every(Array.isArray)) return csv(list);
  if (list.every((it) => it && typeof it === 'object')) {
    const names = [...new Set(list.flatMap((it) => Object.keys(it)))];
    return csv([names, ...list.map((it) => names.map((name) => it[name]))]);
  }
  return csv([['value'], ...list.map((it) => [it])]);
}

/** The numbers in a message: JSON of any shape, or words with spaces or commas between them. */
export function numbersIn(text: string): number[] {
  const all: number[] = [];
  const find = (it: unknown) => {
    if (typeof it === 'number' || typeof it === 'boolean') all.push(Number(it));
    else if (it && typeof it === 'object') Object.values(it).forEach(find);
  };
  try {
    find(JSON.parse(text));
  } catch {
    text.split(/[\s,;]+/).forEach((it) => {
      if (it && Number.isFinite(Number(it))) all.push(Number(it));
    });
  }
  return all.slice(0, 256);
}

import * as edits from '../flow/edits.ts';
import type { Store } from '../flow/store.ts';
import { emptyFlow, readFlow, type Asset, type Flow, type FlowNode } from '../flow/types.ts';

async function asset(file: File): Promise<Asset> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { type: file.type, data: btoa(text) };
}

/** Puts a file into the project, for a node. Another file with the same name gets a number. */
export async function addFile(store: Store, node: number, file: File) {
  const it = await asset(file);
  store.edit((flow) => {
    let name = file.name;
    for (let n = 2; flow.files[name] && flow.files[name].data !== it.data; n++)
      name = file.name.replace(/(\.[^.]*)?$/, ` ${n}$1`);
    return edits.set({ ...flow, files: { ...flow.files, [name]: it } }, node, 'file', name);
  });
}

const KINDS: [RegExp, string][] = [
  [/\.(yggab|yggabz)$/i, 'animation'],
  [/\.(glb|gltf|obj)$/i, 'model'],
  [/\.(csv|tsv|json)$/i, 'table'],
  [/\.(mp4|webm|mov|m4v)$/i, 'video'],
  [/\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i, 'audio'],
  [/\.(png|jpe?g|gif|webp|avif|svg)$/i, 'picture'],
];
/** Makes the right node for each file that is dropped on the graph. */
export async function dropFiles(store: Store, files: File[], [x, y]: [number, number]): Promise<string[]> {
  const refused: string[] = [];
  let row = 0;
  for (const file of files) {
    const kind = KINDS.find(([test]) => test.test(file.name))?.[1];
    if (!kind) {
      refused.push(file.name);
      continue;
    }
    let id = 0;
    store.edit((flow) => {
      const [next, made] = edits.add(flow, kind, x, y + 240 * row++, store.within);
      id = made;
      return kind === 'table' ? edits.set(next, made, 'from', 1) : next;
    }, 'drop');
    await addFile(store, id, file);
    store.select([id]);
  }
  return refused;
}

// ── Opening and saving ──

interface Handle {
  createWritable(): Promise<{ write(it: Blob): Promise<void>; close(): Promise<void> }>;
  name: string;
}
let handle: Handle | null = null;

export const forgetHandle = () => {
  handle = null;
};
const text = (flow: Flow) =>
  new Blob([JSON.stringify(edits.withoutUnusedFiles(flow), null, 1)], { type: 'application/json' });
const fileName = (flow: Flow, end: string) =>
  `${flow.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'project'}.${end}`;

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
export const downloadPicture = (flow: Flow, blob: Blob) => download(blob, fileName(flow, 'png'));
export const downloadVideo = (flow: Flow, blob: Blob) => download(blob, fileName(flow, 'mp4'));

/** Saves to the file that it was saved to before, or asks where. False if the person changed their mind. */
export async function save(store: Store, isNew = false): Promise<boolean> {
  const { flow } = store;
  const pick = (window as unknown as { showSaveFilePicker?(o: object): Promise<Handle> }).showSaveFilePicker;
  if (!pick) download(text(flow), fileName(flow, 'yggf'));
  else {
    try {
      if (!handle || isNew)
        handle = await pick({
          suggestedName: fileName(flow, 'yggf'),
          types: [{ description: 'ygg-flow project', accept: { 'application/json': ['.yggf'] } }],
        });
      const to = await handle.createWritable();
      await to.write(text(flow));
      await to.close();
    } catch (error) {
      if ((error as Error).name === 'AbortError') return false;
      throw error;
    }
  }
  if (store.flow === flow) store.markSaved();
  return true;
}

// What was open is there again next time. It can be larger than localStorage takes.
const db = () =>
  new Promise<IDBDatabase>((done, fail) => {
    const it = indexedDB.open('ygg-flow', 1);
    it.onupgradeneeded = () => it.result.createObjectStore('kept');
    it.onsuccess = () => done(it.result);
    it.onerror = () => fail(it.error);
  });
async function ask<T>(mode: IDBTransactionMode, job: (it: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const open = await db();
  try {
    return await new Promise<T>((done, fail) => {
      const it = job(open.transaction('kept', mode).objectStore('kept'));
      it.onsuccess = () => done(it.result);
      it.onerror = () => fail(it.error);
    });
  } finally {
    open.close();
  }
}
export const keepOpen = ({ flow, isSaved }: Store) =>
  ask('readwrite', (it) => it.put({ text: JSON.stringify(flow), isSaved }, 'open')).catch(() => {});
export async function lastOpen(): Promise<{ flow: Flow; isSaved: boolean } | null> {
  try {
    const it = await ask<{ text: string; isSaved: boolean } | undefined>('readonly', (s) => s.get('open'));
    return it ? { flow: readFlow(it.text), isSaved: it.isSaved } : null;
  } catch {
    return null;
  }
}

/** A group that was kept in the library, with all that is inside. */
export interface Saved {
  name: string;
  nodes: FlowNode[];
  files: Flow['files'];
}
export const savedGroups = async (): Promise<Saved[]> =>
  (await ask<Saved[] | undefined>('readonly', (it) => it.get('library')).catch(() => undefined)) ?? [];
export async function saveGroup(flow: Flow, id: number): Promise<Saved[]> {
  const inside = edits.withInside(flow, [id]);
  const nodes = flow.nodes.filter((it) => inside.has(it.id));
  const files = Object.fromEntries(
    Object.entries(flow.files).filter(([name]) => nodes.some((it) => it.settings.file === name)),
  );
  const name = nodes.find((it) => it.id === id)?.name ?? 'Group';
  const all = [...(await savedGroups()).filter((it) => it.name !== name), { name, nodes, files }].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  await ask('readwrite', (it) => it.put(all, 'library'));
  return all;
}
export async function removeGroup(name: string): Promise<Saved[]> {
  const all = (await savedGroups()).filter((it) => it.name !== name);
  await ask('readwrite', (it) => it.put(all, 'library'));
  return all;
}

/** How loud it was, and whether it was muted. It belongs to this browser, not to a project. */
export function lastVolume(): [volume: number, isMuted: boolean] {
  try {
    const [volume, isMuted] = JSON.parse(localStorage.getItem('ygg-flow.volume') ?? '[1, false]');
    return [Math.max(0, Math.min(1, Number(volume))) || 1, !!isMuted];
  } catch {
    return [1, false];
  }
}
export function keepVolume(volume: number, isMuted: boolean) {
  try {
    localStorage.setItem('ygg-flow.volume', JSON.stringify([volume, isMuted]));
  } catch {
    /* It is only not kept. */
  }
}

export interface Example {
  file: string;
  name: string;
  about: string;
  picture?: string;
}
export const examples = async (): Promise<Example[]> => (await fetch('./examples/list.json')).json();
/** What the Examples dialog shows, in this order. An example that isn't here still opens with `?example=`. */
export const SECTIONS: { name: string; examples: string[] }[] = [
  {
    name: 'Showcase',
    examples: ['opal', 'veil', 'tremor', 'loom', 'whorl', 'moss', 'paper', 'slipstream', 'poster', 'undertow', 'ember'],
  },
  { name: 'Camera', examples: ['hands', 'echoes', 'camera'] },
  { name: 'Ygg Animation', examples: ['living-room', 'animation'] },
  { name: 'From ygg-drop', examples: ['black-hole', 'kaleido', 'tube'] },
  {
    name: 'Other',
    examples: [
      'meadow',
      'seedhead',
      'sand-garden',
      'ink',
      'ribbons',
      'swarm',
      'kaleidoscope',
      'coral',
      'stained-glass',
      'set-list',
      'tab-music',
      'earthquakes',
    ],
  },
];
export async function openExample(file: string): Promise<Flow> {
  const answer = await fetch(`./examples/${file}`);
  if (!answer.ok) throw new Error('The example couldn’t be loaded.');
  return readFlow(await answer.text());
}
export { emptyFlow };

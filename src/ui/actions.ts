/** All that the menus and the keys can do, each said once. */
import type { HotkeyMap, MenubarMenu } from '@mozabes/ygg-ui';
import { useStore, type Store } from '../flow/store.ts';
import type { Editing } from './editing.ts';
import { useSession } from './session.ts';
import type { Panel, Panels } from './usePanels.ts';

export interface Action {
  label: string;
  /** As `useHotkeys` takes it. The menus show the first one. */
  keys?: string[];
  run(): void;
  isOff?: boolean;
  isOn?: boolean;
  /** About the graph, which gets the focus back from the menu, so that Space and Tab are about it again. */
  isGraph?: boolean;
}

const NAMES: Record<string, string> = { mod: 'Ctrl', escape: 'Esc' };
export const shortcutOf = ({ keys }: Action) =>
  keys?.[0]
    .split('+')
    .map((it) => NAMES[it] ?? it[0].toUpperCase() + it.slice(1))
    .join('+');
export const focusGraph = () =>
  setTimeout(() => document.querySelector<HTMLElement>('[aria-label=Graph]')?.focus(), 50);

export const itemOf = (it: Action): MenubarMenu['items'][number] => ({
  label: it.label,
  shortcut: shortcutOf(it),
  disabled: it.isOff,
  checked: it.isOn,
  onClick: () => {
    it.run();
    if (it.isGraph) focusGraph();
  },
});

/** A key that a Keyboard node reads is for that node. */
const isRead = (store: Store, key: string) =>
  store.flow.nodes.some(
    (it) => it.kind === 'keyboard' && String(it.settings.keys).toLowerCase().split(' ').includes(key),
  );
export function hotkeysOf(store: Store, actions: Record<string, Action>): HotkeyMap {
  const all = Object.values(actions).flatMap(({ keys = [], run }) =>
    keys.map((key) => {
      const letter = key.replace('shift+', '');
      return [key, () => (/^[a-z]$/.test(letter) && isRead(store, letter) ? undefined : run())] as const;
    }),
  );
  return Object.fromEntries(all);
}

interface Parts {
  editing: Editing;
  panels: Panels;
  toggle(which: Panel): void;
  /** What needs more of the window than the store: files, dialogs and other windows. */
  does: Record<
    'new' | 'open' | 'save' | 'saveAs' | 'savePicture' | 'keep' | 'add' | 'help' | 'fit' | 'show' | 'window',
    () => void
  >;
}
export type Actions = ReturnType<typeof useActions>;
export function useActions({ editing, panels, toggle, does }: Parts) {
  const session = useSession();
  const { store } = session;
  const hasSelected = useStore(store, (it) => it.selected.size > 0);
  const canUndo = useStore(store, (it) => it.canUndo);
  const canRedo = useStore(store, (it) => it.canRedo);
  const step = (frames: number) => {
    session.play(false);
    session.seek(session.time + frames / 60);
  };
  const panel = (which: Panel, label: string, key: string): Action => ({
    label,
    keys: [key],
    isOn: panels[which],
    run: () => toggle(which),
  });
  /** Something about the nodes that are selected. */
  const chosen = (label: string, keys: string[], run: () => void): Action => ({
    label,
    keys,
    run,
    isOff: !hasSelected,
    isGraph: true,
  });
  return {
    new: { label: 'New', run: does.new },
    open: { label: 'Open a file', run: does.open },
    save: { label: 'Save', keys: ['mod+s'], run: does.save },
    saveAs: { label: 'Save as', keys: ['mod+shift+s'], run: does.saveAs },
    savePicture: { label: 'Save a picture', keys: ['p'], run: does.savePicture },

    undo: { label: 'Undo', keys: ['mod+z'], isOff: !canUndo, isGraph: true, run: store.undo },
    redo: { label: 'Redo', keys: ['mod+shift+z', 'mod+y'], isOff: !canRedo, isGraph: true, run: store.redo },
    cut: chosen('Cut', ['mod+x'], editing.cut),
    copy: chosen('Copy', ['mod+c'], editing.copy),
    paste: { label: 'Paste', keys: ['mod+v'], isGraph: true, run: editing.pasteCopied },
    duplicate: chosen('Duplicate', ['mod+d'], editing.duplicate),
    remove: chosen('Delete', ['delete', 'backspace'], editing.remove),
    selectAll: { label: 'Select all', keys: ['mod+a'], isGraph: true, run: editing.selectAll },
    group: chosen('Group', ['mod+g'], editing.group),
    ungroup: chosen('Ungroup', ['mod+shift+g'], editing.ungroup),
    repeat: chosen('Repeat', ['r'], editing.repeat),
    skip: chosen('Skip', ['x'], editing.skip),
    preview: chosen('Hide preview', ['v'], editing.hidePreviews),
    keep: { label: 'Keep in the library', run: does.keep },
    add: { label: 'Add a node', keys: ['mod+k'], run: does.add },

    library: panel('library', 'Library', '['),
    timeline: panel('timeline', 'Timeline', 't'),
    settings: panel('settings', 'Output and settings', ']'),
    previews: panel('previews', 'Previews', 'shift+v'),
    backdrop: panel('backdrop', 'Backdrop', 'b'),
    fit: { label: 'Fit the graph', keys: ['h'], isGraph: true, run: does.fit },
    window: { label: 'Output in its own window', keys: ['w'], run: does.window },
    show: { label: 'Show', keys: ['f'], run: does.show },

    play: { label: 'Play or pause', keys: ['space'], run: () => session.play() },
    start: { label: 'Back to the start', keys: ['home'], run: () => session.seek(0) },
    back: { label: 'One frame back', keys: [','], run: () => step(-1) },
    on: { label: 'One frame on', keys: ['.'], run: () => step(1) },
    help: { label: 'Keys', keys: ['?'], run: does.help },
  } satisfies Record<string, Action>;
}

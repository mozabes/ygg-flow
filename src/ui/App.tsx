import {
  AlertDialog,
  Breadcrumb,
  BreadcrumbItem,
  Button,
  CloseIcon,
  CommandPalette,
  ContextMenu,
  DescriptionList,
  Dialog,
  Drawer,
  Dropdown,
  EditableText,
  EyeIcon,
  EyeOffIcon,
  FileButton,
  Grid,
  Heading,
  MediaTile,
  Menu,
  Menubar,
  MenuIcon,
  MenuItem,
  MenuLabel,
  PanelBottomIcon,
  PanelLeftIcon,
  PanelRightIcon,
  PlusIcon,
  Progress,
  Sheet,
  Splitter,
  Stack,
  Text,
  Tooltip,
  useHotkeys,
  useMediaQuery,
  useToast,
  type Command,
  type MenubarMenu,
} from '@mozabes/ygg-ui';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CATALOG } from '../../nodes/catalog.ts';
import { record } from '../engine/record.ts';
import * as edits from '../flow/edits.ts';
import { useStore } from '../flow/store.ts';
import {
  REPEAT,
  canConnect,
  emptyFlow,
  isFold,
  nameOf,
  newNode,
  readFlow,
  type Flow,
  type FlowNode,
  type From,
} from '../flow/types.ts';
import { CONTROLS } from './Controls.tsx';
import * as files from './files.ts';
import { Graph, NodeMenu, wireAt, type GraphActions } from './Graph.tsx';
import { Inspector, drivable } from './Inspector.tsx';
import { Library, Swatch, colorOf } from './Library.tsx';
import { OutputWindow } from './OutputWindow.tsx';
import { Output } from './Output.tsx';
import { useSession } from './session.ts';
import { Timeline } from './Timeline.tsx';
import { heightOf } from './wires.ts';
import styles from './App.module.css';

/** Which parts of the window are open, and whether nodes show what they make. It is kept for the next visit. */
const PANELS = { library: true, settings: true, timeline: true, backdrop: true, previews: true };
type Panel = keyof typeof PANELS;
/** On a phone, the library and the settings go over the graph, so they start closed on each visit. */
const PHONE_PANELS: typeof PANELS = {
  library: false,
  settings: false,
  timeline: false,
  backdrop: true,
  previews: false,
};
/** A small window, or a phone on its side. Timeline.module.css asks the same. */
const PHONE = '(max-width: 47.99rem), (max-height: 30rem) and (pointer: coarse)';
function usePanels(isPhone: boolean): [typeof PANELS, (which: Panel, to?: boolean) => void] {
  const read = (key: string, first: typeof PANELS): typeof PANELS => {
    try {
      return { ...first, ...(JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<typeof PANELS>) };
    } catch {
      return first;
    }
  };
  const [wide, setWide] = useState(() => read('ygg-flow.panels', PANELS));
  const [phone, setPhone] = useState(() => ({
    ...read('ygg-flow.panels.phone', PHONE_PANELS),
    library: false,
    settings: false,
  }));
  useEffect(() => localStorage.setItem('ygg-flow.panels', JSON.stringify(wide)), [wide]);
  useEffect(() => localStorage.setItem('ygg-flow.panels.phone', JSON.stringify(phone)), [phone]);
  const set = isPhone ? setPhone : setWide;
  return [
    isPhone ? phone : wide,
    useCallback((which, to) => set((old) => ({ ...old, [which]: to ?? !old[which] })), [set]),
  ];
}

/** How wide the output and settings are at first and at least, in pixels. At most, they take half of the window. */
const SIDE = { first: 368, least: 280 };

const THEMES = ['dark', 'light', 'auto'];
/** `auto` has no class, and follows the system. */
function useTheme(): [string, (to: string) => void] {
  const [theme, setTheme] = useState(() => {
    try {
      return THEMES.find((it) => it === localStorage.getItem('ygg-flow.theme')) ?? 'dark';
    } catch {
      return 'dark';
    }
  });
  useLayoutEffect(() => {
    const { classList } = document.documentElement;
    classList.remove('ygg-theme-dark', 'ygg-theme-light');
    if (theme !== 'auto') classList.add(`ygg-theme-${theme}`);
    try {
      localStorage.setItem('ygg-flow.theme', theme);
    } catch {
      /* It is only not kept. */
    }
  }, [theme]);
  return [theme, setTheme];
}
const focusGraph = () => setTimeout(() => document.querySelector<HTMLElement>('[aria-label=Graph]')?.focus(), 50);

type Asking = { place: [number, number]; from?: From } | null;
type Driving = { node: number; from: From } | null;

const isPreset = (it: File) => /\.milk$/i.test(it.name);

export function App({ examples }: { examples: files.Example[] }) {
  const session = useSession();
  const { store, engine } = session;
  const { toast } = useToast();
  const name = useStore(store, (it) => it.flow.name);
  const within = useStore(store, (it) => it.within);
  const isSaved = useStore(store, (it) => it.isSaved);
  const canUndo = useStore(store, (it) => it.canUndo);
  const canRedo = useStore(store, (it) => it.canRedo);
  const selectedCount = useStore(store, (it) => it.selected.size);
  const [adding, setAdding] = useState<Asking>(null);
  const [driving, setDriving] = useState<Driving>(null);
  const [isShow, setIsShow] = useState(false);
  const [other, setOther] = useState<Window | null>(null);
  const forgetOther = useCallback(() => setOther(null), []);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [saved, setSaved] = useState<files.Saved[]>([]);
  const [recording, setRecording] = useState<{ share: number; stop: AbortController } | null>(null);
  const [isHelp, setIsHelp] = useState(false);
  const [isChoosing, setIsChoosing] = useState(false);
  const isPhone = useMediaQuery(PHONE);
  const [panels, togglePanel] = usePanels(isPhone);
  const [isMenu, setIsMenu] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const [theme, setTheme] = useTheme();
  // The timeline is as high as what is in it, up to a third of the window, and dragging its edge only makes it lower.
  // Opening it starts over.
  const main = useRef<HTMLDivElement>(null);
  const [mainWidth, setMainWidth] = useState(innerWidth);
  const [sideWidth, setSideWidth] = useState(SIDE.first);
  const [mainHeight, setMainHeight] = useState(900);
  const [timelineHeight, setTimelineHeight] = useState(200);
  const [dragged, setDragged] = useState<number | null>(null);
  useLayoutEffect(() => {
    const watch = new ResizeObserver(([it]) => {
      setMainWidth(it.contentRect.width);
      setMainHeight(it.contentRect.height);
    });
    watch.observe(main.current!);
    return () => watch.disconnect();
  }, []);
  const fitting = 100 - (Math.min(timelineHeight, innerHeight / 3) / Math.max(1, mainHeight)) * 100;
  // The splitter counts in shares of the window, and the settings keep their width when the window changes.
  const besideSide = (pixels: number) => Math.max(50, 100 - (pixels / Math.max(1, mainWidth)) * 100);
  const toggle = useCallback(
    (which: Panel) => {
      if (which === 'timeline') setDragged(null);
      togglePanel(which);
    },
    [togglePanel],
  );
  const toggleTimeline = useCallback(() => toggle('timeline'), [toggle]);
  const picker = useRef<HTMLDivElement>(null);
  const show = useRef<HTMLDivElement>(null);
  const graph = useRef<HTMLDivElement>(null);
  const actions = useMemo<GraphActions>(
    () => ({
      onAdd: (place, from) => setAdding({ place, from }),
      onDrive: (node, from) => setDriving({ node, from }),
    }),
    [],
  );
  actions.onTap = isPhone ? (node) => togglePanel('settings', node !== undefined) : undefined;
  // The sheet is about what was tapped, and closes when another level of the graph opens.
  const only = useStore(store, (it) => (it.selected.size === 1 ? [...it.selected][0] : undefined));
  useEffect(() => {
    if (isPhone) togglePanel('settings', false);
  }, [isPhone, within, togglePanel]);
  useEffect(() => {
    if (isPhone && panels.settings && only !== undefined)
      actions.reveal!(only, innerHeight - sheet.current!.offsetHeight);
  }, [isPhone, panels.settings, only, actions]);
  const complain = useCallback(
    (title: string, error: unknown) => toast({ title, message: (error as Error).message, variant: 'danger' }),
    [toast],
  );

  useEffect(() => {
    void files.savedGroups().then(setSaved);
  }, []);
  // What is open is kept, a moment after each change.
  useEffect(() => {
    let timer = 0;
    let last = store.flow;
    let wasSaved = store.isSaved;
    const stop = store.subscribe(() => {
      if (store.flow === last && store.isSaved === wasSaved) return;
      [last, wasSaved] = [store.flow, store.isSaved];
      clearTimeout(timer);
      timer = window.setTimeout(() => void files.keepOpen(store), 600);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [store]);
  // The keys that the Keyboard node reads.
  useEffect(() => {
    const { inputs } = engine.sources;
    const down = (e: KeyboardEvent) => {
      if (
        (e.target as Element).closest?.('input, textarea, select, [contenteditable]') ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return;
      const key = e.key.toLowerCase();
      if (!e.repeat) inputs.pressed.push(key);
      inputs.keys.add(key);
    };
    const up = (e: KeyboardEvent) => inputs.keys.delete(e.key.toLowerCase());
    const clear = () => inputs.keys.clear();
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    addEventListener('blur', clear);
    return () => {
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      removeEventListener('blur', clear);
    };
  }, [engine]);

  const open = (flow: Flow) => {
    files.forgetHandle();
    store.open(flow);
    session.seek(0);
    void files.keepOpen(store);
    focusGraph();
  };
  /** Asks first if there is something that was never saved. */
  const leave = (then: () => void) => (store.isSaved ? then() : setPending(() => then));
  const openFile = async (file: File) => {
    if (isPreset(file)) return openPresets([file]);
    try {
      open(readFlow(await file.text()));
    } catch (error) {
      complain('That file couldn’t be opened', error);
    }
  };
  /** Presets of MilkDrop. Several of them are one project that goes from one to the next. */
  const openPresets = async (list: File[]) => {
    try {
      const { readMilk, readMilks } = await import('../flow/milk.ts');
      const all = await Promise.all(
        list.map(async (it) => ({ name: it.name.replace(/\.milk$/i, ''), text: await it.text() })),
      );
      const { flow, missing } = all.length === 1 ? readMilk(all[0].name, all[0].text) : readMilks(all);
      open(flow);
      if (missing.length)
        toast({ title: 'Opened, but not all of it works here', message: missing.join('. '), variant: 'warning' });
    } catch (error) {
      complain('That preset couldn’t be opened', error);
    }
  };
  const save = async (isNew = false) => {
    try {
      if (await files.save(store, isNew)) toast({ title: 'Saved', variant: 'success' });
    } catch (error) {
      complain('It couldn’t be saved', error);
    }
  };

  const addAt = (kind: string, [x, y]: [number, number], from?: From, into?: [number, number] | null) => {
    store.edit((flow) => {
      const [next, id] =
        kind === REPEAT
          ? edits.addRepeat(flow, x, y, store.within)
          : edits.add(flow, kind, Math.round(x), Math.round(y), store.within);
      queueMicrotask(() => store.select([id]));
      if (into) return edits.putIn(next, id, ...into);
      if (!from) return next;
      const input = CATALOG.find((it) => it.kind === kind)!.inputs.findIndex((_, i) =>
        canConnect(edits.byId(next), from, id, i),
      );
      return input < 0 ? next : edits.connect(next, from, id, input);
    });
  };
  /** Beside what is there, so that a new node covers nothing. */
  const freePlace = (): [number, number] => {
    let [x, y] = actions.middle!();
    const level = store.flow.nodes.filter((it) => it.within === store.within);
    while (level.some((it) => Math.abs(it.x - x) < 40 && Math.abs(it.y - y) < 40)) {
      x += 44;
      y += 44;
    }
    return [x, y];
  };
  const addSaved = (it: files.Saved, at = freePlace()) =>
    store.edit((flow) => {
      const top = it.nodes.find((n) => n.within === undefined || !it.nodes.some((o) => o.id === n.within))!;
      const [next, ids] = edits.paste(
        { ...flow, files: { ...it.files, ...flow.files } },
        it.nodes,
        at[0] - top.x,
        at[1] - top.y,
        store.within,
        false,
      );
      queueMicrotask(() => store.select(ids));
      return next;
    });

  // ── What can be done with the selection ──
  const chosen = () => {
    const inside = edits.withInside(store.flow, store.selected);
    return store.flow.nodes.filter((it) => inside.has(it.id));
  };
  const copied = useRef<{ nodes: FlowNode[]; files: Flow['files']; times: number } | null>(null);
  const pasteNodes = (nodes: FlowNode[], by: number, keepsOutside: boolean, more: Flow['files'] = {}) => {
    if (!nodes.length) return;
    let made = new Set<number>();
    store.edit((flow) => {
      const [next, ids] = edits.paste(
        { ...flow, files: { ...more, ...flow.files } },
        nodes,
        by,
        by,
        store.within,
        keepsOutside,
      );
      made = ids;
      return next;
    });
    store.select(made);
  };
  const run = {
    copy: () => {
      if (store.selected.size) copied.current = { nodes: chosen(), files: store.flow.files, times: 0 };
    },
    duplicate: () => pasteNodes(chosen(), 44, true),
    group: () => {
      if (!store.selected.size) return;
      let id = 0;
      store.edit((flow) => {
        const [next, made] = edits.group(flow, new Set(store.selected), 'Group');
        id = made;
        return next;
      });
      store.select([id]);
    },
    /** A group becomes a Repeat or a group again, and other nodes are folded into a Repeat. */
    repeat: () => {
      const all = [...store.selected];
      const first = all.length === 1 ? store.node(all[0]) : undefined;
      if (!all.length) return;
      if (first && isFold(first)) return store.edit((flow) => edits.setRepeats(flow, first.id, first.kind !== REPEAT));
      let id = 0;
      store.edit((flow) => {
        const [next, made] = edits.group(flow, new Set(all), 'Group');
        id = made;
        return edits.setRepeats(next, made, true);
      });
      store.select([id]);
    },
    ungroup: () => {
      for (const id of store.selected) store.edit((flow) => edits.ungroup(flow, id));
    },
    skip: () => {
      const all = [...store.selected].filter((id) => !isFold(store.node(id)!));
      const isSkipped = !all.every((id) => store.node(id)?.isSkipped);
      if (all.length)
        store.edit((flow) => all.reduce((it, id) => edits.change(it, id, { isSkipped: isSkipped || undefined }), flow));
    },
    preview: () => {
      const all = [...store.selected].filter((id) => !CONTROLS.has(store.node(id)!.kind));
      const hides = !all.every((id) => store.node(id)?.hidesPreview);
      if (all.length)
        store.edit((flow) => all.reduce((it, id) => edits.change(it, id, { hidesPreview: hides || undefined }), flow));
    },
    remove: () => store.edit((flow) => edits.removeAndJoin(flow, new Set(store.selected))),
    keep: () => {
      const [id] = store.selected;
      void files.saveGroup(store.flow, id).then(
        (all) => {
          setSaved(all);
          toast({ title: 'Kept in the library', variant: 'success' });
        },
        (error) => complain('It couldn’t be kept', error),
      );
    },
  };
  const selectAll = () => store.select(store.flow.nodes.filter((it) => it.within === store.within).map((it) => it.id));
  const paste = () => {
    if (copied.current) pasteNodes(copied.current.nodes, 44 * ++copied.current.times, false, copied.current.files);
  };
  const tidy = () => {
    const known = edits.byId(store.flow);
    store.edit((flow) => edits.tidy(flow, store.within, (it) => heightOf(known, it)));
    actions.fit!();
  };
  const savePicture = async () => {
    const screen = store.flow.nodes.find((it) => it.kind === 'screen');
    if (!screen) return complain('There is no picture', new Error('Add a Screen node first.'));
    const canvas = new OffscreenCanvas(store.flow.width, store.flow.height);
    engine.gpu.show(engine.imageInto(screen.id), engine.gpu.openCanvas(canvas));
    engine.gpu.submit();
    files.downloadPicture(store.flow, await canvas.convertToBlob());
    toast({ title: 'The picture is in your downloads', variant: 'success' });
  };
  const step = (frames: number) => {
    session.play(false);
    session.seek(session.time + frames / 60);
  };
  /** A key that a Keyboard node reads is for that node. */
  const free = (key: string, run: () => void) => () => {
    if (
      !store.flow.nodes.some(
        (it) => it.kind === 'keyboard' && String(it.settings.keys).toLowerCase().split(' ').includes(key),
      )
    )
      run();
  };
  const openWindow = () => {
    if (other && !other.closed) return other.focus();
    const it = window.open('', 'ygg-flow-output', 'popup,width=1280,height=720');
    if (it) setOther(it);
    else
      toast({ title: 'The browser blocked the window', message: 'Allow pop-ups for this page.', variant: 'warning' });
  };
  const openShow = () => {
    setIsShow(true);
    void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const closeShow = () => {
    setIsShow(false);
    if (document.fullscreenElement) void document.exitFullscreen();
  };
  useEffect(() => {
    const change = () => {
      if (!document.fullscreenElement) setIsShow(false);
    };
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);
  useEffect(() => {
    session.isShow = isShow;
    if (isShow) show.current?.focus();
  }, [session, isShow]);

  /** Something is open over the graph, and the keys are for that. */
  const isAsking = !!(recording || adding || driving || pending || isHelp || isChoosing);
  useHotkeys(
    {
      'mod+z': store.undo,
      'mod+shift+z': store.redo,
      'mod+y': store.redo,
      'mod+s': () => void save(),
      'mod+shift+s': () => void save(true),
      'mod+c': run.copy,
      'mod+x': () => {
        run.copy();
        run.remove();
      },
      'mod+v': paste,
      'mod+d': run.duplicate,
      'mod+g': run.group,
      'mod+shift+g': run.ungroup,
      'mod+a': selectAll,
      delete: run.remove,
      backspace: run.remove,
      space: () => session.play(),
      home: () => session.seek(0),
      'mod+k': () => setAdding({ place: actions.middle!() }),
      f: free('f', openShow),
      h: free('h', () => actions.fit!()),
      x: free('x', run.skip),
      v: free('v', run.preview),
      'shift+v': free('v', () => toggle('previews')),
      r: free('r', run.repeat),
      w: free('w', openWindow),
      p: free('p', () => void savePicture()),
      '[': () => toggle('library'),
      ']': () => toggle('settings'),
      t: free('t', () => toggle('timeline')),
      b: free('b', () => toggle('backdrop')),
      ',': () => step(-1),
      '.': () => step(1),
      '?': () => setIsHelp(true),
      escape: () => {
        if (isShow) closeShow();
        else if (store.selected.size) store.select([]);
        else if (store.within !== undefined) store.enter(store.node(store.within)?.within);
      },
    },
    { enabled: !isAsking },
  );

  // Tab moves between controls as always, and adds a node when the graph or nothing has the focus.
  useEffect(() => {
    if (isAsking || isShow) return;
    const tab = (e: KeyboardEvent) => {
      if (
        e.key !== 'Tab' ||
        e.shiftKey ||
        !(document.activeElement === document.body || document.activeElement?.matches('[aria-label=Graph]'))
      )
        return;
      e.preventDefault();
      setAdding({ place: actions.middle!() });
    };
    addEventListener('keydown', tab);
    return () => removeEventListener('keydown', tab);
  }, [isAsking, isShow, actions]);

  const startRecording = async (node: number) => {
    const it = store.node(node)!;
    const stop = new AbortController();
    setRecording({ share: 0, stop });
    session.isPaused = true;
    try {
      const blob = await record(
        engine,
        store.flow,
        it,
        (share) => setRecording((old) => old && { ...old, share }),
        stop.signal,
      );
      files.downloadVideo(store.flow, blob);
      toast({ title: 'The video is ready', message: 'It is in your downloads.', variant: 'success' });
    } catch (error) {
      if ((error as Error).name !== 'AbortError') complain('It couldn’t be recorded', error);
    } finally {
      session.isPaused = false;
      setRecording(null);
    }
  };

  const drop = async (e: React.DragEvent) => {
    e.preventDefault();
    const place = actions.place!(e.clientX, e.clientY);
    const kind = e.dataTransfer.getData('text/x-flow-node');
    const own = saved.find((it) => it.name === e.dataTransfer.getData('text/x-flow-saved'));
    if (kind) {
      const into = wireAt(e.clientX, e.clientY);
      return addAt(kind, [place[0] - 60, place[1] - 18], undefined, into);
    }
    if (own) return addSaved(own, place);
    const list = [...e.dataTransfer.files];
    const project = list.find((it) => it.name.endsWith('.yggf'));
    if (project) return leave(() => void openFile(project));
    const presets = list.filter(isPreset);
    if (presets.length) return leave(() => void openPresets(presets));
    const refused = await files.dropFiles(store, list, place);
    if (refused.length)
      toast({ title: 'Not a file that it can read', message: refused.join(', '), variant: 'warning' });
  };

  const commands = useMemo<Command[]>(() => {
    if (!adding) return [];
    const flow = store.flow;
    const { from, place } = adding;
    const fits = CATALOG.filter(
      (kind) =>
        !from ||
        kind.inputs.some((_, i) => {
          const trial = newNode(kind.kind, -1, 0, 0);
          return canConnect(new Map([...edits.byId(flow), [-1, trial]]), from, -1, i);
        }),
    );
    return fits.map((it) => ({
      id: it.kind,
      label: it.label,
      description: it.about,
      group: it.group,
      icon: <Swatch color={colorOf(it)} />,
      onSelect: () =>
        addAt(it.kind, from ? [place[0], place[1] - edits.HEADER - edits.PREVIEW - edits.PORT / 2] : place, from),
    }));
  }, [adding]);
  const drives = useMemo<Command[]>(() => {
    const node = driving && store.node(driving.node);
    if (!driving || !node) return [];
    const nodes = edits.byId(store.flow);
    const inputs = CATALOG.find((it) => it.kind === node.kind)!.inputs.flatMap((port, i) =>
      canConnect(nodes, driving.from, node.id, i)
        ? [
            {
              id: `in${i}`,
              label: port.name,
              group: 'Inputs',
              onSelect: () => store.edit((it) => edits.connect(it, driving.from, node.id, i)),
            },
          ]
        : [],
    );
    return [
      ...inputs,
      ...drivable(node).map((s) => ({
        id: s.key,
        label: s.label,
        group: 'Settings',
        onSelect: () => store.edit((it) => edits.drive(it, node.id, edits.driveFor(node, s.key, driving.from))),
      })),
    ];
  }, [driving]);

  const path: FlowNode[] = [];
  for (let at = within; at !== undefined;) {
    const it = store.node(at);
    if (!it) break;
    path.unshift(it);
    at = it.within;
  }

  /** After the menu has given the focus back to its label, so that Space and Tab are about the graph again. */
  const pick = (then: () => void) => () => {
    then();
    focusGraph();
  };
  const hasSome = selectedCount > 0;
  const menus: MenubarMenu[] = [
    {
      label: 'File',
      items: [
        { label: 'New', onClick: () => leave(() => open(emptyFlow())) },
        {
          label: 'Open a file',
          onClick: () => leave(() => picker.current?.querySelector<HTMLInputElement>('input')?.click()),
        },
        { label: 'Save', shortcut: 'Ctrl+S', divider: true, onClick: () => void save() },
        { label: 'Save as', shortcut: 'Ctrl+Shift+S', onClick: () => void save(true) },
        { label: 'Save a picture', shortcut: 'P', onClick: () => void savePicture() },
      ],
    },
    {
      label: 'Edit',
      items: [
        { label: 'Undo', shortcut: 'Ctrl+Z', disabled: !canUndo, onClick: pick(store.undo) },
        { label: 'Redo', shortcut: 'Ctrl+Shift+Z', disabled: !canRedo, onClick: pick(store.redo) },
        {
          label: 'Cut',
          shortcut: 'Ctrl+X',
          divider: true,
          disabled: !hasSome,
          onClick: pick(() => {
            run.copy();
            run.remove();
          }),
        },
        { label: 'Copy', shortcut: 'Ctrl+C', disabled: !hasSome, onClick: pick(run.copy) },
        { label: 'Paste', shortcut: 'Ctrl+V', onClick: pick(paste) },
        { label: 'Duplicate', shortcut: 'Ctrl+D', disabled: !hasSome, onClick: pick(run.duplicate) },
        { label: 'Delete', shortcut: 'Delete', disabled: !hasSome, onClick: pick(run.remove) },
        { label: 'Select all', shortcut: 'Ctrl+A', divider: true, onClick: pick(selectAll) },
      ],
    },
    {
      label: 'View',
      items: [
        { label: 'Library', shortcut: '[', checked: panels.library, onClick: () => toggle('library') },
        { label: 'Timeline', shortcut: 'T', checked: panels.timeline, onClick: () => toggle('timeline') },
        { label: 'Output and settings', shortcut: ']', checked: panels.settings, onClick: () => toggle('settings') },
        {
          label: 'Previews',
          shortcut: 'Shift+V',
          divider: true,
          checked: panels.previews,
          onClick: () => toggle('previews'),
        },
        { label: 'Backdrop', shortcut: 'B', checked: panels.backdrop, onClick: () => toggle('backdrop') },
        { label: 'Fit the graph', shortcut: 'H', divider: true, onClick: pick(() => actions.fit!()) },
        { label: 'Output in its own window', shortcut: 'W', onClick: openWindow },
        {
          label: 'Theme',
          divider: true,
          items: THEMES.map((it) => ({
            label: it === 'auto' ? 'Same as the system' : it === 'dark' ? 'Dark' : 'Light',
            checked: it === theme,
            onClick: () => setTheme(it),
          })),
        },
      ],
    },
    {
      label: 'Help',
      items: [
        { label: 'Keys', shortcut: '?', onClick: () => setIsHelp(true) },
        { label: 'Front page', onClick: () => location.assign('/') },
      ],
    },
  ];

  /** The same menus in one list, without what a phone has no use for. */
  const phoneMenus = menus.flatMap(({ label, items }) => {
    const own = items.filter((it) => !it.items && it.label !== 'Keys' && it.label !== 'Output in its own window');
    return [{ label, items: own }, ...items.flatMap((it) => (it.items ? [{ label: it.label, items: it.items }] : []))];
  });
  const phoneMenu = (
    <Drawer open={isMenu} onClose={() => setIsMenu(false)} placement="start" label="Menu" flush>
      <Menu className={styles.menuList}>
        <MenuItem
          onSelect={() => {
            setIsMenu(false);
            setIsChoosing(true);
          }}
        >
          Examples
        </MenuItem>
        {phoneMenus.map((menu) => (
          <section key={menu.label}>
            <MenuLabel>{menu.label}</MenuLabel>
            {menu.items.map((it) => (
              <MenuItem
                key={it.label}
                disabled={it.disabled}
                checked={it.checked}
                onSelect={() => {
                  setIsMenu(false);
                  it.onClick?.();
                }}
              >
                {it.label === 'Output and settings' ? 'Settings' : it.label}
              </MenuItem>
            ))}
          </section>
        ))}
      </Menu>
    </Drawer>
  );
  const library = (
    <Library
      saved={saved}
      onRemoveSaved={(it) => void files.removeGroup(it).then(setSaved)}
      onAdd={(kind) => {
        addAt(kind, freePlace());
        if (isPhone) toggle('library');
      }}
      onAddSaved={(it) => {
        addSaved(it);
        if (isPhone) toggle('library');
      }}
    />
  );
  const inspector = <Inspector hidesPreviews={!panels.previews} onRecord={(id) => void startRecording(id)} />;

  return (
    <div className={styles.app} data-phone={isPhone || undefined}>
      <header className={styles.top}>
        {isPhone ? (
          <Button size="small" variant="neutral" circle aria-label="Menu" onClick={() => setIsMenu(true)}>
            <MenuIcon />
          </Button>
        ) : (
          <div className={styles.start}>
            <Button
              size="small"
              variant="neutral"
              href="/"
              aria-label="ygg-flow, the front page"
              className={styles.home}
            >
              <img src="./icon.svg" alt="" />
            </Button>
            <Menubar menus={menus} aria-label="Menus" className={styles.menus} />
            <Button
              size="small"
              variant="neutral"
              className={styles.examplesButton}
              onClick={() => setIsChoosing(true)}
            >
              Examples
            </Button>
          </div>
        )}
        <div className={styles.projectName}>
          <Heading level={1} size="small">
            <EditableText
              label="Project name"
              value={name}
              required
              onChange={(to) => store.edit((it) => ({ ...it, name: to }))}
            />
          </Heading>
          {!isSaved && !isPhone && (
            <Text as="span" size="xSmall" tone="muted">
              Not saved to a file
            </Text>
          )}
        </div>
        <div className={styles.end}>
          {!isPhone && (
            <Stack direction="row" gap="small" align="center" className={styles.panels}>
              {(
                [
                  ['library', 'Library', '[', PanelLeftIcon],
                  ['timeline', 'Timeline', 'T', PanelBottomIcon],
                  ['settings', 'Output and settings', ']', PanelRightIcon],
                ] as const
              ).map(([which, name, key, Icon]) => (
                <Tooltip key={which} content={`${panels[which] ? 'Close' : 'Open'}: ${name.toLowerCase()} (${key})`}>
                  <Button
                    size="small"
                    variant="neutral"
                    circle
                    aria-label={name}
                    aria-pressed={panels[which]}
                    onClick={() => toggle(which)}
                  >
                    <Icon />
                  </Button>
                </Tooltip>
              ))}
              <Tooltip content={`${panels.previews ? 'Hide' : 'Show'} all previews (Shift+V)`}>
                <Button
                  size="small"
                  variant="neutral"
                  circle
                  aria-label="Previews"
                  aria-pressed={panels.previews}
                  onClick={() => toggle('previews')}
                >
                  {panels.previews ? <EyeIcon /> : <EyeOffIcon />}
                </Button>
              </Tooltip>
            </Stack>
          )}
          <Tooltip content="On the whole screen (F)">
            <Button size="small" variant="primary" onClick={openShow}>
              Show
            </Button>
          </Tooltip>
        </div>
      </header>
      <div ref={picker} hidden>
        <FileButton accept=".yggf,.milk" onFiles={([file]) => void openFile(file)}>
          Open
        </FileButton>
      </div>

      <Splitter
        ref={main}
        orientation="vertical"
        value={Math.max(dragged ?? fitting, fitting)}
        defaultValue={fitting}
        onChange={(it) => setDragged(it === fitting ? null : it)}
        min={fitting}
        max={Math.max(92, fitting)}
        className={styles.main}
        handleLabel="Resize the timeline"
        collapsed={!panels.timeline && 'second'}
      >
        <Splitter
          value={besideSide(sideWidth)}
          defaultValue={besideSide(SIDE.first)}
          onChange={(it) => setSideWidth((1 - it / 100) * mainWidth)}
          min={50}
          max={besideSide(SIDE.least)}
          handleLabel="Resize the output and settings"
          collapsed={(!panels.settings || isPhone) && 'second'}
        >
          <div className={styles.columns} data-library={panels.library || undefined}>
            {panels.library && !isPhone && library}
            <ContextMenu menu={<NodeMenu run={run} />} className={styles.graphMenu}>
              <div
                ref={graph}
                className={styles.graph}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => void drop(e)}
              >
                {panels.backdrop && !isShow && (
                  <div className={styles.backdrop}>
                    <Output isBackdrop />
                  </div>
                )}
                <Graph actions={actions} isClear={panels.backdrop} hidesPreviews={!panels.previews} isPhone={isPhone} />
                <div className={styles.graphBar}>
                  {path.length > 0 && (
                    <Breadcrumb>
                      <BreadcrumbItem>
                        <Button size="small" variant="text" onClick={() => store.enter(undefined)}>
                          {name}
                        </Button>
                      </BreadcrumbItem>
                      {path.map((it, i) => (
                        <BreadcrumbItem key={it.id}>
                          {i === path.length - 1 ? (
                            nameOf(it)
                          ) : (
                            <Button size="small" variant="text" onClick={() => store.enter(it.id)}>
                              {nameOf(it)}
                            </Button>
                          )}
                        </BreadcrumbItem>
                      ))}
                    </Breadcrumb>
                  )}
                </div>
                <Stack direction="row" gap="small" className={styles.graphTools}>
                  <Button size="small" prefix={<PlusIcon />} onClick={() => setAdding({ place: freePlace() })}>
                    Add
                  </Button>
                  <Button size="small" onClick={tidy}>
                    Tidy
                  </Button>
                  <Button size="small" onClick={() => actions.fit!()}>
                    Fit
                  </Button>
                  <Tooltip content="Show the output behind the graph (B)">
                    <Button
                      size="small"
                      className={styles.behind}
                      aria-pressed={panels.backdrop}
                      onClick={() => toggle('backdrop')}
                    >
                      Backdrop
                    </Button>
                  </Tooltip>
                </Stack>
              </div>
            </ContextMenu>
          </div>
          {panels.settings && !isPhone && (
            <aside className={styles.side} aria-label="Output and settings">
              <div className={styles.outputBox}>{!isShow && <Output onShow={openShow} />}</div>
              <div className={styles.inspector}>{inspector}</div>
            </aside>
          )}
        </Splitter>
        <Timeline onToggle={toggleTimeline} onHeight={setTimelineHeight} />
      </Splitter>
      {!panels.timeline && (
        <div className={styles.transport}>
          <Timeline isBar onToggle={toggleTimeline} />
        </div>
      )}

      {isPhone && phoneMenu}
      {isPhone && (
        <Drawer open={panels.library} onClose={() => toggle('library')} placement="start" label="Library" flush>
          {library}
        </Drawer>
      )}
      {isPhone && (
        <Sheet ref={sheet} open={panels.settings && !isShow} side="bottom" label="Settings" className={styles.sheet}>
          <Stack direction="row" justify="between" align="center" className={styles.sheetBar}>
            {hasSome ? (
              <Dropdown trigger={<Button size="small">Actions</Button>}>
                <NodeMenu
                  run={{
                    ...run,
                    remove: () => {
                      run.remove();
                      togglePanel('settings', false);
                    },
                  }}
                />
              </Dropdown>
            ) : (
              <span />
            )}
            <Button
              size="small"
              variant="neutral"
              circle
              aria-label="Close the settings"
              onClick={() => togglePanel('settings', false)}
            >
              <CloseIcon />
            </Button>
          </Stack>
          <div className={styles.sheetBody}>{panels.settings && inspector}</div>
        </Sheet>
      )}

      {other && <OutputWindow window={other} onClose={forgetOther} />}
      {isShow && (
        <div ref={show} tabIndex={-1} className={styles.show}>
          <Output isShow />
          {isPhone && (
            <Button circle aria-label="Close" className={styles.closeShow} onClick={closeShow}>
              <CloseIcon />
            </Button>
          )}
        </div>
      )}
      <CommandPalette
        key={adding ? 'add' : 'none'}
        open={!!adding}
        onClose={() => setAdding(null)}
        commands={commands}
        placeholder={adding?.from ? 'What should it go into?' : 'Add a node'}
        emptyText="Nothing is called that."
      />
      <CommandPalette
        key={driving ? 'drive' : 'still'}
        open={!!driving}
        onClose={() => setDriving(null)}
        commands={drives}
        placeholder="What should it drive?"
        emptyText="Nothing here can be driven."
      />
      <AlertDialog
        open={!!pending}
        label="Leave this project?"
        description="It isn’t saved to a file, and another one takes its place."
        confirmLabel="Leave it"
        variant="danger"
        onConfirm={() => {
          pending?.();
          setPending(null);
        }}
        onCancel={() => setPending(null)}
      />
      <Dialog
        open={!!recording}
        label="Recording"
        onClose={() => recording?.stop.abort()}
        closeOnBackdrop={false}
        footer={<Button onClick={() => recording?.stop.abort()}>Stop</Button>}
      >
        <Stack gap="large">
          <Progress label="Recorded" value={(recording?.share ?? 0) * 100} />
          <Text tone="muted" size="small">
            Every frame is drawn in turn, so nothing is skipped. Keep this tab open.
          </Text>
        </Stack>
      </Dialog>
      <Dialog open={isChoosing} onClose={() => setIsChoosing(false)} label="Examples" className={styles.examples}>
        <Stack gap="3xLarge">
          {files.SECTIONS.map((section, i) => (
            <Stack key={section.name} as="section" gap="large">
              <Heading level={3} size="medium">
                {section.name}
              </Heading>
              <Grid minColumnWidth={i ? '15rem' : '22rem'} gap="xLarge">
                {section.examples
                  .flatMap((name) => examples.find((it) => it.file === `${name}.yggf`) ?? [])
                  .map((it) => (
                    <MediaTile
                      key={it.file}
                      ratio={16 / 9}
                      src={it.picture && `./examples/${it.picture}`}
                      title={it.name}
                      subtitle={it.about}
                      onClick={() => {
                        setIsChoosing(false);
                        leave(
                          () =>
                            void files
                              .openExample(it.file)
                              .then(open, (e) => complain('The example couldn’t be opened', e)),
                        );
                      }}
                    />
                  ))}
              </Grid>
            </Stack>
          ))}
        </Stack>
      </Dialog>
      <Dialog open={isHelp} onClose={() => setIsHelp(false)} label="Keys">
        <DescriptionList items={KEYS.map(([term, description]) => ({ term, description }))} />
      </Dialog>
    </div>
  );
}
const KEYS = [
  ['Double-click, Tab', 'Add a node'],
  ['Drag a port', 'Make a wire. On empty space, it asks what to add'],
  ['Signal onto a node', 'Drive one of its settings'],
  ['Double-click a wire', 'Delete it'],
  ['Shift + drag', 'Select several'],
  ['Alt + drag a preview', 'Turn points and meshes'],
  ['Space', 'Play or pause'],
  ['Home', 'Back to the start'],
  ['F', 'Show on the whole screen'],
  ['H', 'Fit the graph'],
  ['[   ]   T', 'Open or close the library, the settings and the timeline'],
  ['B', 'Show the output behind the graph'],
  ['X', 'Skip what is selected'],
  ['V', 'Hide or show the previews of what is selected'],
  ['Shift+V', 'Hide or show all previews'],
  [',   .', 'One frame back or on'],
  ['P', 'Save a picture'],
  ['W', 'Show the output in its own window. Double click makes it whole screen'],
  ['Ctrl+G', 'Group'],
  ['R', 'Repeat, or stop repeating'],
  ['Ctrl+D', 'Duplicate'],
  ['Delete', 'Delete, and join what was on both sides'],
  ['Esc', 'Select nothing, or leave the group'],
];

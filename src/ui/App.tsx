import {
  AlertDialog, Breadcrumb, BreadcrumbItem, Button, CommandPalette, ContextMenu, DescriptionList, Dialog, Dropdown, EditableText, EyeIcon, EyeOffIcon, FileButton, Grid, Heading, MediaTile, Menu, MenuDivider, MenuItem, PanelBottomIcon, PanelLeftIcon, PanelRightIcon, PlusIcon,
  Progress, RedoIcon, Splitter, Stack, Text, ThemeToggle, Tooltip, UndoIcon, useHotkeys, useToast, type Command,
} from '@mozabes/ygg-ui';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CATALOG } from '../../nodes/catalog.ts';
import { record } from '../engine/record.ts';
import * as edits from '../flow/edits.ts';
import { useStore } from '../flow/store.ts';
import { REPEAT, canConnect, emptyFlow, isFold, nameOf, newNode, readFlow, type Flow, type FlowNode, type From } from '../flow/types.ts';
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
const PANELS = { library: true, settings: true, timeline: true, backdrop: false, previews: true };
type Panel = keyof typeof PANELS;
function usePanels(): [typeof PANELS, (which: Panel) => void] {
  const [panels, setPanels] = useState(() => {
    try { return { ...PANELS, ...JSON.parse(localStorage.getItem('ygg-flow.panels') ?? '{}') as Partial<typeof PANELS> }; } catch { return PANELS; }
  });
  useEffect(() => localStorage.setItem('ygg-flow.panels', JSON.stringify(panels)), [panels]);
  return [panels, useCallback((which) => setPanels((old) => ({ ...old, [which]: !old[which] })), [])];
}

type Asking = { place: [number, number]; from?: From } | null;
type Driving = { node: number; from: From } | null;

export function App({ examples }: { examples: files.Example[] }) {
  const session = useSession(), { store, engine } = session;
  const { toast } = useToast();
  const name = useStore(store, (it) => it.flow.name), within = useStore(store, (it) => it.within), isSaved = useStore(store, (it) => it.isSaved);
  const canUndo = useStore(store, (it) => it.canUndo), canRedo = useStore(store, (it) => it.canRedo);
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
  const [panels, togglePanel] = usePanels();
  // The timeline is as high as what is in it, up to half of the window, until someone drags its edge. Opening it starts over.
  const main = useRef<HTMLDivElement>(null);
  const [mainHeight, setMainHeight] = useState(900), [timelineHeight, setTimelineHeight] = useState(200), [dragged, setDragged] = useState<number | null>(null);
  useLayoutEffect(() => {
    const watch = new ResizeObserver(([it]) => setMainHeight(it.contentRect.height));
    watch.observe(main.current!);
    return () => watch.disconnect();
  }, []);
  const fitting = Math.max(50, 100 - (timelineHeight / Math.max(1, mainHeight)) * 100);
  const toggle = useCallback((which: Panel) => {
    if (which === 'timeline') setDragged(null);
    togglePanel(which);
  }, [togglePanel]);
  const toggleTimeline = useCallback(() => toggle('timeline'), [toggle]);
  const picker = useRef<HTMLDivElement>(null), show = useRef<HTMLDivElement>(null), graph = useRef<HTMLDivElement>(null);
  const actions = useMemo<GraphActions>(() => ({
    onAdd: (place, from) => setAdding({ place, from }),
    onDrive: (node, from) => setDriving({ node, from }),
  }), []);
  const complain = useCallback((title: string, error: unknown) => toast({ title, message: (error as Error).message, variant: 'danger' }), [toast]);

  useEffect(() => { void files.savedGroups().then(setSaved); }, []);
  // What is open is kept, a moment after each change.
  useEffect(() => {
    let timer = 0, last = store.flow, wasSaved = store.isSaved;
    const stop = store.subscribe(() => {
      if (store.flow === last && store.isSaved === wasSaved) return;
      [last, wasSaved] = [store.flow, store.isSaved];
      clearTimeout(timer);
      timer = window.setTimeout(() => void files.keepOpen(store), 600);
    });
    return () => { stop(); clearTimeout(timer); };
  }, [store]);
  // The keys that the Keyboard node reads.
  useEffect(() => {
    const { inputs } = engine.sources;
    const down = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.('input, textarea, select, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (!e.repeat) inputs.pressed.push(key);
      inputs.keys.add(key);
    };
    const up = (e: KeyboardEvent) => inputs.keys.delete(e.key.toLowerCase());
    const clear = () => inputs.keys.clear();
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    addEventListener('blur', clear);
    return () => { removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('blur', clear); };
  }, [engine]);

  const open = (flow: Flow) => {
    files.forgetHandle();
    engine.restart();
    store.open(flow);
    session.seek(0);
    void files.keepOpen(store);
    // After the menu has given the focus back to its button.
    setTimeout(() => document.querySelector<HTMLElement>('[aria-label=Graph]')?.focus(), 50);
  };
  /** Asks first if there is something that was never saved. */
  const leave = (then: () => void) => (store.isSaved ? then() : setPending(() => then));
  const openFile = async (file: File) => {
    try { open(readFlow(await file.text())); } catch (error) { complain('That file couldn’t be opened', error); }
  };
  const save = async (isNew = false) => {
    try { if (await files.save(store, isNew)) toast({ title: 'Saved', variant: 'success' }); } catch (error) { complain('It couldn’t be saved', error); }
  };

  const addAt = (kind: string, [x, y]: [number, number], from?: From, into?: [number, number] | null) => {
    store.edit((flow) => {
      const [next, id] = kind === REPEAT ? edits.addRepeat(flow, x, y, store.within) : edits.add(flow, kind, Math.round(x), Math.round(y), store.within);
      queueMicrotask(() => store.select([id]));
      if (into) return edits.putIn(next, id, ...into);
      if (!from) return next;
      const input = CATALOG.find((it) => it.kind === kind)!.inputs.findIndex((_, i) => canConnect(edits.byId(next), from, id, i));
      return input < 0 ? next : edits.connect(next, from, id, input);
    });
  };
  /** Beside what is there, so that a new node covers nothing. */
  const freePlace = (): [number, number] => {
    let [x, y] = actions.middle!();
    const level = store.flow.nodes.filter((it) => it.within === store.within);
    while (level.some((it) => Math.abs(it.x - x) < 40 && Math.abs(it.y - y) < 40)) { x += 44; y += 44; }
    return [x, y];
  };
  const addSaved = (it: files.Saved, at = freePlace()) => store.edit((flow) => {
    const top = it.nodes.find((n) => n.within === undefined || !it.nodes.some((o) => o.id === n.within))!;
    const [next, ids] = edits.paste({ ...flow, files: { ...it.files, ...flow.files } }, it.nodes, at[0] - top.x, at[1] - top.y, store.within, false);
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
      const [next, ids] = edits.paste({ ...flow, files: { ...more, ...flow.files } }, nodes, by, by, store.within, keepsOutside);
      made = ids;
      return next;
    });
    store.select(made);
  };
  const run = {
    copy: () => { if (store.selected.size) copied.current = { nodes: chosen(), files: store.flow.files, times: 0 }; },
    duplicate: () => pasteNodes(chosen(), 44, true),
    group: () => {
      if (!store.selected.size) return;
      let id = 0;
      store.edit((flow) => { const [next, made] = edits.group(flow, new Set(store.selected), 'Group'); id = made; return next; });
      store.select([id]);
    },
    /** A group becomes a Repeat or a group again, and other nodes are folded into a Repeat. */
    repeat: () => {
      const all = [...store.selected], first = all.length === 1 ? store.node(all[0]) : undefined;
      if (!all.length) return;
      if (first && isFold(first)) return store.edit((flow) => edits.setRepeats(flow, first.id, first.kind !== REPEAT));
      let id = 0;
      store.edit((flow) => { const [next, made] = edits.group(flow, new Set(all), 'Group'); id = made; return edits.setRepeats(next, made, true); });
      store.select([id]);
    },
    ungroup: () => { for (const id of store.selected) store.edit((flow) => edits.ungroup(flow, id)); },
    skip: () => {
      const all = [...store.selected].filter((id) => !isFold(store.node(id)!)), isSkipped = !all.every((id) => store.node(id)?.isSkipped);
      if (all.length) store.edit((flow) => all.reduce((it, id) => edits.change(it, id, { isSkipped: isSkipped || undefined }), flow));
    },
    preview: () => {
      const all = [...store.selected].filter((id) => !CONTROLS.has(store.node(id)!.kind)), hides = !all.every((id) => store.node(id)?.hidesPreview);
      if (all.length) store.edit((flow) => all.reduce((it, id) => edits.change(it, id, { hidesPreview: hides || undefined }), flow));
    },
    remove: () => store.edit((flow) => edits.removeAndJoin(flow, new Set(store.selected))),
    keep: () => {
      const [id] = store.selected;
      void files.saveGroup(store.flow, id).then((all) => { setSaved(all); toast({ title: 'Kept in the library', variant: 'success' }); }, (error) => complain('It couldn’t be kept', error));
    },
  };
  const paste = () => { if (copied.current) pasteNodes(copied.current.nodes, 44 * ++copied.current.times, false, copied.current.files); };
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
  const step = (frames: number) => { session.play(false); session.seek(session.time + frames / 60); };
  /** A key that a Keyboard node reads is for that node. */
  const free = (key: string, run: () => void) => () => {
    if (!store.flow.nodes.some((it) => it.kind === 'keyboard' && String(it.settings.keys).toLowerCase().split(' ').includes(key))) run();
  };
  const openWindow = () => {
    if (other && !other.closed) return other.focus();
    const it = window.open('', 'ygg-flow-output', 'popup,width=1280,height=720');
    if (it) setOther(it);
    else toast({ title: 'The browser blocked the window', message: 'Allow pop-ups for this page.', variant: 'warning' });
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
    const change = () => { if (!document.fullscreenElement) setIsShow(false); };
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);
  useEffect(() => {
    session.isShow = isShow;
    if (isShow) show.current?.focus();
  }, [session, isShow]);

  useHotkeys({
    'mod+z': store.undo, 'mod+shift+z': store.redo, 'mod+y': store.redo, 'mod+s': () => void save(), 'mod+shift+s': () => void save(true),
    'mod+c': run.copy, 'mod+x': () => { run.copy(); run.remove(); }, 'mod+v': paste, 'mod+d': run.duplicate, 'mod+g': run.group, 'mod+shift+g': run.ungroup,
    'mod+a': () => store.select(store.flow.nodes.filter((it) => it.within === store.within).map((it) => it.id)),
    delete: run.remove, backspace: run.remove, space: () => session.play(), home: () => session.seek(0),
    'mod+k': () => setAdding({ place: actions.middle!() }), f: free('f', openShow), h: free('h', () => actions.fit!()), x: free('x', run.skip), v: free('v', run.preview), 'shift+v': free('v', () => toggle('previews')), r: free('r', run.repeat), w: free('w', openWindow), p: free('p', () => void savePicture()),
    '[': () => toggle('library'), ']': () => toggle('settings'), t: free('t', () => toggle('timeline')), b: free('b', () => toggle('backdrop')), ',': () => step(-1), '.': () => step(1), '?': () => setIsHelp(true),
    escape: () => { if (isShow) closeShow(); else if (store.selected.size) store.select([]); else if (store.within !== undefined) store.enter(store.node(store.within)?.within); },
  }, { enabled: !recording && !adding && !driving && !pending && !isHelp });

  // Tab moves between controls as always, and adds a node when the graph or nothing has the focus.
  const isBusy = !!(recording || adding || driving || pending || isHelp || isShow);
  useEffect(() => {
    if (isBusy) return;
    const tab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.shiftKey || !(document.activeElement === document.body || document.activeElement?.matches('[aria-label=Graph]'))) return;
      e.preventDefault();
      setAdding({ place: actions.middle!() });
    };
    addEventListener('keydown', tab);
    return () => removeEventListener('keydown', tab);
  }, [isBusy, actions]);

  const startRecording = async (node: number) => {
    const it = store.node(node)!, stop = new AbortController();
    setRecording({ share: 0, stop });
    session.isPaused = true;
    try {
      const blob = await record(engine, store.flow, it, (share) => setRecording((old) => old && { ...old, share }), stop.signal);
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
    const kind = e.dataTransfer.getData('text/x-flow-node'), own = saved.find((it) => it.name === e.dataTransfer.getData('text/x-flow-saved'));
    if (kind) {
      const into = wireAt(e.clientX, e.clientY);
      return addAt(kind, [place[0] - 60, place[1] - 18], undefined, into);
    }
    if (own) return addSaved(own, place);
    const list = [...e.dataTransfer.files], project = list.find((it) => it.name.endsWith('.yggf'));
    if (project) return leave(() => void openFile(project));
    const refused = await files.dropFiles(store, list, place);
    if (refused.length) toast({ title: 'Not a file that it can read', message: refused.join(', '), variant: 'warning' });
  };

  const commands = useMemo<Command[]>(() => {
    if (!adding) return [];
    const flow = store.flow, { from, place } = adding;
    const fits = CATALOG.filter((kind) => !from || kind.inputs.some((_, i) => {
      const trial = newNode(kind.kind, -1, 0, 0);
      return canConnect(new Map([...edits.byId(flow), [-1, trial]]), from, -1, i);
    }));
    return fits.map((it) => ({
      id: it.kind, label: it.label, description: it.about, group: it.group, icon: <Swatch color={colorOf(it)} />,
      onSelect: () => addAt(it.kind, from ? [place[0], place[1] - edits.HEADER - edits.PREVIEW - edits.PORT / 2] : place, from),
    }));
  }, [adding]);
  const drives = useMemo<Command[]>(() => {
    const node = driving && store.node(driving.node);
    if (!driving || !node) return [];
    const nodes = edits.byId(store.flow);
    const inputs = CATALOG.find((it) => it.kind === node.kind)!.inputs.flatMap((port, i) => (canConnect(nodes, driving.from, node.id, i) ? [{
      id: `in${i}`, label: port.name, group: 'Inputs', onSelect: () => store.edit((it) => edits.connect(it, driving.from, node.id, i)),
    }] : []));
    return [...inputs, ...drivable(node).map((s) => ({
      id: s.key, label: s.label, group: 'Settings', onSelect: () => store.edit((it) => edits.drive(it, node.id, edits.driveFor(node, s.key, driving.from))),
    }))];
  }, [driving]);

  const path: FlowNode[] = [];
  for (let at = within; at !== undefined;) { const it = store.node(at); if (!it) break; path.unshift(it); at = it.within; }

  return (
    <div className={styles.app}>
      <header className={styles.top}>
        <Button size="small" variant="text" href="/" aria-label="ygg-flow, the front page"><Text as="span" weight="bold">ygg-flow</Text></Button>
        <Dropdown trigger={<Button size="small" variant="text" caret>File</Button>}>
          <Menu>
            <MenuItem onSelect={() => leave(() => open(emptyFlow()))}>New</MenuItem>
            <MenuItem onSelect={() => leave(() => picker.current?.querySelector<HTMLInputElement>('input')?.click())}>Open a file</MenuItem>
            <MenuDivider />
            <MenuItem shortcut="Ctrl+S" onSelect={() => void save()}>Save</MenuItem>
            <MenuItem shortcut="Ctrl+Shift+S" onSelect={() => void save(true)}>Save as</MenuItem>
            <MenuItem shortcut="W" onSelect={openWindow}>Show in its own window</MenuItem>
            <MenuItem shortcut="P" onSelect={() => void savePicture()}>Save a picture</MenuItem>
          </Menu>
        </Dropdown>
        <Button size="small" variant="text" onClick={() => setIsChoosing(true)}>Examples</Button>
        <div className={styles.projectName}>
          <Heading level={1} size="small"><EditableText label="Project name" value={name} required onChange={(to) => store.edit((it) => ({ ...it, name: to }))} /></Heading>
          {!isSaved && <Text as="span" size="xSmall" tone="muted">Not saved to a file</Text>}
        </div>
        <Stack direction="row" gap="small" align="center">
          <Tooltip content="Undo (Ctrl+Z)"><Button size="small" variant="text" circle aria-label="Undo" disabled={!canUndo} onClick={store.undo}><UndoIcon /></Button></Tooltip>
          <Tooltip content="Redo (Ctrl+Shift+Z)"><Button size="small" variant="text" circle aria-label="Redo" disabled={!canRedo} onClick={store.redo}><RedoIcon /></Button></Tooltip>
          <Stack direction="row" gap="small" align="center" className={styles.panels}>
            {([['library', 'Library', '[', PanelLeftIcon], ['timeline', 'Timeline', 'T', PanelBottomIcon], ['settings', 'Output and settings', ']', PanelRightIcon]] as const).map(([which, name, key, Icon]) => (
              <Tooltip key={which} content={`${panels[which] ? 'Close' : 'Open'}: ${name.toLowerCase()} (${key})`}>
                <Button size="small" variant="text" circle aria-label={name} aria-pressed={panels[which]} onClick={() => toggle(which)}><Icon /></Button>
              </Tooltip>
            ))}
            <Tooltip content={`${panels.previews ? 'Hide' : 'Show'} all previews (Shift+V)`}>
              <Button size="small" variant="text" circle aria-label="Previews" aria-pressed={panels.previews} onClick={() => toggle('previews')}>{panels.previews ? <EyeIcon /> : <EyeOffIcon />}</Button>
            </Tooltip>
          </Stack>
          <Button size="small" variant="text" onClick={() => setIsHelp(true)}>Keys</Button>
          <ThemeToggle auto target="html" storageKey="ygg-flow.theme" />
          <Button size="small" variant="primary" onClick={openShow}>Show</Button>
        </Stack>
      </header>
      <div ref={picker} hidden><FileButton accept=".yggf" onFiles={([file]) => void openFile(file)}>Open</FileButton></div>

      <Splitter ref={main} orientation="vertical" value={dragged ?? fitting} defaultValue={fitting} onChange={(it) => setDragged(it === fitting ? null : it)} min={35} max={Math.max(92, fitting)} className={styles.main} handleLabel="Resize the timeline" collapsed={!panels.timeline && 'second'}>
        <div className={styles.columns} data-library={panels.library || undefined} data-settings={panels.settings || undefined}>
          {panels.library && <Library saved={saved} onAdd={(kind) => addAt(kind, freePlace())} onAddSaved={addSaved} onRemoveSaved={(it) => void files.removeGroup(it).then(setSaved)} />}
          <ContextMenu menu={<NodeMenu run={run} />} className={styles.graphMenu}>
            <div ref={graph} className={styles.graph} onDragOver={(e) => e.preventDefault()} onDrop={(e) => void drop(e)}>
              {panels.backdrop && !isShow && <div className={styles.backdrop}><Output isBackdrop /></div>}
              <Graph actions={actions} isClear={panels.backdrop} hidesPreviews={!panels.previews} />
              <div className={styles.graphBar}>
                {path.length > 0 && (
                  <Breadcrumb>
                    <BreadcrumbItem><Button size="small" variant="text" onClick={() => store.enter(undefined)}>{name}</Button></BreadcrumbItem>
                    {path.map((it, i) => <BreadcrumbItem key={it.id}>{i === path.length - 1 ? nameOf(it) : <Button size="small" variant="text" onClick={() => store.enter(it.id)}>{nameOf(it)}</Button>}</BreadcrumbItem>)}
                  </Breadcrumb>
                )}
              </div>
              <Stack direction="row" gap="small" className={styles.graphTools}>
                <Button size="small" prefix={<PlusIcon />} onClick={() => setAdding({ place: freePlace() })}>Add</Button>
                <Button size="small" onClick={tidy}>Tidy</Button>
                <Button size="small" onClick={() => actions.fit!()}>Fit</Button>
                <Tooltip content="Show the output behind the graph (B)"><Button size="small" className={styles.behind} aria-pressed={panels.backdrop} onClick={() => toggle('backdrop')}>Backdrop</Button></Tooltip>
              </Stack>
            </div>
          </ContextMenu>
          {panels.settings && <aside className={styles.side} aria-label="Output and settings">
            <div className={styles.outputBox}>{!isShow && <Output onShow={openShow} />}</div>
            <div className={styles.inspector}><Inspector hidesPreviews={!panels.previews} onRecord={(id) => void startRecording(id)} /></div>
          </aside>}
        </div>
        <Timeline onToggle={toggleTimeline} onHeight={setTimelineHeight} />
      </Splitter>
      {!panels.timeline && <div className={styles.transport}><Timeline isBar onToggle={toggleTimeline} /></div>}

      {other && <OutputWindow window={other} onClose={forgetOther} />}
      {isShow && <div ref={show} tabIndex={-1} className={styles.show}><Output isShow /></div>}
      <CommandPalette key={adding ? 'add' : 'none'} open={!!adding} onClose={() => setAdding(null)} commands={commands} placeholder={adding?.from ? 'What should it go into?' : 'Add a node'} emptyText="Nothing is called that." />
      <CommandPalette key={driving ? 'drive' : 'still'} open={!!driving} onClose={() => setDriving(null)} commands={drives} placeholder="What should it drive?" emptyText="Nothing here can be driven." />
      <AlertDialog
        open={!!pending} label="Leave this project?" description="It isn’t saved to a file, and another one takes its place." confirmLabel="Leave it" variant="danger"
        onConfirm={() => { pending?.(); setPending(null); }} onCancel={() => setPending(null)}
      />
      <Dialog open={!!recording} label="Recording" onClose={() => recording?.stop.abort()} closeOnBackdrop={false} footer={<Button onClick={() => recording?.stop.abort()}>Stop</Button>}>
        <Stack gap="large"><Progress label="Recorded" value={(recording?.share ?? 0) * 100} /><Text tone="muted" size="small">Every frame is drawn in turn, so nothing is skipped. Keep this tab open.</Text></Stack>
      </Dialog>
      <Dialog open={isChoosing} onClose={() => setIsChoosing(false)} label="Examples" className={styles.examples}>
        <Grid minColumnWidth="15rem" gap="xLarge">
          {examples.map((it) => (
            <MediaTile key={it.file} ratio={16 / 9} src={it.picture && `./examples/${it.picture}`} title={it.name} subtitle={it.about} onClick={() => {
              setIsChoosing(false);
              leave(() => void files.openExample(it.file).then(open, (e) => complain('The example couldn’t be opened', e)));
            }} />
          ))}
        </Grid>
      </Dialog>
      <Dialog open={isHelp} onClose={() => setIsHelp(false)} label="Keys">
        <DescriptionList items={KEYS.map(([term, description]) => ({ term, description }))} />
      </Dialog>
    </div>
  );
}
const KEYS = [
  ['Double-click, Tab', 'Add a node'], ['Drag a port', 'Make a wire. On empty space, it asks what to add'], ['Signal onto a node', 'Drive one of its settings'], ['Double-click a wire', 'Delete it'],
  ['Shift + drag', 'Select several'], ['Alt + drag a preview', 'Turn points and meshes'], ['Space', 'Play or pause'], ['Home', 'Back to the start'], ['F', 'Show on the whole screen'], ['H', 'Fit the graph'], ['[   ]   T', 'Open or close the library, the settings and the timeline'], ['B', 'Show the output behind the graph'], ['X', 'Skip what is selected'], ['V', 'Hide or show the previews of what is selected'], ['Shift+V', 'Hide or show all previews'], [',   .', 'One frame back or on'], ['P', 'Save a picture'], ['W', 'Show the output in its own window. Double click makes it whole screen'],
  ['Ctrl+G', 'Group'], ['R', 'Repeat, or stop repeating'], ['Ctrl+D', 'Duplicate'], ['Delete', 'Delete, and join what was on both sides'], ['Esc', 'Select nothing, or leave the group'],
];

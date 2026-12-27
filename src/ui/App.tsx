import {
  Breadcrumb,
  BreadcrumbItem,
  Button,
  ContextMenu,
  Drawer,
  FileButton,
  PlusIcon,
  Stack,
  Tooltip,
  useHotkeys,
  useMediaQuery,
  useToast,
  type MenubarMenu,
} from '@mozabes/ygg-ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../flow/store.ts';
import { emptyFlow, nameOf, type FlowNode } from '../flow/types.ts';
import { useActions, hotkeysOf, itemOf, type Actions } from './actions.ts';
import { ExamplesDialog, KeysDialog } from './Dialogs.tsx';
import { Editing } from './editing.ts';
import * as files from './files.ts';
import { Graph, wireAt, type GraphEvents, type GraphHandle } from './graph/Graph.tsx';
import { NodeMenu } from './graph/NodeMenu.tsx';
import { Inspector } from './inspector/Inspector.tsx';
import { Layout } from './Layout.tsx';
import { Library } from './Library.tsx';
import { Output } from './Output.tsx';
import { AddPalette, DrivePalette, type Adding, type Driving } from './Palettes.tsx';
import { PhoneMenu, PhoneSettings } from './Phone.tsx';
import { useSession } from './session.ts';
import { TopBar } from './TopBar.tsx';
import { useKeyboardNode } from './useKeyboardNode.ts';
import { usePanels, type Panel } from './usePanels.ts';
import { isPreset, useComplain, useProject, useSavedGroups } from './useProject.tsx';
import { useRecording } from './useRecording.tsx';
import { useShow } from './useShow.tsx';
import { THEMES, useTheme, type Theme } from './useTheme.ts';
import styles from './App.module.css';

/** A small window, or a phone on its side. timeline/Timeline.module.css asks the same. */
const PHONE = '(max-width: 47.99rem), (max-height: 30rem) and (pointer: coarse)';

/** What is open over the graph. */
type Asking =
  | ({ what: 'add' } & Adding)
  | ({ what: 'drive' } & Driving)
  | { what: 'keys' }
  | { what: 'examples' }
  | { what: 'menu' };

export function App({ examples }: { examples: files.Example[] }) {
  const session = useSession();
  const { store, engine } = session;
  const { toast } = useToast();
  const complain = useComplain();
  const [editing] = useState(() => new Editing(store));
  const project = useProject();
  const groups = useSavedGroups();
  const recording = useRecording();
  const isPhone = useMediaQuery(PHONE);
  const show = useShow(isPhone);
  const [panels, togglePanel] = usePanels(isPhone);
  const [theme, setTheme] = useTheme();
  const [asking, setAsking] = useState<Asking | null>(null);
  const stopAsking = useCallback(() => setAsking(null), []);
  const hasSelected = useStore(store, (it) => it.selected.size > 0);
  useKeyboardNode();

  const picker = useRef<HTMLDivElement>(null);
  const graph = useRef<GraphHandle>(null);
  const toggle = useCallback((which: Panel) => togglePanel(which), [togglePanel]);
  const toggleTimeline = useCallback(() => togglePanel('timeline'), [togglePanel]);
  const askToAdd = useCallback(() => setAsking({ what: 'add', place: graph.current!.middle() }), []);
  const freePlace = () => editing.freePlace(graph.current!.middle());

  const events = useMemo<GraphEvents>(
    () => ({
      onAdd: (place, from) => setAsking({ what: 'add', place, from }),
      onDrive: (node, from) => setAsking({ what: 'drive', node, from }),
      onTap: isPhone ? (node) => togglePanel('settings', node !== undefined) : undefined,
    }),
    [isPhone, togglePanel],
  );
  const sheet = usePhoneSheet(isPhone, panels.settings, togglePanel, graph);

  const savePicture = async () => {
    const screen = store.flow.nodes.find((it) => it.kind === 'screen');
    if (!screen) return complain('There is no picture', new Error('Add a Screen node first.'));
    const canvas = new OffscreenCanvas(store.flow.width, store.flow.height);
    engine.gpu.show(engine.imageInto(screen.id), engine.gpu.openCanvas(canvas));
    engine.gpu.submit();
    files.downloadPicture(store.flow, await canvas.convertToBlob());
    toast({ title: 'The picture is in your downloads', variant: 'success' });
  };
  const actions = useActions({
    editing,
    panels,
    toggle,
    does: {
      new: () => project.leave(() => project.open(emptyFlow())),
      open: () => project.leave(() => picker.current?.querySelector<HTMLInputElement>('input')?.click()),
      save: () => void project.save(),
      saveAs: () => void project.save(true),
      savePicture: () => void savePicture(),
      keep: groups.keep,
      add: askToAdd,
      fit: () => graph.current!.fit(),
      help: () => setAsking({ what: 'keys' }),
      show: show.open,
      window: show.openWindow,
    },
  });

  // While something is open over the graph, the keys are for that.
  const isBusy = !!asking || project.isAsking || recording.isRecording;
  const escape = () => {
    if (show.isShow) show.close();
    else if (store.selected.size) store.select([]);
    else editing.leaveGroup();
  };
  useHotkeys({ ...hotkeysOf(store, actions), escape }, { enabled: !isBusy });
  useTabToAdd(!isBusy && !show.isShow, askToAdd);

  const drop = async (e: React.DragEvent) => {
    e.preventDefault();
    const [x, y] = graph.current!.place(e.clientX, e.clientY);
    const kind = e.dataTransfer.getData('text/x-flow-node');
    if (kind) return editing.add(kind, [x - 60, y - 18], { into: wireAt(e.clientX, e.clientY) });
    const own = groups.saved.find((it) => it.name === e.dataTransfer.getData('text/x-flow-saved'));
    if (own) return editing.addSaved(own, [x, y]);
    const list = [...e.dataTransfer.files];
    const flow = list.find((it) => it.name.endsWith('.yggf'));
    const opens = flow ? [flow] : list.filter(isPreset);
    if (opens.length) return project.leave(() => void project.openFiles(opens));
    const refused = await files.dropFiles(store, list, [x, y]);
    if (refused.length)
      toast({ title: 'Not a file that it can read', message: refused.join(', '), variant: 'warning' });
  };

  const menus = menusOf(actions, theme, setTheme);
  const askForExample = () => setAsking({ what: 'examples' });
  /** On a phone, the library is over the graph, and closes to show what was added. */
  const added = () => isPhone && toggle('library');
  const library = (
    <Library
      saved={groups.saved}
      onRemoveSaved={groups.remove}
      onAdd={(kind) => {
        editing.add(kind, freePlace());
        added();
      }}
      onAddSaved={(it) => {
        editing.addSaved(it, freePlace());
        added();
      }}
    />
  );
  const inspector = <Inspector hidesPreviews={!panels.previews} onRecord={(id) => void recording.start(id)} />;
  const closeSettings = () => togglePanel('settings', false);

  return (
    <div className={styles.app} data-phone={isPhone || undefined}>
      <TopBar
        actions={actions}
        menus={menus}
        isPhone={isPhone}
        onMenu={() => setAsking({ what: 'menu' })}
        onExamples={askForExample}
      />
      <div ref={picker} hidden>
        <FileButton accept=".yggf,.milk" onFiles={(list) => void project.openFiles(list)}>
          Open
        </FileButton>
      </div>

      <Layout
        hasTimeline={panels.timeline}
        onToggleTimeline={toggleTimeline}
        side={
          panels.settings &&
          !isPhone && (
            <aside className={styles.side} aria-label="Output and settings">
              <div className={styles.outputBox}>{!show.isShow && <Output onShow={show.open} />}</div>
              <div className={styles.inspector}>{inspector}</div>
            </aside>
          )
        }
      >
        <div className={styles.columns} data-library={panels.library || undefined}>
          {panels.library && !isPhone && library}
          <ContextMenu menu={<NodeMenu actions={actions} />} className={styles.graphMenu}>
            <div className={styles.graph} onDragOver={(e) => e.preventDefault()} onDrop={(e) => void drop(e)}>
              {panels.backdrop && !show.isShow && (
                <div className={styles.backdrop}>
                  <Output isBackdrop />
                </div>
              )}
              <Graph
                ref={graph}
                events={events}
                isClear={panels.backdrop}
                hidesPreviews={!panels.previews}
                isPhone={isPhone}
              />
              <Path />
              <Stack direction="row" gap="small" className={styles.graphTools}>
                <Button
                  size="small"
                  prefix={<PlusIcon />}
                  onClick={() => setAsking({ what: 'add', place: freePlace() })}
                >
                  Add
                </Button>
                <Button
                  size="small"
                  onClick={() => {
                    editing.tidy();
                    graph.current!.fit();
                  }}
                >
                  Tidy
                </Button>
                <Button size="small" onClick={actions.fit.run}>
                  Fit
                </Button>
                <Tooltip content="Show the output behind the graph (B)">
                  <Button
                    size="small"
                    className={styles.behind}
                    aria-pressed={panels.backdrop}
                    onClick={actions.backdrop.run}
                  >
                    Backdrop
                  </Button>
                </Tooltip>
              </Stack>
            </div>
          </ContextMenu>
        </div>
      </Layout>

      {isPhone && (
        <>
          <PhoneMenu open={asking?.what === 'menu'} onClose={stopAsking} menus={menus} onExamples={askForExample} />
          <Drawer open={panels.library} onClose={() => toggle('library')} placement="start" label="Library" flush>
            {library}
          </Drawer>
          <PhoneSettings
            ref={sheet}
            open={panels.settings && !show.isShow}
            onClose={closeSettings}
            menu={
              hasSelected && (
                <NodeMenu
                  actions={{
                    ...actions,
                    remove: {
                      ...actions.remove,
                      run: () => {
                        editing.remove();
                        closeSettings();
                      },
                    },
                  }}
                />
              )
            }
          >
            {panels.settings && inspector}
          </PhoneSettings>
        </>
      )}

      {show.views}
      {asking?.what === 'add' && <AddPalette asked={asking} editing={editing} onClose={stopAsking} />}
      {asking?.what === 'drive' && <DrivePalette asked={asking} onClose={stopAsking} />}
      {project.dialog}
      {recording.dialog}
      <ExamplesDialog
        open={asking?.what === 'examples'}
        onClose={stopAsking}
        examples={examples}
        onChoose={(file) => {
          stopAsking();
          project.leave(() => void project.openExample(file));
        }}
      />
      <KeysDialog open={asking?.what === 'keys'} onClose={stopAsking} />
    </div>
  );
}

function menusOf(it: Actions, theme: Theme, setTheme: (to: Theme) => void): MenubarMenu[] {
  /** Groups of items, with a line between them. */
  const items = (...groups: MenubarMenu['items'][]) =>
    groups.flatMap((group, i) => group.map((one, j) => (i && !j ? { ...one, divider: true } : one)));
  const themes = (Object.keys(THEMES) as Theme[]).map((to) => ({
    label: THEMES[to],
    checked: to === theme,
    onClick: () => setTheme(to),
  }));
  return [
    { label: 'File', items: items([it.new, it.open].map(itemOf), [it.save, it.saveAs, it.savePicture].map(itemOf)) },
    {
      label: 'Edit',
      items: items(
        [it.undo, it.redo].map(itemOf),
        [it.cut, it.copy, it.paste, it.duplicate, it.remove].map(itemOf),
        [it.selectAll].map(itemOf),
      ),
    },
    {
      label: 'View',
      items: items(
        [it.library, it.timeline, it.settings].map(itemOf),
        [it.previews, it.backdrop].map(itemOf),
        [it.fit, it.window].map(itemOf),
        [{ label: 'Theme', items: themes }],
      ),
    },
    { label: 'Help', items: [itemOf(it.help), { label: 'Front page', onClick: () => location.assign('/') }] },
  ];
}

/** The groups around what is seen, each a way back. */
function Path() {
  const { store } = useSession();
  const name = useStore(store, (it) => it.flow.name);
  const within = useStore(store, (it) => it.within);
  const path: FlowNode[] = [];
  for (let at = within; at !== undefined; at = path[0].within) {
    const it = store.node(at);
    if (!it) break;
    path.unshift(it);
  }
  const way = (label: string, to?: number) => (
    <Button size="small" variant="text" onClick={() => store.enter(to)}>
      {label}
    </Button>
  );
  if (!path.length) return null;
  return (
    <div className={styles.graphBar}>
      <Breadcrumb>
        <BreadcrumbItem>{way(name)}</BreadcrumbItem>
        {path.map((it) => (
          <BreadcrumbItem key={it.id}>{it.id === within ? nameOf(it) : way(nameOf(it), it.id)}</BreadcrumbItem>
        ))}
      </Breadcrumb>
    </div>
  );
}

/** On a phone, the settings are a sheet about what was tapped. It closes when another level of the graph opens. */
function usePhoneSheet(
  isPhone: boolean,
  isOpen: boolean,
  togglePanel: (which: Panel, to?: boolean) => void,
  graph: React.RefObject<GraphHandle | null>,
) {
  const { store } = useSession();
  const sheet = useRef<HTMLDivElement>(null);
  const within = useStore(store, (it) => it.within);
  const only = useStore(store, (it) => (it.selected.size === 1 ? [...it.selected][0] : undefined));
  useEffect(() => {
    if (isPhone) togglePanel('settings', false);
  }, [isPhone, within, togglePanel]);
  useEffect(() => {
    if (isPhone && isOpen && only !== undefined) graph.current!.raise(only, innerHeight - sheet.current!.offsetHeight);
  }, [isPhone, isOpen, only, graph]);
  return sheet;
}

/** Tab moves between controls as always, and adds a node when the graph or nothing has the focus. */
function useTabToAdd(isOn: boolean, add: () => void) {
  useEffect(() => {
    if (!isOn) return;
    const tab = (e: KeyboardEvent) => {
      const { activeElement } = document;
      const isGraph = activeElement === document.body || activeElement?.matches('[aria-label=Graph]');
      if (e.key !== 'Tab' || e.shiftKey || !isGraph) return;
      e.preventDefault();
      add();
    };
    addEventListener('keydown', tab);
    return () => removeEventListener('keydown', tab);
  }, [isOn, add]);
}

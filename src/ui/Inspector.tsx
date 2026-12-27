import {
  Button,
  CloseIcon,
  ColorPicker,
  Combobox,
  DiamondIcon,
  EditableText,
  FileButton,
  FormField,
  Heading,
  Input,
  LinkIcon,
  NumberInput,
  Range,
  Select,
  Stack,
  Switch,
  Text,
  Textarea,
  Tooltip,
} from '@mozabes/ygg-ui';
import { Suspense, lazy, useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { CHARTS, hex, rgb, slotOf, type Setting } from '../../nodes/catalog.ts';
import { hdrOf } from '../engine/hdr.ts';
import * as edits from '../flow/edits.ts';
import { useStore } from '../flow/store.ts';
import {
  REPEAT,
  dependsOn,
  isFold,
  kindOf,
  nameOf,
  outputType,
  type Drive,
  type FlowNode,
  type SettingValue,
} from '../flow/types.ts';
import { addFile } from './files.ts';
import { useProblem } from './Graph.tsx';
import { CONTROLS, Control, ControlPanel, SceneButtons } from './Controls.tsx';
import type { CodeEditorProps } from './CodeEditor.tsx';
import { Preview } from './Preview.tsx';
import { useSession, useSlow } from './session.ts';
import { hasWgsl, type WgslKind } from './codeKinds.ts';
import styles from './Inspector.module.css';

/** The settings of the node that is selected. */
export function Inspector({
  onRecord,
  hidesPreviews,
}: {
  onRecord(node: number): void;
  /** All of them are off, here too. */ hidesPreviews: boolean;
}) {
  const { store } = useSession();
  const flow = useStore(store, (it) => it.flow);
  const selected = useStore(store, (it) => it.selected);
  const within = useStore(store, (it) => it.within);
  if (selected.size > 1)
    return <Note title={`${selected.size} nodes`}>Ctrl+G folds them into a group. Ctrl+D makes copies.</Note>;
  const node = flow.nodes.find((it) => selected.has(it.id));
  if (!node)
    return within === undefined ? (
      <ProjectSettings />
    ) : (
      <Note title="Nothing selected">Select a node to see its settings.</Note>
    );
  return isFold(node) ? (
    <GroupSettings key={node.id} node={node} />
  ) : (
    <NodeSettings key={node.id} node={node} onRecord={onRecord} hidesPreviews={hidesPreviews} />
  );
}

const Note = ({ title, children }: { title: string; children: string }) => (
  <Stack gap="small" className={styles.panel}>
    <Heading level={2} size="medium">
      {title}
    </Heading>
    <Text tone="muted" size="small">
      {children}
    </Text>
  </Stack>
);

const SIZES: [string, number, number][] = [
  ['HD, 1280 × 720', 1280, 720],
  ['Full HD, 1920 × 1080', 1920, 1080],
  ['4K, 3840 × 2160', 3840, 2160],
  ['Square, 1080 × 1080', 1080, 1080],
  ['Phone, 1080 × 1920', 1080, 1920],
];

function ProjectSettings() {
  const { store } = useSession();
  const flow = useStore(store, (it) => it.flow);
  const known = SIZES.findIndex(([, w, h]) => w === flow.width && h === flow.height);
  const [isOwn, setIsOwn] = useState(false);
  const size = isOwn ? -1 : known;
  const resize = (to: { width?: number; height?: number }) => store.edit((it) => ({ ...it, ...to }), 'size');
  return (
    <Stack gap="xLarge" className={styles.panel}>
      <ControlPanel />
      <Heading level={2} size="medium">
        Project
      </Heading>
      <Select
        label="Size"
        value={String(size)}
        onChange={(e) => {
          const [, width, height] = SIZES[Number(e.target.value)] ?? [];
          setIsOwn(!width);
          if (width && height) store.edit((it) => ({ ...it, width, height }));
        }}
      >
        {SIZES.map(([name], i) => (
          <option key={name} value={i}>
            {name}
          </option>
        ))}
        <option value="-1">Your own size</option>
      </Select>
      {size < 0 && (
        <NumberInput
          label="Width"
          value={flow.width}
          min={16}
          max={7680}
          onChange={(width) => resize({ width: Math.round(width) })}
        />
      )}
      {size < 0 && (
        <NumberInput
          label="Height"
          value={flow.height}
          min={16}
          max={7680}
          onChange={(height) => resize({ height: Math.round(height) })}
        />
      )}
      <NumberInput
        label="Length, in seconds"
        value={flow.length}
        min={1}
        max={3600}
        onChange={(length) => store.edit((it) => ({ ...it, length }))}
      />
      <Text tone="muted" size="small">
        Select a node to see its settings.
      </Text>
    </Stack>
  );
}

function Title({ node }: { node: FlowNode }) {
  const { store } = useSession();
  const kind = kindOf(node);
  return (
    <Stack gap="xSmall">
      <Heading level={2} size="medium">
        <EditableText
          label="Name"
          value={nameOf(node)}
          onChange={(name) =>
            store.edit((it) => edits.change(it, node.id, { name: name === kind.label ? undefined : name || undefined }))
          }
        />
      </Heading>
      <Text tone="muted" size="small">
        {node.name && !isFold(node) ? `${kind.label}. ` : ''}
        {kind.about}
      </Text>
    </Stack>
  );
}

function NodeSettings({
  node,
  onRecord,
  hidesPreviews,
}: {
  node: FlowNode;
  onRecord(node: number): void;
  hidesPreviews: boolean;
}) {
  const session = useSession();
  const { store } = session;
  const kind = kindOf(node);
  const type = session.typeOf(node.id);
  const problem = useProblem(node.id);
  const parent = useStore(store, (it) => (node.within === undefined ? undefined : it.node(node.within)));
  const seen = kind.settings.filter((it) => isUsed(node, it));
  return (
    <Stack gap="xLarge" className={styles.panel}>
      <Title node={node} />
      {CONTROLS.has(node.kind)
        ? node.kind !== 'note' && (
            <div className={styles.preview} data-type={node.kind}>
              <Control node={node} isLarge />
            </div>
          )
        : type !== 'any' &&
          !node.hidesPreview &&
          !hidesPreviews && (
            <div className={styles.preview} data-type={type}>
              <Preview node={node.id} type={type} label={`${nameOf(node)}, now`} isLarge />
            </div>
          )}
      {!CONTROLS.has(node.kind) && kind.outputs.length > 0 && !hidesPreviews && <PreviewSwitch node={node} />}
      {problem && (
        <Text size="small" tone="danger" role="alert">
          {problem}
        </Text>
      )}
      {node.kind === 'record' && (
        <Button variant="primary" onClick={() => onRecord(node.id)}>
          Record
        </Button>
      )}
      {node.kind === 'screen' && !!(node.settings.hdr ?? 1) && <HdrState />}
      {node.kind === 'scenes' && <SceneButtons node={node} />}
      {node.kind === 'time' && <TapTempo node={node} />}
      {node.kind === 'window' && (
        <Button onClick={() => void session.engine.sources.chooseWindow(node.id)}>Choose a window</Button>
      )}
      {node.kind === 'tabSound' && <ChooseTab node={node.id} />}
      {seen.map((it) => (
        <Row key={it.key} node={node} setting={it} />
      ))}
      {parent && <ShownOnGroup node={node} group={parent} />}
      <ClipSettings node={node} />
    </Stack>
  );
}

function PreviewSwitch({ node }: { node: FlowNode }) {
  const { store } = useSession();
  return (
    <Switch
      label="Preview"
      checked={!node.hidesPreview}
      onChange={(e) => {
        const hides = !e.currentTarget.checked;
        store.edit((it) => edits.change(it, node.id, { hidesPreview: hides || undefined }));
      }}
    />
  );
}

/** If the monitor that this window is on shows HDR now. The system decides that, not this page. */
function HdrState() {
  const isOn = useSyncExternalStore(
    (it) => {
      const media = hdrOf(window);
      media.addEventListener('change', it);
      return () => media.removeEventListener('change', it);
    },
    () => hdrOf(window).matches,
  );
  return (
    <Text size="small" tone="muted">
      {isOn
        ? 'This monitor shows HDR now.'
        : 'This monitor isn’t showing HDR now, so white is the brightest here. HDR is turned on in the ' +
          'display settings of your system.'}
    </Text>
  );
}

function ChooseTab({ node }: { node: number }) {
  const { sources } = useSession().engine;
  const isOn = useSlow(useCallback((it) => it.engine.sources.hearsTab(node), [node]));
  return (
    <Stack gap="medium">
      <Text size="small" tone="muted">
        {isOn ? 'Listening to a tab.' : 'Not listening to a tab yet.'}
      </Text>
      <Button onClick={() => void sources.chooseTab(node)}>{isOn ? 'Choose another tab' : 'Choose a tab'}</Button>
    </Stack>
  );
}

function isUsedByChart({ settings: s, inputs }: FlowNode, key: string): boolean {
  const type = CHARTS[Number(s.type)];
  const isTable = !!inputs[0];
  const is = (...list: (typeof CHARTS)[number][]) => list.includes(type);
  const hasRamp = is('Honeycomb', 'Contours', 'Horizon', 'Surface');
  switch (key) {
    case 'x':
    case 'y':
      return isTable && !is('Surface') && !(key === 'x' && is('Histogram', 'Gauge'));
    case 'series':
      return isTable && is('Bars', 'Stacked bars', 'Lines', 'Areas', 'Stream', 'Dots', 'Radar', 'Horizon');
    case 'sideways':
      return is('Bars', 'Stacked bars', 'Lollipops');
    case 'seconds':
      return !isTable;
    case 'range':
      return is(
        'Bars',
        'Stacked bars',
        'Lollipops',
        'Lines',
        'Areas',
        'Dots',
        'Histogram',
        'Violins',
        'Swarm',
        'Ridges',
        'Gauge',
        'Rings',
        'Radar',
      );
    case 'low':
      return s.range === 1 && !is('Rings', 'Radar') && isUsedByChart({ settings: s, inputs } as FlowNode, 'range');
    case 'high':
      return s.range === 1 && isUsedByChart({ settings: s, inputs } as FlowNode, 'range');
    case 'colors':
      return !hasRamp;
    case 'one':
    case 'two':
      return hasRamp || s.colors === 1;
    case 'turn':
    case 'tilt':
      return is('Surface');
    default:
      return true;
  }
}

/** Settings that do nothing for now aren't shown. */
function isUsed(node: FlowNode, it: Setting): boolean {
  const s = node.settings;
  if (node.kind === 'chart') return isUsedByChart(node, it.key);
  switch (`${node.kind}.${it.key}`) {
    case 'table.rows':
      return s.from === 0;
    case 'table.file':
      return s.from === 1;
    case 'table.url':
    case 'table.refresh':
      return s.from === 2;
    case 'words.font':
      return !s.file;
    case 'shapeCopies.rows':
      return s.how === 1;
    case 'shapeCopies.across':
    case 'shapeCopies.up':
      return s.how !== 2;
    case 'shapeCopies.radius':
    case 'shapeCopies.part':
      return s.how === 2;
    case 'shapeCopies.each':
    case 'shapeCopies.grow':
    case 'shapeCopies.fade':
      return s.how !== 1;
    case 'light.cone':
      return s.how === 1;
    case 'light.aimX':
    case 'light.aimY':
    case 'light.aimZ':
      return s.how !== 0;
    case 'light.reach':
    case 'light.bulb':
      return s.how !== 2;
    case 'light.x':
    case 'light.y':
    case 'light.z':
      return !node.inputs[0];
    case 'material.color':
      return !!s.own;
    case 'screen.bright':
    case 'record.bright':
      return !!s.hdr;
    case 'render.behind':
      return !!node.inputs[3];
    case 'render.shadowReach':
      return Number(s.shadows) > 0 || node.drives.some((d) => d.key === 'shadows');
    case 'render.fogFrom':
      return Number(s.fog) > 0 || node.drives.some((d) => d.key === 'fog');
    case 'render.mirrorAt':
      return !!s.mirrored;
    case 'route.travel':
      return !!node.inputs[1];
    case 'sweep.scale':
    case 'sweep.seed':
      return Number(s.uneven) > 0 || node.drives.some((d) => d.key === 'uneven');
    case 'scenes.angle':
      return s.how === 2 || s.how === 3;
    case 'scenes.order':
      return !!node.inputs[8];
    case 'frames.echoes':
    case 'frames.fade':
    case 'frames.mix':
      return s.how === 1;
    case 'frames.angle':
      return s.how === 2;
    case 'stamps.edge':
      return !!s.own;
    case 'stamps.zoom':
    case 'stamps.spin':
      return !!node.inputs[1];
    case 'stamps.lineColor':
    case 'stamps.lineOpacity':
      return Number(s.line) > 0 || node.drives.some((d) => d.key === 'line');
    case 'signalLine.line':
      return Number(s.how) < 3;
    case 'signalLine.gap':
      return Number(s.how) >= 3;
    case 'signalLine.long':
    case 'signalLine.both':
      return s.how !== 2;
    case 'distance.rings':
    case 'distance.move':
      return s.show === 2;
    case 'drift.width':
    case 'drift.depth':
      return !node.inputs[0];
    case 'drift.flow':
    case 'drift.tall':
      return !!node.inputs[1];
    case 'render.streaks':
      return !!node.inputs[2] && !!s.glow;
    case 'star.inside':
      return s.shape === 0;
    case 'shapes.thick':
      return s.shape === 2;
    case 'mix.amount':
      return s.how !== 2;
    case 'math.b':
    case 'logic.b':
      return !node.inputs[1];
    case 'warp.scale':
    case 'warp.speed':
      return s.how !== 0;
    case 'pointsFromTable.xFrom':
    case 'pointsFromTable.xTo':
    case 'pointsFromTable.yFrom':
    case 'pointsFromTable.yTo':
    case 'pointsFromTable.zFrom':
    case 'pointsFromTable.zTo':
      return s.range === 1;
    case 'slider.value':
      return false;
    case 'cells.width':
      return s.how !== 2;
    case 'cells.line':
      return s.how === 0;
    case 'tally.column':
      return s.how !== 0;
    case 'flat.sides':
      return Number(s.shape) > 1;
    case 'style.size':
      return s.how !== 3 && s.how !== 6;
    case 'style.steps':
      return s.how === 3;
    case 'grid.height':
      return s.stand === 1 || Number(s.layers) > 1;
    case 'grid.raise':
    case 'grid.past':
      return !!node.inputs[0];
    default:
      return true;
  }
}

function Row({ node, setting }: { node: FlowNode; setting: Setting }) {
  const session = useSession();
  const { store } = session;
  const value = node.settings[setting.key] ?? setting.value;
  const change = (to: SettingValue) =>
    store.edit((it) => edits.set(it, node.id, setting.key, to), `${node.id}.${setting.key}`);
  if (setting.kind === 'number' && setting.isFixed) {
    return (
      <Range
        label={setting.label}
        helpText={setting.help}
        editable
        value={Number(value)}
        min={setting.min}
        max={setting.max}
        step={setting.step}
        format={(n) => String(Number(n.toFixed(3)))}
        onValueChange={change}
      />
    );
  }
  if (setting.kind === 'number') return <NumberRow node={node} setting={setting} value={Number(value)} />;
  if (setting.kind === 'toggle')
    return (
      <Switch
        label={setting.label}
        helpText={setting.help}
        checked={Boolean(value)}
        onChange={(e) => change(e.currentTarget.checked ? 1 : 0)}
      />
    );
  if (setting.kind === 'choice') {
    return (
      <Select
        label={setting.label}
        helpText={setting.help}
        value={String(value)}
        onChange={(e) => change(Number(e.target.value))}
      >
        {setting.options.map((it, i) => (
          <option key={it} value={i}>
            {it}
          </option>
        ))}
      </Select>
    );
  }
  if (setting.kind === 'color')
    return (
      <ColorPicker
        label={setting.label}
        swatches={SWATCHES}
        value={hex(value as number[])}
        onChange={(to) => change(rgb(to))}
      />
    );
  if (setting.kind === 'code' && hasWgsl(node.kind))
    return <CodeRow node={node} kind={node.kind} setting={setting} value={String(value)} onChange={change} />;
  if (setting.kind === 'code') {
    return (
      <Textarea
        label={setting.label}
        helpText={setting.help}
        rows={setting.key === 'code' ? 12 : 4}
        spellCheck={false}
        className={setting.key === 'text' ? undefined : styles.code}
        value={String(value)}
        onChange={(e) => change(e.target.value)}
      />
    );
  }
  if (setting.kind === 'column') return <ColumnRow node={node} setting={setting} value={String(value)} />;
  if (setting.kind === 'file') {
    return (
      <Stack gap="xSmall">
        <Text size="small" as="span">
          {setting.label}
        </Text>
        <FileButton accept={setting.accept} onFiles={([file]) => void addFile(store, node.id, file)}>
          {value ? 'Choose another file' : 'Choose a file'}
        </FileButton>
        {value && (
          <Text size="small" tone="muted" lines={1}>
            {String(value).replace(/^.*\//, '')}
          </Text>
        )}
      </Stack>
    );
  }
  return (
    <Input
      label={setting.label}
      helpText={setting.help}
      value={String(value)}
      onChange={(e) => change(e.target.value)}
    />
  );
}

/** The box for code while the editor loads, and if it can't, such as without a network. */
const PlainCode = ({ label, value, onChange }: CodeEditorProps) => (
  <Textarea
    aria-label={label}
    rows={16}
    spellCheck={false}
    className={styles.code}
    value={value}
    onChange={(e) => onChange(e.target.value)}
  />
);
const CodeEditor = lazy(() => import('./CodeEditor.tsx').catch(() => ({ default: PlainCode })));

function CodeRow({
  node,
  kind,
  setting,
  value,
  onChange,
}: {
  node: FlowNode;
  kind: WgslKind;
  setting: Setting;
  value: string;
  onChange(to: string): void;
}) {
  const it = { kind, label: setting.label, value, problem: useProblem(node.id), onChange };
  return (
    <FormField label={setting.label} helpText={setting.help}>
      <div>
        <Suspense fallback={<PlainCode {...it} />}>
          <CodeEditor {...it} />
        </Suspense>
      </div>
    </FormField>
  );
}
const SWATCHES = ['#ffffff', '#05070d', '#ff5d73', '#ffc53d', '#7be0a0', '#4cc9f0', '#b18cff'];

/** The names of the columns that come in, to pick one. */
function ColumnRow({ node, setting, value }: { node: FlowNode; setting: Setting; value: string }) {
  const { store } = useSession();
  const from = node.inputs[0];
  const names = useSlow(
    useCallback((it) => (from ? (it.engine.names(from.node, from.output).split('\x1e')[0] ?? '') : ''), [from]),
  );
  const options = [...new Set([value, ...names.split('\x1f')])].filter(Boolean).map((it) => ({ value: it, label: it }));
  return (
    <Combobox
      label={setting.label}
      helpText={setting.help}
      options={options}
      value={value}
      placeholder="Pick a column"
      onChange={(to) => store.edit((it) => edits.set(it, node.id, setting.key, String(to ?? '')))}
    />
  );
}

function NumberRow({
  node,
  setting,
  value,
}: {
  node: FlowNode;
  setting: Extract<Setting, { kind: 'number' }>;
  value: number;
}) {
  const session = useSession();
  const { store } = session;
  const { key } = setting;
  const drive = node.drives.find((it) => it.key === key);
  const keys = node.keys[key];
  const change = (to: number) =>
    store.edit((it) => {
      const next = edits.set(it, node.id, key, to);
      // With keys, a new value is a key where the timeline is.
      return keys
        ? edits.setKey(next, node.id, key, {
            time: Number(session.time.toFixed(2)),
            value: to,
            ease: keys.at(-1)?.ease ?? 'smooth',
          })
        : next;
    }, `${node.id}.${key}`);
  const slot = slotOf(kindOf(node), key);
  const now = useSlow(useCallback((it) => Number(it.engine.setting(node.id, slot).toPrecision(3)), [node.id, slot]));
  return (
    <div className={styles.number}>
      <Range
        label={setting.label}
        helpText={setting.help}
        editable
        value={keys ? Math.min(setting.max, Math.max(setting.min, drive ? value : now)) : value}
        min={setting.min}
        max={setting.max}
        step={setting.step}
        format={(n) => String(Number(n.toFixed(3)))}
        onValueChange={change}
      />
      <div className={styles.actions}>
        {drive && (
          <Text size="xSmall" tone="muted" numeric as="span">
            now {now}
          </Text>
        )}
        <Tooltip content={keys ? 'Add a key here' : 'Move it on the timeline'}>
          <Button
            size="small"
            variant="neutral"
            circle
            aria-label={`${setting.label}: add a key`}
            className={keys ? styles.on : undefined}
            onClick={() =>
              store.edit((it) =>
                edits.setKey(it, node.id, key, {
                  time: Number(session.time.toFixed(2)),
                  value: keys ? now : value,
                  ease: 'smooth',
                }),
              )
            }
          >
            <DiamondIcon />
          </Button>
        </Tooltip>
        {!drive && <DriveButton node={node} setting={setting} />}
      </div>
      {drive && <DriveRow node={node} drive={drive} setting={setting} />}
    </div>
  );
}

/** Signals that can drive a node's settings without going in a circle. */
export function signalsFor(flow: ReturnType<typeof edits.byId>, id: number) {
  return [...flow.values()].flatMap((it) =>
    kindOf(it).outputs.flatMap((port, output) =>
      outputType(flow, { node: it.id, output }) === 'signal' && !dependsOn(flow, it.id, id)
        ? [{ node: it.id, output, label: kindOf(it).outputs.length > 1 ? `${nameOf(it)}: ${port.name}` : nameOf(it) }]
        : [],
    ),
  );
}

function DriveButton({ node, setting }: { node: FlowNode; setting: Setting }) {
  const { store } = useSession();
  const flow = useStore(store, (it) => it.flow);
  const first = () => signalsFor(edits.byId(flow), node.id)[0];
  return (
    <Tooltip content="Drive it with a signal">
      <Button
        size="small"
        variant="neutral"
        circle
        aria-label={`${setting.label}: drive it`}
        onClick={() => {
          const from = first();
          if (from)
            return store.edit((it) =>
              edits.drive(it, node.id, edits.driveFor(node, setting.key, { node: from.node, output: from.output })),
            );
          // With no signal to pick, it starts with a wave.
          store.edit((it) => {
            const [next, id] = edits.add(it, 'wave', node.x - edits.WIDTH - 84, node.y, node.within);
            return edits.drive(next, node.id, edits.driveFor(node, setting.key, { node: id, output: 0 }));
          });
        }}
      >
        <LinkIcon />
      </Button>
    </Tooltip>
  );
}

function DriveRow({
  node,
  drive,
  setting,
}: {
  node: FlowNode;
  drive: Drive;
  setting: Extract<Setting, { kind: 'number' }>;
}) {
  const { store } = useSession();
  const flow = useStore(store, (it) => it.flow);
  const nodes = edits.byId(flow);
  const signals = signalsFor(nodes, node.id);
  const names = useSlow(
    useCallback((it) => it.engine.names(drive.from.node, drive.from.output), [drive.from.node, drive.from.output]),
  ).split('\n');
  const change = (to: Partial<Drive>) =>
    store.edit((it) => edits.drive(it, node.id, { ...drive, ...to }), `${node.id}.${drive.key}.drive`);
  const reach = Math.max(setting.max - setting.min, setting.step);
  return (
    <Stack gap="medium" className={styles.drive}>
      <Stack direction="row" gap="small" align="end">
        <Select
          size="small"
          label="Driven by"
          value={`${drive.from.node}.${drive.from.output}`}
          onChange={(e) => {
            const [id, output] = e.target.value.split('.').map(Number);
            change({ from: { node: id, output }, channel: 0 });
          }}
        >
          {signals.map((it) => (
            <option key={`${it.node}.${it.output}`} value={`${it.node}.${it.output}`}>
              {it.label}
            </option>
          ))}
        </Select>
        <Button
          size="small"
          variant="neutral"
          circle
          aria-label="Stop driving it"
          onClick={() => store.edit((it) => edits.undrive(it, node.id, drive.key, drive.part))}
        >
          <CloseIcon />
        </Button>
      </Stack>
      {names.length > 1 && (
        <Select
          size="small"
          label="Channel"
          value={drive.channel}
          onChange={(e) => change({ channel: Number(e.target.value) })}
        >
          {names.map((it, i) => (
            <option key={i} value={i}>
              {it}
            </option>
          ))}
        </Select>
      )}
      <Range
        label="Times"
        editable
        value={drive.amount}
        min={-reach}
        max={reach}
        step={setting.step}
        format={(n) => String(Number(n.toFixed(3)))}
        onValueChange={(amount) => change({ amount })}
      />
    </Stack>
  );
}

/** The tempo as somebody taps it. */
function TapTempo({ node }: { node: FlowNode }) {
  const { store } = useSession();
  const taps = useRef<number[]>([]);
  return (
    <Button
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const now = e.timeStamp;
        const last = taps.current.at(-1);
        // After a while, it is another song.
        taps.current = last !== undefined && now - last < 2000 ? [...taps.current, now].slice(-9) : [now];
        const all = taps.current;
        if (all.length < 3) return;
        const tempo = 60_000 / ((now - all[0]) / (all.length - 1));
        store.edit(
          (it) => edits.set(it, node.id, 'tempo', Number(Math.min(240, Math.max(20, tempo)).toFixed(1))),
          `${node.id}.tap`,
        );
      }}
    >
      Tap the tempo
    </Button>
  );
}

function ClipSettings({ node }: { node: FlowNode }) {
  const { store } = useSession();
  const length = useStore(store, (it) => it.flow.length);
  if (!node.clip)
    return (
      <div>
        <Button
          size="small"
          dashed
          onClick={() => store.edit((it) => edits.change(it, node.id, { clip: [0, Number((length / 2).toFixed(2))] }))}
        >
          Only run for a part of the timeline
        </Button>
      </div>
    );
  const [start, end] = node.clip;
  const set = (clip: [number, number]) => store.edit((it) => edits.change(it, node.id, { clip }));
  return (
    <Stack gap="medium">
      <Heading level={3} size="small">
        Clip
      </Heading>
      <NumberInput
        size="small"
        label="Starts at"
        value={start}
        min={0}
        max={end}
        step={0.1}
        onChange={(to) => set([to, end])}
      />
      <NumberInput
        size="small"
        label="Ends at"
        value={end}
        min={start}
        max={length}
        step={0.1}
        onChange={(to) => set([start, to])}
      />
      <div>
        <Button size="small" onClick={() => store.edit((it) => edits.change(it, node.id, { clip: undefined }))}>
          Always run
        </Button>
      </div>
    </Stack>
  );
}

function ShownOnGroup({ node, group }: { node: FlowNode; group: FlowNode }) {
  const { store } = useSession();
  const kind = kindOf(node);
  const shows = group.shows;
  const toggle = (side: 'inputs' | 'outputs' | 'settings', which: number | string) =>
    store.edit((it) => edits.toggleShown(it, group.id, side, node.id, which));
  return (
    <Stack gap="medium">
      <Heading level={3} size="small">
        Show on {nameOf(group)}
      </Heading>
      {kind.inputs.map((it, i) => (
        <Switch
          size="small"
          key={`i${i}`}
          label={`Input: ${it.name}`}
          checked={!!shows?.inputs.some((s) => s.node === node.id && s.input === i)}
          onChange={() => toggle('inputs', i)}
        />
      ))}
      {kind.outputs.map((it, i) => (
        <Switch
          size="small"
          key={`o${i}`}
          label={`Output: ${it.name}`}
          checked={!!shows?.outputs.some((s) => s.node === node.id && s.output === i)}
          onChange={() => toggle('outputs', i)}
        />
      ))}
      {kind.settings.map((it) => (
        <Switch
          size="small"
          key={it.key}
          label={it.label}
          checked={!!shows?.settings.some((s) => s.node === node.id && s.key === it.key)}
          onChange={() => toggle('settings', it.key)}
        />
      ))}
    </Stack>
  );
}

function GroupSettings({ node }: { node: FlowNode }) {
  const { store } = useSession();
  const flow = useStore(store, (it) => it.flow);
  const nodes = edits.byId(flow);
  const repeats = node.kind === REPEAT;
  const types = new Set((node.shows?.outputs ?? []).map((it) => outputType(nodes, it)));
  const inside = edits.withInside(flow, [node.id]);
  const isUsed = (key: string) =>
    key === 'blend' ? types.has('image') || types.has('shape') : key === 'signals' ? types.has('signal') : true;
  const differs =
    Number(node.settings.later) !== 0 || flow.nodes.some((it) => it.kind === 'whichCopy' && inside.has(it.id));
  return (
    <Stack gap="xLarge" className={styles.panel}>
      <Title node={node} />
      <div>
        <Button onClick={() => store.enter(node.id)}>{repeats ? 'Open it' : 'Open the group'}</Button>
      </div>
      {kindOf(node)
        .settings.filter((it) => isUsed(it.key))
        .map((it) => (
          <Row key={it.key} node={node} setting={it} />
        ))}
      {repeats && !differs && (
        <Stack gap="medium">
          <Text tone="muted" size="small">
            All copies are the same for now. A Which copy node inside can drive settings, so that each one differs.
          </Text>
          <div>
            <Button
              onClick={() => {
                store.edit((it) => edits.add(it, 'whichCopy', ...edits.leftOf(it, node.id), node.id)[0]);
                store.enter(node.id);
              }}
            >
              Add a Which copy node
            </Button>
          </div>
        </Stack>
      )}
      {node.shows?.settings.map(({ node: id, key }) => {
        const inner = nodes.get(id);
        const setting = inner && kindOf(inner).settings.find((it) => it.key === key);
        return inner && setting ? (
          <Row
            key={`${id}.${key}`}
            node={inner}
            setting={{ ...setting, label: `${nameOf(inner)}: ${setting.label}` }}
          />
        ) : null;
      })}
      {!node.shows?.settings.length && (
        <Text tone="muted" size="small">
          Open the group and select a node to pick settings to show here too.
        </Text>
      )}
    </Stack>
  );
}

/** Only numbers can be driven. */
export const drivable = (node: FlowNode) => kindOf(node).settings.filter((it) => it.kind === 'number' && !it.isFixed);

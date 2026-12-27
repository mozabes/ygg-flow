/** One setting, as whatever it is changed with. */
import {
  Button,
  Combobox,
  ColorPicker,
  DiamondIcon,
  FileButton,
  FormField,
  Input,
  Range,
  Select,
  Stack,
  Switch,
  Text,
  Textarea,
  Tooltip,
} from '@mozabes/ygg-ui';
import { Suspense, lazy, useCallback } from 'react';
import { hex, rgb, slotOf, type Setting } from '../../../nodes/catalog.ts';
import * as edits from '../../flow/edits.ts';
import { kindOf, type FlowNode, type SettingValue } from '../../flow/types.ts';
import type { CodeEditorProps } from './CodeEditor.tsx';
import { hasWgsl, type WgslKind } from './codeKinds.ts';
import { addFile } from '../files.ts';
import { useProblem, useSession, useSlow } from '../session.ts';
import { DriveButton, DriveRow } from './Drive.tsx';
import styles from './Inspector.module.css';

export function Row({ node, setting }: { node: FlowNode; setting: Setting }) {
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

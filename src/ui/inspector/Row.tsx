/** One setting, as whatever it is changed with. */
import {
  Button,
  Combobox,
  ColorPicker,
  DiamondIcon,
  FileButton,
  Input,
  Popover,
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
import type { Store } from '../../flow/store.ts';
import { DriveButton, DriveRow } from './Drive.tsx';
import { NumberField } from './panel/NumberField.tsx';
import { SettingRow } from './panel/SettingRow.tsx';
import styles from './Inspector.module.css';

/** How to go back to what a setting is at first, if it isn't that now. What somebody wrote or chose stays. */
export function backOf(node: FlowNode, setting: Setting, store: Store) {
  if (['text', 'code', 'column', 'file'].includes(setting.kind) || node.keys[setting.key]) return undefined;
  const value = node.settings[setting.key] ?? setting.value;
  if (String(value) === String(setting.value)) return undefined;
  const to =
    setting.kind === 'choice'
      ? setting.options[setting.value]
      : setting.kind === 'toggle'
        ? ['off', 'on'][setting.value]
        : setting.kind === 'color'
          ? hex(setting.value)
          : String(setting.value);
  return { to, run: () => store.edit((it) => edits.set(it, node.id, setting.key, setting.value)) };
}

export function Row({ node, setting }: { node: FlowNode; setting: Setting }) {
  const { store } = useSession();
  const value = node.settings[setting.key] ?? setting.value;
  const change = (to: SettingValue) =>
    store.edit((it) => edits.set(it, node.id, setting.key, to), `${node.id}.${setting.key}`);
  const line = { label: setting.label, help: setting.help, back: backOf(node, setting, store) };
  switch (setting.kind) {
    case 'number':
      if (!setting.isFixed) return <NumberRow node={node} setting={setting} value={Number(value)} />;
      return (
        <SettingRow {...line}>
          {(labelId) => (
            <NumberField
              labelId={labelId}
              value={Number(value)}
              first={setting.value}
              min={setting.min}
              max={setting.max}
              step={setting.step}
              onChange={change}
            />
          )}
        </SettingRow>
      );
    case 'toggle':
      return (
        <SettingRow {...line}>
          {(labelId) => (
            <Switch
              aria-labelledby={labelId}
              checked={Boolean(value)}
              onChange={(e) => change(e.currentTarget.checked ? 1 : 0)}
            />
          )}
        </SettingRow>
      );
    case 'choice':
      return (
        <SettingRow {...line}>
          {(labelId) => (
            <Select
              size="small"
              aria-labelledby={labelId}
              value={String(value)}
              onChange={(e) => change(Number(e.target.value))}
            >
              {setting.options.map((it, i) => (
                <option key={it} value={i}>
                  {it}
                </option>
              ))}
            </Select>
          )}
        </SettingRow>
      );
    case 'color':
      return (
        <SettingRow {...line}>
          {() => <ColorField label={setting.label} value={hex(value as number[])} onChange={(to) => change(rgb(to))} />}
        </SettingRow>
      );
    case 'code':
      if (hasWgsl(node.kind))
        return <CodeRow node={node} kind={node.kind} setting={setting} value={String(value)} onChange={change} />;
      return (
        <SettingRow {...line} isTall>
          {(labelId) => (
            <Textarea
              aria-labelledby={labelId}
              rows={setting.key === 'code' ? 12 : 4}
              spellCheck={false}
              className={setting.key === 'text' ? undefined : styles.code}
              value={String(value)}
              onChange={(e) => change(e.target.value)}
            />
          )}
        </SettingRow>
      );
    case 'column':
      return <ColumnRow node={node} setting={setting} value={String(value)} />;
    case 'file':
      return (
        <SettingRow {...line}>
          {() => (
            <Stack gap="xSmall">
              <FileButton
                size="small"
                block
                accept={setting.accept}
                onFiles={([file]) => void addFile(store, node.id, file)}
              >
                {value ? 'Choose another file' : 'Choose a file'}
              </FileButton>
              {value && (
                <Text size="small" tone="muted" lines={1}>
                  {String(value).replace(/^.*\//, '')}
                </Text>
              )}
            </Stack>
          )}
        </SettingRow>
      );
    default:
      return (
        <SettingRow {...line}>
          {(labelId) => (
            <Input
              size="small"
              aria-labelledby={labelId}
              value={String(value)}
              onChange={(e) => change(e.target.value)}
            />
          )}
        </SettingRow>
      );
  }
}

/** The color and its number, which open the rest. */
const ColorField = ({ label, value, onChange }: { label: string; value: string; onChange(to: string): void }) => (
  <div className={styles.colorRow}>
    <Popover
      placement="bottom-end"
      trigger={
        <Button size="small" block aria-label={`${label}, ${value}`} className={styles.color}>
          <i style={{ background: value }} />
          {value}
        </Button>
      }
    >
      <ColorPicker aria-label={label} swatches={SWATCHES} value={value} onChange={onChange} />
    </Popover>
  </div>
);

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
    <SettingRow label={setting.label} help={setting.help} isTall>
      {() => (
        <Suspense fallback={<PlainCode {...it} />}>
          <CodeEditor {...it} />
        </Suspense>
      )}
    </SettingRow>
  );
}
const SWATCHES = ['#ffffff', '#05070d', '#ff5d73', '#ffc53d', '#7be0a0', '#4cc9f0', '#b18cff'];

/** The names of the columns that come in, to pick one. */
function ColumnRow({ node, setting, value }: { node: FlowNode; setting: Setting; value: string }) {
  const { store } = useSession();
  const from = node.inputs[0];
  const names = useSlow(useCallback((it) => (from ? it.names(from.node, from.output).split('\x1e')[0] : ''), [from]));
  const options = [...new Set([value, ...names.split('\x1f')])].filter(Boolean).map((it) => ({ value: it, label: it }));
  return (
    <SettingRow label={setting.label} help={setting.help}>
      {(labelId) => (
        <Combobox
          size="small"
          aria-labelledby={labelId}
          options={options}
          value={value}
          placeholder="Pick a column"
          onChange={(to) => store.edit((it) => edits.set(it, node.id, setting.key, String(to ?? '')))}
        />
      )}
    </SettingRow>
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
  const now = useSlow(
    useCallback((it) => Number((it.setting(node.id, slot) ?? value).toPrecision(3)), [node.id, slot, value]),
  );
  return (
    <div className={styles.driven}>
      <SettingRow
        label={setting.label}
        help={setting.help}
        back={backOf(node, setting, store)}
        actions={
          <>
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
            <DriveButton node={node} setting={setting} drive={drive} />
          </>
        }
      >
        {(labelId) => (
          <NumberField
            labelId={labelId}
            value={keys && !drive ? Math.min(setting.max, Math.max(setting.min, now)) : value}
            now={now}
            first={setting.value}
            min={setting.min}
            max={setting.max}
            step={setting.step}
            onChange={change}
          />
        )}
      </SettingRow>
      {drive && <DriveRow node={node} drive={drive} setting={setting} now={now} />}
    </div>
  );
}

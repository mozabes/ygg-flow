/** Letting a signal move a setting. */
import { Button, LinkIcon, Select, Text, Tooltip } from '@mozabes/ygg-ui';
import { useCallback } from 'react';
import type { Setting } from '../../../nodes/catalog.ts';
import * as edits from '../../flow/edits.ts';
import { useStore } from '../../flow/store.ts';
import { dependsOn, kindOf, nameOf, outputType, type Drive, type FlowNode } from '../../flow/types.ts';
import { useSession, useSlow } from '../session.ts';
import { NumberField } from './panel/NumberField.tsx';
import { SettingRow } from './panel/SettingRow.tsx';
import styles from './Inspector.module.css';

/** Only numbers can be driven. */
export const drivable = (node: FlowNode) => kindOf(node).settings.filter((it) => it.kind === 'number' && !it.isFixed);

/** Signals that can drive a node's settings without going in a circle. */
function signalsFor(flow: ReturnType<typeof edits.byId>, id: number) {
  return [...flow.values()].flatMap((it) =>
    kindOf(it).outputs.flatMap((port, output) =>
      outputType(flow, { node: it.id, output }) === 'signal' && !dependsOn(flow, it.id, id)
        ? [{ node: it.id, output, label: kindOf(it).outputs.length > 1 ? `${nameOf(it)}: ${port.name}` : nameOf(it) }]
        : [],
    ),
  );
}

/** Starts to drive a setting, or stops it. */
export function DriveButton({ node, setting, drive }: { node: FlowNode; setting: Setting; drive?: Drive }) {
  const { store } = useSession();
  const flow = useStore(store, (it) => it.flow);
  const first = () => signalsFor(edits.byId(flow), node.id)[0];
  return (
    <Tooltip content={drive ? 'Stop driving it' : 'Drive it with a signal'}>
      <Button
        size="small"
        variant="neutral"
        circle
        aria-label={`${setting.label}: ${drive ? 'stop driving it' : 'drive it'}`}
        className={drive ? styles.on : undefined}
        onClick={() => {
          if (drive) return store.edit((it) => edits.undrive(it, node.id, drive.key, drive.part));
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

export function DriveRow({
  node,
  drive,
  setting,
  now,
}: {
  node: FlowNode;
  drive: Drive;
  setting: Extract<Setting, { kind: 'number' }>;
  /** What the setting is with the signal. */
  now: number;
}) {
  const { store } = useSession();
  const flow = useStore(store, (it) => it.flow);
  const nodes = edits.byId(flow);
  const signals = signalsFor(nodes, node.id);
  const names = useSlow(
    useCallback((it) => it.names(drive.from.node, drive.from.output), [drive.from.node, drive.from.output]),
  ).split('\n');
  const change = (to: Partial<Drive>) =>
    store.edit((it) => edits.drive(it, node.id, { ...drive, ...to }), `${node.id}.${drive.key}.drive`);
  const reach = Math.max(setting.max - setting.min, setting.step);
  return (
    <div className={styles.drive}>
      <SettingRow label="Driven by">
        {(labelId) => (
          <Select
            size="small"
            aria-labelledby={labelId}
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
        )}
      </SettingRow>
      {names.length > 1 && (
        <SettingRow label="Channel">
          {(labelId) => (
            <Select
              size="small"
              aria-labelledby={labelId}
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
        </SettingRow>
      )}
      <SettingRow
        label="Times"
        actions={
          <Tooltip content="What it is now">
            <Text size="xSmall" tone="muted" numeric as="span">
              {now}
            </Text>
          </Tooltip>
        }
      >
        {(labelId) => (
          <NumberField
            labelId={labelId}
            value={drive.amount}
            first={1}
            min={-reach}
            max={reach}
            step={setting.step}
            onChange={(amount) => change({ amount })}
          />
        )}
      </SettingRow>
    </div>
  );
}

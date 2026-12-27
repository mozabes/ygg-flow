/** Letting a signal move a setting. */
import { Button, CloseIcon, LinkIcon, Range, Select, Stack, Tooltip } from '@mozabes/ygg-ui';
import { useCallback } from 'react';
import type { Setting } from '../../../nodes/catalog.ts';
import * as edits from '../../flow/edits.ts';
import { useStore } from '../../flow/store.ts';
import { dependsOn, kindOf, nameOf, outputType, type Drive, type FlowNode } from '../../flow/types.ts';
import { useSession, useSlow } from '../session.ts';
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

export function DriveButton({ node, setting }: { node: FlowNode; setting: Setting }) {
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

export function DriveRow({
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

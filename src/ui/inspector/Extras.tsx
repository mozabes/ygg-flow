/** What some nodes have above their settings, and what any node can have below them. */
import { Button, Heading, Stack, Switch, Text } from '@mozabes/ygg-ui';
import { useCallback, useRef, useSyncExternalStore } from 'react';
import { hdrOf } from '../../engine/hdr.ts';
import * as edits from '../../flow/edits.ts';
import { useStore } from '../../flow/store.ts';
import { kindOf, nameOf, type FlowNode } from '../../flow/types.ts';
import { useSession, useSlow } from '../session.ts';
import { NumberField } from './panel/NumberField.tsx';
import { SettingRow } from './panel/SettingRow.tsx';

/** If the monitor that this window is on shows HDR now. The system decides that, not this page. */
export function HdrState() {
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

export function ChooseTab({ node }: { node: number }) {
  const { engine } = useSession();
  const isOn = useSlow(useCallback((it) => it.engine.sound.hearsTab(node), [node]));
  return (
    <Stack gap="medium">
      <Text size="small" tone="muted">
        {isOn ? 'Listening to a tab.' : 'Not listening to a tab yet.'}
      </Text>
      <Button onClick={() => void engine.chooseTab(node)}>{isOn ? 'Choose another tab' : 'Choose a tab'}</Button>
    </Stack>
  );
}

/** The tempo as somebody taps it. */
export function TapTempo({ node }: { node: FlowNode }) {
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

export function ClipSettings({ node }: { node: FlowNode }) {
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
  const time = { first: 1, step: 0.1 };
  const set = (clip: [number, number]) => store.edit((it) => edits.change(it, node.id, { clip }), `${node.id}.clip`);
  return (
    <Stack gap="medium">
      <Heading level={3} size="small">
        Clip
      </Heading>
      <SettingRow label="Starts at">
        {(labelId) => (
          <NumberField labelId={labelId} {...time} value={start} min={0} max={end} onChange={(to) => set([to, end])} />
        )}
      </SettingRow>
      <SettingRow label="Ends at">
        {(labelId) => (
          <NumberField
            labelId={labelId}
            {...time}
            value={end}
            min={start}
            max={length}
            onChange={(to) => set([start, to])}
          />
        )}
      </SettingRow>
      <div>
        <Button size="small" onClick={() => store.edit((it) => edits.change(it, node.id, { clip: undefined }))}>
          Always run
        </Button>
      </div>
    </Stack>
  );
}

export function ShownOnGroup({ node, group }: { node: FlowNode; group: FlowNode }) {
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

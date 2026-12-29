import { Button, EditableText, Heading, SearchInput, Stack, Switch, Text } from '@mozabes/ygg-ui';
import { useState } from 'react';
import type { Setting } from '../../../nodes/catalog.ts';
import * as edits from '../../flow/edits.ts';
import { useStore } from '../../flow/store.ts';
import { REPEAT, isFold, kindOf, nameOf, outputType, type FlowNode } from '../../flow/types.ts';
import { CONTROLS, Control, SceneButtons } from '../Controls.tsx';
import { Preview } from '../Preview.tsx';
import { useProblem, useSession } from '../session.ts';
import { ChooseTab, ClipSettings, HdrState, ShownOnGroup, TapTempo } from './Extras.tsx';
import { ProjectSettings } from './ProjectSettings.tsx';
import { groupOf, groupsOf } from './groups.ts';
import { SettingGroup } from './panel/SettingGroup.tsx';
import { Row, backOf } from './Row.tsx';
import { isUsed } from './used.ts';
import styles from './Inspector.module.css';
import panel from './panel/Panel.module.css';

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
  const seen = kind.settings.filter((it) => isUsed(node, it.key));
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
        <Button onClick={() => void session.engine.films.choose(node.id)}>Choose a window</Button>
      )}
      {node.kind === 'tabSound' && <ChooseTab node={node.id} />}
      {seen.length > 0 && <Settings node={node} settings={seen} />}
      {parent && <ShownOnGroup node={node} group={parent} />}
      <ClipSettings node={node} />
    </Stack>
  );
}

/** A search box is only of use for a long list. */
const MANY = 10;

/** The settings of a node, in groups if it has many. */
function Settings({ node, settings }: { node: FlowNode; settings: Setting[] }) {
  const { store } = useSession();
  const [asked, setAsked] = useState('');
  const words = asked.trim().toLowerCase();
  const row = (it: Setting) => <Row key={it.key} node={node} setting={it} />;
  const inGroup = (group?: string) => settings.filter((it) => groupOf(node.kind, it.key) === group);
  const found = settings.filter((it) =>
    `${it.label} ${groupOf(node.kind, it.key) ?? ''}`.toLowerCase().includes(words),
  );
  const loose = inGroup();
  return (
    <div className={panel.rows}>
      {settings.length > MANY && (
        <SearchInput
          size="small"
          aria-label="Find a setting"
          placeholder="Find a setting"
          value={asked}
          onChange={(e) => setAsked(e.target.value)}
          className={styles.find}
        />
      )}
      {words ? (
        found.length > 0 ? (
          found.map(row)
        ) : (
          <Text size="small" tone="muted">
            No setting has that name.
          </Text>
        )
      ) : (
        <>
          {loose.map(row)}
          <div>
            {groupsOf(node.kind).map((title) => {
              const all = inGroup(title);
              return (
                all.length > 0 && (
                  <SettingGroup
                    key={title}
                    id={`${node.kind}.${title}`}
                    title={title}
                    changed={all.filter((it) => backOf(node, it, store)).length}
                  >
                    {all.map(row)}
                  </SettingGroup>
                )
              );
            })}
          </div>
        </>
      )}
    </div>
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
  const own = kindOf(node).settings.filter((it) => isUsed(it.key));
  return (
    <Stack gap="xLarge" className={styles.panel}>
      <Title node={node} />
      <div>
        <Button onClick={() => store.enter(node.id)}>{repeats ? 'Open it' : 'Open the group'}</Button>
      </div>
      {own.length > 0 && (
        <div className={panel.rows}>
          {own.map((it) => (
            <Row key={it.key} node={node} setting={it} />
          ))}
        </div>
      )}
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
      {!!node.shows?.settings.length && (
        <div className={panel.rows}>
          {node.shows.settings.map(({ node: id, key }) => {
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
        </div>
      )}
      {!node.shows?.settings.length && (
        <Text tone="muted" size="small">
          Open the group and select a node to pick settings to show here too.
        </Text>
      )}
    </Stack>
  );
}

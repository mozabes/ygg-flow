import { DescriptionList, Dialog, Grid, Heading, MediaTile, Stack } from '@mozabes/ygg-ui';
import { SECTIONS, type Example } from './files.ts';
import styles from './App.module.css';

interface Props {
  open: boolean;
  onClose(): void;
}

export function ExamplesDialog({
  examples,
  onChoose,
  ...props
}: Props & { examples: Example[]; onChoose(file: string): void }) {
  const named = (name: string) => examples.find((it) => it.file === `${name}.yggf`) ?? [];
  return (
    <Dialog {...props} label="Examples" className={styles.examples}>
      <Stack gap="3xLarge">
        {SECTIONS.map((section, i) => (
          <Stack key={section.name} as="section" gap="large">
            <Heading level={3} size="medium">
              {section.name}
            </Heading>
            <Grid minColumnWidth={i ? '15rem' : '22rem'} gap="xLarge">
              {section.examples.flatMap(named).map((it) => (
                <MediaTile
                  key={it.file}
                  ratio={16 / 9}
                  src={it.picture && `./examples/${it.picture}`}
                  title={it.name}
                  subtitle={it.about}
                  onClick={() => onChoose(it.file)}
                />
              ))}
            </Grid>
          </Stack>
        ))}
      </Stack>
    </Dialog>
  );
}

const KEYS = [
  ['Double-click, Tab', 'Add a node'],
  ['Arrows', 'Go to the next node on that side'],
  ['Enter', 'Open the group that is selected'],
  ['Drag a port', 'Make a wire. On empty space, it asks what to add'],
  ['Signal onto a node', 'Drive one of its settings'],
  ['Double-click a wire', 'Delete it'],
  ['Shift + drag', 'Select several'],
  ['Alt + drag a preview', 'Turn points and meshes'],
  ['Space', 'Play or pause'],
  ['Home', 'Back to the start'],
  ['F', 'Show on the whole screen'],
  ['H', 'Fit the graph'],
  ['[   ]   T', 'Open or close the library, the settings, and the timeline'],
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
export function KeysDialog(props: Props) {
  return (
    <Dialog {...props} label="Keys">
      <DescriptionList items={KEYS.map(([term, description]) => ({ term, description }))} />
    </Dialog>
  );
}

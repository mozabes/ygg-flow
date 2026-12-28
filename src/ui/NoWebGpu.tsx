import { Button, Grid, Heading, MediaTile, Stack, Text } from '@mozabes/ygg-ui';
import { useEffect, useState } from 'react';
import { Credits } from '../Credits.tsx';
import { SECTIONS, examples, type Example } from './files.ts';
import styles from './NoWebGpu.module.css';

const BROWSERS: [name: string, where: string][] = [
  ['Chrome and Edge', 'Version 113 or newer on Windows and Mac, and Chrome 121 or newer on Android 12 and up.'],
  ['Safari', 'Version 26 or newer, on a Mac, an iPhone, or an iPad.'],
  ['Firefox', 'Version 141 or newer on Windows, and 145 or newer on a Mac with Apple’s own chip.'],
  ['On Linux', 'A recent Chrome. It may need chrome://flags/#enable-unsafe-webgpu turned on.'],
];

/** In place of the editor, where a browser can't draw it: why, what would help, and what there is to see. */
export function NoWebGpu() {
  const [list, setList] = useState<Example[]>([]);
  useEffect(() => {
    void examples().then(setList, () => {});
  }, []);
  return (
    <main className={styles.page}>
      <header className={styles.hero}>
        <img src="./stills/opal.avif" alt="" />
        <Stack gap="xLarge" className={styles.words}>
          <Heading level={1} size="3xLarge">
            ygg-flow can’t draw in this browser
          </Heading>
          <Text size="large">
            {'gpu' in navigator
              ? 'It draws with WebGPU. This browser has that, but found no graphics card to use it with. Hardware ' +
                'acceleration may be off in the browser’s settings.'
              : 'It draws everything with WebGPU, which lets a page use the graphics card. This browser doesn’t have ' +
                'it, or has it turned off.'}
          </Text>
          <Stack direction="row" gap="medium" wrap>
            <Button variant="primary" onClick={() => location.reload()}>
              Try again
            </Button>
            <Button href="/">Front page</Button>
          </Stack>
        </Stack>
      </header>
      <div className={styles.rest}>
        <Stack as="section" gap="xLarge">
          <Heading level={2}>Browsers that have it</Heading>
          <dl className={styles.browsers}>
            {BROWSERS.map(([name, where]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{where}</dd>
              </div>
            ))}
          </dl>
        </Stack>
        <Stack as="section" gap="xLarge">
          <Heading level={2}>What it makes</Heading>
          <Grid minColumnWidth="18rem" gap="xLarge">
            {SECTIONS[0].examples
              .flatMap((name) => list.find((it) => it.file === `${name}.yggf`) ?? [])
              .slice(0, 9)
              .map((it) => (
                <MediaTile
                  key={it.file}
                  ratio={16 / 9}
                  src={it.picture && `./examples/${it.picture}`}
                  title={it.name}
                  subtitle={it.about}
                />
              ))}
          </Grid>
        </Stack>
        <Credits />
      </div>
    </main>
  );
}

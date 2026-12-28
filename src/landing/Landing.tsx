import { Button, Grid, Heading, MediaTile, Text } from '@mozabes/ygg-ui';
import { useCallback, useEffect, useState } from 'react';
import { CATALOG } from '../../nodes/catalog.ts';
import { Credits } from '../Credits.tsx';
import { examples, type Example } from '../ui/files.ts';
import { Look } from './Look.tsx';
import { Story } from './Story.tsx';

const GALLERY = [
  'opal',
  'veil',
  'tremor',
  'whorl',
  'ribbons',
  'swarm',
  'stained-glass',
  'earthquakes',
  'coral',
  'living-room',
  'kaleidoscope',
  'ink',
];

const IN: [string, string][] = [
  ['Sound', 'A song, a microphone, or whatever another tab is playing.'],
  [
    'You',
    'Your mouse, keys, a game controller, a MIDI keyboard. Or a camera that follows your hands. What ' +
      'it sees stays on your computer.',
  ],
  ['Pictures', 'Images, videos, drawings, 3D models, and ygga animations.'],
  ['Data', 'Tables from a file or a web address, and numbers sent live from another program.'],
  ['Code', 'Only if you want it: a line of math, or a shader of your own.'],
];
const OUT: [string, string][] = [
  ['A show', 'The result on the whole screen, or in a window of its own for a projector.'],
  ['A video', 'An MP4, drawn frame by frame, so nothing is skipped.'],
  ['A picture', 'Any moment, saved as an image.'],
  ['A project', 'One file with everything in it, to keep, change, or hand to someone.'],
];

export function Landing() {
  const [isLoud, setIsLoud] = useState(false);
  const onLoud = useCallback(() => setIsLoud((it) => !it), []);
  const [list, setList] = useState<Example[]>([]);
  useEffect(() => {
    void examples().then(setList, () => {});
  }, []);
  return (
    <main>
      <Look isLoud={isLoud} onLoud={onLoud} />
      <Story isLoud={isLoud} onLoud={onLoud} />

      <section className="page in-out">
        <Ways title="What goes in" list={IN} />
        <Ways title="What comes out" list={OUT} />
      </section>

      <section className="page">
        <div className="intro">
          <Heading level={2} className="title">
            Open one and change it
          </Heading>
          <Text size="large" className="words">
            Each of these is a project. Pull a wire out, put another in, and see what happens.
          </Text>
        </div>
        <Grid minColumnWidth="21rem" gap="xLarge">
          {GALLERY.flatMap((name) => list.find((it) => it.file === `${name}.yggf`) ?? []).map((it) => (
            <MediaTile
              key={it.file}
              ratio={16 / 9}
              src={it.picture && `./examples/${it.picture}`}
              title={it.name}
              subtitle={it.about}
              href={`/editor/?example=${it.file.replace('.yggf', '')}`}
            />
          ))}
        </Grid>
      </section>

      <section className="page last">
        <Heading level={2} className="last-title">
          Start with a star.
        </Heading>
        <Text size="large" className="words">
          {CATALOG.length} kinds of node are waiting. There is nothing to install, and your work stays on your computer.
        </Text>
        <Button href="/editor/?example=star" variant="primary" size="large" pill>
          Open a star
        </Button>
      </section>

      <div className="page credits">
        <Credits />
      </div>
    </main>
  );
}

function Ways({ title, list }: { title: string; list: [string, string][] }) {
  return (
    <div className="ways">
      <Heading level={2} className="title">
        {title}
      </Heading>
      <dl>
        {list.map(([name, about]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{about}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

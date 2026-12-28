import { Button, Heading, Text } from '@mozabes/ygg-ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../flow/store.ts';
import { openExample } from '../ui/files.ts';
import { SessionProvider, type Session } from '../ui/session.ts';
import { Picture, StillGraph, extentOf, sessionOf, useLive } from './live.tsx';
import { SHOWN } from './shown.ts';
import { AlongStill, Cover, loadCover } from './stills.tsx';

const SECONDS = 24;
/** How long the picture of the next one takes to cover this one, in ms. The style sheet has it too. */
const COVER = 500;

interface Sound {
  isLoud: boolean;
  onLoud(): void;
}

/** The first screen, and then the graph of what was on it. */
export function Look({ isLoud, onLoud }: Sound) {
  const region = useRef<HTMLDivElement>(null);
  const inside = useRef<HTMLElement>(null);
  const film = useRef<HTMLDivElement>(null);
  const live = useLive(region, () => openExample(`${SHOWN[0].file}.yggf`), isLoud);
  const session = sessionOf(live);
  const [at, setAt] = useState(0);
  /** The picture that is over what runs, until that has come to the same one. */
  const [still, setStill] = useState<{ at: number; fades: boolean } | null>({ at: 0, fades: false });
  const [isInside, setIsInside] = useState(false);
  const isPicked = useRef(false);
  const change = useRef(0);
  const shown = SHOWN[at];

  // Each one runs behind its picture up to that same moment, and then the page cuts to it.
  useEffect(() => {
    void session?.settle(SHOWN[0].settle, () => setStill(null));
  }, [session]);

  const go = useCallback(
    async (by: number) => {
      if (!session) return;
      const mine = ++change.current;
      const next = (at + by + SHOWN.length) % SHOWN.length;
      const [flow] = await Promise.all([openExample(`${SHOWN[next].file}.yggf`), loadCover(SHOWN[next].file)]);
      if (mine !== change.current) return;
      setStill({ at: next, fades: true });
      await new Promise((done) => setTimeout(done, COVER));
      if (mine !== change.current) return;
      session.store.open(flow);
      setAt(next);
      await session.settle(SHOWN[next].settle, () => setStill(null));
    },
    [session, at],
  );
  // They take turns until someone picks one or reads on.
  useEffect(() => {
    if (!session || isInside || isPicked.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setTimeout(() => {
      if (!isPicked.current) void go(1).catch(() => {});
    }, SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [session, isInside, go]);
  const pick = (by: number) => {
    isPicked.current = true;
    void go(by).catch(() => setStill(null));
  };

  // How far the reader is, for the style sheet: 0 to 1 while the graph comes in, and 0 to 1 along its wires.
  useEffect(() => {
    const read = () => {
      const { top, height } = inside.current!.getBoundingClientRect();
      const high = innerHeight;
      const arrived = Math.max(0, Math.min(1, 1 - top / high));
      const along = Math.max(0, Math.min(1, -top / Math.max(1, height - high)));
      film.current!.style.setProperty('--arrived', arrived.toFixed(4));
      film.current!.style.setProperty('--along', along.toFixed(4));
      setIsInside(arrived > 0.15);
    };
    read();
    addEventListener('scroll', read, { passive: true });
    addEventListener('resize', read);
    return () => {
      removeEventListener('scroll', read);
      removeEventListener('resize', read);
    };
  }, []);

  return (
    <div ref={region} className="look">
      <div ref={film} className="film" data-inside={isInside || undefined}>
        {session && <Picture session={session} className="film-picture" />}
        {(live === 'none' || still !== null) && (
          <Cover key={still?.at} name={SHOWN[still?.at ?? at].file} fades={!!still?.fades} />
        )}
        <div className="film-shade" />
        {session && isInside && <Along session={session} />}
        {live === 'none' && <AlongStill />}
        {live === 'none' ? (
          <Text size="small" className="film-bar">
            This browser has no WebGPU, so nothing moves here. A recent Chrome or Edge has it.
          </Text>
        ) : (
          session && (
            <div className="film-bar">
              <Button size="small" variant="text" circle onClick={() => pick(-1)} aria-label="The one before">
                ‹
              </Button>
              <Text as="span" size="small" weight="medium" tone="strong" className="film-name">
                {shown.name}
              </Text>
              <Button size="small" variant="text" circle onClick={() => pick(1)} aria-label="The next one">
                ›
              </Button>
              {shown.file === 'tremor' && (
                <Button size="small" variant="text" pill aria-pressed={isLoud} onClick={onLoud}>
                  {isLoud ? 'Sound off' : 'Sound on'}
                </Button>
              )}
              <Button size="small" pill href={`/editor/?example=${shown.file}`}>
                Open it
              </Button>
            </div>
          )
        )}
      </div>

      <header className="hero">
        <Heading level={1} className="hero-title">
          ygg-flow
        </Heading>
        <Text size="2xLarge" tone="strong" className="hero-lede">
          Make art that moves, reacts, and inspires.
        </Text>
        <Text size="large" className="hero-sub">
          A node graph editor for composing many simple ideas into one beautiful one. Connect music, a camera, data, or
          your mouse, and see what every part of it is doing.
        </Text>
        <div className="actions">
          <Button href="/editor/" variant="primary" size="large" pill>
            Open the editor
          </Button>
          <Button href="#inside" size="large" pill>
            See how it works
          </Button>
        </div>
      </header>

      <section ref={inside} id="inside" className="inside">
        <div className="inside-words">
          <Heading level={2} className="title">
            {session ? <Count session={session} name={shown.name} /> : `This is what ${shown.name} is made of`}
          </Heading>
          <Text size="large" className="words">
            Each box does one thing, and shows it. {shown.path}
          </Text>
        </div>
      </section>
    </div>
  );
}

function Count({ session, name }: { session: Session; name: string }) {
  return (
    <>
      {name} is {useStore(session.store, (it) => it.flow.nodes.length)} small pieces
    </>
  );
}

/** The graph, which goes by from its first node to its last as the page scrolls. */
function Along({ session }: { session: Session }) {
  const opened = useStore(session.store, (it) => it.opened);
  // The nodes don't move here, so this is only for another project.
  const [seen, setSeen] = useState({ opened, whole: extentOf(session.store.flow) });
  if (seen.opened !== opened) setSeen({ opened, whole: extentOf(session.store.flow) });
  const { whole } = seen;
  return (
    <div className="along" style={{ '--wide': whole.width, '--high': whole.height } as React.CSSProperties}>
      <div className="along-graph">
        <SessionProvider value={session}>
          <StillGraph key={opened} whole={whole} />
        </SessionProvider>
      </div>
    </div>
  );
}

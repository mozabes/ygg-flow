import { Button, Heading, Text } from '@mozabes/ygg-ui';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Preview } from '../ui/Preview.tsx';
import { SessionProvider, type Session } from '../ui/session.ts';
import { Timeline } from '../ui/timeline/Timeline.tsx';
import { COLORS } from '../ui/graph/wires.ts';
import { Picture, StillGraph, extentOf, sessionOf, useLive } from './live.tsx';
import { Still } from './stills.tsx';
import { STEPS, WIRES } from './story.ts';

const WHOLE = extentOf(STEPS.at(-1)!.flow);

/** A small project, built one node at a time as the page scrolls, and then the kinds of wire, which run in it too. */
export function Story({ isLoud, onLoud }: { isLoud: boolean; onLoud(): void }) {
  const region = useRef<HTMLDivElement>(null);
  const steps = useRef<HTMLOListElement>(null);
  const live = useLive(region, async () => STEPS.at(-1)!.flow, isLoud);
  const session = sessionOf(live);
  const [step, setStep] = useState(0);
  useEffect(() => {
    const watch = new IntersectionObserver(
      (all) => {
        for (const it of all) if (it.isIntersecting) setStep(Number((it.target as HTMLElement).dataset.step));
      },
      { rootMargin: '-50% 0px' },
    );
    for (const it of steps.current!.children) watch.observe(it);
    return () => watch.disconnect();
  }, []);

  return (
    <div ref={region}>
      <section className="story" aria-labelledby="story-title">
        <div className="stage">
          {session ? <Stage session={session} step={step} /> : live === 'none' && <StageStill step={step} />}
        </div>
        <ol ref={steps} className="steps">
          {STEPS.map((it, i) => (
            <li key={it.title} data-step={i} data-now={i === step || undefined}>
              {i === 0 && (
                <Text size="large" id="story-title" className="steps-before">
                  Here is one from the beginning.
                </Text>
              )}
              <Heading level={2} className="title">
                {it.title}
              </Heading>
              <Text size="large" className="words">
                {it.text}
              </Text>
              {i === 2 && session && (
                <Button pill aria-pressed={isLoud} onClick={onLoud}>
                  {isLoud ? 'Turn the sound off' : 'Turn the sound on'}
                </Button>
              )}
            </li>
          ))}
        </ol>
      </section>

      <section className="page wires">
        <div className="intro">
          <Heading level={2} className="title">
            Seven kinds of wire
          </Heading>
          <Text size="large" className="words">
            The color says what is in it. Anything that makes one kind can go into anything that takes it.
          </Text>
        </div>
        <ul className="wire-list">
          {WIRES.map((it) => (
            <li key={it.type} data-type={it.type} style={{ '--wire': COLORS[it.type] } as React.CSSProperties}>
              <div className="wire-preview">
                {live === 'none' && <Still name={`wire-${it.type}`} />}
                {session && (
                  <SessionProvider value={session}>
                    <Preview node={it.node} type={it.type} label={`${it.name}, now`} />
                  </SessionProvider>
                )}
              </div>
              <div className="wire-words">
                <Heading level={3} size="medium" className="wire-name">
                  {it.name}
                </Heading>
                <Text className="words">{it.about}</Text>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Stage({ session, step }: { session: Session; step: number }) {
  // The graph finds its place with all of its nodes there, and only then goes back to the first.
  useEffect(() => {
    const isLast = session.store.flow === STEPS[step].flow;
    if (!isLast) session.store.edit(() => STEPS[step].flow, 'step');
  }, [session, step]);
  return (
    <SessionProvider value={session}>
      <StageView
        step={step}
        picture={<Picture session={session} className="stage-picture" />}
        graph={<StillGraph whole={WHOLE} />}
        timeline={<Timeline onToggle={() => {}} />}
      />
    </SessionProvider>
  );
}

/** The same in pictures. All of them are there from the start, so that a step doesn't wait for its own. */
function StageStill({ step }: { step: number }) {
  const each = (name: string) =>
    STEPS.map((it, i) => (
      <div key={it.title} className="stage-still" data-now={i === step || undefined}>
        <Still name={`${name}-${i}`} />
      </div>
    ));
  return (
    <StageView
      step={step}
      picture={<div className="stage-picture">{each('picture')}</div>}
      graph={<div style={{ width: WHOLE.width, height: WHOLE.height }}>{each('step')}</div>}
      timeline={<Still name="timeline" />}
    />
  );
}

/** The picture, with the graph over it at the right, and the timeline below that in the last step. */
function StageView({
  step,
  picture,
  graph,
  timeline,
}: {
  step: number;
  picture: ReactNode;
  graph: ReactNode;
  timeline: ReactNode;
}) {
  const room = useRef<HTMLDivElement>(null);
  const camera = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const look = () => {
      const { clientWidth: w, clientHeight: h } = room.current!;
      const it = extentOf(STEPS[step].flow);
      const zoom = Math.min(1.15, w / it.width, h / it.height);
      // At the right, so that a small graph leaves the picture free.
      const x = w - (it.left - WHOLE.left + it.width) * zoom;
      const y = h / 2 - (it.top - WHOLE.top + it.height / 2) * zoom;
      camera.current!.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
    };
    look();
    const watch = new ResizeObserver(look);
    watch.observe(room.current!);
    return () => watch.disconnect();
  }, [step]);
  const isTimed = step === STEPS.length - 1;
  return (
    <>
      {picture}
      <div className="stage-shade" />
      <div className="stage-room" data-timed={isTimed || undefined}>
        <div ref={room} className="stage-graph">
          <div ref={camera} className="stage-camera">
            {graph}
          </div>
        </div>
        <div className="stage-timeline" inert>
          {isTimed && timeline}
        </div>
      </div>
    </>
  );
}

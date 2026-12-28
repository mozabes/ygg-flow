/**
 * Pictures of all that runs on the page, for a browser without WebGPU. Nothing loads them otherwise, but for those
 * of the first screen, which cover each project until it is ready.
 * `npm run stills` takes them.
 */
import { useState } from 'react';
import { SHARP } from './story.ts';

export const Still = ({ name }: { name: string }) => <img src={`./stills/${name}.webp`} alt="" />;

const coverOf = (name: string) => `./stills/${name}.avif`;
/** What covers a project of the first screen. It `fades` in over another one that runs. */
export const Cover = ({ name, fades }: { name: string; fades: boolean }) => (
  <img src={coverOf(name)} alt="" className="film-still" data-fades={fades || undefined} />
);

/** Gets one ready, so that it is there at once. */
export function loadCover(name: string) {
  const it = new Image();
  it.src = coverOf(name);
  return it.decode();
}

/** The graph of Opal, which goes by as the page scrolls. */
export function AlongStill() {
  const [size, setSize] = useState([1, 1]);
  const [wide, high] = size;
  return (
    <div className="along" style={{ '--wide': wide, '--high': high } as React.CSSProperties}>
      <div className="along-graph">
        <img
          src="./stills/graph.webp"
          alt=""
          style={{ display: 'block', width: wide, height: high, maxWidth: 'none' }}
          onLoad={({ currentTarget: it }) => setSize([it.naturalWidth / SHARP, it.naturalHeight / SHARP])}
        />
      </div>
    </div>
  );
}

/**
 * Pictures of all that runs on the page, for a browser without WebGPU. Nothing loads them otherwise, but for those
 * of the first screen, which cover each project until it is ready.
 * `npm run stills` takes them.
 */
import { useState } from 'react';
import { SHARP } from './story.ts';

export const Still = ({ name, className }: { name: string; className?: string }) => (
  <img src={`./stills/${name}.webp`} alt="" className={className} />
);

/** Gets one ready, so that it is there at once. */
export function loadStill(name: string) {
  const it = new Image();
  it.src = `./stills/${name}.webp`;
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

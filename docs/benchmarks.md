# How fast it is

`npm run bench`, on 2026-12-28: an AMD RDNA 1 graphics card, headless Chromium, and all 45 examples in their own sizes. A frame at 60 a second has 16.7 ms.

"Engine" is what the worker's thread spends. "Whole frame" waits for the graphics card too, with nothing else on it, and is the middle one of a second's frames.

| Project | Size | Engine, ms | Whole frame, ms | 99% under, ms |
|---|---|---|---|---|
| Night city | 1280 × 720 | 0.9 | 3.3 | 4.7 |
| Swarm | 1280 × 720 | 3.7 | 6.1 | 11.8 |
| Kaleidoscope | 1280 × 720 | 0.1 | 2.6 | 3.4 |
| Earthquakes today | 1280 × 720 | 0.4 | 2.8 | 3.7 |
| Animation in a loop | 1280 × 720 | 0.2 | 2.7 | 3.6 |
| Stars on springs | 1280 × 720 | 0.2 | 2.6 | 4.4 |
| Beat machine | 1280 × 720 | 0.3 | 2.8 | 3.9 |
| Coral | 1280 × 720 | 0.2 | 2.6 | 3.7 |
| Butterfly | 1280 × 720 | 3.2 | 5.9 | 9.6 |
| Ribbons | 1280 × 720 | 5.0 | 8.5 | 13.4 |
| Constellation | 1280 × 720 | 2.2 | 4.8 | 7.6 |
| Stained glass | 1280 × 720 | 0.1 | 2.5 | 4.1 |
| Your camera | 1280 × 720 | 0.2 | 2.6 | 5.0 |
| Living room | 1280 × 720 | 7.2 | 17.0 | 24.7 |
| Charts | 1280 × 720 | 5.2 | 9.4 | 14.8 |
| Mountain badge | 1280 × 720 | 0.9 | 3.4 | 5.9 |
| Shape shift | 1280 × 720 | 4.9 | 7.1 | 14.0 |
| Paper flower | 1280 × 720 | 2.5 | 7.2 | 9.5 |
| Ink on your hands | 1280 × 720 | 0.4 | 3.2 | 12.9 |
| Echoes of you | 1280 × 720 | 0.2 | 2.6 | 9.9 |
| Gold | 1280 × 720 | 1.2 | 3.6 | 5.9 |
| Lanterns | 1280 × 720 | 2.4 | 6.1 | 8.5 |
| Set list | 1280 × 720 | 1.0 | 3.6 | 12.5 |
| Tab music | 1280 × 720 | 0.2 | 2.6 | 3.8 |
| Ink | 1280 × 720 | 0.3 | 3.1 | 4.7 |
| Fireworks | 1280 × 720 | 0.6 | 3.0 | 4.4 |
| Planet | 1280 × 720 | 1.2 | 3.7 | 5.7 |
| Meadow | 1280 × 720 | 6.8 | 14.3 | 18.4 |
| Seedhead | 1280 × 720 | 2.1 | 5.6 | 8.2 |
| Sand garden | 1280 × 720 | 3.6 | 6.1 | 9.4 |
| Opal | 1920 × 1080 | 0.3 | 10.4 | 19.7 |
| Veil | 1920 × 1080 | 0.2 | 4.9 | 8.5 |
| Tremor | 1920 × 1080 | 0.9 | 4.7 | 7.4 |
| Whorl | 1920 × 1080 | 1.0 | 7.8 | 11.1 |
| Moss | 1920 × 1080 | 1.3 | 7.5 | 16.9 |
| Loom | 1920 × 1080 | 1.0 | 11.1 | 15.7 |
| Poster | 1920 × 1080 | 3.7 | 6.2 | 9.2 |
| Paper | 2880 × 1620 | 1.2 | 7.2 | 10.3 |
| Slow glass | 1920 × 1080 | 1.9 | 12.1 | 25.1 |
| Slipstream | 1920 × 1080 | 10.6 | 21.2 | 27.1 |
| Undertow | 1920 × 1080 | 1.2 | 3.8 | 5.2 |
| Ember | 1920 × 1080 | 0.4 | 4.0 | 6.3 |
| Black hole | 1280 × 720 | 0.6 | 3.0 | 3.9 |
| Kaleido | 1280 × 720 | 0.8 | 4.4 | 5.7 |
| Tube | 1280 × 720 | 0.8 | 3.3 | 4.7 |
| Night city, larger | 1920 × 1080 | 0.6 | 3.1 | 4.3 |
| Kaleidoscope, larger | 3840 × 2160 | 0.1 | 3.5 | 5.0 |
| 50,000 pushed points | 1280 × 720 | 4.7 | 7.5 | 10.2 |
| 200,000 pushed points | 1280 × 720 | 9.8 | 15.0 | 29.4 |
| 20 blurs in a row | 1280 × 720 | 0.4 | 5.8 | 7.7 |
| 200 signal nodes | 1280 × 720 | 0.1 | 0.2 | 0.4 |

37 of the 45 examples take 8 ms or less. Living room and Slipstream take more than 16.7 ms. While they play, the worker and the graphics card work at the same time, so the editor still showed both at 60 frames a second here. On a slower computer, those two are the first that won't.

The numbers move by a few ms from run to run, most of all with many points: 200,000 pushed points took from 14.9 to 18.8 ms, so that many doesn't always keep 60 frames a second.

## The editor

| In the editor | Page busy, ms a frame | Between frames, ms | 99% under, ms |
|---|---|---|---|
| 200 signal nodes | 8.8 | 16.7 | 16.8 |
| Charts | 5.7 | 16.7 | 16.8 |
| Living room | 5.4 | 16.7 | 16.8 |
| Slipstream | 6.5 | 16.7 | 16.8 |

"Page busy" is all that the page's thread does: the charts, the timeline, and React. With 200 signal nodes, that is nearly all charts, so the worker didn't change it (8.6 ms before). With the others, it took about 5 ms off: Charts had 10.8 ms before, Living room 9.6, and Slipstream 11.5. The frames were as even before, on this computer.

What the worker does change is what happens when the page is slow. `test/ui.ts` keeps the page busy for a whole second, and the picture and the sound go on without a gap.

## What was slow at first, and what helped

| | Before | After | |
|---|---|---|---|
| 20 blurs in a row | 31.4 ms | 5.9 ms | A wide blur works on a smaller image |
| An animation | 17.0 ms | 2.8 ms | The player draws into our texture. Its canvas isn't copied |
| 200 live charts, between frames | 83 ms | 16.7 ms | Changes to ygg-charts, and 4 ms a frame at most for charts |
| One chart's update | 2.9 ms | 0.34 ms | ygg-charts 0.2.1: no forced layout, and a hidden table that waits |
| 140 tubes that change each frame (Ribbons) | 14.7 ms | 7.5 to 9.3 ms | Buffers are used again |
| The page's own work in each frame, with Slipstream | 11.5 ms | 6.5 ms | The engine and all drawing went into a worker |

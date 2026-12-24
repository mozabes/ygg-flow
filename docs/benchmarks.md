# How fast it is

`npm run bench`, on 2026-12-23: an AMD RDNA 1 graphics card, headless Chromium, 1280 × 720 unless it says otherwise. A frame at 60 a second has 16.7 ms.

"Engine" is what the page's thread spends. "Whole frame" waits for the graphics card too, with nothing else on it.

| Project | Engine, ms | Whole frame with the graphics card, ms | 99% under, ms |
|---|---|---|---|
| Night city | 0.8 | 3.3 | 4.0 |
| Night city at 1080p | 0.7 | 3.3 | 4.0 |
| Swarm | 3.9 | 6.2 | 10.1 |
| Kaleidoscope | 0.1 | 2.6 | 3.1 |
| Kaleidoscope at 4K | 0.1 | 2.7 | 3.9 |
| Ribbons | 4.8 | 7.5 | 13.8 |
| Butterfly | 4.1 | 7.1 | 8.7 |
| Constellation | 2.8 | 5.2 | 6.7 |
| Coral | 0.2 | 2.9 | 4.0 |
| Ink | 0.3 | 3.3 | 4.3 |
| Fireworks | 0.6 | 3.1 | 3.6 |
| Planet | 1.1 | 3.8 | 5.0 |
| Beat machine | 0.4 | 2.9 | 4.1 |
| Stained glass | 0.1 | 2.6 | 2.8 |
| Earthquakes | 0.3 | 2.8 | 3.1 |
| Animation | 0.3 | 2.9 | 3.3 |
| 50,000 pushed points | 4.0 | 6.7 | 8.4 |
| 200,000 pushed points | 12.2 | 18.8 | 22.0 |
| 20 blurs in a row | 0.5 | 6.2 | 7.2 |
| 200 signal nodes | 0.1 | 0.2 | 0.3 |

The editor with 200 signal nodes and their charts: 16.7 ms between frames, 99% under 49.9 ms, 15.2 ms of it for running and drawing (180 charts).

The numbers move by a few ms from run to run, most of all with many points: 200,000 pushed points took from 14.9 to 18.8 ms, so that many doesn't always keep 60 frames a second.

What was slow at first, and what helped:

| | Before | After | |
|---|---|---|---|
| 20 blurs in a row | 31.4 ms | 5.9 ms | A wide blur works on a smaller image |
| An animation | 17.0 ms | 2.8 ms | The player draws into our texture. Its canvas isn't copied |
| 200 live charts, between frames | 83 ms | 16.7 ms | Changes to ygg-charts, and 4 ms a frame at most for charts |
| One chart's update | 2.9 ms | 0.34 ms | ygg-charts 0.2.1: no forced layout, and a hidden table that waits |
| 140 tubes that change each frame (Ribbons) | 14.7 ms | 7.5 to 9.3 ms | Buffers are used again |

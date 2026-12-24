# How fast it is

`npm run bench`, on 2026-12-23: an AMD RDNA 1 graphics card, headless Chromium, 1280 × 720 unless it says otherwise. A frame at 60 a second has 16.7 ms.

"Engine" is what the page's thread spends. "Whole frame" waits for the graphics card too, with nothing else on it.

| Project | Engine, ms | Whole frame with the graphics card, ms | 99% under, ms |
|---|---|---|---|
| Night city | 0.8 | 3.3 | 3.8 |
| Night city at 1080p | 0.8 | 3.3 | 3.8 |
| Swarm | 7.2 | 10.1 | 13.1 |
| Kaleidoscope | 0.1 | 2.6 | 3.0 |
| Kaleidoscope at 4K | 0.1 | 3.7 | 4.1 |
| Earthquakes | 0.6 | 3.0 | 3.2 |
| Animation | 0.3 | 2.8 | 3.3 |
| 50,000 pushed points | 2.5 | 5.0 | 6.2 |
| 200,000 pushed points | 9.2 | 14.9 | 28.7 |
| 20 blurs in a row | 0.3 | 5.9 | 10.7 |
| 200 signal nodes | 0.1 | 0.2 | 0.3 |

The editor with 200 signal nodes and their charts: 16.7 ms between frames, 99% under 33.4 ms, 14.6 ms of it for running and drawing (186 charts).

What was slow at first, and what helped:

| | Before | After | |
|---|---|---|---|
| 20 blurs in a row | 31.4 ms | 5.9 ms | A wide blur works on a smaller image |
| An animation | 17.0 ms | 2.8 ms | The player draws into our texture. Its canvas isn't copied |
| 200 live charts, between frames | 83 ms | 16.7 ms | Changes to ygg-charts, and 4 ms a frame at most for charts |
| One chart's update | 2.9 ms | 0.34 ms | ygg-charts 0.2.1: no forced layout, and a hidden table that waits |

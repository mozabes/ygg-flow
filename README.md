# ygg-flow

A node editor with a timeline, for visuals made from music, data, video and code. Every node shows what it makes. Projects are `.yggf` files, and it opens MilkDrop presets too.

| | | | | |
|---|---|---|---|---|
| ![Loom](public/examples/loom.webp) | ![Veil](public/examples/veil.webp) | ![Opal](public/examples/opal.webp) | ![Whorl](public/examples/whorl.webp) | ![Tremor](public/examples/tremor.webp) |
| Loom | Veil | Opal | Whorl | Tremor |

## Why

I had a design system ([ygg-ui](https://github.com/mozabes/ygg-ui)), an animation format ([ygg-animation](https://github.com/mozabes/ygg-animation)) and a chart library ([ygg-charts](https://github.com/mozabes/ygg-charts)), and wanted one product that ties them together. This is it: the editor is ygg-ui, shapes and `.ygga` files are drawn by the ygg-animation player, and Chart nodes are ygg-charts, all into the same picture.

It is a take on [TouchDesigner](https://derivative.ca), with plainer words. I develop on Linux, which TouchDesigner doesn't support, and I wanted something that runs in the browser first and works with the rest of my software.

The engine is written in [Rattle](https://github.com/anthropics/rattle), runs as wasm and draws with WebGPU.

## Running it

It needs a browser with WebGPU. I use and test it in Chromium, on Linux with an AMD card.

These have to be beside this folder:

| | |
|---|---|
| `rattle` | The compiler, built |
| `ygg-rattle-wasm` | Compiles the engine to wasm |
| `ygg-animation`, `ygg-animation-rattle` | The player, both built |
| `ygg-ui`, `ygg-charts` | Packed, with the versions in `package.json` |

```sh
npm install
npm run dev        # http://localhost:5206, and the editor is at /editor/
npm run build      # the whole site, as files in dist/
```

## Writing a project as text

`bin/yggf` is for agents, and for anyone who would rather type. It shows a project as short text, checks what you write, says what is wrong and where, and takes pictures of the result without opening the editor. The project stays a `.yggf` file, so you can go on in the editor.

```sh
bin/yggf show public/examples/ink.yggf
bin/yggf edit my.yggf 'glow size=0.1'
bin/yggf look my.yggf --at 1,4,8
```

[AGENTS.md](AGENTS.md) explains the text and the commands.

## The words

| Word | What it is |
|---|---|
| Signal | Numbers that change over time, in one or more channels. Sound is one too |
| Event | Something that happens at a moment, such as a beat |
| Image, Points, Mesh, Table | What they say |
| Shape | A drawing made of outlines and colors, which can still be changed. It becomes an image where one is needed |
| Drive | A signal that moves a setting. Drop its wire on a node |
| Key, clip | A setting's value at a time, and the part of the timeline in which a node runs |
| Feedback | The image from the frame before, to make loops |
| Copies | A mesh at each of many points |
| Repeat | A group that runs many times. A Which copy node inside makes each copy different, and each can start a little later |
| Scenes | Up to eight looks in one project, and a way from one to the other |
| Extrude, Material, Light | Shapes and words with a depth, what they are made of, and lamps that go along with meshes into Render. Render also has shadows, and an image of what is around for reflections |
| Points by shader | Up to a million points that your own WGSL moves on the graphics card. Each one remembers where it was |
| Music levels | Bass, middle and treble beside what is usual for the song: 1 is usual, however loud it plays |
| Steady wave | The shape of the sound, moved in each frame so that it holds still |
| Signal line | A sound or a spectrum as a line, a ring, bars, or left against right |
| Move by formula | Your own math for where each place of an image comes from. In a loop with Feedback, that is what MilkDrop does |
| Line through points, Stamps | Flat drawings of points: a line from one to the next, or a shape at each |
| Distance | How far each place is from what is bright, for outlines, glows and rings |
| Drift | Up to a million points that a Fluid or any image carries along. Fluid can have walls |
| Material by shader | Your own WGSL for what a mesh looks like and for its shape, lit by the same lights as all else |
| Points by formula | A line of math for the place, size and color of each point: a wing, a feather, a ribbon |
| Route, Sweep, Relief | A winding way that never ends, a shape drawn along it, and an image that raises a mesh. Together they are a canyon, a road or a tunnel. Render has fog for what is far away |
| Reflect | Makes a mesh a mirror, such as water, of what a second Render films |
| Hands, Body, Cut out people | Find people in an image, with Google's MediaPipe and its models (Apache 2.0) in `public/models`. All of it runs on your computer |
| Group | Nodes folded into one. It can show any of their inputs, outputs and settings, and be kept in the library |
| Run | What a node does in a frame |
| Show | The result on the whole screen |

## How it works

- `nodes/catalog.ts` lists the 143 kinds of nodes, for the editor and the engine both.
- `engine/` runs a frame. Only nodes that can be seen, or lead to Screen, Speaker or Record, are run.
- `order/` decides what runs when. `npm run prove` proves that for any graph, each node that has a place in the order comes after everything wired into it. It doesn't prove the rest of the engine, which runs the nodes in that order.
- `src/engine/` is the browser's side: WebGPU, sound, files, camera, MIDI and recording.
- `src/flow/` has the project, its edits and undo. `src/ui/` is the editor.

On a monitor that is in HDR, what is brighter than white shines. Screen says how bright it can get, and if the monitor shows HDR now. Record can make an HDR10 video too: PQ and BT.2020 with 10 bits, in the first of HEVC, AV1 and VP9 that the browser makes.

Open or drop a MilkDrop preset (`.milk`), and it becomes a project of nodes that you can take apart: its equations are Formulas, its loop is a Feedback, its waves and shapes are points and lines, and its shaders are Shaders. Drop up to eight, and they are one project that goes from one to the next on a beat. If a preset has something that doesn't work here, such as `megabuf` or a picture of its own, a message says so.

`npm run drops` turns the presets of [ygg-drop](https://github.com/mozabes/ygg-drop), a MilkDrop-like visualizer, into projects of plain nodes. It has to be beside this folder.

A recording goes frame by frame from the start, so the same project makes the same video, unless it uses something live.

## Checks

```sh
npm test               # the engine with a pretend graphics card, the edits, and damaged projects
npm run check:all      # also types, each node on the real graphics card, and the editor. Needs `npm run dev`
PART=1 node --experimental-strip-types test/ui.ts   # one of the five parts of the editor's checks
npm run examples       # writes the example projects, and `npm run pictures` their pictures
node --experimental-strip-types test/yggf.ts     # what `yggf look` sees. Needs `npm run dev`
npm run bench          # how long frames take. Needs `npm run dev`
npm run prove
node --experimental-strip-types test/drops.ts   # each preset of ygg-drop as nodes. Needs `npm run dev`
```

[docs/coverage.md](docs/coverage.md) says which of TouchDesigner's operators have a counterpart, and [docs/benchmarks.md](docs/benchmarks.md) has numbers.

## What it can't do yet

- It only runs where there is WebGPU, and I haven't tested Firefox or Safari.
- It covers a part of what TouchDesigner does. [docs/coverage.md](docs/coverage.md) lists what is there and what is missing.
- Shapes can't be exported as a `.ygga` file yet.
- There is no scripting, and no OSC or DMX.

## Projects from others

A `.yggf` file is data. Opening one doesn't run JavaScript: expressions in `.ygga` files are off, and SVG files are only read. Its shaders do run on your graphics card, and a Table or Messages node connects to the address in it. The browser asks before a project gets your camera, microphone or screen.

## License

[MIT](LICENSE). What comes with it has its own: the MediaPipe models in `public/models` are Apache 2.0, and the fonts are under the SIL Open Font License.

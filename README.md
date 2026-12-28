# ygg-flow

A node editor with a timeline, for visuals made from music, data, video, and code. Every node shows what it makes. Projects are `.yggf` files, and it opens MilkDrop presets too.

**[Try it at ygg-flow.mikeobrien.io](https://ygg-flow.mikeobrien.io)**, or go straight to [the editor](https://ygg-flow.mikeobrien.io/editor/). It needs a browser with WebGPU.

![The editor with Night city open: its graph over the picture that it makes, and its music and keys on the timeline](docs/editor.webp)

| | | | | |
|---|---|---|---|---|
| ![Loom](public/examples/loom.webp) | ![Veil](public/examples/veil.webp) | ![Opal](public/examples/opal.webp) | ![Whorl](public/examples/whorl.webp) | ![Tremor](public/examples/tremor.webp) |
| Loom | Veil | Opal | Whorl | Tremor |

## Why

I had a design system ([ygg-ui](https://github.com/mozabes/ygg-ui)), an animation format ([ygg-animation](https://github.com/mozabes/ygg-animation)), and a chart library ([ygg-charts](https://github.com/mozabes/ygg-charts)), and wanted one product that ties them together. This is it: the editor is ygg-ui, shapes and `.ygga` files are drawn by the ygg-animation player, and Chart nodes are ygg-charts, all into the same picture.

It is a take on [TouchDesigner](https://derivative.ca), with plainer words. I develop on Linux, which TouchDesigner doesn't support, and I wanted something that runs in the browser first and works with the rest of my software.

## Start

```sh
git clone https://github.com/mozabes/ygg-flow && cd ygg-flow && npm start
```

It needs Node 22.6 or newer. This installs what it uses and opens http://localhost:5206. The editor is at `/editor/`.

I make and test it in Chromium, on Linux with an AMD card.

## Writing a project as text

`bin/yggf` is for agents, and for anyone who would rather type. It shows a project as short text, checks what you write, says what is wrong and where, and takes pictures of the result without opening the editor. The project stays a `.yggf` file, so you can go on in the editor.

```sh
bin/yggf show public/examples/ink.yggf
bin/yggf edit my.yggf 'glow size=0.1'
bin/yggf look my.yggf --at 1,4,8
```

[AGENTS.md](AGENTS.md) explains the text and the commands.

## How it works

```mermaid
flowchart LR
  catalog["nodes/<br>what each node is"] --> editor & engine
  subgraph page["The page"]
    editor["src/ui/<br>the editor, in React"]
    browser["src/engine/page/<br>sound, camera, MIDI"]
  end
  subgraph worker["A worker"]
    subgraph wasm["Rattle, as wasm"]
      order["order/<br>what runs when"] --> engine["engine/<br>runs one frame"]
    end
    engine -- "what to draw" --> gpu["src/engine/gpu/<br>WebGPU"]
  end
  editor -- "what changed" --> order
  browser --> engine
  gpu --> screen["Screen, previews, video"]
```

1. **One list of nodes.** `nodes/` says what each of the 143 kinds takes, gives, and can be set to. The editor draws them from it, and `scripts/generate.ts` writes the engine's half, so the two can't disagree.
2. **Only what is needed runs.** A frame starts from what can be seen: Screen, Speaker, Record, and the previews in view. The engine runs those and whatever leads to them, and nothing else. A filter whose numbers and images didn't change isn't drawn again.
3. **The engine decides, and WebGPU draws.** The engine is wasm, and handles numbers: signals, points, meshes, and which passes to draw. All passes of a frame go into one command list.
4. **The page and the picture don't wait for each other.** The engine and all drawing are in a worker, on canvases that the page hands over. The page keeps what a worker can't have, such as the camera, MIDI, and the speakers. An edit is sent as the nodes that it changes, and sound goes from the worker to the sound's own thread, past the page.
5. **Images stay on the graphics card.** A video, a camera, and the `.ygga` player go straight into its textures, never over a 2D canvas.
6. **A project is plain data.** An edit makes a new project out of the old one, which is how undo works, and the same edits serve the editor, the scripts, and the text form.

| | |
|---|---|
| `nodes/` | The kinds of nodes, a file for each group |
| `order/` | What runs when, with its proof |
| `engine/` | Runs a frame. `graph.rt` walks the graph, and `nodes/` has what each group does |
| `src/engine/` | What is around the engine in its worker: `runner.ts` has the clock and the frames, `gpu/` draws, `sources/` brings in sound, pictures, and hands, and `record.ts` makes videos. `page/` is the page's half, and `sides.ts` lists all that the two ask of each other |
| `src/flow/` | The project: its edits, undo, text form, and MilkDrop presets |
| `src/ui/` | The editor: `graph/`, `timeline/`, `inspector/` |
| `src/landing/` | The front page, which runs the real engine and shows the editor's own graph |
| `vendor/` | My own libraries, packed, so that a clone is enough |

### Why Rattle

[Rattle](https://github.com/anthropics/rattle) is a language much like Rust, in which you can also prove things about your code. It only targets x86-64 Linux, so I made [ygg-rattle-wasm](https://github.com/mozabes/ygg-rattle-wasm), which compiles it to wasm. I wanted to know how far that goes in something real, with music, 3D, and a million points, and not in a demo.

**What is proved:** the order in which nodes run. For any graph, a node that gets a place in the order comes after everything that is wired into it (`npm run prove`).

**What isn't:** that every node which could run gets a place, which the tests check instead, and all the rest of the engine. The proof is about the source. The step from there to wasm is my own compiler, which has tests and no proof.

### How fast it is

On an AMD RDNA 1 card, 37 of the 45 examples take 8 ms a frame or less, of the 16.7 ms that there are at 60 frames a second. The slowest is Slipstream, with 21 ms. Most are 1280 × 720, and the newer ones 1920 × 1080 or more. [docs/benchmarks.md](docs/benchmarks.md) has all of them, what was slow at first, and what helped.

### Other things it does

On a monitor that is in HDR, what is brighter than white shines. Screen says how bright it can get, and if the monitor shows HDR now. Record can make an HDR10 video too: PQ and BT.2020 with 10 bits, in the first of HEVC, AV1, and VP9 that the browser makes.

Open or drop a MilkDrop preset (`.milk`), and it becomes a project of nodes that you can take apart: its equations are Formulas, its loop is a Feedback, its waves and shapes are points and lines, and its shaders are Shaders. Drop up to eight, and they are one project that goes from one to the next on a beat. If a preset has something that doesn't work here, such as `megabuf` or a picture of its own, a message says so.

`npm run drops` turns the presets of [ygg-drop](https://github.com/mozabes/ygg-drop), a MilkDrop-like visualizer, into projects of plain nodes. It has to be beside this folder.

A recording goes frame by frame from the start, so the same project makes the same video, unless it uses something live.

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
| Music levels | Bass, middle, and treble beside what is usual for the song: 1 is usual, however loud it plays |
| Steady wave | The shape of the sound, moved in each frame so that it holds still |
| Signal line | A sound or a spectrum as a line, a ring, bars, or left against right |
| Move by formula | Your own math for where each place of an image comes from. In a loop with Feedback, that is what MilkDrop does |
| Line through points, Stamps | Flat drawings of points: a line from one to the next, or a shape at each |
| Distance | How far each place is from what is bright, for outlines, glows, and rings |
| Drift | Up to a million points that a Fluid or any image carries along. Fluid can have walls |
| Material by shader | Your own WGSL for what a mesh looks like and for its shape, lit by the same lights as all else |
| Points by formula | A line of math for the place, size, and color of each point: a wing, a feather, a ribbon |
| Route, Sweep, Relief | A winding way that never ends, a shape drawn along it, and an image that raises a mesh. Together they are a canyon, a road, or a tunnel. Render has fog for what is far away |
| Reflect | Makes a mesh a mirror, such as water, of what a second Render films |
| Hands, Body, Cut out people | Find people in an image, with Google's MediaPipe and its models (Apache 2.0) in `public/models`. All of it runs on your computer |
| Group | Nodes folded into one. It can show any of their inputs, outputs, and settings, and be kept in the library |
| Run | What a node does in a frame |
| Show | The result on the whole screen |

## How it was made

With coding agents, from the first commit on 2026-12-23. I decide what it is: the words, what a node should feel like, what to build next, and whether a picture is good enough. The agents write nearly all of the code. What keeps that honest is in this repo:

- The node list that both halves are made from, and types all the way through.
- Tests with a pretend graphics card, every node on a real one, and the editor used as a person would, with a mouse and keys.
- A proof for the part that everything else leans on.
- Benchmarks, written down with what was tried.
- `yggf`, which lets an agent see the picture that it made.

## Changing it

```sh
npm start              # all that you need for the page, the editor, and the shaders
npm test               # the engine with a pretend graphics card, the edits, and damaged projects
npm run lint           # oxlint, oxfmt, and no line over 120 characters. `npm run format` fixes most of it
npm run check:all      # all checks, also on the real graphics card. Needs `npm start` in another terminal
npm run build          # the whole site, as files in dist/
npm run examples       # writes the example projects, and `npm run pictures` their pictures
npm run stills         # takes the front page's pictures for browsers without WebGPU. Needs `npm start`
npm run bench          # how long frames take. Needs `npm start`
```

The compiled engine, `public/engine.wasm`, is in the repo. After a change to `engine/`, `order/`, or `nodes/`, it has to be made again, and the checks say so when it is old. That needs three repos beside this folder: a built `rattle`, `ygg-rattle-wasm`, and `ygg-animation-rattle`.

```sh
npm run engine         # makes it again
npm run dev            # makes it again, and starts the page
npm run prove          # checks the proof
npm run vendor         # packs my libraries again, from the repos beside this folder
```

[docs/coverage.md](docs/coverage.md) says which of TouchDesigner's operators have a counterpart, and [docs/benchmarks.md](docs/benchmarks.md) has numbers.

## What it can't do yet

- It only runs where there is WebGPU, and I haven't tested Firefox or Safari.
- It covers a part of what TouchDesigner does. [docs/coverage.md](docs/coverage.md) lists what is there and what is missing.
- Shapes can't be exported as a `.ygga` file yet.
- There is no scripting, and no OSC or DMX.

## Projects from others

A `.yggf` file is data. Opening one doesn't run JavaScript: expressions in `.ygga` files are off, and SVG files are only read. Its shaders do run on your graphics card, and a Table or Messages node connects to the address in it. The browser asks before a project gets your camera, microphone, or screen.

## License

[MIT](LICENSE). What comes with it has its own: the MediaPipe models in `public/models` are Apache 2.0, and the fonts are under the SIL Open Font License.

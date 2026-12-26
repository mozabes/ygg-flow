# ygg-flow

A node editor with a timeline, for visuals made from music, data, video and code. Every node shows what it makes. Projects are `.yggf` files.

It is a take on TouchDesigner with plainer words. The engine is written in [Rattle](https://github.com/anthropics/rattle), runs as wasm and draws with WebGPU.

```sh
npm install
npm run dev        # http://localhost:5206, and the editor is at /editor/
```

It needs `ygg-rattle-wasm`, a built `ygg-animation` and `ygg-animation-rattle` beside it, the packed `ygg-ui` and `ygg-charts`, a built Rattle compiler, and a browser with WebGPU.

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
| Points by formula | A line of math for the place, size and color of each point: a wing, a feather, a ribbon |
| Route, Sweep, Relief | A winding way that never ends, a shape drawn along it, and an image that raises a mesh. Together they are a canyon, a road or a tunnel. Render has fog for what is far away |
| Reflect | Makes a mesh a mirror, such as water, of what a second Render films |
| Hands, Body, Cut out people | Find people in an image, with Google's MediaPipe and its models (Apache 2.0) in `public/models`. All of it runs on your computer |
| Group | Nodes folded into one. It can show any of their inputs, outputs and settings, and be kept in the library |
| Run | What a node does in a frame |
| Show | The result on the whole screen |

## How it works

- `nodes/catalog.ts` lists the 133 kinds of nodes, for the editor and the engine both.
- `engine/` runs a frame. Only nodes that can be seen, or lead to Screen, Speaker or Record, are run.
- `order/` decides what runs when. `npm run prove` proves that for any graph, each node that has a place in the order comes after everything wired into it. It doesn't prove the rest of the engine, which runs the nodes in that order.
- `src/engine/` is the browser's side: WebGPU, sound, files, camera, MIDI and recording.
- `src/flow/` has the project, its edits and undo. `src/ui/` is the editor.

A recording goes frame by frame from the start, so the same project makes the same video, unless it uses something live.

## Checks

```sh
npm test               # the engine with a pretend graphics card, and the edits
npm run check:all      # also types, each node on the real graphics card, and the editor. Needs `npm run dev`
npm run examples       # writes the example projects, and `npm run pictures` their pictures
npm run bench          # how long frames take. Needs `npm run dev`
npm run prove
```

[docs/coverage.md](docs/coverage.md) says which of TouchDesigner's operators have a counterpart, and [docs/benchmarks.md](docs/benchmarks.md) has numbers.

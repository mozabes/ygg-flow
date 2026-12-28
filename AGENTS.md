# ygg-flow: guide for agents who make projects

A project (`.yggf`) is a graph of nodes that makes moving pictures from music, data, video, and code. Don't write or read its JSON: use `yggf`, which shows a project as short text and checks what you write.

Run it as `bin/yggf` in this repo, or as `yggf` anywhere after `npm link`.

## The loop

| Step | Command |
|---|---|
| Pick nodes | `yggf nodes`: all of them, a line each. `yggf nodes --find glow` for some |
| Learn them | `yggf nodes spectrum render`: inputs, settings, and ranges. Don't guess them |
| Make it | `yggf write rings.yggf rings.txt`, or through stdin |
| **See it** | `yggf look rings.yggf`, then open the picture that it names |
| See why | `yggf look rings.yggf --nodes`: what each node makes. `--signals`: how far each signal goes |
| Change it | `yggf edit rings.yggf 'glow size=0.1' 'delete dot2'` |
| Read one | `yggf show rings.yggf`, or `yggf show rings.yggf kick` for one group or node |

Nothing is saved when a line is wrong, and each error says which line. When somebody has changed the project in the editor, `show` it again before you edit it. The editor doesn't see a file change by itself: it has to be opened again.

## The text

```
project "Rings" 1280x720 30s
# A remark. It isn't kept in the project.
music = audio() file="./examples/night-loop.ogg"
low = spectrum(music) bands=1 low=35 high=110
dot = flat() size=0.1 color=#ff4d6d size+=low*0.2 x@0:-0.5,15:0.5,30:-0.5
before = feedback(trails) keep=0.9
trails = blend(before, above: dot) mode=Lighter
finish = group {
  glow = blur(trails) glow=0.8
}
screen = screen(glow)
```

| | |
|---|---|
| `name = kind(input, second: input)` | A node, with spaces around the `=`. The name shows in the editor: `rakedLines` is "Raked lines". For other names: `hats "Hi-hats" = …` |
| `time.beat` | The second output of a node, by its name. Without one it is the first |
| `_` | An input that stays empty: `render(_, points: dots)` |
| `size=0.1` | A setting, without spaces. Colors are `#rrggbb`, toggles `on` and `off`, choices their words: `mode="Color dodge"` |
| `size+=low*0.2` | A signal drives it: its value times 0.2 is added. `low[2]` is the second channel. A color is driven by its parts: `color.r+=low` |
| `x@0:-0.5,15:0.5:straight` | Keys on the timeline: seconds, value, and how it goes on (`smooth`, `straight`, `hold`, `slowStart`, `slowEnd`) |
| `code="""` … `"""` | Text with several lines. `code=@glow.wgsl` reads a file |
| `code=~` | Keeps the long code that is in the project. `show` writes it so |
| `file=@photo.png` | Puts a file into the project |
| `clip=2..10` | It only runs between these seconds, and its own time starts at 0 |
| `name = group { … }` | Nodes folded into one. Wires go to the nodes in it, not to the group |
| `name = repeat count=5 { … }` | A group that runs many times. `whichCopy()` inside tells the copies apart |
| `skipped`, `nopreview` | Passes on what comes in; draws no picture of itself in the editor |

A node may go on in the next lines, as long as those start with a setting. Any order works. Only a `feedback` may close a circle.

An `edit` has the same lines, and three more:

| | |
|---|---|
| `glow size=0.1` | No `= kind`: only this changes. `screen(colors)` changes its input |
| `glow -size` | Back to its first value, without drives and keys |
| `delete glow` | It goes, and its wires too |

`glow = blur(dot)` in an edit writes the whole node anew. `write` takes the text as the whole project: what it doesn't have goes away. Both leave the other nodes where they were on the graph.

## Making it look good

- **Look, change, look again.** The first version is a sketch. Say what is weak in the picture before you change it, and change one thing at a time.
- **Judge how it moves, not one still.** `--at 4..5:6` shows a second in six steps. Motion is smooth and calm: nothing jumps, appears, or flashes.
- **Beauty comes before reacting to music.** Let the sound change color, light, and size a little. Send it through `smooth`, `envelope`, or a part first, and check with `--signals` that it uses its range.
- **Compose nodes.** Many small nodes that each do one thing, not one big shader. Each step can then be seen and changed.
- **Few colors, chosen.** A dark or a pale ground, one main color and one against it. Leave black black: much plain white means that too much light adds up.
- **Give 3D light and depth**: a `material`, `shadows`, something `around` for its reflections, and enough detail that no edges show.
- **With a camera, the picture is made of the person.** All of it reacts to them. No fixed pattern in the middle, no light that stands still.
- It has to look like something at once and without setup: the examples' music is at `./examples/night-loop.ogg`.

`yggf parts` lists pieces that already work, such as the kick of a song. `yggf add rings.yggf kick music=music` puts one in, and `yggf parts kick` says which of its nodes to use. The examples in `public/examples` are the best source: `yggf show public/examples/lanterns.yggf`.

## What `look` can't tell

It runs from the start to the last moment, so late moments take longer. A camera is a test picture there, the mouse stays still, and nobody presses keys: say so when a project needs them, and let a person try it. It has no opinion on beauty, and warns only of black, flat, white, and still pictures.

## In code

For a project with loops, or hundreds of nodes, write a script with `Build` in `src/flow/build.ts`, as `scripts/slipstream.ts` does. It checks the same things.

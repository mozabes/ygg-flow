/** The command for agents, and for anyone who would rather write a project than draw it. AGENTS.md is its guide. */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG, GROUPS, hex, type NodeKind, type Port, type Setting } from '../nodes/catalog.ts';
import { findKind, write } from '../src/flow/build.ts';
import { apply, camel, doubts, fitPart, handlesOf, lost, show, type Applied } from '../src/flow/text.ts';
import { readFlow, type Flow } from '../src/flow/types.ts';

const HELP = `yggf <command>

  nodes [kind…]                 all kinds of nodes, one line each, or all about some of them
  nodes --find <word>           the kinds that say this word
  show <file.yggf> [node…]      a project as text, or only some nodes or groups of it
                                  Long code is ~ unless you name its node, or say --full
  write <file.yggf> [text]      makes a project of a text file, or of stdin. Over a project that is there,
                                  nodes keep their places, and those that the text doesn't have go
  edit <file.yggf> ['line'…]    changes some of its nodes: the lines are arguments, or stdin
  check <file>                  what is wrong with a project, or with a text
  look <file.yggf>              a picture of four moments, and what is wrong while it runs
                                  --at 1,2.5,8    these moments, in seconds
                                  --at 4..5:6     six moments from 4 to 5, to see how it moves
                                  --node a,b      these nodes instead of the screen
                                  --nodes         all nodes that make something to see
                                  --signals       how far each signal goes
                                  --size 480      how wide each picture is
                                  -o out.png
  parts [name]                  pieces to build with, or the text of one
  add <file.yggf> <part> [name=node…]   puts a part into a project

How the text looks:

  project "Rings" 1280x720 30s
  music = audio() file="./examples/night-loop.ogg"
  low = spectrum(music) bands=1 low=35 high=110
  dot = flat() size=0.1 color=#ff4d6d size+=low*0.2 x@0:-0.5,15:0.5,30:-0.5
  glow = blur(dot) glow=0.8
  screen = screen(glow)

AGENTS.md in the ygg-flow repo has the rest.`;

const args = process.argv.slice(2);
const command = args.shift();
const VALUED = new Set(['--at', '--node', '--size', '--find', '-o']);
const options = new Map<string, string>();
const words: string[] = [];
while (args.length) {
  const it = args.shift()!;
  // A line of an edit may start with a - too, but never with two.
  if (VALUED.has(it)) options.set(it, args.shift() ?? stop(`${it} needs a value.`));
  else if (it.startsWith('--')) options.set(it, '');
  else words.push(it);
}
function stop(message: string): never {
  console.error(message);
  process.exit(1);
}
const FOLDER = fileURLToPath(new URL('../parts/', import.meta.url));
const stdin = () =>
  process.stdin.isTTY ? stop('Give the text as an argument, or through stdin.') : readFileSync(0, 'utf8');
const isProject = (text: string) => text.trimStart().startsWith('{');
function open(path: string | undefined): Flow {
  if (!path) stop(`Which file? yggf ${command} <file.yggf>`);
  if (!existsSync(path)) stop(`There is no file ${path}.`);
  try {
    return readFlow(readFileSync(path, 'utf8'));
  } catch (e) {
    return stop(`${path}: ${(e as Error).message}`);
  }
}

// --- Nodes ---

const port = (it: Port, isOnly: boolean) => {
  const name = camel(it.name);
  const type = name === it.type || (isOnly && !it.optional) ? '' : `:${it.type}`;
  return `${isOnly && !it.optional ? it.type : name}${type}${it.optional ? '?' : ''}`;
};
const ports = (list: Port[]) => list.map((it) => port(it, list.length === 1)).join(', ');
const brief = (it: NodeKind) =>
  `${it.kind}(${ports(it.inputs)})${it.outputs.length ? ` -> ${ports(it.outputs)}` : ''}  ${it.about}`;
function about(it: Setting): string {
  const value =
    it.kind === 'color'
      ? `${hex(it.value)}, a color`
      : it.kind === 'toggle'
        ? it.value
          ? 'on'
          : 'off'
        : it.kind === 'choice'
          ? it.options.map((o, i) => (i === it.value ? `[${o}]` : o)).join(' | ')
          : it.kind === 'number'
            ? `${it.value} (${it.min} to ${it.max}${it.step === 1 ? ', whole' : ''}` +
              `${it.isFixed ? ', can’t be driven' : ''})`
            : it.value.includes('\n')
              ? `starts as\n${it.value.replace(/^/gm, '      ')}\n   `
              : `${JSON.stringify(it.value)}, ${it.kind}`;
  return `  ${it.key}: ${value}  ${it.label}${it.help ? `. ${it.help}` : ''}`;
}
function nodes(): string {
  if (words.length)
    return words
      .map((word) => {
        const it = findKind(word);
        const names = (list: Port[]) =>
          list.map((p) => `${camel(p.name)} (${p.type}${p.optional ? ', optional' : ''})`).join(', ') || 'none';
        return [
          `${it.kind}: ${it.label}. ${it.about}`,
          `  inputs: ${names(it.inputs)}`,
          `  outputs: ${names(it.outputs)}`,
          ...it.settings.map(about),
        ].join('\n');
      })
      .join('\n\n');
  const find = options.get('--find')?.toLowerCase();
  return (
    GROUPS.map((group) => {
      const list = CATALOG.filter(
        (it) => it.group === group && (!find || JSON.stringify(it).toLowerCase().includes(find)),
      );
      return list.length ? `# ${group}\n${list.map(brief).join('\n')}` : '';
    })
      .filter(Boolean)
      .join('\n\n') || `No kind says ${find}.`
  );
}

// --- Projects ---

const TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.csv': 'text/csv',
  '.json': 'application/json',
};
/** Files are looked for beside the text, or where the command runs. */
const reader = (folder: string) => (path: string) => {
  const at = [resolve(folder, path), resolve(path)].find((it) => existsSync(it));
  if (!at) throw new Error(`There is no file ${path}.`);
  const bytes = readFileSync(at);
  return {
    text: bytes.toString('utf8'),
    name: basename(at),
    asset: { type: TYPES[extname(at).toLowerCase()] ?? 'application/octet-stream', data: bytes.toString('base64') },
  };
};
/** What the engine says about formulas and such. Shaders need a graphics card, so `look` tests those. */
async function engineSays(flow: Flow): Promise<string[]> {
  const it = await import('../test/fake.ts').then(
    (fake) => fake.openFake(),
    () => null,
  );
  if (!it) return ['The engine isn’t built, so formulas weren’t tested: npm run engine'];
  it.setFlow(flow);
  const handles = handlesOf(flow);
  for (let i = 0; i < 3; i++)
    it.run(
      flow.nodes.map((n) => n.id),
      i / 60,
    );
  return [...it.problems]
    .filter(([id, text]) => text && handles.has(id))
    .map(([id, text]) => `${handles.get(id)}: ${text}`);
}
function tell(errors: string[], warnings: string[]) {
  for (const it of errors) console.log(`error: ${it}`);
  for (const it of warnings) console.log(`warning: ${it}`);
}
const said = (it: Applied) => it.problems.map((p) => `${p.line ? `line ${p.line}: ` : ''}${p.text}`);
/** Saves what an edit made, unless something is wrong with it. */
async function save(path: string, it: Applied, before: Flow | null) {
  if (it.problems.length) {
    tell(said(it), []);
    stop(`${path} is as it was.`);
  }
  const parts = [
    ['new', it.added],
    ['changed', it.changed],
    ['gone', it.gone],
  ] as const;
  writeFileSync(path, write(it.flow));
  console.log(
    `${path}: ${it.flow.nodes.length} nodes. ${
      parts
        .filter(([, list]) => list.length)
        .map(([word, list]) => `${list.length} ${word}${list.length <= 12 ? ` (${list.join(', ')})` : ''}`)
        .join(', ') || 'Nothing changed'
    }.`,
  );
  for (const [from, to] of it.renamed) console.log(`${from} is called ${to} in the project.`);
  tell([], [...(await engineSays(it.flow)), ...doubts(it.flow, before)]);
}
function moments(flow: Flow): number[] {
  const at = options.get('--at');
  if (!at)
    return options.has('--nodes') || options.has('--node')
      ? [Math.min(4, flow.length)]
      : [0.05, 0.25, 0.5, 0.9].map((share) => Number((Math.min(flow.length, 16) * share).toFixed(2)));
  const range = at.match(/^([\d.]+)\.\.([\d.]+)(?::(\d+))?$/);
  const list = range
    ? Array.from(
        { length: Number(range[3] ?? 6) },
        (_, i, n = Number(range[3] ?? 6)) =>
          Number(range[1]) + ((Number(range[2]) - Number(range[1])) * i) / Math.max(1, n - 1),
      )
    : at.split(',').map(Number);
  if (!list.length || list.length > 24 || list.some((it) => !Number.isFinite(it) || it < 0 || it > 600))
    stop('--at takes up to 24 moments up to 600 s, such as 1,2.5,8 or 4..5:6');
  return list.sort((a, b) => a - b);
}
const LIVE: Record<string, string> = {
  camera: 'a test picture',
  microphone: 'beeps',
  tabSound: 'the music of the examples',
  window: 'nothing',
  mouse: 'a mouse that stays still',
  keyboard: 'no keys',
  gamepad: 'nothing',
  midi: 'nothing',
  messages: 'nothing',
  button: 'no press',
  pad: 'where it was left',
};
async function looking() {
  const [path] = words;
  const flow = open(path);
  const { look } = await import('./look.ts');
  const size = Number(options.get('--size') ?? 480);
  if (!(size >= 64 && size <= 1920)) stop('--size is from 64 to 1920.');
  const handles = handlesOf(flow);
  const named = options.get('--node')?.split(',');
  const all = options.has('--nodes')
    ? flow.nodes.filter((it) => findOutputs(it.kind) && !['note'].includes(it.kind)).map((it) => handles.get(it.id)!)
    : null;
  const seen = await look({ flow, times: moments(flow), nodes: named ?? all, size }).catch(async (e: Error) => {
    // The dev server opens the page anew when somebody saves a file of the app.
    if (/context was destroyed|detached/i.test(e.message))
      return look({ flow, times: moments(flow), nodes: named ?? all, size });
    return stop(e.message);
  });
  const out = options.get('-o') ?? join(tmpdir(), 'yggf', `${basename(path, '.yggf')}.png`);
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, seen.png);
  console.log(out);
  const { frames } = seen;
  const warnings: string[] = [];
  const every = (test: (it: (typeof frames)[number]) => boolean) => frames.length > 0 && frames.every(test);
  if (every((it) => it.bright < 0.004 && it.varies < 0.004)) warnings.push('All of it is black.');
  else if (every((it) => it.varies < 0.004)) warnings.push('It is one flat color.');
  const white = frames.filter((it) => it.white > 0.35);
  if (white.length)
    warnings.push(`Much of it is plain white at ${white.map((it) => `${it.time.toFixed(1)} s`).join(', ')}.`);
  if (frames.length > 1 && frames.slice(1).every((it) => it.moved < 0.001))
    warnings.push('Nothing moves between these moments.');
  const live = [...new Set(flow.nodes.map((it) => it.kind))].filter((it) => LIVE[it]);
  if (options.has('--signals'))
    for (const it of seen.signals)
      console.log(
        `${it.handle}: ${
          it.ranges
            .slice(0, 8)
            .map(([low, high]) => (low === high ? `${short(low)} all the time` : `${short(low)} to ${short(high)}`))
            .join(', ') || 'nothing'
        }${it.ranges.length > 8 ? `, and ${it.ranges.length - 8} more channels` : ''}`,
      );
  if (live.length) console.log(`Here ${live.map((it) => `${it} is ${LIVE[it]}`).join(', ')}.`);
  tell(seen.problems, warnings);
  if (seen.problems.length) process.exitCode = 1;
}
const short = (it: number) => String(Number(it.toPrecision(3)));
const findOutputs = (kind: string) => CATALOG.some((it) => it.kind === kind && it.outputs.length > 0);

const partFiles = () =>
  readdirSync(FOLDER)
    .filter((it) => it.endsWith('.txt'))
    .map((it) => it.slice(0, -4));
const part = (name: string | undefined) =>
  name && partFiles().includes(name)
    ? readFileSync(join(FOLDER, `${name}.txt`), 'utf8')
    : stop(`There is no part ${name}. There is ${partFiles().join(', ')}.`);

try {
  switch (command) {
    case 'nodes':
      console.log(nodes());
      break;
    case 'show': {
      const [path, ...only] = words;
      process.stdout.write(show(open(path), { only, isFull: only.length > 0 || options.has('--full') }));
      break;
    }
    case 'write': {
      const [path, from] = words;
      if (!path) stop('Which file? yggf write <file.yggf> [text]');
      const text = from ? readFileSync(from, 'utf8') : stdin();
      if (isProject(text)) stop('This is a project already, not text.');
      const before = existsSync(path) ? open(path) : null;
      await save(path, apply(before, text, { read: reader(from ? dirname(from) : '.') }), before);
      break;
    }
    case 'edit': {
      const [path, ...lines] = words;
      const before = open(path);
      await save(
        path,
        apply(before, lines.length ? lines.join('\n') : stdin(), { isEdit: true, read: reader('.') }),
        before,
      );
      break;
    }
    case 'check': {
      const [path] = words;
      const text = path && existsSync(path) ? readFileSync(path, 'utf8') : stop(`There is no file ${path ?? ''}.`);
      const it = isProject(text)
        ? { flow: open(path), errors: lost(text) }
        : (({ flow, ...rest }) => ({ flow, errors: said({ flow, ...rest }) }))(
            apply(null, text, { read: reader(dirname(path)) }),
          );
      // The project's own wires and drives, as `edit` sees them.
      if (isProject(text)) it.errors.push(...said(apply(it.flow, '', { isEdit: true })));
      const engine = it.errors.length ? [] : await engineSays(it.flow);
      tell([...it.errors, ...engine], it.errors.length ? [] : doubts(it.flow));
      if (it.errors.length || engine.length) process.exitCode = 1;
      else console.log(`ok, ${it.flow.nodes.length} nodes`);
      break;
    }
    case 'look':
      await looking();
      break;
    case 'parts':
      console.log(
        words[0]
          ? part(words[0]).trimEnd()
          : partFiles()
              .map(
                (it) =>
                  `${it}: ${part(it)
                    .split('\n')
                    .filter((line) => line.startsWith('# '))
                    .map((line) => line.slice(2))
                    .join(' ')}`,
              )
              .join('\n'),
      );
      break;
    case 'add': {
      const [path, name, ...given] = words;
      const flow = open(path);
      const { parsed, needs } = fitPart(
        part(name),
        flow,
        Object.fromEntries(given.map((it) => it.split('=') as [string, string])),
      );
      if (needs.length) stop(`${name} needs ${needs.map((it) => `${it}=<a node of ${path}>`).join(' ')}`);
      await save(path, apply(flow, parsed, { isEdit: true }), flow);
      break;
    }
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      console.log(HELP);
      break;
    default:
      stop(`There is no command ${command}.\n\n${HELP}`);
  }
} catch (e) {
  stop((e as Error).message);
}

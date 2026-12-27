/**
 * `public/engine.wasm` is in the repo, as few people have the Rattle compiler. This says whether it was made from the
 * engine that is here, and `write` notes that it was.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const NOTE = 'engine/built-from.txt';
const files = ['engine/src', 'order/src']
  .flatMap((folder) => readdirSync(folder, { recursive: true, encoding: 'utf8' }).map((it) => `${folder}/${it}`))
  .filter((it) => it.endsWith('.rt'))
  .sort();
const hash = createHash('sha256');
for (const it of files) hash.update(it).update(readFileSync(it));
const now = `${hash.digest('hex')}\n`;

if (process.argv[2] === 'write') writeFileSync(NOTE, now);
else if (readFileSync(NOTE, 'utf8') !== now) {
  console.error(
    'public/engine.wasm is older than the engine or the catalog. Run `npm run engine`, which needs Rattle.',
  );
  process.exitCode = 1;
}

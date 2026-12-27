/** Fails when a line of code is too long. The formatters can't break the shaders, which are inside of strings. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const MOST = 120;
const CODE = /\.(ts|tsx|css|rt|sh|html)$/;
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' });
const long = files
  .split('\n')
  .filter((file) => CODE.test(file) && !file.startsWith('vendor/') && existsSync(file))
  .flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .flatMap((line, i) => (line.length > MOST ? [`${file}:${i + 1} has ${line.length} characters`] : [])),
  );
if (long.length) {
  console.error(`${long.join('\n')}\nA line can have ${MOST}.`);
  process.exit(1);
}

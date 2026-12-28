/** Where the engine runs: the wasm, and all that draws. So a slow frame doesn't hold up the page, nor the other way. */
import { Link, type Port } from './link.ts';
import { Runner } from './runner.ts';
import type { EngineSide, PageSide } from './sides.ts';

const mine: Partial<EngineSide> = {
  open: async (change, wasm, base) => {
    const runner = await Runner.open(change, wasm, base, page);
    if (!runner) return false;
    Object.assign(mine, runner.side);
    // For the tests, as `flow` is on the page.
    Object.assign(self, { flow: runner });
    return true;
  },
};
const page = new Link<PageSide>(self as unknown as Port, mine);

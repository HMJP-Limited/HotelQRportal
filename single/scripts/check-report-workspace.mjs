// Production builds can share a dependency cache across release worktrees.
// Verify the resolved workspace sources before bundling a different checkout.
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';

const local = fileURLToPath(new URL('../packages/report-ui/src', import.meta.url));
const requireFromApp = createRequire(resolve('package.json'));
const actual = dirname(requireFromApp.resolve('@hotelqr/report-ui/people'));
if (realpathSync(local) !== realpathSync(actual)) {
  for (const name of readdirSync(local, { recursive: true })) {
    if (!/\.(?:tsx?|css|jsx?)$/.test(name)) continue;
    if (!readFileSync(join(local, name)).equals(readFileSync(join(actual, name)))) {
      throw new Error(
        'Stale report-ui dependency in ' +
          process.cwd() +
          '. Relink the workspace before building. File ' +
          name,
      );
    }
  }
}

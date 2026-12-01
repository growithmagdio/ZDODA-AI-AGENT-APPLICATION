// Bundles the Express API for Vercel into apps/functions/dist-vercel/server.mjs.
// Workspace packages (@zdoda/shared) are inlined; npm dependencies stay external and are
// traced by Vercel from apps/functions/node_modules. Imported by /api/index.mjs at the repo root.
import { build } from 'esbuild';
import { readFileSync, rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const out = join(root, 'dist-vercel');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [join(root, 'src/vercel.ts')],
  outfile: join(out, 'server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: 'inline',
  external: Object.keys(pkg.dependencies),
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  logLevel: 'info',
});
console.log('vercel API bundle ready → apps/functions/dist-vercel/server.mjs');

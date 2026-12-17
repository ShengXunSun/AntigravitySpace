import { build } from 'esbuild';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

await build({
  entryPoints: [resolve(__dirname, 'src/main.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: resolve(__dirname, 'dist/main.cjs'),
  external: ['electron', 'bufferutil', 'utf-8-validate'],
  alias: {
    '@antigravity-space/server': resolve(rootDir, 'server/src/index.ts'),
    '@antigravity-space/shared': resolve(rootDir, 'shared/src/index.ts'),
    '@daily-space/core/browser': resolve(rootDir, 'space-core/src/browser.ts'),
    '@daily-space/core/schema': resolve(rootDir, 'space-core/src/schema.ts'),
    '@daily-space/core/schedule': resolve(rootDir, 'space-core/src/schedule.ts'),
    '@daily-space/core/weather': resolve(rootDir, 'space-core/src/weather.ts'),
    '@daily-space/core/news': resolve(rootDir, 'space-core/src/news.ts'),
    '@daily-space/core/store': resolve(rootDir, 'space-core/src/store.ts'),
    '@daily-space/core': resolve(rootDir, 'space-core/src/index.ts'),
  },
  sourcemap: true,
});

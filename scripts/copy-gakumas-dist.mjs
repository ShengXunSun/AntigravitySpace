import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const srcRoot = resolve(repoRoot, 'third_party/gakumas-stage');
const dstRoot = resolve(repoRoot, 'web/dist/gakumas-stage');

if (!existsSync(srcRoot)) {
  console.log('copy-gakumas-dist: third_party/gakumas-stage not present, skipping.');
  process.exit(0);
}

let copied = 0;
let skipped = 0;

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const src = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(src);
    } else if (entry.isFile()) {
      const rel = relative(srcRoot, src);
      const dst = join(dstRoot, rel);
      const sStat = statSync(src);
      if (existsSync(dst)) {
        const dStat = statSync(dst);
        if (dStat.size === sStat.size && Math.abs(dStat.mtimeMs - sStat.mtimeMs) < 5) {
          skipped += 1;
          continue;
        }
      }
      mkdirSync(dirname(dst), { recursive: true });
      copyFileSync(src, dst);
      copied += 1;
    }
  }
}

walk(srcRoot);
console.log(`copy-gakumas-dist: copied=${copied} skipped=${skipped}`);

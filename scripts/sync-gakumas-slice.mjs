import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const srcArg =
  (process.argv[2] && !process.argv[2].startsWith('-') ? process.argv[2] : '') ||
  (process.env.GAKUMAS_PLAYER_DIR ?? '').trim();
if (!srcArg) {
  console.error('Usage: node scripts/sync-gakumas-slice.mjs <path-to-Gakumas-Player> (or set GAKUMAS_PLAYER_DIR)');
  process.exit(1);
}
const srcRoot = resolve(srcArg);
const destRoot = resolve(repoRoot, 'third_party/gakumas-stage');

const BANNED_FILENAMES = new Set([
  'beat-chat.js',
  'chat-transport.js',
  'kotone-protocol.js',
  'gakumas-player.js',
  'gakumas-player.html',
  'sandbox-chat.js',
  'sandbox-free.js',
  'sandbox-free.html',
  'fish-tts.js',
  'free-chat-tts.js',
  'irodori-tts.js',
  'irodori-gradio.mjs',
  'irodori-caption-server.py',
  'server.mjs',
  'live-export-server.mjs',
  'tcg-duel.html',
]);

const BANNED_PATTERNS = [
  /meowssiah/i,
  /gpGeminiJailbreak/i,
  /tts\.sawadaz\.xyz/i,
  /tailwindcss\.com/i,
  /\bchild_process\b/,
];

const MANIFEST_FILES = [
  'library.json',
  'gakumas-motion-map.json',
  'resource-manifest.json',
  'outfit-manifest.json',
  'gakumas-secondary-motion.json',
  'secondary-motion-manifest.json',
  'LICENSE',
];

function traceEntryModules(root, entries) {
  const importRe =
    /(?:import|export)\s+(?:[^'"()]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|new URL\(\s*['"]([^'"]+)['"]/g;
  const seen = new Set();
  const stack = [...entries];
  while (stack.length > 0) {
    const cur = stack.pop();
    const norm = normalize(cur).replace(/\\/g, '/');
    if (seen.has(norm) || norm.startsWith('vendor/')) continue;
    const full = join(root, norm);
    if (!existsSync(full) || !statSync(full).isFile()) continue;
    seen.add(norm);
    const txt = readFileSync(full, 'utf8');
    let m;
    while ((m = importRe.exec(txt)) !== null) {
      const raw = (m[1] || m[2] || m[3] || '').split('?')[0].split('#')[0];
      if (!raw.startsWith('.') || !/\.(m?js)$/.test(raw)) continue;
      const next = relative(root, resolve(dirname(full), raw)).replace(/\\/g, '/');
      if (!next.startsWith('..') && !next.startsWith('vendor/')) {
        stack.push(next);
      }
    }
  }
  return [...seen].sort();
}

function collectFilesRecursive(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFilesRecursive(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

if (!existsSync(join(srcRoot, 'live-portrait.js'))) {
  console.error(`Source Gakumas-Player directory missing live-portrait.js: ${srcRoot}`);
  process.exit(1);
}

const ownModules = traceEntryModules(srcRoot, ['live-portrait.js']);
const copyList = [];

for (const rel of ownModules) copyList.push(rel);
for (const rel of MANIFEST_FILES) {
  if (!existsSync(join(srcRoot, rel))) {
    console.error(`Missing required manifest/license file: ${rel}`);
    process.exit(1);
  }
  copyList.push(rel);
}
for (const sub of ['vendor/three', 'secondary-motion-profiles', 'assets/props']) {
  for (const full of collectFilesRecursive(join(srcRoot, sub))) {
    const rel = relative(srcRoot, full).replace(/\\/g, '/');
    if (rel.toLowerCase().endsWith('.glb') && statSync(full).size > 1024 * 1024) {
      console.error(`Unexpected >1 MiB GLB in allow-listed dir: ${rel}`);
      process.exit(1);
    }
    copyList.push(rel);
  }
}

for (const rel of copyList) {
  const base = rel.split('/').pop().toLowerCase();
  if (BANNED_FILENAMES.has(base)) {
    console.error(`Refusing to copy banned file: ${rel}`);
    process.exit(1);
  }
  if (!rel.startsWith('vendor/') && /\.(m?js|html|css|py)$/.test(base)) {
    const txt = readFileSync(join(srcRoot, rel), 'utf8');
    for (const pat of BANNED_PATTERNS) {
      if (pat.test(txt)) {
        console.error(`Banned pattern ${pat} matched in ${rel}`);
        process.exit(1);
      }
    }
  }
}

if (existsSync(destRoot)) {
  rmSync(destRoot, { recursive: true, force: true });
}
mkdirSync(destRoot, { recursive: true });

let totalBytes = 0;
for (const rel of copyList) {
  const src = join(srcRoot, rel);
  const dst = join(destRoot, rel);
  mkdirSync(dirname(dst), { recursive: true });
  copyFileSync(src, dst);
  totalBytes += statSync(src).size;
}

console.log(
  JSON.stringify({
    ok: true,
    ownModules: ownModules.length,
    totalFiles: copyList.length,
    totalMB: Number((totalBytes / 1_048_576).toFixed(2)),
    destRoot,
  }),
);

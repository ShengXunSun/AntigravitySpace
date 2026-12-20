#!/usr/bin/env node
/**
 * Prefetches and SHA-256-verifies the Option A 100% offline Gakumas 3D asset pack:
 *   - All 16 idols' default costume packs (library.json -> idol.pack)
 *   - All 35-cue body/face motions (COMPANION_CUE_IDS via gakumas-motion-map.json)
 *   - Additive idle preview motions (motions/cmn-idle-preview/)
 *   - 3D facial effects (assets/ where delivery !== 'frontend')
 *
 * Reuses already-verified files from --seed-cache before downloading missing files
 * from the pinned R2 manifest origin. Every file is verified for exact byte length
 * and SHA-256 digest before moving into --out.
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const stageDir = resolve(repoRoot, 'third_party/gakumas-stage');

const CUE_FAMILIES = [
  'idle',
  'glad',
  'koufun',
  'yaruki',
  'doya',
  'tereru',
  'piece',
  'kime',
  'ojigi',
  'yes',
  'no',
  'think',
  'ask',
  'henji',
  'anshin',
  'odoroku',
  'angry',
  'akireru',
  'sad',
  'cry',
  'kuyashigaru',
  'kobiru',
  'yubisasi',
  'kohon',
  'clap',
  'bye',
  'akubi',
  'sit',
  'takawarai',
  'niramu',
  'yarukinashi',
  'tanoshimu',
  'kakutou',
  'tameiki',
  'komaru',
];

const SHA256_RE = /^[a-f0-9]{64}$/i;
const UPSTREAM_RAW_FALLBACK =
  'https://raw.githubusercontent.com/a1415102876-alt/Gakumas-Player/431d05b7ac88ebbbeffa1c8ad6483e13b6e89aaf';

function parseArgs(argv) {
  const opts = {
    out: '',
    seedCache: '',
    concurrency: 6,
    timeoutMs: 90_000,
    retries: 3,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out') opts.out = argv[++i] ?? '';
    else if (arg === '--seed-cache') opts.seedCache = argv[++i] ?? '';
    else if (arg === '--concurrency') opts.concurrency = Math.max(1, Math.min(12, Number(argv[++i]) || 6));
    else if (arg === '--timeout-ms') opts.timeoutMs = Math.max(10_000, Number(argv[++i]) || 90_000);
    else if (arg === '--retries') opts.retries = Math.max(1, Math.min(6, Number(argv[++i]) || 3));
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!opts.out) {
    throw new Error('Usage: node scripts/prefetch-offline-gakumas.mjs --out <dir> [--seed-cache <existing-cache-dir>]');
  }
  return {
    ...opts,
    out: resolve(opts.out),
    seedCache: opts.seedCache ? resolve(opts.seedCache) : '',
  };
}

async function computeSha256(filePath) {
  return new Promise((resolveHash, rejectHash) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolveHash(hash.digest('hex')));
    stream.on('error', rejectHash);
  });
}

async function isVerifiedFile(filePath, row) {
  if (!existsSync(filePath)) return false;
  const st = statSync(filePath);
  if (!st.isFile() || st.size !== Number(row.size)) return false;
  if (!SHA256_RE.test(String(row.hash ?? ''))) return true;
  const digest = await computeSha256(filePath);
  return digest === String(row.hash).toLowerCase();
}

function collectOptionAKeys() {
  const lib = JSON.parse(readFileSync(join(stageDir, 'library.json'), 'utf8'));
  const rm = JSON.parse(readFileSync(join(stageDir, 'resource-manifest.json'), 'utf8'));
  const mm = JSON.parse(readFileSync(join(stageDir, 'gakumas-motion-map.json'), 'utf8'));
  const assets = rm.assets ?? {};
  const upstreamBase = String(lib?.r2?.baseUrl ?? '').replace(/\/+$/, '');
  if (!upstreamBase.startsWith('https://')) {
    throw new Error(`Invalid r2.baseUrl in library.json: ${upstreamBase}`);
  }

  const keys = new Set();

  // 1. All 16 idols' default costume packs.
  for (const idol of lib.idols ?? []) {
    const pack = String(idol?.pack ?? '');
    const prefix = String(lib?.packs?.[pack]?.r2Prefix ?? pack).replace(/^\/+|\/+$/g, '');
    if (!prefix) continue;
    for (const [key, row] of Object.entries(assets)) {
      if (key.startsWith(`${prefix}/`) && row?.delivery !== 'frontend') {
        keys.add(key);
      }
    }
  }

  // 2. All 35-cue body and face motions across common + idol-specific pools.
  const motionByStem = new Map();
  for (const key of Object.keys(assets)) {
    if (!key.startsWith('motions/')) continue;
    const stem = basename(key, extname(key)).toLowerCase();
    if (!motionByStem.has(stem)) motionByStem.set(stem, key);
    const dashed = stem.replace(/_/g, '-');
    if (!motionByStem.has(dashed)) motionByStem.set(dashed, key);
  }
  const cueSet = new Set(CUE_FAMILIES);
  for (const bucket of mm.buckets ?? []) {
    for (const fam of bucket.families ?? []) {
      if (!cueSet.has(fam.id)) continue;
      for (const item of fam.items ?? []) {
        for (const stem of [item.body, item.face]) {
          if (!stem) continue;
          const lower = String(stem).toLowerCase();
          const found = motionByStem.get(lower.replace(/_/g, '-')) ?? motionByStem.get(lower);
          if (found && assets[found]?.delivery !== 'frontend') {
            keys.add(found);
          }
        }
      }
    }
  }

  // 3. Additive idle preview motions and 3D facial effects.
  for (const [key, row] of Object.entries(assets)) {
    if (row?.delivery === 'frontend') continue;
    if (key.startsWith('motions/cmn-idle-preview/') || key.startsWith('assets/')) {
      keys.add(key);
    }
  }

  const ordered = [...keys].sort();
  return { upstreamBase, assets, ordered };
}

async function downloadAndVerify(upstreamBase, key, row, targetPath, timeoutMs) {
  mkdirSync(dirname(targetPath), { recursive: true });
  const encodedKey = key.split('/').map(encodeURIComponent).join('/');
  const primaryUrl = `${upstreamBase}/${encodedKey}`;
  let res = await fetch(primaryUrl, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 404 && key.startsWith('assets/')) {
    await res.body?.cancel().catch(() => undefined);
    res = await fetch(`${UPSTREAM_RAW_FALLBACK}/${encodedKey}`, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`HTTP ${res.status} for ${key}`);
  }
  const expectedSize = Number(row.size);
  const declaredLen = Number(res.headers.get('content-length'));
  if (Number.isFinite(declaredLen) && declaredLen > 0 && declaredLen !== expectedSize) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`Content-Length mismatch for ${key}: expected ${expectedSize}, got ${declaredLen}`);
  }

  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  try {
    const hash = createHash('sha256');
    let written = 0;
    const writer = createWriteStream(tmpPath);
    const done = new Promise((resW, rejW) => {
      writer.once('finish', resW);
      writer.once('error', rejW);
    });
    if (res.body) {
      const reader = res.body.getReader();
      while (true) {
        const { done: eof, value } = await reader.read();
        if (eof) break;
        written += value.byteLength;
        if (written > expectedSize) {
          await reader.cancel().catch(() => undefined);
          writer.destroy();
          throw new Error(`Exceeded expected byte size for ${key}`);
        }
        hash.update(value);
        if (!writer.write(value)) {
          await new Promise((r) => writer.once('drain', r));
        }
      }
    } else {
      const buf = Buffer.from(await res.arrayBuffer());
      written = buf.byteLength;
      hash.update(buf);
      writer.write(buf);
    }
    writer.end();
    await done;

    if (written !== expectedSize) {
      throw new Error(`Byte size mismatch for ${key}: expected ${expectedSize}, got ${written}`);
    }
    if (SHA256_RE.test(String(row.hash ?? ''))) {
      const actual = hash.digest('hex');
      if (actual !== String(row.hash).toLowerCase()) {
        throw new Error(`SHA-256 mismatch for ${key}`);
      }
    }
    renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

async function main() {
  const opts = parseArgs(process.argv);
  mkdirSync(opts.out, { recursive: true });

  const { upstreamBase, assets, ordered } = collectOptionAKeys();
  const totalBytes = ordered.reduce((acc, k) => acc + Number(assets[k]?.size ?? 0), 0);
  console.log(
    `Prefetching Option A offline Gakumas pack: ${ordered.length} files (${(totalBytes / 1048576).toFixed(2)} MB) -> ${opts.out}`,
  );

  let alreadyPresent = 0;
  let copiedFromSeed = 0;
  let downloaded = 0;
  let downloadedBytes = 0;
  let completed = 0;
  const failures = [];
  let cursor = 0;
  const startedAt = Date.now();

  const worker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= ordered.length) break;
      const key = ordered[idx];
      const row = assets[key];
      const targetPath = join(opts.out, ...key.split('/'));

      try {
        if (await isVerifiedFile(targetPath, row)) {
          alreadyPresent += 1;
        } else if (opts.seedCache) {
          const seedPath = join(opts.seedCache, ...key.split('/'));
          if (await isVerifiedFile(seedPath, row)) {
            mkdirSync(dirname(targetPath), { recursive: true });
            copyFileSync(seedPath, targetPath);
            copiedFromSeed += 1;
          } else {
            await fetchWithRetries(upstreamBase, key, row, targetPath, opts);
            downloaded += 1;
            downloadedBytes += Number(row.size);
          }
        } else {
          await fetchWithRetries(upstreamBase, key, row, targetPath, opts);
          downloaded += 1;
          downloadedBytes += Number(row.size);
        }
      } catch (err) {
        failures.push({ key, error: err instanceof Error ? err.message : String(err) });
      }

      completed += 1;
      if (completed % 100 === 0 || completed === ordered.length) {
        const secs = ((Date.now() - startedAt) / 1000).toFixed(1);
        console.log(
          `  [${completed}/${ordered.length}] present=${alreadyPresent} seeded=${copiedFromSeed} downloaded=${downloaded} (${(downloadedBytes / 1048576).toFixed(1)} MB) elapsed=${secs}s`,
        );
      }
    }
  };

  await Promise.all(Array.from({ length: opts.concurrency }, () => worker()));

  if (failures.length > 0) {
    console.error(`Prefetch FAILED with ${failures.length} error(s):`);
    for (const f of failures.slice(0, 20)) {
      console.error(`  - ${f.key}: ${f.error}`);
    }
    process.exit(1);
  }

  console.log(
    JSON.stringify({
      ok: true,
      totalFiles: ordered.length,
      totalMB: Number((totalBytes / 1048576).toFixed(2)),
      alreadyPresent,
      copiedFromSeed,
      downloaded,
      downloadedMB: Number((downloadedBytes / 1048576).toFixed(2)),
      outDir: opts.out,
    }),
  );
}

async function fetchWithRetries(upstreamBase, key, row, targetPath, opts) {
  let lastErr;
  for (let attempt = 1; attempt <= opts.retries; attempt += 1) {
    try {
      await downloadAndVerify(upstreamBase, key, row, targetPath, opts.timeoutMs);
      return;
    } catch (err) {
      lastErr = err;
      if (attempt < opts.retries) {
        await new Promise((r) => setTimeout(r, attempt * 1500));
      }
    }
  }
  throw lastErr;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack ?? err.message : String(err));
  process.exit(1);
});

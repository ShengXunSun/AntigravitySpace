#!/usr/bin/env node
/**
 * Builds and audits the self-contained GitHub Release bundle for AntigravitySpace:
 *   1. AntigravitySpace-v<ver>-win-x64-app.zip         (unpacked Electron app, zero data/)
 *   2. AntigravitySpace-v<ver>-tts-engine-and-voices.zip (speech.cpp + 70 .voice.gguf)
 *   3. Irodori-TTS-1.3B-v5-F16.gguf.part1 + .part2      (< 1.95 GiB each, under GitHub 2 GiB cap)
 *   4. AntigravitySpace-v<ver>-gakumas-3d-pack.zip      (SHA-256 verified offline 3D cache)
 *   5. Assemble-AntigravitySpace.cmd + .ps1 + SHA256SUMS.txt
 *
 * Enforces strict hygiene gates: refuses any user data/, credentials, state JSONs,
 * unallowlisted TTS files, or unverified 3D assets.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const stageDir = resolve(repoRoot, 'third_party/gakumas-stage');

const MAX_GITHUB_ASSET_BYTES = Math.floor(1.95 * 1024 * 1024 * 1024);
const GGUF_PART_BYTES = 1_500_000_000; // ~1.40 GiB per part (safely under 2 GiB cap)
const MODEL_FILENAME = 'Irodori-TTS-1.3B-v5-F16.gguf';
const SHA256_RE = /^[a-f0-9]{64}$/i;
const ROSTER_VOICE_FILE_RE =
  /^(kotone|mao|temari|china|hiro|saki|ume|rinami|sumika|lilja|sena|misuzu|tsubame|asari|rinha)(?:_(?:happy|excited|gentle|soft))?\.voice\.gguf$/i;

const BANNED_RELEASE_NAMES = [
  /(^|\/)data(\/|$)/i,
  /(^|\/)workspace-auth\.json$/i,
  /(^|\/)client_secret[^/]*\.json$/i,
  /(^|\/)spaces\.json$/i,
  /(^|\/)cache\.json$/i,
  /(^|\/)tts-config\.json$/i,
  /(^|\/)automations\.json$/i,
  /(^|\/)companion-sessions\.json$/i,
  /(^|\/)agent-permissions\.json$/i,
  /(^|\/)agent-model-prefs\.json$/i,
  /(^|\/)reminder-settings\.json$/i,
  /(^|\/)calendar-notifications\.json$/i,
  /(^|\/)reminder-log\.json$/i,
  /(^|\/)\.env(\.|$)/i,
  /\.jsonl$/i,
  /\.log$/i,
];

function parseArgs(argv) {
  const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
  const opts = {
    version: String(pkg.version || '2.7.0'),
    appDir: resolve(repoRoot, 'release/win-unpacked'),
    speechDir: '',
    gakumasCache: '',
    outDir: '',
    tmpDir: '',
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--version') opts.version = (argv[++i] ?? '').replace(/^v/i, '');
    else if (arg === '--app-dir') opts.appDir = resolve(argv[++i] ?? '');
    else if (arg === '--speech-dir') opts.speechDir = resolve(argv[++i] ?? '');
    else if (arg === '--gakumas-cache') opts.gakumasCache = resolve(argv[++i] ?? '');
    else if (arg === '--out') opts.outDir = resolve(argv[++i] ?? '');
    else if (arg === '--tmp') opts.tmpDir = resolve(argv[++i] ?? '');
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!opts.speechDir || !opts.gakumasCache || !opts.outDir) {
    throw new Error(
      'Usage: node scripts/build-standalone-release.mjs --speech-dir <dir> --gakumas-cache <dir> --out <dir> [--app-dir <dir>] [--version <x.y.z>]',
    );
  }
  if (!opts.tmpDir) {
    opts.tmpDir = join(opts.outDir, '_staging_tmp');
  }
  return opts;
}

function walkFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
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

function zipDirectory(sourceDir, destZip, compressionLevel = 'Fastest') {
  if (existsSync(destZip)) rmSync(destZip, { force: true });
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory($env:AGY_ZIP_SRC, $env:AGY_ZIP_DST, [System.IO.Compression.CompressionLevel]::${compressionLevel}, $false)`,
    ],
    {
      stdio: 'inherit',
      windowsHide: true,
      env: { ...process.env, AGY_ZIP_SRC: sourceDir, AGY_ZIP_DST: destZip },
    },
  );
}

function auditAppDir(appDir) {
  if (!existsSync(join(appDir, 'AntigravitySpace.exe'))) {
    throw new Error(`Missing AntigravitySpace.exe in --app-dir: ${appDir}`);
  }
  if (!existsSync(join(appDir, 'resources', 'app.asar'))) {
    throw new Error(`Missing resources/app.asar in --app-dir: ${appDir}`);
  }
  const files = walkFiles(appDir);
  const violations = [];
  for (const full of files) {
    const rel = relative(appDir, full).replace(/\\/g, '/');
    for (const pat of BANNED_RELEASE_NAMES) {
      if (pat.test(rel)) {
        violations.push(`Banned file inside app-dir: ${rel}`);
      }
    }
    if (rel.toLowerCase().startsWith('resources/speech-cpp/')) {
      violations.push(`speech-cpp should not be pre-mixed inside app-dir: ${rel}`);
    }
  }
  if (violations.length > 0) {
    throw new Error(`App hygiene audit FAILED:\n  - ${violations.join('\n  - ')}`);
  }
  return files.length;
}

function stageSpeechEngineAndVoices(speechDir, stagingDir) {
  if (!existsSync(join(speechDir, 'speech.exe'))) {
    throw new Error(`Missing speech.exe in --speech-dir: ${speechDir}`);
  }
  const modelPath = join(speechDir, 'models', MODEL_FILENAME);
  if (!existsSync(modelPath)) {
    throw new Error(`Missing ${MODEL_FILENAME} in ${join(speechDir, 'models')}`);
  }

  rmSync(stagingDir, { recursive: true, force: true });
  mkdirSync(stagingDir, { recursive: true });
  const voicesOut = join(stagingDir, 'voices');
  mkdirSync(voicesOut, { recursive: true });

  // Strict allowlist for runtime binaries: speech.exe + *.dll only.
  let binCount = 0;
  for (const entry of readdirSync(speechDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const lower = entry.name.toLowerCase();
    if (lower === 'speech.exe' || lower.endsWith('.dll')) {
      copyFileSync(join(speechDir, entry.name), join(stagingDir, entry.name));
      binCount += 1;
    }
  }

  // Strict allowlist for voice presets: official 15-character roster *.voice.gguf only
  // (excludes local side-project voices such as producer*.voice.gguf).
  const voicesSrc = join(speechDir, 'voices');
  let voiceCount = 0;
  if (existsSync(voicesSrc)) {
    for (const entry of readdirSync(voicesSrc, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      if (ROSTER_VOICE_FILE_RE.test(entry.name)) {
        copyFileSync(join(voicesSrc, entry.name), join(voicesOut, entry.name));
        voiceCount += 1;
      }
    }
  }

  if (binCount < 2 || voiceCount < 1) {
    throw new Error(`Unexpected speech-cpp staging count: bins=${binCount}, voices=${voiceCount}`);
  }
  return { binCount, voiceCount, modelPath };
}

function loadManifestMap() {
  const map = new Map();
  const rm = JSON.parse(readFileSync(join(stageDir, 'resource-manifest.json'), 'utf8'));
  for (const [key, row] of Object.entries(rm.assets ?? {})) {
    map.set(key, { size: Number(row?.size), hash: String(row?.hash ?? '') });
  }
  const om = JSON.parse(readFileSync(join(stageDir, 'outfit-manifest.json'), 'utf8'));
  const prefix = String(om.r2Prefix || 'outfits').replace(/^\/+|\/+$/g, '');
  for (const outfit of om.outfits ?? []) {
    const key = String(outfit?.key ?? '');
    if (!key) continue;
    const pack = `${prefix}/${key}`;
    if (outfit.glb && outfit.glb[1]) {
      map.set(`${pack}/${key}.glb`, { size: Number(outfit.glb[0]), hash: String(outfit.glb[1]) });
    }
    for (const tex of outfit.tex ?? []) {
      if (tex[0] && tex[2]) {
        map.set(`${pack}/Texture2D/${tex[0]}`, { size: Number(tex[1]), hash: String(tex[2]) });
      }
    }
    if (outfit.profile && outfit.profile[0] && outfit.profile[2]) {
      map.set(String(outfit.profile[0]).replace(/^\.\//, ''), {
        size: Number(outfit.profile[1]),
        hash: String(outfit.profile[2]),
      });
    }
  }
  return map;
}

async function auditGakumasCache(gakumasCache) {
  const manifest = loadManifestMap();
  const files = walkFiles(gakumasCache);
  if (files.length === 0) {
    throw new Error(`Empty --gakumas-cache directory: ${gakumasCache}`);
  }
  const violations = [];
  let totalBytes = 0;
  for (const full of files) {
    const rel = relative(gakumasCache, full).replace(/\\/g, '/');
    const row = manifest.get(rel);
    if (!row) {
      violations.push(`Unrecognized file outside Gakumas manifest: ${rel}`);
      continue;
    }
    const st = statSync(full);
    if (st.size !== row.size) {
      violations.push(`Size mismatch for ${rel}: expected ${row.size}, got ${st.size}`);
      continue;
    }
    if (SHA256_RE.test(row.hash)) {
      const actual = await computeSha256(full);
      if (actual !== row.hash.toLowerCase()) {
        violations.push(`SHA-256 mismatch for ${rel}`);
      }
    }
    totalBytes += st.size;
  }
  if (violations.length > 0) {
    throw new Error(
      `Gakumas 3D pack verification FAILED (${violations.length} issue(s)):\n  - ${violations.slice(0, 20).join('\n  - ')}`,
    );
  }
  return { fileCount: files.length, totalBytes };
}

async function splitFile(srcPath, outDir, baseName, partBytes) {
  const totalSize = statSync(srcPath).size;
  const partCount = Math.ceil(totalSize / partBytes);
  const parts = [];
  const fullHash = createHash('sha256');

  const reader = createReadStream(srcPath, { highWaterMark: 4 * 1024 * 1024 });
  let partIdx = 1;
  let writtenInPart = 0;
  let currentPath = join(outDir, `${baseName}.part${partIdx}`);
  let currentHash = createHash('sha256');
  let writer = createWriteStream(currentPath);

  const closeWriter = (w) =>
    new Promise((resW, rejW) => {
      w.once('finish', resW);
      w.once('error', rejW);
      w.end();
    });

  for await (const chunk of reader) {
    fullHash.update(chunk);
    let offset = 0;
    while (offset < chunk.length) {
      const remaining = partBytes - writtenInPart;
      if (remaining <= 0) {
        await closeWriter(writer);
        parts.push({
          name: `${baseName}.part${partIdx}`,
          path: currentPath,
          bytes: writtenInPart,
          sha256: currentHash.digest('hex'),
        });
        partIdx += 1;
        writtenInPart = 0;
        currentPath = join(outDir, `${baseName}.part${partIdx}`);
        currentHash = createHash('sha256');
        writer = createWriteStream(currentPath);
      }
      const take = Math.min(chunk.length - offset, partBytes - writtenInPart);
      const slice = chunk.subarray(offset, offset + take);
      currentHash.update(slice);
      if (!writer.write(slice)) {
        await new Promise((r) => writer.once('drain', r));
      }
      writtenInPart += take;
      offset += take;
    }
  }

  await closeWriter(writer);
  parts.push({
    name: `${baseName}.part${partIdx}`,
    path: currentPath,
    bytes: writtenInPart,
    sha256: currentHash.digest('hex'),
  });

  if (parts.length !== partCount) {
    throw new Error(`Expected ${partCount} split parts, produced ${parts.length}`);
  }
  return { totalSize, fullSha256: fullHash.digest('hex'), parts };
}

async function main() {
  const opts = parseArgs(process.argv);
  console.log(`Building standalone release v${opts.version} -> ${opts.outDir}`);

  // 1. Audit inputs strictly before writing any release file.
  console.log('[1/6] Auditing unpacked Electron app (zero data/ or personal state)...');
  const appFileCount = auditAppDir(opts.appDir);
  console.log(`  App audit passed (${appFileCount} files, 0 banned files).`);

  console.log('[2/6] Verifying Gakumas 3D offline pack against manifest SHA-256 digests...');
  const gakumasAudit = await auditGakumasCache(opts.gakumasCache);
  console.log(
    `  Gakumas audit passed (${gakumasAudit.fileCount} files, ${(gakumasAudit.totalBytes / 1048576).toFixed(2)} MB).`,
  );

  mkdirSync(opts.outDir, { recursive: true });
  const speechStageDir = join(opts.tmpDir, 'speech-cpp');

  try {
    console.log('[3/6] Staging allowlisted speech.cpp runtime and idol voices...');
    const { binCount, voiceCount, modelPath } = stageSpeechEngineAndVoices(
      opts.speechDir,
      speechStageDir,
    );
    console.log(`  Staged ${binCount} runtime binaries and ${voiceCount} .voice.gguf presets.`);

    // 4. Create ZIP archives.
    const appZipName = `AntigravitySpace-v${opts.version}-win-x64-app.zip`;
    const ttsZipName = `AntigravitySpace-v${opts.version}-tts-engine-and-voices.zip`;
    const pack3dZipName = `AntigravitySpace-v${opts.version}-gakumas-3d-pack.zip`;

    const appZipPath = join(opts.outDir, appZipName);
    const ttsZipPath = join(opts.outDir, ttsZipName);
    const pack3dZipPath = join(opts.outDir, pack3dZipName);

    console.log(`[4/6] Compressing ${appZipName}, ${ttsZipName}, and ${pack3dZipName}...`);
    zipDirectory(opts.appDir, appZipPath, 'Optimal');
    zipDirectory(speechStageDir, ttsZipPath, 'Optimal');
    zipDirectory(opts.gakumasCache, pack3dZipPath, 'Fastest');

    // 5. Split 2.56 GiB GGUF model under GitHub's 2 GiB release asset cap.
    console.log(`[5/6] Splitting ${MODEL_FILENAME} into <1.5 GiB parts...`);
    const split = await splitFile(modelPath, opts.outDir, MODEL_FILENAME, GGUF_PART_BYTES);

    // 6. Copy assembler scripts and write SHA256SUMS.txt.
    console.log('[6/6] Writing assembler scripts and SHA256SUMS.txt...');
    const cmdDest = join(opts.outDir, 'Assemble-AntigravitySpace.cmd');
    const ps1Dest = join(opts.outDir, 'Assemble-AntigravitySpace.ps1');
    copyFileSync(join(repoRoot, 'scripts', 'Assemble-AntigravitySpace.cmd'), cmdDest);
    copyFileSync(join(repoRoot, 'scripts', 'assemble-release.ps1'), ps1Dest);

    const releaseAssets = [
      { name: appZipName, path: appZipPath },
      { name: ttsZipName, path: ttsZipPath },
      ...split.parts.map((p) => ({ name: p.name, path: p.path, precomputedHash: p.sha256 })),
      { name: pack3dZipName, path: pack3dZipPath },
      { name: 'Assemble-AntigravitySpace.cmd', path: cmdDest },
      { name: 'Assemble-AntigravitySpace.ps1', path: ps1Dest },
    ];

    const sumLines = [
      `# AntigravitySpace v${opts.version} SHA-256 checksums`,
      `# Every individual asset is strictly below GitHub Releases' 2 GiB per-file limit.`,
    ];
    const assetSummary = [];
    for (const asset of releaseAssets) {
      const bytes = statSync(asset.path).size;
      if (bytes >= MAX_GITHUB_ASSET_BYTES) {
        throw new Error(
          `Release asset ${asset.name} (${bytes} bytes) exceeds safe 1.95 GiB GitHub cap!`,
        );
      }
      const sha256 = asset.precomputedHash ?? (await computeSha256(asset.path));
      sumLines.push(`${sha256}  ${asset.name}`);
      assetSummary.push({
        name: asset.name,
        sizeMB: Number((bytes / 1048576).toFixed(2)),
        sha256,
      });
    }
    sumLines.push(
      `${split.fullSha256}  REASSEMBLED:resources/speech-cpp/models/${MODEL_FILENAME}`,
    );

    const sumsPath = join(opts.outDir, 'SHA256SUMS.txt');
    writeFileSync(sumsPath, `${sumLines.join('\n')}\n`, 'utf8');

    console.log(
      JSON.stringify(
        {
          ok: true,
          version: opts.version,
          outDir: opts.outDir,
          assets: assetSummary,
          reassembledModelSha256: split.fullSha256,
          reassembledModelMB: Number((split.totalSize / 1048576).toFixed(2)),
          voiceCount,
          gakumasFiles: gakumasAudit.fileCount,
        },
        null,
        2,
      ),
    );
  } finally {
    rmSync(opts.tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack ?? err.message : String(err));
  process.exit(1);
});

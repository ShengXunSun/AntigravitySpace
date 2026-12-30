#!/usr/bin/env node
/**
 * Idempotent CPU voice-preset encoder for AntigravitySpace (Irodori-TTS v5 / speech.cpp).
 * Extracts each idol's 参考音频.zip to a temp directory on D:\, picks quality-checked
 * 48 kHz mono WAV clips per emotion group without repeating clips across presets,
 * encodes <voice>.voice.gguf via `speech.exe voice --device cpu`, and mirrors outputs
 * when --mirror is supplied.
 */
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  rmSync,
  statSync,
  closeSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';

const DEFAULT_SOURCE_DIR = process.env.IDOL_VOICE_SOURCE_DIR?.trim() ?? '';
const DEFAULT_SPEECH_EXE = join(process.cwd(), 'resources', 'speech-cpp', 'speech.exe');
const DEFAULT_MODEL = join(
  process.cwd(),
  'resources',
  'speech-cpp',
  'models',
  'Irodori-TTS-1.3B-v5-F16.gguf',
);
const DEFAULT_OUT_DIR = join(process.cwd(), 'resources', 'speech-cpp', 'voices');
const DEFAULT_TMP_DIR = join(process.cwd(), '.tmp_voice_encode');
const DEFAULT_THREADS = 16;
const TARGET_SECONDS = 45.0;
const MIN_SECONDS = 12.0;
const MAX_CLIP_SECONDS = 15.0;
const BAD_FOLDER_RE = /不太好|不太行|不行|有点烂|不对|电音|怒音/;

/** @type {Array<{ idolId: string; zhFolder: string; baseVoice: string; groups?: Record<string, string[]>; explicitClips?: Record<string, string[]> }>} */
const IDOL_PLANS = [
  {
    idolId: 'fktn',
    zhFolder: '藤田琴音',
    baseVoice: 'kotone',
    groups: {
      '': ['无特殊感情'],
      happy: ['轻快', '欣喜'],
      excited: ['欣喜+激动'],
      gentle: ['认真+倾诉'],
      soft: ['迟疑'],
    },
  },
  {
    idolId: 'amao',
    zhFolder: '有村麻央',
    baseVoice: 'mao',
    groups: {
      '': ['无特殊感情'],
      happy: ['欣喜', '轻快'],
      excited: ['自信', '决心', '焦急+激动'],
      gentle: ['疑惑', '别扭+平淡', '别扭+害羞'],
      soft: ['弱气', '退缩'],
    },
  },
  {
    idolId: 'ttmr',
    zhFolder: '月村手毬',
    baseVoice: 'temari',
    groups: {
      '': ['无特殊感情', '平淡'],
      happy: ['欣喜+期待', '欣喜+怀念', '自信'],
      excited: ['欣喜+激动'],
      gentle: ['别扭+不好意思', '害羞+迟疑', '胆怯+迟疑'],
      soft: ['弱气', '委屈'],
    },
  },
  {
    idolId: 'kcna',
    zhFolder: '仓本千奈',
    baseVoice: 'china',
    groups: {
      '': ['无特殊感情'],
      happy: ['欣喜', '干劲+激动'],
      excited: ['欣喜+激动'],
      gentle: ['认真', '疑惑'],
      soft: ['委屈', '惶恐'],
    },
  },
  {
    idolId: 'shro',
    zhFolder: '筱泽广',
    baseVoice: 'hiro',
    groups: {
      '': ['无特殊感情'],
      happy: ['欣喜'],
      gentle: ['おぉ…', '害羞'],
      soft: ['快鼠了', '沮丧'],
    },
  },
  {
    idolId: 'hski',
    zhFolder: '花海咲季',
    baseVoice: 'saki',
    groups: {
      '': ['无特殊感情'],
      happy: ['欣喜'],
      excited: ['自信', '认真+决心'],
      gentle: ['疑惑', '害羞'],
      soft: ['迟疑', '弱气'],
    },
  },
  {
    idolId: 'hume',
    zhFolder: '花海佑芽',
    baseVoice: 'ume',
    groups: {
      '': ['无特殊感情'],
      happy: ['欣喜', '调笑'],
      excited: ['活力', '激动', '决心+激动'],
      gentle: ['认真+平静', '思考'],
      soft: ['委屈', '沮丧', '别扭+害羞', '慌张+撒娇'],
    },
  },
  {
    idolId: 'hrnm',
    zhFolder: '姬崎莉波',
    baseVoice: 'rinami',
    groups: {
      '': ['无特殊感情'],
      happy: ['欣喜', '自信'],
      excited: ['欣喜+激动', '欣喜+惊讶', '惊讶'],
      gentle: ['温柔', '思考+自言自语'],
      soft: ['不好意思+沮丧', '别扭+退缩'],
    },
  },
  {
    idolId: 'ssmk',
    zhFolder: '紫云清夏',
    baseVoice: 'sumika',
    groups: {
      '': ['无特殊感情'],
      happy: ['欣喜', '调笑'],
      excited: ['欣喜+激动', '惊讶', '吐槽'],
      gentle: ['认真', '思考'],
      soft: ['弱气', '退缩', '别扭+委屈'],
    },
  },
  {
    idolId: 'kllj',
    zhFolder: '葛城莉莉娅',
    baseVoice: 'lilja',
    groups: {
      '': ['无特殊感情'],
      happy: ['欣喜'],
      excited: ['欣喜+激动', '决心+自信'],
      gentle: ['认真', '害羞'],
      soft: ['弱气', '沮丧'],
    },
  },
  {
    idolId: 'jsna',
    zhFolder: '十王星南',
    baseVoice: 'sena',
    groups: {
      '': ['无特殊感情'],
      happy: ['欣喜', '轻快'],
      excited: ['欣喜+激动', '自信+激动', '自信'],
      gentle: ['认真', '感慨', '思考'],
      soft: ['别扭+害羞', '害羞', '别扭+退缩', '沮丧'],
    },
  },
  {
    idolId: 'hmsz',
    zhFolder: '秦谷美铃',
    baseVoice: 'misuzu',
    groups: {
      '': ['无特殊感情'],
      happy: ['欣喜', '轻快'],
      gentle: ['疑惑', '迟疑'],
      soft: ['委屈', '别扭', '惊讶+担心'],
    },
  },
  {
    idolId: 'atbm',
    zhFolder: '雨夜燕',
    baseVoice: 'tsubame',
    groups: {
      '': ['无特殊感情'],
      happy: ['欣喜', '自信'],
      excited: ['激动', '傲慢'],
      gentle: ['认真', '思考'],
      soft: ['弱气', '别扭+害羞', '迟疑'],
    },
  },
  {
    idolId: 'nasr',
    zhFolder: '根绪亚纱里',
    baseVoice: 'asari',
    explicitClips: {
      '': [
        'reference/reference_01.wav',
        'reference/reference_02.wav',
        'reference/reference_03.wav',
        'reference/reference_04.wav',
        'reference/reference_05.wav',
        'reference/reference_06.wav',
        'reference/reference_07.wav',
        'reference/reference_08.wav',
        'reference/reference_09.wav',
      ],
      soft: ['showcase_reference/audio/ref_10.wav', 'showcase_reference/audio/ref_11.wav'],
      excited: [
        'showcase_reference/audio/ref_12.wav',
        'showcase_reference/audio/ref_13.wav',
        'showcase_reference/audio/ref_14.wav',
        'showcase_reference/audio/ref_15.wav',
        'showcase_reference/audio/ref_16.wav',
        'showcase_reference/audio/ref_17.wav',
      ],
    },
  },
  {
    idolId: 'krnh',
    zhFolder: '贺阳燐羽',
    baseVoice: 'rinha',
    explicitClips: {
      '': [
        'reference/reference_01.wav',
        'reference/reference_02.wav',
        'reference/reference_03.wav',
        'reference/reference_04.wav',
        'reference/reference_05.wav',
        'reference/reference_06.wav',
        'reference/reference_07.wav',
      ],
      gentle: [
        'showcase_reference/audio/ref_08.wav',
        'showcase_reference/audio/ref_09.wav',
        'showcase_reference/audio/ref_10.wav',
        'showcase_reference/audio/ref_11.wav',
      ],
      soft: [
        'showcase_reference/audio/ref_12.wav',
        'showcase_reference/audio/ref_13.wav',
        'showcase_reference/audio/ref_14.wav',
      ],
      excited: [
        'showcase_reference/audio/ref_15.wav',
        'showcase_reference/audio/ref_16.wav',
        'showcase_reference/audio/ref_17.wav',
        'showcase_reference/audio/ref_18.wav',
        'showcase_reference/audio/ref_19.wav',
        'showcase_reference/audio/ref_21.wav',
      ],
    },
  },
];

function parseArgs(argv) {
  const opts = {
    source: DEFAULT_SOURCE_DIR,
    speech: DEFAULT_SPEECH_EXE,
    model: DEFAULT_MODEL,
    out: DEFAULT_OUT_DIR,
    mirror: '',
    tmp: DEFAULT_TMP_DIR,
    threads: DEFAULT_THREADS,
    force: false,
    only: null,
    summaryJson: '',
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--force') opts.force = true;
    else if (arg === '--source') opts.source = argv[++i];
    else if (arg === '--speech') opts.speech = argv[++i];
    else if (arg === '--model') opts.model = argv[++i];
    else if (arg === '--out') opts.out = argv[++i];
    else if (arg === '--mirror') opts.mirror = argv[++i];
    else if (arg === '--tmp') opts.tmp = argv[++i];
    else if (arg === '--threads') opts.threads = Math.max(1, Number(argv[++i]) || DEFAULT_THREADS);
    else if (arg === '--only') opts.only = new Set(argv[++i].split(',').map((s) => s.trim()).filter(Boolean));
    else if (arg === '--summary-json') opts.summaryJson = argv[++i];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

function readWavDurationSeconds(filePath) {
  const fd = openSync(filePath, 'r');
  try {
    const head = Buffer.alloc(4096);
    const bytesRead = readSync(fd, head, 0, head.length, 0);
    if (bytesRead < 44 || head.toString('ascii', 0, 4) !== 'RIFF' || head.toString('ascii', 8, 12) !== 'WAVE') {
      return 0;
    }
    let offset = 12;
    let byteRate = 0;
    let dataSize = 0;
    while (offset + 8 <= bytesRead) {
      const id = head.toString('ascii', offset, offset + 4);
      const size = head.readUInt32LE(offset + 4);
      if (id === 'fmt ' && offset + 20 <= bytesRead) {
        byteRate = head.readUInt32LE(offset + 16);
      } else if (id === 'data') {
        dataSize = size;
        break;
      }
      offset += 8 + size + (size % 2);
    }
    return byteRate > 0 ? dataSize / byteRate : 0;
  } finally {
    closeSync(fd);
  }
}

function extractZip(zipPath, destDir) {
  rmSync(destDir, { recursive: true, force: true });
  mkdirSync(destDir, { recursive: true });
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory($env:AGY_ZIP_SRC, $env:AGY_ZIP_DST)',
    ],
    {
      stdio: 'inherit',
      windowsHide: true,
      env: { ...process.env, AGY_ZIP_SRC: zipPath, AGY_ZIP_DST: destDir },
    },
  );
}

function collectWavsByFolder(rootDir) {
  /** @type {Map<string, Array<{ path: string; name: string; seconds: number }>>} */
  const map = new Map();
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.wav')) {
        const folder = basename(dir);
        if (BAD_FOLDER_RE.test(folder)) continue;
        const seconds = readWavDurationSeconds(full);
        if (seconds <= 0.5 || seconds > MAX_CLIP_SECONDS) continue;
        const list = map.get(folder) ?? [];
        list.push({ path: full, name: entry.name, seconds });
        map.set(folder, list);
      }
    }
  };
  walk(rootDir);
  for (const list of map.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  }
  return map;
}

function pickClips(wavsByFolder, folderNames, usedPaths) {
  const chosen = [];
  const usedFolders = new Set();
  let total = 0;
  for (const folder of folderNames) {
    if (BAD_FOLDER_RE.test(folder)) continue;
    const list = wavsByFolder.get(folder) ?? [];
    for (const clip of list) {
      if (usedPaths.has(clip.path)) continue;
      if (total > 0 && total + clip.seconds > TARGET_SECONDS + 3.0) {
        if (total >= 30.0) break;
      }
      chosen.push(clip);
      usedPaths.add(clip.path);
      usedFolders.add(folder);
      total += clip.seconds;
      if (total >= TARGET_SECONDS) break;
    }
    if (total >= TARGET_SECONDS) break;
  }
  return { chosen, total, folders: [...usedFolders] };
}

function main() {
  const opts = parseArgs(process.argv);
  if (!opts.source) {
    console.error('Usage: node scripts/encode-idol-voices.mjs --source <VoiceModelsDir> [--speech <speech.exe>] [--model <model.gguf>] [--out <voicesDir>]');
    process.exit(1);
  }
  mkdirSync(opts.out, { recursive: true });
  if (opts.mirror) mkdirSync(opts.mirror, { recursive: true });
  mkdirSync(opts.tmp, { recursive: true });

  const results = [];
  const skipped = [];
  const startedAt = Date.now();

  try {
    for (const plan of IDOL_PLANS) {
      if (opts.only && !opts.only.has(plan.idolId) && !opts.only.has(plan.baseVoice)) continue;
      const idolRoot = join(opts.source, plan.zhFolder);
      const isExplicit = Boolean(plan.explicitClips);
      const zipPath = join(idolRoot, '参考音频.zip');
      if (!isExplicit && !existsSync(zipPath)) {
        throw new Error(`Missing voice archive: ${zipPath}`);
      }

      const presetEntries = Object.entries(plan.explicitClips ?? plan.groups ?? {});
      const needsAny = presetEntries.some(([suffix]) => {
        const voiceId = suffix ? `${plan.baseVoice}_${suffix}` : plan.baseVoice;
        const outFile = join(opts.out, `${voiceId}.voice.gguf`);
        return opts.force || !existsSync(outFile) || statSync(outFile).size <= 1024;
      });

      if (!needsAny) {
        for (const [suffix, folders] of presetEntries) {
          const voiceId = suffix ? `${plan.baseVoice}_${suffix}` : plan.baseVoice;
          const outFile = join(opts.out, `${voiceId}.voice.gguf`);
          const bytes = statSync(outFile).size;
          if (opts.mirror) copyFileSync(outFile, join(opts.mirror, `${voiceId}.voice.gguf`));
          results.push({
            idolId: plan.idolId,
            voiceId,
            folders,
            clips: null,
            seconds: null,
            bytes,
            status: 'kept',
          });
        }
        console.log(`[skip] ${plan.idolId} (${plan.baseVoice}): all presets already exist`);
        continue;
      }

      const extractDir = join(opts.tmp, plan.idolId);
      let wavsByFolder = null;
      const usedPaths = new Set();
      if (!isExplicit) {
        console.log(`[extract] ${plan.idolId} (${plan.zhFolder})`);
        extractZip(zipPath, extractDir);
        wavsByFolder = collectWavsByFolder(extractDir);
      } else {
        console.log(`[folder] ${plan.idolId} (${plan.zhFolder})`);
      }

      for (const [suffix, spec] of presetEntries) {
        const voiceId = suffix ? `${plan.baseVoice}_${suffix}` : plan.baseVoice;
        const outFile = join(opts.out, `${voiceId}.voice.gguf`);
        let chosen;
        let total;
        let usedFolders;
        if (isExplicit) {
          chosen = spec.map((rel) => {
            const full = join(idolRoot, rel);
            if (!existsSync(full)) throw new Error(`Missing voice clip: ${full}`);
            return { path: full, name: basename(full), seconds: readWavDurationSeconds(full) };
          });
          total = chosen.reduce((acc, c) => acc + c.seconds, 0);
          usedFolders = [...new Set(spec.map((rel) => rel.split('/')[0]))];
        } else {
          ({ chosen, total, folders: usedFolders } = pickClips(wavsByFolder, spec, usedPaths));
        }

        if (chosen.length === 0 || (suffix !== '' && total < MIN_SECONDS)) {
          skipped.push({
            idolId: plan.idolId,
            voiceId,
            folders: spec,
            clips: chosen.length,
            seconds: Number(total.toFixed(1)),
          });
          console.log(`  [omit] ${voiceId}: only ${chosen.length} clips (${total.toFixed(1)}s < ${MIN_SECONDS}s)`);
          continue;
        }

        if (!opts.force && existsSync(outFile) && statSync(outFile).size > 1024) {
          const bytes = statSync(outFile).size;
          if (opts.mirror) copyFileSync(outFile, join(opts.mirror, `${voiceId}.voice.gguf`));
          results.push({
            idolId: plan.idolId,
            voiceId,
            folders: usedFolders,
            clips: chosen.length,
            seconds: Number(total.toFixed(1)),
            bytes,
            status: 'kept',
          });
          console.log(`  [keep] ${voiceId}: ${(bytes / 1024).toFixed(1)} KB`);
          continue;
        }

        const stageDir = join(opts.tmp, 'stage', voiceId);
        rmSync(stageDir, { recursive: true, force: true });
        mkdirSync(stageDir, { recursive: true });
        const stagedPaths = chosen.map((clip, idx) => {
          const dest = join(stageDir, `${String(idx).padStart(2, '0')}.wav`);
          copyFileSync(clip.path, dest);
          return dest;
        });

        const t0 = Date.now();
        execFileSync(
          opts.speech,
          [
            'voice',
            opts.model,
            ...stagedPaths,
            outFile,
            '--device',
            'cpu',
            '--threads',
            String(opts.threads),
          ],
          {
            cwd: resolve(opts.out, '..'),
            stdio: ['ignore', 'ignore', 'pipe'],
            windowsHide: true,
            env: {
              ...process.env,
              TMP: opts.tmp,
              TEMP: opts.tmp,
              SPEECH_CACHE_DIR: opts.tmp,
              NO_COLOR: '1',
            },
          },
        );
        const bytes = statSync(outFile).size;
        if (bytes <= 1024) {
          throw new Error(`Encoded voice file is unexpectedly small (${bytes} B): ${outFile}`);
        }
        if (opts.mirror) copyFileSync(outFile, join(opts.mirror, `${voiceId}.voice.gguf`));
        const ms = Date.now() - t0;
        results.push({
          idolId: plan.idolId,
          voiceId,
          folders: usedFolders,
          clips: chosen.length,
          seconds: Number(total.toFixed(1)),
          bytes,
          encodeMs: ms,
          status: 'encoded',
        });
        console.log(
          `  [ok] ${voiceId}: ${chosen.length} clips, ${total.toFixed(1)}s, ${(bytes / 1024).toFixed(1)} KB (${ms} ms)`,
        );
      }

      rmSync(extractDir, { recursive: true, force: true });
    }
  } finally {
    rmSync(opts.tmp, { recursive: true, force: true });
  }

  const summary = {
    totalSeconds: Number(((Date.now() - startedAt) / 1000).toFixed(1)),
    presetCount: results.length,
    encodedCount: results.filter((r) => r.status === 'encoded').length,
    keptCount: results.filter((r) => r.status === 'kept').length,
    omittedCount: skipped.length,
    totalBytes: results.reduce((acc, r) => acc + r.bytes, 0),
    results,
    skipped,
  };
  if (opts.summaryJson) {
    writeFileSync(opts.summaryJson, JSON.stringify(summary, null, 2), 'utf8');
  }
  console.log(
    `Done: ${summary.presetCount} presets (${summary.encodedCount} encoded, ${summary.keptCount} kept, ${summary.omittedCount} omitted), ${(summary.totalBytes / 1024 / 1024).toFixed(2)} MiB in ${summary.totalSeconds}s.`,
  );
}

main();

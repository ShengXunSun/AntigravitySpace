import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  DEFAULT_TTS_TUNING,
  type IrodoriTtsConfig,
  type TtsBackend,
  type TtsCfgGuidanceMode,
} from '@antigravity-space/shared';
import { ensureDirSync, readJsonSafeSync, writeJsonAtomicSync } from '../companion/atomicFs.js';
import { createPlainSecretBox, type SecretBox } from '../workspace/secretBox.js';
import { assertLoopbackHttpUrl, DEFAULT_IRODORI_ENDPOINT } from './irodori.js';

export const DEFAULT_SPEECH_CPP_MODEL_FILE = 'Irodori-TTS-1.3B-v5-F16.gguf';
export const DEFAULT_SPEECH_CPP_MODEL_ID = 'Irodori-TTS-v5-Small';
export const DEFAULT_SPEECH_CPP_STEPS = DEFAULT_TTS_TUNING.steps;
const LEGACY_DEFAULT_SPEECH_CPP_STEPS = 40;

function clampFloat(value: number, min: number, max: number): number {
  return Math.round(Math.max(min, Math.min(max, value)) * 100) / 100;
}

interface StoredTtsFile {
  provider: IrodoriTtsConfig['provider'];
  backend: TtsBackend;
  endpointUrl: string;
  serverDir: string;
  modelFile: string;
  device: string;
  steps: number;
  cfgGuidanceMode: TtsCfgGuidanceMode;
  cfgScaleText: number;
  cfgScaleSpeaker: number;
  cfgScaleInstructions: number;
  cfgScaleTag: number;
  truncationFactor: number;
  keepTail: boolean;
  autoStart: boolean;
  model: string;
  voice: string;
  streamSse: boolean;
  speed: number;
  muted: boolean;
  volume: number;
  apiKeyCipher?: string;
}

export interface TtsConfigPatch {
  readonly provider?: IrodoriTtsConfig['provider'];
  readonly backend?: TtsBackend;
  readonly endpointUrl?: string;
  readonly serverDir?: string;
  readonly modelFile?: string;
  readonly device?: string;
  readonly steps?: number;
  readonly cfgGuidanceMode?: TtsCfgGuidanceMode;
  readonly cfgScaleText?: number;
  readonly cfgScaleSpeaker?: number;
  readonly cfgScaleInstructions?: number;
  readonly cfgScaleTag?: number;
  readonly truncationFactor?: number;
  readonly keepTail?: boolean;
  readonly autoStart?: boolean;
  readonly model?: string;
  readonly voice?: string;
  readonly streamSse?: boolean;
  readonly speed?: number;
  readonly muted?: boolean;
  readonly volume?: number;
  readonly apiKey?: string;
  readonly clearApiKey?: boolean;
}

export interface TtsConfigStoreOptions {
  readonly defaultServerDir?: string;
  readonly skipAutoDetect?: boolean;
}

export function isSpeechCppDirInstalled(dir: string): boolean {
  if (!dir.trim()) return false;
  const bin = process.platform === 'win32' ? 'speech.exe' : 'speech';
  return existsSync(join(dir, bin));
}

export function isIrodoriServerDirInstalled(dir: string): boolean {
  if (!dir.trim()) return false;
  const py =
    process.platform === 'win32'
      ? join(dir, '.venv', 'Scripts', 'python.exe')
      : join(dir, '.venv', 'bin', 'python');
  return existsSync(py);
}

export function detectDefaultSpeechCppDir(preferred?: string): string {
  const candidates: string[] = [];
  if (process.env.SPEECH_CPP_DIR?.trim()) {
    candidates.push(process.env.SPEECH_CPP_DIR.trim());
  }
  if (preferred?.trim()) {
    candidates.push(preferred.trim());
  }
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    candidates.push(join(resourcesPath, 'speech-cpp'));
  }
  candidates.push(join(dirname(process.execPath), 'speech-cpp'));
  candidates.push(join(dirname(process.execPath), 'resources', 'speech-cpp'));
  candidates.push(join(process.cwd(), 'speech-cpp'));
  candidates.push(join(process.cwd(), 'resources', 'speech-cpp'));

  for (const dir of candidates) {
    if (isSpeechCppDirInstalled(dir)) return dir;
  }
  return preferred?.trim() ?? '';
}

export class TtsConfigStore {
  private readonly filePath: string;
  private readonly secretBox: SecretBox;
  private readonly options: TtsConfigStoreOptions;
  private data: StoredTtsFile;

  public constructor(dataDir: string, secretBox?: SecretBox, options: TtsConfigStoreOptions = {}) {
    ensureDirSync(dataDir);
    this.filePath = join(dataDir, 'tts-config.json');
    this.secretBox = secretBox ?? createPlainSecretBox();
    this.options = options;
    this.data = this.loadInitial();
  }

  private loadInitial(): StoredTtsFile {
    const detectedDir = this.options.skipAutoDetect
      ? (this.options.defaultServerDir?.trim() ?? '')
      : detectDefaultSpeechCppDir(this.options.defaultServerDir);

    const defaults: StoredTtsFile = {
      provider: 'irodori_http',
      backend: 'speech_cpp',
      endpointUrl: DEFAULT_IRODORI_ENDPOINT,
      serverDir: detectedDir,
      modelFile: DEFAULT_SPEECH_CPP_MODEL_FILE,
      device: 'auto',
      steps: DEFAULT_SPEECH_CPP_STEPS,
      cfgGuidanceMode: DEFAULT_TTS_TUNING.cfgGuidanceMode,
      cfgScaleText: DEFAULT_TTS_TUNING.cfgScaleText,
      cfgScaleSpeaker: DEFAULT_TTS_TUNING.cfgScaleSpeaker,
      cfgScaleInstructions: DEFAULT_TTS_TUNING.cfgScaleInstructions,
      cfgScaleTag: DEFAULT_TTS_TUNING.cfgScaleTag,
      truncationFactor: DEFAULT_TTS_TUNING.truncationFactor,
      keepTail: DEFAULT_TTS_TUNING.keepTail,
      autoStart: true,
      model: DEFAULT_SPEECH_CPP_MODEL_ID,
      voice: 'kotone',
      streamSse: false,
      speed: 1.0,
      muted: false,
      volume: 0.9,
    };
    const saved = readJsonSafeSync<Partial<StoredTtsFile>>(this.filePath);
    if (!saved) return defaults;

    const backend: TtsBackend =
      saved.backend === 'irodori_server' || saved.backend === 'speech_cpp'
        ? saved.backend
        : 'speech_cpp';

    let serverDir = typeof saved.serverDir === 'string' ? saved.serverDir.trim() : defaults.serverDir;
    if (backend === 'speech_cpp' && !isSpeechCppDirInstalled(serverDir) && detectedDir) {
      serverDir = detectedDir;
    }

    // Auto-migrate legacy pre-speech.cpp placeholder model name.
    const savedModel = typeof saved.model === 'string' ? saved.model.trim() : '';
    const model =
      backend === 'speech_cpp' && (!savedModel || savedModel === 'irodori-tts')
        ? DEFAULT_SPEECH_CPP_MODEL_ID
        : savedModel || defaults.model;

    return {
      ...defaults,
      ...saved,
      provider:
        saved.provider === 'off' || saved.provider === 'irodori_http'
          ? saved.provider
          : 'irodori_http',
      backend,
      serverDir,
      modelFile:
        typeof saved.modelFile === 'string' && saved.modelFile.trim()
          ? saved.modelFile.trim().slice(0, 200)
          : defaults.modelFile,
      device:
        typeof saved.device === 'string' && saved.device.trim()
          ? saved.device.trim().slice(0, 60)
          : defaults.device,
      steps:
        typeof saved.steps === 'number' && Number.isFinite(saved.steps)
          ? saved.cfgGuidanceMode === undefined && Math.round(saved.steps) === LEGACY_DEFAULT_SPEECH_CPP_STEPS
            ? DEFAULT_SPEECH_CPP_STEPS
            : Math.max(1, Math.min(100, Math.round(saved.steps)))
          : defaults.steps,
      cfgGuidanceMode:
        saved.cfgGuidanceMode === 'independent' || saved.cfgGuidanceMode === 'alternating'
          ? saved.cfgGuidanceMode
          : defaults.cfgGuidanceMode,
      cfgScaleText:
        typeof saved.cfgScaleText === 'number' && Number.isFinite(saved.cfgScaleText)
          ? clampFloat(saved.cfgScaleText, 0, 10)
          : defaults.cfgScaleText,
      cfgScaleSpeaker:
        typeof saved.cfgScaleSpeaker === 'number' && Number.isFinite(saved.cfgScaleSpeaker)
          ? clampFloat(saved.cfgScaleSpeaker, 0, 10)
          : defaults.cfgScaleSpeaker,
      cfgScaleInstructions:
        typeof saved.cfgScaleInstructions === 'number' && Number.isFinite(saved.cfgScaleInstructions)
          ? clampFloat(saved.cfgScaleInstructions, 0, 10)
          : defaults.cfgScaleInstructions,
      cfgScaleTag:
        typeof saved.cfgScaleTag === 'number' && Number.isFinite(saved.cfgScaleTag)
          ? clampFloat(saved.cfgScaleTag, 0, 10)
          : defaults.cfgScaleTag,
      truncationFactor:
        typeof saved.truncationFactor === 'number' && Number.isFinite(saved.truncationFactor)
          ? clampFloat(saved.truncationFactor, 0.1, 2.0)
          : defaults.truncationFactor,
      keepTail: typeof saved.keepTail === 'boolean' ? saved.keepTail : defaults.keepTail,
      autoStart: typeof saved.autoStart === 'boolean' ? saved.autoStart : defaults.autoStart,
      model,
      voice: typeof saved.voice === 'string' ? saved.voice.trim().slice(0, 120) : defaults.voice,
      speed:
        typeof saved.speed === 'number' && Number.isFinite(saved.speed)
          ? Math.max(0.25, Math.min(4.0, saved.speed))
          : defaults.speed,
      volume:
        typeof saved.volume === 'number' && Number.isFinite(saved.volume)
          ? Math.max(0, Math.min(1, saved.volume))
          : defaults.volume,
    };
  }

  public getPublicConfig(): IrodoriTtsConfig {
    return {
      provider: this.data.provider,
      backend: this.data.backend,
      endpointUrl: this.data.endpointUrl,
      serverDir: this.data.serverDir,
      modelFile: this.data.modelFile,
      device: this.data.device,
      steps: this.data.steps,
      cfgGuidanceMode: this.data.cfgGuidanceMode,
      cfgScaleText: this.data.cfgScaleText,
      cfgScaleSpeaker: this.data.cfgScaleSpeaker,
      cfgScaleInstructions: this.data.cfgScaleInstructions,
      cfgScaleTag: this.data.cfgScaleTag,
      truncationFactor: this.data.truncationFactor,
      keepTail: this.data.keepTail,
      autoStart: this.data.autoStart,
      model: this.data.model,
      voice: this.data.voice,
      responseFormat: 'wav',
      streamSse: this.data.streamSse,
      speed: this.data.speed,
      muted: this.data.muted,
      volume: this.data.volume,
      hasApiKey: Boolean(this.data.apiKeyCipher),
    };
  }

  public getApiKey(): string | undefined {
    if (!this.data.apiKeyCipher) return undefined;
    try {
      const plain = this.secretBox.decrypt(this.data.apiKeyCipher).trim();
      return plain.length > 0 ? plain : undefined;
    } catch {
      return undefined;
    }
  }

  public update(patch: TtsConfigPatch): IrodoriTtsConfig {
    const next: StoredTtsFile = { ...this.data };
    if (patch.provider !== undefined) next.provider = patch.provider;
    if (patch.backend !== undefined) next.backend = patch.backend;
    if (patch.endpointUrl !== undefined) {
      assertLoopbackHttpUrl(patch.endpointUrl);
      next.endpointUrl = patch.endpointUrl.trim().replace(/\/+$/, '');
    }
    if (patch.serverDir !== undefined) next.serverDir = patch.serverDir.trim().slice(0, 400);
    if (patch.modelFile !== undefined && patch.modelFile.trim()) {
      next.modelFile = patch.modelFile.trim().slice(0, 200);
    }
    if (patch.device !== undefined && patch.device.trim()) {
      next.device = patch.device.trim().slice(0, 60);
    }
    if (patch.steps !== undefined && Number.isFinite(patch.steps)) {
      next.steps = Math.max(1, Math.min(100, Math.round(patch.steps)));
    }
    if (patch.cfgGuidanceMode !== undefined) {
      next.cfgGuidanceMode = patch.cfgGuidanceMode;
    }
    if (patch.cfgScaleText !== undefined && Number.isFinite(patch.cfgScaleText)) {
      next.cfgScaleText = clampFloat(patch.cfgScaleText, 0, 10);
    }
    if (patch.cfgScaleSpeaker !== undefined && Number.isFinite(patch.cfgScaleSpeaker)) {
      next.cfgScaleSpeaker = clampFloat(patch.cfgScaleSpeaker, 0, 10);
    }
    if (patch.cfgScaleInstructions !== undefined && Number.isFinite(patch.cfgScaleInstructions)) {
      next.cfgScaleInstructions = clampFloat(patch.cfgScaleInstructions, 0, 10);
    }
    if (patch.cfgScaleTag !== undefined && Number.isFinite(patch.cfgScaleTag)) {
      next.cfgScaleTag = clampFloat(patch.cfgScaleTag, 0, 10);
    }
    if (patch.truncationFactor !== undefined && Number.isFinite(patch.truncationFactor)) {
      next.truncationFactor = clampFloat(patch.truncationFactor, 0.1, 2.0);
    }
    if (patch.keepTail !== undefined) {
      next.keepTail = patch.keepTail;
    }
    if (patch.autoStart !== undefined) next.autoStart = patch.autoStart;
    if (patch.model !== undefined && patch.model.trim()) next.model = patch.model.trim().slice(0, 120);
    if (patch.voice !== undefined) next.voice = patch.voice.trim().slice(0, 120);
    if (patch.streamSse !== undefined) next.streamSse = patch.streamSse;
    if (patch.speed !== undefined) next.speed = Math.max(0.25, Math.min(4.0, patch.speed));
    if (patch.muted !== undefined) next.muted = patch.muted;
    if (patch.volume !== undefined) next.volume = Math.max(0, Math.min(1, patch.volume));

    if (patch.clearApiKey) {
      delete next.apiKeyCipher;
    } else if (patch.apiKey !== undefined) {
      const trimmed = patch.apiKey.trim();
      if (trimmed) {
        next.apiKeyCipher = this.secretBox.encrypt(trimmed);
      } else {
        delete next.apiKeyCipher;
      }
    }

    this.data = next;
    writeJsonAtomicSync(this.filePath, this.data);
    return this.getPublicConfig();
  }
}

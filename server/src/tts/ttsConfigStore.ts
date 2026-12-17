import { join } from 'node:path';
import type { IrodoriTtsConfig } from '@astra/shared';
import { ensureDirSync, readJsonSafeSync, writeJsonAtomicSync } from '../companion/atomicFs.js';
import { createPlainSecretBox, type SecretBox } from '../workspace/secretBox.js';
import { assertLoopbackHttpUrl, DEFAULT_IRODORI_ENDPOINT } from './irodori.js';

interface StoredTtsFile {
  provider: IrodoriTtsConfig['provider'];
  endpointUrl: string;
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
  readonly endpointUrl?: string;
  readonly model?: string;
  readonly voice?: string;
  readonly streamSse?: boolean;
  readonly speed?: number;
  readonly muted?: boolean;
  readonly volume?: number;
  readonly apiKey?: string;
  readonly clearApiKey?: boolean;
}

export class TtsConfigStore {
  private readonly filePath: string;
  private readonly secretBox: SecretBox;
  private data: StoredTtsFile;

  public constructor(dataDir: string, secretBox?: SecretBox) {
    ensureDirSync(dataDir);
    this.filePath = join(dataDir, 'tts-config.json');
    this.secretBox = secretBox ?? createPlainSecretBox();
    this.data = this.loadInitial();
  }

  private loadInitial(): StoredTtsFile {
    const defaults: StoredTtsFile = {
      provider: 'bibibobo',
      endpointUrl: DEFAULT_IRODORI_ENDPOINT,
      model: 'irodori-tts',
      voice: 'kotone',
      streamSse: false,
      speed: 1.0,
      muted: false,
      volume: 0.9,
    };
    const saved = readJsonSafeSync<Partial<StoredTtsFile>>(this.filePath);
    if (!saved) return defaults;
    return {
      ...defaults,
      ...saved,
      provider:
        saved.provider === 'off' || saved.provider === 'irodori_http' || saved.provider === 'bibibobo'
          ? saved.provider
          : defaults.provider,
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
      endpointUrl: this.data.endpointUrl,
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
    if (patch.endpointUrl !== undefined) {
      assertLoopbackHttpUrl(patch.endpointUrl);
      next.endpointUrl = patch.endpointUrl.trim().replace(/\/+$/, '');
    }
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

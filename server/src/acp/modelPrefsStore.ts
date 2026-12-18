import { join } from 'node:path';
import {
  AgentModelPrefsSchema,
  DEFAULT_AGENT_MODEL,
  DEFAULT_THOUGHT_LEVEL,
  type AgentModelPrefs,
} from '@antigravity-space/shared';
import { ensureDirSync, readJsonSafeSync, writeJsonAtomicSync } from '../companion/atomicFs.js';

export interface AgentModelPrefsPatch {
  readonly geminiModel?: string;
  readonly geminiThoughtLevel?: string;
}

const DEFAULT_PREFS: AgentModelPrefs = {
  geminiModel: DEFAULT_AGENT_MODEL,
  geminiThoughtLevel: DEFAULT_THOUGHT_LEVEL,
};

export class ModelPrefsStore {
  private readonly filePath: string;
  private data: AgentModelPrefs;

  public constructor(dataDir: string) {
    ensureDirSync(dataDir);
    this.filePath = join(dataDir, 'agent-model-prefs.json');
    this.data = this.load();
  }

  private load(): AgentModelPrefs {
    const raw = readJsonSafeSync<unknown>(this.filePath);
    const parsed = AgentModelPrefsSchema.safeParse(raw);
    return parsed.success ? parsed.data : { ...DEFAULT_PREFS };
  }

  public get(): AgentModelPrefs {
    return { ...this.data };
  }

  public update(patch: AgentModelPrefsPatch): AgentModelPrefs {
    const nextModel = patch.geminiModel?.trim() || this.data.geminiModel;
    const nextThought = patch.geminiThoughtLevel?.trim() || this.data.geminiThoughtLevel;
    this.data = {
      geminiModel: nextModel,
      geminiThoughtLevel: nextThought,
    };
    writeJsonAtomicSync(this.filePath, this.data);
    return this.get();
  }
}

import { join } from 'node:path';
import { ChannelPermissionsSchema, type ChannelPermissions } from '@antigravity-space/shared';
import { ensureDirSync, readJsonSafeSync, writeJsonAtomicSync } from '../companion/atomicFs.js';

export interface ChannelPermissionsPatch {
  readonly geminiTurbo?: boolean;
  readonly companionTurbo?: boolean;
}

const DEFAULT_PERMISSIONS: ChannelPermissions = {
  geminiTurbo: false,
  companionTurbo: false,
};

export class PermissionsStore {
  private readonly filePath: string;
  private data: ChannelPermissions;

  public constructor(dataDir: string) {
    ensureDirSync(dataDir);
    this.filePath = join(dataDir, 'agent-permissions.json');
    this.data = this.load();
  }

  private load(): ChannelPermissions {
    const raw = readJsonSafeSync<unknown>(this.filePath);
    const parsed = ChannelPermissionsSchema.safeParse(raw);
    return parsed.success ? parsed.data : { ...DEFAULT_PERMISSIONS };
  }

  public get(): ChannelPermissions {
    return { ...this.data };
  }

  public update(patch: ChannelPermissionsPatch): ChannelPermissions {
    this.data = {
      geminiTurbo: patch.geminiTurbo ?? this.data.geminiTurbo,
      companionTurbo: patch.companionTurbo ?? this.data.companionTurbo,
    };
    writeJsonAtomicSync(this.filePath, this.data);
    return this.get();
  }
}

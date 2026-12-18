import { join } from 'node:path';
import {
  DEFAULT_REMINDER_SETTINGS,
  ReminderSettingsSchema,
  normalizeReminderLeadMinutes,
  type ReminderSettings,
} from '@antigravity-space/shared';
import { ensureDirSync, readJsonSafeSync, writeJsonAtomicSync } from '../companion/atomicFs.js';

function cloneSettings(s: ReminderSettings): ReminderSettings {
  return {
    ...s,
    leadMinutes: [...s.leadMinutes],
  };
}

export class ReminderSettingsStore {
  private readonly filePath: string;
  private data: ReminderSettings;

  public constructor(dataDir: string) {
    ensureDirSync(dataDir);
    this.filePath = join(dataDir, 'reminder-settings.json');
    this.data = this.load();
  }

  private load(): ReminderSettings {
    const raw = readJsonSafeSync<unknown>(this.filePath);
    const parsed = ReminderSettingsSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return cloneSettings(DEFAULT_REMINDER_SETTINGS);
    }
    return {
      ...parsed.data,
      leadMinutes: normalizeReminderLeadMinutes(parsed.data.leadMinutes),
    };
  }

  public get(): ReminderSettings {
    return cloneSettings(this.data);
  }

  public update(patch: Partial<ReminderSettings>): ReminderSettings {
    const merged: ReminderSettings = {
      ...this.data,
      ...patch,
      leadMinutes:
        patch.leadMinutes !== undefined
          ? normalizeReminderLeadMinutes(patch.leadMinutes)
          : [...this.data.leadMinutes],
      syncIntervalMinutes:
        patch.syncIntervalMinutes !== undefined
          ? Math.max(1, Math.min(60, Math.trunc(patch.syncIntervalMinutes)))
          : this.data.syncIntervalMinutes,
    };
    this.data = merged;
    writeJsonAtomicSync(this.filePath, this.data);
    return this.get();
  }
}

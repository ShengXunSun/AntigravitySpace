import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { AutomationJobSchema, type AutomationJob } from '@antigravity-space/shared';
import { logEvent } from '../logger.js';

const AutomationJobArraySchema = z.array(AutomationJobSchema);

export class LoopStore {
  private readonly filePath: string;
  private readonly legacyFilePath: string;

  public constructor(dataDir: string) {
    this.filePath = join(dataDir, 'automations.json');
    this.legacyFilePath = join(dataDir, 'loops.json');
  }

  public async load(): Promise<AutomationJob[]> {
    const migrating = !existsSync(this.filePath) && existsSync(this.legacyFilePath);
    const target = migrating ? this.legacyFilePath : this.filePath;
    try {
      const raw = await readFile(target, 'utf8');
      const parsed = AutomationJobArraySchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        logEvent('warn', 'automation_store_invalid_json', { issues: parsed.error.issues.length });
        return [];
      }
      if (migrating) {
        await this.save(parsed.data);
        logEvent('info', 'automation_store_migrated_legacy', { count: parsed.data.length });
      }
      return parsed.data;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return [];
      logEvent('warn', 'automation_store_read_failed', { error: String(err) });
      return [];
    }
  }

  public async save(jobs: readonly AutomationJob[]): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.tmp`;
    await writeFile(tmpPath, JSON.stringify(jobs, null, 2), 'utf8');
    await rename(tmpPath, this.filePath);
  }
}

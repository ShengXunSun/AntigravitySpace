import { appendFile, mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { AutomationRunSchema, type AutomationRun } from '@antigravity-space/shared';

const MAX_STORED_READ = 100;

function safeJobId(jobId: string): string {
  return jobId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'unknown';
}

export class AutomationRunStore {
  private readonly dir: string;

  public constructor(dataDir: string) {
    this.dir = join(dataDir, 'automation-runs');
  }

  private fileFor(jobId: string): string {
    return join(this.dir, `${safeJobId(jobId)}.jsonl`);
  }

  public async append(run: AutomationRun): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await appendFile(this.fileFor(run.jobId), `${JSON.stringify(run)}\n`, 'utf8');
  }

  public async list(jobId: string, limit = MAX_STORED_READ): Promise<AutomationRun[]> {
    const cap = Math.max(1, Math.min(MAX_STORED_READ, limit));
    let raw = '';
    try {
      raw = await readFile(this.fileFor(jobId), 'utf8');
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return [];
      throw err;
    }
    const runs: AutomationRun[] = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = AutomationRunSchema.safeParse(JSON.parse(trimmed));
        if (parsed.success) runs.push(parsed.data);
      } catch {
        // Skip corrupted JSONL line.
      }
    }
    return runs.slice(-cap).reverse();
  }

  public async removeForJob(jobId: string): Promise<void> {
    await rm(this.fileFor(jobId), { force: true }).catch(() => undefined);
  }
}

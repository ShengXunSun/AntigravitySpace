import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';

const StoredSessionsSchema = z.object({
  sessionIds: z.array(z.string().min(1)).max(2000),
});

export class CompanionSessionStore {
  private readonly filePath: string;
  private readonly ids = new Set<string>();
  private writeQueue: Promise<void> = Promise.resolve();

  public constructor(dataDir: string) {
    this.filePath = join(dataDir, 'companion-sessions.json');
  }

  public async load(): Promise<void> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = StoredSessionsSchema.safeParse(JSON.parse(raw));
      if (parsed.success) {
        this.ids.clear();
        for (const id of parsed.data.sessionIds) {
          this.ids.add(id);
        }
      }
    } catch {
      this.ids.clear();
    }
  }

  public has(sessionId: string): boolean {
    return this.ids.has(sessionId);
  }

  public async add(sessionId: string): Promise<void> {
    if (!sessionId || this.ids.has(sessionId)) return;
    this.ids.add(sessionId);
    await this.save();
  }

  public async remove(sessionId: string): Promise<void> {
    if (!this.ids.delete(sessionId)) return;
    await this.save();
  }

  public list(): readonly string[] {
    return [...this.ids];
  }

  public flush(): Promise<void> {
    return this.writeQueue.catch(() => undefined);
  }

  private save(): Promise<void> {
    const task = this.writeQueue.catch(() => undefined).then(async () => {
      await mkdir(dirname(this.filePath), { recursive: true });
      const recent = [...this.ids].slice(-2000);
      await writeFile(
        this.filePath,
        JSON.stringify({ sessionIds: recent }, null, 2),
        'utf8',
      );
    });
    this.writeQueue = task;
    return task;
  }
}

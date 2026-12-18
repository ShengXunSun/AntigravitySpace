import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {
  LocalDateSchema,
  isValidLocalDate,
  resolveDefaultDataDir,
} from '@daily-space/core';

const RENAME_RETRY_DELAYS_MS = [5, 15, 30, 60] as const;

export const REMINDER_LOG_FILENAME = 'reminder-log.json';
export const DEFAULT_RETENTION_DAYS = 7;

export const ReminderLogSchema = z.object({
  schemaVersion: z.literal(1),
  sent: z.record(z.string(), z.string()),
  muted: z.record(z.string(), z.string()).optional().default({}),
});

export type ReminderLog = z.infer<typeof ReminderLogSchema>;

export type ReminderLogLoadResult =
  | { readonly kind: 'ok'; readonly count: number }
  | { readonly kind: 'cached'; readonly count: number }
  | { readonly kind: 'missing'; readonly count: 0 }
  | { readonly kind: 'corrupt'; readonly count: 0 };

function getErrnoCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function isRetryableRenameError(error: unknown): boolean {
  const code = getErrnoCode(error);
  return code === 'EPERM' || code === 'EACCES' || code === 'EBUSY';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function resolveDefaultLogDir(
  dataDir: string = resolveDefaultDataDir(),
  env: NodeJS.ProcessEnv = process.env,
): string {
  const configured = env.ANTIGRAVITY_EXECUTABLE_DATA_DIR?.trim();
  if (configured && configured.length > 0) {
    return configured;
  }
  return join(dataDir, 'reminder-sidecar');
}

export function shiftLocalDate(dateStr: string, deltaDays: number): string {
  const valid = LocalDateSchema.parse(dateStr);
  const year = Number(valid.slice(0, 4));
  const month = Number(valid.slice(5, 7));
  const day = Number(valid.slice(8, 10));
  const shifted = new Date(Date.UTC(year, month - 1, day + Math.trunc(deltaDays)));
  const outYear = String(shifted.getUTCFullYear()).padStart(4, '0');
  const outMonth = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const outDay = String(shifted.getUTCDate()).padStart(2, '0');
  return `${outYear}-${outMonth}-${outDay}`;
}

export class ReminderLogStore {
  readonly logDir: string;
  readonly logPath: string;

  private readonly sent = new Map<string, string>();
  private readonly muted = new Map<string, string>();
  private writeQueue: Promise<void> = Promise.resolve();
  private lastStamp: string | null = null;
  private hasLoaded = false;

  constructor(logDir: string = resolveDefaultLogDir()) {
    this.logDir = logDir;
    this.logPath = join(logDir, REMINDER_LOG_FILENAME);
  }

  get size(): number {
    return this.sent.size;
  }

  private async readFileStamp(): Promise<string | null> {
    try {
      const st = await stat(this.logPath);
      return `${st.ino}:${st.mtimeMs}:${st.size}`;
    } catch (error) {
      if (getErrnoCode(error) === 'ENOENT') return null;
      throw error;
    }
  }

  async loadIfChanged(): Promise<ReminderLogLoadResult> {
    const stamp = await this.readFileStamp();
    if (this.hasLoaded && stamp === this.lastStamp) {
      return { kind: 'cached', count: this.sent.size };
    }
    return this.load();
  }

  async load(): Promise<ReminderLogLoadResult> {
    const stamp = await this.readFileStamp();
    let raw: string;
    try {
      raw = await readFile(this.logPath, 'utf8');
    } catch (error) {
      if (getErrnoCode(error) === 'ENOENT') {
        this.sent.clear();
        this.muted.clear();
        this.lastStamp = null;
        this.hasLoaded = true;
        return { kind: 'missing', count: 0 };
      }
      throw error;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      this.sent.clear();
      this.muted.clear();
      this.lastStamp = stamp;
      this.hasLoaded = true;
      return { kind: 'corrupt', count: 0 };
    }

    const validated = ReminderLogSchema.safeParse(parsedJson);
    if (!validated.success) {
      this.sent.clear();
      this.muted.clear();
      this.lastStamp = stamp;
      this.hasLoaded = true;
      return { kind: 'corrupt', count: 0 };
    }

    this.sent.clear();
    this.muted.clear();
    for (const [key, sentAtIso] of Object.entries(validated.data.sent)) {
      this.sent.set(key, sentAtIso);
    }
    for (const [key, mutedAtIso] of Object.entries(validated.data.muted ?? {})) {
      this.muted.set(key, mutedAtIso);
    }
    this.lastStamp = stamp;
    this.hasLoaded = true;
    return { kind: 'ok', count: this.sent.size };
  }

  has(key: string): boolean {
    return this.sent.has(key);
  }

  get(key: string): string | undefined {
    return this.sent.get(key);
  }

  getSentKeys(): ReadonlySet<string> {
    return new Set(this.sent.keys());
  }

  markSent(key: string, sentAtIso: string): boolean {
    if (this.sent.has(key)) {
      return false;
    }
    this.sent.set(key, sentAtIso);
    return true;
  }

  isMuted(occurrenceKey: string): boolean {
    return this.muted.has(occurrenceKey);
  }

  getMutedKeys(): ReadonlySet<string> {
    return new Set(this.muted.keys());
  }

  setMuted(occurrenceKey: string, muted: boolean, mutedAtIso: string = new Date().toISOString()): boolean {
    const trimmed = occurrenceKey.trim();
    if (!trimmed) return false;
    if (muted) {
      if (this.muted.has(trimmed)) return false;
      this.muted.set(trimmed, mutedAtIso);
      return true;
    }
    return this.muted.delete(trimmed);
  }

  pruneOlderThan(cutoffDateStr: string): number {
    const cutoff = LocalDateSchema.parse(cutoffDateStr);
    let removed = 0;
    const pruneMap = (target: Map<string, string>) => {
      for (const key of [...target.keys()]) {
        const colonIndex = key.indexOf(':');
        if (colonIndex === -1) {
          continue;
        }
        const datePart = key.slice(0, colonIndex);
        if (isValidLocalDate(datePart) && datePart < cutoff) {
          target.delete(key);
          removed += 1;
        }
      }
    };
    pruneMap(this.sent);
    pruneMap(this.muted);
    return removed;
  }

  private async writeAtomic(snapshot: ReminderLog): Promise<void> {
    await mkdir(this.logDir, { recursive: true, mode: 0o700 });
    const tempPath = `${this.logPath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    const payload = `${JSON.stringify(snapshot, null, 2)}\n`;

    await writeFile(tempPath, payload, { encoding: 'utf8', mode: 0o600 });
    try {
      for (let attempt = 0; attempt <= RENAME_RETRY_DELAYS_MS.length; attempt += 1) {
        try {
          await rename(tempPath, this.logPath);
          this.lastStamp = await this.readFileStamp().catch(() => null);
          this.hasLoaded = true;
          return;
        } catch (error) {
          const delay = RENAME_RETRY_DELAYS_MS[attempt];
          if (delay === undefined || !isRetryableRenameError(error)) {
            throw error;
          }
          await sleep(delay);
        }
      }
    } catch (error) {
      await unlink(tempPath).catch(() => undefined);
      throw error;
    }
  }

  save(): Promise<void> {
    const snapshot: ReminderLog = {
      schemaVersion: 1,
      sent: Object.fromEntries(this.sent),
      muted: Object.fromEntries(this.muted),
    };
    const run = this.writeQueue.then(
      () => this.writeAtomic(snapshot),
      () => this.writeAtomic(snapshot),
    );
    this.writeQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

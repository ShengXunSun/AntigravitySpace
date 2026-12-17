// Adapted from Tavern-In-AGY (Apache-2.0, commit 6def2f03) `src/core/storage.ts`.
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

function sleepSync(ms: number): void {
  if (ms <= 0) return;
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      // Fallback when SharedArrayBuffer is unavailable.
    }
  }
}

export function ensureDirSync(dir: string): void {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

export function renameWithRetry(
  tmpPath: string,
  filePath: string,
  maxAttempts = 6,
  renameFn: (src: string, dest: string) => void = renameSync,
): void {
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      renameFn(tmpPath, filePath);
      return;
    } catch (err) {
      lastErr = err;
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') {
        sleepSync(12 * (attempt + 1));
        continue;
      }
      break;
    }
  }
  try {
    if (existsSync(tmpPath)) unlinkSync(tmpPath);
  } catch {
    // Ignore cleanup error on failed atomic write.
  }
  throw lastErr;
}

export function writeFileAtomicSync(filePath: string, body: string | Buffer): void {
  ensureDirSync(dirname(filePath));
  const nonce = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}`;
  const tmpPath = `${filePath}.${nonce}.tmp`;
  writeFileSync(tmpPath, body);
  renameWithRetry(tmpPath, filePath);
}

export function writeJsonAtomicSync(filePath: string, data: unknown): void {
  writeFileAtomicSync(filePath, JSON.stringify(data, null, 2));
}

export function readJsonSafeSync<T>(filePath: string): T | null {
  if (!existsSync(filePath)) return null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return JSON.parse(readFileSync(filePath, 'utf8')) as T;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (
        attempt < 3 &&
        (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY' || err instanceof SyntaxError)
      ) {
        sleepSync(10 * (attempt + 1));
        continue;
      }
      return null;
    }
  }
  return null;
}

export function safeFileKey(raw: string, fallback = 'default'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]/g, '_').slice(0, 80);
  return cleaned.length > 0 ? cleaned : fallback;
}

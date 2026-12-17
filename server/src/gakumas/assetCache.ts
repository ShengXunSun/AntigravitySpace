import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { renameWithRetry } from '../companion/atomicFs.js';
import { logEvent } from '../logger.js';

export const DEFAULT_GAKUMAS_R2_BASE = 'https://pub-2e2f5c45d3714278ab051f56652e15a6.r2.dev';
const DEFAULT_FETCH_TIMEOUT_MS = 60_000;
const OUTFIT_KEY_PATTERN = /^[a-z0-9]{4}-[a-z0-9]{4}-\d{4}$/;
const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/i;

export const STARTER_CUE_FAMILIES: readonly string[] = [
  'idle',
  'glad',
  'koufun',
  'yaruki',
  'doya',
  'tereru',
  'piece',
  'kime',
  'ojigi',
  'yes',
  'no',
  'think',
  'ask',
  'henji',
  'anshin',
  'odoroku',
  'angry',
  'akireru',
  'sad',
  'cry',
  'kuyashigaru',
  'kobiru',
  'yubisasi',
  'kohon',
  'clap',
  'bye',
  'akubi',
  'sit',
];

export interface ManifestAssetRow {
  readonly size: number;
  readonly hash: string;
  readonly type: string;
  readonly delivery?: string;
}

interface MotionMapItem {
  readonly character?: string;
  readonly body?: string;
  readonly face?: string;
}

interface MotionMapFamily {
  readonly id?: string;
  readonly items?: readonly MotionMapItem[];
}

interface MotionMapBucket {
  readonly families?: readonly MotionMapFamily[];
}

interface MotionMapFile {
  readonly buckets?: readonly MotionMapBucket[];
}

interface LibraryJson {
  readonly r2?: { readonly baseUrl?: string };
  readonly idols?: ReadonlyArray<{ readonly id: string; readonly pack?: string; readonly costumes?: Record<string, { readonly pack?: string; readonly localOnly?: boolean }> }>;
  readonly packs?: Record<string, { readonly r2Prefix?: string }>;
}

interface ResourceManifestJson {
  readonly assets?: Record<string, { readonly size?: number; readonly hash?: string; readonly type?: string; readonly delivery?: string }>;
}

interface OutfitManifestJson {
  readonly r2Prefix?: string;
  readonly outfits?: ReadonlyArray<{
    readonly key?: string;
    readonly idol?: string;
    readonly glb?: readonly [number, string];
    readonly tex?: ReadonlyArray<readonly [string, number, string]>;
    readonly profile?: readonly [string, number, string, string?];
    readonly delivery?: string;
  }>;
}

export interface GakumasCacheStats {
  readonly cacheDir: string;
  readonly fileCount: number;
  readonly totalBytes: number;
  readonly starterIdol: string;
  readonly starterTotalFiles: number;
  readonly starterCachedFiles: number;
  readonly starterTotalBytes: number;
  readonly starterCachedBytes: number;
  readonly starterReady: boolean;
  readonly prefetching: boolean;
  readonly prefetchDone: number;
  readonly prefetchTotal: number;
  readonly prefetchError: string | null;
}

export interface GakumasAssetCacheOptions {
  readonly stageDir: string;
  readonly cacheDir: string;
  readonly extraReadRoots?: readonly string[];
  readonly upstreamBaseOverride?: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

const MIME_MAP: Readonly<Record<string, string>> = {
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.vmd': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.obj': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

function readJsonOptional<T>(filePath: string): T | null {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function isValidManifestKey(key: string): boolean {
  if (!key || key.length > 512) return false;
  if (key.startsWith('/') || key.includes('\\') || key.includes('\0')) return false;
  const parts = key.split('/');
  for (const part of parts) {
    if (!part || part === '.' || part === '..') return false;
  }
  return true;
}

function validateUpstreamBase(raw: string, allowLoopbackHttp: boolean): string {
  const parsed = new URL(raw.trim());
  const isHttps = parsed.protocol === 'https:';
  const isLoopbackHttp =
    allowLoopbackHttp &&
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  if (!isHttps && !isLoopbackHttp) {
    throw new Error(`Unsupported Gakumas asset upstream URL: ${raw}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Upstream URL must not contain credentials.');
  }
  return parsed.href.replace(/\/+$/, '');
}

async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolveHash, rejectHash) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolveHash(hash.digest('hex')));
    stream.on('error', rejectHash);
  });
}

function listFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRecursive(full));
    else if (entry.isFile() && !entry.name.endsWith('.tmp')) out.push(full);
  }
  return out;
}

export class GakumasAssetCache {
  public readonly cacheDir: string;
  public readonly upstreamBase: string;
  public readonly extraReadRoots: readonly string[];
  private readonly stageDir: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly assets = new Map<string, ManifestAssetRow>();
  private readonly motionByStem = new Map<string, string>();
  private readonly motionFamilies = new Map<string, MotionMapItem[]>();
  private readonly verifiedHashes = new Map<string, string>();
  private readonly inFlight = new Map<string, Promise<string>>();
  private prefetching = false;
  private prefetchDone = 0;
  private prefetchTotal = 0;
  private prefetchError: string | null = null;

  public constructor(options: GakumasAssetCacheOptions) {
    this.stageDir = resolve(options.stageDir);
    this.cacheDir = resolve(options.cacheDir);
    this.extraReadRoots = (options.extraReadRoots ?? [])
      .map((r) => r.trim())
      .filter((r) => r.length > 0)
      .map((r) => resolve(r));
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;

    const library = readJsonOptional<LibraryJson>(join(this.stageDir, 'library.json'));
    const rawBase = options.upstreamBaseOverride ?? library?.r2?.baseUrl ?? DEFAULT_GAKUMAS_R2_BASE;
    this.upstreamBase = validateUpstreamBase(rawBase, options.upstreamBaseOverride !== undefined);

    const manifest = readJsonOptional<ResourceManifestJson>(
      join(this.stageDir, 'resource-manifest.json'),
    );
    if (manifest?.assets) {
      for (const [key, row] of Object.entries(manifest.assets)) {
        if (!isValidManifestKey(key)) continue;
        const size = Number(row?.size);
        if (!Number.isFinite(size) || size < 0) continue;
        this.assets.set(key, {
          size,
          hash: String(row?.hash ?? ''),
          type: String(row?.type ?? '') || MIME_MAP[extname(key).toLowerCase()] || 'application/octet-stream',
          delivery: row?.delivery,
        });
      }
    }

    const outfits = readJsonOptional<OutfitManifestJson>(join(this.stageDir, 'outfit-manifest.json'));
    if (outfits?.outfits) {
      const prefix = String(outfits.r2Prefix || 'outfits').replace(/^\/+|\/+$/g, '');
      const addOutfitAsset = (key: string, size: number, hash: string, type: string, delivery?: string) => {
        if (!isValidManifestKey(key) || this.assets.has(key)) return;
        if (!Number.isFinite(size) || size < 0) return;
        this.assets.set(key, { size, hash, type, delivery });
      };
      for (const outfit of outfits.outfits) {
        const key = String(outfit?.key ?? '');
        const idol = String(outfit?.idol ?? '');
        if (!idol || !OUTFIT_KEY_PATTERN.test(key) || !key.startsWith(`${idol}-`)) continue;
        const pack = `${prefix}/${key}`;
        if (outfit.glb && outfit.glb[1]) {
          addOutfitAsset(`${pack}/${key}.glb`, Number(outfit.glb[0]), String(outfit.glb[1]), 'model/gltf-binary', outfit.delivery);
        }
        for (const tex of outfit.tex ?? []) {
          if (tex[0] && tex[2]) {
            addOutfitAsset(`${pack}/Texture2D/${tex[0]}`, Number(tex[1]), String(tex[2]), 'image/png', outfit.delivery);
          }
        }
        if (outfit.profile && outfit.profile[0] && outfit.profile[2]) {
          addOutfitAsset(
            String(outfit.profile[0]).replace(/^\.\//, ''),
            Number(outfit.profile[1]),
            String(outfit.profile[2]),
            'application/json',
            outfit.delivery,
          );
        }
      }
    }

    for (const key of this.assets.keys()) {
      if (!key.startsWith('motions/')) continue;
      const stem = basename(key, extname(key)).toLowerCase();
      if (!this.motionByStem.has(stem)) this.motionByStem.set(stem, key);
      const dashed = stem.replace(/_/g, '-');
      if (!this.motionByStem.has(dashed)) this.motionByStem.set(dashed, key);
    }

    const motionMap = readJsonOptional<MotionMapFile>(join(this.stageDir, 'gakumas-motion-map.json'));
    for (const bucket of motionMap?.buckets ?? []) {
      for (const fam of bucket.families ?? []) {
        if (!fam.id) continue;
        const list = this.motionFamilies.get(fam.id) ?? [];
        for (const item of fam.items ?? []) list.push(item);
        this.motionFamilies.set(fam.id, list);
      }
    }
  }

  public isLoaded(): boolean {
    return this.assets.size > 0;
  }

  public getManifestEntry(key: string): ManifestAssetRow | undefined {
    if (!isValidManifestKey(key)) return undefined;
    return this.assets.get(key);
  }

  private safePathUnder(root: string, key: string): string | null {
    if (!isValidManifestKey(key)) return null;
    const candidate = resolve(root, ...key.split('/'));
    if (candidate !== root && !candidate.startsWith(root + sep)) return null;
    return candidate;
  }

  private async isVerifiedFile(filePath: string, row: ManifestAssetRow): Promise<boolean> {
    let st;
    try {
      st = await stat(filePath);
    } catch {
      return false;
    }
    if (!st.isFile() || st.size !== row.size) return false;
    if (!SHA256_HEX_PATTERN.test(row.hash)) return true;
    const memoKey = `${filePath}|${st.size}|${st.mtimeMs}`;
    let actual = this.verifiedHashes.get(memoKey);
    if (!actual) {
      actual = await computeFileSha256(filePath);
      this.verifiedHashes.set(memoKey, actual);
    }
    return actual === row.hash.toLowerCase();
  }

  public async findVerifiedLocal(key: string, row: ManifestAssetRow): Promise<string | null> {
    const roots = [this.stageDir, ...this.extraReadRoots, this.cacheDir];
    for (const root of roots) {
      const candidate = this.safePathUnder(root, key);
      if (candidate && (await this.isVerifiedFile(candidate, row))) {
        return candidate;
      }
    }
    return null;
  }

  public async ensureCached(key: string): Promise<{ readonly filePath: string; readonly row: ManifestAssetRow; readonly hit: boolean }> {
    if (!isValidManifestKey(key)) {
      throw new GakumasCacheError(400, 'Invalid asset key.');
    }
    const row = this.assets.get(key);
    if (!row) {
      throw new GakumasCacheError(404, 'Asset not found in manifest.');
    }
    const localHit = await this.findVerifiedLocal(key, row);
    if (localHit) {
      return { filePath: localHit, row, hit: true };
    }

    let pending = this.inFlight.get(key);
    if (!pending) {
      pending = this.downloadAndVerify(key, row).finally(() => {
        this.inFlight.delete(key);
      });
      this.inFlight.set(key, pending);
    }
    const filePath = await pending;
    return { filePath, row, hit: false };
  }

  private async downloadAndVerify(key: string, row: ManifestAssetRow): Promise<string> {
    const targetPath = this.safePathUnder(this.cacheDir, key);
    if (!targetPath) throw new GakumasCacheError(400, 'Invalid cache target path.');
    mkdirSync(dirname(targetPath), { recursive: true });

    const encodedKey = key.split('/').map(encodeURIComponent).join('/');
    const url = `${this.upstreamBase}/${encodedKey}`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      throw new GakumasCacheError(
        isTimeout ? 504 : 502,
        `Upstream download failed for ${key}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new GakumasCacheError(
        res.status === 404 ? 404 : 502,
        `Upstream returned HTTP ${res.status} for ${key}.`,
      );
    }

    const declaredLen = Number(res.headers.get('content-length'));
    if (Number.isFinite(declaredLen) && declaredLen > 0 && declaredLen !== row.size) {
      await res.body?.cancel().catch(() => undefined);
      throw new GakumasCacheError(
        502,
        `Upstream size mismatch for ${key} (expected ${row.size}, got ${declaredLen}).`,
      );
    }

    const nonce = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}`;
    const tmpPath = `${targetPath}.${nonce}.tmp`;
    const cleanup = () => {
      try {
        if (existsSync(tmpPath)) unlinkSync(tmpPath);
      } catch {
        // Ignore temp cleanup failure.
      }
    };

    try {
      const hash = createHash('sha256');
      let written = 0;
      const writer = createWriteStream(tmpPath);
      const writerDone = new Promise<void>((resW, rejW) => {
        writer.once('finish', resW);
        writer.once('error', rejW);
      });

      if (res.body) {
        const reader = res.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          written += value.byteLength;
          if (written > row.size) {
            await reader.cancel().catch(() => undefined);
            writer.destroy();
            throw new GakumasCacheError(
              502,
              `Upstream exceeded expected size for ${key} (limit ${row.size} bytes).`,
            );
          }
          hash.update(value);
          if (!writer.write(value)) {
            await new Promise<void>((r) => writer.once('drain', r));
          }
        }
      } else {
        const buf = Buffer.from(await res.arrayBuffer());
        written = buf.byteLength;
        if (written > row.size) {
          writer.destroy();
          throw new GakumasCacheError(502, `Upstream exceeded expected size for ${key}.`);
        }
        hash.update(buf);
        writer.write(buf);
      }

      writer.end();
      await writerDone;

      if (written !== row.size) {
        throw new GakumasCacheError(
          502,
          `Upstream byte count mismatch for ${key} (expected ${row.size}, got ${written}).`,
        );
      }

      if (SHA256_HEX_PATTERN.test(row.hash)) {
        const actual = hash.digest('hex');
        if (actual !== row.hash.toLowerCase()) {
          throw new GakumasCacheError(502, `SHA-256 verification failed for ${key}.`);
        }
      }

      renameWithRetry(tmpPath, targetPath);
      const st = await stat(targetPath);
      if (SHA256_HEX_PATTERN.test(row.hash)) {
        this.verifiedHashes.set(`${targetPath}|${st.size}|${st.mtimeMs}`, row.hash.toLowerCase());
      }
      logEvent('info', 'gakumas_asset_cached', { key, bytes: written });
      return targetPath;
    } catch (err) {
      cleanup();
      throw err;
    }
  }

  public getStarterKeys(idolId = 'fktn', includeMotions = true): string[] {
    const safeIdol = /^[a-z0-9]{4}$/.test(idolId) ? idolId : 'fktn';
    const keys = new Set<string>();
    const idolPrefix = `idols/${safeIdol}/`;
    for (const [key, row] of this.assets.entries()) {
      if (key.startsWith(idolPrefix) && row.delivery !== 'frontend') {
        keys.add(key);
      }
    }
    if (includeMotions) {
      for (const fam of STARTER_CUE_FAMILIES) {
        const items = this.motionFamilies.get(fam) ?? [];
        const eligible = items.filter(
          (i) => (i.character === 'cmmn' || i.character === safeIdol) && i.body && i.face,
        );
        const pick = eligible.find((i) => i.character === safeIdol) ?? eligible[0];
        if (!pick) continue;
        for (const stem of [pick.body, pick.face]) {
          if (!stem) continue;
          const found = this.motionByStem.get(stem.toLowerCase().replace(/_/g, '-'));
          if (found) keys.add(found);
        }
      }
    }
    return [...keys];
  }

  public getStats(idolId = 'fktn'): GakumasCacheStats {
    const files = listFilesRecursive(this.cacheDir);
    let totalBytes = 0;
    for (const f of files) {
      try {
        totalBytes += statSync(f).size;
      } catch {
        // Ignore racing removal.
      }
    }
    const starterKeys = this.getStarterKeys(idolId, true);
    let starterTotalBytes = 0;
    let starterCachedBytes = 0;
    let starterCachedFiles = 0;
    for (const key of starterKeys) {
      const row = this.assets.get(key);
      if (!row) continue;
      starterTotalBytes += row.size;
      const inCache = this.safePathUnder(this.cacheDir, key);
      const present =
        (inCache && existsSync(inCache) && statSync(inCache).size === row.size) ||
        this.extraReadRoots.some((r) => {
          const p = this.safePathUnder(r, key);
          return Boolean(p && existsSync(p) && statSync(p).size === row.size);
        });
      if (present) {
        starterCachedFiles += 1;
        starterCachedBytes += row.size;
      }
    }
    return {
      cacheDir: this.cacheDir,
      fileCount: files.length,
      totalBytes,
      starterIdol: idolId,
      starterTotalFiles: starterKeys.length,
      starterCachedFiles,
      starterTotalBytes,
      starterCachedBytes,
      starterReady: starterKeys.length > 0 && starterCachedFiles === starterKeys.length,
      prefetching: this.prefetching,
      prefetchDone: this.prefetchDone,
      prefetchTotal: this.prefetchTotal,
      prefetchError: this.prefetchError,
    };
  }

  public startPrefetch(idolId = 'fktn', includeMotions = true): GakumasCacheStats {
    if (this.prefetching) return this.getStats(idolId);
    const keys = this.getStarterKeys(idolId, includeMotions);
    this.prefetching = true;
    this.prefetchDone = 0;
    this.prefetchTotal = keys.length;
    this.prefetchError = null;

    void (async () => {
      let cursor = 0;
      const worker = async () => {
        while (cursor < keys.length) {
          const key = keys[cursor++];
          if (!key) break;
          try {
            await this.ensureCached(key);
            this.prefetchDone += 1;
          } catch (err) {
            this.prefetchError = err instanceof Error ? err.message : String(err);
          }
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      this.prefetching = false;
    })();

    return this.getStats(idolId);
  }

  public clearCache(): GakumasCacheStats {
    this.verifiedHashes.clear();
    if (existsSync(this.cacheDir)) {
      for (const entry of readdirSync(this.cacheDir)) {
        rmSync(join(this.cacheDir, entry), { recursive: true, force: true });
      }
    }
    this.prefetchError = null;
    this.prefetchDone = 0;
    this.prefetchTotal = 0;
    return this.getStats();
  }
}

export class GakumasCacheError extends Error {
  public readonly status: number;

  public constructor(status: number, message: string) {
    super(message);
    this.name = 'GakumasCacheError';
    this.status = status;
  }
}

function writeJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  cors: Record<string, string>,
): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...cors,
  });
  res.end(JSON.stringify(body));
}

function readJsonSmall(req: IncomingMessage, maxBytes = 8192): Promise<Record<string, unknown>> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (c: Buffer) => {
      total += c.length;
      if (total > maxBytes) {
        rejectBody(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (total === 0) return resolveBody({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolveBody(parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {});
      } catch {
        rejectBody(new Error('Invalid JSON'));
      }
    });
    req.on('error', rejectBody);
  });
}

export async function serveCachedKey(
  cache: GakumasAssetCache,
  req: IncomingMessage,
  res: ServerResponse,
  key: string,
  cors: Record<string, string>,
): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', ...cors });
    res.end('Method not allowed');
    return;
  }
  try {
    const { filePath, row, hit } = await cache.ensureCached(key);
    res.writeHead(200, {
      'Content-Type': row.type,
      'Content-Length': String(row.size),
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Gakumas-Cache': hit ? 'HIT' : 'MISS',
      ...cors,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    stream.pipe(res);
  } catch (err) {
    const status = err instanceof GakumasCacheError ? err.status : 502;
    writeJson(res, status, { error: err instanceof Error ? err.message : String(err) }, cors);
  }
}

export function createGakumasRoutesHandler(cache: GakumasAssetCache) {
  return async (
    req: IncomingMessage,
    res: ServerResponse,
    urlPath: string,
    cors: Record<string, string>,
  ): Promise<boolean> => {
    if (
      (urlPath === '/api/local-library' || urlPath === '/gakumas-stage/api/local-library') &&
      req.method === 'GET'
    ) {
      writeJson(
        res,
        200,
        { enabled: cache.isLoaded(), roots: cache.extraReadRoots.length + 1 },
        cors,
      );
      return true;
    }

    const libPrefixes = ['/gakumas-stage/library/file/', '/library/file/'];
    for (const prefix of libPrefixes) {
      if (urlPath.startsWith(prefix)) {
        let key = '';
        try {
          key = decodeURIComponent(urlPath.slice(prefix.length));
        } catch {
          writeJson(res, 400, { error: 'Malformed URL encoding.' }, cors);
          return true;
        }
        await serveCachedKey(cache, req, res, key, cors);
        return true;
      }
    }

    if (urlPath === '/api/gakumas/cache') {
      if (req.method === 'GET') {
        writeJson(res, 200, cache.getStats(), cors);
        return true;
      }
      if (req.method === 'DELETE') {
        writeJson(res, 200, cache.clearCache(), cors);
        return true;
      }
    }

    if (urlPath === '/api/gakumas/cache/prefetch' && req.method === 'POST') {
      try {
        const body = await readJsonSmall(req);
        const idolId = typeof body.idolId === 'string' ? body.idolId : 'fktn';
        const includeMotions = body.includeMotions !== false;
        const stats = cache.startPrefetch(idolId, includeMotions);
        writeJson(res, stats.starterReady ? 200 : 202, stats, cors);
      } catch (err) {
        writeJson(res, 400, { error: err instanceof Error ? err.message : String(err) }, cors);
      }
      return true;
    }

    return false;
  };
}

import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GakumasCacheError, GakumasAssetCache } from '../src/gakumas/assetCache.js';

function sha256(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

describe('GakumasAssetCache', () => {
  const dirs: string[] = [];
  const makeDir = () => {
    const d = mkdtempSync(join(tmpdir(), 'agyspace-gk-'));
    dirs.push(d);
    return d;
  };

  afterEach(() => {
    while (dirs.length > 0) {
      const d = dirs.pop()!;
      rmSync(d, { recursive: true, force: true });
    }
  });

  it('fetches, verifies SHA-256, persists across instances, and rejects unknown keys, traversal, redirects, and bad hashes', async () => {
    const stageDir = makeDir();
    const cacheDir = makeDir();
    const payload = Buffer.from('glTF-sample-binary-content-12345');
    const badHash = '0'.repeat(64);
    let upstreamHits = 0;

    const upstream = createServer((req, res) => {
      upstreamHits += 1;
      if (req.url === '/idols/fktn/fktn-casl.glb') {
        res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Content-Length': String(payload.length) });
        res.end(payload);
        return;
      }
      if (req.url === '/idols/fktn/bad.glb') {
        res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Content-Length': String(payload.length) });
        res.end(payload);
        return;
      }
      if (req.url === '/idols/fktn/redir.glb') {
        res.writeHead(302, { Location: 'https://evil.example/payload.glb' });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
    const addr = upstream.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      mkdirSync(stageDir, { recursive: true });
      writeFileSync(
        join(stageDir, 'library.json'),
        JSON.stringify({ version: 1, r2: { baseUrl: 'https://example.r2.dev' }, idols: [{ id: 'fktn', pack: 'idols/fktn' }] }),
      );
      writeFileSync(
        join(stageDir, 'resource-manifest.json'),
        JSON.stringify({
          assets: {
            'idols/fktn/fktn-casl.glb': { size: payload.length, hash: sha256(payload), type: 'model/gltf-binary' },
            'idols/fktn/bad.glb': { size: payload.length, hash: badHash, type: 'model/gltf-binary' },
            'idols/fktn/redir.glb': { size: payload.length, hash: sha256(payload), type: 'model/gltf-binary' },
          },
        }),
      );

      const cache1 = new GakumasAssetCache({
        stageDir,
        cacheDir,
        upstreamBaseOverride: baseUrl,
      });

      const first = await cache1.ensureCached('idols/fktn/fktn-casl.glb');
      expect(first.hit).toBe(false);
      expect(upstreamHits).toBe(1);

      // Simulate restart on a different port with a brand-new cache instance.
      const cache2 = new GakumasAssetCache({
        stageDir,
        cacheDir,
        upstreamBaseOverride: 'http://127.0.0.1:1',
        fetchImpl: () => Promise.reject(new Error('should not hit network')),
      });
      const second = await cache2.ensureCached('idols/fktn/fktn-casl.glb');
      expect(second.hit).toBe(true);
      expect(upstreamHits).toBe(1);

      // Unknown key -> 404.
      await expect(cache1.ensureCached('idols/fktn/missing.glb')).rejects.toMatchObject({
        status: 404,
      });

      // Traversal -> 400.
      await expect(cache1.ensureCached('../secret.json')).rejects.toBeInstanceOf(GakumasCacheError);
      await expect(cache1.ensureCached('idols/fktn/../../etc/passwd')).rejects.toMatchObject({
        status: 400,
      });

      // Bad SHA-256 -> 502 and not persisted.
      await expect(cache1.ensureCached('idols/fktn/bad.glb')).rejects.toMatchObject({
        status: 502,
      });

      // Redirect -> 502.
      await expect(cache1.ensureCached('idols/fktn/redir.glb')).rejects.toMatchObject({
        status: 502,
      });

      // Stats and clear.
      const before = cache1.getStats('fktn');
      expect(before.fileCount).toBe(1);
      expect(before.totalBytes).toBe(payload.length);
      const after = cache1.clearCache();
      expect(after.fileCount).toBe(0);
      expect(after.totalBytes).toBe(0);
    } finally {
      await new Promise<void>((r) => upstream.close(() => r()));
    }
  });
});

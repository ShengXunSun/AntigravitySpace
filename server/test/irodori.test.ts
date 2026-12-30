import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertLoopbackHttpUrl,
  buildIrodoriSpeechPayload,
  isLoopbackHttpUrl,
} from '../src/tts/irodori.js';
import { TtsConfigStore } from '../src/tts/ttsConfigStore.js';
import { createTtsRoutesHandler } from '../src/tts/ttsRoutes.js';
import type { SecretBox } from '../src/workspace/secretBox.js';

function makeTinyWav(): Buffer {
  const buf = Buffer.alloc(44);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(48000, 24);
  buf.writeUInt32LE(96000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(0, 40);
  return buf;
}

describe('Irodori-TTS loopback adapter and routes', () => {
  it('accepts only loopback http URLs and rejects https, LAN IPs, and credentials', () => {
    expect(isLoopbackHttpUrl('http://127.0.0.1:8088')).toBe(true);
    expect(isLoopbackHttpUrl('http://localhost:8088')).toBe(true);
    expect(isLoopbackHttpUrl('http://[::1]:8088')).toBe(true);
    expect(isLoopbackHttpUrl('https://127.0.0.1:8088')).toBe(false);
    expect(isLoopbackHttpUrl('http://192.168.1.5:8088')).toBe(false);
    expect(isLoopbackHttpUrl('http://user:pass@127.0.0.1:8088')).toBe(false);
    expect(() => assertLoopbackHttpUrl('http://192.168.1.5:8088')).toThrow(/loopback/i);
  });

  it('builds speech.cpp payload with instructions, T2 CFG tuning, optional steps, and supportedOptions filtering', () => {
    const payload = buildIrodoriSpeechPayload(
      {
        backend: 'speech_cpp',
        model: 'Irodori-TTS-v5-Small',
        voice: 'kotone',
        speed: 1.0,
        streamSse: false,
        cfgGuidanceMode: 'alternating',
        cfgScaleText: 2.4,
        cfgScaleSpeaker: 3.6,
        cfgScaleInstructions: 2.5,
        cfgScaleTag: 2.5,
        truncationFactor: 0.85,
        keepTail: true,
      },
      { input: '[cheerful]おはよう！', voice: 'kotone_happy', styleCaption: '明るい話し方', steps: 64 },
    );
    expect(payload).toEqual({
      model: 'Irodori-TTS-v5-Small',
      input: '[cheerful]おはよう！',
      voice: 'kotone_happy',
      instructions: '明るい話し方',
      response_format: 'wav',
      speed: 1.0,
      steps: 64,
      cfg_guidance_mode: 'alternating',
      cfg_scale_text: 2.4,
      cfg_scale_speaker: 3.6,
      cfg_scale_instructions: 2.5,
      cfg_scale_tag: 2.5,
      truncation_factor: 0.85,
      keep_tail: true,
    });

    const filtered = buildIrodoriSpeechPayload(
      {
        backend: 'speech_cpp',
        model: 'other-model',
        voice: 'kotone',
        speed: 1.0,
        streamSse: false,
        cfgGuidanceMode: 'alternating',
        cfgScaleText: 2.4,
        cfgScaleTag: 2.5,
        keepTail: true,
      },
      {
        input: 'おはよう！',
        steps: 64,
        supportedOptions: new Set(['steps']),
      },
    );
    expect(filtered).toEqual({
      model: 'other-model',
      input: 'おはよう！',
      voice: 'kotone',
      response_format: 'wav',
      speed: 1.0,
      steps: 64,
    });
  });

  it('defaults TtsConfigStore to T2 tuning, migrates untouched legacy 40-step configs to 64, and preserves custom steps', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-tts-t2-'));
    try {
      const fresh = new TtsConfigStore(dir, undefined, { skipAutoDetect: true });
      expect(fresh.getPublicConfig()).toMatchObject({
        steps: 64,
        cfgGuidanceMode: 'alternating',
        cfgScaleText: 2.4,
        cfgScaleSpeaker: 3.6,
        cfgScaleInstructions: 2.5,
        cfgScaleTag: 2.5,
        truncationFactor: 0.85,
        keepTail: true,
      });

      // Legacy config saved with old 40-step default and no cfgGuidanceMode upgrades to 64 + T2.
      const cfgPath = join(dir, 'tts-config.json');
      writeFileSync(cfgPath, JSON.stringify({ backend: 'speech_cpp', steps: 40, voice: 'rinami' }), 'utf8');
      const migrated = new TtsConfigStore(dir, undefined, { skipAutoDetect: true });
      expect(migrated.getPublicConfig().steps).toBe(64);
      expect(migrated.getPublicConfig().cfgGuidanceMode).toBe('alternating');

      // Legacy config where user explicitly chose 16 steps keeps 16 while picking up T2 CFG defaults.
      writeFileSync(cfgPath, JSON.stringify({ backend: 'speech_cpp', steps: 16, voice: 'rinami' }), 'utf8');
      const customSteps = new TtsConfigStore(dir, undefined, { skipAutoDetect: true });
      expect(customSteps.getPublicConfig().steps).toBe(16);
      expect(customSteps.getPublicConfig().cfgScaleSpeaker).toBe(3.6);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('nests style_caption inside irodori for irodori_server backend', () => {
    const payload = buildIrodoriSpeechPayload(
      { backend: 'irodori_server', model: 'irodori-tts', voice: 'kotone', speed: 1.05, streamSse: true },
      { input: '[cheerful]おはよう！', styleCaption: '明るい話し方' },
    );
    expect(payload).toEqual({
      model: 'irodori-tts',
      input: '[cheerful]おはよう！',
      voice: 'kotone',
      response_format: 'wav',
      speed: 1.05,
      stream_format: 'sse',
      irodori: {
        chunking_enabled: true,
        first_sentence_chunk_min_chars: 1,
        style_caption: '明るい話し方',
      },
    });
  });

  it('encrypts apiKey via SecretBox and hides plaintext on disk and in public config', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-tts-cfg-'));
    const box: SecretBox = {
      kind: 'dpapi',
      encrypt: (p) => `enc:${Buffer.from(p).toString('base64')}`,
      decrypt: (c) => Buffer.from(c.slice(4), 'base64').toString('utf8'),
    };
    try {
      const store = new TtsConfigStore(dir, box);
      const pub = store.update({ apiKey: 'super-secret-key' });
      expect(pub.hasApiKey).toBe(true);
      expect(store.getApiKey()).toBe('super-secret-key');
      const onDisk = readFileSync(join(dir, 'tts-config.json'), 'utf8');
      expect(onDisk).not.toContain('super-secret-key');
      expect(onDisk).toContain('enc:');
      expect(store.update({ clearApiKey: true }).hasApiKey).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves health, voices, unary WAV, SSE stream, 503 loading, redirect rejection, and size cap', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-tts-srv-'));
    let mode: 'wav' | 'sse' | '503' | 'redirect' | 'huge' = 'wav';
    let lastAuth = '';
    const wav = makeTinyWav();

    const upstream = createServer((req, res) => {
      lastAuth = req.headers.authorization ?? '';
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
        return;
      }
      if (req.url === '/v1/audio/voices') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ voices: [{ id: 'kotone' }, { id: 'alice' }] }));
        return;
      }
      if (req.url === '/v1/audio/speech') {
        if (mode === '503') {
          res.writeHead(503);
          res.end('loading');
          return;
        }
        if (mode === 'redirect') {
          res.writeHead(302, { Location: 'http://127.0.0.1:1/' });
          res.end();
          return;
        }
        if (mode === 'huge') {
          res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': String(20 * 1024 * 1024) });
          res.end();
          return;
        }
        if (mode === 'sse') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.write(`event: audio_chunk\ndata: ${JSON.stringify({ index: 0, audio_base64: wav.toString('base64') })}\n\n`);
          res.write(`event: done\ndata: {"chunks":1}\n\n`);
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'audio/wav' });
        res.end(wav);
      }
    });
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', () => r()));
    const upPort = (upstream.address() as { port: number }).port;

    const store = new TtsConfigStore(dir, undefined, { skipAutoDetect: true });
    store.update({ backend: 'irodori_server', endpointUrl: `http://127.0.0.1:${upPort}`, apiKey: 'tok-123' });
    const handler = createTtsRoutesHandler({ store });
    const bridge = createServer((req, res) => {
      void handler(req, res, (req.url ?? '/').split('?')[0] ?? '/', {});
    });
    await new Promise<void>((r) => bridge.listen(0, '127.0.0.1', () => r()));
    const brPort = (bridge.address() as { port: number }).port;

    try {
      const health = (await (await fetch(`http://127.0.0.1:${brPort}/api/tts/health`)).json()) as { ok: boolean };
      expect(health.ok).toBe(true);
      expect(lastAuth).toBe('Bearer tok-123');

      const voices = (await (await fetch(`http://127.0.0.1:${brPort}/api/tts/voices`)).json()) as { voices: string[] };
      expect(voices.voices).toEqual(['alice', 'kotone']);

      mode = 'wav';
      const wavRes = await fetch(`http://127.0.0.1:${brPort}/api/tts/speak`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: 'おはよう！' }),
      });
      expect(wavRes.status).toBe(200);
      const bytes = Buffer.from(await wavRes.arrayBuffer());
      expect(bytes.subarray(0, 4).toString('ascii')).toBe('RIFF');

      mode = 'sse';
      const sseRes = await fetch(`http://127.0.0.1:${brPort}/api/tts/speak`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: 'おはよう！', streamSse: true }),
      });
      expect(sseRes.headers.get('content-type')).toContain('text/event-stream');
      expect(await sseRes.text()).toContain('event: audio_chunk');

      mode = '503';
      const busyRes = await fetch(`http://127.0.0.1:${brPort}/api/tts/speak`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: 'おはよう！' }),
      });
      expect(busyRes.status).toBe(503);

      mode = 'redirect';
      const redirRes = await fetch(`http://127.0.0.1:${brPort}/api/tts/speak`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: 'おはよう！' }),
      });
      expect(redirRes.status).toBe(502);

      mode = 'huge';
      const hugeRes = await fetch(`http://127.0.0.1:${brPort}/api/tts/speak`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: 'おはよう！' }),
      });
      expect(hugeRes.status).toBe(502);
    } finally {
      await new Promise<void>((r) => bridge.close(() => r()));
      await new Promise<void>((r) => upstream.close(() => r()));
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('routes emotion suffixes for any base voice, falls back to loaded presets, honors pinned voices, forwards T2 tuning, and rejects empty voice with 409', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-tts-route-'));
    const sentBodies: Array<Record<string, unknown>> = [];
    const wav = makeTinyWav();
    const upstream = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
        sentBodies.push(body);
        res.writeHead(200, { 'Content-Type': 'audio/wav' });
        res.end(wav);
      });
    });
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', () => r()));
    const upPort = (upstream.address() as { port: number }).port;

    const store = new TtsConfigStore(dir, undefined, { skipAutoDetect: true });
    store.update({ backend: 'speech_cpp', endpointUrl: `http://127.0.0.1:${upPort}`, voice: 'saki' });
    const fakeLauncher = {
      getAvailableVoices: () => ['saki', 'saki_happy', 'saki_soft', 'hiro', 'hiro_happy'],
      getServedModelId: () => 'Irodori-TTS-v5-Small',
      shouldPassCustomSteps: () => true,
    } as never;
    const handler = createTtsRoutesHandler({ store, launcher: fakeLauncher });
    const bridge = createServer((req, res) => {
      void handler(req, res, (req.url ?? '/').split('?')[0] ?? '/', {});
    });
    await new Promise<void>((r) => bridge.listen(0, '127.0.0.1', () => r()));
    const brPort = (bridge.address() as { port: number }).port;

    const speak = (voice?: string) =>
      fetch(`http://127.0.0.1:${brPort}/api/tts/speak`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: 'おはよう！', ...(voice ? { voice } : {}) }),
      });

    try {
      expect((await speak('saki_happy')).status).toBe(200);
      expect((await speak('saki_excited')).status).toBe(200); // falls back to saki_happy
      expect((await speak('kotone_excited')).status).toBe(200); // stale voice ignored -> saki

      store.update({ voice: 'saki_soft' });
      expect((await speak('saki_happy')).status).toBe(200); // pinned -> saki_soft

      store.update({ voice: '' });
      const reopened = new TtsConfigStore(dir, undefined, { skipAutoDetect: true });
      expect(reopened.getPublicConfig().voice).toBe('');
      const unvoiced = await speak('kotone_happy');
      expect(unvoiced.status).toBe(409);

      expect(sentBodies.map((b) => String(b.voice ?? ''))).toEqual(['saki_happy', 'saki_happy', 'saki', 'saki_soft']);
      expect(sentBodies[0]).toMatchObject({
        steps: 64,
        cfg_guidance_mode: 'alternating',
        cfg_scale_text: 2.4,
        cfg_scale_speaker: 3.6,
        cfg_scale_instructions: 2.5,
        cfg_scale_tag: 2.5,
        truncation_factor: 0.85,
        keep_tail: true,
      });
    } finally {
      await new Promise<void>((r) => bridge.close(() => r()));
      await new Promise<void>((r) => upstream.close(() => r()));
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

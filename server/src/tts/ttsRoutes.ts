import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import {
  TtsBackendSchema,
  TtsCfgGuidanceModeSchema,
  TtsProviderSchema,
  resolveConfiguredVoiceForRequest,
} from '@antigravity-space/shared';
import {
  MAX_TTS_AUDIO_BYTES,
  callIrodoriSpeech,
  checkIrodoriHealth,
  listIrodoriVoices,
  readBoundedBytes,
} from './irodori.js';
import type { IrodoriLauncher } from './irodoriLauncher.js';
import type { TtsConfigStore } from './ttsConfigStore.js';

const ConfigPatchSchema = z.object({
  provider: TtsProviderSchema.optional(),
  backend: TtsBackendSchema.optional(),
  endpointUrl: z.string().trim().min(1).max(200).optional(),
  serverDir: z.string().max(400).optional(),
  modelFile: z.string().trim().min(1).max(200).optional(),
  device: z.string().trim().min(1).max(60).optional(),
  steps: z.number().int().min(1).max(100).optional(),
  cfgGuidanceMode: TtsCfgGuidanceModeSchema.optional(),
  cfgScaleText: z.number().min(0).max(10).optional(),
  cfgScaleSpeaker: z.number().min(0).max(10).optional(),
  cfgScaleInstructions: z.number().min(0).max(10).optional(),
  cfgScaleTag: z.number().min(0).max(10).optional(),
  truncationFactor: z.number().min(0.1).max(2.0).optional(),
  keepTail: z.boolean().optional(),
  autoStart: z.boolean().optional(),
  model: z.string().trim().min(1).max(120).optional(),
  voice: z.string().trim().max(120).optional(),
  streamSse: z.boolean().optional(),
  speed: z.number().min(0.25).max(4.0).optional(),
  muted: z.boolean().optional(),
  volume: z.number().min(0).max(1).optional(),
  apiKey: z.string().max(500).optional(),
  clearApiKey: z.boolean().optional(),
});

const SpeakBodySchema = z.object({
  input: z.string().trim().min(1).max(4000),
  voice: z.string().trim().max(120).optional(),
  styleCaption: z.string().trim().max(400).optional(),
  speed: z.number().min(0.25).max(4.0).optional(),
  streamSse: z.boolean().optional(),
});

function readJson(req: IncomingMessage, maxBytes = 65_536): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (c: Buffer) => {
      total += c.length;
      if (total > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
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

export interface TtsRoutesOptions {
  readonly store: TtsConfigStore;
  readonly launcher?: IrodoriLauncher;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

export function createTtsRoutesHandler(options: TtsRoutesOptions) {
  return async (
    req: IncomingMessage,
    res: ServerResponse,
    urlPath: string,
    cors: Record<string, string>,
  ): Promise<boolean> => {
    if (!urlPath.startsWith('/api/tts/')) return false;

    if (urlPath === '/api/tts/config' && req.method === 'GET') {
      writeJson(res, 200, options.store.getPublicConfig(), cors);
      return true;
    }

    if (urlPath === '/api/tts/config' && req.method === 'POST') {
      try {
        const raw = await readJson(req);
        const patch = ConfigPatchSchema.parse(raw);
        const updated = options.store.update(patch);
        writeJson(res, 200, updated, cors);
      } catch (err) {
        writeJson(res, 400, { error: err instanceof Error ? err.message : String(err) }, cors);
      }
      return true;
    }

    if (urlPath === '/api/tts/health' && req.method === 'GET') {
      const cfg = options.store.getPublicConfig();
      const health = await checkIrodoriHealth(cfg.endpointUrl, {
        apiKey: options.store.getApiKey(),
        fetchImpl: options.fetchImpl,
      });
      writeJson(res, 200, health, cors);
      return true;
    }

    if (urlPath === '/api/tts/process' && req.method === 'GET') {
      if (!options.launcher) {
        writeJson(res, 404, { error: 'Voice launcher is not attached.' }, cors);
        return true;
      }
      writeJson(res, 200, options.launcher.getStatus(), cors);
      return true;
    }

    if (urlPath === '/api/tts/process/start' && req.method === 'POST') {
      if (!options.launcher) {
        writeJson(res, 404, { error: 'Voice launcher is not attached.' }, cors);
        return true;
      }
      void options.launcher.start();
      writeJson(res, 202, options.launcher.getStatus(), cors);
      return true;
    }

    if (urlPath === '/api/tts/process/stop' && req.method === 'POST') {
      if (!options.launcher) {
        writeJson(res, 404, { error: 'Voice launcher is not attached.' }, cors);
        return true;
      }
      const status = await options.launcher.stop();
      writeJson(res, 200, status, cors);
      return true;
    }

    if (urlPath === '/api/tts/process/restart' && req.method === 'POST') {
      if (!options.launcher) {
        writeJson(res, 404, { error: 'Voice launcher is not attached.' }, cors);
        return true;
      }
      await options.launcher.stop();
      void options.launcher.start();
      writeJson(res, 202, options.launcher.getStatus(), cors);
      return true;
    }

    if (urlPath === '/api/tts/voices' && req.method === 'GET') {
      const cfg = options.store.getPublicConfig();
      try {
        const voices = await listIrodoriVoices(cfg.endpointUrl, {
          backend: cfg.backend,
          apiKey: options.store.getApiKey(),
          fetchImpl: options.fetchImpl,
        });
        writeJson(res, 200, { voices }, cors);
      } catch (err) {
        writeJson(
          res,
          502,
          { voices: [], error: err instanceof Error ? err.message : String(err) },
          cors,
        );
      }
      return true;
    }

    if (urlPath === '/api/tts/speak' && req.method === 'POST') {
      let body: z.infer<typeof SpeakBodySchema>;
      try {
        body = SpeakBodySchema.parse(await readJson(req));
      } catch (err) {
        writeJson(res, 400, { error: err instanceof Error ? err.message : String(err) }, cors);
        return true;
      }

      const cfg = options.store.getPublicConfig();
      if (!cfg.voice.trim()) {
        writeJson(
          res,
          409,
          { error: 'No voice sample is assigned to the active character.' },
          cors,
        );
        return true;
      }
      const abortController = new AbortController();
      res.on('close', () => {
        if (!res.writableEnded) abortController.abort();
      });

      try {
        const availableVoices = options.launcher?.getAvailableVoices() ?? [];
        const resolvedVoice = resolveConfiguredVoiceForRequest(
          cfg.voice,
          body.voice,
          availableVoices,
        );
        const servedModel = options.launcher?.getServedModelId();
        const effectiveModel =
          cfg.backend === 'speech_cpp' && servedModel ? servedModel : cfg.model;
        const passSteps =
          cfg.backend === 'speech_cpp' &&
          (options.launcher
            ? options.launcher.shouldPassCustomSteps()
            : effectiveModel === 'Irodori-TTS-v5-Small')
            ? cfg.steps
            : undefined;
        const supportedOptions = options.launcher?.getSupportedOptions?.();
        const upstream = await callIrodoriSpeech({
          config: { ...cfg, model: effectiveModel },
          request: {
            ...body,
            voice: resolvedVoice,
            ...(passSteps !== undefined ? { steps: passSteps } : {}),
            ...(supportedOptions && supportedOptions.size > 0 ? { supportedOptions } : {}),
          },
          apiKey: options.store.getApiKey(),
          fetchImpl: options.fetchImpl,
          timeoutMs: options.timeoutMs,
          signal: abortController.signal,
        });

        if (!upstream.ok) {
          const detail = await upstream.text().catch(() => '');
          writeJson(
            res,
            upstream.status === 503 ? 503 : 502,
            {
              error:
                upstream.status === 503
                  ? 'Irodori-TTS is still loading the model or busy (HTTP 503).'
                  : `Irodori-TTS error (HTTP ${upstream.status}): ${detail.slice(0, 200)}`,
            },
            cors,
          );
          return true;
        }

        const contentType = upstream.headers.get('content-type') ?? 'audio/wav';
        if (contentType.includes('text/event-stream') && upstream.body) {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
            ...cors,
          });
          const reader = upstream.body.getReader();
          let streamedBytes = 0;
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              streamedBytes += value.byteLength;
              if (streamedBytes > MAX_TTS_AUDIO_BYTES * 2) {
                await reader.cancel().catch(() => undefined);
                break;
              }
              res.write(value);
            }
          } finally {
            reader.releaseLock();
            if (!res.writableEnded) res.end();
          }
          return true;
        }

        const wav = await readBoundedBytes(upstream, MAX_TTS_AUDIO_BYTES);
        res.writeHead(200, {
          'Content-Type': 'audio/wav',
          'Content-Length': String(wav.byteLength),
          'Cache-Control': 'no-store',
          ...cors,
        });
        res.end(wav);
      } catch (err) {
        if (!res.headersSent) {
          const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
          writeJson(
            res,
            isTimeout ? 504 : 502,
            { error: err instanceof Error ? err.message : String(err) },
            cors,
          );
        } else if (!res.writableEnded) {
          res.end();
        }
      }
      return true;
    }

    return false;
  };
}

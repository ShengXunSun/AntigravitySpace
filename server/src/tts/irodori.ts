import { request as httpRequest } from 'node:http';
import { Readable } from 'node:stream';
import type {
  IrodoriTtsConfig,
  TtsBackend,
  TtsCfgGuidanceMode,
  TtsHealth,
} from '@antigravity-space/shared';

export const DEFAULT_IRODORI_ENDPOINT = 'http://127.0.0.1:8088';
export const MAX_TTS_AUDIO_BYTES = 15 * 1024 * 1024;
export const DEFAULT_TTS_TIMEOUT_MS = 45_000;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

export function isLoopbackHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    return LOOPBACK_HOSTS.has(host);
  } catch {
    return false;
  }
}

export function assertLoopbackHttpUrl(raw: string): URL {
  if (!isLoopbackHttpUrl(raw)) {
    throw new Error('Irodori-TTS endpoint must be a loopback http:// URL (127.0.0.1, localhost, or [::1]).');
  }
  const parsed = new URL(raw.trim());
  parsed.hash = '';
  return parsed;
}

function buildAuthHeaders(apiKey: string | undefined, extra: Record<string, string> = {}): Record<string, string> {
  return {
    ...extra,
    ...(apiKey && apiKey.trim().length > 0 ? { Authorization: `Bearer ${apiKey.trim()}` } : {}),
  };
}

export interface IrodoriSpeechRequest {
  readonly input: string;
  readonly voice?: string;
  readonly styleCaption?: string;
  readonly speed?: number;
  readonly steps?: number;
  readonly streamSse?: boolean;
  readonly supportedOptions?: ReadonlySet<string>;
}

export interface IrodoriSpeechConfig {
  readonly backend?: TtsBackend;
  readonly model: string;
  readonly voice: string;
  readonly speed: number;
  readonly streamSse: boolean;
  readonly cfgGuidanceMode?: TtsCfgGuidanceMode;
  readonly cfgScaleText?: number;
  readonly cfgScaleSpeaker?: number;
  readonly cfgScaleInstructions?: number;
  readonly cfgScaleTag?: number;
  readonly truncationFactor?: number;
  readonly keepTail?: boolean;
}

export function buildIrodoriSpeechPayload(
  config: IrodoriSpeechConfig,
  req: IrodoriSpeechRequest,
): Record<string, unknown> {
  const backend = config.backend ?? 'speech_cpp';
  const voice = (req.voice ?? config.voice).trim();
  const styleCaption = req.styleCaption?.trim() ?? '';

  if (backend === 'speech_cpp') {
    const allows = (name: string) =>
      !req.supportedOptions || req.supportedOptions.size === 0 || req.supportedOptions.has(name);
    const out: Record<string, unknown> = {
      model: config.model.trim() || 'Irodori-TTS-v5-Small',
      input: req.input,
      ...(voice ? { voice } : {}),
      ...(styleCaption && allows('instructions') ? { instructions: styleCaption } : {}),
      response_format: 'wav',
      speed: req.speed ?? config.speed,
    };
    if (typeof req.steps === 'number' && Number.isFinite(req.steps) && allows('steps')) {
      out.steps = Math.max(1, Math.min(100, Math.round(req.steps)));
    }
    if (config.cfgGuidanceMode && allows('cfg_guidance_mode')) {
      out.cfg_guidance_mode = config.cfgGuidanceMode;
    }
    if (
      typeof config.cfgScaleText === 'number' &&
      Number.isFinite(config.cfgScaleText) &&
      allows('cfg_scale_text')
    ) {
      out.cfg_scale_text = config.cfgScaleText;
    }
    if (
      typeof config.cfgScaleSpeaker === 'number' &&
      Number.isFinite(config.cfgScaleSpeaker) &&
      allows('cfg_scale_speaker')
    ) {
      out.cfg_scale_speaker = config.cfgScaleSpeaker;
    }
    if (
      typeof config.cfgScaleInstructions === 'number' &&
      Number.isFinite(config.cfgScaleInstructions) &&
      allows('cfg_scale_instructions')
    ) {
      out.cfg_scale_instructions = config.cfgScaleInstructions;
    }
    if (
      typeof config.cfgScaleTag === 'number' &&
      Number.isFinite(config.cfgScaleTag) &&
      allows('cfg_scale_tag')
    ) {
      out.cfg_scale_tag = config.cfgScaleTag;
    }
    if (
      typeof config.truncationFactor === 'number' &&
      Number.isFinite(config.truncationFactor) &&
      allows('truncation_factor')
    ) {
      out.truncation_factor = config.truncationFactor;
    }
    if (typeof config.keepTail === 'boolean' && allows('keep_tail')) {
      out.keep_tail = config.keepTail;
    }
    return out;
  }

  const stream = req.streamSse ?? config.streamSse;
  const irodori: Record<string, unknown> = {
    chunking_enabled: true,
    ...(stream ? { first_sentence_chunk_min_chars: 1 } : {}),
    ...(styleCaption ? { style_caption: styleCaption } : {}),
  };

  return {
    model: config.model.trim() || 'irodori-tts',
    input: req.input,
    ...(voice ? { voice } : {}),
    response_format: 'wav',
    speed: req.speed ?? config.speed,
    ...(stream ? { stream_format: 'sse' } : {}),
    irodori,
  };
}

export async function checkIrodoriHealth(
  endpointUrl: string,
  options: { readonly apiKey?: string; readonly fetchImpl?: typeof fetch; readonly timeoutMs?: number } = {},
): Promise<TtsHealth> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  let base: URL;
  try {
    base = assertLoopbackHttpUrl(endpointUrl);
  } catch (err) {
    return {
      ok: false,
      status: 0,
      endpointUrl,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
  const target = new URL('/health', base).href;
  try {
    const res = await fetchImpl(target, {
      method: 'GET',
      headers: buildAuthHeaders(options.apiKey),
      redirect: 'error',
      signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
    });
    const text = await res.text().catch(() => '');
    return {
      ok: res.ok,
      status: res.status,
      endpointUrl: base.origin,
      detail: res.ok ? 'Irodori-TTS server is ready.' : text.slice(0, 200) || `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      endpointUrl: base.origin,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface SpeechCppModelInfo {
  readonly id: string;
  readonly finetune: string;
  readonly defaultSteps: number | null;
  readonly voices: readonly string[];
  readonly supportedOptions: readonly string[];
  readonly device: string | null;
}

export async function fetchSpeechCppModelInfo(
  endpointUrl: string,
  options: { readonly apiKey?: string; readonly fetchImpl?: typeof fetch; readonly timeoutMs?: number } = {},
): Promise<SpeechCppModelInfo | null> {
  const base = assertLoopbackHttpUrl(endpointUrl);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const res = await fetchImpl(new URL('/v1/models', base).href, {
    method: 'GET',
    headers: buildAuthHeaders(options.apiKey),
    redirect: 'error',
    signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
  });
  if (!res.ok) return null;
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const list = Array.isArray(json?.data) ? json.data : [];
  const first = list[0] && typeof list[0] === 'object' ? (list[0] as Record<string, unknown>) : null;
  if (!first || typeof first.id !== 'string') return null;
  const speech = first.speech && typeof first.speech === 'object' ? (first.speech as Record<string, unknown>) : null;
  const voicesRaw = Array.isArray(speech?.voices) ? speech.voices : [];
  const voices: string[] = [];
  for (const v of voicesRaw) {
    if (v && typeof v === 'object') {
      const name = (v as Record<string, unknown>).name;
      if (typeof name === 'string' && name.trim() && name.trim() !== 'none') {
        voices.push(name.trim());
      }
    }
  }
  const optsRaw = Array.isArray(speech?.options) ? speech.options : [];
  let defaultSteps: number | null = null;
  const supportedOptions: string[] = [];
  for (const opt of optsRaw) {
    if (opt && typeof opt === 'object') {
      const rec = opt as Record<string, unknown>;
      if (typeof rec.name === 'string' && rec.name.trim()) {
        supportedOptions.push(rec.name.trim());
      }
      if (rec.name === 'steps' && typeof rec.default === 'number' && Number.isFinite(rec.default)) {
        defaultSteps = rec.default;
      }
    }
  }
  return {
    id: first.id,
    finetune: typeof speech?.finetune === 'string' ? speech.finetune : '',
    defaultSteps,
    voices: [...new Set(voices)].sort(),
    supportedOptions: [...new Set(supportedOptions)],
    device: typeof speech?.device === 'string' ? speech.device : null,
  };
}

export async function listIrodoriVoices(
  endpointUrl: string,
  options: {
    readonly backend?: TtsBackend;
    readonly apiKey?: string;
    readonly fetchImpl?: typeof fetch;
    readonly timeoutMs?: number;
  } = {},
): Promise<string[]> {
  if (options.backend === 'speech_cpp') {
    const info = await fetchSpeechCppModelInfo(endpointUrl, options);
    if (info) return [...info.voices];
    throw new Error('Failed to load voices from speech.cpp /v1/models');
  }
  const base = assertLoopbackHttpUrl(endpointUrl);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const target = new URL('/v1/audio/voices', base).href;
  const res = await fetchImpl(target, {
    method: 'GET',
    headers: buildAuthHeaders(options.apiKey),
    redirect: 'error',
    signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
  });
  if (!res.ok) {
    throw new Error(`Failed to list voices (HTTP ${res.status})`);
  }
  const json = (await res.json()) as unknown;
  const out = new Set<string>();
  const collect = (items: unknown) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (typeof item === 'string' && item.trim()) out.add(item.trim());
      else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const id = rec.id ?? rec.voice_id ?? rec.name;
        if (typeof id === 'string' && id.trim()) out.add(id.trim());
      }
    }
  };
  if (Array.isArray(json)) collect(json);
  else if (json && typeof json === 'object') {
    const rec = json as Record<string, unknown>;
    collect(rec.voices ?? rec.data);
  }
  return [...out].sort();
}

export async function readBoundedBytes(response: Response, maxBytes: number): Promise<Buffer> {
  const contentLen = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLen) && contentLen > maxBytes) {
    throw new Error(`TTS audio exceeds ${maxBytes} byte limit`);
  }
  const reader = response.body?.getReader();
  if (!reader) {
    const ab = await response.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw new Error(`TTS audio exceeds ${maxBytes} byte limit`);
    }
    return Buffer.from(ab);
  }
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`TTS audio exceeds ${maxBytes} byte limit`);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

function postLoopbackHttp(
  url: URL,
  headers: Record<string, string>,
  bodyStr: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Response> {
  const bodyBuf = Buffer.from(bodyStr, 'utf8');
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        protocol: 'http:',
        hostname: url.hostname.replace(/^\[|\]$/g, ''),
        port: url.port ? Number(url.port) : 80,
        path: `${url.pathname}${url.search}`,
        method: 'POST',
        headers: {
          ...headers,
          'Content-Length': String(bodyBuf.byteLength),
        },
        signal,
      },
      (res) => {
        const status = res.statusCode ?? 502;
        if (status >= 300 && status < 400) {
          res.resume();
          reject(new Error(`Unexpected redirect from Irodori-TTS (HTTP ${status})`));
          return;
        }
        const respHeaders = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (typeof v === 'string') respHeaders.set(k, v);
          else if (Array.isArray(v)) respHeaders.set(k, v.join(', '));
        }
        const webStream = Readable.toWeb(res) as unknown as ReadableStream<Uint8Array>;
        resolve(new Response(webStream, { status, headers: respHeaders }));
      },
    );
    req.setNoDelay(true);
    req.setTimeout(timeoutMs, () => {
      const err = new Error('Irodori-TTS request timed out');
      err.name = 'TimeoutError';
      req.destroy(err);
    });
    req.on('error', reject);
    req.end(bodyBuf);
  });
}

export async function callIrodoriSpeech(params: {
  readonly config: IrodoriSpeechConfig & Pick<IrodoriTtsConfig, 'endpointUrl'>;
  readonly request: IrodoriSpeechRequest;
  readonly apiKey?: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}): Promise<Response> {
  const base = assertLoopbackHttpUrl(params.config.endpointUrl);
  const payload = buildIrodoriSpeechPayload(params.config, params.request);
  const targetUrl = new URL('/v1/audio/speech', base);
  const stream = Boolean(payload.stream_format === 'sse');
  const timeoutMs = params.timeoutMs ?? DEFAULT_TTS_TIMEOUT_MS;
  const headers = buildAuthHeaders(params.apiKey, {
    'Content-Type': 'application/json',
    ...(stream ? { Accept: 'text/event-stream' } : { Accept: 'audio/wav' }),
  });
  const bodyStr = JSON.stringify(payload);

  if (!params.fetchImpl) {
    return postLoopbackHttp(targetUrl, headers, bodyStr, timeoutMs, params.signal);
  }

  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const combinedSignal = params.signal
    ? AbortSignal.any([params.signal, timeoutSignal])
    : timeoutSignal;

  return params.fetchImpl(targetUrl.href, {
    method: 'POST',
    headers,
    body: bodyStr,
    redirect: 'error',
    signal: combinedSignal,
  });
}

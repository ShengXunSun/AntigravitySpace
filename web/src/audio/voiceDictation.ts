import type { UiLanguage } from '@antigravity-space/shared';

export const TARGET_SAMPLE_RATE = 16_000;
export const MAX_RECORD_SECONDS = 120;
export const MIN_SPEECH_PEAK = 0.002;

export interface EncodedRecording {
  readonly wavBytes: Uint8Array;
  readonly peak: number;
  readonly durationSec: number;
}

export interface DictationResponse {
  readonly ok: boolean;
  readonly text?: string;
  readonly empty?: boolean;
  readonly durationMs?: number;
  readonly error?: string;
}

export function computePeakAmplitude(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const abs = Math.abs(samples[i] ?? 0);
    if (abs > peak) peak = abs;
  }
  return peak;
}

export function resampleMonoLinear(
  input: Float32Array,
  fromRate: number,
  toRate: number = TARGET_SAMPLE_RATE,
): Float32Array {
  if (input.length === 0) return new Float32Array(0);
  if (fromRate === toRate || fromRate <= 0) return input;
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    output[i] = s0 + (s1 - s0) * frac;
  }
  return output;
}

export function encodeMonoWav16k(
  monoSamples: Float32Array,
  sampleRate: number,
): Uint8Array {
  const resampled = resampleMonoLinear(monoSamples, sampleRate, TARGET_SAMPLE_RATE);
  const dataBytes = resampled.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, TARGET_SAMPLE_RATE, true);
  view.setUint32(28, TARGET_SAMPLE_RATE * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < resampled.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, resampled[i] ?? 0));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function readBlobArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read recorded audio blob.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read recorded audio blob.'));
    reader.readAsArrayBuffer(blob);
  });
}

export async function blobToWav16k(blob: Blob): Promise<EncodedRecording> {
  const rawBuffer = await readBlobArrayBuffer(blob);
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('AudioContext is not supported in this environment.');
  }
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(rawBuffer.slice(0));
    const channelCount = Math.max(1, decoded.numberOfChannels);
    const length = decoded.length;
    const mono = new Float32Array(length);
    for (let ch = 0; ch < channelCount; ch += 1) {
      const chData = decoded.getChannelData(ch);
      for (let i = 0; i < length; i += 1) {
        mono[i] = (mono[i] ?? 0) + (chData[i] ?? 0) / channelCount;
      }
    }
    const peak = computePeakAmplitude(mono);
    const wavBytes = encodeMonoWav16k(mono, decoded.sampleRate);
    return {
      wavBytes,
      peak,
      durationSec: decoded.duration,
    };
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

export function mergeDictatedText(existingDraft: string, dictatedText: string): string {
  const incoming = dictatedText.trim();
  if (!incoming) return existingDraft;
  const trimmedRight = existingDraft.trimEnd();
  if (!trimmedRight) return incoming;
  const needsSpace =
    !/[\s\u3000\u3001\u3002\uff0c\uff01\uff1f\uff1a\uff1b]$/.test(trimmedRight) &&
    !/^[\s.,!?;:\u3001\u3002\uff0c\uff01\uff1f]/.test(incoming);
  return needsSpace ? `${trimmedRight} ${incoming}` : `${trimmedRight}${incoming}`;
}

export async function requestVoiceDictation(params: {
  readonly wavBytes: Uint8Array;
  readonly channel: 'gemini' | 'companion';
  readonly existingDraft?: string;
  readonly recentContext?: string;
  readonly uiLanguage?: UiLanguage;
  readonly signal?: AbortSignal;
}): Promise<DictationResponse> {
  const res = await fetch('/api/voice/dictate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      audioBase64: bytesToBase64(params.wavBytes),
      mimeType: 'audio/wav',
      channel: params.channel,
      ...(params.existingDraft ? { existingDraft: params.existingDraft } : {}),
      ...(params.recentContext ? { recentContext: params.recentContext } : {}),
      ...(params.uiLanguage ? { uiLanguage: params.uiLanguage } : {}),
    }),
  });
  const data = (await res.json().catch(() => null)) as DictationResponse | null;
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Voice dictation failed (${res.status})`);
  }
  return data;
}

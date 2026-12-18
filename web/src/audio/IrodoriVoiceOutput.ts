import type { MouthVowel } from '@antigravity-space/shared';
import type { VoiceOutput, VoiceSettings, VoiceUtterance } from './VoiceOutput.js';

function decodeBase64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export interface IrodoriVoiceOutputOptions {
  readonly initialSettings: VoiceSettings;
  readonly onError?: (message: string) => void;
}

export class IrodoriVoiceOutput implements VoiceOutput {
  private ctx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserBuf = new Float32Array(256);

  private settings: VoiceSettings;
  private readonly onError?: (message: string) => void;
  private readonly queue: VoiceUtterance[] = [];
  private activeAbort: AbortController | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private rafId: number | null = null;
  private busy = false;
  private generation = 0;

  private readonly startListeners = new Set<() => void>();
  private readonly mouthListeners = new Set<(amount: number, vowel?: MouthVowel) => void>();
  private readonly idleListeners = new Set<() => void>();

  public constructor(options: IrodoriVoiceOutputOptions) {
    this.settings = options.initialSettings;
    this.onError = options.onError;
  }

  public updateSettings(settings: VoiceSettings): void {
    this.settings = settings;
    if (this.gainNode) {
      this.gainNode.gain.value = settings.muted ? 0 : settings.volume;
    }
  }

  public enqueue(utterance: string | VoiceUtterance): void {
    const normalized: VoiceUtterance =
      typeof utterance === 'string' ? { text: utterance.trim() } : { ...utterance, text: utterance.text.trim() };
    if (!normalized.text) return;
    this.queue.push(normalized);
    if (!this.busy) {
      void this.pump();
    }
  }

  public interrupt(): void {
    this.generation += 1;
    this.queue.length = 0;
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    this.stopActiveSource();
    this.stopMouthLoop();
    this.emitMouth(0, 'aa');
    if (this.busy) {
      this.busy = false;
      this.emitIdle();
    }
  }

  public isBusy(): boolean {
    return this.busy || this.queue.length > 0;
  }

  public onStart(cb: () => void): () => void {
    this.startListeners.add(cb);
    return () => this.startListeners.delete(cb);
  }

  public onMouthFrame(cb: (amount: number, vowel?: MouthVowel) => void): () => void {
    this.mouthListeners.add(cb);
    return () => this.mouthListeners.delete(cb);
  }

  public onIdle(cb: () => void): () => void {
    this.idleListeners.add(cb);
    return () => this.idleListeners.delete(cb);
  }

  public dispose(): void {
    this.interrupt();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.gainNode = null;
      this.analyser = null;
    }
  }

  private ensureAudioContext(): AudioContext {
    if (!this.ctx) {
      const ctx = new AudioContext();
      const gain = ctx.createGain();
      gain.gain.value = this.settings.muted ? 0 : this.settings.volume;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.65;
      gain.connect(analyser);
      analyser.connect(ctx.destination);
      this.ctx = ctx;
      this.gainNode = gain;
      this.analyser = analyser;
      this.analyserBuf = new Float32Array(analyser.fftSize);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private async pump(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const gen = this.generation;
    this.emitStart();

    try {
      while (this.queue.length > 0 && gen === this.generation) {
        const next = this.queue.shift();
        if (!next) break;
        await this.speakOne(next, gen);
      }
    } finally {
      if (gen === this.generation) {
        this.stopMouthLoop();
        this.emitMouth(0, 'aa');
        this.busy = false;
        this.emitIdle();
      }
    }
  }

  private async speakOne(utterance: VoiceUtterance, gen: number): Promise<void> {
    const controller = new AbortController();
    this.activeAbort = controller;

    let response: Response;
    try {
      response = await fetch('/api/tts/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: utterance.text,
          ...(utterance.styleCaption ? { styleCaption: utterance.styleCaption } : {}),
          ...(utterance.voice ? { voice: utterance.voice } : {}),
        }),
        signal: controller.signal,
      });
    } catch (err) {
      if (gen === this.generation && !(err instanceof Error && err.name === 'AbortError')) {
        this.onError?.(err instanceof Error ? err.message : String(err));
      }
      return;
    }

    if (gen !== this.generation) return;
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      this.onError?.(data.error ?? `TTS request failed (HTTP ${response.status})`);
      return;
    }

    const contentType = response.headers.get('content-type') ?? 'audio/wav';
    if (contentType.includes('text/event-stream') && response.body) {
      await this.playSseStream(response.body, gen);
      return;
    }

    const buf = await response.arrayBuffer();
    if (gen !== this.generation) return;
    await this.playWavBuffer(buf, gen);
  }

  private async playSseStream(body: ReadableStream<Uint8Array>, gen: number): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const pendingChunks: ArrayBuffer[] = [];
    let playingPromise: Promise<void> = Promise.resolve();

    const enqueueChunk = (ab: ArrayBuffer) => {
      pendingChunks.push(ab);
      playingPromise = playingPromise.then(async () => {
        while (pendingChunks.length > 0 && gen === this.generation) {
          const item = pendingChunks.shift();
          if (item) await this.playWavBuffer(item, gen);
        }
      });
    };

    try {
      while (gen === this.generation) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let splitIdx = buffer.indexOf('\n\n');
        while (splitIdx !== -1) {
          const frame = buffer.slice(0, splitIdx);
          buffer = buffer.slice(splitIdx + 2);
          splitIdx = buffer.indexOf('\n\n');

          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of frame.split(/\r?\n/)) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
          }
          if (eventName === 'audio_chunk' && dataLines.length > 0) {
            try {
              const payload = JSON.parse(dataLines.join('\n')) as { audio_base64?: string };
              if (payload.audio_base64) {
                enqueueChunk(decodeBase64ToArrayBuffer(payload.audio_base64));
              }
            } catch {
              // Ignore malformed SSE chunk.
            }
          }
        }
      }
      await playingPromise;
    } finally {
      reader.releaseLock();
    }
  }

  private async playWavBuffer(arrayBuffer: ArrayBuffer, gen: number): Promise<void> {
    if (gen !== this.generation || arrayBuffer.byteLength === 0) return;
    const ctx = this.ensureAudioContext();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => undefined);
    }
    if (gen !== this.generation || !this.gainNode) return;

    this.stopActiveSource();
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.gainNode);
    this.activeSource = source;
    this.startMouthLoop();

    await new Promise<void>((resolve) => {
      source.onended = () => {
        if (this.activeSource === source) {
          this.activeSource = null;
        }
        resolve();
      };
      source.start();
    });
  }

  private stopActiveSource(): void {
    if (!this.activeSource) return;
    try {
      this.activeSource.onended = null;
      this.activeSource.stop();
      this.activeSource.disconnect();
    } catch {
      // Ignore already-stopped source.
    }
    this.activeSource = null;
  }

  private startMouthLoop(): void {
    if (this.rafId !== null) return;
    const step = () => {
      if (!this.analyser || !this.activeSource) {
        this.rafId = null;
        this.emitMouth(0, 'aa');
        return;
      }
      this.analyser.getFloatTimeDomainData(this.analyserBuf);
      let sum = 0;
      for (let i = 0; i < this.analyserBuf.length; i++) {
        const s = this.analyserBuf[i] ?? 0;
        sum += s * s;
      }
      const rms = Math.sqrt(sum / this.analyserBuf.length);
      const amount = Math.min(1, rms * 5.2);
      const vowel: MouthVowel = amount > 0.65 ? 'aa' : amount > 0.35 ? 'oh' : 'ih';
      this.emitMouth(amount, vowel);
      this.rafId = window.requestAnimationFrame(step);
    };
    this.rafId = window.requestAnimationFrame(step);
  }

  private stopMouthLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private emitStart(): void {
    for (const cb of this.startListeners) cb();
  }

  private emitMouth(amount: number, vowel?: MouthVowel): void {
    for (const cb of this.mouthListeners) cb(amount, vowel);
  }

  private emitIdle(): void {
    for (const cb of this.idleListeners) cb();
  }
}

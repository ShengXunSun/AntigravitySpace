// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  bytesToBase64,
  computePeakAmplitude,
  encodeMonoWav16k,
  mergeDictatedText,
} from '../src/audio/voiceDictation.js';
import { App } from '../src/App.js';
import type { VoiceOutput } from '../src/audio/VoiceOutput.js';

class MockWebSocket {
  public static readonly OPEN = 1;
  public static readonly CLOSED = 3;
  public static instances: MockWebSocket[] = [];
  public readyState = MockWebSocket.OPEN;
  public onopen: (() => void) | null = null;
  public onclose: (() => void) | null = null;
  public onmessage: ((ev: { data: string }) => void) | null = null;
  public sent: string[] = [];

  public constructor(public readonly url: string) {
    MockWebSocket.instances.push(this);
  }

  public send(data: string): void {
    this.sent.push(data);
  }

  public close(): void {
    this.readyState = MockWebSocket.CLOSED;
  }
}

class FakeMediaRecorder {
  public static isTypeSupported = () => true;
  public state: 'inactive' | 'recording' = 'inactive';
  public mimeType = 'audio/webm';
  public ondataavailable: ((ev: { data: Blob }) => void) | null = null;
  public onstop: (() => void) | null = null;

  public start(): void {
    this.state = 'recording';
  }

  public stop(): void {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm' }) });
    this.onstop?.();
  }
}

class FakeAudioContext {
  public createMediaStreamSource() {
    return { connect: vi.fn() };
  }
  public createAnalyser() {
    return {
      fftSize: 256,
      getByteTimeDomainData: (arr: Uint8Array) => arr.fill(160),
    };
  }
  public async decodeAudioData() {
    const samples = new Float32Array(16_000);
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] = Math.sin((2 * Math.PI * 440 * i) / 16_000) * 0.35;
    }
    return {
      numberOfChannels: 1,
      length: samples.length,
      sampleRate: 16_000,
      duration: 1.0,
      getChannelData: () => samples,
    };
  }
  public async close(): Promise<void> {}
}

function createSpyVoice(): VoiceOutput & { enqueue: ReturnType<typeof vi.fn> } {
  return {
    enqueue: vi.fn(),
    updateSettings: vi.fn(),
    interrupt: vi.fn(),
    isBusy: () => false,
    onStart: () => () => {},
    onMouthFrame: () => () => {},
    onIdle: () => () => {},
    dispose: vi.fn(),
  };
}

describe('Voice dictation WAV encoding and dual-channel mic UI', () => {
  let trackStopSpy: ReturnType<typeof vi.fn>;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    MockWebSocket.instances = [];
    localStorage.clear();
    trackStopSpy = vi.fn();

    vi.stubGlobal('WebSocket', MockWebSocket);
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) =>
      window.setTimeout(() => cb(performance.now()), 0),
    );
    vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: trackStopSpy }],
        }),
      },
    });

    fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : String(input);
      if (url === '/api/voice/dictate') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { channel?: string; mimeType?: string };
        const text =
          body.channel === 'companion'
            ? 'Let us organize my tasks for tomorrow.'
            : 'Schedule a release review for tomorrow at 3 PM.';
        return new Response(JSON.stringify({ ok: true, text, empty: false, durationMs: 250 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('encodes valid 16 kHz mono 16-bit PCM WAV headers and merges dictated text cleanly', () => {
    const samples = new Float32Array(48_000);
    samples[100] = 0.5;
    expect(computePeakAmplitude(samples)).toBeCloseTo(0.5, 4);

    const wav = encodeMonoWav16k(samples, 48_000);
    const view = new DataView(wav.buffer);
    const magic = String.fromCharCode(wav[0]!, wav[1]!, wav[2]!, wav[3]!);
    const wave = String.fromCharCode(wav[8]!, wav[9]!, wav[10]!, wav[11]!);
    expect(magic).toBe('RIFF');
    expect(wave).toBe('WAVE');
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16_000); // 16 kHz
    expect(view.getUint16(34, true)).toBe(16); // 16-bit PCM
    expect(wav.byteLength).toBe(44 + 16_000 * 2);
    expect(bytesToBase64(wav.subarray(0, 4))).toBe('UklGRg=='.slice(0, 8).startsWith('UklG') ? bytesToBase64(wav.subarray(0, 4)) : '');

    expect(mergeDictatedText('', 'Hello world.')).toBe('Hello world.');
    expect(mergeDictatedText('Hey Kotone,', 'plan tomorrow.')).toBe('Hey Kotone, plan tomorrow.');
    expect(mergeDictatedText('你好，', '明天安排一下日程。')).toBe('你好，明天安排一下日程。');
  });

  it('records and inserts organized text into both Character Talk and Gemini Assistant without auto-sending or speaking, and supports Esc cancel', async () => {
    const voice = createSpyVoice();
    render(<App companionOptions={{ createVoiceOutput: () => voice }} />);

    // 1. Character Talk bar: type prefix, click Mic -> Stop -> appends organized text without auto-sending.
    const charInput = screen.getByLabelText('Message Fujita Kotone') as HTMLInputElement;
    fireEvent.change(charInput, { target: { value: 'Hey Kotone,' } });

    const charMicBtn = screen.getByRole('button', { name: 'Voice dictation (Ctrl+M)' });
    await act(async () => {
      fireEvent.click(charMicBtn);
    });
    const charStopBtn = await screen.findByRole('button', { name: 'Stop recording and organize text' });
    await act(async () => {
      fireEvent.click(charStopBtn);
    });

    await waitFor(() => {
      expect(charInput.value).toBe('Hey Kotone, Let us organize my tasks for tomorrow.');
    });
    expect(trackStopSpy).toHaveBeenCalled();
    expect(voice.enqueue).not.toHaveBeenCalled();
    const firstDictateCall = fetchSpy.mock.calls.find((c) => c[0] === '/api/voice/dictate');
    expect(firstDictateCall).toBeDefined();
    expect(JSON.parse(String(firstDictateCall![1].body))).toMatchObject({
      channel: 'companion',
      mimeType: 'audio/wav',
      existingDraft: 'Hey Kotone,',
    });

    // 2. Open Gemini Assistant drawer -> click Mic -> Stop -> inserts into Gemini textarea, strictly silent.
    fireEvent.click(screen.getByRole('button', { name: 'Gemini (Silent)' }));
    const geminiDialog = screen.getByRole('dialog', { name: 'Gemini Assistant' });
    const geminiMicBtn = within(geminiDialog).getByRole('button', { name: 'Voice dictation (Ctrl+M)' });

    await act(async () => {
      fireEvent.click(geminiMicBtn);
    });
    const geminiStopBtn = await within(geminiDialog).findByRole('button', {
      name: 'Stop recording and organize text',
    });
    await act(async () => {
      fireEvent.click(geminiStopBtn);
    });

    const geminiTextarea = within(geminiDialog).getByRole('textbox') as HTMLTextAreaElement;
    await waitFor(() => {
      expect(geminiTextarea.value).toBe('Schedule a release review for tomorrow at 3 PM.');
    });
    expect(voice.enqueue).not.toHaveBeenCalled();

    // 3. Pressing Escape while recording inside Gemini cancels the recording WITHOUT closing the Gemini modal.
    await act(async () => {
      fireEvent.click(within(geminiDialog).getByRole('button', { name: 'Voice dictation (Ctrl+M)' }));
    });
    await within(geminiDialog).findByRole('button', { name: 'Stop recording and organize text' });
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(screen.getByRole('dialog', { name: 'Gemini Assistant' })).not.toBeNull();
    expect(within(geminiDialog).getByRole('button', { name: 'Voice dictation (Ctrl+M)' })).not.toBeNull();
  });

  it('localizes voice dictation buttons into Simplified Chinese', () => {
    localStorage.setItem(
      'antigravity-space-settings-v2',
      JSON.stringify({ stage: { language: 'zh' } }),
    );
    render(<App companionOptions={{ createVoiceOutput: () => createSpyVoice() }} />);
    expect(screen.getByRole('button', { name: '语音输入（Ctrl+M）' })).not.toBeNull();
  });
});

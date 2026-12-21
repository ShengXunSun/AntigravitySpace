// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../src/App.js';
import type { VoiceOutput } from '../src/audio/VoiceOutput.js';
import type { AvatarAdapter } from '../src/avatar/AvatarAdapter.js';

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

  public emit(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

describe('Dual-channel UI isolation', () => {
  let enqueueSpy: ReturnType<typeof vi.fn>;
  let interruptSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    MockWebSocket.instances = [];
    localStorage.clear();
    enqueueSpy = vi.fn();
    interruptSpy = vi.fn();
    vi.stubGlobal('WebSocket', MockWebSocket);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
    );
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function createSpyVoice(): VoiceOutput {
    return {
      enqueue: enqueueSpy,
      updateSettings: vi.fn(),
      interrupt: interruptSpy,
      isBusy: () => false,
      onStart: () => () => {},
      onMouthFrame: () => () => {},
      onIdle: () => () => {},
      dispose: vi.fn(),
    };
  }

  it('keeps Gemini silent, speaks only companion utterances, hides memory_summary, and renders zero mic controls', () => {
    const playCueSpy = vi.fn();
    const createSpyAdapter = (): AvatarAdapter => ({
      mount: vi.fn(),
      setImageSource: vi.fn(),
      setTransform: vi.fn(),
      setMood: vi.fn(),
      setMouth: vi.fn(),
      setPointerTarget: vi.fn(),
      setClickHandler: vi.fn(),
      setClickZoneHandler: vi.fn(),
      setStatusHandler: vi.fn(),
      setCatalogHandler: vi.fn(),
      playCue: playCueSpy,
      setLighting: vi.fn(),
      setCharacter: vi.fn(),
      setTalking: vi.fn(),
      dispose: vi.fn(),
    });
    const { container } = render(
      <App
        companionOptions={{ createVoiceOutput: () => createSpyVoice() }}
        create3dAdapter={createSpyAdapter}
      />,
    );
    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.onopen?.();
    });

    // Zero microphone / speech recognition controls anywhere in the rendered DOM.
    expect(container.querySelectorAll('button[aria-label*="mic" i]').length).toBe(0);
    expect(container.querySelectorAll('button[aria-label*="voice input" i]').length).toBe(0);
    expect(container.querySelectorAll('input[type="audio"]').length).toBe(0);

    // Send a Gemini turn and emit Gemini text_delta + turn_complete.
    fireEvent.click(screen.getByRole('button', { name: 'Gemini (Silent)' }));
    const gemInput = screen.getByPlaceholderText(/Message Gemini/i);
    fireEvent.change(gemInput, { target: { value: 'Summarize my schedule' } });
    fireEvent.keyDown(gemInput, { key: 'Enter' });

    act(() => {
      ws.emit({
        channel: 'gemini',
        kind: 'text_delta',
        turnId: 'g-1',
        text: 'You have two tasks today.',
      });
      ws.emit({
        channel: 'gemini',
        kind: 'turn_complete',
        turnId: 'g-1',
        stopReason: 'end_turn',
      });
    });

    expect(enqueueSpy).toHaveBeenCalledTimes(0);
    expect(interruptSpy).toHaveBeenCalledTimes(0);
    expect(playCueSpy).toHaveBeenCalledTimes(0);
    expect(screen.getByText('You have two tasks today.')).not.toBeNull();
    expect(screen.queryByTestId('speech-bubble')).toBeNull();

    // Emit a companion utterance plus a motion cue and a delta containing a <memory_summary> tag.
    act(() => {
      ws.emit({
        channel: 'companion',
        kind: 'companion_motion_cue',
        turnId: 'c-1',
        cue: 'piece',
        source: 'model',
      });
      ws.emit({
        channel: 'companion',
        kind: 'companion_display_delta',
        turnId: 'c-1',
        text: 'Good morning! <memory_summary>secret internal note</memory_summary>',
      });
      ws.emit({
        channel: 'companion',
        kind: 'companion_speakable_utterance',
        turnId: 'c-1',
        text: '[cheerful]おはよう！',
        styleCaption: 'cheerful, warm',
        mood: 'happy',
      });
      ws.emit({
        channel: 'companion',
        kind: 'companion_turn_complete',
        turnId: 'c-1',
        stopReason: 'end_turn',
        spokenText: '[cheerful]おはよう！',
        displayText: 'Good morning!',
      });
    });

    expect(enqueueSpy).toHaveBeenCalledTimes(1);
    expect(playCueSpy).toHaveBeenCalledTimes(1);
    expect(playCueSpy).toHaveBeenCalledWith('piece', { returnToIdle: true });
    expect(enqueueSpy).toHaveBeenCalledWith({
      text: '[cheerful]おはよう！',
      styleCaption: 'cheerful, warm',
      mood: 'happy',
    });

    const bubble = screen.getByTestId('speech-bubble');
    expect(bubble.textContent).toContain('おはよう！');
    expect(bubble.textContent).toContain('Good morning!');
    expect(bubble.textContent).not.toContain('memory_summary');
    expect(bubble.textContent).not.toContain('secret internal note');
    expect(bubble.textContent).not.toContain('[cheerful]');
  });

  it('contains zero legacy SpeechRecognition calls and confines getUserMedia to useVoiceDictation', () => {
    const root = resolve(import.meta.dirname, '../src');
    const speechApiMatches: string[] = [];
    const micMatches: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx|js|jsx)$/.test(entry)) {
          const text = readFileSync(full, 'utf8');
          if (/SpeechRecognition/i.test(text)) {
            speechApiMatches.push(full);
          }
          if (/getUserMedia/i.test(text)) {
            micMatches.push(entry);
          }
        }
      }
    };
    walk(root);
    expect(speechApiMatches).toEqual([]);
    expect(micMatches).toEqual(['useVoiceDictation.ts']);
  });

  it('renders separate turbo local permission toggles and companion permission card independently', () => {
    render(<App companionOptions={{ createVoiceOutput: () => createSpyVoice() }} />);
    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.onopen?.();
    });

    // Open Tweaks -> Agent tab.
    fireEvent.click(screen.getByRole('button', { name: 'Tweaks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Agent' }));

    const geminiToggle = screen.getByLabelText(/Gemini turbo local permissions/i) as HTMLInputElement;
    const charToggle = screen.getByLabelText(
      /Character chat turbo local permissions/i,
    ) as HTMLInputElement;
    expect(geminiToggle.checked).toBe(false);
    expect(charToggle.checked).toBe(false);

    fireEvent.click(charToggle);
    expect(charToggle.checked).toBe(true);
    expect(geminiToggle.checked).toBe(false);
    expect(ws.sent.map((s) => JSON.parse(s))).toContainEqual({
      kind: 'set_channel_permissions',
      patch: { companionTurbo: true },
    });

    fireEvent.click(geminiToggle);
    expect(geminiToggle.checked).toBe(true);
    expect(ws.sent.map((s) => JSON.parse(s))).toContainEqual({
      kind: 'set_channel_permissions',
      patch: { geminiTurbo: true },
    });

    // Close Tweaks, emit companion permission request, verify label and Allow click.
    fireEvent.click(screen.getByTitle('Close (Esc)'));
    act(() => {
      ws.emit({
        channel: 'companion',
        kind: 'companion_permission_request',
        request: {
          requestId: 'req-c1',
          channel: 'companion',
          title: 'Create Calendar Event',
          description: 'gcal_create_event',
          options: [
            { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'reject_once', name: 'Deny', kind: 'reject_once' },
          ],
        },
      });
    });

    const card = screen.getByRole('alertdialog', { name: 'Create Calendar Event' });
    expect(card.textContent).toContain('Fujita Kotone');
    expect(card.textContent).toContain('Approval Needed');
    fireEvent.click(screen.getByRole('button', { name: 'Allow once' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(ws.sent.map((s) => JSON.parse(s))).toContainEqual({
      kind: 'permission_response',
      requestId: 'req-c1',
      optionId: 'allow_once',
    });
  });

  it('links avatar, character card, and TTS voice bidirectionally and mutes unvoiced characters without calling speak', async () => {
    const configPatches: Array<Record<string, unknown>> = [];
    const speakCalls: string[] = [];
    let currentVoice = 'kotone';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/tts/config' && init?.method === 'POST') {
          const patch = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
          configPatches.push(patch);
          if (typeof patch.voice === 'string') currentVoice = patch.voice;
          return new Response(
            JSON.stringify({
              provider: 'irodori_http',
              backend: 'speech_cpp',
              endpointUrl: 'http://127.0.0.1:8088',
              serverDir: '',
              modelFile: 'Irodori-TTS-1.3B-v5-F16.gguf',
              device: 'auto',
              steps: 40,
              autoStart: true,
              model: 'Irodori-TTS-v5-Small',
              voice: currentVoice,
              responseFormat: 'wav',
              streamSse: false,
              speed: 1,
              muted: false,
              volume: 0.9,
              hasApiKey: false,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url === '/api/tts/speak') {
          speakCalls.push(String(init?.body ?? ''));
          return new Response(null, { status: 409 });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    const setCharacterSpy = vi.fn();
    const createSpyAdapter = (): AvatarAdapter => ({
      mount: vi.fn(),
      setImageSource: vi.fn(),
      setTransform: vi.fn(),
      setMood: vi.fn(),
      setMouth: vi.fn(),
      setPointerTarget: vi.fn(),
      setClickHandler: vi.fn(),
      setClickZoneHandler: vi.fn(),
      setStatusHandler: vi.fn(),
      setCatalogHandler: vi.fn(),
      playCue: vi.fn(),
      setLighting: vi.fn(),
      setCharacter: setCharacterSpy,
      setTalking: vi.fn(),
      dispose: vi.fn(),
    });

    const mkCard = (id: string, name: string, idolId: string, voiceId: string | null) => ({
      id,
      name,
      idolId,
      voiceId,
      description: '',
      personality: '',
      scenario: '',
      firstMessage: 'おはよう！',
      messageExample: '',
      systemPrompt: '',
      postHistoryInstructions: '',
      authorsNote: '',
      authorsNoteEnabled: false,
      updatedAt: new Date(0).toISOString(),
    });
    const cards = [
      mkCard('kotone-default', 'Fujita Kotone', 'fktn', 'kotone'),
      mkCard('idol-hski', 'Hanami Saki', 'hski', 'saki'),
      mkCard('idol-nasr', 'Neo Asari', 'nasr', null),
    ];
    const emitState = (ws: MockWebSocket, active: (typeof cards)[number]) => {
      ws.emit({
        channel: 'companion',
        kind: 'companion_state',
        state: {
          card: active,
          cards,
          persona: { name: 'プロデューサー', description: '', updatedAt: new Date(0).toISOString() },
          memories: [],
          config: {
            recentFullFloors: 10,
            summaryLengthHint: 160,
            maxResumeTokens: 48_000,
            cooldownTurns: 12,
            anchorRefreshInterval: 8,
            rotateAtContextRatio: 0.65,
            rotateEveryTurns: 40,
            lorebookTokenBudget: 2048,
            replyLanguage: 'ja_with_subtitle',
            subtitleLanguage: 'en',
          },
          liveState: { location: 'Cozy Dorm Room', mood: 'neutral', outfit: '', summary: '' },
          activeSlotId: 'default',
          slots: [],
          turns: [],
          totalTurns: 0,
          turnsSinceRotation: 0,
          contextUsed: 0,
          contextSize: 1000,
          contextRatio: 0,
        },
      });
    };

    render(
      <App
        companionOptions={{ createVoiceOutput: () => createSpyVoice() }}
        create3dAdapter={createSpyAdapter}
      />,
    );
    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.onopen?.();
      emitState(ws, cards[0]!);
    });

    // Switch idol in Tweaks -> Avatar to Hanami Saki.
    fireEvent.click(screen.getByRole('button', { name: 'Tweaks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Avatar' }));
    const idolSelect = screen.getByLabelText(/Idol \(/i) as HTMLSelectElement;
    fireEvent.change(idolSelect, { target: { value: 'hski' } });

    expect(ws.sent.map((s) => JSON.parse(s))).toContainEqual({
      kind: 'companion_select_card',
      cardId: 'idol-hski',
    });
    expect(configPatches).toContainEqual({ voice: 'saki' });
    expect(setCharacterSpy).toHaveBeenCalledWith('hski', 'Default', 'high');

    act(() => {
      emitState(ws, cards[1]!);
    });

    // Switch card in Character and Memory to unvoiced Neo Asari.
    fireEvent.click(screen.getByTitle('Close (Esc)'));
    fireEvent.click(screen.getByRole('button', { name: 'Character' }));
    const cardSelect = screen.getByLabelText('Active character card') as HTMLSelectElement;
    fireEvent.change(cardSelect, { target: { value: 'idol-nasr' } });

    expect(configPatches).toContainEqual({ voice: '' });
    expect(setCharacterSpy).toHaveBeenCalledWith('nasr', 'Default', 'high');

    act(() => {
      emitState(ws, cards[2]!);
      ws.emit({
        channel: 'companion',
        kind: 'companion_speakable_utterance',
        turnId: 'u-nasr',
        text: '[warm]おはよう、プロデューサーくん！',
        mood: 'happy',
      });
    });

    expect(enqueueSpy).toHaveBeenCalledTimes(0);
    expect(speakCalls).toHaveLength(0);
    expect(screen.getByTestId('speech-bubble').textContent).toContain('No voice sample');
  });

  it('filters Tweaks motion preview to in-character cues with a Show all toggle and sanitizes incoming blocked cues', () => {
    const playCueSpy = vi.fn();
    const createSpyAdapter = (): AvatarAdapter => ({
      mount: vi.fn(),
      setImageSource: vi.fn(),
      setTransform: vi.fn(),
      setMood: vi.fn(),
      setMouth: vi.fn(),
      setPointerTarget: vi.fn(),
      setClickHandler: vi.fn(),
      setClickZoneHandler: vi.fn(),
      setStatusHandler: vi.fn(),
      setCatalogHandler: vi.fn(),
      playCue: playCueSpy,
      setLighting: vi.fn(),
      setCharacter: vi.fn(),
      setTalking: vi.fn(),
      dispose: vi.fn(),
    });
    const atbmCard = {
      id: 'idol-atbm',
      name: 'Amaya Tsubame',
      idolId: 'atbm',
      voiceId: 'tsubame',
      description: '',
      personality: '',
      scenario: '',
      firstMessage: '来たか、プロデューサー。',
      messageExample: '',
      systemPrompt: '',
      postHistoryInstructions: '',
      authorsNote: '',
      authorsNoteEnabled: false,
      updatedAt: new Date(0).toISOString(),
    };
    render(
      <App
        companionOptions={{ createVoiceOutput: () => createSpyVoice() }}
        create3dAdapter={createSpyAdapter}
      />,
    );
    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.onopen?.();
      ws.emit({
        channel: 'companion',
        kind: 'companion_state',
        state: {
          card: atbmCard,
          cards: [atbmCard],
          persona: { name: 'プロデューサー', description: '', updatedAt: new Date(0).toISOString() },
          memories: [],
          config: {
            recentFullFloors: 10,
            summaryLengthHint: 160,
            maxResumeTokens: 48_000,
            cooldownTurns: 12,
            anchorRefreshInterval: 8,
            rotateAtContextRatio: 0.65,
            rotateEveryTurns: 40,
            lorebookTokenBudget: 2048,
            replyLanguage: 'ja_with_subtitle',
            subtitleLanguage: 'en',
          },
          liveState: { location: 'Cozy Dorm Room', mood: 'neutral', outfit: '', summary: '' },
          activeSlotId: 'default',
          slots: [],
          turns: [],
          totalTurns: 0,
          turnsSinceRotation: 0,
          contextUsed: 0,
          contextSize: 1000,
          contextRatio: 0,
        },
      });
    });

    // Open Tweaks -> Avatar tab: Tsubame must see Proud laugh, NOT Peace sign or Playful.
    fireEvent.click(screen.getByRole('button', { name: 'Tweaks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Avatar' }));
    expect(screen.queryByRole('button', { name: 'Peace sign' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Playful' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Proud laugh' })).not.toBeNull();

    // Show all toggle reveals blocked motions for manual preview.
    fireEvent.click(screen.getByRole('button', { name: /Show all \(35\)/i }));
    expect(screen.queryByRole('button', { name: 'Peace sign' })).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'In-character only' }));
    expect(screen.queryByRole('button', { name: 'Peace sign' })).toBeNull();

    // Incoming blocked cue from WS is sanitized to an in-character substitute.
    act(() => {
      ws.emit({
        channel: 'companion',
        kind: 'companion_motion_cue',
        turnId: 't-atbm',
        cue: 'piece',
        source: 'model',
      });
    });
    expect(playCueSpy).toHaveBeenCalledTimes(1);
    expect(playCueSpy.mock.calls[0]?.[0]).not.toBe('piece');
  });
});
